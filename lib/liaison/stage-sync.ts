/**
 * Shared Stage <-> Task <-> Daily Tracker <-> Milestone synchronization helpers.
 *
 * Non-"use server" module imported by both lib/actions/liaison.ts and
 * lib/actions/liaison-daily.ts so status updates, due-date extensions,
 * dependency cascades, and Milestone boundary updates stay in strict lockstep.
 */

import { supabaseAdmin } from "@/lib/supabase/service_role";
import { formatTenantDate, todayIST } from "@/lib/utils/date-utils";
import {
  computeInclusiveDurationDays,
  computeInclusiveEndDate,
  computeStartAfterDate,
  evaluateMilestoneBoundary,
  recalculateMilestoneEnvelope,
} from "@/lib/liaison/schedule-rules";

export interface StageSyncActor {
  userId: string;
  name: string;
  roleName: string;
}

interface StageAuditEntry {
  entity_type?: string;
  entity_id?: string | null;
  case_id?: string | null;
  action?: string;
  field_label?: string;
  old_display?: string | null;
  new_display?: string | null;
  reason?: string | null;
}

async function writeStageAudit(actor: StageSyncActor, entries: StageAuditEntry[]) {
  if (!entries.length) return;
  const rows = entries.map((e) => ({
    entity_type: e.entity_type || "stage",
    entity_id: e.entity_id ?? null,
    case_id: e.case_id ?? null,
    action: e.action || "Updated",
    field_label: e.field_label || "",
    old_display: e.old_display ?? null,
    new_display: e.new_display ?? null,
    reason: e.reason ?? null,
    actor_id: actor.userId,
    actor_name: actor.name,
    actor_role: actor.roleName,
  }));
  const { error } = await supabaseAdmin.from("liaison_audit_logs").insert(rows);
  if (error) console.error("[liaison/stage-sync] audit insert failed", error.message);
}

/** Returns any predecessor stages in `ids` that are not Done or Skipped yet, in sequence order. */
export async function findOpenStageDependencies(
  ids: unknown
): Promise<{ id: string; seq: number; name: string }[]> {
  const list = Array.isArray(ids) ? (ids as string[]).filter(Boolean) : [];
  if (!list.length) return [];
  const { data } = await supabaseAdmin
    .from("liaison_case_stages")
    .select("id, seq, name, status")
    .in("id", list)
    .order("seq");
  return (data || [])
    .filter((d) => d.status !== "Done" && d.status !== "Skipped")
    .map((d) => ({ id: String(d.id), seq: Number(d.seq), name: String(d.name) }));
}

/** Keeps the Milestone's start, end and target dates synced to its active Stage envelope + baseline. */
export async function syncLiaisonMilestoneTargetDates(caseId: string) {
  const { data: caseRow } = await supabaseAdmin.from("liaison_cases").select("*").eq("id", caseId).maybeSingle();
  if (!caseRow || Number((caseRow as { extension_count?: number }).extension_count || 0) > 0) return;

  const { data: stages } = await supabaseAdmin
    .from("liaison_case_stages")
    .select("planned_start, planned_end, status")
    .eq("case_id", caseId);

  const env = recalculateMilestoneEnvelope({
    stages: (stages || []).map((s) => ({
      planned_start: s.planned_start,
      planned_end: s.planned_end,
      status: s.status,
    })),
    baselineStart: (caseRow as { original_start_date?: string | null }).original_start_date || caseRow.start_date,
    baselineEnd:
      (caseRow as { original_end_date?: string | null }).original_end_date ||
      (caseRow as { end_date?: string | null }).end_date ||
      caseRow.target_date,
  });

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (env.start_date && env.start_date !== caseRow.start_date) patch.start_date = env.start_date;
  if (env.end_date) {
    if (env.end_date !== (caseRow as { end_date?: string | null }).end_date) patch.end_date = env.end_date;
    if (env.end_date !== caseRow.target_date) patch.target_date = env.end_date;
  }

  if (Object.keys(patch).length > 1) {
    const { error } = await supabaseAdmin.from("liaison_cases").update(patch).eq("id", caseId);
    if (error && /end_date/.test(error.message) && "end_date" in patch) {
      delete patch.end_date;
      await supabaseAdmin.from("liaison_cases").update(patch).eq("id", caseId);
    }
  }
}

