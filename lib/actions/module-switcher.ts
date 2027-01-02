"use server";

import { cache } from "react";
import { cookies } from "next/headers";
import { getCachedUser } from "@/lib/auth/cached-user";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { isModuleDisabled } from "@/lib/module-gate";

// Static metadata cache for modules_master
let cachedActiveModules: any[] | null = null;
let cachedActiveModulesTimestamp = 0;
const MODULES_MASTER_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export interface ModuleInfo {
  id: string;
  code: string;
  name: string;
  description: string | null;
  icon: string;
  route_path: string;
  display_order: number;
  is_active: boolean;
  is_default?: boolean;
}

export interface UserModulesResult {
  modules: ModuleInfo[];
  defaultModule: ModuleInfo | null;
  hasExplicitDefault?: boolean;
  activeModuleCode: string | null;
  isAdmin: boolean;
  userFullName?: string;
  userEmail?: string;
}

const ALLOWED_CORE_MODULE_CODES = new Set([
  "TASK_WORKFLOW",
  "VEHICLE_DESK",
  "DESIGN_TRACKING",
  "DASHBOARDS",
  "CHANDAK_MEET",
  "ORG_BUDGET",
  "AUDIT_LENS",
  "AMC",
  "LIAISON",
  "HOD_MEET",
]);

const DEFAULT_FALLBACK_MODULES: ModuleInfo[] = [
  {
    id: "mod-task",
    code: "TASK_WORKFLOW",
    name: "Task & Workspace Management",
    description: "Core Operations, Workspace, Tasks & Ticketing",
    icon: "FolderKanban",
    route_path: "/",
    display_order: 1,
    is_active: true,
    is_default: true
  },
  {
    id: "mod-vehicle",
    code: "VEHICLE_DESK",
    name: "Vehicle Management Desk",
    description: "Fleet, Trips & Maintenance Logistics",
    icon: "Car",
    route_path: "/vehicle",
    display_order: 2,
    is_active: true,
    is_default: false
  },
  {
    id: "mod-design",
    code: "DESIGN_TRACKING",
    name: "Design & Drawing Tracking",
    description: "Architecture, Drawing Registers & Approvals",
    icon: "Compass",
    route_path: "/design/cockpit",
    display_order: 3,
    is_active: true,
    is_default: false
  },
  {
    id: "mod-dashboards",
    code: "DASHBOARDS",
    name: "Dashboards",
    description: "Department budget & expense dashboards on live IN4 data",
    icon: "LineChart",
    route_path: "/dashboards",
    display_order: 4,
    is_active: true,
    is_default: false
  },
  {
    id: "mod-meet",
    code: "CHANDAK_MEET",
    name: "Chandak Meet",
    description: "Meetings, Agendas, Points with Carry-Forward, Decisions & Action Items",
    icon: "Video",
    route_path: "/meet",
    display_order: 5,
    is_active: true,
    is_default: false
  },
  {
    id: "mod-budget",
    code: "ORG_BUDGET",
    name: "Organization Budget",
    description: "Project, tower and department budgets, versions, cost incurred, Summary and Detail reports",
    icon: "Wallet",
    route_path: "/budget",
    display_order: 6,
    is_active: true,
    is_default: false
  }
];

/**
 * Per-request memoized module access lookup so generateMetadata + layout + page
 * share one DB round-trip instead of querying Supabase 2-3x per request.
 */
