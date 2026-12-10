import { can, RecordScopeConstraint } from "../module-access";

export const LIAISON_MODULE = "LIAISON" as const;

export const LIAISON_ROLES = {
  STANDARD: "STANDARD",
  LIAISON_EXECUTIVE: "LIAISON_EXECUTIVE",
  LIAISON_MANAGER: "LIAISON_MANAGER",
  LIAISON_MANAGEMENT: "LIAISON_MANAGEMENT",
  LIAISON_ADMIN: "LIAISON_ADMIN",
} as const;

export const LIAISON_PERMISSIONS = {
  LIAISON_VIEW: "LIAISON_VIEW",
  LIAISON_TASK_CREATE: "LIAISON_TASK_CREATE",
  LIAISON_TASK_EDIT: "LIAISON_TASK_EDIT",
  LIAISON_TASK_DELETE: "LIAISON_TASK_DELETE",
  LIAISON_CASE_CREATE: "LIAISON_CASE_CREATE",
  LIAISON_CASE_EDIT: "LIAISON_CASE_EDIT",
  LIAISON_STAGE_UPDATE: "LIAISON_STAGE_UPDATE",
  LIAISON_DOC_UPLOAD: "LIAISON_DOC_UPLOAD",
  LIAISON_FOLLOWUP: "LIAISON_FOLLOWUP",
  LIAISON_PAYMENT_RECORD: "LIAISON_PAYMENT_RECORD",
  LIAISON_APPROVE: "LIAISON_APPROVE",
  LIAISON_EXPORT: "LIAISON_EXPORT",
  LIAISON_DELETE: "LIAISON_DELETE",
  LIAISON_MASTERS: "LIAISON_MASTERS",
  LIAISON_MANAGE: "LIAISON_MANAGE",
} as const;

export type LiaisonPermission = keyof typeof LIAISON_PERMISSIONS;

/** Module-wise check, with LIAISON_MANAGE as the administrative superset. */
export async function canLiaison(userId: string, permission: LiaisonPermission, record?: RecordScopeConstraint): Promise<boolean> {
  if (await can(userId, LIAISON_MODULE, permission, record)) return true;
  if (permission !== "LIAISON_MANAGE") return can(userId, LIAISON_MODULE, "LIAISON_MANAGE", record);
  return false;
}
