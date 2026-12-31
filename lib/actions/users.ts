"use server";

import { createClient as createServerClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { CORPORATE_DOMAIN_ERROR, isAllowedCorporateEmail } from "@/lib/auth/domain-validation";
import { finishRoleChange, rolesGivenBy, whyRoleRefused } from "@/lib/users/role";
import { ROLE_MESSAGES } from "@/lib/users/role-rules";
import { setUserManager } from "@/lib/users/manager";

// Admin client that uses service role key to bypass RLS and perform Auth updates
const getAdminClient = () => {
  return supabaseAdmin;
};

export async function saveUserAction(editUserId: string | null, payload: any, password?: string) {
  // A save that doesn't mention the role or L2 (such as deactivating someone) keeps what is set
  const roleGiven = payload?.role_id !== undefined;
  const level2Given = payload?.level2_manager_id !== undefined;
  // Reporting line: saved on its own, for a Super Admin only (see setUserManager). Others keep what is set.
  const managerGiven = payload && payload.manager_id !== undefined;
  // Sanitize empty string UUIDs to null to avoid database type syntax errors
  if (payload) {
    payload.role_id = (payload.role_id && payload.role_id.trim()) ? payload.role_id : null;
    payload.department_id = (payload.department_id && payload.department_id.trim()) ? payload.department_id : null;
    payload.designation_id = (payload.designation_id && payload.designation_id.trim()) ? payload.designation_id : null;
    payload.manager_id = (payload.manager_id && payload.manager_id.trim()) ? payload.manager_id : null;
    payload.level2_manager_id = (payload.level2_manager_id && payload.level2_manager_id.trim()) ? payload.level2_manager_id : null;
    payload.level3_manager_id = (payload.level3_manager_id && payload.level3_manager_id.trim()) ? payload.level3_manager_id : null;
    const lvl = String(payload.reporting_level || "L1").trim().toUpperCase();
    payload.reporting_level = (lvl === "L2" || lvl === "L3" || lvl === "L4") ? lvl : "L1";
  }

  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  // 1. Authenticate the caller
  const { data: { user: authUser }, error: authError } = await supabase.auth.getUser();
  if (authError || !authUser) {
    return { success: false, error: "Unauthenticated request. Please log in." };
  }

  // 2. Authorize the caller (Must be SUPER_ADMIN or have USERS_CREATE/USERS_UPDATE/USERS_MANAGE permission)
  const { hasPermission } = await import('@/lib/permissions');
  // User master rules (as defined in IAM): create = USERS_CREATE, edit = USERS_UPDATE, USERS_MANAGE = both.
  const isCallerSuper = await hasPermission(authUser.id, 'SUPER_ADMIN');
  let isCallerAdmin = isCallerSuper ||
                      await hasPermission(authUser.id, 'USERS_MANAGE') ||
                      (editUserId ? await hasPermission(authUser.id, 'USERS_UPDATE') : await hasPermission(authUser.id, 'USERS_CREATE'));

  // Self-deactivation guard: users cannot deactivate their own account
  if (editUserId === authUser.id && payload?.is_active === false) {
    return { success: false, error: "Unauthorized: users cannot deactivate their own account." };
  }

  if (!isCallerAdmin && editUserId !== authUser.id) {
    return { success: false, error: "Unauthorized: You do not have permissions to manage other user records." };
  }

  // Role: the Super Admin, or the person's L1 or L2, within their own access (lib/users/role-rules.ts)
  if (isCallerAdmin && roleGiven) {
    const refused = await whyRoleRefused({ id: authUser.id, isSuperAdmin: isCallerSuper }, editUserId, payload.role_id);
    if (refused) return { success: false, error: refused };
  }

  const isServiceRoleAvailable = !!process.env.SUPABASE_SERVICE_ROLE_KEY;
  const adminClient = getAdminClient();
  const targetClient = isServiceRoleAvailable ? adminClient : supabase;

  // 3. Perform the Mutation
  let savedUserId: string | null = editUserId;
  if (editUserId) {
    // ── UPDATE EXISTING USER ──
    
    // A. Update in Supabase Auth if password or email is changed and different
    const authUpdates: any = {};
    
    // Fetch existing email, role_id, and active status to verify difference
    const { data: existingUser } = await targetClient
      .from("user_master")
      .select("email, role_id, is_active, manager_id, level2_manager_id")
      .eq("id", editUserId)
      .single();

    // An L1 or L2 can change the person's role, so nobody but a Super Admin makes themselves one
    if (isCallerAdmin && !isCallerSuper && (
      (payload.manager_id === authUser.id && existingUser?.manager_id !== authUser.id) ||
      (payload.level2_manager_id === authUser.id && existingUser?.level2_manager_id !== authUser.id)
    )) {
      return { success: false, error: ROLE_MESSAGES.ownTeam };
    }

    // First, so a refused manager (a loop) stops the save before anything else is written
    if (isCallerSuper && managerGiven && existingUser && existingUser.manager_id !== payload.manager_id) {
      const res = await setUserManager({ userId: editUserId, managerId: payload.manager_id, actorId: authUser.id, source: "users" });
      if (!res.ok) return { success: false, error: res.error };
    }

    if (isCallerAdmin) {
      if (payload.email && payload.email.trim().toLowerCase() !== String(existingUser?.email || "").trim().toLowerCase()) {
        if (!isAllowedCorporateEmail(payload.email)) {
          return { success: false, error: CORPORATE_DOMAIN_ERROR };
        }
        authUpdates.email = payload.email.trim().toLowerCase();
      }
      if (password && password.trim()) {
        authUpdates.password = password.trim();
      }
    }

    if (Object.keys(authUpdates).length > 0) {
      if (isServiceRoleAvailable) {
        const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(editUserId, authUpdates);
        if (authUpdateError) {
          console.error("[Server Action] Auth update error:", authUpdateError);
          return { success: false, error: `Auth Update Failed: ${authUpdateError.message}` };
        }
      } else {
        // Fallback: If editing self, we can update via the authenticated client
        if (editUserId === authUser.id) {
          const { error: authUpdateError } = await supabase.auth.updateUser(authUpdates);
          if (authUpdateError) {
            console.error("[Server Action] Self Auth update error:", authUpdateError);
            return { success: false, error: `Self Auth Update Failed: ${authUpdateError.message}` };
          }
        } else {
          // Editing another user's auth record requires service role key, skip but proceed with database updates
          console.warn(`[Server Action] Skipping Auth email/password update for user ID ${editUserId} due to missing SUPABASE_SERVICE_ROLE_KEY.`);
        }
      }
    }

    // Build update payload dynamically
    let updatePayload: any;
    if (!isCallerAdmin) {
      // Standard users are strictly restricted to updating only their profile picture
      updatePayload = {
        profile_photo: payload.profile_photo,
        updated_at: new Date().toISOString()
      };
    } else {
      updatePayload = {
        full_name: payload.full_name,
        email: payload.email,
        user_code: payload.user_code,
        profile_photo: payload.profile_photo,
        is_active: payload.is_active,
        department_id: payload.department_id,
        designation_id: payload.designation_id,
        reporting_level: payload.reporting_level,
        level2_manager_id: payload.level2_manager_id,
        level3_manager_id: payload.level3_manager_id,
        updated_at: new Date().toISOString()
      };

      if (!level2Given) delete updatePayload.level2_manager_id;

      // Only when it has changed; who may change it was checked above
      if (roleGiven && (existingUser?.role_id || null) !== payload.role_id) {
        updatePayload.role_id = payload.role_id;
      }

      if (editUserId === authUser.id && !isCallerSuper) {
        // Admin editing own account cannot change own active status
        delete updatePayload.is_active;
      }

      const nowIso = new Date().toISOString();
      if (updatePayload.is_active === false) {
        updatePayload.deactivated_at = nowIso;
        updatePayload.deactivated_by = authUser.id;
        updatePayload.deactivation_reason = payload.deactivation_reason || "Deactivated by administrator";
      } else if (existingUser && existingUser.is_active === false && updatePayload.is_active === true) {
        updatePayload.reactivated_at = nowIso;
        updatePayload.reactivated_by = authUser.id;
      }
    }

    // B. Update in user_master (using target client based on environment capability)
    const { error: dbError } = await targetClient
      .from("user_master")
      .update(updatePayload)
      .eq("id", editUserId);

    if (dbError) {
      console.error("[Server Action] DB update error:", dbError);
      return { success: false, error: `Database Update Failed: ${dbError.message}` };
    }

    // Immediate session revocation / restoration & permission cache invalidation (preserve all historical assignments!)
    if (updatePayload.is_active === false || updatePayload.is_active === true) {
      if (isServiceRoleAvailable) {
        await adminClient.auth.admin
          .updateUserById(editUserId, { ban_duration: updatePayload.is_active === false ? "876000h" : "none" })
          .catch((e) => console.warn("[saveUserAction] auth ban/unban warning:", e));
      }
      const { invalidatePermissionCache } = await import("@/lib/permissions");
      const { invalidateModuleAccessCache } = await import("@/lib/permissions/module-access");
      invalidatePermissionCache(editUserId);
      invalidateModuleAccessCache(editUserId);

      try {
        await targetClient.from("user_master_audit_logs").insert({
          user_id: editUserId,
          actor_id: authUser.id,
          action: updatePayload.is_active === false ? "USER_DEACTIVATED" : "USER_REACTIVATED",
          details: {
            reason: updatePayload.deactivation_reason || null,
            timestamp: new Date().toISOString(),
          },
        });
      } catch {
        // Audit log table insert best-effort
      }
      revalidatePath("/users");
      revalidatePath("/workspaces");
      revalidatePath("/tasks");
    }

    // Sync to user_roles to properly update backend RBAC permissions
    if (updatePayload.role_id !== undefined) {
      const roleError = await finishRoleChange({ userId: editUserId, actorId: authUser.id, oldRoleId: existingUser?.role_id || null, newRoleId: updatePayload.role_id });
      if (roleError) return { success: false, error: roleError };
    }

    // C. Update asset assignments in the assets table (admins only)
    if (isCallerAdmin) {
      await updateAssetAssignments(targetClient, editUserId, payload.assigned_assets || []);
    }

  } else {
    // ── CREATE NEW USER ──
    if (!isCallerAdmin) {
      return { success: false, error: "Unauthorized: you need the 'create users' permission to add user records." };
    }
    if (!isAllowedCorporateEmail(payload?.email)) {
      return { success: false, error: CORPORATE_DOMAIN_ERROR };
    }
    const targetPassword = password || "DefaultWelcomePass123!";

    // RESURRECTION MECHANISM for trapped soft-deleted users
    // If a user was deleted before the backend fix, they might still exist in Auth but be soft-deleted in user_master.
    // Trying to recreate them throws "User already registered". 
    const { data: existingSoftDeleted } = await targetClient
      .from("user_master")
      .select("id, is_deleted, role_id")
      .eq("email", payload.email)
      .maybeSingle();

    if (existingSoftDeleted && existingSoftDeleted.is_deleted) {
      console.log(`[Server Action] Resurrecting soft-deleted user: ${existingSoftDeleted.id}`);
      
      // Update Auth Password if possible
      if (isServiceRoleAvailable) {
        await adminClient.auth.admin.updateUserById(existingSoftDeleted.id, { password: targetPassword });
      }

      // Reactivate in user_master
      const { error: resurrectDbError } = await targetClient
        .from("user_master")
        .update({
          full_name: payload.full_name,
          user_code: payload.user_code,
          profile_photo: payload.profile_photo,
          is_active: payload.is_active,
          is_deleted: false,
          role_id: payload.role_id || null,
          department_id: payload.department_id || null,
          designation_id: payload.designation_id || null,
          reporting_level: payload.reporting_level || "L1",
          level2_manager_id: payload.level2_manager_id || null,
          level3_manager_id: payload.level3_manager_id || null,
          updated_at: new Date().toISOString()
        })
        .eq("id", existingSoftDeleted.id);

      if (resurrectDbError) {
        return { success: false, error: `Resurrection Failed: ${resurrectDbError.message}` };
      }
      const restoredManager = isCallerSuper && managerGiven
        ? await setUserManager({ userId: existingSoftDeleted.id, managerId: payload.manager_id, actorId: authUser.id, source: "users" })
        : null;

      const roleError = await finishRoleChange({ userId: existingSoftDeleted.id, actorId: authUser.id, oldRoleId: existingSoftDeleted.role_id || null, newRoleId: payload.role_id || null });
      if (roleError) return { success: false, error: roleError };

      await updateAssetAssignments(targetClient, existingSoftDeleted.id, payload.assigned_assets || []);
      
      revalidatePath("/users");
      if (restoredManager && !restoredManager.ok) return { success: false, error: `The person was added, but not their manager. ${restoredManager.error}` };
      return { success: true };
    }
    
    if (!isServiceRoleAvailable) {
      // Local/development fallback using standard signup when service role key is absent
      const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
        email: payload.email,
        password: targetPassword,
        options: {
          data: {
            full_name: payload.full_name,
            user_code: payload.user_code
          }
        }
      });

      if (signUpError) {
        console.error("[Server Action] Local SignUp error:", signUpError);
        return { success: false, error: `User Creation Failed: ${signUpError.message}` };
      }

      const newUserId = signUpData.user?.id;
      if (!newUserId) {
        return { success: false, error: "User creation failed: No ID returned." };
      }
      savedUserId = newUserId;

      // Update in user_master
      const { error: dbError } = await supabase
        .from("user_master")
        .upsert({
          id: newUserId,
          full_name: payload.full_name,
          email: payload.email,
          user_code: payload.user_code,
          profile_photo: payload.profile_photo,
          is_active: payload.is_active,
          role_id: payload.role_id,
          department_id: payload.department_id,
          designation_id: payload.designation_id,
          reporting_level: payload.reporting_level,
          level2_manager_id: payload.level2_manager_id,
          level3_manager_id: payload.level3_manager_id,
          updated_at: new Date().toISOString()
        });

      if (dbError) {
        console.error("[Server Action] DB create error:", dbError);
        return { success: false, error: `Database Profile Creation Failed: ${dbError.message}` };
      }

      if (payload.role_id) {
        await supabase.from("user_roles").insert({ user_id: newUserId, role_id: payload.role_id });
      }

      await updateAssetAssignments(supabase, newUserId, payload.assigned_assets || []);
    } else {
      // Standard service role admin flow
      // A. Create in Supabase Auth
      const { data: newAuthUser, error: authCreateError } = await adminClient.auth.admin.createUser({
        email: payload.email,
        password: targetPassword,
        email_confirm: true,
        user_metadata: {
          full_name: payload.full_name,
          user_code: payload.user_code
        }
      });

      if (authCreateError) {
        console.error("[Server Action] Auth create error:", authCreateError);
        return { success: false, error: `Auth Creation Failed: ${authCreateError.message}` };
      }

      const newUserId = newAuthUser.user.id;
      savedUserId = newUserId;

      // B. Update/Insert in user_master (ON CONFLICT DO UPDATE to handle sync triggers elegantly)
      const { error: dbError } = await adminClient
        .from("user_master")
        .upsert({
          id: newUserId,
          full_name: payload.full_name,
          email: payload.email,
          user_code: payload.user_code,
          profile_photo: payload.profile_photo,
          is_active: payload.is_active,
          role_id: payload.role_id,
          department_id: payload.department_id,
          designation_id: payload.designation_id,
          reporting_level: payload.reporting_level,
          level2_manager_id: payload.level2_manager_id,
          level3_manager_id: payload.level3_manager_id,
          updated_at: new Date().toISOString()
        });

      if (dbError) {
        console.error("[Server Action] DB create error:", dbError);
        // Clean up the auth user if DB insert fails
        await adminClient.auth.admin.deleteUser(newUserId);
        return { success: false, error: `Database Profile Creation Failed: ${dbError.message}` };
      }

      if (payload.role_id) {
        await adminClient.from("user_roles").insert({ user_id: newUserId, role_id: payload.role_id });
      }

      // C. Update asset assignments in the assets table for new user
      await updateAssetAssignments(adminClient, newUserId, payload.assigned_assets || []);
    }
  }

  // 4. Assign workspace modules if provided in payload
  if (savedUserId && payload.module_codes && Array.isArray(payload.module_codes)) {
    try {
      const { assignUserModules } = await import("@/lib/actions/module-switcher");
      const defaultMod = payload.default_module_code || payload.module_codes[0] || "TASK_WORKFLOW";
      await assignUserModules(savedUserId, payload.module_codes, defaultMod, payload.dashboard_keys || payload.dashboardKeys);
    } catch (modErr) {
      console.error("[saveUserAction] Error saving module assignments:", modErr);
    }
  }

  const newUserManager = !editUserId && savedUserId && isCallerSuper && payload.manager_id
    ? await setUserManager({ userId: savedUserId, managerId: payload.manager_id, actorId: authUser.id, source: "users" })
    : null;

  // 5. Revalidate cache
  revalidatePath("/users");
  if (savedUserId) {
    revalidatePath(`/users/${savedUserId}`);
  }
  if (newUserManager && !newUserManager.ok) return { success: false, error: `The person was added, but not their manager. ${newUserManager.error}` };
  return { success: true, userId: savedUserId };
}

