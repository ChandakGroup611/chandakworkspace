/**
 * Who may change a person's access role (owner, 29 Dec 2026):
 * the Super Admin, the person's L1 (manager) and the person's L2 (level 2 manager). Nobody changes their own.
 * An L1 or L2 can give the standard role, or a role with no more access than their own.
 * Pure rules only, so the server and the screens use the same ones. The server check is lib/users/role.ts.
 */

/** Only a Super Admin gives these, or changes the role of someone who has one. */
const SUPER_ADMIN_ONLY_CODES = new Set([
  "SUPER_ADMIN", "ROLE_SUPER_ADMIN", "SUPERADMIN", "SUPER_ADMINISTRATOR", "ROLE_ADMIN", "ADMIN", "ADMIN-ROLE-ID", "USER_ADMIN",
]);
/** What everyone gets when they first sign in, so anyone who may set a role may give it. */
const STANDARD_CODES = new Set(["ROLE_AGENT", "STANDARD", "MEMBER"]);

export const ROLE_MESSAGES = {
  self: "You can't change your own role. Ask the Super Admin, or your L1 or L2 manager.",
  notAllowed: "Only the Super Admin, or this person's L1 or L2 manager, can change their role.",
  adminRole: "Unauthorized: only a Super Admin can assign the Super Admin role or another admin role.",
  adminPerson: "Only a Super Admin can change the role of someone who has an admin role.",
  above: "You can't give a role with more access than your own. Ask the Super Admin.",
  missing: "This role was not found. Refresh the page and choose again.",
  ownTeam: "Only a Super Admin can make you someone's L1 or L2 manager.",
} as const;

export type RoleActor = { id: string; isSuperAdmin: boolean };
export type RolePerson = { id: string; manager_id?: string | null; level2_manager_id?: string | null };
export type RoleInfo = { id: string; code: string; permissions: string[] };

export function canChangeRoleOf(actor: RoleActor, person: RolePerson): boolean {
  if (actor.isSuperAdmin) return true;
  if (!actor.id || actor.id === person.id) return false;
  return person.manager_id === actor.id || person.level2_manager_id === actor.id;
}

export const isAdminRole = (code: string | null | undefined) => SUPER_ADMIN_ONLY_CODES.has(String(code || "").toUpperCase());

/** Why this role can't be given by someone who holds `own`, or null when it can. */
export function whyRoleNotGiven(actor: RoleActor, role: RoleInfo, own: RoleInfo[]): string | null {
  if (actor.isSuperAdmin) return null;
  if (isAdminRole(role.code)) return ROLE_MESSAGES.adminRole;
  if (STANDARD_CODES.has(role.code.toUpperCase()) || own.some((r) => r.id === role.id)) return null;
  const held = new Set(own.flatMap((r) => r.permissions));
  return role.permissions.every((p) => held.has(p)) ? null : ROLE_MESSAGES.above;
}
