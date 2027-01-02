"use server";

import { getCachedUser } from "@/lib/auth/cached-user";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { invalidateAllAuthorizationCaches } from "@/lib/permissions";
import { getSupportedScopesForManifest, validateFlatPermissionsAgainstManifest, normalizeDataScope } from "@/lib/permissions/dependency-rules";
import { normalizeModulePermissionList } from "@/lib/permissions/module-access";
import { getModuleManifest, MODULE_REGISTRY } from "@/lib/modules/registry.generated";
import { revalidatePath } from "next/cache";

export interface ModuleRoleData {
  role_code: string;
  name: string;
  description: string;
  permissions: string[];
  is_system: boolean;
  policy_version: number;
  is_customized: boolean;
  user_count: number;
}

export interface ModuleRbacResponse {
  success: boolean;
  error?: string;
  manifest?: any;
  roles?: ModuleRoleData[];
  auditLogs?: any[];
}

export interface ModuleSummaryData {
  code: string;
  name: string;
  description: string;
  icon: string;
  routePath: string;
  rbacAdminRoute?: string;
  totalRoles: number;
  totalPermissions: number;
  customizedRolesCount: number;
  assignedUsersCount: number;
  hasStandardRole: boolean;
}

const MODULE_ADMIN_PERMISSIONS: Record<string, string[]> = {
  TASK_WORKFLOW: ["WORKSPACES_SHARE"],
  VEHICLE_DESK: ["FLEET_SETTINGS"],
  DESIGN_TRACKING: ["DESIGN_SETTINGS", "DMS_SETTINGS"],
  CHANDAK_MEET: ["MEET_SETTINGS"],
  ORG_BUDGET: ["BUDGET_SETTINGS", "BUDGET_PROJECT_MANAGE"],
  DASHBOARDS: ["DASH_ADMIN"],
  AMC: ["AMC_MANAGE"],
  AUDIT_LENS: ["AUDIT_SETTINGS"],
  LIAISON: ["LIAISON_MANAGE"],
  HOD_MEET: ["HOD_MEET_MANAGE"],
  CHANDAK_MESSENGER: ["MESSENGER_GROUP_MANAGE"],
};

async function getAdministeredModules(userId: string): Promise<"ALL" | string[]> {
  const { checkIsSuperAdmin } = await import("@/lib/repositories/users");
  if (await checkIsSuperAdmin(userId)) {
    return "ALL";
  }

  const { can } = await import("@/lib/permissions/module-access");
  const allowed: string[] = [];
  for (const [mod, perms] of Object.entries(MODULE_ADMIN_PERMISSIONS)) {
    for (const perm of perms) {
      if (await can(userId, mod as any, perm)) {
        allowed.push(mod);
        break;
      }
    }
  }
  return allowed;
}

/**
 * Authorize the caller: must be Super Admin or have module-specific admin rights.
 * Global USERS_MANAGE grants user administration on /users, never cross-module RBAC edits.
 */
async function authorizeAdmin(moduleCode?: string): Promise<{ userId: string; isSuperAdmin: boolean; administeredModules: "ALL" | string[] }> {
  const { user } = await getCachedUser();
  if (!user) {
    throw new Error("Authentication required.");
  }

  const administeredModules = await getAdministeredModules(user.id);
  if (administeredModules === "ALL") {
    return { userId: user.id, isSuperAdmin: true, administeredModules: "ALL" };
  }

  if (moduleCode) {
    if (administeredModules.includes(moduleCode)) {
      return { userId: user.id, isSuperAdmin: false, administeredModules };
    }
  } else if (administeredModules.length > 0) {
    return { userId: user.id, isSuperAdmin: false, administeredModules };
  }

  throw new Error("Unauthorized: Super Admin or Module Administrator privileges required.");
}

/**
 * Fetch complete RBAC state for any registered business module.
 */