/** For an L1 or L2 who can open Users but not edit people: saves the role and nothing else. */
export async function changeUserRoleAction(userId: string, roleId: string | null) {
  const supabase = createServerClient(await cookies());
  const { data: { user: authUser }, error: authError } = await supabase.auth.getUser();
  if (authError || !authUser) return { success: false, error: "Unauthenticated request. Please log in." };
  if (!userId) return { success: false, error: "This person was not found." };

  const { hasPermission } = await import("@/lib/permissions");
  const newRoleId = roleId?.trim() || null;
  const refused = await whyRoleRefused({ id: authUser.id, isSuperAdmin: await hasPermission(authUser.id, "SUPER_ADMIN") }, userId, newRoleId);
  if (refused) return { success: false, error: refused };

  const { data: before } = await supabaseAdmin.from("user_master").select("role_id").eq("id", userId).eq("is_deleted", false).maybeSingle();
  if (!before) return { success: false, error: "This person was not found." };
  if ((before.role_id || null) === newRoleId) return { success: true };
  const { error } = await supabaseAdmin.from("user_master").update({ role_id: newRoleId, updated_at: new Date().toISOString() }).eq("id", userId);
  if (error) return { success: false, error: `The role could not be saved: ${error.message}` };
  const roleError = await finishRoleChange({ userId, actorId: authUser.id, oldRoleId: before.role_id || null, newRoleId });
  if (roleError) return { success: false, error: roleError };
  revalidatePath("/users");
  revalidatePath(`/users/${userId}`);
  return { success: true };
}

