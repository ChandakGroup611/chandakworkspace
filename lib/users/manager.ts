import { supabaseAdmin } from "@/lib/supabase/service_role";

/**
 * The one way the app changes who someone reports to (user_master.manager_id).
 * The database writes the history row and refuses a loop (20261229020000_liaison_org_structure.sql).
 * Callers check first that the person asking is a Super Admin; Microsoft sync only fills an empty one.
 */
export type ManagerChangeSource = "org_structure" | "undo" | "users" | "invite" | "microsoft";

export type ManagerChangeResult =
  | { ok: true; changed: boolean }
  | { ok: false; reason: "loop" | "stale" | "failed"; error: string };

export const MANAGER_LOCKED_MESSAGE = "Only the Super Admin can change managers.";

const LOOP_MESSAGE = "This would make a loop. A person can't report to themselves or to anyone in their own team.";

export async function setUserManager(input: {
  userId: string;
  managerId: string | null;
  /** Who asked for it; null when it came from Microsoft. */
  actorId: string | null;
  source: ManagerChangeSource;
  /** When given, the change is refused if the saved manager is no longer this one. */
  expectedManagerId?: string | null;
}): Promise<ManagerChangeResult> {
  const { data, error } = await supabaseAdmin.rpc("set_user_manager", {
    p_user: input.userId,
    p_manager: input.managerId,
    p_actor: input.actorId,
    p_source: input.source,
    p_check_expected: input.expectedManagerId !== undefined,
    p_expected: input.expectedManagerId ?? null,
  });
  if (!error) return { ok: true, changed: Boolean(data) };
  if (error.code === "MGR01") return { ok: false, reason: "loop", error: LOOP_MESSAGE };
  if (error.code === "MGR03") return { ok: false, reason: "stale", error: "Someone else just changed this person's manager. The latest is shown now." };
  console.error("[setUserManager]", error.code, error.message);
  return { ok: false, reason: "failed", error: "The manager could not be saved. Try again, or contact IT support." };
}

/** Takes the manager out of a Microsoft update, so a refused manager never stops the rest of the profile. */
export function takeManager(payload: Record<string, unknown>): string | null {
  const managerId = typeof payload.manager_id === "string" ? payload.manager_id : null;
  delete payload.manager_id;
  return managerId;
}

/** Microsoft fills a manager only when none is set. Returns the manager now saved, or null when nothing was linked. */
export async function linkManagerFromMicrosoft(userId: string, managerId: string | null): Promise<string | null> {
  if (!managerId) return null;
  const res = await setUserManager({ userId, managerId, actorId: null, source: "microsoft", expectedManagerId: null });
  return res.ok ? managerId : null;
}
