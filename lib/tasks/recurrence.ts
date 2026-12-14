import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { todayIST } from "@/lib/utils/date-utils";
import { dispatchNotification } from "@/lib/actions/notifications";
import { queueBusinessEvent } from "@/lib/actions/notification-engine";
import {
  addDaysToDateStr,
  computeNextDateOnOrBeforeEnd,
  type RecurrenceFrequency,
} from "./recurrence-dates";

export * from "./recurrence-dates";

const MAX_CATCHUP_PER_RULE = 31;

async function ensureMembershipsPreservingRole(workspaceId: string, userIds: string[]) {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (!workspaceId || uniqueIds.length === 0) return;

  const { data: existing } = await supabaseAdmin
    .from("workspace_members")
    .select("user_id, role, is_deleted")
    .eq("workspace_id", workspaceId)
    .in("user_id", uniqueIds);

  const existingByUser = new Map<string, { role: string | null; is_deleted: boolean | null }>(
    (existing || []).map((row: any) => [row.user_id, { role: row.role, is_deleted: row.is_deleted }])
  );

  const toUpsert: { workspace_id: string; user_id: string; role: string; is_deleted: boolean }[] = [];
  for (const uid of uniqueIds) {
    const cur = existingByUser.get(uid);
    if (!cur || cur.is_deleted === true) {
      toUpsert.push({
        workspace_id: workspaceId,
        user_id: uid,
        role: cur?.role || "member",
        is_deleted: false,
      });
    }
  }

  if (toUpsert.length > 0) {
    await supabaseAdmin
      .from("workspace_members")
      .upsert(toUpsert, { onConflict: "workspace_id,user_id" });
  }
}

/**
 * Spawns one task or sub-task occurrence for `occurrenceDateStr` (YYYY-MM-DD) from `rule`.
 * Idempotent on `(recurrence_rule_id, recurrence_occurrence_date)` via DB unique index.
 */
