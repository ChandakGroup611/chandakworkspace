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
  const [profileRes, rolesRes, permsRes, usersRes] = await Promise.all([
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
        department:departments(name),
        designation:designations!fk_user_master_designation(name),
        role:roles(name)
      `)
      .eq('is_deleted', false)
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

  // Policy (as defined in IAM): Super Admin, or anyone with a user-management permission
  // (USERS_VIEW / USERS_CREATE / USERS_UPDATE / USERS_DELETE / USERS_MANAGE), sees the whole user list;
  // everyone else sees only their own profile.
  const USER_ADMIN_PERMS = ['USERS_VIEW', 'USERS_CREATE', 'USERS_UPDATE', 'USERS_DELETE', 'USERS_MANAGE'];
  const canViewAll = isSuperAdmin || !!permsRes.data?.some(p => USER_ADMIN_PERMS.includes(p.permission_code));
  if (canViewAll) {
    return usersRes.data || [];
  }

  // Fallback: restrict to own profile only
  const allUsers = usersRes.data || [];
  const selfById = allUsers.filter(u => u.id === userId);
  if (selfById.length > 0) return selfById;

  const myEmail = profileRes.data?.email;
  if (myEmail) {
    const selfByEmail = allUsers.filter(u => u.email?.toLowerCase() === myEmail.toLowerCase());
    if (selfByEmail.length > 0) return selfByEmail;
  }

  return [];
}