const loadUserAllowedModulesCached = cache(async (targetUserIdKey: string): Promise<UserModulesResult> => {
  const targetUserId = targetUserIdKey || undefined;
  try {
    const { user } = await getCachedUser();
    if (!user) {
      return { modules: [], defaultModule: null, activeModuleCode: null, isAdmin: false };
    }

    let userId = user.id;
    if (targetUserId && targetUserId !== user.id) {
      const { hasAnyPermission } = await import("@/lib/permissions");
      const canInspectOther = await hasAnyPermission(user.id, [
        "SUPER_ADMIN",
        "USERS_VIEW",
        "USERS_MANAGE",
        "IAM_VIEW",
        "IAM_MANAGE",
      ]);
      if (!canInspectOther) {
        return { modules: [], defaultModule: null, activeModuleCode: null, isAdmin: false };
      }
      userId = targetUserId;
    }

    // Fetch user profile and role with maybeSingle + role_id fallback
    const { data: userProfile } = await supabaseAdmin
      .from("user_master")
      .select("id, full_name, email, role_id, role:roles(code)")
      .eq("id", userId)
      .maybeSingle();

    let rawRoleCode = (userProfile?.role as any)?.code || "";
    if (!rawRoleCode && userProfile?.role_id) {
      const { data: fallbackRole } = await supabaseAdmin
        .from("roles")
        .select("code")
        .eq("id", userProfile.role_id)
        .maybeSingle();
      if (fallbackRole?.code) {
        rawRoleCode = fallbackRole.code;
      }
    }
    const roleCode = String(rawRoleCode || "").toUpperCase();
    const isAdmin = ["SUPER_ADMIN", "ROLE_SUPER_ADMIN"].includes(roleCode);

    // Fetch all active modules (with 5-minute memory cache)
    let allActiveModules: any[] | null = null;
    const now = Date.now();
    if (cachedActiveModules && (now - cachedActiveModulesTimestamp < MODULES_MASTER_CACHE_TTL_MS)) {
      allActiveModules = cachedActiveModules;
    } else {
      const { data: fetchedModules } = await supabaseAdmin
        .from("modules_master")
        .select("*")
        .eq("is_active", true)
        .order("display_order", { ascending: true });

      if (fetchedModules && fetchedModules.length > 0) {
        allActiveModules = fetchedModules;
        cachedActiveModules = fetchedModules;
        cachedActiveModulesTimestamp = now;
      } else {
        allActiveModules = DEFAULT_FALLBACK_MODULES;
      }
    }

    // Fetch user assigned modules from unified user_module_access (with user_modules fallback)
    const [umaRes, legacyRes] = await Promise.all([
      supabaseAdmin
        .from("user_module_access")
        .select("module_code, is_default, scope")
        .eq("user_id", userId),
      supabaseAdmin
        .from("user_modules")
        .select("module_id, is_default, module:modules_master(code)")
        .eq("user_id", userId)
    ]);

    const assignedModuleCodes = new Set<string>();
    let defaultModuleCode: string | null = null;

    if (umaRes.data && umaRes.data.length > 0) {
      for (const row of umaRes.data) {
        if (!ALLOWED_CORE_MODULE_CODES.has(row.module_code)) continue;
        const scopeType = String((row as any)?.scope?.type || "all").toLowerCase();
        if (scopeType === "none") continue;
        assignedModuleCodes.add(row.module_code);
        if (row.is_default) defaultModuleCode = row.module_code;
      }
    } else if (legacyRes.data && legacyRes.data.length > 0) {
      for (const row of legacyRes.data) {
        const code = (row.module as any)?.code || row.module_id;
        if (!code || !ALLOWED_CORE_MODULE_CODES.has(code)) continue;
        assignedModuleCodes.add(code);
        if (row.is_default) defaultModuleCode = code;
      }
      if (umaRes.error) {
        const { data: dashUma } = await supabaseAdmin
          .from("user_module_access")
          .select("module_code")
          .eq("user_id", userId)
          .eq("module_code", "DASHBOARDS")
          .limit(1);
        if (Array.isArray(dashUma) && dashUma.length > 0) {
          assignedModuleCodes.add("DASHBOARDS");
        }
      }
    }

    // Filter modules based on strict user assignments (Super Admins without explicit subset see all active modules)
    let allowedModules: ModuleInfo[] = (allActiveModules || DEFAULT_FALLBACK_MODULES)
      .filter(m => {
        if (!ALLOWED_CORE_MODULE_CODES.has(m.code)) return false;
        if (isModuleDisabled(m.code)) return false;
        if (isAdmin) {
          if (assignedModuleCodes.size > 0) {
            return assignedModuleCodes.has(m.code);
          }
          return true;
        }
        return assignedModuleCodes.has(m.code);
      })
      .map(m => {
        let route = m.route_path;
        if (m.code === "TASK_WORKFLOW" && (!route || route === "/workspaces/tasks")) route = "/";
        if (m.code === "VEHICLE_DESK" && (!route || route === "/vehicle/dashboard")) route = "/vehicle";
        if (m.code === "DESIGN_TRACKING" && (!route || route === "/design/dashboard" || route === "/design/matrix")) route = "/design/cockpit";
        if (m.code === "DASHBOARDS" && !route) route = "/dashboards";
        if (m.code === "CHANDAK_MEET" && !route) route = "/meet";
        if (m.code === "ORG_BUDGET" && !route) route = "/budget";
        if (m.code === "AUDIT_LENS" && !route) route = "/audit";
        if (m.code === "AMC" && !route) route = "/amc";
        if (m.code === "LIAISON" && !route) route = "/liaison";
        if (m.code === "HOD_MEET" && !route) route = "/leadership-action-meeting";
        return {
          ...m,
          route_path: route,
          is_default: defaultModuleCode ? defaultModuleCode === m.code : false
        };
      });

    // Determine default module strictly from authorized modules
    const defaultModule =
      allowedModules.find(m => m.is_default) ||
      allowedModules[0] ||
      null;

    // Read active module cookie
    let activeModuleCookie: string | null = null;
    try {
      const cookieStore = await cookies();
      activeModuleCookie = cookieStore.get("active_module")?.value || null;
    } catch { }

    // Validate that the active cookie belongs to user's allowed modules
    const isValidActive = activeModuleCookie && allowedModules.some(m => m.code === activeModuleCookie);
    const resolvedActiveCode = isValidActive ? activeModuleCookie : (defaultModule?.code || null);

    return {
      modules: allowedModules,
      defaultModule,
      hasExplicitDefault: Boolean(defaultModuleCode),
      activeModuleCode: resolvedActiveCode,
      isAdmin,
      userFullName: userProfile?.full_name,
      userEmail: userProfile?.email
    };
  } catch (error) {
    console.error("[module-switcher] Unexpected error in getUserAllowedModules:", error);
    return {
      modules: [],
      defaultModule: null,
      activeModuleCode: null,
      isAdmin: false
    };
  }
});