export async function spawnTaskFromRecurrenceRule(
  rule: any,
  occurrenceDateStr: string
): Promise<{ task: any | null; created: boolean; error?: string }> {
  const taskStart = occurrenceDateStr;
  const dueOffset = Math.max(0, Number(rule.due_offset_days || 0));
  const taskEnd = addDaysToDateStr(occurrenceDateStr, dueOffset);
  const creatorId = rule.created_by;

  const rawParticipants = Array.isArray(rule.participants) ? rule.participants : [];
  const candidateIds = Array.from(
    new Set(rawParticipants.map((p: any) => p?.user_id).filter(Boolean) as string[])
  );
  const allRelevantUserIds = Array.from(
    new Set([creatorId, ...(rule.assigned_to ? [rule.assigned_to] : []), ...candidateIds].filter(Boolean))
  );

  // Verify assignees/participants are still active AND belong to this workspace (matches validate_task_assignment DB trigger)
  const [{ data: activeUsers }, { data: wsMemberRows }, { data: wsOwnerRow }] = await Promise.all([
    allRelevantUserIds.length > 0
      ? supabaseAdmin
          .from("user_master")
          .select("id")
          .in("id", allRelevantUserIds)
          .eq("is_active", true)
          .eq("is_deleted", false)
      : Promise.resolve({ data: [] } as any),
    rule.workspace_id && allRelevantUserIds.length > 0
      ? supabaseAdmin
          .from("workspace_members")
          .select("user_id")
          .eq("workspace_id", rule.workspace_id)
          .in("user_id", allRelevantUserIds)
          .eq("is_deleted", false)
      : Promise.resolve({ data: [] } as any),
    rule.workspace_id
      ? supabaseAdmin
          .from("workspaces")
          .select("workspace_owner_id")
          .eq("id", rule.workspace_id)
          .maybeSingle()
      : Promise.resolve({ data: null } as any),
  ]);

  const activeUserSet = new Set<string>((activeUsers || []).map((u: any) => u.id));
  const activeWsMemberSet = new Set<string>((wsMemberRows || []).map((m: any) => m.user_id));

  if (
    wsOwnerRow?.workspace_owner_id &&
    activeUserSet.has(wsOwnerRow.workspace_owner_id) &&
    !activeWsMemberSet.has(wsOwnerRow.workspace_owner_id)
  ) {
    await ensureMembershipsPreservingRole(rule.workspace_id, [wsOwnerRow.workspace_owner_id]);
    activeWsMemberSet.add(wsOwnerRow.workspace_owner_id);
  }

  let assignedTo: string | null = rule.assigned_to || null;
  if (assignedTo && (!activeUserSet.has(assignedTo) || (rule.workspace_id && !activeWsMemberSet.has(assignedTo)))) {
    assignedTo = null;
  }

  const { data: task, error: insertErr } = await supabaseAdmin
    .from("tasks")
    .insert([
      {
        workspace_id: rule.workspace_id,
        sub_workspace_id: null,
        parent_task_id: rule.parent_task_id || null,
        sprint_id: rule.sprint_id || null,
        template_id: rule.template_id || null,
        subject: rule.subject,
        description: rule.description || null,
        priority_id: rule.priority_id,
        department_id: rule.department_id || null,
        status_id: rule.status_id,
        start_date: taskStart,
        end_date: taskEnd,
        estimated_hours: rule.estimated_hours ?? null,
        custom_fields: rule.custom_fields || {},
        created_by: creatorId,
        assigned_to: assignedTo,
        owner_id: assignedTo || creatorId,
        recurrence_rule_id: rule.id,
        recurrence_occurrence_date: occurrenceDateStr,
      },
    ])
    .select()
    .single();

  if (insertErr) {
    // Postgres unique violation -> already created for this rule & date
    if (insertErr.code === "23505") {
      const { data: existing } = await supabaseAdmin
        .from("tasks")
        .select("*")
        .eq("recurrence_rule_id", rule.id)
        .eq("recurrence_occurrence_date", occurrenceDateStr)
        .eq("is_deleted", false)
        .maybeSingle();
      return { task: existing || null, created: false };
    }
    console.error("[Recurrence] Failed to spawn task:", insertErr);
    return { task: null, created: false, error: insertErr.message };
  }

  // Insert active workspace-member participants (Primary, Executors, Watchers)
  if (candidateIds.length > 0) {
    const rolePriority: Record<string, number> = {
      OWNER: 4,
      EXECUTOR: 3,
      REVIEWER: 2,
      WATCHER: 1,
    };
    const roleByUser = new Map<string, string>();
    for (const p of rawParticipants) {
      if (!p?.user_id || !activeUserSet.has(p.user_id)) continue;
      if (rule.workspace_id && !activeWsMemberSet.has(p.user_id)) continue;
      const prev = roleByUser.get(p.user_id);
      const nextScore = rolePriority[p.participation_role] || 0;
      const prevScore = prev ? rolePriority[prev] || 0 : -1;
      if (nextScore > prevScore) {
        roleByUser.set(p.user_id, p.participation_role || "EXECUTOR");
      }
    }
    const participantRows = Array.from(roleByUser.entries()).map(
      ([user_id, participation_role]) => ({
        task_id: task.id,
        user_id,
        participation_role,
      })
    );
    if (participantRows.length > 0) {
      await supabaseAdmin
        .from("task_participants")
        .upsert(participantRows, { onConflict: "task_id,user_id" });
    }
  }

  // Copy checklist items
  const rawChecklists = Array.isArray(rule.checklist_items) ? rule.checklist_items : [];
  if (rawChecklists.length > 0) {
    await supabaseAdmin.from("task_checklists").insert(
      rawChecklists.map((label: string) => ({
        task_id: task.id,
        label,
        is_completed: false,
      }))
    );
  }

  // Copy attachment links
  const rawAttachments = Array.isArray(rule.attachments) ? rule.attachments : [];
  if (rawAttachments.length > 0) {
    await supabaseAdmin.from("task_attachments").insert(
      rawAttachments.map((att: any) => ({
        task_id: task.id,
        file_name: att.file_name,
        file_url: att.file_url,
        file_type: att.file_type,
        size: att.size,
        uploaded_by: creatorId,
      }))
    );
  }

  // Initial remark + activity log
  if (rule.description && String(rule.description).trim() !== "") {
    await supabaseAdmin.from("task_comments").insert([
      {
        task_id: task.id,
        author_id: creatorId,
        content: String(rule.description).trim(),
      },
    ]);
  }

  await supabaseAdmin.from("task_activity_logs").insert([
    {
      task_id: task.id,
      actor_id: creatorId,
      action: "TASK_CREATED",
      new_state: {
        subject: task.subject,
        recurrence_rule_id: rule.id,
        recurrence_occurrence_date: occurrenceDateStr,
        frequency: rule.frequency,
      },
    },
  ]);

  let creatorName = "System";
  if (creatorId) {
    const { data: creator } = await supabaseAdmin
      .from("user_master")
      .select("full_name")
      .eq("id", creatorId)
      .maybeSingle();
    if (creator?.full_name) creatorName = creator.full_name;
  }

  if (assignedTo) {
    dispatchNotification(
      assignedTo,
      "Recurring Task Assigned",
      `You have been assigned as primary assignee to recurring task "${task.subject}".`,
      `/tasks/${task.id}`,
      "TASK",
      "ASSIGNED",
      {
        task_id: task.id,
        task_code: task.task_code,
        task_name: task.subject,
        status: "NEW",
        workspace_id: task.workspace_id,
        creator_name: creatorName,
        actor_name: creatorName,
        actor_id: creatorId,
        _disableEmail: true,
      }
    ).catch((e) => console.warn("[Recurrence] Primary notification failed:", e));
  }

  for (const p of rawParticipants) {
    if (p?.user_id && p.user_id !== assignedTo) {
      dispatchNotification(
        p.user_id,
        "Recurring Task Assignment",
        `You have been assigned as ${String(p.participation_role || "executor").toLowerCase()} to recurring task "${task.subject}".`,
        `/tasks/${task.id}`,
        "TASK",
        "ASSIGNED",
        {
          task_id: task.id,
          task_code: task.task_code,
          task_name: task.subject,
          status: "NEW",
          workspace_id: task.workspace_id,
          creator_name: creatorName,
          actor_name: creatorName,
          actor_id: creatorId,
          _disableEmail: true,
        }
      ).catch((e) => console.warn("[Recurrence] Participant notification failed:", e));
    }
  }

  queueBusinessEvent("Task", "Assigned", {
    entity_id: task.id,
    triggering_user_id: creatorId,
    status: "NEW",
    task_name: task.subject,
    created_by: creatorId,
    creator_name: creatorName,
    assigned_to: assignedTo,
    priority: task.priority_id,
    due_date: task.end_date,
    workspace_id: task.workspace_id,
    is_subtask: Boolean(task.parent_task_id),
    parent_task_id: task.parent_task_id || null,
    task_type: task.parent_task_id ? "Subtask" : "Task",
    link: `${process.env.NEXT_PUBLIC_SITE_URL || "https://chandakgroup.tech"}/tasks/${task.id}`,
    _disableInApp: true,
  }).catch((e) => console.warn("[Recurrence] Business event queue failed:", e));

  return { task, created: true };
}

