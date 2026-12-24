import { supabaseAdmin } from "@/lib/supabase/service_role";
import {
  getModuleOwnersForPermission,
  getUserModuleEntitlements,
  invalidateModuleAccessCache,
  isPermissionAllowedForModules,
  type ModuleCode,
} from "./module-access";

// =========================================================================
// BACKEND AUTHORIZATION LAYER
// 
// This layer is the single source of truth for visibility and action gating.
// Enforces module isolation alongside granular role & CRUD permissions.
// =========================================================================

const permissionCache = new Map<string, { perms: Set<string>, role: string, assignedModules: Set<ModuleCode>, expiresAt: number }>();
const CACHE_TTL_MS = 10000; // Short cache synchronized closely with module-access cache

export function invalidatePermissionCache(userId?: string) {
  if (userId) permissionCache.delete(userId);
  else permissionCache.clear();
  invalidateModuleAccessCache(userId);
}

/**
 * Unified cache invalidation + Postgres permission version bump for live active-session sync.
 */
export async function invalidateAllAuthorizationCaches(params?: {
  userId?: string;
  userIds?: string[];
  moduleCode?: string;
  roleCode?: string;
  actorId?: string;
}): Promise<void> {
  const { userId, userIds, moduleCode, roleCode, actorId } = params || {};

  if (userId) invalidatePermissionCache(userId);
  if (userIds && userIds.length > 0) {
    for (const uid of userIds) invalidatePermissionCache(uid);
  }
  if (!userId && (!userIds || userIds.length === 0)) {
    invalidatePermissionCache();
  }

  try {
    if (userId) {
      await supabaseAdmin.rpc("fn_bump_user_permission_version", {
        p_user_id: userId,
        p_actor: actorId || null,
      });
    } else if (userIds && userIds.length > 0) {
      await Promise.all(
        userIds.map((uid) =>
          supabaseAdmin.rpc("fn_bump_user_permission_version", {
            p_user_id: uid,
            p_actor: actorId || null,
          })
        )
      );
    } else if (moduleCode) {
      await supabaseAdmin.rpc("fn_bump_module_permission_versions", {
        p_module_code: moduleCode,
        p_role_code: roleCode || null,
        p_actor: actorId || null,
      });
    }
  } catch (err) {
    console.warn("[invalidateAllAuthorizationCaches] Failed to bump permission version:", err);
  }
}

/**
 * Internal helper to fetch and cache user permissions scoped strictly by assigned modules.
 */
