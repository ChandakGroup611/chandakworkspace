import { supabaseAdmin } from "@/lib/supabase/service_role";
import type { ModuleCode } from "./module-access";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ModuleEntityScopeFilter {
  projectId?: string | number | null;
  departmentId?: string | null;
  workspaceId?: string | null;
  vehicleId?: string | null;
  companyId?: string | number | null;
}

export interface ModuleScopedUser {
  id: string;
  full_name: string;
  email: string | null;
  user_code: string | null;
  profile_photo: string | null;
  department_id: string | null;
  department_name: string | null;
  designation_id: string | null;
  role_code: string | null;
  scope: Record<string, any> | null;
  access_source: "user_module_access" | "legacy_user_modules" | "super_admin";
}

export interface GetModuleScopedUsersOptions {
  /** Whether Super Admins without explicit module access rows should also be listed. Default: false (strict module assignment). */
  includeSuperAdmins?: boolean;
  /** Optional entity/data scope filter (projectId, departmentId, workspaceId, vehicleId, companyId). */
  entityScope?: ModuleEntityScopeFilter;
  limit?: number;
}

function doesScopeMatchEntity(
  scope: Record<string, any> | null | undefined,
  userDepartmentId: string | null | undefined,
  isSuper: boolean,
  entityScope?: ModuleEntityScopeFilter
): boolean {
  if (!entityScope) return true;
  if (isSuper) return true;

  const scopeType = String(scope?.type || "all").toLowerCase();
  if (scopeType === "none") return false;
  if (scopeType === "all" || !scope) return true;

  if (
    entityScope.projectId !== undefined &&
    entityScope.projectId !== null &&
    String(entityScope.projectId).trim() !== ""
  ) {
    if (scopeType === "projects" || scopeType === "departments_projects") {
      const pIds = (scope.project_ids || scope.projectIds || []).map(String);
      if (!pIds.includes(String(entityScope.projectId))) return false;
    }
  }

  if (entityScope.departmentId && String(entityScope.departmentId).trim() !== "") {
    if (
      scopeType === "departments" ||
      scopeType === "department" ||
      scopeType === "own_department" ||
      scopeType === "departments_projects"
    ) {
      const dIds = (scope.department_ids || scope.departmentIds || []).map(String);
      if (dIds.length > 0) {
        if (!dIds.includes(String(entityScope.departmentId))) return false;
      } else if (scopeType === "department" || scopeType === "own_department") {
        if (String(userDepartmentId || "") !== String(entityScope.departmentId)) return false;
      } else {
        return false;
      }
    }
  }

  if (entityScope.workspaceId && String(entityScope.workspaceId).trim() !== "") {
    if (scopeType === "workspaces") {
      const wIds = (scope.workspace_ids || scope.workspaceIds || []).map(String);
      if (!wIds.includes(String(entityScope.workspaceId))) return false;
    }
  }

  if (entityScope.vehicleId && String(entityScope.vehicleId).trim() !== "") {
    if (scopeType === "vehicles") {
      const vIds = (scope.vehicle_ids || scope.vehicleIds || []).map(String);
      if (!vIds.includes(String(entityScope.vehicleId))) return false;
    }
  }

  if (
    entityScope.companyId !== undefined &&
    entityScope.companyId !== null &&
    String(entityScope.companyId).trim() !== ""
  ) {
    if (scopeType === "companies") {
      const cIds = (scope.company_ids || scope.companyIds || []).map(String);
      if (!cIds.includes(String(entityScope.companyId))) return false;
    }
  }

  return true;
}

/**
 * Returns ONLY active, non-deleted users who have granted access to `moduleCode`.
 * Uses `user_module_access` as the authoritative source (`scope.type !== "none"`),
 * falling back to legacy `user_modules` only for users with zero rows in `user_module_access`.
 * Never uses module-specific legacy tables (design_user_access, fleet_user_access, budget_members)
 * so revoked access is always immediately enforced.
 */