export async function getModuleRbacDataAction(moduleCode: string): Promise<ModuleRbacResponse> {
  try {
    await authorizeAdmin(moduleCode);

    const manifest = getModuleManifest(moduleCode);
    if (!manifest) {
      throw new Error(`Module manifest not registered for: ${moduleCode}`);
    }

    // 1. Fetch module roles
    const { data: dbRoles, error: rolesError } = await supabaseAdmin
      .from("module_roles")
      .select("role_code, name, description, permissions, is_system, policy_version, is_customized")
      .eq("module_code", moduleCode)
      .order("role_code");

    if (rolesError) throw rolesError;

    // 2. Fetch assigned active user counts (`scope.type !== "none"` intersected with active `user_master`)
    const { data: accessCounts } = await supabaseAdmin
      .from("user_module_access")
      .select("user_id, role_code, scope")
      .eq("module_code", moduleCode);

    const activeAccess = (accessCounts || []).filter(
      (row: any) => String(row.scope?.type || "all").toLowerCase() !== "none"
    );
    const refIds = Array.from(
      new Set(activeAccess.map((row: any) => String(row.user_id || "")).filter(Boolean))
    );
    const activeUserIds = new Set<string>();
    if (refIds.length > 0) {
      const { data: umRows } = await supabaseAdmin
        .from("user_master")
        .select("id")
        .in("id", refIds)
        .eq("is_active", true)
        .eq("is_deleted", false);
      for (const u of umRows || []) {
        activeUserIds.add(String(u.id));
      }
    }

    const countsMap: Record<string, number> = {};
    const countedUsers = new Set<string>();
    for (const row of activeAccess) {
      const uid = String((row as any).user_id || "");
      if (!activeUserIds.has(uid) || countedUsers.has(uid)) continue;
      countedUsers.add(uid);
      countsMap[row.role_code] = (countsMap[row.role_code] || 0) + 1;
    }

    // 3. Normalize roles and prioritize STANDARD role at the top
    const roles: ModuleRoleData[] = (dbRoles || [])
      .map((r) => ({
        role_code: r.role_code,
        name: r.name,
        description: r.description || "",
        permissions: normalizeModulePermissionList(moduleCode, r.permissions),
        is_system: Boolean(r.is_system),
        policy_version: r.policy_version || 1,
        is_customized: Boolean(r.is_customized),
        user_count: countsMap[r.role_code] || 0,
      }))
      .sort((a, b) => {
        if (a.role_code === "STANDARD") return -1;
        if (b.role_code === "STANDARD") return 1;
        if (a.is_system && !b.is_system) return -1;
        if (!a.is_system && b.is_system) return 1;
        return a.name.localeCompare(b.name);
      });

    // 4. Fetch recent audit logs for this module
    const { data: logs } = await supabaseAdmin
      .from("rbac_sync_audit_logs")
      .select("*")
      .eq("module_code", moduleCode)
      .order("executed_at", { ascending: false })
      .limit(10);

    return {
      success: true,
      manifest,
      roles,
      auditLogs: logs || [],
    };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || `Failed to load RBAC data for ${moduleCode}`,
    };
  }
}

/**
 * Save customized permissions for a role in a module.
 */
