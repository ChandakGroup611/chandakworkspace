/**
 * Rules a task's status change must pass, wherever the change comes from
 * (task page, Daily tracker status picker, Quick-update, Log / Edit).
 *
 * Non-"use server" module so lib/actions/liaison-daily.ts can share the same
 * checks the task page applies in lib/actions/liaison.ts (updateLiaisonTask):
 * approval before done, task dependency before done, stage dependency before
 * the task becomes active.
 */

import { supabaseAdmin } from "@/lib/supabase/service_role";
import { findOpenStageDependencies } from "@/lib/liaison/stage-sync";

const OUT_OF_ORDER = "Not in order yet.";

export interface StatusGuardTask {
  task_no?: number | string | null;
  status?: string | null;
  needs_approval?: boolean | null;
  approval_status?: string | null;
  depends_on_task_id?: string | null;
  stage_id?: string | null;
}

/** Status category of a master row, falling back to the status name for the built-in names. */
function categoryOf(name: string, category?: string | null): string {
  if (category) return category;
  if (name === "Done") return "Done";
  if (name === "Waiting on authority") return "Waiting";
  return name;
}

/**
 * Returns an error message when the task may not move to the given status, or null when it may.
 * Moving a task to a status it already has is always allowed.
 */
export async function taskStatusChangeBlocker(
  task: StatusGuardTask,
  nextStatusName: string,
  nextCategory?: string | null
): Promise<string | null> {
  const prev = String(task.status || "Open");
  if (prev === nextStatusName) return null;
  const cat = categoryOf(nextStatusName, nextCategory);
  const label = task.task_no ? `T-${task.task_no}` : "This task";
  const turningDone = cat === "Done" && prev !== "Done";

  if (turningDone) {
    const { data: settings } = await supabaseAdmin.from("liaison_settings").select("approval_mandatory").eq("id", 1).maybeSingle();
    const needs = Boolean(settings?.approval_mandatory) || Boolean(task.needs_approval);
    if (needs) {
      const status = task.approval_status || "Pending";
      if (status !== "Approved") {
        return status === "Rejected"
          ? `${label}: the approval was rejected. Fix the task and send it for approval again before marking it done.`
          : `${label} needs approval before it can be marked done. Open the task and send it for approval.`;
      }
    }
    if (task.depends_on_task_id) {
      const { data: dep } = await supabaseAdmin
        .from("liaison_tasks")
        .select("task_no, title, status, is_deleted")
        .eq("id", task.depends_on_task_id)
        .maybeSingle();
      if (dep && !dep.is_deleted && dep.status !== "Done") {
        return `${OUT_OF_ORDER} Finish T-${dep.task_no} "${dep.title}" before ${label}. It depends on it.`;
      }
    }
  }

  const turningActive = cat === "Done" || cat === "In progress" || cat === "Waiting";
  if (turningActive && task.stage_id) {
    const { data: st } = await supabaseAdmin.from("liaison_case_stages").select("depends_on_stage_ids").eq("id", task.stage_id).maybeSingle();
    const waiting = await findOpenStageDependencies(st?.depends_on_stage_ids);
    if (waiting.length) {
      const names = waiting.map((w) => `${w.seq}. ${w.name}`).join(", ");
      return `${OUT_OF_ORDER} ${label}'s stage waits for stage${waiting.length === 1 ? "" : "s"} ${names}. Finish ${waiting.length === 1 ? "it" : "them"} first, or mark ${waiting.length === 1 ? "it" : "them"} skipped.`;
    }
  }
  return null;
}
