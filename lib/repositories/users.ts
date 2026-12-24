import { supabaseAdmin } from '@/lib/supabase/service_role';

// =========================================================================
// REPOSITORY LAYER: USERS
// =========================================================================

export async function checkIsSuperAdmin(userId: string): Promise<boolean> {
  const [profileRes, rolesRes, permsRes, emailRes] = await Promise.all([
    supabaseAdmin.from("user_master").select("id, email, role_id, role:roles(code)").eq("id", userId).maybeSingle(),
    supabaseAdmin.from("user_roles").select("role:roles!inner(code)").eq("user_id", userId),
    supabaseAdmin.from("user_permissions_snapshot").select("permission_code").eq("user_id", userId),
    supabaseAdmin.from("user_master").select("email").eq("id", userId).maybeSingle()
  ]);

  const myProfile = profileRes.data;
  if (myProfile) {
    const roleCode = Array.isArray(myProfile.role) ? myProfile.role[0]?.code : (myProfile.role as any)?.code;
    if (roleCode?.toUpperCase() === "SUPER_ADMIN" || roleCode?.toUpperCase() === "ROLE_SUPER_ADMIN") return true;
  }

  if (rolesRes.data) {
    for (const ur of rolesRes.data) {
      const role = ur.role as any;
      const roleCode = Array.isArray(role) ? role[0]?.code : role?.code;
      if (roleCode?.toUpperCase() === "SUPER_ADMIN" || roleCode?.toUpperCase() === "ROLE_SUPER_ADMIN") return true;
    }
  }

  if (permsRes.data?.some(p => p.permission_code === 'SUPER_ADMIN')) return true;

  // Super-admin comes only from the database role (user_master / roles), never from user_metadata (which a user can edit on their own account) or a list of email addresses.
  return false;
}

export async function getVisibleUsers(userId: string, isSuperAdminOverride?: boolean) {
  // Fetch ALL users and authorization context CONCURRENTLY to eliminate any sequential query building
  const [profileRes, rolesRes, permsRes, usersRes, moduleAccessRes] = await Promise.all([
    supabaseAdmin.from("user_master").select("id, email, role_id, role:roles(code)").eq("id", userId).maybeSingle(),
    supabaseAdmin.from("user_roles").select("role:roles!inner(code)").eq("user_id", userId),
    supabaseAdmin.from("user_permissions_snapshot").select("permission_code").eq("user_id", userId),
    supabaseAdmin
      .from('user_master')
      .select(`
        id,
        user_code,
        full_name,
        email,
        profile_photo,
        is_active,
        is_workspace_user,
        invited_at,
        invited_by,
        reporting_level,
        manager_id,
        level2_manager_id,
        level3_manager_id,
        department_id,
        designation_id,
        role_id,
        microsoft_id,
        user_principal_name,
        mail_nickname,
        first_name,
        last_name,
        job_title,
        department_name,
        office_location,
        mobile_phone,
        business_phone,
        company_name,
        employee_id,
        employee_type,
        street_address,
        city,
        state,
        postal_code,
        country,
        preferred_language,
        usage_location,
        ms_manager_name,
        ms_manager_email,
        ms_account_enabled,
        ms_profile_synced_at,
        created_at,
        updated_at,
        department:departments(name),
        designation:designations!fk_user_master_designation(name),
        role:roles(name)
      `)
      .eq('is_deleted', false),
    supabaseAdmin
      .from('user_module_access')
      .select('user_id, module_code, scope')
  ]);

  let isSuperAdmin = isSuperAdminOverride ?? false;

  if (!isSuperAdmin) {
    const myProfile = profileRes.data;

    // Check SUPER_ADMIN via user_master role_id
    if (myProfile) {
      const roleCode = Array.isArray(myProfile.role) ? myProfile.role[0]?.code : (myProfile.role as any)?.code;
      if (roleCode?.toUpperCase() === "SUPER_ADMIN" || roleCode?.toUpperCase() === "ROLE_SUPER_ADMIN") {
        isSuperAdmin = true;
      }
    }

    // Also check user_roles table mapping
    if (!isSuperAdmin && rolesRes.data) {
      for (const ur of rolesRes.data) {
        const role = ur.role as any;
        const roleCode = Array.isArray(role) ? role[0]?.code : role?.code;
        if (roleCode?.toUpperCase() === "SUPER_ADMIN" || roleCode?.toUpperCase() === "ROLE_SUPER_ADMIN") {
          isSuperAdmin = true;
          break;
        }
      }
    }

    // Check user_permissions_snapshot
    if (!isSuperAdmin && permsRes.data?.some(p => p.permission_code === 'SUPER_ADMIN')) {
      isSuperAdmin = true;
    }

    // Super-admin comes only from the database role (user_master / roles), never from user_metadata (which a user can edit on their own account) or a list of email addresses.
  }

  if (usersRes.error) throw usersRes.error;

  const moduleMap = new Map<string, Set<string>>();
  for (const row of moduleAccessRes.data || []) {
    const uid = String((row as any).user_id || "");
    const code = String((row as any).module_code || "");
    const scopeType = String((row as any).scope?.type || "all").toLowerCase();
    if (!uid || !code || scopeType === "none") continue;
    if (!moduleMap.has(uid)) moduleMap.set(uid, new Set());
    moduleMap.get(uid)!.add(code);
  }

  const enrichedUsers = (usersRes.data || []).map((u: any) => {
    const codes = Array.from(moduleMap.get(u.id) || []);
    return {
      ...u,
      assigned_module_codes: codes,
      assigned_module_count: codes.length,
    };
  });

  // Sort newly synced / newly created records first, then alphabetical by full_name
  enrichedUsers.sort((a: any, b: any) => {
    const tA = new Date(a.ms_profile_synced_at || a.created_at || 0).getTime();
    const tB = new Date(b.ms_profile_synced_at || b.created_at || 0).getTime();
    if (tB !== tA) return tB - tA;
    return String(a.full_name || "").localeCompare(String(b.full_name || ""));
  });

  // Policy (as defined in IAM): Super Admin, or anyone with a user-management permission
  // (USERS_VIEW / USERS_CREATE / USERS_UPDATE / USERS_DELETE / USERS_MANAGE), sees the whole user list;
  // everyone else sees only their own profile.
  const USER_ADMIN_PERMS = ['USERS_VIEW', 'USERS_CREATE', 'USERS_UPDATE', 'USERS_DELETE', 'USERS_MANAGE'];
  const canViewAll = isSuperAdmin || !!permsRes.data?.some(p => USER_ADMIN_PERMS.includes(p.permission_code));
  if (canViewAll) {
    return enrichedUsers;
  }

  // Fallback: restrict to own profile only
  const selfById = enrichedUsers.filter(u => u.id === userId);
  if (selfById.length > 0) return selfById;

  const myEmail = profileRes.data?.email;
  if (myEmail) {
    const selfByEmail = enrichedUsers.filter(u => u.email?.toLowerCase() === myEmail.toLowerCase());
    if (selfByEmail.length > 0) return selfByEmail;
  }

  return [];
}