export async function saveModuleRolePolicyAction(
  moduleCode: string,
  roleCode: string,
  newPermissions: string[]
): Promise<{ success: boolean; error?: string }> {
  try {
    const { userId } = await authorizeAdmin(moduleCode);

    const manifest = getModuleManifest(moduleCode);
    if (!manifest) throw new Error(`Manifest not registered for ${moduleCode}`);

    const cleanPerms = Array.from(new Set(newPermissions.filter(Boolean)));

    const depCheck = validateFlatPermissionsAgainstManifest(manifest, cleanPerms, "all");
    if (!depCheck.valid) {
      throw new Error(depCheck.errors[0]?.message || "Invalid permission dependencies detected.");
    }

    // Fetch existing role record
    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from("module_roles")
      .select("policy_version, permissions")
      .eq("module_code", moduleCode)
      .eq("role_code", roleCode)
      .single();

    if (fetchErr || !existing) {
      throw new Error(`Role ${roleCode} not found in ${moduleCode}.`);
    }

    const nextVersion = (existing.policy_version || 1) + 1;

    // Update module_roles
    const { error: updateErr } = await supabaseAdmin
      .from("module_roles")
      .update({
        permissions: cleanPerms,
        policy_version: nextVersion,
        is_customized: true,
        updated_by: userId,
      })
      .eq("module_code", moduleCode)
      .eq("role_code", roleCode);

    if (updateErr) throw updateErr;

    // Record overrides in module_role_overrides
    // Compare cleanPerms with manifest default
    const defaultPerms = new Set(manifest.defaultPolicies[roleCode] || []);
    const cleanSet = new Set(cleanPerms);

    // Remove existing overrides for this (module_code, role_code)
    await supabaseAdmin
      .from("module_role_overrides")
      .delete()
      .eq("module_code", moduleCode)
      .eq("role_code", roleCode);

    const overridesToInsert: any[] = [];
    manifest.permissions.forEach((perm) => {
      const isGrantedInNew = cleanSet.has(perm.code);
      const isGrantedInDefault = defaultPerms.has(perm.code);

      if (isGrantedInNew !== isGrantedInDefault) {
        overridesToInsert.push({
          module_code: moduleCode,
          role_code: roleCode,
          permission_code: perm.code,
          is_granted: isGrantedInNew,
          overridden_by: userId,
          notes: isGrantedInNew ? "Admin manual grant" : "Admin manual revoke",
        });
      }
    });

    if (overridesToInsert.length > 0) {
      await supabaseAdmin.from("module_role_overrides").insert(overridesToInsert);
    }

    // Insert sync audit log
    await supabaseAdmin.from("rbac_sync_audit_logs").insert({
      module_code: moduleCode,
      previous_version: existing.policy_version || 1,
      new_version: nextVersion,
      added_permissions: cleanPerms.filter((p) => !(existing.permissions || []).includes(p)),
      modified_roles: [roleCode],
      sync_status: "SUCCESS",
      details: {
        action: "SAVE_ROLE_POLICY",
        role_code: roleCode,
        previous_count: (existing.permissions || []).length,
        new_count: cleanPerms.length,
        overrides_count: overridesToInsert.length,
      },
      executed_by: userId,
    });

    // Invalidate unified access cache & bump live permission versions
    await invalidateAllAuthorizationCaches({ moduleCode, roleCode, actorId: userId });

    // Revalidate paths
    revalidatePath("/rbac");
    if (manifest.rbacAdminRoute) {
      revalidatePath(manifest.rbacAdminRoute);
    }

    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || `Failed to save role policy for ${roleCode}`,
    };
  }
}

/**
 * Reset a role to manifest default policy.
 */
export async function resetModuleRoleToDefaultAction(
  moduleCode: string,
  roleCode: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { userId } = await authorizeAdmin(moduleCode);

    const manifest = getModuleManifest(moduleCode);
    if (!manifest) throw new Error(`Manifest not registered for ${moduleCode}`);

    const defaultPerms = manifest.defaultPolicies[roleCode];
    if (!defaultPerms) {
      throw new Error(`No manifest default policy declared for role ${roleCode} in ${moduleCode}`);
    }

    const { data: existing } = await supabaseAdmin
      .from("module_roles")
      .select("policy_version")
      .eq("module_code", moduleCode)
      .eq("role_code", roleCode)
      .single();

    const nextVersion = (existing?.policy_version || 1) + 1;

    // Reset module_roles to manifest default
    await supabaseAdmin
      .from("module_roles")
      .update({
        permissions: defaultPerms,
        policy_version: nextVersion,
        is_customized: false,
        updated_by: userId,
      })
      .eq("module_code", moduleCode)
      .eq("role_code", roleCode);

    // Delete overrides
    await supabaseAdmin
      .from("module_role_overrides")
      .delete()
      .eq("module_code", moduleCode)
      .eq("role_code", roleCode);

    // Insert audit log
    await supabaseAdmin.from("rbac_sync_audit_logs").insert({
      module_code: moduleCode,
      previous_version: existing?.policy_version || 1,
      new_version: nextVersion,
      modified_roles: [roleCode],
      sync_status: "SUCCESS",
      details: {
        action: "RESET_TO_MANIFEST_DEFAULT",
        role_code: roleCode,
      },
      executed_by: userId,
    });

    // Invalidate unified access cache & bump live permission versions
    await invalidateAllAuthorizationCaches({ moduleCode, roleCode, actorId: userId });

    revalidatePath("/rbac");
    if (manifest.rbacAdminRoute) {
      revalidatePath(manifest.rbacAdminRoute);
    }

    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || `Failed to reset role policy for ${roleCode}`,
    };
  }
}

/**
 * Get summary across all registered business modules.
 */