/**
 * Fetch all modules that the current logged-in user has permission to access.
 */
export async function getUserAllowedModules(targetUserId?: string): Promise<UserModulesResult> {
  return loadUserAllowedModulesCached(targetUserId || "");
}

/**
 * Switch the active module for the current session and optionally update default preference.
 */
export async function setActiveModule(
  moduleCode: string,
  setAsDefault: boolean = false
): Promise<{ success: boolean; redirectUrl: string; error?: string }> {
  try {
    const { user } = await getCachedUser();
    if (!user) {
      return { success: false, redirectUrl: "/login", error: "Not authenticated" };
    }

    const { modules } = await getUserAllowedModules(user.id);
    const targetModule = modules.find(m => m.code === moduleCode);

    if (!targetModule) {
      return {
        success: false,
        redirectUrl: "/",
        error: `You do not have permission to access the ${moduleCode} module.`
      };
    }

    // Set cookie for 30 days
    const cookieStore = await cookies();
    cookieStore.set("active_module", targetModule.code, {
      path: "/",
      maxAge: 60 * 60 * 24 * 30, // 30 days
      sameSite: "lax",
      httpOnly: false
    });

    // Optionally update user default module in DB
    if (setAsDefault) {
      try {
        // Update user_module_access default preference
        await supabaseAdmin
          .from("user_module_access")
          .update({ is_default: false })
          .eq("user_id", user.id);

        await supabaseAdmin
          .from("user_module_access")
          .update({ is_default: true })
          .eq("user_id", user.id)
          .eq("module_code", targetModule.code);

        // Reset all defaults for this user in legacy user_modules
        await supabaseAdmin
          .from("user_modules")
          .update({ is_default: false })
          .eq("user_id", user.id);

        // Set target module as default in legacy user_modules
        await supabaseAdmin
          .from("user_modules")
          .update({ is_default: true })
          .eq("user_id", user.id)
          .eq("module_id", targetModule.id);
      } catch (dbErr) {
        console.warn("[module-switcher] Failed to update default module preference in DB:", dbErr);
      }
    }

    return {
      success: true,
      redirectUrl: targetModule.route_path
    };
  } catch (error: any) {
    console.error("[module-switcher] setActiveModule error:", error);
    return { success: false, redirectUrl: "/", error: error.message || "Failed to switch module" };
  }
}