async function getUserContext(userId: string): Promise<{ perms: Set<string>, role: string, assignedModules: Set<ModuleCode> }> {
  const cached = permissionCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) {
    return { perms: cached.perms, role: cached.role, assignedModules: cached.assignedModules };
  }

  const [roleRes, permRes, secondaryRolesRes, entitlements] = await Promise.all([
    supabaseAdmin
      .from("user_master")
      .select("role:roles(code), role_id, email, is_active, is_deleted")
      .eq("id", userId)
      .maybeSingle(),
    supabaseAdmin
      .from("user_permissions_snapshot")
      .select("permission_code")
      .eq("user_id", userId),
    supabaseAdmin
      .from("user_roles")
      .select("role:roles(code)")
      .eq("user_id", userId),
    getUserModuleEntitlements(userId),
  ]);

  if (!roleRes.data || roleRes.data.is_deleted === true || roleRes.data.is_active === false) {
    return { perms: new Set<string>(), role: "DEACTIVATED", assignedModules: new Set() };
  }

  let dbRoleCode = Array.isArray(roleRes.data?.role)
    ? (roleRes.data?.role[0] as any)?.code
    : (roleRes.data?.role as any)?.code;

  if (!dbRoleCode && roleRes.data?.role_id) {
    const { data: fallbackRole } = await supabaseAdmin
      .from("roles")
      .select("code")
      .eq("id", roleRes.data.role_id)
      .maybeSingle();
    if (fallbackRole?.code) {
      dbRoleCode = fallbackRole.code;
    }
  }

  // Also check secondary roles strictly for SUPER_ADMIN / ROLE_SUPER_ADMIN
  const allRoleCodes: string[] = [];
  if (dbRoleCode) allRoleCodes.push(dbRoleCode);
  if (secondaryRolesRes.data) {
    for (const r of secondaryRolesRes.data) {
      const code = Array.isArray(r.role) ? (r.role[0] as any)?.code : (r.role as any)?.code;
      if (code) allRoleCodes.push(code);
    }
  }

  const snapshotPerms = permRes.data?.map(r => r.permission_code) || [];

  const isSuper = allRoleCodes.some(c => {
    const upper = c.toUpperCase();
    return upper === "SUPER_ADMIN" || upper === "ROLE_SUPER_ADMIN";
  }) || snapshotPerms.includes("SUPER_ADMIN") || snapshotPerms.includes("SUPER_ADMIN_ACCESS") || entitlements.isSuperAdmin;

  if (isSuper) {
    dbRoleCode = "SUPER_ADMIN";
  }

  // Restrict snapshot permissions strictly to modules actually assigned to this user (unless Super Admin)
  const assignedModules = entitlements.assignedModules;
  const scopedRawPerms = new Set<string>();
  for (const p of snapshotPerms) {
    if (isPermissionAllowedForModules(p, assignedModules, isSuper)) {
      scopedRawPerms.add(p);
    }
  }
  // Include granular permissions granted through user_module_access -> module_roles
  for (const mr of entitlements.moduleRoles) {
    for (const p of mr.permissions || []) {
      if (isPermissionAllowedForModules(p, assignedModules, isSuper)) {
        scopedRawPerms.add(p);
      }
    }
  }

  // Strict Dependency Integrity: never fabricate _VIEW from a mutation when View is OFF.
  // Only expand explicit *_MANAGE capability synonyms for already-viewable legacy scopes,
  // and map _UPDATE <-> _EDIT strictly when already granted.
  const expanded = new Set<string>(scopedRawPerms);
  for (const p of scopedRawPerms) {
    if (p.endsWith("_MANAGE")) {
      const base = p.replace("_MANAGE", "");
      expanded.add(`${base}_VIEW`);
      expanded.add(`${base}_CREATE`);
      expanded.add(`${base}_UPDATE`);
      expanded.add(`${base}_EDIT`);
      expanded.add(`${base}_DELETE`);
      if (base === "SYSTEM_MASTERS" && isPermissionAllowedForModules("MASTERS_MANAGE", assignedModules, isSuper)) {
        expanded.add("MASTERS_VIEW");
        expanded.add("MASTERS_CREATE");
        expanded.add("MASTERS_UPDATE");
        expanded.add("MASTERS_EDIT");
        expanded.add("MASTERS_DELETE");
        expanded.add("MASTERS_MANAGE");
      }
      if (base === "MASTERS" && isPermissionAllowedForModules("SYSTEM_MASTERS_MANAGE", assignedModules, isSuper)) {
        expanded.add("SYSTEM_MASTERS_VIEW");
        expanded.add("SYSTEM_MASTERS_CREATE");
        expanded.add("SYSTEM_MASTERS_UPDATE");
        expanded.add("SYSTEM_MASTERS_EDIT");
        expanded.add("SYSTEM_MASTERS_DELETE");
        expanded.add("SYSTEM_MASTERS_MANAGE");
      }
    } else if (p.endsWith("_UPDATE")) {
      const base = p.slice(0, p.lastIndexOf("_"));
      expanded.add(`${base}_EDIT`);
    } else if (p.endsWith("_EDIT")) {
      const base = p.slice(0, p.lastIndexOf("_"));
      expanded.add(`${base}_UPDATE`);
    }
  }

  const role = dbRoleCode || "USER";
  permissionCache.set(userId, { perms: expanded, role, assignedModules, expiresAt: Date.now() + CACHE_TTL_MS });

  return { perms: expanded, role, assignedModules };
}

/**
 * Validates if a user has a specific permission code.
 */