export async function getAllModulesRbacSummaryAction(): Promise<{
  success: boolean;
  error?: string;
  modules?: ModuleSummaryData[];
}> {
  try {
    const { administeredModules } = await authorizeAdmin();

    const manifests = Object.values(MODULE_REGISTRY).filter(
      (m) => administeredModules === "ALL" || administeredModules.includes(m.code)
    );

    // Fetch all module_roles
    const { data: allRoles } = await supabaseAdmin
      .from("module_roles")
      .select("module_code, role_code, is_customized");

    // Fetch strictly active module assignments (`scope.type !== "none"`) and intersect with active user_master rows
    const { data: allAccess } = await supabaseAdmin
      .from("user_module_access")
      .select("user_id, module_code, scope");

    const activeAccessRows = (allAccess || []).filter(
      (a: any) => String(a.scope?.type || "all").toLowerCase() !== "none"
    );
    const referencedUserIds = Array.from(
      new Set(activeAccessRows.map((a: any) => String(a.user_id || "")).filter(Boolean))
    );
    const activeUserIdSet = new Set<string>();
    if (referencedUserIds.length > 0) {
      const { data: activeUsers } = await supabaseAdmin
        .from("user_master")
        .select("id")
        .in("id", referencedUserIds)
        .eq("is_active", true)
        .eq("is_deleted", false);
      for (const u of activeUsers || []) {
        activeUserIdSet.add(String(u.id));
      }
    }

    const rolesByModule: Record<string, any[]> = {};
    (allRoles || []).forEach((r) => {
      if (!rolesByModule[r.module_code]) rolesByModule[r.module_code] = [];
      rolesByModule[r.module_code].push(r);
    });

    const accessUserSetsByModule: Record<string, Set<string>> = {};
    for (const a of activeAccessRows) {
      const uid = String((a as any).user_id || "");
      if (!activeUserIdSet.has(uid)) continue;
      if (!accessUserSetsByModule[a.module_code]) {
        accessUserSetsByModule[a.module_code] = new Set<string>();
      }
      accessUserSetsByModule[a.module_code].add(uid);
    }

    const accessCountsByModule: Record<string, number> = {};
    for (const [modCode, set] of Object.entries(accessUserSetsByModule)) {
      accessCountsByModule[modCode] = set.size;
    }

    const summaries: ModuleSummaryData[] = manifests.map((m) => {
      const modRoles = rolesByModule[m.code] || [];
      const customizedCount = modRoles.filter((r) => r.is_customized).length;
      const hasStandard = modRoles.some((r) => r.role_code === "STANDARD");

      return {
        code: m.code,
        name: m.name,
        description: m.description,
        icon: m.icon,
        routePath: m.routePath,
        rbacAdminRoute: m.rbacAdminRoute,
        totalRoles: modRoles.length || m.roles.length,
        totalPermissions: m.permissions.length,
        customizedRolesCount: customizedCount,
        assignedUsersCount: accessCountsByModule[m.code] || 0,
        hasStandardRole: hasStandard,
      };
    });

    return {
      success: true,
      modules: summaries,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || "Failed to load modules RBAC summary",
    };
  }
}

export interface UniversalUserAssignmentRow {
  user_id: string;
  full_name: string;
  email: string;
  is_active: boolean;
  role_code: string;
  scope: { type: string; [key: string]: any };
  is_default: boolean;
}

export interface UniversalModuleRbacPayload {
  success: boolean;
  error?: string;
  manifest?: any;
  roles?: ModuleRoleData[];
  users?: Array<{ id: string; full_name: string; email: string; is_active: boolean }>;
  userAssignments?: UniversalUserAssignmentRow[];
  scopeEntities?: Array<{ id: string; label: string; kind: string; group?: string }>;
  auditLogs?: any[];
}

/**
 * Unified loader for <UniversalRbacConsole /> across ALL 9 modules.
 */