/**
 * Re-computes dependent stage schedules after any predecessor stage end date or status changes,
 * cascades shifted dates to linked open un-extended tasks (and today's daily logs), and updates Milestone target dates.
 */
export async function rescheduleLiaisonDependents(actor: StageSyncActor, caseId: string): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from("liaison_case_stages")
    .select(
      "id, seq, name, status, task_id, planned_start, planned_end, duration_days, actual_end, depends_on_stage_ids, original_start_date, original_end_date, extension_count, pending_boundary_dates"
    )
    .eq("case_id", caseId)
    .order("seq");
  if (error || !data?.length) return 0;

  const rows = data.map((r) => ({
    ...r,
    depends_on_stage_ids: Array.isArray(r.depends_on_stage_ids) ? (r.depends_on_stage_ids as string[]) : [],
  }));
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  const finish = (r: (typeof rows)[number]): string | null =>
    r.status === "Skipped" ? null : r.status === "Done" ? r.actual_end || r.planned_end : r.planned_end;

  const allTaskIds = Array.from(new Set(rows.map((r) => r.task_id).filter(Boolean).map(String)));
  const linkedTaskById = new Map<string, { id: string; task_no: number | null; status: string; start_date: string | null; due_date: string | null; extension_count: number | null; is_deleted: boolean | null }>();
  if (allTaskIds.length) {
    const { data: taskRows } = await supabaseAdmin
      .from("liaison_tasks")
      .select("id, task_no, status, start_date, due_date, extension_count, is_deleted")
      .in("id", allTaskIds);
    (taskRows || []).forEach((t) => linkedTaskById.set(String(t.id), t as { id: string; task_no: number | null; status: string; start_date: string | null; due_date: string | null; extension_count: number | null; is_deleted: boolean | null }));
  }

  const audit: StageAuditEntry[] = [];
  const taskAudits: Record<string, unknown>[] = [];
  let moved = 0;
  const nowIso = new Date().toISOString();

  for (let pass = 0; pass < rows.length; pass++) {
    let changedThisPass = false;
    for (const r of rows) {
      if (r.status === "Done" || r.status === "Skipped" || !r.depends_on_stage_ids.length) continue;
      if (r.pending_boundary_dates) continue;

      const ends = r.depends_on_stage_ids
        .map((id) => byId.get(String(id)))
        .filter(Boolean)
        .map((d) => finish(d!))
        .filter((d): d is string => !!d);
      if (!ends.length) continue;

      const earliest = computeStartAfterDate(ends);
      if (!earliest) continue;

      const span =
        r.duration_days && Number(r.duration_days) >= 1
          ? Number(r.duration_days)
          : computeInclusiveDurationDays(r.planned_start, r.planned_end);
      const newEnd = span ? computeInclusiveEndDate(earliest, span) : r.planned_end;
      if (r.planned_start === earliest && (!newEnd || r.planned_end === newEnd)) continue;

      const latest = ends.reduce((m, d) => (d > m ? d : m));
      const update: Record<string, unknown> = {
        planned_start: earliest,
        planned_end: newEnd,
        original_start_date: r.original_start_date || r.planned_start,
        original_end_date: r.original_end_date || r.planned_end,
        updated_at: nowIso,
      };
      if (Number(r.extension_count || 0) > 0 && newEnd) update.extended_end_date = newEnd;

      const { error: upErr } = await supabaseAdmin.from("liaison_case_stages").update(update).eq("id", r.id);
      if (upErr) continue;

      const waitedOn = r.depends_on_stage_ids
        .map((id) => byId.get(String(id)))
        .filter(Boolean)
        .map((d) => d!.seq)
        .sort((a, b) => a - b);
      const depReason = `Stage ${waitedOn.join(", ")} ends ${formatTenantDate(latest)}`;

      audit.push({
        entity_type: "stage",
        entity_id: String(r.id),
        case_id: caseId,
        action: earliest > (r.planned_start || "") ? "Stage moved later" : "Stage schedule recalculated",
        field_label: `Stage ${r.seq} · Planned dates`,
        old_display: `${r.planned_start ? formatTenantDate(r.planned_start) : "—"} to ${r.planned_end ? formatTenantDate(r.planned_end) : "—"}`,
        new_display: `${formatTenantDate(earliest)} to ${newEnd ? formatTenantDate(newEnd) : "—"}`,
        reason: depReason,
      });

      // Cascade shifted stage dates onto the linked open task unless its dates were manually extended.
      if (r.task_id && newEnd) {
        const linkedTask = linkedTaskById.get(String(r.task_id));

        if (linkedTask && !linkedTask.is_deleted && linkedTask.status !== "Done" && Number(linkedTask.extension_count || 0) === 0) {
          const nextStart = earliest <= newEnd ? earliest : null;
          if (linkedTask.due_date !== newEnd || linkedTask.start_date !== nextStart) {
            await supabaseAdmin
              .from("liaison_tasks")
              .update({ start_date: nextStart, due_date: newEnd, updated_by: actor.userId, updated_at: nowIso })
              .eq("id", linkedTask.id);

            await syncDailyLogsFromTaskUpdate(actor.userId, String(linkedTask.id), {
              start_date: nextStart,
              due_date: newEnd,
            });

            taskAudits.push({
              task_id: linkedTask.id,
              task_no: linkedTask.task_no,
              action: "Due date changed",
              field_name: "due_date",
              field_label: "Due date",
              old_display: formatTenantDate(linkedTask.due_date),
              new_display: formatTenantDate(newEnd),
              reason: depReason,
              actor_id: actor.userId,
              actor_name: actor.name,
              actor_role: actor.roleName,
              source: "Web",
            });
            linkedTask.start_date = nextStart;
            linkedTask.due_date = newEnd;
          }
        }
      }

      r.planned_start = earliest;
      r.planned_end = newEnd;
      moved += 1;
      changedThisPass = true;
    }
    if (!changedThisPass) break;
  }

  if (taskAudits.length) await supabaseAdmin.from("liaison_task_audit_logs").insert(taskAudits);
  if (audit.length) await writeStageAudit(actor, audit);
  if (moved) await syncLiaisonMilestoneTargetDates(caseId);
  return moved;
}

