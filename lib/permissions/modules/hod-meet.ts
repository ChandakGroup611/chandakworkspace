import { can, RecordScopeConstraint } from "../module-access";

export const HOD_MEET_MODULE = "HOD_MEET" as const;

export const HOD_MEET_PERMISSIONS = {
  HOD_MEET_VIEW: "HOD_MEET_VIEW",
  HOD_MEET_TASK_CREATE: "HOD_MEET_TASK_CREATE",
  HOD_MEET_TASK_EDIT: "HOD_MEET_TASK_EDIT",
  HOD_MEET_TASK_DELETE: "HOD_MEET_TASK_DELETE",
  HOD_MEET_PROJECT_CREATE: "HOD_MEET_PROJECT_CREATE",
  HOD_MEET_PROJECT_EDIT: "HOD_MEET_PROJECT_EDIT",
  HOD_MEET_PROJECT_DELETE: "HOD_MEET_PROJECT_DELETE",
  HOD_MEET_EXPORT: "HOD_MEET_EXPORT",
  HOD_MEET_MANAGE: "HOD_MEET_MANAGE",
} as const;

export type HodMeetPermission = keyof typeof HOD_MEET_PERMISSIONS;

/** Module-wise check, with HOD_MEET_MANAGE as the administrative superset. */
export async function canHodMeet(userId: string, permission: HodMeetPermission, record?: RecordScopeConstraint): Promise<boolean> {
  if (await can(userId, HOD_MEET_MODULE, permission, record)) return true;
  if (permission !== "HOD_MEET_MANAGE") return can(userId, HOD_MEET_MODULE, "HOD_MEET_MANAGE", record);
  return false;
}
