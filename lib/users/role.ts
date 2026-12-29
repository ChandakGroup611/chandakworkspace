import { supabaseAdmin } from "@/lib/supabase/service_role";
import { ROLE_MESSAGES, canChangeRoleOf, isAdminRole, whyRoleNotGiven, type RoleActor, type RoleInfo } from "./role-rules";

/** The one place the server checks and saves a person's access role. The rules are in role-rules.ts. */

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

async function loadRoles(): Promise<RoleInfo[]> {
  const { data, error } = await supabaseAdmin.from("roles").select("id, code, role_permissions(permissions(code))").eq("is_deleted", false);
  if (error) throw new Error(`Roles could not be read: ${error.message}`);
  return (data || []).map((r: any) => ({
    id: r.id,
    code: String(r.code || ""),
    permissions: (r.role_permissions || []).map((rp: any) => one<any>(rp.permissions)?.code).filter(Boolean),
  }));
}

async function rolesHeldBy(userId: string, roles: RoleInfo[]): Promise<RoleInfo[]> {
  const [me, more] = await Promise.all([
    supabaseAdmin.from("user_master").select("role_id, is_active, is_deleted").eq("id", userId).maybeSingle(),
    supabaseAdmin.from("user_roles").select("role_id").eq("user_id", userId),
  ]);
  if (me.error || more.error) throw new Error("Your own role could not be read.");
  if (!me.data || me.data.is_deleted || me.data.is_active === false) return [];
  const ids = new Set([me.data.role_id, ...(more.data || []).map((r: any) => r.role_id)]);
  return roles.filter((r) => ids.has(r.id));
}

/** The roles this person may give to someone; null means all of them. */
export async function rolesGivenBy(actor: RoleActor): Promise<string[] | null> {
  if (actor.isSuperAdmin) return null;
  const roles = await loadRoles();
  const own = await rolesHeldBy(actor.id, roles);
  if (own.length === 0) return [];
  return roles.filter((r) => !whyRoleNotGiven(actor, r, own)).map((r) => r.id);
}

/**
 * Checks a role before it is saved. Returns the reason when it is refused, or null.
 * `userId` null means a person who is only now being added: they have no L1 or L2 yet, so just the limit applies.
 */
export async function whyRoleRefused(actor: RoleActor, userId: string | null, roleId: string | null): Promise<string | null> {
  if (actor.isSuperAdmin) return null;
  let currentRoleId: string | null = null;
  if (userId) {
    const { data: person, error } = await supabaseAdmin
      .from("user_master").select("id, role_id, manager_id, level2_manager_id").eq("id", userId).maybeSingle();
    if (error || !person) return "This person was not found.";
    if ((person.role_id || null) === roleId) return null;
    if (!canChangeRoleOf(actor, person)) return actor.id === userId ? ROLE_MESSAGES.self : ROLE_MESSAGES.notAllowed;
    currentRoleId = person.role_id;
  } else if (!roleId) return null;

  const roles = await loadRoles();
  const own = await rolesHeldBy(actor.id, roles);
  if (own.length === 0) return ROLE_MESSAGES.notAllowed;
  if (userId) {
    const held = await supabaseAdmin.from("user_roles").select("role_id").eq("user_id", userId);
    if (held.error) return "This person's role could not be read. Try again.";
    const heldIds = new Set([currentRoleId, ...(held.data || []).map((r: any) => r.role_id)]);
    if (roles.some((r) => heldIds.has(r.id) && isAdminRole(r.code))) return ROLE_MESSAGES.adminPerson;
  }
  if (!roleId) return null;
  const role = roles.find((r) => r.id === roleId);
  return role ? whyRoleNotGiven(actor, role, own) : ROLE_MESSAGES.missing;
}

/** Makes user_roles match the role just saved on the person, so an old role never stays behind, and notes who did it. */
export async function finishRoleChange(input: { userId: string; actorId: string; oldRoleId: string | null; newRoleId: string | null }): Promise<string | null> {
  const { userId, actorId, oldRoleId, newRoleId } = input;
  const removed = await supabaseAdmin.from("user_roles").delete().eq("user_id", userId);
  const added = !removed.error && newRoleId ? await supabaseAdmin.from("user_roles").insert({ user_id: userId, role_id: newRoleId }) : null;
  const { invalidatePermissionCache } = await import("@/lib/permissions");
  invalidatePermissionCache(userId);
  const { error: logError } = await supabaseAdmin.from("user_master_audit_logs").insert({
    user_id: userId, operation: "ROLE_CHANGED", performed_by: actorId, payload: { old_role_id: oldRoleId, new_role_id: newRoleId },
  });
  if (logError) console.error("[finishRoleChange] history", logError.message);
  const error = removed.error || added?.error;
  return error ? `The role could not be fully saved. Save again, or contact IT support. (${error.message})` : null;
}