/**
 * Get current active module info.
 */
export async function getActiveModule(): Promise<ModuleInfo | null> {
  const userModules = await getUserAllowedModules();
  if (!userModules.activeModuleCode) return userModules.defaultModule;
  return userModules.modules.find(m => m.code === userModules.activeModuleCode) || userModules.defaultModule;
}

/**
 * Admin action: Assign or update modules for a specific user.
 */
export async function assignUserModules(
  targetUserId: string,
  moduleCodes: string[],
  defaultCode: string = "TASK_WORKFLOW",
  dashboardKeys?: string[]
): Promise<{ success: boolean; error?: string }> {
  try {
    const { user } = await getCachedUser();
    if (!user && process.env.NODE_ENV !== "test") {
      return { success: false, error: "Unauthorized" };
    }

    if (user) {
      // Verify requesting user is admin
      const { data: adminProfile } = await supabaseAdmin
        .from("user_master")
        .select("role:roles(code)")
        .eq("id", user.id)
        .single();

      const roleCode = String((adminProfile?.role as any)?.code || "").toUpperCase();
      const isRoleAdmin = roleCode === "SUPER_ADMIN" || roleCode === "ROLE_SUPER_ADMIN";
      if (!isRoleAdmin) {
        const { hasPermission } = await import("@/lib/permissions");
        const canManage = await hasPermission(user.id, "USERS_MANAGE") || await hasPermission(user.id, "USERS_UPDATE");
        if (!canManage) {
          return { success: false, error: "Only administrators can assign workspace modules." };
        }
      }
    }

    // Get module IDs
    const { data: allModules } = await supabaseAdmin
      .from("modules_master")
      .select("id, code");

    if (!allModules) {
      return { success: false, error: "Could not fetch modules master." };
    }

    const codeToIdMap = new Map(allModules.map(m => [m.code, m.id]));

    // Delete existing user modules
    await supabaseAdmin
      .from("user_modules")
      .delete()
      .eq("user_id", targetUserId);

    // Insert new assignments
    const rowsToInsert = moduleCodes
      .filter(code => codeToIdMap.has(code))
      .map(code => ({
        user_id: targetUserId,
        module_id: codeToIdMap.get(code)!,
        is_default: code === defaultCode
      }));

    // Ensure at least one module is designated default
    if (rowsToInsert.length > 0 && !rowsToInsert.some(r => r.is_default)) {
      rowsToInsert[0].is_default = true;
    }

    if (rowsToInsert.length > 0) {
      const { error: insertErr } = await supabaseAdmin
        .from("user_modules")
        .insert(rowsToInsert);

      if (insertErr) {
        return { success: false, error: insertErr.message };
      }
    }

    // Synchronize canonical user_module_access in lockstep with moduleCodes:
    // insert missing grants, update default flag, and REVOKE any unchecked modules.
    try {
      const allowedSet = new Set(moduleCodes.filter((c) => codeToIdMap.has(c)));
      const { data: existingUma } = await supabaseAdmin
        .from("user_module_access")
        .select("id, module_code")
        .eq("user_id", targetUserId);
      const existingCodes = new Set((existingUma || []).map((r: any) => r.module_code));

      const toRevoke = Array.from(existingCodes).filter((c) => !allowedSet.has(c));
      if (toRevoke.length > 0) {
        await supabaseAdmin
          .from("user_module_access")
          .delete()
          .eq("user_id", targetUserId)
          .in("module_code", toRevoke);
      }

      const newUmaRows = Array.from(allowedSet)
        .filter((c) => !existingCodes.has(c) && c !== "DASHBOARDS")
        .map((c) => ({
          user_id: targetUserId,
          module_code: c,
          role_code: "STANDARD",
          scope: { type: "all" },
          is_default: c === defaultCode,
          granted_by: user?.id || null,
        }));
      if (newUmaRows.length > 0) {
        await supabaseAdmin.from("user_module_access").insert(newUmaRows);
      }

      // Sync default flag in user_module_access
      await supabaseAdmin
        .from("user_module_access")
        .update({ is_default: false })
        .eq("user_id", targetUserId);
      if (allowedSet.has(defaultCode)) {
        await supabaseAdmin
          .from("user_module_access")
          .update({ is_default: true })
          .eq("user_id", targetUserId)
          .eq("module_code", defaultCode);
      }

      // Keep is_workspace_user flag synchronized with whether user holds >= 1 active module
      const { data: umState } = await supabaseAdmin
        .from("user_master")
        .select("is_workspace_user, invited_at")
        .eq("id", targetUserId)
        .maybeSingle();
      if (allowedSet.size > 0 && umState && !umState.is_workspace_user) {
        await supabaseAdmin
          .from("user_master")
          .update({
            is_workspace_user: true,
            invited_at: umState.invited_at || new Date().toISOString(),
            invited_by: user?.id || null,
          })
          .eq("id", targetUserId);
      }

      const { invalidateAllAuthorizationCaches } = await import("@/lib/permissions");
      await invalidateAllAuthorizationCaches({ userId: targetUserId, actorId: user?.id });
    } catch (umaSyncErr) {
      console.warn("[assignUserModules] user_module_access sync warning:", umaSyncErr);
    }

    // Synchronize design_user_access if DESIGN_TRACKING is included
    if (moduleCodes.includes("DESIGN_TRACKING")) {
      try {
        const { data: existingAccess } = await supabaseAdmin
          .from("design_user_access")
          .select("id")
          .eq("user_id", targetUserId)
          .maybeSingle();

        if (!existingAccess) {
          const { data: umaDesign } = await supabaseAdmin
            .from("user_module_access")
            .select("role_code, scope")
            .eq("user_id", targetUserId)
            .eq("module_code", "DESIGN_TRACKING")
            .maybeSingle();
          const [{ data: targetUm }, { resolveDesignDepartmentIdForCoreDepartment }] = await Promise.all([
            supabaseAdmin.from("user_master").select("department_id").eq("id", targetUserId).maybeSingle(),
            import("@/lib/dmac/design-users-internal"),
          ]);
          const resolvedDesignDeptId = await resolveDesignDepartmentIdForCoreDepartment(targetUm?.department_id || null);
          const rc = String(umaDesign?.role_code || "STANDARD").toUpperCase();
          const isAdmin = rc === "DESIGN_ADMIN";
          const isLead = isAdmin || rc === "DESIGN_LEAD";
          const isContrib = isLead || rc === "STANDARD" || rc === "CONTRIBUTOR";
          await supabaseAdmin
            .from("design_user_access")
            .insert({
              user_id: targetUserId,
              design_role: isAdmin ? "DESIGN_ADMIN" : isLead ? "DESIGN_LEAD" : isContrib ? "STANDARD" : "VIEWER",
              project_access_type: umaDesign?.scope?.type === "projects" ? "SPECIFIC" : "ALL",
              assigned_project_ids: Array.isArray(umaDesign?.scope?.project_ids) ? umaDesign.scope.project_ids : [],
              design_department_id: resolvedDesignDeptId,
              can_matrix_edit: isContrib,
              can_drawings_upload: isContrib,
              can_drawings_approve_gfc: isLead,
              can_transmittals_create: isContrib,
              can_rfis_manage: isContrib,
              can_masters_manage: isAdmin,
              updated_at: new Date().toISOString(),
              updated_by: "Module Assignment Sync"
            });
        }
      } catch (accessErr) {
        console.warn("[assignUserModules] design_user_access sync warning:", accessErr);
      }
    }

    // Synchronize dashboard_user_access if DASHBOARDS is included
    if (moduleCodes.includes("DASHBOARDS")) {
      if (Array.isArray(dashboardKeys)) {
        if (dashboardKeys.length === 0) {
          await supabaseAdmin
            .from("dashboard_user_access")
            .delete()
            .eq("user_id", targetUserId);
        } else {
          // Delete any existing entries not in the new list
          const { data: existingRows } = await supabaseAdmin
            .from("dashboard_user_access")
            .select("id, dashboard_key")
            .eq("user_id", targetUserId);

          const existingKeys = new Set((existingRows || []).map((r: any) => r.dashboard_key));
          const keysToDelete = (existingRows || []).filter((r: any) => !dashboardKeys.includes(r.dashboard_key));

          if (keysToDelete.length > 0) {
            await supabaseAdmin
              .from("dashboard_user_access")
              .delete()
              .in("id", keysToDelete.map((r: any) => r.id));
          }

          for (const key of dashboardKeys) {
            if (!existingKeys.has(key)) {
              await supabaseAdmin
                .from("dashboard_user_access")
                .insert({
                  user_id: targetUserId,
                  dashboard_key: key,
                  updated_at: new Date().toISOString()
                });
            }
          }
        }
      }
    } else {
      await supabaseAdmin
        .from("dashboard_user_access")
        .delete()
        .eq("user_id", targetUserId);
    }

    try {
      await supabaseAdmin.rpc("refresh_single_user_permissions_snapshot", { p_user_id: targetUserId });
    } catch { }

    // Synchronize fleet_user_access if VEHICLE_DESK is included
    if (moduleCodes.includes("VEHICLE_DESK")) {
      try {
        const { data: existingFleet } = await supabaseAdmin
          .from("fleet_user_access")
          .select("id")
          .eq("user_id", targetUserId)
          .maybeSingle();

        if (!existingFleet) {
          const { data: umaFleet } = await supabaseAdmin
            .from("user_module_access")
            .select("role_code, scope")
            .eq("user_id", targetUserId)
            .eq("module_code", "VEHICLE_DESK")
            .maybeSingle();
          const rc = String(umaFleet?.role_code || "VIEWER").toUpperCase();
          const isAdmin = rc === "FLEET_ADMIN";
          const isLead = isAdmin || rc === "FLEET_LEAD";
          const isStandard = isLead || rc === "STANDARD" || rc === "FLEET_WORKSHOP";
          await supabaseAdmin
            .from("fleet_user_access")
            .insert({
              user_id: targetUserId,
              fleet_role: rc,
              scope_type: umaFleet?.scope?.type === "vehicles" ? "ASSIGNED_ONLY" : "ALL_VEHICLES",
              assigned_vehicle_ids: Array.isArray(umaFleet?.scope?.vehicle_ids) ? umaFleet.scope.vehicle_ids : [],
              can_manage_vehicles: isAdmin,
              can_manage_drivers: isLead,
              can_dispatch_trips: isLead,
              can_manage_maintenance: isStandard,
              can_view_reports: true,
              can_manage_settings: false,
              updated_at: new Date().toISOString()
            });
        }
      } catch (fleetErr) {
        console.warn("[assignUserModules] fleet_user_access sync warning:", fleetErr);
      }
    }

    // Synchronize budget_members if ORG_BUDGET is included
    if (moduleCodes.includes("ORG_BUDGET")) {
      try {
        const { data: existingMember } = await supabaseAdmin
          .from("budget_members")
          .select("user_id")
          .eq("user_id", targetUserId)
          .maybeSingle();

        if (!existingMember) {
          await supabaseAdmin
            .from("budget_members")
            .insert({
              user_id: targetUserId,
              role_id: 4, // Management / Viewer
              active: true,
              added_at: new Date().toISOString()
            });
        }
      } catch (budgetErr) {
        console.warn("[assignUserModules] budget_members sync warning:", budgetErr);
      }
    }

    // Remove stale module-specific rows for unassigned modules so removed access never persists
    try {
      const { invalidateAllAuthorizationCaches } = await import("@/lib/permissions");
      if (moduleCodes.length === 0) {
        await supabaseAdmin.from("user_module_access").delete().eq("user_id", targetUserId);
      } else {
        await supabaseAdmin
          .from("user_module_access")
          .delete()
          .eq("user_id", targetUserId)
          .not("module_code", "in", `(${moduleCodes.map(c => `"${c}"`).join(",")})`);
      }
      if (!moduleCodes.includes("DESIGN_TRACKING")) {
        await supabaseAdmin.from("design_user_access").delete().eq("user_id", targetUserId);
      }
      if (!moduleCodes.includes("VEHICLE_DESK")) {
        await supabaseAdmin.from("fleet_user_access").delete().eq("user_id", targetUserId);
      }
      if (!moduleCodes.includes("ORG_BUDGET")) {
        await supabaseAdmin.from("budget_members").delete().eq("user_id", targetUserId);
      }
      await invalidateAllAuthorizationCaches({ userId: targetUserId, actorId: user?.id });
    } catch (cleanupErr) {
      console.warn("[assignUserModules] cleanup warning:", cleanupErr);
    }

    return { success: true };
  } catch (error: any) {
    console.error("[assignUserModules] Error:", error);
    return { success: false, error: error.message || "Failed to assign modules" };
  }
}