export async function getUniversalModuleRbacAction(
  moduleCode: string
): Promise<UniversalModuleRbacPayload> {
  try {
    await authorizeAdmin(moduleCode);

    const manifest = getModuleManifest(moduleCode);
    if (!manifest) {
      throw new Error(`Module manifest not registered for: ${moduleCode}`);
    }

    const supported = new Set(manifest.scopeConfig?.supportedTypes || ["all"]);

    const [
      rolesRes,
      umaRes,
      logsRes,
      projectsRes,
      deptsRes,
      vehiclesRes,
      workspacesRes,
      companiesRes,
    ] = await Promise.all([
      supabaseAdmin
        .from("module_roles")
        .select("role_code, name, description, permissions, is_system, policy_version, is_customized")
        .eq("module_code", moduleCode)
        .order("role_code"),
      supabaseAdmin
        .from("user_module_access")
        .select("user_id, role_code, scope, is_default, dashboard_key")
        .eq("module_code", moduleCode),
      supabaseAdmin
        .from("rbac_sync_audit_logs")
        .select("*")
        .eq("module_code", moduleCode)
        .order("executed_at", { ascending: false })
        .limit(15),
      supported.has("projects") || supported.has("departments_projects")
        ? moduleCode === "AUDIT_LENS"
          ? supabaseAdmin.from("audit_projects").select("id, name, code").order("name").limit(300)
          : moduleCode === "LIAISON"
          ? supabaseAdmin.from("liaison_projects").select("id, name, code").eq("is_deleted", false).order("name").limit(300)
          : moduleCode === "HOD_MEET"
          ? supabaseAdmin.from("hod_projects").select("id, name, code, group_id").eq("is_deleted", false).order("name").limit(300)
          : moduleCode === "ORG_BUDGET"
          ? supabaseAdmin.from("budget_projects").select("id, name, code").order("name").limit(300)
          : supabaseAdmin.from("dmac_projects").select("id, name, code").is("deleted_at", null).order("name").limit(300)
        : Promise.resolve({ data: [] as any[] }),
      supported.has("departments") || supported.has("departments_projects")
        ? supabaseAdmin.from("departments").select("id, name").eq("is_deleted", false).order("name").limit(300)
        : Promise.resolve({ data: [] as any[] }),
      supported.has("vehicles")
        ? supabaseAdmin.from("vehicles").select("id, registration_number, model").order("registration_number").limit(300)
        : Promise.resolve({ data: [] as any[] }),
      supported.has("workspaces")
        ? supabaseAdmin.from("workspaces").select("id, workspace_name").eq("is_deleted", false).order("workspace_name").limit(300)
        : Promise.resolve({ data: [] as any[] }),
      supported.has("companies")
        ? supabaseAdmin.from("companies").select("id, name").eq("is_deleted", false).order("name").limit(100)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    if (rolesRes.error) throw rolesRes.error;
    if (umaRes.error) throw umaRes.error;

    // Strict module-assigned-only user listing: fetch ONLY active users explicitly assigned to this module (`scope.type !== "none"`).
    const activeUmaRows = (umaRes.data || []).filter(
      (row: any) => String(row.scope?.type || "all").toLowerCase() !== "none"
    );
    const assignedUserIds = Array.from(
      new Set(activeUmaRows.map((row: any) => String(row.user_id || "")).filter(Boolean))
    );

    const assignedUsersData =
      assignedUserIds.length > 0
        ? (
            await supabaseAdmin
              .from("user_master")
              .select("id, full_name, email, is_active")
              .in("id", assignedUserIds)
              .eq("is_active", true)
              .eq("is_deleted", false)
              .order("full_name")
          ).data || []
        : [];

    const usersList = assignedUsersData.map((u: any) => ({
      id: u.id,
      full_name: u.full_name || u.email,
      email: u.email || "",
      is_active: u.is_active !== false,
    }));
    const userMap = new Map(usersList.map((u) => [u.id, u]));

    const countsMap: Record<string, number> = {};
    const assignmentsMap = new Map<string, UniversalUserAssignmentRow>();

    for (const row of activeUmaRows) {
      const uid = String(row.user_id);
      const u = userMap.get(uid);
      if (!u) continue;
      if (!assignmentsMap.has(uid)) {
        countsMap[row.role_code] = (countsMap[row.role_code] || 0) + 1;
        assignmentsMap.set(uid, {
          user_id: uid,
          full_name: u.full_name,
          email: u.email,
          is_active: u.is_active,
          role_code: row.role_code,
          scope: row.scope || { type: "all" },
          is_default: Boolean(row.is_default),
        });
      }
    }

    const roles: ModuleRoleData[] = (rolesRes.data || [])
      .map((r) => ({
        role_code: r.role_code,
        name: r.name,
        description: r.description || "",
        permissions: normalizeModulePermissionList(moduleCode, r.permissions),
        is_system: Boolean(r.is_system),
        policy_version: r.policy_version || 1,
        is_customized: Boolean(r.is_customized),
        user_count: countsMap[r.role_code] || 0,
      }))
      .sort((a, b) => {
        if (a.role_code === "STANDARD") return -1;
        if (b.role_code === "STANDARD") return 1;
        if (a.is_system && !b.is_system) return -1;
        if (!a.is_system && b.is_system) return 1;
        return a.name.localeCompare(b.name);
      });

    const hodGroupNames = new Map<string, string>();
    if (moduleCode === "HOD_MEET") {
      const { data: gRows } = await supabaseAdmin.from("hod_project_groups").select("id, name").eq("is_deleted", false);
      (gRows || []).forEach((g: any) => hodGroupNames.set(String(g.id), String(g.name || "")));
    }

    const scopeEntities: Array<{ id: string; label: string; kind: string; group?: string }> = [
      ...(projectsRes.data || []).map((p: any) => ({
        id: String(p.id),
        label: p.code ? `${p.code} — ${p.name}` : String(p.name || p.id),
        kind: "project",
        ...(moduleCode === "HOD_MEET" ? { group: (p.group_id && hodGroupNames.get(String(p.group_id))) || "Ungrouped" } : {}),
      })),
      ...(deptsRes.data || []).map((d: any) => ({
        id: String(d.id),
        label: String(d.name || d.id),
        kind: "department",
      })),
      ...(vehiclesRes.data || []).map((v: any) => ({
        id: String(v.id),
        label: [v.registration_number, v.model].filter(Boolean).join(" — ") || String(v.id),
        kind: "vehicle",
      })),
      ...(workspacesRes.data || []).map((w: any) => ({
        id: String(w.id),
        label: String(w.workspace_name || w.name || w.id),
        kind: "workspace",
      })),
      ...(companiesRes.data || []).map((c: any) => ({
        id: String(c.id),
        label: String(c.name || c.id),
        kind: "company",
      })),
    ];

    return {
      success: true,
      manifest,
      roles,
      users: usersList,
      userAssignments: Array.from(assignmentsMap.values()).sort((a, b) =>
        a.full_name.localeCompare(b.full_name)
      ),
      scopeEntities,
      auditLogs: logsRes.data || [],
    };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || `Failed to load Universal RBAC data for ${moduleCode}`,
    };
  }
}

export interface BatchRoleUpdateInput {
  roleCode: string;
  permissions: string[];
  defaultScope?: string;
}

export interface BatchUserAssignmentInput {
  userId: string;
  enabled: boolean;
  roleCode: string;
  scope: { type: string; [key: string]: any };
}

/**
 * Single atomic batch Save Changes action for <UniversalRbacConsole />.
 * Validates all dependencies strictly via dependency-rules.ts before writing,
 * commits role policies + user assignments cleanly, logs audit history,
 * invalidates all server caches, and bumps Postgres live permission versions.
 */
export async function saveUniversalModuleRbacBatchAction(input: {
  moduleCode: string;
  roleUpdates?: BatchRoleUpdateInput[];
  userUpdates?: BatchUserAssignmentInput[];
}): Promise<{ success: boolean; error?: string; modifiedRoles?: string[]; modifiedUsers?: number }> {
  try {
    const { moduleCode, roleUpdates = [], userUpdates = [] } = input;
    const { userId: actorId } = await authorizeAdmin(moduleCode);

    const manifest = getModuleManifest(moduleCode);
    if (!manifest) {
      throw new Error(`Module manifest not registered for: ${moduleCode}`);
    }

    if (roleUpdates.length === 0 && userUpdates.length === 0) {
      return { success: true, modifiedRoles: [], modifiedUsers: 0 };
    }

    // 1. Validate EVERY role payload strictly BEFORE executing any mutation
    const validatedRoles: Array<{ roleCode: string; cleanPerms: string[] }> = [];
    for (const upd of roleUpdates) {
      const cleanPerms = Array.from(new Set((upd.permissions || []).filter(Boolean)));
      const normalizedScope = normalizeDataScope(upd.defaultScope || manifest.scopeConfig?.defaultType || "all");
      if (normalizedScope === "NONE" && cleanPerms.length > 0) {
        throw new Error(
          `Role ${upd.roleCode}: Data Scope "No Access (NONE)" cannot retain active permissions.`
        );
      }
      const depCheck = validateFlatPermissionsAgainstManifest(manifest, cleanPerms, normalizedScope);
      if (!depCheck.valid) {
        throw new Error(depCheck.errors[0]?.message || `Dependency validation failed for ${upd.roleCode}`);
      }
      validatedRoles.push({ roleCode: upd.roleCode, cleanPerms });
    }

    // The same for people: a project-limited module takes "all" or a list of projects, nothing else
    if (manifest.scopeConfig?.perUser) {
      const allowed = getSupportedScopesForManifest(manifest);
      for (const ua of userUpdates) {
        const scope = normalizeDataScope(ua.scope?.type || "all");
        if (!ua.enabled || scope === "NONE") continue;
        if (!allowed.includes(scope)) throw new Error(`${manifest.name} access is for all projects or for chosen projects.`);
        if (scope === "PROJECTS" && !(Array.isArray(ua.scope.project_ids) && ua.scope.project_ids.length)) {
          throw new Error("Choose at least one project for each person limited to projects.");
        }
      }
    }

    // 2. Apply validated role updates atomically
    const modifiedRoles: string[] = [];
    for (const item of validatedRoles) {
      const { data: existing, error: fetchErr } = await supabaseAdmin
        .from("module_roles")
        .select("policy_version, permissions")
        .eq("module_code", moduleCode)
        .eq("role_code", item.roleCode)
        .single();

      if (fetchErr || !existing) {
        throw new Error(`Role ${item.roleCode} not found in ${moduleCode}.`);
      }

      const nextVersion = (existing.policy_version || 1) + 1;
      const { error: updateErr } = await supabaseAdmin
        .from("module_roles")
        .update({
          permissions: item.cleanPerms,
          policy_version: nextVersion,
          is_customized: true,
          updated_by: actorId,
        })
        .eq("module_code", moduleCode)
        .eq("role_code", item.roleCode);

      if (updateErr) throw updateErr;

      const defaultPerms = new Set(manifest.defaultPolicies[item.roleCode] || []);
      const cleanSet = new Set(item.cleanPerms);

      await supabaseAdmin
        .from("module_role_overrides")
        .delete()
        .eq("module_code", moduleCode)
        .eq("role_code", item.roleCode);

      const overridesToInsert: any[] = [];
      for (const perm of manifest.permissions) {
        const isGrantedInNew = cleanSet.has(perm.code);
        const isGrantedInDefault = defaultPerms.has(perm.code);
        if (isGrantedInNew !== isGrantedInDefault) {
          overridesToInsert.push({
            module_code: moduleCode,
            role_code: item.roleCode,
            permission_code: perm.code,
            is_granted: isGrantedInNew,
            overridden_by: actorId,
            notes: isGrantedInNew ? "Universal RBAC batch grant" : "Universal RBAC batch revoke",
          });
        }
      }
      if (overridesToInsert.length > 0) {
        await supabaseAdmin.from("module_role_overrides").insert(overridesToInsert);
      }

      await supabaseAdmin.from("rbac_sync_audit_logs").insert({
        module_code: moduleCode,
        previous_version: existing.policy_version || 1,
        new_version: nextVersion,
        added_permissions: item.cleanPerms.filter((p) => !(existing.permissions || []).includes(p)),
        modified_roles: [item.roleCode],
        sync_status: "SUCCESS",
        details: {
          action: "BATCH_SAVE_ROLE_POLICY",
          role_code: item.roleCode,
          new_count: item.cleanPerms.length,
        },
        executed_by: actorId,
      });

      modifiedRoles.push(item.roleCode);
    }

    // 3. Apply user assignment batch updates & keep legacy module tables synchronized
    const affectedUserIds = new Set<string>();
    const { data: modRow } = await supabaseAdmin
      .from("modules_master")
      .select("id")
      .eq("code", moduleCode)
      .maybeSingle();

    for (const ua of userUpdates) {
      affectedUserIds.add(ua.userId);
      const scopeType = String(ua.scope?.type || "all").toLowerCase();
      if (!ua.enabled || scopeType === "none") {
        await supabaseAdmin
          .from("user_module_access")
          .delete()
          .eq("user_id", ua.userId)
          .eq("module_code", moduleCode);

        if (modRow?.id) {
          await supabaseAdmin
            .from("user_modules")
            .delete()
            .eq("user_id", ua.userId)
            .eq("module_id", modRow.id);
        }
        if (moduleCode === "DESIGN_TRACKING") {
          await supabaseAdmin.from("design_user_access").delete().eq("user_id", ua.userId);
        } else if (moduleCode === "VEHICLE_DESK") {
          await supabaseAdmin.from("fleet_user_access").delete().eq("user_id", ua.userId);
        } else if (moduleCode === "ORG_BUDGET") {
          await supabaseAdmin.from("budget_members").delete().eq("user_id", ua.userId);
        }
        continue;
      }

      const { data: existingUma } = await supabaseAdmin
        .from("user_module_access")
        .select("id, scope")
        .eq("user_id", ua.userId)
        .eq("module_code", moduleCode)
        .limit(1);

      const existingRow = existingUma?.[0];
      const existingScopeType = String(existingRow?.scope?.type || "all").toLowerCase();
      if (!existingRow || existingScopeType === "none") {
        throw new Error(
          `User is not assigned to ${manifest.name}. Grant module access first in User Master (/users) or Module User Master (/masters/module-users).`
        );
      }

      const { error: uErr } = await supabaseAdmin
        .from("user_module_access")
        .update({
          role_code: ua.roleCode,
          scope: ua.scope,
          granted_by: actorId,
          granted_at: new Date().toISOString(),
        })
        .eq("user_id", ua.userId)
        .eq("module_code", moduleCode);
      if (uErr) throw uErr;

      if (modRow?.id) {
        await supabaseAdmin
          .from("user_modules")
          .upsert(
            { user_id: ua.userId, module_id: modRow.id, is_default: false },
            { onConflict: "user_id,module_id" }
          );
      }

      if (moduleCode === "DESIGN_TRACKING") {
        const rc = String(ua.roleCode).toUpperCase();
        const isAdmin = rc === "DESIGN_ADMIN";
        const isLead = isAdmin || rc === "DESIGN_LEAD";
        const isContrib = isLead || rc === "STANDARD";
        const projectIds =
          scopeType === "projects" && Array.isArray(ua.scope.project_ids)
            ? ua.scope.project_ids.map(String)
            : [];
        await supabaseAdmin.from("design_user_access").upsert(
          {
            user_id: ua.userId,
            design_role: rc,
            project_access_type: scopeType === "projects" ? "SPECIFIC" : "ALL",
            assigned_project_ids: projectIds,
            can_matrix_edit: isContrib,
            can_drawings_upload: isContrib,
            can_drawings_approve_gfc: isLead,
            can_transmittals_create: isContrib,
            can_rfis_manage: isContrib,
            can_masters_manage: isAdmin,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" }
        );
      } else if (moduleCode === "VEHICLE_DESK") {
        const rc = String(ua.roleCode).toUpperCase();
        const vehicleIds =
          scopeType === "vehicles" && Array.isArray(ua.scope.vehicle_ids)
            ? ua.scope.vehicle_ids.map(String)
            : [];
        await supabaseAdmin.from("fleet_user_access").upsert(
          {
            user_id: ua.userId,
            fleet_role: rc,
            scope_type: scopeType === "vehicles" ? "SPECIFIC_VEHICLES" : "ALL_VEHICLES",
            assigned_vehicle_ids: vehicleIds,
            can_manage_vehicles: rc === "FLEET_ADMIN",
            can_manage_drivers: rc === "FLEET_ADMIN" || rc === "FLEET_LEAD",
            can_dispatch_trips: rc === "FLEET_ADMIN" || rc === "FLEET_LEAD",
            can_manage_maintenance: rc !== "VIEWER",
            can_view_reports: true,
            can_manage_settings: rc === "FLEET_ADMIN",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" }
        );
      }
    }

    // 4. Unified Cache Invalidation & Realtime Permission Version Bump
    await invalidateAllAuthorizationCaches({
      moduleCode,
      userIds: affectedUserIds.size > 0 ? Array.from(affectedUserIds) : undefined,
      actorId,
    });

    revalidatePath("/rbac");
    revalidatePath("/users");
    if (manifest.rbacAdminRoute) {
      revalidatePath(manifest.rbacAdminRoute);
    }

    return {
      success: true,
      modifiedRoles,
      modifiedUsers: affectedUserIds.size,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || "Failed to save RBAC changes",
    };
  }
}
