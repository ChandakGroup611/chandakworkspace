import { supabaseAdmin } from "@/lib/supabase/service_role";

export interface DesignScopedUserRow {
  id: string;
  fullName: string;
  email: string;
  isActive: boolean;
  roleCode: string;
  designDepartmentId: string | null;
  designDepartmentCode: string | null;
  designDepartmentName: string | null;
  coreDepartmentId: string | null;
  coreDepartmentName: string | null;
  displayDepartmentName: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolves a Chandak Workspace department ID to its equivalent dedicated Design Department ID.
 * Used when inviting a user or granting DESIGN_TRACKING module access so every Design user
 * inherits a matching Design Department automatically.
 */
export async function resolveDesignDepartmentIdForCoreDepartment(
  coreDepartmentId?: string | null
): Promise<string | null> {
  if (!coreDepartmentId || !UUID_RE.test(coreDepartmentId)) return null;
  const [{ data: cd }, { data: designDepts }] = await Promise.all([
    supabaseAdmin
      .from("departments")
      .select("id, code, name")
      .eq("id", coreDepartmentId)
      .maybeSingle(),
    supabaseAdmin
      .from("design_departments")
      .select("id, code, name")
      .eq("is_deleted", false)
      .eq("is_active", true),
  ]);
  if (!cd || !designDepts?.length) return null;

  const coreCode = String(cd.code || "").trim().toUpperCase();
  const coreName = String(cd.name || "").trim().toUpperCase();
  const normalizedCode = coreCode === "INTERNAL AUDIT" ? "AUDIT" : coreCode;

  const exact = designDepts.find(
    (d: any) =>
      String(d.code || "").trim().toUpperCase() === normalizedCode ||
      String(d.name || "").trim().toUpperCase() === coreName
  );
  return exact ? String(exact.id) : null;
}

/**
 * Resolves a user's active Design Department ID from design_user_access first,
 * falling back to matching their Chandak Workspace department into design_departments.
 */
export async function resolveUserDesignDepartmentId(userId: string): Promise<string | null> {
  if (!userId || !UUID_RE.test(userId)) return null;
  const [{ data: dua }, { data: um }] = await Promise.all([
    supabaseAdmin
      .from("design_user_access")
      .select("design_department_id")
      .eq("user_id", userId)
      .maybeSingle(),
    supabaseAdmin
      .from("user_master")
      .select("department_id")
      .eq("id", userId)
      .maybeSingle(),
  ]);
  if (dua?.design_department_id) return String(dua.design_department_id);
  return resolveDesignDepartmentIdForCoreDepartment(um?.department_id || null);
}

/**
 * Fetches users explicitly granted active access to DESIGN_TRACKING via user_module_access
 * (canonical source of truth via getModuleScopedUsers), optionally narrowed by projectId
 * and optionally including historical IDs already saved on existing records.
 * NEVER resurrects revoked users from legacy design_user_access rows.
 */
export async function getDesignModuleUsers(opts?: {
  includeUserIds?: string[];
  includeInactive?: boolean;
  projectId?: string | null;
}): Promise<DesignScopedUserRow[]> {
  const { getModuleScopedUsers } = await import("@/lib/permissions/module-users");
  const [scopedUsers, { data: duaRows }, { data: deptRows }, { data: coreDeptRows }] = await Promise.all([
    getModuleScopedUsers("DESIGN_TRACKING", {
      includeSuperAdmins: false,
      entityScope: opts?.projectId ? { projectId: opts.projectId } : undefined,
      limit: 2000,
    }),
    supabaseAdmin
      .from("design_user_access")
      .select("user_id, design_role, design_department_id"),
    supabaseAdmin
      .from("design_departments")
      .select("id, code, name")
      .eq("is_deleted", false),
    supabaseAdmin
      .from("departments")
      .select("id, code, name"),
  ]);

  const roleByUser = new Map<string, string>();
  const activeScopedIds = new Set<string>();
  for (const su of scopedUsers) {
    activeScopedIds.add(su.id);
    roleByUser.set(su.id, String(su.role_code || "VIEWER"));
  }

  // design_user_access is metadata ONLY (design_department_id), NEVER grants access on its own.
  const duaByUser = new Map<string, { role: string; designDepartmentId: string | null }>();
  for (const row of duaRows || []) {
    if (row.user_id) {
      duaByUser.set(row.user_id, {
        role: String(row.design_role || "VIEWER"),
        designDepartmentId: row.design_department_id || null,
      });
    }
  }

  const extraIds = (opts?.includeUserIds || []).filter((id) => Boolean(id) && UUID_RE.test(id));
  const idSet = new Set<string>([...activeScopedIds, ...extraIds]);

  if (idSet.size === 0) return [];

  let userQuery = supabaseAdmin
    .from("user_master")
    .select("id, full_name, email, is_active, is_deleted, department_id")
    .in("id", Array.from(idSet))
    .order("full_name", { ascending: true });

  if (!opts?.includeInactive) {
    userQuery = userQuery.eq("is_active", true).eq("is_deleted", false);
  }

  const { data: users } = await userQuery;
  const deptMap = new Map<string, { id: string; code: string; name: string }>(
    (deptRows || []).map((d: any) => [String(d.id), { id: String(d.id), code: String(d.code || ""), name: String(d.name || "") }])
  );
  const designDeptsList = Array.from(deptMap.values());
  const coreDeptMap = new Map<string, { id: string; code: string; name: string }>(
    (coreDeptRows || []).map((cd: any) => [String(cd.id), { id: String(cd.id), code: String(cd.code || ""), name: String(cd.name || "") }])
  );

  return (users || []).map((u: any) => {
    const dua = duaByUser.get(u.id);
    const coreDeptId = u.department_id ? String(u.department_id) : null;
    const coreDept = coreDeptId ? coreDeptMap.get(coreDeptId) : undefined;

    let deptId: string | null = dua?.designDepartmentId && deptMap.has(dua.designDepartmentId) ? dua.designDepartmentId : null;
    if (!deptId && coreDept) {
      const coreCode = coreDept.code.trim().toUpperCase();
      const coreName = coreDept.name.trim().toUpperCase();
      const normalizedCode = coreCode === "INTERNAL AUDIT" ? "AUDIT" : coreCode;
      const matched = designDeptsList.find(
        (dd) => dd.code.trim().toUpperCase() === normalizedCode || dd.name.trim().toUpperCase() === coreName
      );
      if (matched) deptId = matched.id;
    }

    const dept = deptId ? deptMap.get(deptId) : undefined;
    const displayDepartmentName = dept?.name || coreDept?.name || "Unassigned";
    return {
      id: u.id,
      fullName: u.full_name || u.email || "User",
      email: u.email || "",
      isActive: u.is_active !== false,
      roleCode: roleByUser.get(u.id) || dua?.role || "VIEWER",
      designDepartmentId: deptId,
      designDepartmentCode: dept?.code || null,
      designDepartmentName: dept?.name || null,
      coreDepartmentId: coreDeptId,
      coreDepartmentName: coreDept?.name || null,
      displayDepartmentName,
    };
  });
}