/**
 * Generates any due recurring tasks/sub-tasks whose `next_run_date <= today (IST)`
 * and advances `next_run_date` cleanly until `end_date` (inclusive).
 */
export async function processDueRecurringTasks(referenceToday?: string): Promise<{
  processedRules: number;
  createdTasks: number;
  errors: string[];
}> {
  const today = referenceToday || todayIST();
  const { data: dueRules, error } = await supabaseAdmin
    .from("task_recurrence_rules")
    .select("*")
    .eq("is_active", true)
    .eq("is_deleted", false)
    .not("next_run_date", "is", null)
    .lte("next_run_date", today)
    .order("next_run_date", { ascending: true })
    .limit(200);

  if (error) {
    console.error("[Recurrence] Query failed:", error);
    return { processedRules: 0, createdTasks: 0, errors: [error.message] };
  }

  if (!dueRules || dueRules.length === 0) {
    return { processedRules: 0, createdTasks: 0, errors: [] };
  }

  let createdTasks = 0;
  let processedRules = 0;
  const errors: string[] = [];

  for (const rule of dueRules) {
    try {
      // Ensure target workspace (and parent task for sub-tasks) still exist and are active
      const { data: wsRow } = await supabaseAdmin
        .from("workspaces")
        .select("id")
        .eq("id", rule.workspace_id)
        .eq("is_deleted", false)
        .maybeSingle();

      let parentValid = true;
      if (rule.parent_task_id) {
        const { data: ptRow } = await supabaseAdmin
          .from("tasks")
          .select("id")
          .eq("id", rule.parent_task_id)
          .eq("is_deleted", false)
          .maybeSingle();
        parentValid = Boolean(ptRow);
      }

      if (!wsRow || !parentValid) {
        await supabaseAdmin
          .from("task_recurrence_rules")
          .update({
            is_active: false,
            next_run_date: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", rule.id);
        continue;
      }

      let cursorDate: string | null = rule.next_run_date;
      let lastGenerated: string | null = rule.last_generated_date || null;
      let createdForRule = 0;
      let steps = 0;
      let sourceTaskId: string | null = rule.source_task_id || null;

      while (
        cursorDate &&
        cursorDate <= today &&
        cursorDate <= rule.end_date &&
        steps < MAX_CATCHUP_PER_RULE
      ) {
        steps++;
        const spawnRes = await spawnTaskFromRecurrenceRule(rule, cursorDate);
        if (spawnRes.error) {
          errors.push(`Rule ${rule.id} (${cursorDate}): ${spawnRes.error}`);
          break;
        }
        if (spawnRes.created) {
          createdForRule++;
          createdTasks++;
        }
        if (!sourceTaskId && spawnRes.task?.id) {
          sourceTaskId = spawnRes.task.id;
        }
        lastGenerated = cursorDate;
        cursorDate = computeNextDateOnOrBeforeEnd(
          cursorDate,
          rule.end_date,
          rule.frequency as RecurrenceFrequency,
          Number(rule.anchor_day),
          Number(rule.anchor_month)
        );
      }

      const nextRunDate = cursorDate && cursorDate <= rule.end_date ? cursorDate : null;

      await supabaseAdmin
        .from("task_recurrence_rules")
        .update({
          source_task_id: sourceTaskId,
          last_generated_date: lastGenerated,
          next_run_date: nextRunDate,
          occurrences_created: Number(rule.occurrences_created || 0) + createdForRule,
          is_active: Boolean(nextRunDate),
          updated_at: new Date().toISOString(),
        })
        .eq("id", rule.id);

      processedRules++;
    } catch (err: any) {
      errors.push(`Rule ${rule.id}: ${err?.message || String(err)}`);
    }
  }

  if (createdTasks > 0) {
    try {
      revalidatePath("/workspaces");
      revalidatePath("/workspaces/tasks");
    } catch {
      // Safe no-op when executed inside background scheduler outside a Next request
    }
  }

  return { processedRules, createdTasks, errors };
}
