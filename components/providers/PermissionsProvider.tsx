"use client";

import React, { createContext, useContext, ReactNode, useCallback, useEffect, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/utils/supabase/client";
import { getCachedBrowserUser } from "@/lib/auth/browser-user";
import { fetchServerPermissions } from "@/lib/actions/auth-permissions";
import { moduleOfPath } from "@/lib/module-gate";

const supabase = createClient();

/**
 * Client-side permission inheritance expansion
 */
function expandPermissions(perms: string[]): string[] {
  const expanded = new Set<string>(perms);
  for (const p of perms) {
    if (p.endsWith("_MANAGE")) {
      const base = p.replace("_MANAGE", "");
      expanded.add(`${base}_VIEW`);
      expanded.add(`${base}_CREATE`);
      expanded.add(`${base}_UPDATE`);
      expanded.add(`${base}_EDIT`);
      expanded.add(`${base}_DELETE`);
      if (base === "SYSTEM_MASTERS") {
        expanded.add("MASTERS_VIEW");
        expanded.add("MASTERS_CREATE");
        expanded.add("MASTERS_UPDATE");
        expanded.add("MASTERS_EDIT");
        expanded.add("MASTERS_DELETE");
        expanded.add("MASTERS_MANAGE");
      }
      if (base === "MASTERS") {
        expanded.add("SYSTEM_MASTERS_VIEW");
        expanded.add("SYSTEM_MASTERS_CREATE");
        expanded.add("SYSTEM_MASTERS_UPDATE");
        expanded.add("SYSTEM_MASTERS_EDIT");
        expanded.add("SYSTEM_MASTERS_DELETE");
        expanded.add("SYSTEM_MASTERS_MANAGE");
      }
    } else if (p.endsWith("_UPDATE") || p.endsWith("_EDIT")) {
      // Normalize UPDATE / EDIT aliases without implicitly expanding _VIEW
      if (p.endsWith("_UPDATE")) {
        const base = p.slice(0, p.lastIndexOf("_"));
        expanded.add(`${base}_EDIT`);
      }
      if (p.endsWith("_EDIT")) {
        const base = p.slice(0, p.lastIndexOf("_"));
        expanded.add(`${base}_UPDATE`);
      }
    }
  }
  return Array.from(expanded);
}

interface ProfileData {
  id: string;
  email: string | undefined;
  full_name: string;
  profile_photo: string | null;
  roleCode: string | null;
  created_at?: string;
}

interface PermissionsContextValue {
  profile: ProfileData | null;
  permissions: string[];
  roleCode: string | null;
  assignedModules: string[];
  loading: boolean;
  hasPermission: (permissionCode: string) => boolean;
  hasAnyPermission: (permissionCodes: string[]) => boolean;
  userId: string | null;
  tickedDashboards: string[];
}

const PermissionsContext = createContext<PermissionsContextValue | undefined>(undefined);

export function PermissionsProvider({ children }: { children: ReactNode }) {
interface UnifiedAuthData {
  profile: ProfileData | null;
  permissions: string[];
  roleCode: string | null;
  tickedDashboards: string[];
  assignedModules: string[];
}

  const queryClient = useQueryClient();
  const pathname = usePathname() || "/";
  const router = useRouter();

  useEffect(() => {
    // Calm sync (owner, 8 Dec 2026): pages were refreshing several times right after sign-in and at random
    // while people worked, because every write to user_master (sign-in time, "last active" from each
    // heartbeat, ANY user's sign-in) triggered a full refresh. Now only changes to this person's own access
    // count, and a burst of events becomes one refresh. Role and permission changes still apply at once.
    let myId: string | null = null;
    let myFingerprint: string | null = null;
    let lastUserId: string | null = null;
    getCachedBrowserUser(supabase).then(({ data }) => {
      myId = data?.user?.id || null;
      lastUserId = myId;
    }).catch(() => {});

    let pending: string[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    const triggerInstantSync = (reason: string) => {
      pending.push(reason);
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        const reasons = pending;
        pending = [];
        console.log(`[IAM] ${reasons.join(" + ")}. Refreshing permissions once.`);
        queryClient.invalidateQueries({ queryKey: ["global_auth_context"] });
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("chandak:modules-sync"));
        }
        router.refresh();
      }, 700);
    };
    const rowUser = (payload: any, key: string) => payload?.new?.[key] ?? payload?.old?.[key] ?? null;
    const isMine = (payload: any, key: string) => {
      const id = rowUser(payload, key);
      return !myId || !id || id === myId;
    };
    // Activity columns change on every sign-in and heartbeat; they never change what someone may do.
    const ACTIVITY = new Set(["last_login_at", "last_active_at", "last_seen_at", "updated_at", "last_activity"]);
    const accessFingerprint = (row: any) =>
      row ? JSON.stringify(Object.keys(row).filter((k) => !ACTIVITY.has(k)).sort().map((k) => [k, row[k]])) : null;

    // 1. Listen for Auth State Changes (Login, Logout, User Profile Updates)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // Sign-in pages move the person on themselves; refreshing them here made the login page
      // render twice and jump before the app opened (owner, 8 Dec 2026).
      if (typeof window !== "undefined" && /^\/(login|register|auth\/)/.test(window.location.pathname)) return;
      // SIGNED_IN also fires when a page loads or the tab regains focus for the same person: no refresh then.
      if (event === "SIGNED_IN") {
        const uid = session?.user?.id || null;
        if (uid && uid === lastUserId) return;
        lastUserId = uid;
        myId = uid;
        triggerInstantSync(`Auth event: ${event}`);
      } else if (event === "SIGNED_OUT" || event === "USER_UPDATED") {
        triggerInstantSync(`Auth event: ${event}`);
      }
    });

    // 2. Real-Time IAM & Module Network Invalidation (includes user_permission_versions, user_module_access, module_roles)
    const channel = supabase.channel('iam_global_permissions_sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_permission_versions' }, () => {
        triggerInstantSync("Permission version bumped");
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_module_access' }, (payload: any) => {
        if (isMine(payload, "user_id")) triggerInstantSync("Module access updated");
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'module_roles' }, () => {
        triggerInstantSync("Module role definitions updated");
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'role_permissions' }, () => {
        triggerInstantSync("Role permissions modified globally");
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'roles' }, () => {
        triggerInstantSync("Role metadata modified globally");
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_master' }, (payload: any) => {
        if (!isMine(payload, "id")) return; // someone else's account
        const fp = accessFingerprint(payload?.new);
        if (payload?.eventType === "UPDATE" && fp && (myFingerprint === null || fp === myFingerprint)) {
          myFingerprint = fp; // first sighting, or only activity times changed
          return;
        }
        myFingerprint = fp;
        triggerInstantSync("User profile/role modified");
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_roles' }, (payload: any) => {
        if (isMine(payload, "user_id")) triggerInstantSync("User secondary roles modified");
      })
      .subscribe();

    const onLocalSync = () => triggerInstantSync("Local RBAC update broadcast");
    window.addEventListener("chandak:rbac-updated", onLocalSync);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        bc = new BroadcastChannel("chandak_rbac_sync");
        bc.onmessage = () => triggerInstantSync("Cross-tab RBAC sync broadcast");
      }
    } catch { /* ignore */ }

    return () => {
      if (timer) clearTimeout(timer);
      subscription.unsubscribe();
      supabase.removeChannel(channel);
      window.removeEventListener("chandak:rbac-updated", onLocalSync);
      if (bc) bc.close();
    };
  }, [queryClient, router]);

  const { data, isLoading } = useQuery({
    queryKey: ['global_auth_context'],
    queryFn: async (): Promise<UnifiedAuthData> => {
      console.count('[PROFILER] loadAuthContext_executed');
      
      let profileData: any = null;
      let secondaryRoles: any[] = [];
      let snapshotPerms: string[] = [];
      let isSuperAdminFromServer = false;
      let tickedDashboards: string[] = [];
      let assignedModules: string[] = [];

      try {
        // PHASE 5: REAL-TIME PERMISSIONS RESOLUTION via version-independent REST route
        const res = await fetch("/api/auth/permissions", { cache: "no-store" });
        if (res.ok) {
          const json = await res.json();
          profileData = json.profileData;
          secondaryRoles = json.secondaryRoles || [];
          snapshotPerms = json.snapshotPerms || [];
          isSuperAdminFromServer = !!json.isSuperAdmin;
          tickedDashboards = json.tickedDashboards || [];
          assignedModules = json.assignedModules || [];
        } else {
          // Fallback to Server Action if REST returns non-200
          const serverRes = await fetchServerPermissions();
          profileData = serverRes.profileData;
          secondaryRoles = serverRes.secondaryRoles || [];
          snapshotPerms = serverRes.snapshotPerms || [];
          isSuperAdminFromServer = !!serverRes.isSuperAdmin;
          tickedDashboards = (serverRes as any).tickedDashboards || [];
          assignedModules = (serverRes as any).assignedModules || [];
        }
      } catch (e: any) {
        console.warn("[PermissionsProvider] Fetch permissions error, using fallback:", e);
        try {
          const serverRes = await fetchServerPermissions();
          profileData = serverRes.profileData;
          secondaryRoles = serverRes.secondaryRoles || [];
          snapshotPerms = serverRes.snapshotPerms || [];
          isSuperAdminFromServer = !!serverRes.isSuperAdmin;
          tickedDashboards = (serverRes as any).tickedDashboards || [];
          assignedModules = (serverRes as any).assignedModules || [];
        } catch {
          // Both failed, fail closed unless client resolves session cleanly below
        }
      }

      let clientUser = null;
      if (!profileData) {
        // Fallback: check client session if server endpoint did not find profile (e.g. edge cookie latency)
        const { data: sessionData } = await supabase.auth.getSession();
        clientUser = sessionData.session?.user || null;

        if (clientUser) {
          try {
            const [clientProfileRes, clientRolesRes, clientSnapRes, clientUmaRes] = await Promise.all([
              supabase
                .from("user_master")
                .select("id, full_name, email, profile_photo, is_deleted, created_at, role_id, role:roles(code, role_permissions(permissions(code)))")
                .eq("id", clientUser.id)
                .maybeSingle(),
              supabase
                .from("user_roles")
                .select("role:roles(code, role_permissions(permissions(code)))")
                .eq("user_id", clientUser.id),
              supabase
                .from("user_permissions_snapshot")
                .select("permission_code")
                .eq("user_id", clientUser.id),
              supabase
                .from("user_module_access")
                .select("module_code, dashboard_key, scope")
                .eq("user_id", clientUser.id),
            ]);

            if (clientProfileRes.data) {
              profileData = clientProfileRes.data;
            }
            if (clientRolesRes.data) {
              secondaryRoles = clientRolesRes.data;
            }
            if (clientSnapRes.data) {
              snapshotPerms = clientSnapRes.data.map((s: any) => s.permission_code);
            }
            if (clientUmaRes.data && clientUmaRes.data.length > 0) {
              const mods = new Set<string>();
              const dashes = new Set<string>();
              for (const row of clientUmaRes.data as any[]) {
                const st = String(row?.scope?.type || "all").toLowerCase();
                if (row?.module_code && st !== "none") {
                  mods.add(row.module_code);
                  if (row.module_code === "DASHBOARDS" && row.dashboard_key) {
                    dashes.add(row.dashboard_key);
                  }
                }
              }
              assignedModules = Array.from(mods);
              if (dashes.size > 0) tickedDashboards = Array.from(dashes);
            }
          } catch (cErr) {
            console.warn("[PermissionsProvider] Client fallback query notice:", cErr);
          }
        }
      }

      if (!profileData && !clientUser) {
        return { profile: null, permissions: [], roleCode: null, tickedDashboards: [], assignedModules: [] };
      }

      // Safety net: if they somehow bypassed the server layout and are deleted
      if (profileData?.is_deleted) {
        supabase.auth.signOut();
        if (typeof window !== 'undefined') window.location.href = '/login?error=account-deleted';
        return { profile: null, permissions: [], roleCode: null, tickedDashboards: [], assignedModules: [] };
      }

      let primaryRole = profileData?.role;

      let baseRoleCode = null;
      if (profileData) {
        const dbRoleCode = Array.isArray(primaryRole) ? (primaryRole[0] as any)?.code : (primaryRole as any)?.code;
        if (dbRoleCode) {
          const upper = dbRoleCode.toUpperCase();
          if (upper === "SUPER_ADMIN" || upper === "ROLE_SUPER_ADMIN") {
            baseRoleCode = "SUPER_ADMIN";
          } else {
            baseRoleCode = dbRoleCode;
          }
        }
      }

      let finalRoleCode = baseRoleCode;
      const rawPermsSet = new Set<string>(snapshotPerms);

      // Extract permissions from primary role
      if (primaryRole) {
        const roleObj = Array.isArray(primaryRole) ? primaryRole[0] : primaryRole;
        if (roleObj?.role_permissions) {
          roleObj.role_permissions.forEach((rp: any) => {
            if (rp.permissions?.code) rawPermsSet.add(rp.permissions.code);
          });
        }
      }

      // Extract permissions from secondary roles
      if (secondaryRoles) {
        secondaryRoles.forEach((ur: any) => {
          const roleObj = Array.isArray(ur.role) ? ur.role[0] : ur.role;
          if (roleObj?.role_permissions) {
            roleObj.role_permissions.forEach((rp: any) => {
              if (rp.permissions?.code) rawPermsSet.add(rp.permissions.code);
            });
          }
        });
      }

      const rawPerms = Array.from(rawPermsSet);
      let perms: string[] = expandPermissions(rawPerms);

      // Force SUPER_ADMIN if detected in roles or explicitly mapped
      if (
        isSuperAdminFromServer || 
        baseRoleCode === "SUPER_ADMIN" || 
        rawPerms.includes("SUPER_ADMIN") || 
        rawPerms.includes("SUPER_ADMIN_ACCESS") ||
        rawPerms.includes("ALL_ACCESS")
      ) {
        finalRoleCode = "SUPER_ADMIN";
      }

      const profile: ProfileData = { 
        id: profileData?.id || clientUser?.id || "", 
        email: profileData?.email || clientUser?.email, 
        full_name: profileData?.full_name || clientUser?.user_metadata?.full_name || "Unknown User",
        profile_photo: profileData?.profile_photo || null,
        roleCode: finalRoleCode,
        created_at: profileData?.created_at
      };

      return { profile, permissions: perms, roleCode: finalRoleCode, tickedDashboards, assignedModules };
    },
    staleTime: 60000, // 60 seconds + instant Realtime/BroadcastChannel invalidation
    gcTime: 600000,    // 10 minutes garbage collection
    retry: 1,
    refetchOnWindowFocus: true,
  });

  const loading = isLoading;
  const profile = data?.profile || null;
  const permissions = useMemo(() => data?.permissions || [], [data?.permissions]);
  const roleCode = data?.roleCode || null;
  const tickedDashboards = useMemo(() => data?.tickedDashboards || [], [data?.tickedDashboards]);
  const assignedModules = useMemo(() => data?.assignedModules || [], [data?.assignedModules]);

  const isSuper = roleCode === "SUPER_ADMIN" || roleCode === "ROLE_SUPER_ADMIN" || permissions.includes("SUPER_ADMIN") || permissions.includes("SUPER_ADMIN_ACCESS");

  // Live session lockout: if active module access is revoked while user is on a module route, redirect immediately
  useEffect(() => {
    if (loading || !profile?.id || isSuper) return;
    if (
      pathname.startsWith("/no-access") ||
      pathname.startsWith("/login") ||
      pathname.startsWith("/select-module") ||
      pathname.startsWith("/auth") ||
      pathname.startsWith("/change-password")
    ) {
      return;
    }
    if (assignedModules.length === 0) {
      router.replace("/no-access");
      return;
    }
    const activeMod = moduleOfPath(pathname);
    if (activeMod && !assignedModules.includes(activeMod)) {
      router.replace(`/no-access?module=${encodeURIComponent(activeMod)}`);
    }
  }, [loading, isSuper, profile?.id, assignedModules, pathname, router]);

  const hasPermission = useCallback((permissionCode: string) => {
    if (loading) return false;
    if (isSuper) return true;
    return permissions.includes(permissionCode);
  }, [loading, isSuper, permissions]);

  const hasAnyPermission = useCallback((permissionCodes: string[]) => {
    if (loading) return false;
    if (isSuper) return true;
    return permissionCodes.some(code => permissions.includes(code));
  }, [loading, isSuper, permissions]);

  const value = useMemo<PermissionsContextValue>(() => ({
    profile: profile || null,
    permissions,
    roleCode,
    assignedModules,
    loading,
    hasPermission,
    hasAnyPermission,
    userId: profile?.id || null,
    tickedDashboards
  }), [profile, permissions, roleCode, assignedModules, loading, hasPermission, hasAnyPermission, tickedDashboards]);

  return (
    <PermissionsContext.Provider value={value}>
      {children}
    </PermissionsContext.Provider>
  );
}

export function usePermissionsContext() {
  const context = useContext(PermissionsContext);
  if (context === undefined) {
    throw new Error("usePermissionsContext must be used within a PermissionsProvider");
  }
  return context;
}