/** Promotes a parent Milestone from "Not Started" to "In progress" when any stage starts or finishes. */
export async function syncLiaisonCaseStatusFromStages(actor: StageSyncActor, caseId: string): Promise<void> {
  const { data: caseRow } = await supabaseAdmin
    .from("liaison_cases")
    .select("id, status")
    .eq("id", caseId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!caseRow || caseRow.status !== "Not Started") return;

  const { data: activeStages } = await supabaseAdmin
    .from("liaison_case_stages")
    .select("id")
    .eq("case_id", caseId)
    .in("status", ["In progress", "Done", "Waiting on authority"])
    .limit(1);
  if (!activeStages?.length) return;

  const { error } = await supabaseAdmin
    .from("liaison_cases")
    .update({ status: "In progress", updated_at: new Date().toISOString() })
    .eq("id", caseId)
    .eq("status", "Not Started");
  if (!error) {
    await writeStageAudit(actor, [
      {
        entity_type: "case",
        entity_id: caseId,
        case_id: caseId,
        action: "Status updated",
        field_label: "Milestone status",
        old_display: "Not Started",
        new_display: "In progress",
        reason: "Auto-synced from stage progress",
      },
    ]);
  }
}

/**
 * Keeps a stage's status aligned with its linked Liaison Task (whether changed in Task detail or Daily Tracker).
 * Respects sequential stage dependency guards and advances dependent stages when Done.
 */
