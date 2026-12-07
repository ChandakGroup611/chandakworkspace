import { supabaseAdmin } from "@/lib/supabase/service_role";
import { notifyDrawingEvent } from "@/lib/dmac/notify";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { computeAndRecordFieldDiffs, recordDesignFieldAudit } from "@/lib/design/field-audit";
import { resolveUserDesignDepartmentId } from "@/lib/dmac/design-users-internal";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TERMINAL_COORDINATION = new Set(["DRAWING_COORDINATION_COMPLETED", "CLOSED", "DESIGN_ACCEPTED"]);

/** Month-end safe schedule calculation anchored to server timestamp in Asia/Kolkata. */
export function computeNextDate(
  baseIso: string,
  intervalType: "WEEKLY" | "MONTHLY" | "CUSTOM",
  intervalDays = 7,
  customIso?: string | null
): string {
  if (intervalType === "CUSTOM" && customIso) {
    const parsed = new Date(customIso);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  const base = new Date(baseIso);
  if (intervalType === "MONTHLY") {
    const IST_OFFSET_MS = 330 * 60000;
    const ist = new Date(base.getTime() + IST_OFFSET_MS);
    const year = ist.getUTCFullYear();
    const targetMonth = ist.getUTCMonth() + 1;
    const daysInTarget = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate();
    const clampedDay = Math.min(ist.getUTCDate(), daysInTarget);
    const nextIst = Date.UTC(year, targetMonth, clampedDay, ist.getUTCHours(), ist.getUTCMinutes(), ist.getUTCSeconds());
    return new Date(nextIst - IST_OFFSET_MS).toISOString();
  }
  const days = Math.max(1, intervalType === "WEEKLY" ? intervalDays || 7 : intervalDays || 1);
  return new Date(base.getTime() + days * 86400000).toISOString();
}

export async function resolveScheduleInterval(
  code: string
): Promise<{ code: string; intervalType: "WEEKLY" | "MONTHLY" | "CUSTOM"; intervalDays: number }> {
  const { data } = await supabaseAdmin
    .from("drawing_schedule_intervals")
    .select("code, interval_type, interval_days")
    .eq("code", code)
    .eq("is_deleted", false)
    .maybeSingle();
  if (data) {
    return {
      code: data.code,
      intervalType: data.interval_type,
      intervalDays: Number(data.interval_days || 7),
    };
  }
  if (code === "MONTHLY") return { code: "MONTHLY", intervalType: "MONTHLY", intervalDays: 30 };
  if (code === "CUSTOM") return { code: "CUSTOM", intervalType: "CUSTOM", intervalDays: 1 };
  return { code: "WEEKLY", intervalType: "WEEKLY", intervalDays: 7 };
}

export async function resolveTaskStatusId(coordinationStatusCode: string): Promise<string | null> {
  const { data: cs } = await supabaseAdmin
    .from("drawing_coordination_statuses")
    .select("task_status_code")
    .eq("code", coordinationStatusCode)
    .maybeSingle();
  const targetCode = cs?.task_status_code || "WORK INPROGRESS";
  const { data: sm } = await supabaseAdmin
    .from("status_master")
    .select("id")
    .eq("scope_type", "TASK")
    .eq("status_code", targetCode)
    .eq("is_deleted", false)
    .maybeSingle();
  if (sm?.id) return sm.id;
  const { data: fallback } = await supabaseAdmin
    .from("status_master")
    .select("id")
    .eq("scope_type", "TASK")
    .eq("is_deleted", false)
    .order("status_order")
    .limit(1)
    .maybeSingle();
  return fallback?.id || null;
}

export async function appendAudit(params: {
  trackerId: string;
  drawingId: string;
  drawingNumber: string;
  revNo: number;
  taskId?: string | null;
  previousStatus?: string | null;
  newStatus?: string | null;
  action: string;
  actorId?: string | null;
  actorEmail?: string | null;
  prevDeptId?: string | null;
  newDeptId?: string | null;
  prevUserId?: string | null;
  newUserId?: string | null;
  details?: Record<string, any>;
}) {
  await supabaseAdmin.from("drawing_coordination_audit_logs").insert({
    tracker_id: params.trackerId,
    drawing_id: params.drawingId,
    drawing_number: params.drawingNumber,
    rev_no: params.revNo,
    task_id: params.taskId || null,
    previous_status: params.previousStatus || null,
    new_status: params.newStatus || null,
    action: params.action,
    actor_id: params.actorId || null,
    actor_email: params.actorEmail || null,
    previous_responsible_department_id: params.prevDeptId || null,
    new_responsible_department_id: params.newDeptId || null,
    previous_responsible_user_id: params.prevUserId || null,
    new_responsible_user_id: params.newUserId || null,
    details: params.details || {},
  });
}

/** Resolve default receiving Design Department ID (design_departments FK on drawing_coordination_tracker). */
async function resolveDefaultDesignDepartmentId(): Promise<string | null> {
  const { data: engDepts } = await supabaseAdmin
    .from("design_departments")
    .select("id, name")
    .eq("is_deleted", false)
    .eq("is_active", true)
    .order("sort_order")
    .limit(20);
  const rows = engDepts || [];
  const exactEng = rows.find((d: any) => /engineering/i.test(String(d.name || "")));
  return exactEng?.id || rows[0]?.id || null;
}

/** Map a design_departments.id to core public.departments.id so tasks.department_id FK never breaks. */
async function resolveCoreTaskDepartmentId(designDeptId: string | null): Promise<string | null> {
  if (!designDeptId || !UUID_RE.test(designDeptId)) return null;
  const { data: dd } = await supabaseAdmin
    .from("design_departments")
    .select("name, code")
    .eq("id", designDeptId)
    .maybeSingle();
  if (!dd?.name && !dd?.code) return null;

  const { data: coreDepts } = await supabaseAdmin
    .from("departments")
    .select("id, name, code")
    .eq("is_deleted", false)
    .limit(100);
  const nameLower = String(dd.name || "").trim().toLowerCase();
  const codeLower = String(dd.code || "").trim().toLowerCase();
  const matched = (coreDepts || []).find(
    (cd: any) =>
      String(cd.name || "").trim().toLowerCase() === nameLower ||
      (codeLower && String(cd.code || "").trim().toLowerCase() === codeLower)
  );
  return matched?.id || null;
}

/** Attach approved/submitted revision file to task_attachments idempotently. */
async function attachRevisionFileToTask(
  taskId: string,
  approvedFileId: string | null | undefined,
  actorId: string
) {
  if (!taskId || !approvedFileId || !UUID_RE.test(approvedFileId)) return;
  const { data: f } = await supabaseAdmin
    .from("dmac_revision_files")
    .select("file_name, storage_key, mime_type, file_size_bytes")
    .eq("id", approvedFileId)
    .maybeSingle();
  if (!f?.storage_key) return;
  const { data: existing } = await supabaseAdmin
    .from("task_attachments")
    .select("id")
    .eq("task_id", taskId)
    .eq("file_url", f.storage_key)
    .maybeSingle();
  if (existing?.id) return;
  await supabaseAdmin.from("task_attachments").insert({
    task_id: taskId,
    file_name: f.file_name,
    file_url: f.storage_key,
    file_type: f.mime_type || "application/pdf",
    size: Number(f.file_size_bytes || 0),
    uploaded_by: actorId,
  });
}

export async function syncTaskStatusFromCoordination(taskId: string | null, coordinationStatusCode: string) {
  if (!taskId) return;
  const statusId = await resolveTaskStatusId(coordinationStatusCode);
  if (!statusId) return;
  await supabaseAdmin
    .from("tasks")
    .update({ status_id: statusId, updated_at: new Date().toISOString() })
    .eq("id", taskId);
}

/** Bi-directional sync: when a Workspace Task linked to a Drawing Tracker completes/updates, sync audit & tracker state. */
export async function syncCoordinationOnLinkedTaskStatusChange(params: {
  taskId: string;
  isTerminal: boolean;
  newStatusName: string;
  actorId: string;
}) {
  try {
    const { data: tr } = await supabaseAdmin
      .from("drawing_coordination_tracker")
      .select("id, drawing_id, drawing_number, current_rev_no, coordination_status_code, is_closed, approval_status")
      .eq("active_task_id", params.taskId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!tr) return;

    const nowIso = new Date().toISOString();
    await appendAudit({
      trackerId: tr.id,
      drawingId: tr.drawing_id,
      drawingNumber: tr.drawing_number,
      revNo: tr.current_rev_no,
      taskId: params.taskId,
      previousStatus: tr.coordination_status_code,
      newStatus: tr.coordination_status_code,
      action: "LINKED_TASK_STATUS_UPDATED",
      actorId: params.actorId,
      details: { taskStatus: params.newStatusName, isTerminal: params.isTerminal },
    });

    if (
      params.isTerminal &&
      !tr.is_closed &&
      tr.approval_status === "APPROVED" &&
      ["DRAWING_COORDINATION_COMPLETED", "DESIGN_ACCEPTED", "DESIGN_RECEIVED", "AWAITING_DRAWING_RECEIPT", "AWAITING_RE_RECEIPT", "DRAWING_RECEIVED"].includes(
        tr.coordination_status_code
      )
    ) {
      await supabaseAdmin
        .from("drawing_coordination_tracker")
        .update({
          coordination_status_code: "DRAWING_COORDINATION_COMPLETED",
          pending_action: null,
          sla_status_code: "RESOLVED",
          is_closed: true,
          closed_at: nowIso,
          closed_by: params.actorId,
          updated_at: nowIso,
        })
        .eq("id", tr.id);
    }
  } catch (err) {
    console.warn("[coordination-internal] syncCoordinationOnLinkedTaskStatusChange notice:", err);
  }
}

async function resolveWorkspaceAndAssignee(preferredUserIds: (string | null | undefined)[]): Promise<{
  workspaceId: string;
  assigneeId: string | null;
}> {
  const candidates = Array.from(new Set(preferredUserIds.filter((x): x is string => Boolean(x && UUID_RE.test(x)))));

  for (const uid of candidates) {
    const { data: memberships } = await supabaseAdmin
      .from("workspace_members")
      .select("workspace_id, workspaces!inner(id, is_deleted, is_active, is_test)")
      .eq("user_id", uid)
      .eq("is_deleted", false)
      .eq("workspaces.is_deleted", false);

    const active = (memberships || []).filter((m: any) => {
      const ws = Array.isArray(m.workspaces) ? m.workspaces[0] : m.workspaces;
      return ws && ws.is_deleted === false && ws.is_active !== false;
    });
    if (active.length > 0) {
      const nonTest = active.find((m: any) => {
        const ws = Array.isArray(m.workspaces) ? m.workspaces[0] : m.workspaces;
        return ws && !ws.is_test;
      });
      const chosen = nonTest || active[0];
      return { workspaceId: chosen.workspace_id, assigneeId: uid };
    }
  }

  const { data: allActiveWs } = await supabaseAdmin
    .from("workspaces")
    .select("id, workspace_name, workspace_owner_id, is_test")
    .eq("is_deleted", false)
    .eq("is_active", true)
    .order("is_test", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(20);

  const preferredWs =
    (allActiveWs || []).find((w: any) => !w.is_test && /design|engineering/i.test(String(w.workspace_name || ""))) ||
    (allActiveWs || []).find((w: any) => !w.is_test) ||
    (allActiveWs || [])[0];

  if (!preferredWs?.id) throw new Error("No active workspace found for Task Management.");

  const { data: wsMembers } = await supabaseAdmin
    .from("workspace_members")
    .select("user_id")
    .eq("workspace_id", preferredWs.id)
    .eq("is_deleted", false)
    .eq("is_active", true)
    .limit(10);

  const validMemberIds = new Set((wsMembers || []).map((m: any) => m.user_id).filter(Boolean));
  const fallbackAssignee =
    candidates.find((uid) => validMemberIds.has(uid)) ||
    (preferredWs.workspace_owner_id && validMemberIds.has(preferredWs.workspace_owner_id)
      ? preferredWs.workspace_owner_id
      : null) ||
    (wsMembers || [])[0]?.user_id ||
    null;

  return { workspaceId: preferredWs.id, assigneeId: fallbackAssignee };
}

async function createLinkedDrawingTask(params: {
  trackerId: string;
  drawingId: string;
  drawingNumber: string;
  referenceNumber: string | null;
  drawingTitle: string;
  revNo: number;
  projectId: string;
  subPackage: string | null;
  departmentId: string;
  approvalStepId: string | null;
  approvedFileId: string | null;
  actorId: string;
  assigneeId: string | null;
  receivingDepartmentId: string | null;
  coordinationStatusCode: string;
  generationNo: number;
  previousTaskId?: string | null;
  dueDateIso: string;
}): Promise<{ taskId: string; createdAt: string }> {
  const { workspaceId: wsId, assigneeId: validAssigneeId } = await resolveWorkspaceAndAssignee([
    params.assigneeId,
    params.actorId,
  ]);
  const ownerId = validAssigneeId || params.assigneeId || params.actorId;
  const ws = { id: wsId };

  const statusId = await resolveTaskStatusId(params.coordinationStatusCode);
  if (!statusId) throw new Error("No active TASK status found in status_master.");

  const { data: defaultPri } = await supabaseAdmin
    .from("priority_master")
    .select("id")
    .eq("is_active", true)
    .eq("is_deleted", false)
    .limit(1)
    .maybeSingle();
  if (!defaultPri?.id) throw new Error("No active priority found in priority_master.");

  const nowIso = new Date().toISOString();
  const subject = `[Drawing ${params.drawingNumber} R${params.revNo}] ${params.drawingTitle}`.slice(0, 200);
  const description = `Automated Drawing Submission & Coordination Task for ${params.drawingNumber} (Rev R${params.revNo}).`;
  const coreDepartmentId = await resolveCoreTaskDepartmentId(params.receivingDepartmentId);

  const { data: task, error } = await supabaseAdmin
    .from("tasks")
    .insert({
      workspace_id: ws.id,
      subject,
      description,
      status_id: statusId,
      priority_id: defaultPri.id,
      department_id: coreDepartmentId,
      start_date: nowIso,
      end_date: params.dueDateIso,
      created_by: params.actorId,
      owner_id: ownerId,
      assigned_to: validAssigneeId,
      custom_fields: {
        drawing_id: params.drawingId,
        drawing_number: params.drawingNumber,
        reference_number: params.referenceNumber,
        revision: `R${params.revNo}`,
        project_id: params.projectId,
        sub_package: params.subPackage,
        discipline_id: params.departmentId,
        approval_step_id: params.approvalStepId,
        approved_file_id: params.approvedFileId,
        tracker_id: params.trackerId,
        generation_no: params.generationNo,
      },
    })
    .select("id, created_at")
    .single();
  if (error) throw error;

  await attachRevisionFileToTask(task.id, params.approvedFileId, params.actorId);

  await supabaseAdmin.from("drawing_task_generations").insert({
    tracker_id: params.trackerId,
    generation_no: params.generationNo,
    task_id: task.id,
    previous_task_id: params.previousTaskId || null,
    scheduled_for: params.dueDateIso,
    rev_no: params.revNo,
    created_by: params.actorId,
  });

  return { taskId: task.id, createdAt: task.created_at };
}

/** Syncs Sender & Receiver teams into public.task_participants and ensures active workspace membership. */
export async function syncTaskParticipantsForTracker(params: {
  taskId: string | null | undefined;
  ownerId?: string | null;
  senderTeamIds?: string[];
  receiverTeamIds?: string[];
}) {
  if (!params.taskId || !UUID_RE.test(params.taskId)) return;
  try {
    const { data: task } = await supabaseAdmin
      .from("tasks")
      .select("workspace_id, assigned_to")
      .eq("id", params.taskId)
      .maybeSingle();
    if (!task) return;

    const owner = params.ownerId || task.assigned_to;
    const executorIds = Array.from(
      new Set([...(params.senderTeamIds || []), ...(params.receiverTeamIds || [])].filter((id) => UUID_RE.test(id) && id !== owner))
    );

    const rows: { task_id: string; user_id: string; participation_role: "OWNER" | "EXECUTOR" }[] = [];
    if (owner && UUID_RE.test(owner)) {
      rows.push({ task_id: params.taskId, user_id: owner, participation_role: "OWNER" });
    }
    for (const uid of executorIds) {
      rows.push({ task_id: params.taskId, user_id: uid, participation_role: "EXECUTOR" });
    }
    if (rows.length > 0) {
      await supabaseAdmin.from("task_participants").upsert(rows, { onConflict: "task_id,user_id" });
      if (task.workspace_id) {
        const memberRows = rows.map((r) => ({
          workspace_id: task.workspace_id,
          user_id: r.user_id,
          role: "MEMBER",
          is_active: true,
          is_deleted: false,
        }));
        await supabaseAdmin
          .from("workspace_members")
          .upsert(memberRows, { onConflict: "workspace_id,user_id", ignoreDuplicates: true });
      }
    }
  } catch (err) {
    console.warn("[coordination-internal] syncTaskParticipantsForTracker notice:", err);
  }
}

/**
 * Creates a linked Design Task & Coordination Tracker immediately when a drawing is uploaded in Register
 * (Stage 1 -> AWAITING_APPROVAL), so Approvers see and approve with live Task + Register context.
 */
export async function createPreApprovalDesignTaskForDrawing(params: {
  drawingId: string;
  actorId: string;
  actorEmail?: string | null;
  senderTeamIds?: string[];
  dueDateIso?: string | null;
}): Promise<{ trackerId?: string; taskId?: string; error?: string }> {
  try {
    const { data: dr } = await supabaseAdmin
      .from("dmac_drawings")
      .select("id, drawing_number, reference_number, title, project_id, sub_package, department_id, latest_rev_no, design_owner_id, planned_approval_date, created_by")
      .eq("id", params.drawingId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!dr) return { error: "Drawing not found." };

    const { data: rev } = await supabaseAdmin
      .from("dmac_drawing_revisions")
      .select("id, rev_no, dmac_revision_files(id, file_role)")
      .eq("drawing_id", dr.id)
      .eq("is_superseded", false)
      .maybeSingle();
    const primaryFile = (rev?.dmac_revision_files || []).find((f: any) => f.file_role === "PRIMARY_PDF") || (rev?.dmac_revision_files || [])[0];
    const revNo = rev?.rev_no ?? dr.latest_rev_no ?? 0;

    const senderDeptId = await resolveUserDesignDepartmentId(params.actorId);
    const senderTeam = Array.from(
      new Set([dr.design_owner_id || params.actorId, ...(params.senderTeamIds || [])].filter((x): x is string => Boolean(x && UUID_RE.test(x))))
    );

    const nowIso = new Date().toISOString();
    const checkCfg = await resolveScheduleInterval("WEEKLY");
    const creationCfg = await resolveScheduleInterval("MONTHLY");
    const dueIso =
      params.dueDateIso ||
      (dr.planned_approval_date ? `${dr.planned_approval_date}T18:00:00.000Z` : computeNextDate(nowIso, checkCfg.intervalType, checkCfg.intervalDays));
    const nextCreationAt = computeNextDate(nowIso, creationCfg.intervalType, creationCfg.intervalDays);

    const { data: existing } = await supabaseAdmin
      .from("drawing_coordination_tracker")
      .select("*")
      .eq("drawing_id", dr.id)
      .eq("is_deleted", false)
      .maybeSingle();

    if (existing) {
      if (existing.active_task_id && primaryFile?.id) {
        await attachRevisionFileToTask(existing.active_task_id, primaryFile.id, params.actorId);
      }
      return { trackerId: existing.id, taskId: existing.active_task_id || undefined };
    }

    const { data: tracker, error: trErr } = await supabaseAdmin
      .from("drawing_coordination_tracker")
      .insert({
        drawing_id: dr.id,
        drawing_number: dr.drawing_number,
        reference_number: dr.reference_number || null,
        drawing_title: dr.title,
        project_id: dr.project_id,
        sub_package: dr.sub_package || null,
        department_id: dr.department_id,
        current_rev_no: revNo,
        approval_status: "UNDER_REVIEW",
        approved_file_id: primaryFile?.id || null,
        task_sync_status: "PENDING",
        design_owner_id: dr.design_owner_id || dr.created_by || params.actorId,
        sender_department_id: senderDeptId,
        sender_team_ids: senderTeam,
        receiver_team_ids: [],
        receiving_department_id: null,
        current_responsible_department_id: senderDeptId,
        current_responsible_user_id: dr.design_owner_id || params.actorId,
        coordination_status_code: "AWAITING_APPROVAL",
        pending_action: "Review & Approve Drawing (Assign Receiver Dept)",
        next_check_interval_code: checkCfg.code,
        next_check_at: dueIso,
        next_creation_interval_code: creationCfg.code,
        next_creation_at: nextCreationAt,
        sla_status_code: "WITHIN_SLA",
        sla_due_at: dueIso,
      })
      .select("*")
      .single();
    if (trErr || !tracker) throw trErr || new Error("Could not create pre-approval tracker.");

    const createdTask = await createLinkedDrawingTask({
      trackerId: tracker.id,
      drawingId: dr.id,
      drawingNumber: dr.drawing_number,
      referenceNumber: dr.reference_number || null,
      drawingTitle: dr.title,
      revNo,
      projectId: dr.project_id,
      subPackage: dr.sub_package || null,
      departmentId: dr.department_id,
      approvalStepId: null,
      approvedFileId: primaryFile?.id || null,
      actorId: params.actorId,
      assigneeId: dr.design_owner_id || params.actorId,
      receivingDepartmentId: senderDeptId,
      coordinationStatusCode: "AWAITING_APPROVAL",
      generationNo: 1,
      dueDateIso: dueIso,
    });

    await supabaseAdmin
      .from("drawing_coordination_tracker")
      .update({
        active_task_id: createdTask.taskId,
        task_created_at: createdTask.createdAt,
        task_sync_status: "SYNCED",
        task_sync_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", tracker.id);

    await syncTaskParticipantsForTracker({
      taskId: createdTask.taskId,
      ownerId: dr.design_owner_id || params.actorId,
      senderTeamIds: senderTeam,
    });

    await appendAudit({
      trackerId: tracker.id,
      drawingId: dr.id,
      drawingNumber: dr.drawing_number,
      revNo,
      taskId: createdTask.taskId,
      previousStatus: "DRAWING_SUBMITTED",
      newStatus: "AWAITING_APPROVAL",
      action: "DESIGN_TASK_CREATED",
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      newDeptId: senderDeptId,
      newUserId: dr.design_owner_id || params.actorId,
      details: { senderTeamCount: senderTeam.length, fileId: primaryFile?.id || null },
    });

    await recordDesignFieldAudit([
      {
        drawingId: dr.id,
        drawingNumber: dr.drawing_number,
        trackerId: tracker.id,
        taskId: createdTask.taskId,
        revisionNo: revNo,
        entityType: "TASK",
        action: "DESIGN_TASK_CREATED",
        fieldName: "coordination_status_code",
        fieldLabel: "Workflow Status",
        oldValue: null,
        newValue: "AWAITING_APPROVAL",
        oldDisplay: "Uploaded (R0)",
        newDisplay: "Pending Approval (Design Task Created)",
        actorId: params.actorId,
        actorEmail: params.actorEmail,
        actorDepartmentId: senderDeptId,
      },
    ]);

    return { trackerId: tracker.id, taskId: createdTask.taskId };
  } catch (err: any) {
    console.warn("[coordination-internal] createPreApprovalDesignTaskForDrawing notice:", err?.message || err);
    return { error: err?.message || "Could not create Design Task." };
  }
}

/**
 * Internal server-only hook called after final drawing approval (Decision A or B) or authorized retry.
 */
export async function initiateDrawingCoordinationOnApproval(params: {
  drawingId: string;
  approvalStepId?: string | null;
  actorId: string;
  actorEmail?: string | null;
  senderDepartmentId?: string | null;
  senderTeamIds?: string[];
  receivingDepartmentId?: string | null;
  receiverTeamIds?: string[];
  receiverLeadUserId?: string | null;
  transferScopeNote?: string | null;
  reapprovalRequiredOnRevision?: boolean;
  nextCheckCode?: string;
  nextCreationCode?: string;
}): Promise<{ trackerId?: string; taskId?: string; taskSyncStatus: "SYNCED" | "FAILED"; error?: string }> {
  try {
    const { data: dr } = await supabaseAdmin
      .from("dmac_drawings")
      .select("id, drawing_number, reference_number, title, project_id, sub_package, department_id, latest_rev_no, design_owner_id, created_by")
      .eq("id", params.drawingId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!dr) return { taskSyncStatus: "FAILED", error: "Drawing not found." };

    const { data: rev } = await supabaseAdmin
      .from("dmac_drawing_revisions")
      .select("id, rev_no, dmac_revision_files(id, file_role)")
      .eq("drawing_id", dr.id)
      .eq("is_superseded", false)
      .maybeSingle();
    const primaryFile = (rev?.dmac_revision_files || []).find((f: any) => f.file_role === "PRIMARY_PDF") || (rev?.dmac_revision_files || [])[0];
    const revNo = rev?.rev_no ?? dr.latest_rev_no ?? 0;

    const { data: existing } = await supabaseAdmin
      .from("drawing_coordination_tracker")
      .select("*")
      .eq("drawing_id", dr.id)
      .eq("is_deleted", false)
      .maybeSingle();

    let receivingDeptId =
      (params.receivingDepartmentId && UUID_RE.test(params.receivingDepartmentId) ? params.receivingDepartmentId : null) ||
      existing?.receiving_department_id ||
      null;
    if (!receivingDeptId) {
      receivingDeptId = await resolveDefaultDesignDepartmentId();
    }

    const senderDeptId =
      (params.senderDepartmentId && UUID_RE.test(params.senderDepartmentId) ? params.senderDepartmentId : null) ||
      existing?.sender_department_id ||
      (await resolveUserDesignDepartmentId(dr.design_owner_id || params.actorId));

    const senderTeamIds =
      params.senderTeamIds !== undefined
        ? Array.from(new Set(params.senderTeamIds.filter((id) => UUID_RE.test(id))))
        : Array.isArray(existing?.sender_team_ids) && existing.sender_team_ids.length > 0
        ? existing.sender_team_ids
        : [dr.design_owner_id || params.actorId].filter(Boolean);

    const receiverTeamIds =
      params.receiverTeamIds !== undefined
        ? Array.from(new Set(params.receiverTeamIds.filter((id) => UUID_RE.test(id))))
        : Array.isArray(existing?.receiver_team_ids)
        ? existing.receiver_team_ids
        : [];

    const receiverLead =
      (params.receiverLeadUserId && UUID_RE.test(params.receiverLeadUserId) ? params.receiverLeadUserId : null) ||
      receiverTeamIds[0] ||
      null;

    const nowIso = new Date().toISOString();
    const checkCfg = await resolveScheduleInterval(params.nextCheckCode || existing?.next_check_interval_code || "WEEKLY");
    const creationCfg = await resolveScheduleInterval(params.nextCreationCode || existing?.next_creation_interval_code || "MONTHLY");
    const nextCheckAt = computeNextDate(nowIso, checkCfg.intervalType, checkCfg.intervalDays);
    const nextCreationAt = computeNextDate(nowIso, creationCfg.intervalType, creationCfg.intervalDays);

    if (existing) {
      const restartStatus = existing.last_received_rev_no != null ? "AWAITING_RE_RECEIPT" : "AWAITING_DRAWING_RECEIPT";
      const scopeNote = params.transferScopeNote !== undefined ? params.transferScopeNote : existing.transfer_scope_note;
      const reapproval =
        params.reapprovalRequiredOnRevision !== undefined
          ? params.reapprovalRequiredOnRevision
          : Boolean(existing.reapproval_required_on_revision);

      await supabaseAdmin
        .from("drawing_coordination_tracker")
        .update({
          current_rev_no: revNo,
          approval_status: "APPROVED",
          approval_step_id: params.approvalStepId || existing.approval_step_id,
          approved_file_id: primaryFile?.id || existing.approved_file_id,
          approved_at: nowIso,
          approved_by: params.actorId,
          coordination_status_code: restartStatus,
          pending_action: receiverTeamIds.length === 0 ? "Assign Receiver Team & View Drawing" : "View Drawing to Confirm Receipt",
          last_handover_at: nowIso,
          sender_department_id: senderDeptId,
          sender_team_ids: senderTeamIds,
          receiving_department_id: receivingDeptId,
          current_responsible_department_id: receivingDeptId,
          receiver_team_ids: receiverTeamIds,
          current_responsible_user_id: receiverLead,
          transfer_scope_note: scopeNote || null,
          reapproval_required_on_revision: reapproval,
          is_closed: false,
          closed_at: null,
          closed_by: null,
          sla_paused: false,
          sla_status_code: "WITHIN_SLA",
          sla_breached_at: null,
          sla_last_notified_at: null,
          sla_due_at: nextCheckAt,
          next_check_at: nextCheckAt,
          updated_at: nowIso,
        })
        .eq("id", existing.id);

      await appendAudit({
        trackerId: existing.id,
        drawingId: dr.id,
        drawingNumber: dr.drawing_number,
        revNo,
        taskId: existing.active_task_id,
        previousStatus: existing.coordination_status_code,
        newStatus: restartStatus,
        action: "DRAWING_APPROVED",
        actorId: params.actorId,
        actorEmail: params.actorEmail,
        prevDeptId: existing.receiving_department_id,
        newDeptId: receivingDeptId,
        prevUserId: existing.current_responsible_user_id,
        newUserId: receiverLead,
        details: { approvalStepId: params.approvalStepId, fileId: primaryFile?.id, scopeNote: scopeNote || null },
      });

      const { data: deptRows } = await supabaseAdmin.from("design_departments").select("id, name");
      const dMap = new Map((deptRows || []).map((d: any) => [d.id, d.name]));
      await computeAndRecordFieldDiffs({
        drawingId: dr.id,
        drawingNumber: dr.drawing_number,
        trackerId: existing.id,
        taskId: existing.active_task_id,
        revisionNo: revNo,
        entityType: "APPROVAL",
        action: "DRAWING_APPROVED_AND_TRANSFERRED",
        reason: scopeNote || null,
        actorId: params.actorId,
        actorEmail: params.actorEmail,
        before: {
          coordination_status_code: existing.coordination_status_code,
          receiving_department_id: existing.receiving_department_id,
          sender_team_ids: existing.sender_team_ids || [],
          receiver_team_ids: existing.receiver_team_ids || [],
          transfer_scope_note: existing.transfer_scope_note,
        },
        after: {
          coordination_status_code: restartStatus,
          receiving_department_id: receivingDeptId,
          sender_team_ids: senderTeamIds,
          receiver_team_ids: receiverTeamIds,
          transfer_scope_note: scopeNote || null,
        },
        fields: [
          { key: "coordination_status_code", label: "Workflow Status" },
          {
            key: "receiving_department_id",
            label: "In-Scope Receiving Department",
            format: (v) => (v ? dMap.get(String(v)) || String(v) : "Unassigned"),
          },
          { key: "sender_team_ids", label: "Sender Team Members" },
          { key: "receiver_team_ids", label: "Receiver Team Members" },
          { key: "transfer_scope_note", label: "Transfer Scope Note" },
        ],
      });

      if (existing.active_task_id) {
        const { data: linkedTask } = await supabaseAdmin
          .from("tasks")
          .select("id, custom_fields, is_deleted")
          .eq("id", existing.active_task_id)
          .maybeSingle();

        if (linkedTask && !linkedTask.is_deleted) {
          await syncTaskStatusFromCoordination(existing.active_task_id, restartStatus);
          const coreDeptId = await resolveCoreTaskDepartmentId(receivingDeptId);
          const mergedCf = {
            ...(typeof linkedTask.custom_fields === "object" && linkedTask.custom_fields ? linkedTask.custom_fields : {}),
            revision: `R${revNo}`,
            approved_file_id: primaryFile?.id || existing.approved_file_id || null,
            receiving_department_id: receivingDeptId,
            transfer_scope_note: scopeNote || null,
          };
          await supabaseAdmin
            .from("tasks")
            .update({
              department_id: coreDeptId,
              assigned_to: receiverLead || existing.design_owner_id || params.actorId,
              end_date: nextCheckAt,
              custom_fields: mergedCf,
              updated_at: nowIso,
            })
            .eq("id", existing.active_task_id);
          await attachRevisionFileToTask(existing.active_task_id, primaryFile?.id || existing.approved_file_id, params.actorId);
          await syncTaskParticipantsForTracker({
            taskId: existing.active_task_id,
            ownerId: receiverLead || existing.design_owner_id || params.actorId,
            senderTeamIds,
            receiverTeamIds,
          });
          return { trackerId: existing.id, taskId: existing.active_task_id, taskSyncStatus: "SYNCED" };
        }
      }
    }

    const { data: tracker, error: trErr } = existing
      ? { data: existing, error: null }
      : await supabaseAdmin
          .from("drawing_coordination_tracker")
          .insert({
            drawing_id: dr.id,
            drawing_number: dr.drawing_number,
            reference_number: dr.reference_number || null,
            drawing_title: dr.title,
            project_id: dr.project_id,
            sub_package: dr.sub_package || null,
            department_id: dr.department_id,
            current_rev_no: revNo,
            approval_status: "APPROVED",
            approval_step_id: params.approvalStepId || null,
            approved_file_id: primaryFile?.id || null,
            approved_at: nowIso,
            approved_by: params.actorId,
            task_sync_status: "PENDING",
            design_owner_id: dr.design_owner_id || dr.created_by,
            sender_department_id: senderDeptId,
            sender_team_ids: senderTeamIds,
            receiving_department_id: receivingDeptId,
            current_responsible_department_id: receivingDeptId,
            receiver_team_ids: receiverTeamIds,
            current_responsible_user_id: receiverLead,
            transfer_scope_note: params.transferScopeNote || null,
            reapproval_required_on_revision: Boolean(params.reapprovalRequiredOnRevision),
            coordination_status_code: "AWAITING_DRAWING_RECEIPT",
            pending_action: receiverTeamIds.length === 0 ? "Assign Receiver Team & View Drawing" : "View Drawing to Confirm Receipt",
            last_handover_at: nowIso,
            next_check_interval_code: checkCfg.code,
            next_check_at: nextCheckAt,
            next_creation_interval_code: creationCfg.code,
            next_creation_at: nextCreationAt,
            sla_status_code: "WITHIN_SLA",
            sla_due_at: nextCheckAt,
          })
          .select("*")
          .single();

    if (trErr || !tracker) throw trErr || new Error("Could not create tracker.");

    try {
      const createdTask = await createLinkedDrawingTask({
        trackerId: tracker.id,
        drawingId: dr.id,
        drawingNumber: dr.drawing_number,
        referenceNumber: dr.reference_number || null,
        drawingTitle: dr.title,
        revNo,
        projectId: dr.project_id,
        subPackage: dr.sub_package || null,
        departmentId: dr.department_id,
        approvalStepId: params.approvalStepId || null,
        approvedFileId: primaryFile?.id || null,
        actorId: params.actorId,
        assigneeId: receiverLead || dr.design_owner_id || dr.created_by || params.actorId,
        receivingDepartmentId: receivingDeptId,
        coordinationStatusCode: "AWAITING_DRAWING_RECEIPT",
        generationNo: 1,
        dueDateIso: nextCheckAt,
      });

      const computedCheckAt = computeNextDate(createdTask.createdAt, checkCfg.intervalType, checkCfg.intervalDays);
      const computedCreationAt = computeNextDate(createdTask.createdAt, creationCfg.intervalType, creationCfg.intervalDays);

      await supabaseAdmin
        .from("drawing_coordination_tracker")
        .update({
          active_task_id: createdTask.taskId,
          task_created_at: createdTask.createdAt,
          task_sync_status: "SYNCED",
          task_sync_error: null,
          next_check_at: computedCheckAt,
          next_creation_at: computedCreationAt,
          sla_due_at: computedCheckAt,
          updated_at: new Date().toISOString(),
        })
        .eq("id", tracker.id);

      await syncTaskParticipantsForTracker({
        taskId: createdTask.taskId,
        ownerId: receiverLead || dr.design_owner_id || params.actorId,
        senderTeamIds,
        receiverTeamIds,
      });

      await appendAudit({
        trackerId: tracker.id,
        drawingId: dr.id,
        drawingNumber: dr.drawing_number,
        revNo,
        taskId: createdTask.taskId,
        previousStatus: "APPROVED",
        newStatus: "AWAITING_DRAWING_RECEIPT",
        action: "TASK_CREATED_AND_HANDED_OVER",
        actorId: params.actorId,
        actorEmail: params.actorEmail,
        newDeptId: receivingDeptId,
        newUserId: receiverLead,
        details: { nextCheckAt: computedCheckAt, nextCreationAt: computedCreationAt, scopeNote: params.transferScopeNote || null },
      });

      await notifyDrawingEvent("Drawing Coordination Started", dr.id, params.actorId, {
        next_check_date: computedCheckAt,
      }).catch(() => {});

      return { trackerId: tracker.id, taskId: createdTask.taskId, taskSyncStatus: "SYNCED" };
    } catch (taskErr: any) {
      await supabaseAdmin
        .from("drawing_coordination_tracker")
        .update({
          task_sync_status: "FAILED",
          task_sync_error: String(taskErr?.message || "Task creation failed").slice(0, 500),
          updated_at: new Date().toISOString(),
        })
        .eq("id", tracker.id);
      return { trackerId: tracker.id, taskSyncStatus: "FAILED", error: taskErr?.message };
    }
  } catch (err: any) {
    return { taskSyncStatus: "FAILED", error: err?.message || "Coordination init failed" };
  }
}

export async function syncTrackerOnRevisionResubmitted(params: {
  drawingId: string;
  revNo: number;
  actorId: string;
  actorEmail?: string | null;
  changeSummary?: string | null;
}) {
  const { data: t } = await supabaseAdmin
    .from("drawing_coordination_tracker")
    .select("*")
    .eq("drawing_id", params.drawingId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!t || t.is_closed) return;

  const nowIso = new Date().toISOString();
  const prev = t.coordination_status_code;
  const isInitialUploadOnAutoTask = params.revNo === 0 || prev === "PENDING_UPLOAD";
  const directToReceiver =
    !isInitialUploadOnAutoTask &&
    Boolean(t.receiving_department_id) &&
    !t.reapproval_required_on_revision &&
    ["RETURNED_FOR_REVISION", "QUERY_RAISED", "REVISION_IN_PROGRESS", "DESIGN_RECEIVED", "UNDER_REVIEW", "AWAITING_FINAL_ACCEPTANCE"].includes(prev);

  const nextStatus = directToReceiver ? "AWAITING_RE_RECEIPT" : isInitialUploadOnAutoTask ? "AWAITING_APPROVAL" : "REVISED_DRAWING_SUBMITTED";
  const nextPending = directToReceiver
    ? `Revised R${params.revNo} Uploaded — View to Mark Received`
    : isInitialUploadOnAutoTask
    ? "Engineering Review Pending (R0 Uploaded)"
    : "Approve Revised Drawing";
  const auditAction = isInitialUploadOnAutoTask
    ? "AUTO_TASK_DRAWING_UPLOADED"
    : "REVISED_DRAWING_RESUBMITTED";

  const checkCfg = await resolveScheduleInterval(t.next_check_interval_code || "WEEKLY");
  const nextDue = computeNextDate(nowIso, checkCfg.intervalType, checkCfg.intervalDays);

  await supabaseAdmin
    .from("drawing_coordination_tracker")
    .update({
      current_rev_no: params.revNo,
      approval_status: directToReceiver ? "APPROVED" : "UNDER_REVIEW",
      coordination_status_code: nextStatus,
      pending_action: nextPending,
      current_responsible_department_id: directToReceiver ? t.receiving_department_id : null,
      sla_paused: !directToReceiver,
      ...(directToReceiver ? { sla_status_code: "WITHIN_SLA", sla_due_at: nextDue, sla_breached_at: null } : {}),
      updated_at: nowIso,
    })
    .eq("id", t.id);

  if (directToReceiver) {
    // Keep Drawing Register consistent when fast-loop revision goes directly back to Receiver
    await supabaseAdmin
      .from("dmac_drawings")
      .update({
        current_status: "APPROVED",
        current_holder: "ENGINEERING",
        status_changed_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", t.drawing_id);
  }

  await syncTaskStatusFromCoordination(t.active_task_id, nextStatus);
  await appendAudit({
    trackerId: t.id,
    drawingId: t.drawing_id,
    drawingNumber: t.drawing_number,
    revNo: params.revNo,
    taskId: t.active_task_id,
    previousStatus: prev,
    newStatus: nextStatus,
    action: auditAction,
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    newDeptId: directToReceiver ? t.receiving_department_id : null,
    details: { revNo: params.revNo, directToReceiver, changeSummary: params.changeSummary || null },
  });

  await recordDesignFieldAudit([
    {
      drawingId: t.drawing_id,
      drawingNumber: t.drawing_number,
      trackerId: t.id,
      taskId: t.active_task_id,
      revisionNo: params.revNo,
      entityType: "REVISION",
      action: "REVISION_UPLOADED",
      fieldName: "latest_rev_no",
      fieldLabel: "Drawing Revision",
      oldValue: `R${t.current_rev_no ?? 0}`,
      newValue: `R${params.revNo}`,
      oldDisplay: `R${t.current_rev_no ?? 0}`,
      newDisplay: `R${params.revNo}`,
      reason: params.changeSummary || null,
      actorId: params.actorId,
      actorEmail: params.actorEmail,
    },
    {
      drawingId: t.drawing_id,
      drawingNumber: t.drawing_number,
      trackerId: t.id,
      taskId: t.active_task_id,
      revisionNo: params.revNo,
      entityType: "COORDINATION",
      action: auditAction,
      fieldName: "coordination_status_code",
      fieldLabel: "Workflow Status",
      oldValue: prev,
      newValue: nextStatus,
      oldDisplay: prev,
      newDisplay: directToReceiver ? "Awaiting Re-Receipt (Receiver Scope)" : nextStatus,
      reason: params.changeSummary || null,
      actorId: params.actorId,
      actorEmail: params.actorEmail,
    },
  ]);

  await notifyDrawingEvent(
    isInitialUploadOnAutoTask ? "Drawing Submitted" : "Revised Drawing Resubmitted",
    t.drawing_id,
    params.actorId,
    { revision: `R${params.revNo}` }
  ).catch(() => {});
}

export async function createAutoScheduledFloorTaskAndTracker(params: {
  drawingId: string;
  drawingNumber: string;
  drawingTitle: string;
  referenceNumber?: string | null;
  projectId: string;
  departmentId: string;
  subPackage?: string | null;
  actorId: string;
  actorEmail?: string | null;
  scheduledDateIso: string;
  generationNo: number;
  floorCode: string;
}): Promise<{ trackerId: string; taskId: string }> {
  const nowIso = new Date().toISOString();
  const receivingDeptId = await resolveDefaultDesignDepartmentId();

  const { data: tracker, error: trErr } = await supabaseAdmin
    .from("drawing_coordination_tracker")
    .insert({
      drawing_id: params.drawingId,
      drawing_number: params.drawingNumber,
      reference_number: params.referenceNumber || null,
      drawing_title: params.drawingTitle,
      current_rev_no: 0,
      project_id: params.projectId,
      sub_package: params.subPackage || null,
      department_id: params.departmentId,
      receiving_department_id: receivingDeptId,
      current_responsible_department_id: receivingDeptId,
      current_responsible_user_id: params.actorId,
      design_owner_id: params.actorId,
      coordination_status_code: "PENDING_UPLOAD",
      pending_action: `Upload R0 Drawing (${params.floorCode})`,
      next_check_interval_code: "MONTHLY",
      next_check_at: params.scheduledDateIso,
      next_creation_interval_code: "MONTHLY",
      next_creation_at: params.scheduledDateIso,
      sla_due_at: params.scheduledDateIso,
      is_closed: false,
      task_sync_status: "SYNCED",
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("id")
    .single();
  if (trErr) throw trErr;

  const created = await createLinkedDrawingTask({
    trackerId: tracker.id,
    drawingId: params.drawingId,
    drawingNumber: params.drawingNumber,
    referenceNumber: params.referenceNumber || null,
    drawingTitle: params.drawingTitle,
    revNo: 0,
    projectId: params.projectId,
    subPackage: params.subPackage || null,
    departmentId: params.departmentId,
    approvalStepId: null,
    approvedFileId: null,
    actorId: params.actorId,
    assigneeId: params.actorId,
    receivingDepartmentId: receivingDeptId,
    coordinationStatusCode: "PENDING_UPLOAD",
    generationNo: params.generationNo,
    dueDateIso: params.scheduledDateIso,
  });

  await supabaseAdmin
    .from("drawing_coordination_tracker")
    .update({ active_task_id: created.taskId, updated_at: new Date().toISOString() })
    .eq("id", tracker.id);

  await appendAudit({
    trackerId: tracker.id,
    drawingId: params.drawingId,
    drawingNumber: params.drawingNumber,
    revNo: 0,
    taskId: created.taskId,
    previousStatus: null,
    newStatus: "PENDING_UPLOAD",
    action: "AUTO_FLOOR_RECURSION_TASK_CREATED",
    actorId: params.actorId,
    actorEmail: params.actorEmail || null,
    newDeptId: params.departmentId,
    newUserId: params.actorId,
    details: { floorCode: params.floorCode, scheduledDate: params.scheduledDateIso, generationNo: params.generationNo },
  });

  await notifyDrawingEvent("Drawing Next Task Created", params.drawingId, params.actorId, {
    remarks: `Auto-scheduled task created for ${params.floorCode} (Target: ${params.scheduledDateIso.split("T")[0]}).`,
  }).catch(() => {});

  return { trackerId: tracker.id, taskId: created.taskId };
}

/** Server-only cron processor for Next Creation tasks & SLA breaches. */
export async function processDueDrawingCoordinationTasksAndSlaAction(): Promise<{
  slaUpdated: number;
  tasksGenerated: number;
}> {
  const now = new Date();
  const nowIso = now.toISOString();
  let slaUpdated = 0;
  let tasksGenerated = 0;

  const { data: active } = await fetchAllRows(() =>
    supabaseAdmin
      .from("drawing_coordination_tracker")
      .select("*")
      .eq("is_closed", false)
      .eq("is_deleted", false)
      .not("coordination_status_code", "in", "(DRAWING_COORDINATION_COMPLETED,CLOSED,DESIGN_ACCEPTED)")
      .order("id")
  );

  for (const t of active || []) {
    if (TERMINAL_COORDINATION.has(String(t.coordination_status_code || ""))) continue;

    if (t.sla_due_at && !t.sla_paused) {
      const due = new Date(t.sla_due_at);
      const hoursLeft = (due.getTime() - now.getTime()) / 3600000;
      let nextSla = t.sla_status_code;
      if (hoursLeft < 0 && t.sla_status_code !== "SLA_BREACHED") {
        nextSla = "SLA_BREACHED";
      } else if (hoursLeft >= 0 && hoursLeft <= 24 && t.sla_status_code === "WITHIN_SLA") {
        nextSla = "DUE_SOON";
      }

      if (nextSla !== t.sla_status_code) {
        await supabaseAdmin
          .from("drawing_coordination_tracker")
          .update({
            sla_status_code: nextSla,
            sla_breached_at: nextSla === "SLA_BREACHED" ? t.sla_breached_at || nowIso : t.sla_breached_at,
            sla_last_notified_at: nowIso,
            updated_at: nowIso,
          })
          .eq("id", t.id);
        slaUpdated++;
        if (nextSla === "SLA_BREACHED") {
          await appendAudit({
            trackerId: t.id,
            drawingId: t.drawing_id,
            drawingNumber: t.drawing_number,
            revNo: t.current_rev_no,
            taskId: t.active_task_id,
            previousStatus: t.coordination_status_code,
            newStatus: t.coordination_status_code,
            action: "SLA_BREACHED",
            details: { slaDueAt: t.sla_due_at },
          });
          await notifyDrawingEvent("Drawing SLA Breached", t.drawing_id, t.design_owner_id || t.approved_by, {
            sla_due_date: t.sla_due_at,
          }).catch(() => {});
        } else if (nextSla === "DUE_SOON") {
          await notifyDrawingEvent("Drawing SLA Due Soon", t.drawing_id, t.design_owner_id || t.approved_by, {
            sla_due_date: t.sla_due_at,
          }).catch(() => {});
        }
      }
    }

    if (
      t.next_check_at &&
      new Date(t.next_check_at) <= now &&
      (!t.sla_last_notified_at || new Date(t.sla_last_notified_at).getTime() < now.getTime() - 12 * 3600 * 1000)
    ) {
      const checkCfg = await resolveScheduleInterval(t.next_check_interval_code || "WEEKLY");
      let nextCheckAt = computeNextDate(t.next_check_at, checkCfg.intervalType, checkCfg.intervalDays);
      if (new Date(nextCheckAt) <= now) nextCheckAt = computeNextDate(nowIso, checkCfg.intervalType, checkCfg.intervalDays);
      await supabaseAdmin
        .from("drawing_coordination_tracker")
        .update({ sla_last_notified_at: nowIso, next_check_at: nextCheckAt, updated_at: nowIso })
        .eq("id", t.id);
      await appendAudit({
        trackerId: t.id,
        drawingId: t.drawing_id,
        drawingNumber: t.drawing_number,
        revNo: t.current_rev_no,
        taskId: t.active_task_id,
        previousStatus: t.coordination_status_code,
        newStatus: t.coordination_status_code,
        action: "NEXT_CHECK_DUE_NOTIFIED",
        details: { nextCheckAt: t.next_check_at },
      });
      await notifyDrawingEvent("Drawing Next Check Due", t.drawing_id, t.design_owner_id || t.approved_by, {
        next_check_date: t.next_check_at,
      }).catch(() => {});
    }

    if (t.next_creation_at && new Date(t.next_creation_at) <= now && t.approved_by) {
      const { data: gens } = await supabaseAdmin
        .from("drawing_task_generations")
        .select("generation_no")
        .eq("tracker_id", t.id)
        .order("generation_no", { ascending: false })
        .limit(1);
      const nextGenNo = (gens?.[0]?.generation_no || 1) + 1;

      const creationCfg = await resolveScheduleInterval(t.next_creation_interval_code || "MONTHLY");
      const nextCreationAt = computeNextDate(t.next_creation_at, creationCfg.intervalType, creationCfg.intervalDays);

      try {
        const created = await createLinkedDrawingTask({
          trackerId: t.id,
          drawingId: t.drawing_id,
          drawingNumber: t.drawing_number,
          referenceNumber: t.reference_number,
          drawingTitle: t.drawing_title,
          revNo: t.current_rev_no,
          projectId: t.project_id,
          subPackage: t.sub_package,
          departmentId: t.department_id,
          approvalStepId: t.approval_step_id,
          approvedFileId: t.approved_file_id,
          actorId: t.approved_by,
          assigneeId: t.current_responsible_user_id || t.design_owner_id,
          receivingDepartmentId: t.receiving_department_id,
          coordinationStatusCode: t.coordination_status_code,
          generationNo: nextGenNo,
          previousTaskId: t.active_task_id,
          dueDateIso: nextCreationAt,
        });

        await supabaseAdmin
          .from("drawing_coordination_tracker")
          .update({
            active_task_id: created.taskId,
            next_creation_at: nextCreationAt,
            updated_at: nowIso,
          })
          .eq("id", t.id);

        await appendAudit({
          trackerId: t.id,
          drawingId: t.drawing_id,
          drawingNumber: t.drawing_number,
          revNo: t.current_rev_no,
          taskId: created.taskId,
          previousStatus: t.coordination_status_code,
          newStatus: t.coordination_status_code,
          action: "NEXT_SCHEDULED_TASK_CREATED",
          details: { generationNo: nextGenNo, previousTaskId: t.active_task_id, nextCreationAt },
        });
        await notifyDrawingEvent("Drawing Next Task Created", t.drawing_id, t.approved_by, {}).catch(() => {});
        tasksGenerated++;
      } catch {
        // Safe retry on next cron run
      }
    }
  }

  return { slaUpdated, tasksGenerated };
}
