"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { usePathname } from "next/navigation";
import { usePermissions } from "@/hooks/usePermissions";
import { FleetMasterStore } from "@/components/vehicle/services/fleetMasterStore";
import { fetchMyFleetAccessAction, fetchFleetRbacPoliciesAction } from "@/lib/actions/vehicleRbac";
import { FleetFunctionalModule, FleetRoleCode, FleetMovementAccessScope, FleetUserAccessRecord } from "@/types/vehicleRbacTypes";

// In-memory module cache for user fleet access to avoid repeated DB hits
let cachedFleetAccessUserId: string | null = null;
let cachedFleetAccessRecord: FleetUserAccessRecord | null = null;
let cachedFleetAccessTimestamp = 0;
const FLEET_ACCESS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export function useFleetPermissions(initialAccess?: FleetUserAccessRecord | null) {
  const pathname = usePathname() || "/";
  const isVehicleRoute = pathname.startsWith("/vehicle");
  const { userId, roleCode: globalRoleCode, hasPermission, loading: authLoading } = usePermissions();
  const [storeState, setStoreState] = useState(() => FleetMasterStore.getState());
  const [serverUserAccess, setServerUserAccess] = useState<FleetUserAccessRecord | null>(() => {
    if (initialAccess !== undefined) {
      if (initialAccess && userId) {
        cachedFleetAccessUserId = userId;
        cachedFleetAccessRecord = initialAccess;
        cachedFleetAccessTimestamp = Date.now();
      }
      return initialAccess;
    }
    if (userId && cachedFleetAccessUserId === userId && (Date.now() - cachedFleetAccessTimestamp < FLEET_ACCESS_CACHE_TTL_MS)) {
      return cachedFleetAccessRecord;
    }
    return null;
  });
  const [serverLoaded, setServerLoaded] = useState(() => {
    return Boolean(initialAccess !== undefined || (userId && cachedFleetAccessUserId === userId && (Date.now() - cachedFleetAccessTimestamp < FLEET_ACCESS_CACHE_TTL_MS)));
  });

  // Sync with store
  useEffect(() => {
    const unsubscribe = FleetMasterStore.subscribe(() => {
      setStoreState({ ...FleetMasterStore.getState() });
    });
    return () => unsubscribe();
  }, []);

  // Fetch actual user access record & policies from server when on Vehicle route or cache is cold
  useEffect(() => {
    let isMounted = true;
    let safetyTimer: NodeJS.Timeout | null = null;

    // Safety timeout: Never let fleet permissions loading hang more than 3.5s
    safetyTimer = setTimeout(() => {
      if (isMounted) setServerLoaded(true);
    }, 3500);

    // Skip eager DB round-trip on non-vehicle pages if we don't have cached data yet
    if (!isVehicleRoute && !cachedFleetAccessRecord && initialAccess === undefined) {
      setServerLoaded(true);
      if (safetyTimer) clearTimeout(safetyTimer);
      return;
    }

    // Check valid in-memory cache or server-provided initialAccess
    if (initialAccess !== undefined || (userId && cachedFleetAccessUserId === userId && (Date.now() - cachedFleetAccessTimestamp < FLEET_ACCESS_CACHE_TTL_MS))) {
      if (isMounted) {
        const resolved = initialAccess !== undefined ? initialAccess : cachedFleetAccessRecord;
        if (resolved) {
          setServerUserAccess(resolved);
          FleetMasterStore.saveUserAccess(resolved);
        }
        setServerLoaded(true);
        if (safetyTimer) clearTimeout(safetyTimer);
      }
      return;
    }

    async function loadMyAccess() {
      try {
        const [accessRes, policiesRes] = await Promise.all([
          fetchMyFleetAccessAction(),
          fetchFleetRbacPoliciesAction()
        ]);

        if (isMounted && accessRes.success && accessRes.fleetAccess) {
          cachedFleetAccessUserId = userId;
          cachedFleetAccessRecord = accessRes.fleetAccess;
          cachedFleetAccessTimestamp = Date.now();
          setServerUserAccess(accessRes.fleetAccess);
          FleetMasterStore.saveUserAccess(accessRes.fleetAccess);
        }

        if (isMounted && policiesRes.success && policiesRes.policies) {
          FleetMasterStore.saveRbacPolicies(policiesRes.policies);
        }
      } catch (err) {
        console.warn("[useFleetPermissions] fetchMyFleetAccess error:", err);
      } finally {
        if (isMounted) {
          setServerLoaded(true);
          if (safetyTimer) clearTimeout(safetyTimer);
        }
      }
    }

    if (userId) {
      loadMyAccess();
    } else if (!authLoading) {
      setServerLoaded(true);
      if (safetyTimer) clearTimeout(safetyTimer);
    }

    return () => {
      isMounted = false;
      if (safetyTimer) clearTimeout(safetyTimer);
    };
  }, [userId, isVehicleRoute, authLoading, initialAccess]);

  const isGlobalSuperAdmin = useMemo(() => {
    const code = (globalRoleCode || "").toUpperCase();
    return ["SUPER_ADMIN", "ROLE_SUPER_ADMIN"].includes(code) || hasPermission("SUPER_ADMIN") || hasPermission("SUPER_ADMIN_ACCESS");
  }, [globalRoleCode, hasPermission]);

  const userAccessRecord = useMemo(() => {
    if (serverUserAccess) return serverUserAccess;
    if (!userId) return null;
    return storeState.userAccessList.find(a => a.userId === userId) || null;
  }, [serverUserAccess, storeState.userAccessList, userId]);

  const effectiveFleetRole = useMemo<FleetRoleCode>(() => {
    if (userAccessRecord?.fleetRole) {
      return userAccessRecord.fleetRole;
    }
    if (isGlobalSuperAdmin) {
      return "FLEET_ADMIN";
    }
    return "NONE" as FleetRoleCode;
  }, [userAccessRecord, isGlobalSuperAdmin]);

  const policies = storeState.rbacPolicies;

  const hasExplicitFleetDeny = (effectiveFleetRole as string) === "NONE";

  const canReadModule = useCallback((moduleCode: FleetFunctionalModule): boolean => {
    if (userAccessRecord && (userAccessRecord.fleetRole as any) === "NONE") return false;
    if (isGlobalSuperAdmin) return true;

    // Check specific module IAM permissions
    if (moduleCode === "VEHICLES" && (hasPermission("VEHICLES_VIEW") || hasPermission("VEHICLES_MANAGE") || userAccessRecord?.canManageVehicles)) return true;
    if (moduleCode === "REGISTER" && (hasPermission("VEHICLES_CREATE") || hasPermission("VEHICLES_MANAGE") || userAccessRecord?.canManageVehicles)) return true;
    if (moduleCode === "DRIVERS" && (hasPermission("DRIVERS_VIEW") || hasPermission("DRIVERS_MANAGE") || userAccessRecord?.canManageDrivers)) return true;
    if (moduleCode === "TRIPS" && (hasPermission("TRIPS_VIEW") || hasPermission("TRIPS_MANAGE") || userAccessRecord?.canDispatchTrips)) return true;
    if (moduleCode === "TRAVELERS" && (hasPermission("TRIPS_VIEW") || hasPermission("TRIPS_MANAGE") || userAccessRecord?.canDispatchTrips)) return true;
    if (moduleCode === "MAINTENANCE" && (hasPermission("FLEET_MAINTENANCE_VIEW") || hasPermission("FLEET_MAINTENANCE_MANAGE") || userAccessRecord?.canManageMaintenance)) return true;
    if (moduleCode === "PARTS" && (hasPermission("FLEET_MAINTENANCE_VIEW") || hasPermission("FLEET_PARTS_VIEW") || userAccessRecord?.canManageMaintenance)) return true;
    if (moduleCode === "VENDORS" && (hasPermission("FLEET_VENDORS_VIEW") || hasPermission("FLEET_MAINTENANCE_VIEW") || userAccessRecord?.canManageMaintenance)) return true;
    if (moduleCode === "ALERTS" && (hasPermission("FLEET_ALERTS_VIEW") || userAccessRecord?.canManageVehicles || userAccessRecord?.canManageMaintenance)) return true;
    if (moduleCode === "MY_GARAGE" && (!hasExplicitFleetDeny || hasPermission("VEHICLES_VIEW") || hasPermission("TRIPS_VIEW"))) return true;
    if (moduleCode === "LEARNING" && (!hasExplicitFleetDeny || hasPermission("VEHICLES_VIEW") || hasPermission("TRIPS_VIEW"))) return true;
    if (moduleCode === "REPORTS" && (hasPermission("FLEET_REPORTS_VIEW") || hasPermission("VEHICLES_MANAGE") || userAccessRecord?.canViewReports)) return true;
    if (moduleCode === "SALES" && (hasPermission("VEHICLES_VIEW") || hasPermission("VEHICLES_MANAGE") || userAccessRecord?.canManageVehicles || effectiveFleetRole === "FLEET_ADMIN")) return true;
    if (moduleCode === "RBAC" && (hasPermission("USERS_VIEW") || effectiveFleetRole === "FLEET_ADMIN")) return true;
    if (moduleCode === "SETTINGS" && (hasPermission("SETTINGS_MANAGE") || userAccessRecord?.canManageSettings || effectiveFleetRole === "FLEET_ADMIN")) return true;

    if (hasExplicitFleetDeny) return false;
    const pol = policies.find(p => p.roleCode === effectiveFleetRole && (p.module === moduleCode || p.module === "ALL"));
    if (pol) {
      return pol.canRead;
    }
    return effectiveFleetRole === "FLEET_ADMIN";
  }, [policies, effectiveFleetRole, userAccessRecord, isGlobalSuperAdmin, hasPermission, hasExplicitFleetDeny]);

  const canCreateModule = useCallback((moduleCode: FleetFunctionalModule): boolean => {
    if (userAccessRecord && (userAccessRecord.fleetRole as any) === "NONE") return false;
    if (isGlobalSuperAdmin) return true;

    if (moduleCode === "VEHICLES" && (hasPermission("VEHICLES_CREATE") || hasPermission("VEHICLES_MANAGE") || userAccessRecord?.canManageVehicles)) return true;
    if (moduleCode === "REGISTER" && (hasPermission("VEHICLES_CREATE") || hasPermission("VEHICLES_MANAGE") || userAccessRecord?.canManageVehicles)) return true;
    if (moduleCode === "DRIVERS" && (hasPermission("DRIVERS_CREATE") || hasPermission("DRIVERS_MANAGE") || userAccessRecord?.canManageDrivers)) return true;
    if (moduleCode === "TRIPS" && (hasPermission("TRIPS_CREATE") || hasPermission("TRIPS_DISPATCH") || hasPermission("TRIPS_MANAGE") || userAccessRecord?.canDispatchTrips)) return true;
    if (moduleCode === "TRAVELERS" && (hasPermission("TRIPS_CREATE") || hasPermission("TRIPS_DISPATCH") || userAccessRecord?.canDispatchTrips)) return true;
    if (moduleCode === "MAINTENANCE" && (hasPermission("FLEET_MAINTENANCE_CREATE") || hasPermission("FLEET_MAINTENANCE_MANAGE") || userAccessRecord?.canManageMaintenance)) return true;
    if (moduleCode === "PARTS" && (hasPermission("FLEET_MAINTENANCE_CREATE") || hasPermission("FLEET_MAINTENANCE_MANAGE") || userAccessRecord?.canManageMaintenance)) return true;
    if (moduleCode === "VENDORS" && (hasPermission("FLEET_VENDORS_CREATE") || hasPermission("FLEET_MAINTENANCE_MANAGE") || userAccessRecord?.canManageMaintenance)) return true;
    if (moduleCode === "SALES" && (hasPermission("VEHICLES_MANAGE") || userAccessRecord?.canManageVehicles || effectiveFleetRole === "FLEET_ADMIN")) return true;
    if (moduleCode === "MY_GARAGE" && (!hasExplicitFleetDeny || hasPermission("VEHICLES_VIEW") || hasPermission("TRIPS_VIEW"))) return true;

    if (hasExplicitFleetDeny) return false;
    const pol = policies.find(p => p.roleCode === effectiveFleetRole && (p.module === moduleCode || p.module === "ALL"));
    if (pol) return pol.canCreate;
    return effectiveFleetRole === "FLEET_ADMIN";
  }, [policies, effectiveFleetRole, userAccessRecord, isGlobalSuperAdmin, hasPermission, hasExplicitFleetDeny]);

  const canUpdateModule = useCallback((moduleCode: FleetFunctionalModule): boolean => {
    if (userAccessRecord && (userAccessRecord.fleetRole as any) === "NONE") return false;
    if (isGlobalSuperAdmin) return true;

    if (moduleCode === "VEHICLES" && (hasPermission("VEHICLES_UPDATE") || hasPermission("VEHICLES_EDIT") || hasPermission("VEHICLES_MANAGE") || userAccessRecord?.canManageVehicles)) return true;
    if (moduleCode === "DRIVERS" && (hasPermission("DRIVERS_UPDATE") || hasPermission("DRIVERS_EDIT") || hasPermission("DRIVERS_MANAGE") || userAccessRecord?.canManageDrivers)) return true;
    if (moduleCode === "TRIPS" && (hasPermission("TRIPS_UPDATE") || hasPermission("TRIPS_DISPATCH") || hasPermission("TRIPS_MANAGE") || userAccessRecord?.canDispatchTrips)) return true;
    if (moduleCode === "MAINTENANCE" && (hasPermission("FLEET_MAINTENANCE_UPDATE") || hasPermission("FLEET_MAINTENANCE_MANAGE") || userAccessRecord?.canManageMaintenance)) return true;
    if (moduleCode === "PARTS" && (hasPermission("FLEET_MAINTENANCE_UPDATE") || hasPermission("FLEET_MAINTENANCE_MANAGE") || userAccessRecord?.canManageMaintenance)) return true;
    if (moduleCode === "VENDORS" && (hasPermission("FLEET_VENDORS_UPDATE") || hasPermission("FLEET_MAINTENANCE_MANAGE") || userAccessRecord?.canManageMaintenance)) return true;
    if (moduleCode === "SALES" && (hasPermission("VEHICLES_UPDATE") || hasPermission("VEHICLES_EDIT") || hasPermission("VEHICLES_MANAGE") || userAccessRecord?.canManageVehicles || effectiveFleetRole === "FLEET_ADMIN")) return true;

    if (hasExplicitFleetDeny) return false;
    const pol = policies.find(p => p.roleCode === effectiveFleetRole && (p.module === moduleCode || p.module === "ALL"));
    if (pol) return pol.canUpdate;
    return effectiveFleetRole === "FLEET_ADMIN";
  }, [policies, effectiveFleetRole, userAccessRecord, isGlobalSuperAdmin, hasPermission, hasExplicitFleetDeny]);

  const canDeleteModule = useCallback((moduleCode: FleetFunctionalModule): boolean => {
    if (userAccessRecord && (userAccessRecord.fleetRole as any) === "NONE") return false;
    if (isGlobalSuperAdmin) return true;

    if (moduleCode === "VEHICLES" && (hasPermission("VEHICLES_DELETE") || hasPermission("VEHICLES_MANAGE"))) return true;
    if (moduleCode === "DRIVERS" && (hasPermission("DRIVERS_DELETE") || hasPermission("DRIVERS_MANAGE"))) return true;
    if (moduleCode === "TRIPS" && (hasPermission("TRIPS_DELETE") || hasPermission("TRIPS_MANAGE"))) return true;
    if (moduleCode === "MAINTENANCE" && (hasPermission("FLEET_MAINTENANCE_DELETE") || hasPermission("FLEET_MAINTENANCE_MANAGE"))) return true;
    if (moduleCode === "PARTS" && (hasPermission("FLEET_MAINTENANCE_DELETE") || hasPermission("FLEET_MAINTENANCE_MANAGE"))) return true;
    if (moduleCode === "VENDORS" && (hasPermission("FLEET_VENDORS_DELETE") || hasPermission("FLEET_MAINTENANCE_MANAGE"))) return true;
    if (moduleCode === "SALES" && (hasPermission("VEHICLES_DELETE") || hasPermission("VEHICLES_MANAGE") || effectiveFleetRole === "FLEET_ADMIN")) return true;

    if (hasExplicitFleetDeny) return false;
    const pol = policies.find(p => p.roleCode === effectiveFleetRole && (p.module === moduleCode || p.module === "ALL"));
    if (pol) return pol.canDelete;
    return effectiveFleetRole === "FLEET_ADMIN";
  }, [policies, effectiveFleetRole, userAccessRecord, isGlobalSuperAdmin, hasPermission, hasExplicitFleetDeny]);

  const canApproveModule = useCallback((moduleCode: FleetFunctionalModule): boolean => {
    if (userAccessRecord && (userAccessRecord.fleetRole as any) === "NONE") return false;
    if (isGlobalSuperAdmin) return true;
    if (hasExplicitFleetDeny) return false;

    const pol = policies.find(p => p.roleCode === effectiveFleetRole && (p.module === moduleCode || p.module === "ALL"));
    if (pol) return pol.canApprove;
    return effectiveFleetRole === "FLEET_ADMIN";
  }, [policies, effectiveFleetRole, userAccessRecord, isGlobalSuperAdmin, hasExplicitFleetDeny]);

  const canExportModule = useCallback((moduleCode: FleetFunctionalModule): boolean => {
    if (userAccessRecord && (userAccessRecord.fleetRole as any) === "NONE") return false;
    if (isGlobalSuperAdmin) return true;

    if (moduleCode === "VEHICLES" && (hasPermission("VEHICLES_EXPORT") || hasPermission("VEHICLES_MANAGE") || userAccessRecord?.canManageVehicles || effectiveFleetRole === "FLEET_ADMIN")) return true;
    if (moduleCode === "DRIVERS" && (hasPermission("DRIVERS_EXPORT") || hasPermission("DRIVERS_MANAGE") || userAccessRecord?.canManageDrivers || effectiveFleetRole === "FLEET_ADMIN")) return true;
    if (moduleCode === "TRIPS" && (hasPermission("TRIPS_EXPORT") || hasPermission("TRIPS_MANAGE") || userAccessRecord?.canDispatchTrips || effectiveFleetRole === "FLEET_ADMIN")) return true;
    if (moduleCode === "MAINTENANCE" && (hasPermission("FLEET_MAINTENANCE_EXPORT") || hasPermission("FLEET_MAINTENANCE_MANAGE") || userAccessRecord?.canManageMaintenance || effectiveFleetRole === "FLEET_ADMIN")) return true;
    if (moduleCode === "PARTS" && (hasPermission("FLEET_PARTS_EXPORT") || hasPermission("FLEET_MAINTENANCE_MANAGE") || userAccessRecord?.canManageMaintenance || effectiveFleetRole === "FLEET_ADMIN")) return true;
    if (moduleCode === "SALES" && (hasPermission("VEHICLES_EXPORT") || hasPermission("VEHICLES_MANAGE") || userAccessRecord?.canManageVehicles || effectiveFleetRole === "FLEET_ADMIN")) return true;

    if (hasExplicitFleetDeny) return false;
    const pol = policies.find(p => p.roleCode === effectiveFleetRole && (p.module === moduleCode || p.module === "ALL"));
    if (pol) return pol.canExport;
    return effectiveFleetRole === "FLEET_ADMIN";
  }, [policies, effectiveFleetRole, userAccessRecord, isGlobalSuperAdmin, hasPermission, hasExplicitFleetDeny]);

  const getMovementScope = useCallback((moduleCode: FleetFunctionalModule): FleetMovementAccessScope => {
    if (hasExplicitFleetDeny && !isGlobalSuperAdmin) return "ASSIGNED_ONLY";
    const pol = policies.find(p => p.roleCode === effectiveFleetRole && (p.module === moduleCode || p.module === "ALL"));
    return pol?.movementAccessScope || (effectiveFleetRole === "FLEET_ADMIN" ? "ALL" : "ASSIGNED_ONLY");
  }, [policies, effectiveFleetRole, hasExplicitFleetDeny, isGlobalSuperAdmin]);

  const hasAnyFleetAccess = useMemo(() => {
    if (userAccessRecord && (userAccessRecord.fleetRole as any) === "NONE") return false;
    if (isGlobalSuperAdmin || effectiveFleetRole === "FLEET_ADMIN") return true;
    if (
      hasPermission("VEHICLES_VIEW") ||
      hasPermission("TRIPS_VIEW") ||
      hasPermission("DRIVERS_VIEW") ||
      hasPermission("FLEET_MAINTENANCE_VIEW") ||
      hasPermission("FLEET_REPORTS_VIEW") ||
      hasPermission("FLEET_ALERTS_VIEW")
    ) {
      return true;
    }
    if (hasExplicitFleetDeny) return false;
    return policies.some(p => p.roleCode === effectiveFleetRole && p.canRead);
  }, [userAccessRecord, isGlobalSuperAdmin, effectiveFleetRole, policies, hasPermission, hasExplicitFleetDeny]);

  return {
    userId,
    globalRoleCode,
    effectiveFleetRole,
    userAccessRecord,
    isGlobalSuperAdmin,
    hasAnyFleetAccess,
    canReadModule,
    canCreateModule,
    canUpdateModule,
    canDeleteModule,
    canApproveModule,
    canExportModule,
    getMovementScope,
    loading: authLoading || !serverLoaded
  };
}