async function updateAssetAssignments(dbClient: any, userId: string, newAssetTags: string[]) {
  // Get all currently assigned assets
  const { data: currentAssets } = await dbClient
    .from("assets")
    .select("id, code, asset_tag")
    .eq("assigned_user_id", userId)
    .eq("is_deleted", false);

  const currentAssetTags = (currentAssets || []).map((a: any) => a.asset_tag || a.code).filter(Boolean);

  // 1. Assets to unassign: in current but not in new
  const tagsToUnassign = currentAssetTags.filter((t: string) => !newAssetTags.includes(t));
  if (tagsToUnassign.length > 0) {
    const { data: assetsToUnassign } = await dbClient
      .from("assets")
      .select("id")
      .or(`asset_tag.in.(${tagsToUnassign.map((t: string) => `"${t}"`).join(",")}),code.in.(${tagsToUnassign.map((t: string) => `"${t}"`).join(",")})`);

    if (assetsToUnassign && assetsToUnassign.length > 0) {
      await dbClient
        .from("assets")
        .update({ assigned_user_id: null })
        .in("id", assetsToUnassign.map((a: any) => a.id));
    }
  }

  // 2. Assets to assign: in new but not in current
  const tagsToAssign = newAssetTags.filter((t: string) => !currentAssetTags.includes(t));
  if (tagsToAssign.length > 0) {
    const { data: assetsToAssign } = await dbClient
      .from("assets")
      .select("id")
      .or(`asset_tag.in.(${tagsToAssign.map((t: string) => `"${t}"`).join(",")}),code.in.(${tagsToAssign.map((t: string) => `"${t}"`).join(",")})`);

    if (assetsToAssign && assetsToAssign.length > 0) {
      await dbClient
        .from("assets")
        .update({ assigned_user_id: userId })
        .in("id", assetsToAssign.map((a: any) => a.id));
    }
  }
}

/**
 * Fetches all active assignees for ticket selection dropdowns
 * Bypasses SELECT RLS limits via service role if available
 */
import { unstable_noStore as noStore } from 'next/cache';

export async function fetchAssignees() {
  noStore();
  try {
    const cookieStore = await cookies();
    const supabase = createServerClient(cookieStore);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return [];

    const { getModuleScopedUsers } = await import("@/lib/permissions/module-users");
    const scoped = await getModuleScopedUsers("TASK_WORKFLOW");
    return scoped.map((u) => ({
      id: u.id,
      full_name: u.full_name,
      email: u.email,
      department_id: u.department_id,
      department: u.department_name ? { name: u.department_name } : null,
    }));
  } catch (error) {
    console.error("[Server Action] Error fetching module-scoped assignees:", error);
    return [];
  }
}

/**
 * Fetches all data required for the Users Dashboard
 * Uses optimized repositories and explicit queries
 */
export async function fetchUsersDashboardData() {
  noStore();
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  let user: any = null;
  const { data: { user: authUser }, error: authError } = await supabase.auth.getUser();
  if (authUser) {
    user = authUser;
  } else {
    const { data: sessionData } = await supabase.auth.getSession();
    user = sessionData?.session?.user || null;
  }

  if (!user) {
    throw new Error("Unauthenticated. Please log in first.");
  }

  const { getVisibleUsers, checkIsSuperAdmin } = await import('@/lib/repositories/users');
  const isSuperAdmin = await checkIsSuperAdmin(user.id);
  // The signed-in person's User master rights (the same rules the save/delete/invite actions enforce)
  const { hasPermission } = await import('@/lib/permissions');
  const canManageUsers = isSuperAdmin || await hasPermission(user.id, 'USERS_MANAGE');
  const userRights = {
    canView: isSuperAdmin || canManageUsers || await hasPermission(user.id, 'USERS_VIEW') || await hasPermission(user.id, 'USERS_CREATE') || await hasPermission(user.id, 'USERS_UPDATE') || await hasPermission(user.id, 'USERS_DELETE'),
    canCreate: canManageUsers || await hasPermission(user.id, 'USERS_CREATE'),
    canUpdate: canManageUsers || await hasPermission(user.id, 'USERS_UPDATE'),
    canDelete: canManageUsers || await hasPermission(user.id, 'USERS_DELETE'),
  };
  
  // Parallelize ALL network requests (Users list + metadata lists) to eliminate waterfall latency
  const [users, [deptRes, desigRes, roleRes, astRes, modRes, modRolesRes, dProjRes, dTowerRes, aProjRes]] = await Promise.all([
    getVisibleUsers(user.id, isSuperAdmin),
    Promise.all([
      supabaseAdmin.from("departments").select("id, code, name").eq("is_deleted", false),
      supabaseAdmin.from("designations").select("id, code, name, department_id").eq("is_deleted", false),
      supabaseAdmin.from("roles").select("id, code, name").eq("is_deleted", false),
      supabaseAdmin.from("assets").select("id, code, name, asset_tag, assigned_user_id").eq("is_deleted", false),
      supabaseAdmin.from("modules_master").select("id, code, name, description, icon, display_order").eq("is_active", true).order("display_order", { ascending: true }),
      supabaseAdmin.from("module_roles").select("module_code, role_code, name, description, permissions").order("role_code", { ascending: true }),
      supabaseAdmin.from("design_projects").select("id, code, name").order("name", { ascending: true }),
      supabaseAdmin.from("design_towers").select("id, project_id, tower_name").order("tower_name", { ascending: true }),
      supabaseAdmin.from("audit_projects").select("id, code, name").order("name", { ascending: true })
    ])
  ]);

  const mergedAuditProjectsMap = new Map<string, { id: string; code: string; name: string }>();
  for (const p of (aProjRes.data || [])) {
    mergedAuditProjectsMap.set(p.id, { id: p.id, code: p.code || p.id, name: p.name });
  }
  for (const p of (dProjRes.data || [])) {
    if (!mergedAuditProjectsMap.has(p.id)) {
      mergedAuditProjectsMap.set(p.id, { id: p.id, code: p.code || p.id, name: p.name });
    }
  }

  return {
    users: users || [],
    authUser: user,
    isSuperAdmin,
    /** Roles this person may give; null means all */
    givableRoleIds: await rolesGivenBy({ id: user.id, isSuperAdmin }).catch(() => [] as string[]),
    userRights,
    departments: deptRes.data || [],
    designations: desigRes.data || [],
    roles: roleRes.data || [],
    assets: astRes.data || [],
    modules: modRes.data || [],
    moduleRoles: modRolesRes.data || [],
    designProjects: dProjRes.data || [],
    designTowers: dTowerRes.data || [],
    auditProjects: Array.from(mergedAuditProjectsMap.values())
  };
}

/**
 * Fetches module assignments for a specific user.
 */
export async function fetchUserModulesAction(targetUserId: string) {
  noStore();
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);
  const { data: { user: authUser } } = await supabase.auth.getUser();
  if (!authUser) throw new Error("Unauthorized");
  if (authUser.id !== targetUserId) {
    const { hasPermission } = await import("@/lib/permissions");
    const canView =
      (await hasPermission(authUser.id, "SUPER_ADMIN")) ||
      (await hasPermission(authUser.id, "USERS_VIEW")) ||
      (await hasPermission(authUser.id, "USERS_MANAGE"));
    if (!canView) throw new Error("Unauthorized: Missing USERS_VIEW permission.");
  }
  const { data, error } = await supabaseAdmin
    .from("user_modules")
    .select("module_id, is_default, module:modules_master(id, code, name, icon)")
    .eq("user_id", targetUserId);

  if (error) {
    console.error("[fetchUserModulesAction] Error:", error);
    return [];
  }
  return data || [];
}

/**
 * Soft deletes a user in user_master and scrambles their email in Auth to free it up.
 * We cannot hard delete from auth.users due to foreign key constraints from other tables.
 */
