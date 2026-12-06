import { supabaseAdmin } from "@/lib/supabase/service_role";
import type { ModuleCode } from "./module-access";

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
  access_source: "user_module_access" | "legacy_user_modules" | "super_admin";
}

export interface GetModuleScopedUsersOptions {
  /** Whether Super Admins without explicit module access rows should also be listed. Default: false (strict module assignment). */
  includeSuperAdmins?: boolean;
  limit?: number;
}

/**
 * Returns ONLY active, non-deleted users who have granted access to `moduleCode`.
 * Uses `user_module_access` as the primary authoritative source (`scope.type !== "none"`),
 * falling back to legacy `user_modules` only for users with zero rows in `user_module_access`.
 */
export async function getModuleScopedUsers(
  moduleCode: ModuleCode,
  options?: GetModuleScopedUsersOptions
): Promise<ModuleScopedUser[]> {
  const limit = options?.limit ?? 1000;
  const includeSuperAdmins = options?.includeSuperAdmins ?? false;

  const [umaRes, modRes, usersRes, extraRes] = await Promise.all([
    supabaseAdmin
      .from("user_module_access")
      .select("user_id, module_code, role_code, scope")
      .limit(5000),
    supabaseAdmin
      .from("modules_master")
      .select("id, code")
      .eq("code", moduleCode)
      .maybeSingle(),
    supabaseAdmin
      .from("user_master")
      .select("id, full_name, email, user_code, profile_photo, department_id, designation_id, role_id, roles:role_id(code), department:departments(name)")
      .eq("is_active", true)
      .eq("is_deleted", false)
      .order("full_name", { ascending: true })
      .limit(limit),
    moduleCode === "DESIGN_TRACKING"
      ? supabaseAdmin.from("design_user_access").select("user_id, role_code").eq("is_active", true)
      : moduleCode === "VEHICLE_DESK"
        ? supabaseAdmin.from("fleet_user_access").select("user_id, role_code").eq("is_active", true)
        : moduleCode === "ORG_BUDGET"
          ? supabaseAdmin.from("budget_members").select("user_id, role_code")
          : Promise.resolve({ data: null } as any),
  ]);

  const usersWithExplicitUma = new Set<string>();
  const roleByUserId = new Map<string, { roleCode: string | null; source: ModuleScopedUser["access_source"] }>();
  const deniedForModule = new Set<string>();

  for (const row of umaRes.data || []) {
    const uid = String(row.user_id || "");
    if (!uid) continue;
    usersWithExplicitUma.add(uid);
    if (row.module_code === moduleCode) {
      const scopeType = String((row.scope as any)?.type || "all").toLowerCase();
      if (scopeType === "none") {
        deniedForModule.add(uid);
      } else {
        deniedForModule.delete(uid);
        roleByUserId.set(uid, {
          roleCode: row.role_code || "STANDARD",
          source: "user_module_access",
        });
      }
    }
  }

  // Legacy user_modules fallback ONLY for users who do not yet have any user_module_access rows
  if (modRes.data?.id) {
    const { data: legacyRows } = await supabaseAdmin
      .from("user_modules")
      .select("user_id")
      .eq("module_id", modRes.data.id)
      .limit(3000);
    for (const lr of legacyRows || []) {
      const uid = String(lr.user_id || "");
      if (!uid || usersWithExplicitUma.has(uid) || roleByUserId.has(uid)) continue;
      roleByUserId.set(uid, { roleCode: "STANDARD", source: "legacy_user_modules" });
    }
  }

  // Module-specific legacy access tables fallback for un-migrated users
  if (extraRes?.data) {
    for (const er of extraRes.data as any[]) {
      const uid = String(er.user_id || "");
      if (!uid || usersWithExplicitUma.has(uid) || roleByUserId.has(uid)) continue;
      roleByUserId.set(uid, { roleCode: er.role_code || "STANDARD", source: "legacy_user_modules" });
    }
  }

  let superAdminIds = new Set<string>();
  if (includeSuperAdmins) {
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
  } else {
    superAdminIds = new Set<string>();
  }

  const out: ModuleScopedUser[] = [];
  for (const u of usersRes.data || []) {
    if (deniedForModule.has(u.id)) continue;
    const explicit = roleByUserId.get(u.id);
    const isSuper = includeSuperAdmins && superAdminIds.has(u.id) && !usersWithExplicitUma.has(u.id);
    if (!explicit && !isSuper) continue;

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
      role_code: explicit?.roleCode || (isSuper ? "SUPER_ADMIN" : null),
      access_source: explicit?.source || "super_admin",
    });
  }

  return out;
}