export async function hasPermission(userId: string, permissionCode: string): Promise<boolean> {
  // BREAK GLASS EMERGENCY PATH
  if (process.env.BREAK_GLASS_MODE === 'true') {
    const { supabaseAdmin } = await import('@/lib/supabase/service_role');
    const { error } = await supabaseAdmin.from('activity_events').insert({
      module_type: 'SYSTEM',
      record_id: userId,
      event_type: 'EMERGENCY_OVERRIDE',
      old_value: null,
      new_value: { action: 'BREAK_GLASS_AUTHORIZATION', permission: permissionCode },
      performed_by: userId
    });
    if (error) console.error("Break glass log error", error);
    return true;
  }

  const ctx = await getUserContext(userId);

  if (
    ctx.role === "SUPER_ADMIN" ||
    ctx.role === "ROLE_SUPER_ADMIN" ||
    ctx.perms.has("SUPER_ADMIN") ||
    ctx.perms.has("SUPER_ADMIN_ACCESS")
  ) {
    return true;
  }

  if (ctx.perms.has(permissionCode)) return true;

  // Module roles (user_module_access) grant rights only within their assigned owning modules.
  // Exception kept from WP1: TASKS_UPDATE is NOT widened to TASKS_UPDATE_CORE.
  try {
    const { can } = await import("@/lib/permissions/module-access");
    let checkCode = permissionCode;
    if (permissionCode === "AMC_EDIT" || permissionCode === "AMC_UPDATE" || permissionCode === "AMC_CREATE" || permissionCode === "AMC_DELETE") {
      if (await can(userId, "AMC", permissionCode)) return true;
      checkCode = "AMC_MANAGE";
    }
    if (permissionCode === "REQUIREMENTS_MANAGE") checkCode = "REQUIREMENTS_APPROVE";
    if (permissionCode !== "TASKS_UPDATE") {
      const owners = getModuleOwnersForPermission(checkCode);
      for (const ownerMod of owners) {
        if (await can(userId, ownerMod, checkCode)) {
          return true;
        }
      }
    }
  } catch { }

  return false;
}

/**
 * Validates if a user can access a specific ticket.
 */
export async function canAccessTicket(userId: string, ticketId: string): Promise<boolean> {
  if (process.env.BREAK_GLASS_MODE === 'true') return true;
  const ctx = await getUserContext(userId);
  if (ctx.role === "SUPER_ADMIN" || ctx.role === "ROLE_SUPER_ADMIN" || ctx.perms.has("SUPER_ADMIN") || ctx.perms.has("TICKETS_MANAGE")) return true;
  if (!ctx.assignedModules.has("TASK_WORKFLOW")) return false;

  const { data } = await supabaseAdmin
    .from("tickets")
    .select("creator_id, assignee_id, queue_owner_id, department_id")
    .eq("id", ticketId)
    .single();

  if (!data) return false;
  if (data.creator_id === userId || data.assignee_id === userId || (data as any).queue_owner_id === userId) return true;

  try {
    const { getUserAccessScope } = await import('@/lib/auth/scope');
    const scope = await getUserAccessScope(userId);
    if (data.assignee_id && scope.subordinateUserIds.includes(data.assignee_id)) return true;
    if (data.creator_id && scope.subordinateUserIds.includes(data.creator_id)) return true;
    if (data.department_id && scope.managedDepartmentIds.includes(data.department_id)) return true;
  } catch (e) {
    console.warn("Error in canAccessTicket scope check:", e);
  }

  return false;
}

/**
 * Validates if a user can access a specific task.
 */
export async function canAccessTask(userId: string, taskId: string): Promise<boolean> {
  if (process.env.BREAK_GLASS_MODE === 'true') return true;
  const ctx = await getUserContext(userId);
  if (ctx.role === "SUPER_ADMIN" || ctx.role === "ROLE_SUPER_ADMIN" || ctx.perms.has("SUPER_ADMIN") || ctx.perms.has("TASKS_MANAGE")) return true;
  if (!ctx.assignedModules.has("TASK_WORKFLOW")) return false;

  const { data } = await supabaseAdmin
    .from("tasks")
    .select("created_by, assigned_to, department_id, workspace_id, participants:task_participants(user_id)")
    .eq("id", taskId)
    .single();

  if (!data) return false;
  if (data.created_by === userId || data.assigned_to === userId) return true;

  const participants = data.participants as any[];
  if (participants?.some(a => a.user_id === userId)) return true;

  try {
    const { getUserAccessScope } = await import('@/lib/auth/scope');
    const scope = await getUserAccessScope(userId);
    if (data.assigned_to && scope.subordinateUserIds.includes(data.assigned_to)) return true;
    if (data.created_by && scope.subordinateUserIds.includes(data.created_by)) return true;
    if (data.department_id && scope.managedDepartmentIds.includes(data.department_id)) return true;
  } catch (e) {
    console.warn("Error in canAccessTask scope check:", e);
  }

  return canAccessWorkspace(userId, data.workspace_id);
}