export async function getModuleScopedUsers(
  moduleCode: ModuleCode,
  options?: GetModuleScopedUsersOptions
): Promise<ModuleScopedUser[]> {
  const limit = options?.limit ?? 1000;
  const includeSuperAdmins = options?.includeSuperAdmins ?? false;

  const [umaRes, modRes, usersRes] = await Promise.all([
    supabaseAdmin
      .from("user_module_access")
      .select("user_id, module_code, role_code, scope")
      .eq("module_code", moduleCode)
      .limit(5000),
    supabaseAdmin
      .from("modules_master")
      .select("id, code")
      .eq("code", moduleCode)
      .maybeSingle(),
    supabaseAdmin
      .from("user_master")
      .select(
        "id, full_name, email, user_code, profile_photo, department_id, designation_id, role_id, roles:role_id(code), department:departments(name)"
      )
      .eq("is_active", true)
      .eq("is_deleted", false)
      .order("full_name", { ascending: true })
      .limit(limit),
  ]);

  const roleByUserId = new Map<
    string,
    { roleCode: string | null; scope: Record<string, any> | null; source: ModuleScopedUser["access_source"] }
  >();
  const deniedForModule = new Set<string>();

  for (const row of umaRes.data || []) {
    const uid = String(row.user_id || "");
    if (!uid) continue;
    const scopeObj = (row.scope && typeof row.scope === "object" ? row.scope : { type: "all" }) as Record<string, any>;
    const scopeType = String(scopeObj?.type || "all").toLowerCase();
    if (scopeType === "none") {
      deniedForModule.add(uid);
      roleByUserId.delete(uid);
    } else {
      deniedForModule.delete(uid);
      roleByUserId.set(uid, {
        roleCode: row.role_code || "STANDARD",
        scope: scopeObj,
        source: "user_module_access",
      });
    }
  }

  // Legacy user_modules fallback ONLY for users who do not yet have ANY user_module_access row in any module
  if (modRes.data?.id) {
    const { data: legacyRows } = await supabaseAdmin
      .from("user_modules")
      .select("user_id")
      .eq("module_id", modRes.data.id)
      .limit(3000);
    const candidateLegacyIds = Array.from(
      new Set(
        (legacyRows || [])
          .map((lr: any) => String(lr.user_id || ""))
          .filter((uid) => Boolean(uid) && !roleByUserId.has(uid) && !deniedForModule.has(uid))
      )
    );
    if (candidateLegacyIds.length > 0) {
      const { data: migratedRows } = await supabaseAdmin
        .from("user_module_access")
        .select("user_id")
        .in("user_id", candidateLegacyIds);
      const migratedSet = new Set((migratedRows || []).map((m: any) => String(m.user_id)));
      for (const uid of candidateLegacyIds) {
        if (!migratedSet.has(uid)) {
          roleByUserId.set(uid, {
            roleCode: "STANDARD",
            scope: { type: "all" },
            source: "legacy_user_modules",
          });
        }
      }
    }
  }

  const superAdminIds = new Set<string>();
  const { data: secRoles } = await supabaseAdmin
    .from("user_roles")
    .select("user_id, roles:role_id(code)")
    .limit(500);
  for (const sr of secRoles || []) {
    const code = String((Array.isArray(sr.roles) ? sr.roles[0]?.code : (sr.roles as any)?.code) || "").toUpperCase();
    if (code === "SUPER_ADMIN" || code === "ROLE_SUPER_ADMIN") {
      superAdminIds.add(String(sr.user_id));
    }
  }
  for (const u of usersRes.data || []) {
    const pCode = String((Array.isArray(u.roles) ? u.roles[0]?.code : (u.roles as any)?.code) || "").toUpperCase();
    if (pCode === "SUPER_ADMIN" || pCode === "ROLE_SUPER_ADMIN") {
      superAdminIds.add(u.id);
    }
  }

  const out: ModuleScopedUser[] = [];
  for (const u of usersRes.data || []) {
    if (deniedForModule.has(u.id)) continue;
    const explicit = roleByUserId.get(u.id);
    const isSuper = superAdminIds.has(u.id);
    const allowedViaSuper = includeSuperAdmins && isSuper;
    if (!explicit && !allowedViaSuper) continue;

    const effectiveScope = explicit?.scope || { type: "all" };
    if (!doesScopeMatchEntity(effectiveScope, u.department_id, isSuper, options?.entityScope)) {
      continue;
    }

    const deptObj = Array.isArray(u.department) ? u.department[0] : u.department;
    out.push({
      id: u.id,
      full_name: u.full_name || u.email || "—",
      email: u.email || null,
      user_code: u.user_code || null,
      profile_photo: u.profile_photo || null,
      department_id: u.department_id || null,
      department_name: deptObj?.name || null,
      designation_id: u.designation_id || null,
      role_code: explicit?.roleCode || (allowedViaSuper ? "SUPER_ADMIN" : null),
      scope: effectiveScope,
      access_source: explicit?.source || "super_admin",
    });
  }

  return out;
}

/**
 * Authoritative backend write guard: asserts every target user ID is active, non-deleted,
 * granted `moduleCode` access, and (if provided) matches `entityScope`.
 * Users listed in `existingAllowedIds` are skipped so historical records can still be edited
 * on unrelated fields without unassigning legacy data unexpectedly.
 */
export async function assertUsersHaveModuleAccess(
  moduleCode: ModuleCode,
  userIds: (string | null | undefined)[],
  options?: {
    includeSuperAdmins?: boolean;
    entityScope?: ModuleEntityScopeFilter;
    existingAllowedIds?: Iterable<string>;
    label?: string;
  }
): Promise<{ ok: true } | { ok: false; error: string; invalidIds: string[] }> {
  const existingSet = new Set(Array.from(options?.existingAllowedIds || []).filter(Boolean));
  const candidateIds = Array.from(
    new Set(
      (userIds || [])
        .map((id) => (typeof id === "string" ? id.trim() : ""))
        .filter((id) => UUID_RE.test(id) && !existingSet.has(id))
    )
  );

  if (candidateIds.length === 0) return { ok: true };

  const scopedUsers = await getModuleScopedUsers(moduleCode, {
    includeSuperAdmins: options?.includeSuperAdmins ?? false,
    entityScope: options?.entityScope,
    limit: 2000,
  });
  const allowedSet = new Set(scopedUsers.map((u) => u.id));
  const invalidIds = candidateIds.filter((id) => !allowedSet.has(id));

  if (invalidIds.length === 0) return { ok: true };

  const { data: badUsers } = await supabaseAdmin
    .from("user_master")
    .select("id, full_name, email")
    .in("id", invalidIds);
  const badNames = (badUsers || [])
    .map((u: any) => u.full_name || u.email || u.id)
    .filter(Boolean);
  const who = badNames.length > 0 ? ` (${badNames.join(", ")})` : "";
  const targetLabel = options?.label || "Selected user(s)";
  return {
    ok: false,
    invalidIds,
    error: `${targetLabel}${who} do not have active ${moduleCode} access within this scope.`,
  };
}