export async function deleteUserAction(userId: string) {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  // Authenticate caller
  const { data: { user: authUser }, error: authError } = await supabase.auth.getUser();
  if (authError || !authUser) {
    return { success: false, error: "Unauthenticated request." };
  }

  // Authorize the caller (SUPER_ADMIN, USERS_DELETE or USERS_MANAGE — the rule defined in IAM)
  const { hasPermission } = await import('@/lib/permissions');
  const isCallerSuper = await hasPermission(authUser.id, 'SUPER_ADMIN');
  const isCallerAdmin = isCallerSuper ||
                        await hasPermission(authUser.id, 'USERS_DELETE') ||
                        await hasPermission(authUser.id, 'USERS_MANAGE');

  if (!isCallerAdmin) {
    return { success: false, error: "Unauthorized: you need the 'delete users' permission to remove user records." };
  }
  if (userId === authUser.id) {
    return { success: false, error: "You cannot remove your own user record." };
  }

  // Non-super users cannot delete a Super Admin
  if (!isCallerSuper) {
    const isTargetSuper = await hasPermission(userId, 'SUPER_ADMIN');
    if (isTargetSuper) {
      return { success: false, error: "Unauthorized: only a Super Admin can delete a Super Admin account." };
    }
  }

  const isServiceRoleAvailable = !!process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!isServiceRoleAvailable) {
    return { success: false, error: "CRITICAL: Cannot modify user in authentication backend. SUPABASE_SERVICE_ROLE_KEY is missing in your environment variables. Please add it to your deployment." };
  }

  // Check for any historical activities associated with the user across core modules
  const [taskRes, partRes, eventRes, ticketRes, reqRes, dmsRes, drawRes, meetRes, msgRes] = await Promise.all([
    supabase.from("tasks").select("*", { count: "exact", head: true }).or(`assigned_to.eq.${userId},created_by.eq.${userId}`),
    supabase.from("task_participants").select("*", { count: "exact", head: true }).eq("user_id", userId),
    supabase.from("activity_events").select("*", { count: "exact", head: true }).eq("performed_by", userId),
    supabase.from("tickets").select("*", { count: "exact", head: true }).or(`creator_id.eq.${userId},assignee_id.eq.${userId}`),
    supabase.from("requirements").select("*", { count: "exact", head: true }).eq("requester_id", userId),
    supabase.from("dms_documents").select("*", { count: "exact", head: true }).eq("created_by", userId),
    supabase.from("dmac_drawings").select("*", { count: "exact", head: true }).is("deleted_at", null).or(`created_by.eq.${userId},approved_by.eq.${userId}`),
    supabase.from("meet_meetings").select("*", { count: "exact", head: true }).or(`created_by.eq.${userId},chair_id.eq.${userId}`),
    supabase.from("messenger_messages").select("*", { count: "exact", head: true }).eq("sender_id", userId),
  ]);

  if (taskRes.error) return { success: false, error: `Error checking tasks: ${taskRes.error.message}` };
  if (partRes.error) return { success: false, error: `Error checking participation: ${partRes.error.message}` };
  if (eventRes.error) return { success: false, error: `Error checking activity events: ${eventRes.error.message}` };

  const hasHistory =
    (taskRes.count || 0) > 0 ||
    (partRes.count || 0) > 0 ||
    (eventRes.count || 0) > 0 ||
    (ticketRes.count || 0) > 0 ||
    (reqRes.count || 0) > 0 ||
    (dmsRes.count || 0) > 0 ||
    (drawRes.count || 0) > 0 ||
    (meetRes.count || 0) > 0 ||
    (msgRes.count || 0) > 0;

  if (hasHistory) {
    return { success: false, error: "Cannot delete user because they have associated historical records in the system. Please deactivate the user instead." };
  }

  const adminClient = getAdminClient();
  
  // Scramble email to free it up for future registrations
  const scrambledEmail = `deleted_${Date.now()}_${userId.substring(0, 8)}@adios.local`;
  
  const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(userId, {
    email: scrambledEmail,
    password: `Deleted!${Math.random()}`,
    user_metadata: { deleted: true },
    email_confirm: true
  });
  
  if (authUpdateError && !authUpdateError.message.includes("User not found") && !authUpdateError.message.includes("Database error loading user") && !authUpdateError.message.includes("invalid input syntax")) {
    console.error("[Server Action] Auth update error:", authUpdateError);
    return { success: false, error: `Failed to remove user from authentication system: ${authUpdateError.message}. Database deletion aborted to prevent clash.` };
  }

  // Soft delete in user_master and update the email to match the scrambled one
  const { error: dbError } = await supabase
    .from("user_master")
    .update({ 
      is_deleted: true, 
      is_active: false,
      email: scrambledEmail
    })
    .eq("id", userId);

  if (dbError) {
    return { success: false, error: `Database update failed: ${dbError.message}` };
  }

  revalidatePath("/users");
  revalidatePath("/workspaces");
  revalidatePath("/tasks");
  return { success: true };
}

/** Bulk soft-deletes eligible user records (skipping active history holders, caller, and protected Super Admins). */
export async function bulkDeleteUsersAction(rawUserIds: string[]): Promise<{
  success: boolean;
  deletedCount?: number;
  skippedCount?: number;
  skippedDetails?: Array<{ id: string; email: string; reason: string }>;
  error?: string;
}> {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);
  const { data: { user: authUser }, error: authError } = await supabase.auth.getUser();
  if (authError || !authUser) {
    return { success: false, error: "Unauthenticated request." };
  }

  const { hasPermission } = await import("@/lib/permissions");
  const isCallerSuper = await hasPermission(authUser.id, "SUPER_ADMIN");
  const isCallerAdmin =
    isCallerSuper ||
    (await hasPermission(authUser.id, "USERS_DELETE")) ||
    (await hasPermission(authUser.id, "USERS_MANAGE"));

  if (!isCallerAdmin) {
    return { success: false, error: "Unauthorized: you need 'delete users' permission." };
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { success: false, error: "Missing SUPABASE_SERVICE_ROLE_KEY." };
  }

  const uniqueIds = Array.from(
    new Set(
      (rawUserIds || [])
        .map((x) => String(x || "").trim())
        .filter((x) => /^[0-9a-fA-F-]{36}$/.test(x) && x !== authUser.id)
    )
  );
  if (uniqueIds.length === 0) {
    return { success: false, error: "Select at least one valid user (other than yourself)." };
  }

  const adminClient = getAdminClient();
  const { data: targetRows, error: fetchErr } = await adminClient
    .from("user_master")
    .select("id, email, is_deleted, role:roles(code)")
    .in("id", uniqueIds);

  if (fetchErr) {
    return { success: false, error: fetchErr.message };
  }

  const skippedDetails: Array<{ id: string; email: string; reason: string }> = [];
  const candidateIds: string[] = [];
  const emailById = new Map<string, string>();

  for (const row of targetRows || []) {
    const uid = String((row as any).id);
    const email = String((row as any).email || uid);
    emailById.set(uid, email);
    if ((row as any).is_deleted) continue;

    const roleObj = Array.isArray((row as any).role) ? (row as any).role[0] : (row as any).role;
    const roleCode = String(roleObj?.code || "").toUpperCase();
    if (!isCallerSuper && ["SUPER_ADMIN", "ROLE_SUPER_ADMIN"].includes(roleCode)) {
      skippedDetails.push({ id: uid, email, reason: "Protected Super Admin account" });
      continue;
    }
    candidateIds.push(uid);
  }

  const historySet = new Set<string>();
  const batchSize = 50;
  for (let i = 0; i < candidateIds.length; i += batchSize) {
    const batch = candidateIds.slice(i, i + batchSize);
    const csv = batch.join(",");
    const [tRes, tpRes, aeRes, tkRes, rqRes, dmsRes, drwRes, mtRes, msgRes] = await Promise.all([
      adminClient.from("tasks").select("assigned_to, created_by").or(`assigned_to.in.(${csv}),created_by.in.(${csv})`),
      adminClient.from("task_participants").select("user_id").in("user_id", batch),
      adminClient.from("activity_events").select("performed_by").in("performed_by", batch),
      adminClient.from("tickets").select("creator_id, assignee_id").or(`creator_id.in.(${csv}),assignee_id.in.(${csv})`),
      adminClient.from("requirements").select("requester_id").in("requester_id", batch),
      adminClient.from("dms_documents").select("created_by").in("created_by", batch),
      adminClient.from("dmac_drawings").select("created_by, approved_by").is("deleted_at", null).or(`created_by.in.(${csv}),approved_by.in.(${csv})`),
      adminClient.from("meet_meetings").select("created_by, chair_id").or(`created_by.in.(${csv}),chair_id.in.(${csv})`),
      adminClient.from("messenger_messages").select("sender_id").in("sender_id", batch),
    ]);

    const batchSet = new Set(batch);
    const mark = (val?: string | null) => {
      if (val && batchSet.has(val)) historySet.add(val);
    };
    for (const r of (tRes.data || []) as any[]) { mark(r.assigned_to); mark(r.created_by); }
    for (const r of (tpRes.data || []) as any[]) mark(r.user_id);
    for (const r of (aeRes.data || []) as any[]) mark(r.performed_by);
    for (const r of (tkRes.data || []) as any[]) { mark(r.creator_id); mark(r.assignee_id); }
    for (const r of (rqRes.data || []) as any[]) mark(r.requester_id);
    for (const r of (dmsRes.data || []) as any[]) mark(r.created_by);
    for (const r of (drwRes.data || []) as any[]) { mark(r.created_by); mark(r.approved_by); }
    for (const r of (mtRes.data || []) as any[]) { mark(r.created_by); mark(r.chair_id); }
    for (const r of (msgRes.data || []) as any[]) mark(r.sender_id);
  }

  const deletableIds: string[] = [];
  for (const uid of candidateIds) {
    if (historySet.has(uid)) {
      skippedDetails.push({
        id: uid,
        email: emailById.get(uid) || uid,
        reason: "Has historical tasks/tickets/messages (deactivate instead)",
      });
    } else {
      deletableIds.push(uid);
    }
  }

  let deletedCount = 0;
  const nowTs = Date.now();
  const opChunk = 10;

  for (let i = 0; i < deletableIds.length; i += opChunk) {
    const slice = deletableIds.slice(i, i + opChunk);
    await Promise.allSettled(
      slice.map(async (uid) => {
        const scrambledEmail = `deleted_${nowTs}_${uid.substring(0, 8)}@adios.local`;
        const { error: authUpdErr } = await adminClient.auth.admin.updateUserById(uid, {
          email: scrambledEmail,
          password: `Deleted!${Math.random()}`,
          user_metadata: { deleted: true },
          email_confirm: true,
        });
        if (
          authUpdErr &&
          !authUpdErr.message.includes("User not found") &&
          !authUpdErr.message.includes("Database error loading user")
        ) {
          skippedDetails.push({
            id: uid,
            email: emailById.get(uid) || uid,
            reason: `Auth error: ${authUpdErr.message}`,
          });
          return;
        }

        await Promise.allSettled([
          adminClient.from("user_module_access").delete().eq("user_id", uid),
          adminClient.from("user_modules").delete().eq("user_id", uid),
          adminClient.from("user_roles").delete().eq("user_id", uid),
        ]);

        const { error: umErr } = await adminClient
          .from("user_master")
          .update({
            is_deleted: true,
            is_active: false,
            email: scrambledEmail,
            updated_at: new Date().toISOString(),
          })
          .eq("id", uid);

        if (umErr) {
          skippedDetails.push({
            id: uid,
            email: emailById.get(uid) || uid,
            reason: umErr.message,
          });
        } else {
          deletedCount++;
        }
      })
    );
  }

  revalidatePath("/users");
  revalidatePath("/workspaces");
  revalidatePath("/tasks");

  return {
    success: true,
    deletedCount,
    skippedCount: skippedDetails.length,
    skippedDetails,
  };
}

