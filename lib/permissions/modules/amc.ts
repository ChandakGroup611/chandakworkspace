import { can, RecordScopeConstraint } from "../module-access";

export const AMC_MODULE = "AMC" as const;

export const AMC_ROLES = {
  AMC_ADMIN: "AMC_ADMIN",
  STANDARD: "STANDARD",
} as const;

export const AMC_PERMISSIONS = {
  AMC_VIEW: "AMC_VIEW",
  AMC_CREATE: "AMC_CREATE",
  AMC_UPDATE: "AMC_UPDATE",
  AMC_DELETE: "AMC_DELETE",
  AMC_MANAGE: "AMC_MANAGE",
} as const;

export type AmcPermission = keyof typeof AMC_PERMISSIONS;

export async function canAmc(
  userId: string,
  permission: AmcPermission,
  record?: RecordScopeConstraint
): Promise<boolean> {
  if (await can(userId, AMC_MODULE, permission, record)) {
    return true;
  }
  if (permission !== "AMC_VIEW") {
    return can(userId, AMC_MODULE, "AMC_MANAGE", record);
  }
  return false;
}