export async function syncLiaisonStageStatusFromTask(
  actor: StageSyncActor,
  task: {
    id: string;
    stage_id: string | null | undefined;
    status: string;
    status_category?: string | null;
    reviewer_id?: string | null;
  }
): Promise<{ id: string; seq: number; name: string; status: string; case_id: string } | null> {
  if (!task.stage_id) return null;

  const { data: st } = await supabaseAdmin
    .from("liaison_case_stages")
    .select("*")
    .eq("id", task.stage_id)
    .maybeSingle();

  if (!st || st.task_id !== task.id || st.status === "Done" || st.status === "Skipped") return null;

  const isDone = task.status === "Done" || task.status_category === "Done";
  const to = isDone
    ? "Done"
    : task.status === "In progress"
      ? "In progress"
      : task.status === "Waiting on authority"
        ? "Waiting on authority"
        : null;

  if (!to || to === st.status) return null;
  if ((to === "Done" || to === "In progress") && (await findOpenStageDependencies(st.depends_on_stage_ids)).length) {
    return null;
  }

  const today = todayIST();
  const update: Record<string, unknown> = { status: to, updated_at: new Date().toISOString() };
  if (!st.actual_start) update.actual_start = today;
  if (to === "Done") {
    update.actual_end = today;
    if (st.needs_approval && !st.approved_at) {
      update.approved_by = task.reviewer_id || actor.userId;
      update.approved_at = new Date().toISOString();
    }
  }

  const { error } = await supabaseAdmin.from("liaison_case_stages").update(update).eq("id", st.id);
  if (error) return null;

  await writeStageAudit(actor, [
    {
      entity_type: "stage",
      entity_id: String(st.id),
      case_id: String(st.case_id),
      action: "Stage status changed",
      field_label: `Stage ${st.seq}: ${st.name}`,
      old_display: String(st.status),
      new_display: to,
      reason: `Its task is ${task.status.toLowerCase()}`,
    },
  ]);

  if (to === "Done") {
    await rescheduleLiaisonDependents(actor, String(st.case_id));
  }
  await syncLiaisonCaseStatusFromStages(actor, String(st.case_id));

  return {
    id: String(st.id),
    seq: Number(st.seq),
    name: String(st.name),
    status: to,
    case_id: String(st.case_id),
  };
}

/**
 * Propagates an approved/auto-approved Liaison Task due-date extension onto its linked Stage,
 * cascades dependent stages via "Start After", and expands the parent Milestone target/end date if needed.
 */