/** Bulk deactivates selected users cleanly and revokes active auth sessions. */
export async function bulkDeactivateUsersAction(rawUserIds: string[]): Promise<{
  success: boolean;
  deactivatedCount?: number;
  error?: string;
}> {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);
  const { data: { user: authUser }, error: authError } = await supabase.auth.getUser();
  if (authError || !authUser) {
    return { success: false, error: "Unauthenticated request." };
  }

  const { hasPermission, invalidatePermissionCache } = await import("@/lib/permissions");
  const { invalidateModuleAccessCache } = await import("@/lib/permissions/module-access");
  const isCallerSuper = await hasPermission(authUser.id, "SUPER_ADMIN");
  const isCallerAdmin =
    isCallerSuper ||
    (await hasPermission(authUser.id, "USERS_UPDATE")) ||
    (await hasPermission(authUser.id, "USERS_DELETE")) ||
    (await hasPermission(authUser.id, "USERS_MANAGE"));

  if (!isCallerAdmin) {
    return { success: false, error: "Unauthorized: missing user update permission." };
  }

  const uniqueIds = Array.from(
    new Set(
      (rawUserIds || [])
        .map((x) => String(x || "").trim())
        .filter((x) => /^[0-9a-fA-F-]{36}$/.test(x) && x !== authUser.id)
    )
  );
  if (uniqueIds.length === 0) {
    return { success: false, error: "Select at least one valid user (other than yourself)." };
  }

  const adminClient = getAdminClient();
  const { data: rows } = await adminClient
    .from("user_master")
    .select("id, role:roles(code)")
    .in("id", uniqueIds)
    .eq("is_deleted", false);

  const targetIds = (rows || [])
    .filter((r: any) => {
      if (isCallerSuper) return true;
      const roleObj = Array.isArray(r.role) ? r.role[0] : r.role;
      return !["SUPER_ADMIN", "ROLE_SUPER_ADMIN"].includes(String(roleObj?.code || "").toUpperCase());
    })
    .map((r: any) => String(r.id));

  if (targetIds.length === 0) {
    return { success: true, deactivatedCount: 0 };
  }

  const nowIso = new Date().toISOString();
  const { error: updErr } = await adminClient
    .from("user_master")
    .update({
      is_active: false,
      deactivated_at: nowIso,
      deactivated_by: authUser.id,
      deactivation_reason: "Bulk deactivated from User Master",
      updated_at: nowIso,
    })
    .in("id", targetIds);

  if (updErr) {
    return { success: false, error: updErr.message };
  }

  for (let i = 0; i < targetIds.length; i += 10) {
    const slice = targetIds.slice(i, i + 10);
    await Promise.allSettled(
      slice.map(async (uid) => {
        invalidatePermissionCache(uid);
        invalidateModuleAccessCache(uid);
        await adminClient.auth.admin.updateUserById(uid, { ban_duration: "876000h" }).catch(() => {});
        await adminClient.auth.admin.signOut(uid, "global").catch(() => {});
      })
    );
  }

  revalidatePath("/users");
  revalidatePath("/workspaces");
  revalidatePath("/tasks");

  return { success: true, deactivatedCount: targetIds.length };
}

export interface InviteUserPayload {
  email: string;
  fullName?: string;
  userCode?: string;
  roleId?: string | null;
  departmentId?: string | null;
  designationId?: string | null;
  managerId?: string | null;
  moduleCodes?: string[];
  defaultModuleCode?: string;
  dashboardKeys?: string[];
  moduleAccess?: Array<{ module_code: string; role_code: string; scope?: any }>;
  dashboardAccess?: Array<{ dashboard_key: string; role_code: string; company_ids?: number[] }>;
  redirectTo?: string;
}