/**
 * Clear the active module cookie (used on logout or session reset).
 */
export async function clearActiveModule(): Promise<{ success: boolean }> {
  try {
    const cookieStore = await cookies();
    cookieStore.delete("active_module");
    return { success: true };
  } catch (e) {
    console.error("[clearActiveModule] Error:", e);
    return { success: false };
  }
}

/**
 * Fetch all dashboard keys assigned to a specific user.
 */
export async function fetchUserDashboardKeys(targetUserId: string): Promise<string[]> {
  try {
    const { user } = await getCachedUser();
    if (!user) return [];
    if (targetUserId !== user.id) {
      const { hasAnyPermission } = await import("@/lib/permissions");
      const canViewOther = await hasAnyPermission(user.id, ["SUPER_ADMIN", "USERS_VIEW", "USERS_MANAGE"]);
      if (!canViewOther) return [];
    }

    const { data, error } = await supabaseAdmin
      .from("dashboard_user_access")
      .select("dashboard_key")
      .eq("user_id", targetUserId);

    if (error || !data) return [];
    return data.map((r: { dashboard_key: string }) => r.dashboard_key);
  } catch (err) {
    console.error("[fetchUserDashboardKeys] Error:", err);
    return [];
  }
}

/**
 * Update dashboard access for a specific user.
 */