/**
 * Validates if a user can access a specific workspace.
 */
export async function canAccessWorkspace(userId: string, workspaceId: string): Promise<boolean> {
  if (process.env.BREAK_GLASS_MODE === 'true') return true;
  const ctx = await getUserContext(userId);
  if (
    ctx.role === "SUPER_ADMIN" ||
    ctx.role === "ROLE_SUPER_ADMIN" ||
    ctx.perms.has("SUPER_ADMIN") ||
    ctx.perms.has("SUPER_ADMIN_ACCESS") ||
    ctx.perms.has("WORKSPACES_MANAGE")
  ) {
    return true;
  }
  if (!ctx.assignedModules.has("TASK_WORKFLOW")) return false;

  try {
    const { can } = await import("@/lib/permissions/module-access");
    if (await can(userId, "TASK_WORKFLOW", "WORKSPACES_MANAGE", { workspace_id: workspaceId })) {
      return true;
    }
  } catch { }

  const { data } = await supabaseAdmin
    .from("workspaces")
    .select("workspace_owner_id, visibility_settings")
    .eq("id", workspaceId)
    .single();

  if (!data) return false;
  if (data.workspace_owner_id === userId) return true;
  const hasWorkspacesView = ctx.perms.has("WORKSPACES_VIEW") || ctx.perms.has("WORKSPACES_MANAGE") || ctx.role === "SUPER_ADMIN" || ctx.role === "ROLE_SUPER_ADMIN";
  if ((data.visibility_settings?.public === true || data.visibility_settings?.public === "true") && hasWorkspacesView) return true;

  const { count } = await supabaseAdmin
    .from("workspace_members")
    .select("*", { count: "exact", head: true })
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .eq("is_deleted", false);

  return (count && count > 0) ? true : false;
}

/**
 * Validates if a user can manage a specific workspace.
 */
export async function canManageWorkspace(userId: string, workspaceId: string): Promise<boolean> {
  if (process.env.BREAK_GLASS_MODE === 'true') return true;
  const ctx = await getUserContext(userId);
  if (
    ctx.role === "SUPER_ADMIN" ||
    ctx.role === "ROLE_SUPER_ADMIN" ||
    ctx.perms.has("SUPER_ADMIN") ||
    ctx.perms.has("SUPER_ADMIN_ACCESS") ||
    ctx.perms.has("WORKSPACES_MANAGE")
  ) {
    return true;
  }
  if (!ctx.assignedModules.has("TASK_WORKFLOW")) return false;

  try {
    const { can } = await import("@/lib/permissions/module-access");
    if (await can(userId, "TASK_WORKFLOW", "WORKSPACES_MANAGE", { workspace_id: workspaceId })) {
      return true;
    }
  } catch { }

  const { data } = await supabaseAdmin
    .from("workspaces")
    .select("workspace_owner_id")
    .eq("id", workspaceId)
    .single();

  if (data && data.workspace_owner_id === userId) return true;

  const { data: member } = await supabaseAdmin
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .eq("is_deleted", false)
    .maybeSingle();

  return member?.role === 'manager' || member?.role === 'owner' || member?.role === 'WORKSPACE_MANAGER' || member?.role === 'WORKSPACE_OWNER';
}


import { createClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";

export async function checkServerPermission(permissionCode: string): Promise<boolean> {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;
  return await hasPermission(user.id, permissionCode);
}

export async function hasAnyPermission(userId: string, permissionCodes: string[]): Promise<boolean> {
  if (!userId || !permissionCodes || permissionCodes.length === 0) return false;
  const results = await Promise.all(permissionCodes.map((code) => hasPermission(userId, code)));
  return results.some(Boolean);
}

export async function isSuperAdmin(userId: string): Promise<boolean> {
  if (!userId) return false;
  return await hasPermission(userId, "SUPER_ADMIN");
}