export async function inviteUserAction(
  emailOrPayload: string | InviteUserPayload,
  legacyRoleId?: string | null
) {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  // 1. Authenticate the caller
  const { data: { user: authUser }, error: authError } = await supabase.auth.getUser();
  if (authError || !authUser) {
    return { success: false, error: "Unauthenticated request. Please log in." };
  }

  // 2. Authorize the caller (Must be SUPER_ADMIN or have USERS_CREATE/USERS_MANAGE to invite users)
  const { hasPermission } = await import('@/lib/permissions');
  const isCallerSuper = await hasPermission(authUser.id, 'SUPER_ADMIN');
  const isCallerAdmin = isCallerSuper ||
                        await hasPermission(authUser.id, 'USERS_MANAGE') ||
                        await hasPermission(authUser.id, 'USERS_CREATE');

  if (!isCallerAdmin) {
    return { success: false, error: "Unauthorized: You do not have permission to invite users." };
  }

  const isServiceRoleAvailable = !!process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!isServiceRoleAvailable) {
    return { success: false, error: "Missing Service Role Key. Cannot send invites from this environment." };
  }

  const payload: InviteUserPayload = typeof emailOrPayload === "string" 
    ? { email: emailOrPayload, roleId: legacyRoleId }
    : emailOrPayload;

  const roleId = payload.roleId || null;

  const email = payload.email?.trim().toLowerCase();
  if (!email || !email.includes("@")) {
    return { success: false, error: "A valid email address is required." };
  }
  if (!isAllowedCorporateEmail(email)) {
    return { success: false, error: CORPORATE_DOMAIN_ERROR };
  }

  const fullName = payload.fullName?.trim() || "";
  const departmentId = payload.departmentId || null;
  const designationId = payload.designationId || null;
  // Only a Super Admin sets who someone reports to; anyone else's invite leaves it as it is
  const managerId = isCallerSuper ? payload.managerId || null : null;
  const moduleCodes = payload.moduleCodes && payload.moduleCodes.length > 0
    ? payload.moduleCodes
    : [];
  const defaultModuleCode = payload.defaultModuleCode || moduleCodes[0] || "";

  const adminClient = getAdminClient();

  // Check local SAML/SCIM directory FIRST so inviting an already-synced user preserves their
  // identity (id, microsoft_id, UPN, name, department) and enables SAML login immediately.
  const safeEmail = email.replace(/[,()]/g, "");
  const { data: localDirUser, error: localDirError } = await adminClient
    .from("user_master")
    .select("id, user_code, email, full_name, microsoft_id, user_principal_name, department_id, designation_id, manager_id, is_workspace_user, role_id")
    .or(`email.ilike.${safeEmail},user_principal_name.ilike.${safeEmail}`)
    .eq("is_deleted", false)
    .limit(1)
    .maybeSingle();

  if (localDirError) return { success: false, error: "The directory could not be read. Try again." };

  // Role: someone already in the workspace follows the same rule as in Users. Someone new only needs a role within the inviter's own access.
  const alreadyIn = localDirUser && (localDirUser.is_workspace_user || localDirUser.id === authUser.id);
  if (alreadyIn && !isCallerSuper && managerId === authUser.id && localDirUser.manager_id !== authUser.id) {
    return { success: false, error: ROLE_MESSAGES.ownTeam };
  }
  if (roleId) {
    const actor = { id: authUser.id, isSuperAdmin: isCallerSuper };
    const refused = await whyRoleRefused(actor, alreadyIn ? localDirUser.id : null, roleId);
    if (refused) return { success: false, error: refused };
  }

  // Pre-fetch Microsoft Entra ID directory profile only if NOT already synced via SAML/SCIM
  let msAppToken: string | null = null;
  let msProfile: any = null;
  let msPermissionDenied = false;
  let msLookupError: string | null = null;
  if (!localDirUser) {
    try {
      const [{ acquireMicrosoftGraphToken }, { fetchMicrosoftUserByIdentifierDetailed }] = await Promise.all([
        import("@/lib/utils/meet-azure"),
        import("@/lib/auth/microsoft-graph"),
      ]);
      const tokRes = await acquireMicrosoftGraphToken();
      if (tokRes.token) {
        msAppToken = tokRes.token;
        const lookup = await fetchMicrosoftUserByIdentifierDetailed(msAppToken, email);
        msProfile = lookup.profile;
        msPermissionDenied = lookup.permissionDenied;
        if (lookup.permissionDenied) {
          msLookupError = lookup.error || "Microsoft Entra denied User.Read.All directory lookup (HTTP 403).";
        }
      } else if (tokRes.error) {
        msLookupError = tokRes.error;
      }
    } catch (msErr: any) {
      msLookupError = msErr?.message || "Microsoft pre-fetch error";
      console.warn("[Invite] Non-fatal Microsoft pre-fetch error:", msErr);
    }
  }

  // Prefer provided name -> SAML/SCIM synced name -> Microsoft Graph displayName -> email prefix
  const resolvedFullName = fullName || localDirUser?.full_name || msProfile?.displayName || email.split("@")[0];
  const resolvedDeptId = departmentId || localDirUser?.department_id || null;
  const resolvedDesigId = designationId || localDirUser?.designation_id || null;

  // 3. Send the invite via Supabase Auth Admin (or reuse existing SAML/SCIM user_master ID cleanly)
  const inviteOptions: any = {
    data: {
      full_name: resolvedFullName,
      invited_by: authUser.id
    }
  };

  const rawSiteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://chandakgroup.tech").replace(/\/+$/, "");
  const siteUrl = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?/i.test(rawSiteUrl)
    ? "https://chandakgroup.tech"
    : rawSiteUrl;
  if (payload.redirectTo) {
    inviteOptions.redirectTo = payload.redirectTo;
  } else {
    inviteOptions.redirectTo = `${siteUrl}/auth/callback?next=/select-module`;
  }

  let targetUserId: string | null = localDirUser?.id || null;
  let supabaseInviteSent = false;
  if (!targetUserId) {
    const { data: inviteData, error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(email, inviteOptions);
    targetUserId = inviteData?.user?.id || null;
    if (!inviteError && targetUserId) {
      supabaseInviteSent = true;
    }

    if (inviteError) {
      const isAlreadyRegistered = inviteError.message.toLowerCase().includes("already") ||
        inviteError.message.toLowerCase().includes("registered") ||
        inviteError.message.toLowerCase().includes("exists");

      if (isAlreadyRegistered) {
        const { data: listData } = await adminClient.auth.admin.listUsers();
        const found = listData?.users?.find(u => u.email?.toLowerCase() === email);
        if (found) {
          targetUserId = found.id;
        }
        if (!targetUserId) {
          return { success: false, error: `Invite failed: ${inviteError.message}` };
        }
        const refused = roleId ? await whyRoleRefused({ id: authUser.id, isSuperAdmin: isCallerSuper }, targetUserId, roleId) : null;
        if (refused) return { success: false, error: refused };
      } else {
        console.error("[Server Action] Invite error:", inviteError);
        return { success: false, error: `Invite failed: ${inviteError.message}` };
      }
    }
  } else {
    // Attempt Supabase Auth invite for users not yet registered in auth.users, logging any error cleanly.
    const { error: existingInviteErr } = await adminClient.auth.admin.inviteUserByEmail(email, inviteOptions);
    if (existingInviteErr) {
      console.warn("[Invite] Supabase inviteUserByEmail skipped/failed for existing directory user:", email, existingInviteErr.message);
    } else {
      supabaseInviteSent = true;
    }
  }

  if (!targetUserId) {
    return { success: false, error: "Failed to resolve invited user ID." };
  }

  // 4. Update / Upsert user profile in user_master (always preserve existing user_code!)
  const userCode = localDirUser?.user_code || `USR-${targetUserId.substring(0, 8).toUpperCase()}`;
  const updatePayload: any = {
    id: targetUserId,
    email: localDirUser?.email || email,
    full_name: resolvedFullName,
    user_code: userCode,
    is_active: true,
    is_deleted: false,
    is_workspace_user: true,
    invited_at: new Date().toISOString(),
    invited_by: authUser.id,
    updated_at: new Date().toISOString()
  };

  if (roleId) updatePayload.role_id = roleId;
  if (resolvedDeptId) updatePayload.department_id = resolvedDeptId;
  if (resolvedDesigId) updatePayload.designation_id = resolvedDesigId;
  if (localDirUser?.microsoft_id || msProfile?.microsoftId) {
    updatePayload.microsoft_id = localDirUser?.microsoft_id || msProfile.microsoftId;
  }
  if (localDirUser?.user_principal_name || msProfile?.userPrincipalName) {
    updatePayload.user_principal_name = String(localDirUser?.user_principal_name || msProfile.userPrincipalName).toLowerCase();
  }

  const { error: dbError } = localDirUser?.id
    ? await adminClient
        .from("user_master")
        .update(updatePayload)
        .eq("id", targetUserId)
    : await adminClient
        .from("user_master")
        .upsert({ ...updatePayload, password_hash: "SSO_MANAGED" }, { onConflict: "id" });

  if (dbError) {
    console.error("[Server Action] DB upsert error for invite:", dbError);
    return { success: false, error: `Database error creating user profile: ${dbError.message}` };
  }

  let managerWarning: string | null = null;
  if (managerId && managerId !== localDirUser?.manager_id) {
    const res = await setUserManager({ userId: targetUserId, managerId, actorId: authUser.id, source: "invite" });
    if (!res.ok) managerWarning = `The invitation went ahead, but not their manager. ${res.error}`;
  }

  // 4b. Auto-sync all available Microsoft 365 attributes & photo as-is into user_master
  let syncedFromMicrosoft = false;
  if (msAppToken && msProfile) {
    try {
      const { syncExistingUserFromMicrosoft } = await import("@/lib/auth/microsoft-graph");
      const syncRes = await syncExistingUserFromMicrosoft(
        {
          id: targetUserId,
          email,
          department_id: departmentId,
          designation_id: designationId,
          manager_id: managerId,
        },
        msAppToken,
        { prefetchedProfile: msProfile }
      );
      syncedFromMicrosoft = !!syncRes.updated;
    } catch (syncErr) {
      console.warn("[Invite] Non-fatal Microsoft post-upsert sync warning:", syncErr);
    }
  }

  // 5. Update user_roles mapping
  if (roleId) {
    const roleError = await finishRoleChange({ userId: targetUserId, actorId: authUser.id, oldRoleId: localDirUser?.role_id || null, newRoleId: roleId });
    if (roleError) {
      console.error("[Server Action] Failed to assign role on invite:", roleError);
      return { success: false, error: roleError };
    }
  }

  // 6. Refresh permissions snapshot
  try {
    await adminClient.rpc("refresh_single_user_permissions_snapshot", { p_user_id: targetUserId });
  } catch (snapErr) {
    // Handled by DB triggers
  }

  // 7. Configure and assign operational module RBAC
  try {
    let moduleAccessToSave = payload.moduleAccess || [];
    if (moduleAccessToSave.length === 0 && moduleCodes.length > 0) {
      // Generate standard fallback roles for selected module codes
      moduleAccessToSave = moduleCodes.map(code => {
        let roleCode = "MEMBER";
        if (code === "VEHICLE_DESK") roleCode = "REQUESTER";
        else if (code === "DESIGN_TRACKING") roleCode = "VIEWER";
        else if (code === "CHANDAK_MEET") roleCode = "STANDARD";
        else if (code === "ORG_BUDGET") roleCode = "VIEWER";
        else if (code === "AUDIT_LENS") roleCode = "STANDARD";
        else if (code === "TASK_WORKFLOW") roleCode = "MEMBER";
        return { module_code: code, role_code: roleCode, scope: { type: "all" } };
      });
    }

    let dashboardAccessToSave = payload.dashboardAccess || [];
    if (dashboardAccessToSave.length === 0 && payload.dashboardKeys && payload.dashboardKeys.length > 0) {
      dashboardAccessToSave = payload.dashboardKeys.map(k => ({
        dashboard_key: k,
        role_code: "VIEWER",
        company_ids: []
      }));
    }

    // When re-inviting an already-onboarded Workspace user, merge with existing entitlements
    // so unselected modules/dashboards are never silently wiped out.
    if (localDirUser?.is_workspace_user) {
      const [{ data: existingUma }, { data: existingDash }] = await Promise.all([
        adminClient
          .from("user_module_access")
          .select("module_code, role_code, scope")
          .eq("user_id", targetUserId),
        adminClient
          .from("user_dashboard_access")
          .select("dashboard_key, role_code, company_ids")
          .eq("user_id", targetUserId),
      ]);

      const mergedModMap = new Map<string, any>();
      for (const row of existingUma || []) {
        const st = String((row.scope as any)?.type || "all").toLowerCase();
        if (row.module_code && st !== "none") {
          mergedModMap.set(String(row.module_code), {
            module_code: String(row.module_code),
            role_code: String(row.role_code || "STANDARD"),
            scope: row.scope || { type: "all" },
          });
        }
      }
      for (const row of moduleAccessToSave) {
        mergedModMap.set(String(row.module_code), row);
      }
      moduleAccessToSave = Array.from(mergedModMap.values());

      const mergedDashMap = new Map<string, any>();
      for (const row of existingDash || []) {
        if (row.dashboard_key) {
          mergedDashMap.set(String(row.dashboard_key), {
            dashboard_key: String(row.dashboard_key),
            role_code: String(row.role_code || "VIEWER"),
            company_ids: Array.isArray(row.company_ids) ? row.company_ids : [],
          });
        }
      }
      for (const row of dashboardAccessToSave) {
        mergedDashMap.set(String(row.dashboard_key), row);
      }
      dashboardAccessToSave = Array.from(mergedDashMap.values());
    }

    await saveUserModuleAccessAction(
      targetUserId,
      moduleAccessToSave,
      dashboardAccessToSave,
      defaultModuleCode
    );
  } catch (modErr) {
    console.error("[Server Action] Error assigning modules during invite:", modErr);
  }

  // 7b. Always send branded invitation email via corporate email_queue so existing SAML/SCIM users
  //     actually receive their welcome/login email with canonical production links (never localhost).
  let queueEmailSent = false;
  let inviteEmailError: string | null = null;
  try {
    const moduleLabels = moduleCodes.length > 0 ? moduleCodes.join(", ") : "Assigned modules";
    let useSamlInviteLink = false;
    try {
      const { loadSamlRuntimeConfig } = await import("@/lib/auth/saml-runtime");
      const samlCfg = await loadSamlRuntimeConfig();
      useSamlInviteLink = Boolean(
        samlCfg.samlEnabled && samlCfg.configured && samlCfg.defaultAuthMethod === "SAML_ENTRA_ID"
      );
    } catch {
      useSamlInviteLink = false;
    }
    const loginPageUrl = `${siteUrl}/login`;
    const samlLoginUrl = useSamlInviteLink ? `${siteUrl}/api/auth/saml/login` : loginPageUrl;
    const safeDisplayName = resolvedFullName.replace(/[<>&"]/g, "");
    const safeModuleLabels = moduleLabels.replace(/[<>&"]/g, "");
    const htmlBody = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px; background: #ffffff; color: #111827;">
        <h2 style="margin: 0 0 8px 0; font-size: 20px; color: #111827;">You're invited to Chandak Workspace</h2>
        <p style="margin: 0 0 16px 0; font-size: 14px; color: #4b5563; line-height: 1.5;">
          Hi ${safeDisplayName},<br/><br/>
          Your account has been enabled on <strong>Chandak Workspace</strong> with access to: <strong>${safeModuleLabels}</strong>.
        </p>
        <div style="margin: 24px 0;">
          <a href="${samlLoginUrl}" style="display: inline-block; background: #6d285b; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 22px; border-radius: 8px;">
            Sign in with Microsoft SSO
          </a>
        </div>
        <p style="margin: 16px 0 0 0; font-size: 12px; color: #6b7280; line-height: 1.5;">
          Or open the login page directly: <a href="${loginPageUrl}" style="color: #6d285b;">${loginPageUrl}</a>
        </p>
      </div>
    `.trim();

    const { error: qErr } = await adminClient.from("email_queue").insert({
      recipient_email: email,
      module: "USER_MANAGEMENT",
      event: "USER_INVITED",
      subject: "Invitation to Chandak Workspace",
      body_template: htmlBody,
      is_sent: false,
    });
    if (qErr) {
      inviteEmailError = qErr.message;
      console.error("[Invite] Failed to queue corporate invite email:", qErr.message);
    } else {
      const { processEmailQueueAsync } = await import("@/lib/actions/email-queue");
      await processEmailQueueAsync(1, 15000);
      queueEmailSent = true;
    }
  } catch (mailErr: any) {
    inviteEmailError = mailErr?.message || "Email queue dispatch failed";
    console.error("[Invite] Error dispatching corporate invite email:", mailErr);
  }

  // 8. Log audit entry
  try {
    await adminClient.from("user_master_audit_logs").insert({
      user_id: targetUserId,
      operation: "INVITE",
      performed_by: authUser.id,
      payload: {
        email,
        full_name: resolvedFullName,
        synced_from_microsoft: syncedFromMicrosoft,
        role_id: roleId,
        department_id: departmentId,
        designation_id: designationId,
        manager_id: managerId,
        module_codes: moduleCodes,
        default_module: defaultModuleCode,
        invite_email_sent: queueEmailSent || supabaseInviteSent,
        invite_email_error: inviteEmailError,
      }
    });
  } catch (auditErr) {
    // Non-blocking
  }

  const inviteEmailSent = queueEmailSent || supabaseInviteSent;
  const syncedFromDirectory = Boolean(localDirUser) || syncedFromMicrosoft;
  const msSyncWarning =
    managerWarning ? managerWarning :
    !syncedFromDirectory && msPermissionDenied
      ? "User invited for SAML SSO. Profile details will auto-sync on first SAML sign-in."
      : inviteEmailError && !inviteEmailSent
      ? `User enabled for SAML SSO, but invite email could not be queued: ${inviteEmailError}`
      : null;

  revalidatePath("/users");
  return {
    success: true,
    inviteEmailSent,
    syncedFromMicrosoft: syncedFromDirectory,
    msPermissionDenied,
    msSyncWarning,
    message: inviteEmailSent
      ? `Invitation email sent to ${email}. User can sign in via Microsoft SSO immediately.`
      : `User ${email} enabled for SAML SSO, but invite email failed (${inviteEmailError || "check email queue"}).`
  };
}

/**
 * Fetches dashboard assignments (keys) for a specific user.
 */
export async function fetchUserDashboardsAction(targetUserId: string): Promise<string[]> {
  noStore();
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);
  const { data: { user: authUser } } = await supabase.auth.getUser();
  if (!authUser) throw new Error("Unauthorized");
  if (authUser.id !== targetUserId) {
    const { hasAnyPermission } = await import("@/lib/permissions");
    const canView = await hasAnyPermission(authUser.id, ["SUPER_ADMIN", "USERS_VIEW", "USERS_MANAGE"]);
    if (!canView) throw new Error("Unauthorized: Cannot view another user's dashboard assignments.");
  }
  const { fetchUserDashboardKeys } = await import("@/lib/actions/module-switcher");
  return fetchUserDashboardKeys(targetUserId);
}

/**
 * Fetches granular module-wise roles and scopes for a specific user from user_module_access.
 */
export async function fetchUserModuleAccessAction(targetUserId: string) {
  noStore();
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);
  const { data: { user: authUser } } = await supabase.auth.getUser();
  if (!authUser) throw new Error("Unauthorized");
  if (authUser.id !== targetUserId) {
    const { hasPermission } = await import("@/lib/permissions");
    const canView =
      (await hasPermission(authUser.id, "SUPER_ADMIN")) ||
      (await hasPermission(authUser.id, "USERS_VIEW")) ||
      (await hasPermission(authUser.id, "USERS_MANAGE"));
    if (!canView) throw new Error("Unauthorized: Missing USERS_VIEW permission.");
  }
  const { data, error } = await getAdminClient()
    .from("user_module_access")
    .select("module_code, role_code, dashboard_key, scope, is_default")
    .eq("user_id", targetUserId);

  if (error) {
    console.error("[fetchUserModuleAccessAction] Error:", error);
    return [];
  }
  return data || [];
}

/**
 * Saves granular module-wise roles and scopes for a user atomically.
 */
export async function saveUserModuleAccessAction(
  targetUserId: string,
  moduleAccess: Array<{ module_code: string; role_code: string; scope?: any; is_default?: boolean }>,
  dashboardAccess?: Array<{ dashboard_key: string; role_code: string; company_ids?: number[] }>,
  defaultModuleCode?: string
) {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);
  const { data: { user: authUser }, error: authError } = await supabase.auth.getUser();
  if (authError || !authUser) {
    return { success: false, error: "Unauthenticated request." };
  }

  const { hasPermission } = await import('@/lib/permissions');
  const isCallerSuper = await hasPermission(authUser.id, 'SUPER_ADMIN');
  const canUpdate = isCallerSuper || 
                    await hasPermission(authUser.id, 'USERS_MANAGE') || 
                    await hasPermission(authUser.id, 'USERS_UPDATE') ||
                    await hasPermission(authUser.id, 'USERS_CREATE');

  if (!canUpdate) {
    return { success: false, error: "Unauthorized: Missing USERS_UPDATE permission." };
  }

  const adminClient = getAdminClient();

  // 1. Delete existing user_module_access for target user
  await adminClient
    .from("user_module_access")
    .delete()
    .eq("user_id", targetUserId);

  // 2. Prepare new rows
  const rowsToInsert: any[] = [];
  const activeCodes: string[] = [];

  for (const item of moduleAccess) {
    if (String(item.scope?.type || "all").toLowerCase() === "none") continue;
    activeCodes.push(item.module_code);
    rowsToInsert.push({
      user_id: targetUserId,
      module_code: item.module_code,
      role_code: item.role_code,
      scope: item.scope || { type: "all" },
      is_default: item.module_code === defaultModuleCode,
      granted_by: authUser.id,
      granted_at: new Date().toISOString()
    });
  }

  if (dashboardAccess && dashboardAccess.length > 0) {
    activeCodes.push("DASHBOARDS");
    for (const d of dashboardAccess) {
      rowsToInsert.push({
        user_id: targetUserId,
        module_code: "DASHBOARDS",
        role_code: d.role_code || "VIEWER",
        dashboard_key: d.dashboard_key,
        scope: d.company_ids && d.company_ids.length > 0 
          ? { type: "companies", company_ids: d.company_ids } 
          : { type: "all" },
        is_default: defaultModuleCode === "DASHBOARDS",
        granted_by: authUser.id,
        granted_at: new Date().toISOString()
      });
    }
  }

  if (rowsToInsert.length > 0) {
    const { error: insertErr } = await adminClient
      .from("user_module_access")
      .insert(rowsToInsert);
    if (insertErr) {
      console.error("[saveUserModuleAccessAction] Insert error:", insertErr);
      return { success: false, error: `Failed to save module access: ${insertErr.message}` };
    }
    const { data: currentUm } = await adminClient
      .from("user_master")
      .select("invited_at")
      .eq("id", targetUserId)
      .maybeSingle();
    await adminClient
      .from("user_master")
      .update({
        is_workspace_user: true,
        invited_at: currentUm?.invited_at || new Date().toISOString(),
        invited_by: authUser.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", targetUserId);
  }

  // 3. Synchronize legacy tables (user_modules, dashboard_user_access, design_user_access)
  try {
    const { assignUserModules } = await import("@/lib/actions/module-switcher");
    const dashKeys = dashboardAccess ? dashboardAccess.map(d => d.dashboard_key) : [];
    await assignUserModules(targetUserId, Array.from(new Set(activeCodes)), defaultModuleCode || "TASK_WORKFLOW", dashKeys);

    const designMod = moduleAccess.find((m) => m.module_code === "DESIGN_TRACKING");
    if (designMod) {
      const sc = designMod.scope || { type: "all" };
      const projectIds: string[] = sc.type === "projects" && Array.isArray(sc.project_ids) ? sc.project_ids.map(String) : [];
      const subProjectIds: string[] = sc.type === "projects" && Array.isArray(sc.sub_project_ids) ? sc.sub_project_ids.map(String) : [];
      const rc = String(designMod.role_code || "VIEWER").toUpperCase();
      const mappedRole =
        rc === "DESIGN_ADMIN" || rc === "ADMIN"
          ? "DESIGN_ADMIN"
          : rc === "DESIGN_LEAD"
          ? "DESIGN_LEAD"
          : rc === "CONTRIBUTOR" || rc === "STANDARD"
          ? "CONSULTANT_CONTRIBUTOR"
          : "VIEWER";
      const isLeadOrAdmin = mappedRole === "DESIGN_ADMIN" || mappedRole === "DESIGN_LEAD";
      const isContrib = mappedRole === "CONSULTANT_CONTRIBUTOR" || isLeadOrAdmin;

      const { resolveDesignDepartmentIdForCoreDepartment } = await import("@/lib/dmac/design-users-internal");
      const { data: existingDesign } = await adminClient
        .from("design_user_access")
        .select("design_department_id")
        .eq("user_id", targetUserId)
        .maybeSingle();
      const explicitDesignDeptId =
        typeof sc.design_department_id === "string" && sc.design_department_id.trim()
          ? sc.design_department_id.trim()
          : null;
      let resolvedDesignDeptId = explicitDesignDeptId || existingDesign?.design_department_id || null;
      if (!resolvedDesignDeptId) {
        const { data: targetUm } = await adminClient
          .from("user_master")
          .select("department_id")
          .eq("id", targetUserId)
          .maybeSingle();
        resolvedDesignDeptId = await resolveDesignDepartmentIdForCoreDepartment(targetUm?.department_id || null);
      }

      await adminClient.from("design_user_access").upsert(
        {
          user_id: targetUserId,
          design_role: mappedRole,
          project_access_type: projectIds.length > 0 ? "SPECIFIC" : "ALL",
          assigned_project_ids: projectIds,
          assigned_sub_project_ids: subProjectIds,
          design_department_id: resolvedDesignDeptId,
          can_matrix_edit: isContrib,
          can_drawings_upload: isContrib,
          can_drawings_approve_gfc: isLeadOrAdmin,
          can_transmittals_create: isContrib,
          can_rfis_manage: isContrib,
          can_masters_manage: mappedRole === "DESIGN_ADMIN",
          updated_by: authUser.email || authUser.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );
    } else {
      await adminClient.from("design_user_access").delete().eq("user_id", targetUserId);
    }

    const fleetMod = moduleAccess.find((m) => m.module_code === "VEHICLE_DESK");
    if (fleetMod && String(fleetMod.scope?.type || "all").toLowerCase() !== "none") {
      const fsc = fleetMod.scope || { type: "all" };
      const vehicleIds: string[] = fsc.type === "vehicles" && Array.isArray(fsc.vehicle_ids) ? fsc.vehicle_ids.map(String) : [];
      const frc = String(fleetMod.role_code || "STANDARD").toUpperCase();
      const isFAdmin = frc === "FLEET_ADMIN";
      const isFLead = isFAdmin || frc === "FLEET_LEAD";
      const isFMaint = isFLead || frc === "FLEET_WORKSHOP" || frc === "STANDARD";
      await adminClient.from("fleet_user_access").upsert(
        {
          user_id: targetUserId,
          fleet_role: frc,
          scope_type: fsc.type === "vehicles" ? "ASSIGNED_ONLY" : "ALL_VEHICLES",
          assigned_vehicle_ids: vehicleIds,
          can_manage_vehicles: isFAdmin,
          can_manage_drivers: isFLead,
          can_dispatch_trips: isFLead,
          can_manage_maintenance: isFMaint,
          can_view_reports: true,
          can_manage_settings: isFAdmin,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );
    } else {
      await adminClient.from("fleet_user_access").delete().eq("user_id", targetUserId);
    }
  } catch (syncErr) {
    console.warn("[saveUserModuleAccessAction] Legacy sync warning:", syncErr);
  }

  // 4. Unified cache invalidation & Postgres permission version bump
  try {
    const { invalidateAllAuthorizationCaches } = await import("@/lib/permissions");
    await invalidateAllAuthorizationCaches({ userId: targetUserId, actorId: authUser.id });
  } catch (e) {}

  revalidatePath("/users");
  return { success: true };
}