export async function syncLiaisonStageScheduleFromTaskExtension(
  actor: StageSyncActor,
  params: {
    taskId: string;
    stageId?: string | null;
    extStart: string;
    extEnd: string;
    origStart: string;
    origEnd: string;
    extDays: number;
    extCount: number;
    reason?: string | null;
  }
): Promise<{ synced: boolean; case_id?: string; stage_id?: string }> {
  let stageId = params.stageId || null;
  if (!stageId) {
    const { data: taskRow } = await supabaseAdmin
      .from("liaison_tasks")
      .select("stage_id")
      .eq("id", params.taskId)
      .maybeSingle();
    stageId = taskRow?.stage_id ? String(taskRow.stage_id) : null;
  }
  if (!stageId) return { synced: false };

  const { data: st } = await supabaseAdmin
    .from("liaison_case_stages")
    .select("*")
    .eq("id", stageId)
    .maybeSingle();

  if (!st || st.task_id !== params.taskId || st.status === "Done" || st.status === "Skipped") {
    return { synced: false };
  }

  const nowIso = new Date().toISOString();
  const nextDuration =
    st.planned_start && params.extEnd >= String(st.planned_start)
      ? computeInclusiveDurationDays(String(st.planned_start), params.extEnd)
      : null;

  const stagePatch: Record<string, unknown> = {
    planned_end: params.extEnd,
    original_start_date: st.original_start_date || st.planned_start || params.origStart,
    original_end_date: st.original_end_date || st.planned_end || params.origEnd,
    extended_start_date: params.extStart,
    extended_end_date: params.extEnd,
    extended_days: params.extDays,
    extension_count: params.extCount,
    updated_at: nowIso,
  };
  if (nextDuration !== null) stagePatch.duration_days = nextDuration;

  const { error: stageErr } = await supabaseAdmin.from("liaison_case_stages").update(stagePatch).eq("id", st.id);
  if (stageErr) return { synced: false };

  const caseId = String(st.case_id);
  await writeStageAudit(actor, [
    {
      entity_type: "stage",
      entity_id: String(st.id),
      case_id: caseId,
      action: "Stage due date extended",
      field_label: `Stage ${st.seq} · Planned end`,
      old_display: st.planned_end ? formatTenantDate(String(st.planned_end)) : formatTenantDate(params.origEnd),
      new_display: `${formatTenantDate(params.extEnd)} (+${params.extDays}d from task extension)`,
      reason: params.reason || null,
    },
  ]);

  await rescheduleLiaisonDependents(actor, caseId);

  // Ensure parent Milestone boundary never lags behind the extended stage (or cascaded downstream stages)
  const [{ data: caseRow }, { data: allStages }] = await Promise.all([
    supabaseAdmin.from("liaison_cases").select("id, start_date, end_date, target_date").eq("id", caseId).maybeSingle(),
    supabaseAdmin.from("liaison_case_stages").select("planned_start, planned_end, status").eq("case_id", caseId),
  ]);

  if (caseRow && allStages?.length) {
    const boundary = evaluateMilestoneBoundary(
      caseRow.start_date,
      (caseRow as { end_date?: string | null }).end_date || caseRow.target_date,
      allStages
    );
    if (boundary.exceedsEnd && boundary.maxStageEnd) {
      const currentEnd = (caseRow as { end_date?: string | null }).end_date || caseRow.target_date;
      const casePatch: Record<string, unknown> = {
        end_date: boundary.maxStageEnd,
        target_date: boundary.maxStageEnd,
        updated_at: nowIso,
      };
      const { error: caseErr } = await supabaseAdmin.from("liaison_cases").update(casePatch).eq("id", caseId);
      if (caseErr && /end_date/.test(caseErr.message)) {
        delete casePatch.end_date;
        await supabaseAdmin.from("liaison_cases").update(casePatch).eq("id", caseId);
      }
      await writeStageAudit(actor, [
        {
          entity_type: "case",
          entity_id: caseId,
          case_id: caseId,
          action: "Milestone boundary updated",
          field_label: "Target date",
          old_display: currentEnd ? formatTenantDate(String(currentEnd)) : "—",
          new_display: formatTenantDate(boundary.maxStageEnd),
          reason: params.reason || `Stage ${st.seq} task due date extended`,
        },
      ]);
    }
  }

  return { synced: true, case_id: caseId, stage_id: String(st.id) };
}

/**
 * Mirrors Task field updates (status, priority, title, dates) onto today's/upcoming
 * active Daily Tracker snapshots linked to `taskId`, leaving historical logs untouched.
 */
export async function syncDailyLogsFromTaskUpdate(
  actorUserId: string,
  taskId: string,
  patch: {
    activity_title?: string;
    status?: string;
    status_id?: string | null;
    priority?: string;
    priority_id?: string | null;
    start_date?: string | null;
    due_date?: string | null;
    completed_at?: string | null;
  }
) {
  const update: Record<string, unknown> = {};
  if (patch.activity_title !== undefined) update.activity_title = patch.activity_title;
  if (patch.status !== undefined) update.status = patch.status;
  if (patch.status_id !== undefined) update.status_id = patch.status_id;
  if (patch.priority !== undefined) update.priority = patch.priority;
  if (patch.priority_id !== undefined) update.priority_id = patch.priority_id;
  if (patch.start_date !== undefined) update.start_date = patch.start_date;
  if (patch.due_date !== undefined) update.due_date = patch.due_date;
  if (patch.completed_at !== undefined) update.completed_at = patch.completed_at;
  if (!Object.keys(update).length) return;

  update.updated_by = actorUserId;
  update.updated_at = new Date().toISOString();

  await supabaseAdmin
    .from("liaison_daily_work_logs")
    .update(update)
    .eq("task_id", taskId)
    .eq("is_deleted", false)
    .gte("log_date", todayIST());
}
