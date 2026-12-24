import { supabaseAdmin } from "@/lib/supabase/service_role";
import { notifyDrawingEvent } from "@/lib/dmac/notify";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { computeAndRecordFieldDiffs, recordDesignFieldAudit } from "@/lib/design/field-audit";
import { resolveUserDesignDepartmentId } from "@/lib/dmac/design-users-internal";
import { designScopeIdForDmacProject } from "@/lib/permissions/design-guard";
import { computeNextDate } from "@/lib/dmac/schedule-dates";
import { randomUUID } from "node:crypto";

export { computeNextDate } from "@/lib/dmac/schedule-dates";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TERMINAL_COORDINATION = new Set(["DRAWING_COORDINATION_COMPLETED", "CLOSED", "DESIGN_ACCEPTED"]);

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

/**
 * Records a Design Task generation strictly inside Design & Tracking (`drawing_task_generations`).
 * Never writes to Chandak Workspace (`public.tasks`), `task_attachments`, `task_participants`, or `workspace_members`.
 */
async function createDesignTaskGenerationRecord(params: {
  trackerId: string;
  taskId?: string | null;
  taskCode?: string | null;
  previousTaskId?: string | null;
  generationNo: number;
  revNo: number;
  actorId: string | null;
  dueDateIso: string;
}): Promise<{ taskId: string; taskCode: string | null; createdAt: string }> {
  const taskId = params.taskId && UUID_RE.test(params.taskId) ? params.taskId : randomUUID();
  const { data: gen, error } = await supabaseAdmin
    .from("drawing_task_generations")
    .insert({
      tracker_id: params.trackerId,
      generation_no: params.generationNo,
      task_id: taskId,
      ...(params.taskCode ? { task_code: params.taskCode } : {}),
      previous_task_id: params.previousTaskId || null,
      scheduled_for: params.dueDateIso,
      rev_no: params.revNo,
      created_by: params.actorId,
    })
    .select("task_id, task_code, created_at")
    .single();
  if (error) throw error;
  return {
    taskId: gen.task_id,
    taskCode: gen.task_code || params.taskCode || null,
    createdAt: gen.created_at,
  };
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
      return { trackerId: existing.id, taskId: existing.active_task_id || existing.id };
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
        task_sync_status: "SYNCED",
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

    const createdGen = await createDesignTaskGenerationRecord({
      trackerId: tracker.id,
      taskId: tracker.active_task_id || tracker.id,
      taskCode: tracker.task_code || null,
      generationNo: 1,
      revNo,
      actorId: params.actorId,
      dueDateIso: dueIso,
    });

    await supabaseAdmin
      .from("drawing_coordination_tracker")
      .update({
        active_task_id: createdGen.taskId,
        task_created_at: tracker.created_at || createdGen.createdAt,
        task_sync_status: "SYNCED",
        task_sync_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", tracker.id);

    await appendAudit({
      trackerId: tracker.id,
      drawingId: dr.id,
      drawingNumber: dr.drawing_number,
      revNo,
      taskId: createdGen.taskId,
      previousStatus: "DRAWING_SUBMITTED",
      newStatus: "AWAITING_APPROVAL",
      action: "DESIGN_TASK_CREATED",
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      newDeptId: senderDeptId,
      newUserId: dr.design_owner_id || params.actorId,
      details: { senderTeamCount: senderTeam.length, fileId: primaryFile?.id || null, taskCode: createdGen.taskCode },
    });

    await recordDesignFieldAudit([
      {
        drawingId: dr.id,
        drawingNumber: dr.drawing_number,
        trackerId: tracker.id,
        taskId: createdGen.taskId,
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

    return { trackerId: tracker.id, taskId: createdGen.taskId };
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
  if (
    (params.senderTeamIds || []).some((id) => !UUID_RE.test(id)) ||
    (params.receiverTeamIds || []).some((id) => !UUID_RE.test(id)) ||
    (params.receiverLeadUserId && !UUID_RE.test(params.receiverLeadUserId))
  ) {
    throw new Error("Choose valid people for the handover teams.");
  }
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

    const projectScopeId = await designScopeIdForDmacProject(dr.project_id);
    const { assertUsersHaveModuleAccess } = await import("@/lib/permissions/module-users");
    const [senderCheck, receiverCheck] = await Promise.all([
      assertUsersHaveModuleAccess("DESIGN_TRACKING", senderTeamIds, {
        entityScope: { projectId: projectScopeId },
        existingAllowedIds: Array.isArray(existing?.sender_team_ids) ? existing.sender_team_ids : [],
        label: "Sender team member(s)",
      }),
      assertUsersHaveModuleAccess("DESIGN_TRACKING", [...receiverTeamIds, receiverLead], {
        entityScope: { projectId: projectScopeId },
        existingAllowedIds: [
          ...(Array.isArray(existing?.receiver_team_ids) ? existing.receiver_team_ids : []),
          existing?.current_responsible_user_id,
        ],
        label: "Receiver team member(s)",
      }),
    ]);
    if (!senderCheck.ok) throw new Error(senderCheck.error);
    if (!receiverCheck.ok) throw new Error(receiverCheck.error);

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

      const userIdsForNames = Array.from(
        new Set([
          ...(Array.isArray(existing.sender_team_ids) ? existing.sender_team_ids : []),
          ...(Array.isArray(existing.receiver_team_ids) ? existing.receiver_team_ids : []),
          ...senderTeamIds,
          ...receiverTeamIds,
          existing.current_responsible_user_id,
          receiverLead,
        ].filter((id): id is string => Boolean(id && UUID_RE.test(String(id)))))
      );
      const [{ data: deptRows }, { data: userRows }] = await Promise.all([
        supabaseAdmin.from("design_departments").select("id, name"),
        userIdsForNames.length > 0
          ? supabaseAdmin.from("user_master").select("id, full_name, email").in("id", userIdsForNames)
          : Promise.resolve({ data: [] as any[] }),
      ]);
      const dMap = new Map((deptRows || []).map((d: any) => [d.id, d.name]));
      const uMap = new Map((userRows || []).map((u: any) => [u.id, u.full_name || u.email || u.id]));
      const formatTeam = (v: unknown) => {
        const arr = Array.isArray(v) ? v : [];
        return arr.length ? arr.map((id) => uMap.get(String(id)) || String(id)).join(", ") : "Unassigned";
      };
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
          sender_department_id: existing.sender_department_id,
          receiving_department_id: existing.receiving_department_id,
          sender_team_ids: existing.sender_team_ids || [],
          receiver_team_ids: existing.receiver_team_ids || [],
          current_responsible_user_id: existing.current_responsible_user_id,
          transfer_scope_note: existing.transfer_scope_note,
        },
        after: {
          coordination_status_code: restartStatus,
          sender_department_id: senderDeptId,
          receiving_department_id: receivingDeptId,
          sender_team_ids: senderTeamIds,
          receiver_team_ids: receiverTeamIds,
          current_responsible_user_id: receiverLead,
          transfer_scope_note: scopeNote || null,
        },
        fields: [
          { key: "coordination_status_code", label: "Workflow Status" },
          {
            key: "sender_department_id",
            label: "Sending Department",
            format: (v) => (v ? dMap.get(String(v)) || String(v) : "Unassigned"),
          },
          {
            key: "receiving_department_id",
            label: "In-Scope Receiving Department",
            format: (v) => (v ? dMap.get(String(v)) || String(v) : "Unassigned"),
          },
          { key: "sender_team_ids", label: "Sender Team Members", format: formatTeam },
          { key: "receiver_team_ids", label: "Receiver Team Members", format: formatTeam },
          {
            key: "current_responsible_user_id",
            label: "Responsible Lead",
            format: (v) => (v ? uMap.get(String(v)) || String(v) : "Unassigned"),
          },
          { key: "transfer_scope_note", label: "Transfer Scope Note" },
        ],
      });

      const designTaskId = existing.active_task_id || existing.id;
      await supabaseAdmin
        .from("drawing_coordination_tracker")
        .update({
          active_task_id: designTaskId,
          task_sync_status: "SYNCED",
          task_sync_error: null,
          updated_at: nowIso,
        })
        .eq("id", existing.id);
      return { trackerId: existing.id, taskId: designTaskId, taskSyncStatus: "SYNCED" };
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
            task_sync_status: "SYNCED",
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
      const createdGen = await createDesignTaskGenerationRecord({
        trackerId: tracker.id,
        taskId: tracker.active_task_id || tracker.id,
        taskCode: tracker.task_code || null,
        generationNo: 1,
        revNo,
        actorId: params.actorId,
        dueDateIso: nextCheckAt,
      });

      const taskCreatedAt = createdGen.createdAt;
      const computedCheckAt = computeNextDate(
        createdGen.createdAt,
        checkCfg.intervalType,
        checkCfg.intervalDays,
        null,
        taskCreatedAt
      );
      const computedCreationAt = computeNextDate(
        createdGen.createdAt,
        creationCfg.intervalType,
        creationCfg.intervalDays,
        null,
        taskCreatedAt
      );

      await supabaseAdmin
        .from("drawing_coordination_tracker")
        .update({
          active_task_id: createdGen.taskId,
          task_created_at: taskCreatedAt,
          task_sync_status: "SYNCED",
          task_sync_error: null,
          next_check_at: computedCheckAt,
          next_creation_at: computedCreationAt,
          sla_due_at: computedCheckAt,
          updated_at: new Date().toISOString(),
        })
        .eq("id", tracker.id);

      await appendAudit({
        trackerId: tracker.id,
        drawingId: dr.id,
        drawingNumber: dr.drawing_number,
        revNo,
        taskId: createdGen.taskId,
        previousStatus: "APPROVED",
        newStatus: "AWAITING_DRAWING_RECEIPT",
        action: "TASK_CREATED_AND_HANDED_OVER",
        actorId: params.actorId,
        actorEmail: params.actorEmail,
        newDeptId: receivingDeptId,
        newUserId: receiverLead,
        details: { nextCheckAt: computedCheckAt, nextCreationAt: computedCreationAt, scopeNote: params.transferScopeNote || null, taskCode: createdGen.taskCode },
      });

      const initUserIds = Array.from(
        new Set([...senderTeamIds, ...receiverTeamIds, receiverLead].filter((id): id is string => Boolean(id && UUID_RE.test(String(id)))))
      );
      const [{ data: initDepts }, { data: initUsers }] = await Promise.all([
        supabaseAdmin.from("design_departments").select("id, name"),
        initUserIds.length > 0
          ? supabaseAdmin.from("user_master").select("id, full_name, email").in("id", initUserIds)
          : Promise.resolve({ data: [] as any[] }),
      ]);
      const initDeptMap = new Map((initDepts || []).map((d: any) => [d.id, d.name]));
      const initUserMap = new Map((initUsers || []).map((u: any) => [u.id, u.full_name || u.email || u.id]));
      const formatInitTeam = (v: unknown) => {
        const arr = Array.isArray(v) ? v : [];
        return arr.length ? arr.map((id) => initUserMap.get(String(id)) || String(id)).join(", ") : "Unassigned";
      };

      await computeAndRecordFieldDiffs({
        drawingId: dr.id,
        drawingNumber: dr.drawing_number,
        trackerId: tracker.id,
        taskId: createdGen.taskId,
        revisionNo: revNo,
        entityType: "APPROVAL",
        action: "TASK_CREATED_AND_HANDED_OVER",
        reason: params.transferScopeNote || null,
        actorId: params.actorId,
        actorEmail: params.actorEmail,
        before: {
          coordination_status_code: "APPROVED",
          sender_department_id: null,
          receiving_department_id: null,
          sender_team_ids: [],
          receiver_team_ids: [],
          transfer_scope_note: null,
        },
        after: {
          coordination_status_code: "AWAITING_DRAWING_RECEIPT",
          sender_department_id: senderDeptId,
          receiving_department_id: receivingDeptId,
          sender_team_ids: senderTeamIds,
          receiver_team_ids: receiverTeamIds,
          transfer_scope_note: params.transferScopeNote || null,
        },
        fields: [
          { key: "coordination_status_code", label: "Workflow Status" },
          {
            key: "sender_department_id",
            label: "Sending Department",
            format: (v) => (v ? initDeptMap.get(String(v)) || String(v) : "Unassigned"),
          },
          {
            key: "receiving_department_id",
            label: "In-Scope Receiving Department",
            format: (v) => (v ? initDeptMap.get(String(v)) || String(v) : "Unassigned"),
          },
          { key: "sender_team_ids", label: "Sender Team Members", format: formatInitTeam },
          { key: "receiver_team_ids", label: "Receiver Team Members", format: formatInitTeam },
          { key: "transfer_scope_note", label: "Transfer Scope Note" },
        ],
      });

      await notifyDrawingEvent("Drawing Coordination Started", dr.id, params.actorId, {
        next_check_date: computedCheckAt,
      }).catch(() => {});

      return { trackerId: tracker.id, taskId: createdGen.taskId, taskSyncStatus: "SYNCED" };
    } catch (taskErr: any) {
      await supabaseAdmin
        .from("drawing_coordination_tracker")
        .update({
          task_sync_status: "FAILED",
          task_sync_error: String(taskErr?.message || "Design task initialization failed").slice(0, 500),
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

  const actorDeptId = t.sender_department_id || (await resolveUserDesignDepartmentId(params.actorId));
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
      actorDepartmentId: actorDeptId,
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
      actorDepartmentId: actorDeptId,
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
    .select("id, active_task_id, task_code, created_at")
    .single();
  if (trErr) throw trErr;

  const created = await createDesignTaskGenerationRecord({
    trackerId: tracker.id,
    taskId: tracker.active_task_id || tracker.id,
    taskCode: tracker.task_code || null,
    generationNo: params.generationNo,
    revNo: 0,
    actorId: params.actorId,
    dueDateIso: params.scheduledDateIso,
  });

  await supabaseAdmin
    .from("drawing_coordination_tracker")
    .update({
      active_task_id: created.taskId,
      task_created_at: tracker.created_at || created.createdAt,
      task_sync_status: "SYNCED",
      task_sync_error: null,
      updated_at: new Date().toISOString(),
    })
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
    details: { floorCode: params.floorCode, scheduledDate: params.scheduledDateIso, generationNo: params.generationNo, taskCode: created.taskCode },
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
      const scheduleAnchor = t.task_created_at || t.created_at || t.next_check_at;
      let nextCheckAt = computeNextDate(t.next_check_at, checkCfg.intervalType, checkCfg.intervalDays, null, scheduleAnchor);
      if (new Date(nextCheckAt) <= now) {
        nextCheckAt = computeNextDate(nowIso, checkCfg.intervalType, checkCfg.intervalDays, null, scheduleAnchor);
      }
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
      const scheduleAnchor = t.task_created_at || t.created_at || t.next_creation_at;
      const nextCreationAt = computeNextDate(
        t.next_creation_at,
        creationCfg.intervalType,
        creationCfg.intervalDays,
        null,
        scheduleAnchor
      );

      try {
        const created = await createDesignTaskGenerationRecord({
          trackerId: t.id,
          revNo: t.current_rev_no,
          actorId: t.approved_by,
          generationNo: nextGenNo,
          previousTaskId: t.active_task_id,
          dueDateIso: nextCreationAt,
        });

        await supabaseAdmin
          .from("drawing_coordination_tracker")
          .update({
            active_task_id: created.taskId,
            ...(created.taskCode ? { task_code: created.taskCode } : {}),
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
          details: { generationNo: nextGenNo, previousTaskId: t.active_task_id, nextCreationAt, taskCode: created.taskCode },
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
