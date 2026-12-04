import { supabaseAdmin } from "@/lib/supabase/service_role";
import {
  getUserModuleEntitlements,
  isPermissionAllowedForModules,
} from "@/lib/permissions/module-access";

export interface ScopedAuthPermissionsResult {
  profileData: any | null;
  secondaryRoles: any[];
  snapshotPerms: string[];
  isSuperAdmin: boolean;
  tickedDashboards: string[];
  assignedModules: string[];
}

function filterRolePermissionsByModules(
  roleObj: any,
  assignedModules: Set<string>,
  isSuperAdmin: boolean
): any {
  if (!roleObj) return roleObj;
  const copy = { ...roleObj };
  if (Array.isArray(copy.role_permissions)) {
    copy.role_permissions = copy.role_permissions.filter((rp: any) => {
      const code = rp?.permissions?.code;
      return code ? isPermissionAllowedForModules(code, assignedModules, isSuperAdmin) : false;
    });
  }
  return copy;
}

/**
 * Resolves a user's RBAC permissions, strictly bounded by assigned modules.
 * Shared by both Server Actions and `/api/auth/permissions` so UI and server agree.
 */
export async function getScopedAuthPermissions(
  userId: string
): Promise<ScopedAuthPermissionsResult> {
  if (!userId) {
    return {
      profileData: null,
      secondaryRoles: [],
      snapshotPerms: [],
      isSuperAdmin: false,
      tickedDashboards: [],
      assignedModules: [],
    };
  }

  const [profileRes, secondaryRolesRes, snapshotRes, entitlements, umaDashRes, legacyDashRes] =
    await Promise.all([
      supabaseAdmin
        .from("user_master")
        .select(
          "id, full_name, email, profile_photo, is_deleted, created_at, role_id, role:roles(code, role_permissions(permissions(code)))"
        )
        .eq("id", userId)
        .maybeSingle(),
      supabaseAdmin
        .from("user_roles")
        .select("role:roles(code, role_permissions(permissions(code)))")
        .eq("user_id", userId),
      supabaseAdmin
        .from("user_permissions_snapshot")
        .select("permission_code")
        .eq("user_id", userId),
      getUserModuleEntitlements(userId),
      supabaseAdmin
        .from("user_module_access")
        .select("dashboard_key")
        .eq("user_id", userId)
        .eq("module_code", "DASHBOARDS")
        .not("dashboard_key", "is", null),
      supabaseAdmin
        .from("dashboard_user_access")
        .select("dashboard_key")
        .eq("user_id", userId)
        .not("dashboard_key", "is", null),
    ]);

  if (profileRes.error) {
    console.error("[getScopedAuthPermissions] Error fetching profile:", profileRes.error);
  }

  let profileData: any = profileRes.data ? { ...profileRes.data } : null;
  if (profileData && !profileData.role && profileData.role_id) {
    const { data: fallbackRole } = await supabaseAdmin
      .from("roles")
      .select("code, role_permissions(permissions(code))")
      .eq("id", profileData.role_id)
      .maybeSingle();
    if (fallbackRole) {
      profileData.role = fallbackRole;
    }
  }

  const rawSnapshotPerms: string[] = (snapshotRes.data || [])
    .map((s: any) => s.permission_code)
    .filter(Boolean);

  const primaryCode = Array.isArray(profileData?.role)
    ? profileData?.role[0]?.code
    : profileData?.role?.code;
  const secondaryCodes = (secondaryRolesRes.data || [])
    .map((r: any) => (Array.isArray(r.role) ? r.role[0]?.code : r.role?.code))
    .filter(Boolean);

  const allRoleCodes = [primaryCode, ...secondaryCodes]
    .filter(Boolean)
    .map((c: string) => c.toUpperCase());

  const isSuperAdmin =
    entitlements.isSuperAdmin ||
    allRoleCodes.some((c) => c === "SUPER_ADMIN" || c === "ROLE_SUPER_ADMIN") ||
    rawSnapshotPerms.includes("SUPER_ADMIN") ||
    rawSnapshotPerms.includes("SUPER_ADMIN_ACCESS");

  const assignedSet = new Set<string>(entitlements.assignedModules);

  // Filter global role permissions & snapshots so unassigned module rights never leak
  if (profileData?.role) {
    profileData.role = Array.isArray(profileData.role)
      ? profileData.role.map((r: any) =>
          filterRolePermissionsByModules(r, assignedSet, isSuperAdmin)
        )
      : filterRolePermissionsByModules(profileData.role, assignedSet, isSuperAdmin);
  }

  const secondaryRoles = (secondaryRolesRes.data || []).map((sr: any) => ({
    ...sr,
    role: Array.isArray(sr.role)
      ? sr.role.map((r: any) =>
          filterRolePermissionsByModules(r, assignedSet, isSuperAdmin)
        )
      : filterRolePermissionsByModules(sr.role, assignedSet, isSuperAdmin),
  }));

  const scopedSnapshotSet = new Set<string>();
  for (const perm of rawSnapshotPerms) {
    if (isPermissionAllowedForModules(perm, assignedSet, isSuperAdmin)) {
      scopedSnapshotSet.add(perm);
    }
  }

  // Merge module-role permissions from user_module_access / user_modules
  for (const mr of entitlements.moduleRoles) {
    if (!assignedSet.has(mr.module_code) && !isSuperAdmin) continue;
    for (const perm of mr.permissions || []) {
      scopedSnapshotSet.add(perm);
    }
  }

  const hasDashModule = isSuperAdmin || assignedSet.has("DASHBOARDS");
  const tickedDashboards = hasDashModule
    ? Array.from(
        new Set(
          [
            ...(umaDashRes.data || []).map((d: any) => d.dashboard_key),
            ...(legacyDashRes.data || []).map((d: any) => d.dashboard_key),
          ].filter(Boolean)
        )
      )
    : [];

  return {
    profileData,
    secondaryRoles,
    snapshotPerms: Array.from(scopedSnapshotSet),
    isSuperAdmin,
    tickedDashboards,
    assignedModules: Array.from(assignedSet),
  };
}