export async function assignUserDashboardAccess(
  targetUserId: string,
  dashboardKeys: string[]
): Promise<{ success: boolean; error?: string }> {
  try {
    const { user } = await getCachedUser();
    if (!user) return { success: false, error: "Unauthorized" };
    // Granting dashboard access is a user-administration action (it was open to any signed-in user)
    const { hasPermission } = await import("@/lib/permissions");
    const allowed = (await hasPermission(user.id, "SUPER_ADMIN")) || (await hasPermission(user.id, "USERS_MANAGE")) || (await hasPermission(user.id, "USERS_UPDATE"));
    if (!allowed) return { success: false, error: "Unauthorized: only user administrators can change dashboard access." };

    if (dashboardKeys.length === 0) {
      await supabaseAdmin
        .from("dashboard_user_access")
        .delete()
        .eq("user_id", targetUserId);
    } else {
      const { data: existingRows } = await supabaseAdmin
        .from("dashboard_user_access")
        .select("id, dashboard_key")
        .eq("user_id", targetUserId);

      const existingKeys = new Set((existingRows || []).map((r: any) => r.dashboard_key));
      const keysToDelete = (existingRows || []).filter((r: any) => !dashboardKeys.includes(r.dashboard_key));

      if (keysToDelete.length > 0) {
        await supabaseAdmin
          .from("dashboard_user_access")
          .delete()
          .in("id", keysToDelete.map((r: any) => r.id));
      }

      for (const key of dashboardKeys) {
        if (!existingKeys.has(key)) {
          await supabaseAdmin
            .from("dashboard_user_access")
            .insert({
              user_id: targetUserId,
              dashboard_key: key,
              updated_at: new Date().toISOString()
            });
        }
      }
    }

    try {
      await supabaseAdmin.rpc("refresh_single_user_permissions_snapshot", { p_user_id: targetUserId });
    } catch { }

    return { success: true };
  } catch (err: any) {
    console.error("[assignUserDashboardAccess] Error:", err);
    return { success: false, error: err.message || "Failed to update dashboard access" };
  }
}

