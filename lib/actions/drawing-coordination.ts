"use server";

import { revalidatePath } from "next/cache";
import { formatTenantDate } from "@/lib/utils/date-utils";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { requireDesign, requireDesignAny, getAllowedDmacProjectIds, designScopeIdForDmacProject } from "@/lib/permissions/design-guard";
import { hasPermission } from "@/lib/permissions";
import { can } from "@/lib/permissions/module-access";
import { notifyDrawingEvent } from "@/lib/dmac/notify";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { getDesignModuleUsers, resolveUserDesignDepartmentId } from "@/lib/dmac/design-users-internal";
import {
  appendAudit,
  computeNextDate,
  initiateDrawingCoordinationOnApproval,
  resolveScheduleInterval,
} from "@/lib/dmac/coordination-internal";
import {
  computeAndRecordFieldDiffs,
  fetchUnifiedDesignFieldAuditLogs,
  recordDesignFieldAudit,
  type UnifiedDesignAuditItem,
} from "@/lib/design/field-audit";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uniqueUserIds(ids: string[] | undefined, label: string): string[] | undefined {
  if (ids === undefined) return undefined;
  if (ids.some((id) => typeof id !== "string" || !UUID_RE.test(id))) {
    throw new Error(`Choose valid ${label}.`);
  }
  return Array.from(new Set(ids));
}

export interface DrawingTrackerRow {
  id: string;
  drawingId: string;
  drawingNumber: string;
  referenceNumber: string | null;
  drawingTitle: string;
  projectId: string;
  projectName: string;
  subPackage: string | null;
  departmentId: string;
  disciplineName: string;
  currentRevNo: number;
  approvalStatus: string;
  activeTaskId: string | null;
  taskCode: string | null;
  taskStatusName: string | null;
  taskCreatedAt: string | null;
  taskSyncStatus: "SYNCED" | "PENDING" | "FAILED";
  taskSyncError: string | null;
  designOwnerId: string | null;
  designOwnerName: string | null;
  senderDepartmentId: string | null;
  senderDepartmentName: string | null;
  senderTeamIds: string[];
  senderTeamUsers: { id: string; fullName: string }[];
  receivingDepartmentId: string | null;
  receivingDepartmentName: string | null;
  receiverTeamIds: string[];
  receiverTeamUsers: { id: string; fullName: string }[];
  currentResponsibleDepartmentId: string | null;
  currentResponsibleDepartmentName: string | null;
  currentResponsibleUserId: string | null;
  currentResponsibleUserName: string | null;
  transferScopeNote: string | null;
  autoReceivedOnViewAt: string | null;
  viewedRevisionNo: number | null;
  reapprovalRequiredOnRevision: boolean;
  lastAcceptedAt: string | null;
  drawingStatus: string;
  buildingName: string | null;
  primaryFileId: string | null;
  primaryFileName: string | null;
  openCommentsCount: number;
  coordinationStatusCode: string;
  coordinationStatusName: string;
  pendingAction: string | null;
  lastHandoverAt: string | null;
  lastReceivedAt: string | null;
  lastReceivedRevNo: number | null;
  designReceivedAt: string | null;
  designReceivedRevNo: number | null;
  lastReturnedAt: string | null;
  lastReturnReason: string | null;
  nextCheckIntervalCode: string;
  nextCheckAt: string | null;
  nextCreationIntervalCode: string;
  nextCreationAt: string | null;
  slaStatusCode: string;
  slaStatusName: string;
  slaDueAt: string | null;
  slaBreachedAt: string | null;
  isClosed: boolean;
  closedAt: string | null;
}

export interface DrawingAuditTimelineRow {
  id: string;
  revNo: number;
  taskId: string | null;
  previousStatus: string | null;
  newStatus: string | null;
  action: string;
  actorEmail: string | null;
  details: Record<string, any>;
  createdAt: string;
}

// Internal coordination triggers and cron sweep moved to @/lib/dmac/coordination-internal
// so they are never exposed as public unauthenticated Next.js Server Actions.

export async function retryDrawingTaskSyncAction(trackerId: string): Promise<{ success: boolean; error?: string }> {
  try {
    if (!UUID_RE.test(trackerId)) throw new Error("Invalid tracker ID.");
    const { data: t } = await supabaseAdmin.from("drawing_coordination_tracker").select("*").eq("id", trackerId).single();
    if (!t) throw new Error("Tracker not found.");
    const user = await requireDesign("any", await designScopeIdForDmacProject(t.project_id));
    if (t.task_sync_status === "SYNCED" && t.active_task_id && t.task_code) return { success: true };

    if (!t.active_task_id && t.task_code) {
      await supabaseAdmin
        .from("drawing_coordination_tracker")
        .update({ active_task_id: t.id, task_sync_status: "SYNCED", task_sync_error: null, updated_at: new Date().toISOString() })
        .eq("id", t.id);
      return { success: true };
    }

    const res = await initiateDrawingCoordinationOnApproval({
      drawingId: t.drawing_id,
      approvalStepId: t.approval_step_id,
      actorId: user.id,
      actorEmail: user.email,
      receivingDepartmentId: t.receiving_department_id,
      nextCheckCode: t.next_check_interval_code,
      nextCreationCode: t.next_creation_interval_code,
    });
    if (res.taskSyncStatus !== "SYNCED") throw new Error(res.error || "Task retry failed.");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not retry task sync." };
  }
}

async function assertDepartmentOrAdmin(userId: string, departmentId: string | null, projectScopeId: string | null) {
  if (await can(userId, "DESIGN_TRACKING", "DESIGN_SETTINGS", { project_id: projectScopeId })) return;
  if (!departmentId) {
    throw new Error("No receiving department is set for this drawing. Ask a Design administrator to set it on the coordination schedule.");
  }
  const userDesignDeptId = await resolveUserDesignDepartmentId(userId);
  if (userDesignDeptId === departmentId) return;
  throw new Error("Only members of the receiving department or Design Administrators can confirm this action.");
}

/**
 * Coordination steps and the states each one may start from. Anything else is refused, so a step
 * can't be skipped, repeated or run after the drawing was accepted.
 */
const ALLOWED_FROM: Record<"RECEIPT" | "DESIGN_RECEIVED" | "OUTCOME", string[]> = {
  RECEIPT: ["AWAITING_DRAWING_RECEIPT", "AWAITING_RE_RECEIPT"],
  DESIGN_RECEIVED: ["DRAWING_RECEIVED"],
  OUTCOME: ["DRAWING_RECEIVED", "DESIGN_RECEIVED", "UNDER_REVIEW", "QUERY_RAISED", "REVISED_DRAWING_SUBMITTED"],
};

function assertTransition(step: keyof typeof ALLOWED_FROM, current: string) {
  if (ALLOWED_FROM[step].includes(current)) return;
  const hint: Record<string, string> = {
    RETURNED_FOR_REVISION: "The drawing was returned to Design. Wait for the revised drawing to be approved.",
    REVISED_DRAWING_SUBMITTED: "A revised drawing is in review. Coordination restarts once it is approved.",
    DRAWING_COORDINATION_COMPLETED: "Coordination for this drawing is already completed.",
    CLOSED: "Coordination for this drawing is already closed.",
  };
  throw new Error(hint[current] || `This step can't be done now. The drawing is at "${current.replace(/_/g, " ").toLowerCase()}".`);
}

/** Updates only if the tracker is still in the state we read, so two people can't both act on it. */
async function updateTrackerFrom(trackerId: string, expectedStatus: string, patch: Record<string, any>) {
  const { data, error } = await supabaseAdmin
    .from("drawing_coordination_tracker")
    .update(patch)
    .eq("id", trackerId)
    .eq("coordination_status_code", expectedStatus)
    .eq("is_closed", false)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error("Someone else just updated this drawing. Refresh and try again.");
}

/** Each completed step restarts the SLA clock: a breach belongs to the step that was late. */
async function freshSla(t: any, nowIso: string) {
  const checkCfg = await resolveScheduleInterval(t.next_check_interval_code || "WEEKLY");
  const due = computeNextDate(nowIso, checkCfg.intervalType, checkCfg.intervalDays);
  return { sla_status_code: "WITHIN_SLA", sla_due_at: due, sla_breached_at: null, sla_last_notified_at: null };
}

async function loadTrackerForStep(trackerId: string, revNo: number) {
  if (!UUID_RE.test(trackerId)) throw new Error("Invalid tracker ID.");
  const { data: t } = await supabaseAdmin.from("drawing_coordination_tracker").select("*").eq("id", trackerId).single();
  if (!t) throw new Error("Tracker not found.");
  if (t.is_closed) throw new Error("Drawing coordination is already closed.");
  if (revNo !== t.current_rev_no) throw new Error(`Outdated revision: current revision is R${t.current_rev_no}.`);
  // The person must have Design access to this drawing's project
  const user = await requireDesign("any", await designScopeIdForDmacProject(t.project_id));
  return { t, user };
}

export async function confirmDrawingReceivedAction(params: {
  trackerId: string;
  revNo: number;
  remarks?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const { t, user } = await loadTrackerForStep(params.trackerId, params.revNo);
    assertTransition("RECEIPT", t.coordination_status_code);
    await assertDepartmentOrAdmin(user.id, t.receiving_department_id, await designScopeIdForDmacProject(t.project_id));

    const nowIso = new Date().toISOString();
    const prev = t.coordination_status_code;
    await updateTrackerFrom(t.id, prev, {
        ...(await freshSla(t, nowIso)),
        coordination_status_code: "DESIGN_RECEIVED",
        pending_action: "Design Task Active — Track Status / Review",
        last_received_at: nowIso,
        last_received_by: user.id,
        last_received_rev_no: t.current_rev_no,
        design_received_at: nowIso,
        design_received_by: user.id,
        design_received_rev_no: t.current_rev_no,
        current_responsible_user_id: user.id,
        updated_at: nowIso,
      });

    await appendAudit({
      trackerId: t.id,
      drawingId: t.drawing_id,
      drawingNumber: t.drawing_number,
      revNo: t.current_rev_no,
      taskId: t.active_task_id,
      previousStatus: prev,
      newStatus: "DESIGN_RECEIVED",
      action: "DESIGN_RECEIVED_CONFIRMED",
      actorId: user.id,
      actorEmail: user.email,
      newDeptId: t.receiving_department_id,
      newUserId: user.id,
      details: { remarks: params.remarks || null },
    });

    await notifyDrawingEvent("Design Received", t.drawing_id, user.id, {}).catch(() => {});
    await recordDesignFieldAudit([
      {
        drawingId: t.drawing_id,
        drawingNumber: t.drawing_number,
        trackerId: t.id,
        taskId: t.active_task_id,
        revisionNo: t.current_rev_no,
        entityType: "COORDINATION",
        action: "DESIGN_RECEIVED_CONFIRMED",
        fieldName: "coordination_status_code",
        fieldLabel: "Workflow Status",
        oldValue: prev,
        newValue: "DESIGN_RECEIVED",
        oldDisplay: prev,
        newDisplay: "Drawing received",
        reason: params.remarks || null,
        actorId: user.id,
        actorEmail: user.email || null,
        actorDepartmentId: t.receiving_department_id,
      },
    ]);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not confirm drawing receipt." };
  }
}

/**
 * Automatically sets Drawing status to Received when an authorized member of the Receiving Department
 * (or assigned Receiver Team) views/opens the drawing while awaiting receipt. Safe and idempotent.
 */
export async function recordReceiverDrawingViewedAction(params: {
  drawingId: string;
  trackerId?: string | null;
}): Promise<{ success: boolean; autoMarkedReceived?: boolean; statusCode?: string; error?: string }> {
  try {
    if (!UUID_RE.test(params.drawingId)) return { success: false, error: "Invalid drawing ID." };
    const { data: t } = await supabaseAdmin
      .from("drawing_coordination_tracker")
      .select("*")
      .eq("drawing_id", params.drawingId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!t || t.is_closed) return { success: true, autoMarkedReceived: false };

    const user = await requireDesign("any", await designScopeIdForDmacProject(t.project_id));
    if (!["AWAITING_DRAWING_RECEIPT", "AWAITING_RE_RECEIPT"].includes(t.coordination_status_code)) {
      return { success: true, autoMarkedReceived: false, statusCode: t.coordination_status_code };
    }

    const userDeptId = await resolveUserDesignDepartmentId(user.id);
    const receiverTeam: string[] = Array.isArray(t.receiver_team_ids) ? t.receiver_team_ids : [];
    const isReceiverMatch =
      (t.receiving_department_id && userDeptId === t.receiving_department_id) ||
      receiverTeam.includes(user.id) ||
      t.current_responsible_user_id === user.id;

    if (!isReceiverMatch) {
      return { success: true, autoMarkedReceived: false, statusCode: t.coordination_status_code };
    }

    const nowIso = new Date().toISOString();
    const prev = t.coordination_status_code;
    const { data: updated } = await supabaseAdmin
      .from("drawing_coordination_tracker")
      .update({
        ...(await freshSla(t, nowIso)),
        coordination_status_code: "DESIGN_RECEIVED",
        pending_action: "Design Task Active — Track Status / Review",
        last_received_at: nowIso,
        last_received_by: user.id,
        last_received_rev_no: t.current_rev_no,
        design_received_at: nowIso,
        design_received_by: user.id,
        design_received_rev_no: t.current_rev_no,
        auto_received_on_view_at: nowIso,
        viewed_revision_no: t.current_rev_no,
        current_responsible_department_id: t.receiving_department_id,
        current_responsible_user_id: t.current_responsible_user_id || user.id,
        updated_at: nowIso,
      })
      .eq("id", t.id)
      .in("coordination_status_code", ["AWAITING_DRAWING_RECEIPT", "AWAITING_RE_RECEIPT"])
      .eq("is_closed", false)
      .select("id");

    if (!updated || updated.length === 0) {
      return { success: true, autoMarkedReceived: false, statusCode: "DESIGN_RECEIVED" };
    }

    await appendAudit({
      trackerId: t.id,
      drawingId: t.drawing_id,
      drawingNumber: t.drawing_number,
      revNo: t.current_rev_no,
      taskId: t.active_task_id,
      previousStatus: prev,
      newStatus: "DESIGN_RECEIVED",
      action: "AUTO_RECEIVED_ON_VIEW",
      actorId: user.id,
      actorEmail: user.email,
      newDeptId: t.receiving_department_id,
      newUserId: user.id,
      details: { autoReceivedOnView: true, revNo: t.current_rev_no },
    });

    await recordDesignFieldAudit([
      {
        drawingId: t.drawing_id,
        drawingNumber: t.drawing_number,
        trackerId: t.id,
        taskId: t.active_task_id,
        revisionNo: t.current_rev_no,
        entityType: "COORDINATION",
        action: "AUTO_RECEIVED_ON_VIEW",
        fieldName: "coordination_status_code",
        fieldLabel: "Workflow Status",
        oldValue: prev,
        newValue: "DESIGN_RECEIVED",
        oldDisplay: prev === "AWAITING_RE_RECEIPT" ? "Awaiting Re-Receipt" : "Awaiting Receipt",
        newDisplay: "Drawing received (when the receiver opened it)",
        actorId: user.id,
        actorEmail: user.email || null,
        actorDepartmentId: t.receiving_department_id,
      },
    ]);

    await notifyDrawingEvent("Drawing Auto-Received on View", t.drawing_id, user.id, {
      revision: `R${t.current_rev_no}`,
    }).catch(() => {});

    return { success: true, autoMarkedReceived: true, statusCode: "DESIGN_RECEIVED" };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not record receiver view." };
  }
}

/** Assigns or updates Sender Team and/or Receiver Department Team on an active Design Task & Tracker. */
export async function assignCoordinationTeamsAction(params: {
  trackerId: string;
  senderDepartmentId?: string | null;
  senderTeamIds?: string[];
  receiverTeamIds?: string[];
  receiverLeadUserId?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  try {
    if (!UUID_RE.test(params.trackerId)) throw new Error("Invalid tracker ID.");
    const { data: t } = await supabaseAdmin.from("drawing_coordination_tracker").select("*").eq("id", params.trackerId).single();
    if (!t) throw new Error("Tracker not found.");
    if (t.is_closed) throw new Error("Cannot edit teams on an accepted/closed Design Task.");
    const projectScopeId = await designScopeIdForDmacProject(t.project_id);
    const user = await requireDesign("any", projectScopeId);

    const isSuper = await hasPermission(user.id, "SUPER_ADMIN");
    const isAdmin = isSuper || (await can(user.id, "DESIGN_TRACKING", "DESIGN_SETTINGS", { project_id: projectScopeId }));
    const userDeptId = await resolveUserDesignDepartmentId(user.id);
    const existingSenderTeam: string[] = Array.isArray(t.sender_team_ids) ? t.sender_team_ids : [];
    const existingReceiverTeam: string[] = Array.isArray(t.receiver_team_ids) ? t.receiver_team_ids : [];
    const senderTeamIds = uniqueUserIds(params.senderTeamIds, "Sender team members");
    const receiverTeamIds = uniqueUserIds(params.receiverTeamIds, "Receiver team members");
    if (params.receiverLeadUserId && !UUID_RE.test(params.receiverLeadUserId)) {
      throw new Error("Choose a valid Receiver team lead.");
    }

    const updates: Record<string, any> = { updated_at: new Date().toISOString() };

    if (params.senderTeamIds !== undefined || params.senderDepartmentId !== undefined) {
      const canEditSender =
        isAdmin ||
        t.design_owner_id === user.id ||
        existingSenderTeam.includes(user.id) ||
        (t.sender_department_id && userDeptId === t.sender_department_id);
      if (!canEditSender) throw new Error("Only the Sender Team, Sender Department, or Design Admin can update Sender Team.");
      if (params.senderDepartmentId !== undefined) {
        if (params.senderDepartmentId && !UUID_RE.test(params.senderDepartmentId)) {
          throw new Error("Choose a valid Sender department.");
        }
        updates.sender_department_id = params.senderDepartmentId && UUID_RE.test(params.senderDepartmentId) ? params.senderDepartmentId : null;
      }
      if (senderTeamIds !== undefined) {
        updates.sender_team_ids = senderTeamIds;
      }
    }

    if (params.receiverTeamIds !== undefined || params.receiverLeadUserId !== undefined) {
      const canEditReceiver =
        isAdmin ||
        (t.receiving_department_id && userDeptId === t.receiving_department_id) ||
        existingReceiverTeam.includes(user.id) ||
        t.current_responsible_user_id === user.id;
      if (!canEditReceiver) {
        throw new Error("Only the Receiving Department or Design Admin can select the Receiver Team.");
      }
      const nextReceiverTeam =
        receiverTeamIds !== undefined
          ? receiverTeamIds
          : existingReceiverTeam;
      const nextLead =
        params.receiverLeadUserId !== undefined
          ? params.receiverLeadUserId && UUID_RE.test(params.receiverLeadUserId)
            ? params.receiverLeadUserId
            : nextReceiverTeam[0] || null
          : t.current_responsible_user_id;

      if (nextLead && !nextReceiverTeam.includes(nextLead)) {
        nextReceiverTeam.unshift(nextLead);
      }
      updates.receiver_team_ids = nextReceiverTeam;
      updates.current_responsible_user_id = nextLead;
      if (t.coordination_status_code === "AWAITING_DRAWING_RECEIPT" && nextReceiverTeam.length > 0) {
        updates.pending_action = "View Drawing to Confirm Receipt";
      }
    }

    const finalSenderCheck: string[] = updates.sender_team_ids ?? existingSenderTeam;
    const finalReceiverCheck: string[] = updates.receiver_team_ids ?? existingReceiverTeam;
    const finalSenderSet = new Set(finalSenderCheck);
    if (finalReceiverCheck.some((id) => finalSenderSet.has(id))) {
      throw new Error("A user cannot be in both Sender team and Receiver team on the same Design Task.");
    }

    const { assertUsersHaveModuleAccess } = await import("@/lib/permissions/module-users");
    if (updates.sender_team_ids !== undefined) {
      const senderCheck = await assertUsersHaveModuleAccess("DESIGN_TRACKING", updates.sender_team_ids, {
        entityScope: { projectId: projectScopeId },
        existingAllowedIds: existingSenderTeam,
        label: "Sender team member(s)",
      });
      if (!senderCheck.ok) throw new Error(senderCheck.error);
    }
    if (updates.receiver_team_ids !== undefined || updates.current_responsible_user_id !== undefined) {
      const receiverTargets = [
        ...(updates.receiver_team_ids ?? existingReceiverTeam),
        updates.current_responsible_user_id ?? t.current_responsible_user_id,
      ];
      const receiverCheck = await assertUsersHaveModuleAccess("DESIGN_TRACKING", receiverTargets, {
        entityScope: { projectId: projectScopeId },
        existingAllowedIds: [...existingReceiverTeam, t.current_responsible_user_id],
        label: "Receiver team member(s)",
      });
      if (!receiverCheck.ok) throw new Error(receiverCheck.error);
    }

    const { error } = await supabaseAdmin.from("drawing_coordination_tracker").update(updates).eq("id", t.id);
    if (error) throw error;

    const finalSenderTeam: string[] = updates.sender_team_ids ?? existingSenderTeam;
    const finalReceiverTeam: string[] = updates.receiver_team_ids ?? existingReceiverTeam;

    const [usersAll, { data: deptRows }] = await Promise.all([
      getDesignModuleUsers({ includeInactive: true }),
      supabaseAdmin.from("design_departments").select("id, name"),
    ]);
    const uMap = new Map(usersAll.map((u) => [u.id, u.fullName || u.email]));
    const dMap = new Map((deptRows || []).map((d: any) => [d.id, d.name]));
    const formatUsers = (v: unknown) => {
      const arr = Array.isArray(v) ? v : [];
      return arr.length ? arr.map((id) => uMap.get(String(id)) || String(id)).join(", ") : "Unassigned";
    };

    const diffCount = await computeAndRecordFieldDiffs({
      drawingId: t.drawing_id,
      drawingNumber: t.drawing_number,
      trackerId: t.id,
      taskId: t.active_task_id,
      revisionNo: t.current_rev_no,
      entityType: "TEAM",
      action: "TEAM_ASSIGNMENT_UPDATED",
      actorId: user.id,
      actorEmail: user.email || null,
      actorDepartmentId: userDeptId,
      before: {
        sender_department_id: t.sender_department_id,
        sender_team_ids: existingSenderTeam,
        receiver_team_ids: existingReceiverTeam,
        current_responsible_user_id: t.current_responsible_user_id,
      },
      after: {
        sender_department_id: updates.sender_department_id !== undefined ? updates.sender_department_id : t.sender_department_id,
        sender_team_ids: finalSenderTeam,
        receiver_team_ids: finalReceiverTeam,
        current_responsible_user_id: updates.current_responsible_user_id ?? t.current_responsible_user_id,
      },
      fields: [
        {
          key: "sender_department_id",
          label: "Sending Department",
          format: (v) => (v ? dMap.get(String(v)) || String(v) : "Unassigned"),
        },
        { key: "sender_team_ids", label: "Sender Team", format: formatUsers },
        { key: "receiver_team_ids", label: "Receiver Team", format: formatUsers },
        {
          key: "current_responsible_user_id",
          label: "Responsible Lead",
          format: (v) => (v ? uMap.get(String(v)) || String(v) : "Unassigned"),
        },
      ],
    });

    if (diffCount > 0) {
      await appendAudit({
        trackerId: t.id,
        drawingId: t.drawing_id,
        drawingNumber: t.drawing_number,
        revNo: t.current_rev_no,
        taskId: t.active_task_id,
        previousStatus: t.coordination_status_code,
        newStatus: t.coordination_status_code,
        action: "TEAM_ASSIGNMENT_UPDATED",
        actorId: user.id,
        actorEmail: user.email,
        prevUserId: t.current_responsible_user_id,
        newUserId: updates.current_responsible_user_id ?? t.current_responsible_user_id,
        details: { senderTeamCount: finalSenderTeam.length, receiverTeamCount: finalReceiverTeam.length },
      });
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not update team members." };
  }
}

/** Transfers Design Task into a different Receiving Department's scope and optionally updates Receiver Team & scope note. */
export async function transferDesignTaskDepartmentAction(params: {
  trackerId: string;
  receivingDepartmentId: string;
  receiverTeamIds?: string[];
  receiverLeadUserId?: string | null;
  transferScopeNote?: string | null;
  reapprovalRequiredOnRevision?: boolean;
}): Promise<{ success: boolean; error?: string }> {
  try {
    if (!UUID_RE.test(params.trackerId) || !UUID_RE.test(params.receivingDepartmentId)) {
      throw new Error("Select a valid tracker and destination department.");
    }
    const { data: t } = await supabaseAdmin.from("drawing_coordination_tracker").select("*").eq("id", params.trackerId).single();
    if (!t) throw new Error("Tracker not found.");
    if (t.is_closed) throw new Error("Cannot transfer an already accepted/closed Design Task.");
    const projectScopeId = await designScopeIdForDmacProject(t.project_id);
    const user = await requireDesignAny(["dept_transfer", "gfc"], projectScopeId);
    const receiverTeamIds = uniqueUserIds(params.receiverTeamIds, "Receiver team members");
    if (params.receiverLeadUserId && !UUID_RE.test(params.receiverLeadUserId)) {
      throw new Error("Choose a valid Receiver team lead.");
    }

    const { data: deptRows } = await supabaseAdmin
      .from("design_departments")
      .select("id, name")
      .eq("is_deleted", false)
      .eq("is_active", true);
    const deptMap = new Map((deptRows || []).map((d: any) => [d.id, d.name]));
    if (!deptMap.has(params.receivingDepartmentId)) throw new Error("Destination department does not exist.");

    const nowIso = new Date().toISOString();
    const deptChanged = t.receiving_department_id !== params.receivingDepartmentId;
    const nextReceiverTeam =
      receiverTeamIds !== undefined
        ? receiverTeamIds
        : deptChanged
        ? []
        : Array.isArray(t.receiver_team_ids)
        ? t.receiver_team_ids
        : [];
    const nextLead =
      params.receiverLeadUserId && UUID_RE.test(params.receiverLeadUserId)
        ? params.receiverLeadUserId
        : nextReceiverTeam[0] || null;
    const { assertUsersHaveModuleAccess } = await import("@/lib/permissions/module-users");
    const receiverCheck = await assertUsersHaveModuleAccess("DESIGN_TRACKING", [...nextReceiverTeam, nextLead], {
      entityScope: { projectId: projectScopeId },
      existingAllowedIds: deptChanged ? [] : [...(Array.isArray(t.receiver_team_ids) ? t.receiver_team_ids : []), t.current_responsible_user_id],
      label: "Receiver team member(s)",
    });
    if (!receiverCheck.ok) throw new Error(receiverCheck.error);

    const nextNote = params.transferScopeNote !== undefined ? params.transferScopeNote : t.transfer_scope_note;
    const nextStatus = deptChanged && !["AWAITING_APPROVAL", "RETURNED_FOR_REVISION"].includes(t.coordination_status_code)
      ? "AWAITING_DRAWING_RECEIPT"
      : t.coordination_status_code;

    const usersAll = await getDesignModuleUsers({ includeInactive: true });
    const uMap = new Map(usersAll.map((u) => [u.id, u.fullName || u.email]));
    const formatUsers = (v: unknown) => {
      const arr = Array.isArray(v) ? v : [];
      return arr.length ? arr.map((id) => uMap.get(String(id)) || String(id)).join(", ") : "Unassigned";
    };
    const actorDeptId = await resolveUserDesignDepartmentId(user.id);

    const diffCount = await computeAndRecordFieldDiffs({
      drawingId: t.drawing_id,
      drawingNumber: t.drawing_number,
      trackerId: t.id,
      taskId: t.active_task_id,
      revisionNo: t.current_rev_no,
      entityType: "DEPARTMENT",
      action: "DEPARTMENT_TRANSFERRED",
      reason: params.transferScopeNote || null,
      actorId: user.id,
      actorEmail: user.email || null,
      actorDepartmentId: actorDeptId,
      before: {
        receiving_department_id: t.receiving_department_id,
        receiver_team_ids: Array.isArray(t.receiver_team_ids) ? t.receiver_team_ids : [],
        current_responsible_user_id: t.current_responsible_user_id,
        coordination_status_code: t.coordination_status_code,
        transfer_scope_note: t.transfer_scope_note,
      },
      after: {
        receiving_department_id: params.receivingDepartmentId,
        receiver_team_ids: nextReceiverTeam,
        current_responsible_user_id: nextLead,
        coordination_status_code: nextStatus,
        transfer_scope_note: nextNote,
      },
      fields: [
        { key: "receiving_department_id", label: "In-Scope Department", format: (v) => (v ? deptMap.get(String(v)) || String(v) : "Unassigned") },
        { key: "receiver_team_ids", label: "Receiver Team", format: formatUsers },
        { key: "current_responsible_user_id", label: "Responsible Lead", format: (v) => (v ? uMap.get(String(v)) || String(v) : "Unassigned") },
        { key: "coordination_status_code", label: "Workflow Status" },
        { key: "transfer_scope_note", label: "Transfer Scope Note" },
      ],
    });

    if (diffCount === 0 && !deptChanged) {
      return { success: true };
    }

    await supabaseAdmin
      .from("drawing_coordination_tracker")
      .update({
        receiving_department_id: params.receivingDepartmentId,
        current_responsible_department_id: params.receivingDepartmentId,
        receiver_team_ids: nextReceiverTeam,
        current_responsible_user_id: nextLead,
        transfer_scope_note: nextNote,
        reapproval_required_on_revision:
          params.reapprovalRequiredOnRevision !== undefined
            ? params.reapprovalRequiredOnRevision
            : Boolean(t.reapproval_required_on_revision),
        coordination_status_code: nextStatus,
        pending_action: nextReceiverTeam.length === 0 ? "Assign Receiver Team & View Drawing" : "View Drawing to Confirm Receipt",
        last_handover_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", t.id);

    await appendAudit({
      trackerId: t.id,
      drawingId: t.drawing_id,
      drawingNumber: t.drawing_number,
      revNo: t.current_rev_no,
      taskId: t.active_task_id,
      previousStatus: t.coordination_status_code,
      newStatus: nextStatus,
      action: "DEPARTMENT_TRANSFERRED",
      actorId: user.id,
      actorEmail: user.email,
      prevDeptId: t.receiving_department_id,
      newDeptId: params.receivingDepartmentId,
      prevUserId: t.current_responsible_user_id,
      newUserId: nextLead,
      details: { scopeNote: params.transferScopeNote || null },
    });

    await notifyDrawingEvent("Drawing Department Transferred", t.drawing_id, user.id, {
      responsible_department: deptMap.get(params.receivingDepartmentId) || "Department",
      remarks: params.transferScopeNote || undefined,
    }).catch(() => {});

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not transfer department scope." };
  }
}

export async function confirmDesignReceivedAction(params: {
  trackerId: string;
  revNo: number;
  remarks?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const { t, user } = await loadTrackerForStep(params.trackerId, params.revNo);
    assertTransition("DESIGN_RECEIVED", t.coordination_status_code);
    await assertDepartmentOrAdmin(user.id, t.receiving_department_id, await designScopeIdForDmacProject(t.project_id));

    const nowIso = new Date().toISOString();
    const prev = t.coordination_status_code;
    await updateTrackerFrom(t.id, prev, {
        ...(await freshSla(t, nowIso)),
        coordination_status_code: "DESIGN_RECEIVED",
        pending_action: "Submit Review Outcome",
        design_received_at: nowIso,
        design_received_by: user.id,
        design_received_rev_no: t.current_rev_no,
        current_responsible_user_id: user.id,
        updated_at: nowIso,
      });

    await appendAudit({
      trackerId: t.id,
      drawingId: t.drawing_id,
      drawingNumber: t.drawing_number,
      revNo: t.current_rev_no,
      taskId: t.active_task_id,
      previousStatus: prev,
      newStatus: "DESIGN_RECEIVED",
      action: "DESIGN_RECEIVED_CONFIRMED",
      actorId: user.id,
      actorEmail: user.email,
      newDeptId: t.receiving_department_id,
      newUserId: user.id,
      details: { remarks: params.remarks || null },
    });

    await notifyDrawingEvent("Design Received", t.drawing_id, user.id, {}).catch(() => {});
    await recordDesignFieldAudit([
      {
        drawingId: t.drawing_id,
        drawingNumber: t.drawing_number,
        trackerId: t.id,
        taskId: t.active_task_id,
        revisionNo: t.current_rev_no,
        entityType: "COORDINATION",
        action: "DESIGN_RECEIVED_CONFIRMED",
        fieldName: "coordination_status_code",
        fieldLabel: "Workflow Status",
        oldValue: prev,
        newValue: "DESIGN_RECEIVED",
        oldDisplay: prev,
        newDisplay: "Drawing received",
        reason: params.remarks || null,
        actorId: user.id,
        actorEmail: user.email || null,
        actorDepartmentId: t.receiving_department_id,
      },
    ]);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not confirm design received." };
  }
}

/**
 * Updates a Design Task's tracking status directly from the Coordination Status Master
 * once Design/Drawing has been received (In Progress, Resent, Recheck, etc.).
 */
export async function updateDesignTaskTrackingStatusAction(params: {
  trackerId: string;
  statusCode: string;
  remarks?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    if (!UUID_RE.test(params.trackerId)) throw new Error("Invalid tracker ID.");
    const statusCode = String(params.statusCode || "").trim().toUpperCase();
    if (!statusCode) throw new Error("Tracking status is required.");

    const { data: t } = await supabaseAdmin
      .from("drawing_coordination_tracker")
      .select("*")
      .eq("id", params.trackerId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!t) throw new Error("Design Task not found.");
    if (t.is_closed) throw new Error("This Design Task is already closed.");

    const projectScopeId = await designScopeIdForDmacProject(t.project_id);
    const user = await requireDesign("any", projectScopeId);
    const userDeptId = await resolveUserDesignDepartmentId(user.id);
    const isAdmin = await can(user.id, "DESIGN_TRACKING", "DESIGN_SETTINGS", { project_id: projectScopeId });
    const senderTeam: string[] = Array.isArray(t.sender_team_ids) ? t.sender_team_ids : [];
    const receiverTeam: string[] = Array.isArray(t.receiver_team_ids) ? t.receiver_team_ids : [];
    const canAct =
      isAdmin ||
      t.design_owner_id === user.id ||
      t.current_responsible_user_id === user.id ||
      senderTeam.includes(user.id) ||
      receiverTeam.includes(user.id) ||
      (userDeptId && (userDeptId === t.sender_department_id || userDeptId === t.receiving_department_id));

    if (!canAct) {
      throw new Error("Only Sender/Receiver Department or Task Team members can update tracking status.");
    }

    const { data: targetStatus } = await supabaseAdmin
      .from("drawing_coordination_statuses")
      .select("code, name, is_terminal")
      .eq("code", statusCode)
      .eq("is_active", true)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!targetStatus) throw new Error(`Invalid or inactive tracking status: ${statusCode}`);

    const prev = t.coordination_status_code;
    if (prev === statusCode) return { success: true };

    const nowIso = new Date().toISOString();
    const isTerminal = Boolean(targetStatus.is_terminal);
    const isAccept = statusCode === "DESIGN_ACCEPTED" || statusCode === "DRAWING_COORDINATION_COMPLETED";
    const isSenderSide = ["RETURNED_FOR_REVISION", "QUERY_RAISED", "REVISION_IN_PROGRESS"].includes(statusCode);
    const pendingLabel = isTerminal
      ? null
      : statusCode === "RETURNED_FOR_REVISION"
      ? "Upload Revised Drawing"
      : `${targetStatus.name} — Action Pending`;

    await updateTrackerFrom(t.id, prev, {
      ...(isTerminal
        ? {
            sla_status_code: "RESOLVED",
            is_closed: true,
            closed_at: nowIso,
            closed_by: user.id,
            ...(isAccept ? { last_accepted_at: nowIso, last_accepted_by: user.id } : {}),
          }
        : isSenderSide
        ? { sla_status_code: "WITHIN_SLA", sla_breached_at: null, sla_paused: true }
        : await freshSla(t, nowIso)),
      coordination_status_code: statusCode,
      pending_action: pendingLabel,
      current_responsible_department_id: isSenderSide
        ? t.sender_department_id || t.receiving_department_id
        : t.receiving_department_id || t.sender_department_id,
      updated_at: nowIso,
    });

    await appendAudit({
      trackerId: t.id,
      drawingId: t.drawing_id,
      drawingNumber: t.drawing_number,
      revNo: t.current_rev_no,
      taskId: t.active_task_id,
      previousStatus: prev,
      newStatus: statusCode,
      action: "TRACKING_STATUS_UPDATED",
      actorId: user.id,
      actorEmail: user.email,
      newDeptId: userDeptId || t.current_responsible_department_id,
      newUserId: user.id,
      details: { statusName: targetStatus.name, remarks: params.remarks || null },
    });

    await recordDesignFieldAudit([
      {
        drawingId: t.drawing_id,
        drawingNumber: t.drawing_number,
        trackerId: t.id,
        taskId: t.active_task_id,
        revisionNo: t.current_rev_no,
        entityType: "COORDINATION",
        action: "TRACKING_STATUS_UPDATED",
        fieldName: "coordination_status_code",
        fieldLabel: "Tracking Status",
        oldValue: prev,
        newValue: statusCode,
        oldDisplay: prev,
        newDisplay: targetStatus.name,
        reason: params.remarks || null,
        actorId: user.id,
        actorEmail: user.email || null,
        actorDepartmentId: userDeptId || t.current_responsible_department_id || null,
      },
    ]);

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not update tracking status." };
  }
}

export async function submitCoordinationReviewOutcomeAction(params: {
  trackerId: string;
  outcomeCode: string;
  revNo: number;
  remarks?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const { t, user } = await loadTrackerForStep(params.trackerId, params.revNo);
    assertTransition("OUTCOME", t.coordination_status_code);
    await assertDepartmentOrAdmin(user.id, t.receiving_department_id, await designScopeIdForDmacProject(t.project_id));

    const { data: outcome } = await supabaseAdmin
      .from("drawing_review_outcomes")
      .select("*")
      .eq("code", params.outcomeCode)
      .eq("is_active", true)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!outcome) throw new Error("Invalid review outcome.");

    const remarks = String(params.remarks || "").trim();
    if (outcome.requires_comment && remarks.length < 3) {
      throw new Error("Please enter review comments / return reason.");
    }

    const nowIso = new Date().toISOString();
    const prev = t.coordination_status_code;
    const isReturn = params.outcomeCode === "RETURN_FOR_REVISION";
    const isQuery = params.outcomeCode === "QUERY_RAISED";
    const isAccept = params.outcomeCode === "ACCEPT";
    const nextStatus = isAccept ? "DESIGN_ACCEPTED" : outcome.target_coordination_status;

    if (isAccept) {
      try {
        await requireDesignAny(["design_accept", "gfc"], await designScopeIdForDmacProject(t.project_id));
      } catch {
        await assertDepartmentOrAdmin(user.id, t.receiving_department_id, await designScopeIdForDmacProject(t.project_id));
      }
    }

    await updateTrackerFrom(t.id, prev, {
        ...(isAccept
          ? {
              sla_status_code: "RESOLVED",
              is_closed: true,
              closed_at: nowIso,
              closed_by: user.id,
              last_accepted_at: nowIso,
              last_accepted_by: user.id,
            }
          : isReturn || isQuery
          ? { sla_status_code: "WITHIN_SLA", sla_breached_at: null, sla_paused: true }
          : await freshSla(t, nowIso)),
        coordination_status_code: nextStatus,
        pending_action: isReturn
          ? "Upload Revised Drawing"
          : isQuery
          ? "Sender Response / Revision Required"
          : isAccept
          ? null
          : "Complete Pending Review",
        last_returned_at: isReturn || isQuery ? nowIso : t.last_returned_at,
        last_returned_by: isReturn || isQuery ? user.id : t.last_returned_by,
        last_return_reason: isReturn || isQuery ? remarks : t.last_return_reason,
        current_responsible_department_id: isReturn || isQuery ? t.sender_department_id : t.receiving_department_id,
        current_responsible_user_id: isReturn || isQuery ? t.design_owner_id : user.id,
        updated_at: nowIso,
      });

    if (isReturn) {
      await supabaseAdmin
        .from("dmac_drawings")
        .update({
          current_status: "RETURNED",
          current_holder: "DESIGN",
          status_changed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", t.drawing_id);
    }

    if (isReturn || isQuery) {
      const { data: revRow } = await supabaseAdmin
        .from("dmac_drawing_revisions")
        .select("id")
        .eq("drawing_id", t.drawing_id)
        .eq("is_superseded", false)
        .maybeSingle();
      if (revRow?.id && remarks) {
        const { count: cCount } = await supabaseAdmin
          .from("dmac_drawing_comments")
          .select("id", { count: "exact", head: true })
          .eq("revision_id", revRow.id);
        await supabaseAdmin.from("dmac_drawing_comments").insert({
          revision_id: revRow.id,
          comment_number: (cCount || 0) + 1,
          category: "COORDINATION",
          severity: isReturn ? "HIGH" : "MEDIUM",
          comment_text: remarks,
          status: "OPEN",
          created_by: user.id,
          author_email: user.email || null,
          author_role: "RECEIVER",
        });
      }
    }

    await appendAudit({
      trackerId: t.id,
      drawingId: t.drawing_id,
      drawingNumber: t.drawing_number,
      revNo: t.current_rev_no,
      taskId: t.active_task_id,
      previousStatus: prev,
      newStatus: nextStatus,
      action: `REVIEW_OUTCOME_${params.outcomeCode}`,
      actorId: user.id,
      actorEmail: user.email,
      prevUserId: t.current_responsible_user_id,
      newUserId: isReturn || isQuery ? t.design_owner_id : user.id,
      details: { outcomeCode: params.outcomeCode, outcomeName: outcome.name, remarks },
    });

    await recordDesignFieldAudit([
      {
        drawingId: t.drawing_id,
        drawingNumber: t.drawing_number,
        trackerId: t.id,
        taskId: t.active_task_id,
        revisionNo: t.current_rev_no,
        entityType: "COORDINATION",
        action: isAccept ? "DESIGN_ACCEPTED" : isReturn ? "RETURNED_FOR_REVISION" : "QUERY_RAISED",
        fieldName: "coordination_status_code",
        fieldLabel: "Workflow Status",
        oldValue: prev,
        newValue: nextStatus,
        oldDisplay: prev,
        newDisplay: isAccept ? "Drawing coordination completed" : isReturn ? "Returned for Revision" : isQuery ? "Query Raised to Sender" : nextStatus,
        reason: remarks || null,
        actorId: user.id,
        actorEmail: user.email || null,
        actorDepartmentId: t.receiving_department_id,
      },
    ]);

    if (isReturn) {
      await notifyDrawingEvent("Drawing Returned for Revision", t.drawing_id, user.id, { remarks }).catch(() => {});
    } else if (isQuery) {
      await notifyDrawingEvent("Drawing Query Raised", t.drawing_id, user.id, { remarks }).catch(() => {});
    } else if (isAccept) {
      await notifyDrawingEvent("Drawing Accepted", t.drawing_id, user.id, { remarks }).catch(() => {});
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not submit review outcome." };
  }
}

export async function closeDrawingCoordinationAction(params: {
  trackerId: string;
  remarks?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    if (!UUID_RE.test(params.trackerId)) throw new Error("Invalid tracker ID.");
    const { data: t } = await supabaseAdmin.from("drawing_coordination_tracker").select("*").eq("id", params.trackerId).single();
    if (!t) throw new Error("Tracker not found.");
    const user = await requireDesign("gfc", await designScopeIdForDmacProject(t.project_id));
    if (t.is_closed) return { success: true };

    const nowIso = new Date().toISOString();
    const prev = t.coordination_status_code;
    await supabaseAdmin
      .from("drawing_coordination_tracker")
      .update({
        coordination_status_code: "CLOSED",
        pending_action: null,
        sla_status_code: "RESOLVED",
        is_closed: true,
        closed_at: nowIso,
        closed_by: user.id,
        updated_at: nowIso,
      })
      .eq("id", t.id);

    await appendAudit({
      trackerId: t.id,
      drawingId: t.drawing_id,
      drawingNumber: t.drawing_number,
      revNo: t.current_rev_no,
      taskId: t.active_task_id,
      previousStatus: prev,
      newStatus: "CLOSED",
      action: "COORDINATION_CLOSED",
      actorId: user.id,
      actorEmail: user.email,
      details: { remarks: params.remarks || null },
    });
    await recordDesignFieldAudit([
      {
        drawingId: t.drawing_id,
        drawingNumber: t.drawing_number,
        trackerId: t.id,
        taskId: t.active_task_id,
        revisionNo: t.current_rev_no,
        entityType: "COORDINATION",
        action: "COORDINATION_CLOSED",
        fieldName: "coordination_status_code",
        fieldLabel: "Workflow Status",
        oldValue: prev,
        newValue: "CLOSED",
        oldDisplay: prev,
        newDisplay: "Closed",
        reason: params.remarks || null,
        actorId: user.id,
        actorEmail: user.email || null,
        actorDepartmentId: await resolveUserDesignDepartmentId(user.id),
      },
    ]);
    await notifyDrawingEvent("Drawing Task Closed", t.drawing_id, user.id, {
      remarks: params.remarks || undefined,
    }).catch(() => {});
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not close coordination." };
  }
}

export async function updateCoordinationScheduleAction(params: {
  trackerId: string;
  receivingDepartmentId?: string | null;
  nextCheckCode: string;
  nextCheckCustomDate?: string | null;
  nextCreationCode: string;
  nextCreationCustomDate?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  try {
    if (!UUID_RE.test(params.trackerId)) throw new Error("Invalid tracker ID.");
    const { data: t } = await supabaseAdmin.from("drawing_coordination_tracker").select("*").eq("id", params.trackerId).single();
    if (!t) throw new Error("Tracker not found.");
    // Changing who receives the drawing, or its schedule, needs GFC approval rights on the project
    const user = await requireDesign("gfc", await designScopeIdForDmacProject(t.project_id));
    if (t.is_closed) throw new Error("Cannot edit schedule on a closed tracker.");

    const baseIso = t.task_created_at || t.created_at || new Date().toISOString();
    const checkCfg = await resolveScheduleInterval(params.nextCheckCode);
    const creationCfg = await resolveScheduleInterval(params.nextCreationCode);
    const nextCheckAt = computeNextDate(baseIso, checkCfg.intervalType, checkCfg.intervalDays, params.nextCheckCustomDate);
    const nextCreationAt = computeNextDate(baseIso, creationCfg.intervalType, creationCfg.intervalDays, params.nextCreationCustomDate);

    let nextDept = t.receiving_department_id;
    if (UUID_RE.test(params.receivingDepartmentId || "")) {
      const { data: dept } = await supabaseAdmin
        .from("design_departments")
        .select("id")
        .eq("id", params.receivingDepartmentId!)
        .eq("is_deleted", false)
        .maybeSingle();
      if (!dept) throw new Error("That receiving department doesn't exist.");
      nextDept = dept.id;
    }

    const { data: allDepts } = await supabaseAdmin.from("design_departments").select("id, name");
    const deptNameMap = new Map((allDepts || []).map((d: any) => [d.id, d.name]));
    const fmtScheduleDate = (v: unknown) => (v ? formatTenantDate(String(v), { withTime: true }) : "—");
    const actorDeptId = await resolveUserDesignDepartmentId(user.id);

    const diffCount = await computeAndRecordFieldDiffs({
      drawingId: t.drawing_id,
      drawingNumber: t.drawing_number,
      trackerId: t.id,
      taskId: t.active_task_id,
      revisionNo: t.current_rev_no,
      entityType: "COORDINATION",
      action: "SCHEDULE_AND_HANDOVER_UPDATED",
      actorId: user.id,
      actorEmail: user.email || null,
      actorDepartmentId: actorDeptId,
      before: {
        receiving_department_id: t.receiving_department_id,
        next_check_interval_code: t.next_check_interval_code,
        next_check_at: t.next_check_at,
        next_creation_interval_code: t.next_creation_interval_code,
        next_creation_at: t.next_creation_at,
      },
      after: {
        receiving_department_id: nextDept,
        next_check_interval_code: checkCfg.code,
        next_check_at: nextCheckAt,
        next_creation_interval_code: creationCfg.code,
        next_creation_at: nextCreationAt,
      },
      fields: [
        {
          key: "receiving_department_id",
          label: "In-Scope Department",
          format: (v) => (v ? deptNameMap.get(String(v)) || String(v) : "Unassigned"),
        },
        { key: "next_check_interval_code", label: "Next Check Cadence" },
        { key: "next_check_at", label: "SLA / Next Check Date", format: fmtScheduleDate },
        { key: "next_creation_interval_code", label: "Next Task Cadence" },
        { key: "next_creation_at", label: "Next Task Creation Date", format: fmtScheduleDate },
      ],
    });

    if (diffCount === 0) {
      return { success: true };
    }

    await supabaseAdmin
      .from("drawing_coordination_tracker")
      .update({
        receiving_department_id: nextDept,
        current_responsible_department_id: nextDept,
        next_check_interval_code: checkCfg.code,
        next_check_at: nextCheckAt,
        next_creation_interval_code: creationCfg.code,
        next_creation_at: nextCreationAt,
        sla_due_at: nextCheckAt,
        updated_at: new Date().toISOString(),
      })
      .eq("id", t.id);

    await appendAudit({
      trackerId: t.id,
      drawingId: t.drawing_id,
      drawingNumber: t.drawing_number,
      revNo: t.current_rev_no,
      taskId: t.active_task_id,
      previousStatus: t.coordination_status_code,
      newStatus: t.coordination_status_code,
      action: "SCHEDULE_AND_HANDOVER_UPDATED",
      actorId: user.id,
      actorEmail: user.email,
      prevDeptId: t.receiving_department_id,
      newDeptId: nextDept,
      details: { nextCheckCode: checkCfg.code, nextCheckAt, nextCreationCode: creationCfg.code, nextCreationAt },
    });

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not update schedule." };
  }
}

/**
 * Soft-deletes a Design Task (drawing_coordination_tracker) and its linked workspace task/sub-tasks
 * without deleting the parent drawing itself. Restricted to Super Admin or DESIGN_ADMIN.
 */
export async function deleteDesignTaskTrackerAction(params: {
  trackerId: string;
  reason?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    if (!UUID_RE.test(params.trackerId)) return { success: false, error: "Invalid design task ID." };
    const viewer = await requireDesignAny(["design_tasks", "any"]);
    const { data: tracker, error: trErr } = await supabaseAdmin
      .from("drawing_coordination_tracker")
      .select("id, drawing_id, drawing_number, drawing_title, project_id, active_task_id, current_rev_no")
      .eq("id", params.trackerId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (trErr) throw trErr;
    if (!tracker) return { success: false, error: "Design task not found or already deleted." };
    await requireDesign("admin", await designScopeIdForDmacProject(tracker.project_id));

    const now = new Date().toISOString();
    const deleteReason = (params.reason || "").trim() || "Deleted from Design tasks";

    const { error: delTrackerErr } = await supabaseAdmin
      .from("drawing_coordination_tracker")
      .update({
        is_deleted: true,
        deleted_at: now,
        deleted_by: viewer.id,
        delete_reason: deleteReason,
      })
      .eq("id", tracker.id);
    if (delTrackerErr) throw delTrackerErr;

    await recordDesignFieldAudit([
      {
        drawingId: tracker.drawing_id,
        drawingNumber: tracker.drawing_number,
        trackerId: tracker.id,
        taskId: tracker.active_task_id,
        revisionNo: tracker.current_rev_no ?? 0,
        entityType: "COORDINATION",
        action: "DESIGN_TASK_DELETED",
        fieldName: "is_deleted",
        fieldLabel: "Design task status",
        oldValue: "Active",
        newValue: "Deleted",
        actorId: viewer.id,
        actorName: viewer.email,
      },
    ]).catch(() => {});

    revalidatePath("/design");
    revalidatePath("/dashboards");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete design task." };
  }
}

export async function fetchDrawingCoordinationTrackersAction(): Promise<{
  success: boolean;
  trackers?: DrawingTrackerRow[];
  departments?: { id: string; code: string; name: string }[];
  currentUser?: {
    id: string;
    fullName: string;
    designDepartmentId: string | null;
    designDepartmentName: string | null;
    isAdmin: boolean;
    canTransfer: boolean;
    canAccept: boolean;
  };
  error?: string;
}> {
  try {
    const viewer = await requireDesignAny(["design_tasks", "any"]);
    const allowedProjects = await getAllowedDmacProjectIds(viewer.id);
    const [trRes, projRes, bldRes, drwRes, revRes, depRes, deptRes, stRes, slaRes, usersList, isSuper, canAdmin, canTransfer, canAccept, viewerDeptId] = await Promise.all([
      fetchAllRows(() => supabaseAdmin.from("drawing_coordination_tracker").select("*").eq("is_deleted", false).order("updated_at", { ascending: false }).order("id")),
      supabaseAdmin.from("dmac_projects").select("id, name"),
      supabaseAdmin.from("dmac_buildings").select("id, name"),
      supabaseAdmin.from("dmac_drawings").select("id, building_id, current_status").is("deleted_at", null),
      supabaseAdmin.from("dmac_drawing_revisions").select("id, drawing_id, rev_no, dmac_revision_files(id, file_role, file_name)").eq("is_superseded", false),
      supabaseAdmin.from("dmac_departments").select("id, name"),
      supabaseAdmin.from("design_departments").select("id, code, name").eq("is_deleted", false).eq("is_active", true).order("sort_order").order("name"),
      supabaseAdmin.from("drawing_coordination_statuses").select("code, name"),
      supabaseAdmin.from("drawing_sla_statuses").select("code, name"),
      getDesignModuleUsers({ includeInactive: true }),
      hasPermission(viewer.id, "SUPER_ADMIN"),
      can(viewer.id, "DESIGN_TRACKING", "DESIGN_SETTINGS"),
      can(viewer.id, "DESIGN_TRACKING", "DESIGN_DEPT_TRANSFER"),
      can(viewer.id, "DESIGN_TRACKING", "DESIGN_ACCEPT"),
      resolveUserDesignDepartmentId(viewer.id),
    ]);
    if (trRes.error) throw trRes.error;
    // Only trackers for the person's own projects
    if (allowedProjects) trRes.data = (trRes.data || []).filter((r: any) => allowedProjects.has(r.project_id));

    const projMap = new Map((projRes.data || []).map((p: any) => [p.id, p.name]));
    const bldMap = new Map((bldRes.data || []).map((b: any) => [b.id, b.name]));
    const drawMap = new Map((drwRes.data || []).map((d: any) => [d.id, d]));
    const revByDrawing = new Map<string, any>();
    const activeRevIds: string[] = [];
    for (const rv of revRes.data || []) {
      revByDrawing.set(rv.drawing_id, rv);
      activeRevIds.push(rv.id);
    }
    const openCommentsByRev = new Map<string, number>();
    if (activeRevIds.length > 0) {
      const { data: openC } = await supabaseAdmin
        .from("dmac_drawing_comments")
        .select("revision_id")
        .in("revision_id", activeRevIds)
        .eq("status", "OPEN");
      for (const c of openC || []) {
        openCommentsByRev.set(c.revision_id, (openCommentsByRev.get(c.revision_id) || 0) + 1);
      }
    }

    const discMap = new Map((depRes.data || []).map((d: any) => [d.id, d.name]));
    const deptMap = new Map((deptRes.data || []).map((d: any) => [d.id, d.name]));
    const stMap = new Map((stRes.data || []).map((s: any) => [s.code, s.name]));
    const slaMap = new Map((slaRes.data || []).map((s: any) => [s.code, s.name]));
    const uMap = new Map(usersList.map((u) => [u.id, u.fullName || u.email]));

    const isAdmin = Boolean(isSuper || canAdmin);
    const isLeadOrApprover = Boolean(isAdmin || canTransfer || canAccept);

    return {
      success: true,
      departments: (deptRes.data || []).map((d: any) => ({ id: d.id, code: d.code || "", name: d.name })),
      currentUser: {
        id: viewer.id,
        fullName: uMap.get(viewer.id) || viewer.email || "User",
        designDepartmentId: viewerDeptId,
        designDepartmentName: viewerDeptId ? deptMap.get(viewerDeptId) || null : null,
        isAdmin,
        canTransfer: isLeadOrApprover,
        canAccept: isLeadOrApprover || Boolean(viewerDeptId),
      },
      trackers: (trRes.data || []).map((r: any) => {
        const drw = drawMap.get(r.drawing_id);
        const curRev = revByDrawing.get(r.drawing_id);
        const files = Array.isArray(curRev?.dmac_revision_files) ? curRev.dmac_revision_files : [];
        const pFile = files.find((f: any) => f.file_role === "PRIMARY_PDF") || files[0] || null;
        const senderIds: string[] = Array.isArray(r.sender_team_ids) ? r.sender_team_ids : [];
        const receiverIds: string[] = Array.isArray(r.receiver_team_ids) ? r.receiver_team_ids : [];

        return {
          id: r.id,
          drawingId: r.drawing_id,
          drawingNumber: r.drawing_number,
          referenceNumber: r.reference_number || null,
          drawingTitle: r.drawing_title,
          projectId: r.project_id,
          projectName: projMap.get(r.project_id) || "—",
          subPackage: r.sub_package || null,
          departmentId: r.department_id,
          disciplineName: discMap.get(r.department_id) || "—",
          currentRevNo: r.current_rev_no ?? 0,
          approvalStatus: r.approval_status,
          activeTaskId: r.active_task_id || r.id,
          taskCode: r.task_code || null,
          taskStatusName: r.coordination_status_code ? stMap.get(r.coordination_status_code) || null : null,
          taskCreatedAt: r.task_created_at || null,
          taskSyncStatus: r.task_sync_status || "SYNCED",
          taskSyncError: r.task_sync_error || null,
          designOwnerId: r.design_owner_id || null,
          designOwnerName: r.design_owner_id ? uMap.get(r.design_owner_id) || null : null,
          senderDepartmentId: r.sender_department_id || null,
          senderDepartmentName: r.sender_department_id ? deptMap.get(r.sender_department_id) || null : null,
          senderTeamIds: senderIds,
          senderTeamUsers: senderIds.map((uid) => ({ id: uid, fullName: uMap.get(uid) || "User" })),
          receivingDepartmentId: r.receiving_department_id || null,
          receivingDepartmentName: r.receiving_department_id ? deptMap.get(r.receiving_department_id) || null : null,
          receiverTeamIds: receiverIds,
          receiverTeamUsers: receiverIds.map((uid) => ({ id: uid, fullName: uMap.get(uid) || "User" })),
          currentResponsibleDepartmentId: r.current_responsible_department_id || null,
          currentResponsibleDepartmentName: r.current_responsible_department_id ? deptMap.get(r.current_responsible_department_id) || null : null,
          currentResponsibleUserId: r.current_responsible_user_id || null,
          currentResponsibleUserName: r.current_responsible_user_id ? uMap.get(r.current_responsible_user_id) || null : null,
          transferScopeNote: r.transfer_scope_note || null,
          autoReceivedOnViewAt: r.auto_received_on_view_at || null,
          viewedRevisionNo: r.viewed_revision_no ?? null,
          reapprovalRequiredOnRevision: Boolean(r.reapproval_required_on_revision),
          lastAcceptedAt: r.last_accepted_at || null,
          drawingStatus: drw?.current_status || r.approval_status || "UNDER_REVIEW",
          buildingName: drw?.building_id ? bldMap.get(drw.building_id) || null : null,
          primaryFileId: pFile?.id || null,
          primaryFileName: pFile?.file_name || null,
          openCommentsCount: curRev?.id ? openCommentsByRev.get(curRev.id) || 0 : 0,
          coordinationStatusCode: r.coordination_status_code,
          coordinationStatusName: stMap.get(r.coordination_status_code) || r.coordination_status_code,
          pendingAction: r.pending_action || null,
          lastHandoverAt: r.last_handover_at || null,
          lastReceivedAt: r.last_received_at || null,
          lastReceivedRevNo: r.last_received_rev_no ?? null,
          designReceivedAt: r.design_received_at || null,
          designReceivedRevNo: r.design_received_rev_no ?? null,
          lastReturnedAt: r.last_returned_at || null,
          lastReturnReason: r.last_return_reason || null,
          nextCheckIntervalCode: r.next_check_interval_code || "WEEKLY",
          nextCheckAt: r.next_check_at || null,
          nextCreationIntervalCode: r.next_creation_interval_code || "MONTHLY",
          nextCreationAt: r.next_creation_at || null,
          slaStatusCode: r.sla_status_code || "WITHIN_SLA",
          slaStatusName: slaMap.get(r.sla_status_code) || r.sla_status_code,
          slaDueAt: r.sla_due_at || null,
          slaBreachedAt: r.sla_breached_at || null,
          isClosed: !!r.is_closed,
          closedAt: r.closed_at || null,
        };
      }),
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to load Drawing Coordination Tracker." };
  }
}

export async function fetchCoordinationTeamCandidatesAction(trackerId: string): Promise<{
  success: boolean;
  teamCandidates?: {
    id: string;
    fullName: string;
    email: string;
    designDepartmentId: string | null;
    designDepartmentName: string | null;
    coreDepartmentName?: string | null;
    displayDepartmentName?: string;
  }[];
  error?: string;
}> {
  try {
    if (!UUID_RE.test(trackerId)) throw new Error("Invalid Design task.");
    const { data: tracker, error } = await supabaseAdmin
      .from("drawing_coordination_tracker")
      .select("project_id")
      .eq("id", trackerId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (error) throw error;
    if (!tracker) throw new Error("Design task not found.");
    const projectScopeId = await designScopeIdForDmacProject(tracker.project_id);
    await requireDesignAny(["design_tasks", "any"], projectScopeId);
    const users = await getDesignModuleUsers({ projectId: projectScopeId });
    return {
      success: true,
      teamCandidates: users
        .filter((user) => user.isActive)
        .map((user) => ({
          id: user.id,
          fullName: user.fullName || user.email,
          email: user.email,
          designDepartmentId: user.designDepartmentId,
          designDepartmentName: user.designDepartmentName,
          coreDepartmentName: user.coreDepartmentName,
          displayDepartmentName: user.displayDepartmentName,
        })),
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not load team members for this Design task." };
  }
}

export async function fetchDrawingCoordinationDetailAction(trackerId: string): Promise<{
  success: boolean;
  auditLogs?: DrawingAuditTimelineRow[];
  fieldAuditLogs?: UnifiedDesignAuditItem[];
  revisions?: {
    id: string;
    revNo: number;
    submittedByName: string | null;
    submittedAt: string;
    changeSummary: string | null;
    isSuperseded: boolean;
    isGfc: boolean;
    files: { id: string; fileRole: string; fileName: string; fileSizeBytes: number; mimeType: string }[];
  }[];
  openComments?: { id: string; revisionId: string; commentNumber: number; category: string; severity: string; commentText: string; authorEmail: string | null; createdAt: string }[];
  generations?: { generationNo: number; taskId: string; taskCode?: string | null; scheduledFor: string | null; revNo: number; createdAt: string }[];
  error?: string;
}> {
  try {
    if (!UUID_RE.test(trackerId)) throw new Error("Invalid tracker ID.");
    const { data: tr } = await supabaseAdmin.from("drawing_coordination_tracker").select("project_id, drawing_id").eq("id", trackerId).maybeSingle();
    if (!tr) throw new Error("Tracker not found.");
    await requireDesign("any", await designScopeIdForDmacProject(tr.project_id));
    const [auditRes, genRes, revRes, fieldAuditLogs] = await Promise.all([
      supabaseAdmin
        .from("drawing_coordination_audit_logs")
        .select("*")
        .eq("tracker_id", trackerId)
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("drawing_task_generations")
        .select("generation_no, task_id, task_code, scheduled_for, rev_no, created_at")
        .eq("tracker_id", trackerId)
        .order("generation_no", { ascending: false }),
      supabaseAdmin
        .from("dmac_drawing_revisions")
        .select("id, rev_no, submitted_by_name, submitted_at, change_summary, is_superseded, is_gfc, dmac_revision_files(id, file_role, file_name, file_size_bytes, mime_type)")
        .eq("drawing_id", tr.drawing_id)
        .order("rev_no", { ascending: false }),
      fetchUnifiedDesignFieldAuditLogs({ drawingId: tr.drawing_id, trackerId, limit: 120 }),
    ]);
    if (auditRes.error) throw auditRes.error;
    if (genRes.error) throw genRes.error;

    const revIds = (revRes.data || []).map((r: any) => r.id);
    const { data: openCommentRows } = revIds.length
      ? await supabaseAdmin
          .from("dmac_drawing_comments")
          .select("id, revision_id, comment_number, category, severity, comment_text, author_email, created_at")
          .in("revision_id", revIds)
          .eq("status", "OPEN")
          .order("comment_number", { ascending: true })
      : { data: [] as any[] };

    return {
      success: true,
      auditLogs: (auditRes.data || []).map((a: any) => ({
        id: a.id,
        revNo: a.rev_no,
        taskId: a.task_id || null,
        previousStatus: a.previous_status || null,
        newStatus: a.new_status || null,
        action: a.action,
        actorEmail: a.actor_email || null,
        details: a.details || {},
        createdAt: a.created_at,
      })),
      fieldAuditLogs,
      revisions: (revRes.data || []).map((r: any) => ({
        id: r.id,
        revNo: Number(r.rev_no || 0),
        submittedByName: r.submitted_by_name || null,
        submittedAt: r.submitted_at,
        changeSummary: r.change_summary || null,
        isSuperseded: Boolean(r.is_superseded),
        isGfc: Boolean(r.is_gfc),
        files: (r.dmac_revision_files || []).map((f: any) => ({
          id: f.id,
          fileRole: f.file_role,
          fileName: f.file_name,
          fileSizeBytes: Number(f.file_size_bytes || 0),
          mimeType: f.mime_type || "application/pdf",
        })),
      })),
      openComments: (openCommentRows || []).map((c: any) => ({
        id: c.id,
        revisionId: c.revision_id,
        commentNumber: c.comment_number,
        category: c.category,
        severity: c.severity,
        commentText: c.comment_text,
        authorEmail: c.author_email || null,
        createdAt: c.created_at,
      })),
      generations: (genRes.data || []).map((g: any) => ({
        generationNo: g.generation_no,
        taskId: g.task_id,
        taskCode: g.task_code || null,
        scheduledFor: g.scheduled_for || null,
        revNo: g.rev_no,
        createdAt: g.created_at,
      })),
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to load coordination timeline." };
  }
}

/** Standalone unified field-to-field audit log loader for Drawing Register & Revision History views. */
export async function fetchDrawingFieldAuditAction(params: {
  drawingId: string;
  limit?: number;
}): Promise<{ success: boolean; logs?: UnifiedDesignAuditItem[]; error?: string }> {
  try {
    if (!UUID_RE.test(params.drawingId)) return { success: false, error: "Invalid drawing ID." };
    const { data: dr } = await supabaseAdmin.from("dmac_drawings").select("project_id").eq("id", params.drawingId).maybeSingle();
    if (!dr) return { success: false, error: "Drawing not found." };
    await requireDesign("any", await designScopeIdForDmacProject(dr.project_id));
    const logs = await fetchUnifiedDesignFieldAuditLogs({ drawingId: params.drawingId, limit: params.limit || 120 });
    return { success: true, logs };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to load field audit logs." };
  }
}

export interface LiveMatrixDrawingRow {
  drawingId: string;
  drawingNumber: string;
  referenceNumber: string | null;
  title: string;
  projectId: string;
  projectName: string;
  towerName: string | null;
  packageId: string | null;
  packageName: string;
  subPackageName: string | null;
  consultantName: string | null;
  revNo: number;
  /** Exact status from Drawing Register (design_drawings.status) — single source of truth. */
  drawingRegisterStatus: string;
  trackerId: string | null;
  coordinationStatusCode: string | null;
  coordinationStatusName: string | null;
  taskId: string | null;
  taskCode: string | null;
  taskStatusName: string | null;
  responsibleDepartmentName: string | null;
  responsibleUserName: string | null;
  nextCheckAt: string | null;
  nextCreationAt: string | null;
  slaStatusCode: string | null;
  slaStatusName: string | null;
  lastReturnReason: string | null;
  isClosed: boolean;
}

export interface LiveTenderMatrixData {
  projects: { id: string; code: string; name: string; taggedConsultants: string[]; taggedPackages: string[] }[];
  towers: { id: string; projectId: string; name: string; taggedConsultants: string[]; taggedPackages: string[] }[];
  packages: { id: string; code: string; name: string }[];
  subPackages: { id: string; disciplineId: string; disciplineName: string; packageName: string; subPackageName: string; defaultConsultant: string | null }[];
  consultants: { id: string; firmName: string; discipline: string; categories: string[]; packages: string[]; subPackages: string[]; activeProjects: string[] }[];
  drawings: LiveMatrixDrawingRow[];
  summary: {
    totalDeliverables: number;
    submitted: number;
    approved: number;
    received: number;
    underReview: number;
    returnedForRevision: number;
    completed: number;
    slaBreached: number;
  };
}

const DMAC_STATUS_TO_REGISTER: Record<string, string> = {
  NOT_SUBMITTED: "Not Submitted",
  UNDER_REVIEW: "Under Review",
  RETURNED: "Revision Requested",
  APPROVED: "Approved",
  GFC: "Approved (GFC)",
};

export async function fetchDrawingRevisionHistoryForMatrixAction(drawingId: string): Promise<{
  success: boolean;
  revisions?: {
    id: string;
    revNo: number;
    submittedByName: string;
    submittedAt: string;
    changeSummary: string | null;
    isGfc: boolean;
    files: { id: string; fileName: string; fileRole: string; fileSizeBytes: number; storageKey: string }[];
  }[];
  expectedDeliverable?: {
    id: string;
    expectedDrawingRef: string | null;
    title: string;
    plannedSubmissionDate: string | null;
    milestoneName: string | null;
    priority: string;
  } | null;
  error?: string;
}> {
  try {
    if (!UUID_RE.test(drawingId)) throw new Error("Invalid drawing ID.");
    const { data: drw } = await supabaseAdmin.from("dmac_drawings").select("project_id").eq("id", drawingId).maybeSingle();
    if (!drw) throw new Error("Drawing not found.");
    await requireDesign("any", await designScopeIdForDmacProject(drw.project_id));
    const [revRes, expRes] = await Promise.all([
      supabaseAdmin
        .from("dmac_drawing_revisions")
        .select("id, rev_no, submitted_by_name, submitted_at, change_summary, is_gfc, dmac_revision_files(id, file_name, file_role, file_size_bytes, storage_key)")
        .eq("drawing_id", drawingId)
        .order("rev_no", { ascending: false }),
      supabaseAdmin
        .from("design_expected_deliverables")
        .select("id, expected_drawing_ref, title, planned_submission_date, milestone_name, priority")
        .eq("matched_drawing_id", drawingId)
        .eq("is_deleted", false)
        .maybeSingle(),
    ]);
    if (revRes.error) throw revRes.error;
    return {
      success: true,
      revisions: (revRes.data || []).map((r: any) => ({
        id: r.id,
        revNo: r.rev_no,
        submittedByName: r.submitted_by_name || "Design",
        submittedAt: r.submitted_at,
        changeSummary: r.change_summary || null,
        isGfc: !!r.is_gfc,
        files: (r.dmac_revision_files || []).map((f: any) => ({
          id: f.id,
          fileName: f.file_name,
          fileRole: f.file_role,
          fileSizeBytes: Number(f.file_size_bytes || 0),
          storageKey: f.storage_key,
        })),
      })),
      expectedDeliverable: expRes.data
        ? {
            id: expRes.data.id,
            expectedDrawingRef: expRes.data.expected_drawing_ref || null,
            title: expRes.data.title,
            plannedSubmissionDate: expRes.data.planned_submission_date || null,
            milestoneName: expRes.data.milestone_name || null,
            priority: expRes.data.priority || "MEDIUM",
          }
        : null,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to load drawing revisions." };
  }
}

export async function fetchLiveTenderMatrixAction(): Promise<{
  success: boolean;
  data?: LiveTenderMatrixData;
  error?: string;
}> {
  try {
    const viewer = await requireDesign("any");
    const allowedDmac = await getAllowedDmacProjectIds(viewer.id);
    const [
      projRes,
      towerRes,
      pkgRes,
      subPkgRes,
      consRes,
      dmacDeptRes,
      dmacProjRes,
      dmacBldRes,
      dmacDrwRes,
      designDrwRes,
      trackerRes,
      coordStRes,
      slaStRes,
      deptRes,
      userRes,
    ] = await Promise.all([
      supabaseAdmin.from("design_projects").select("id, code, name, tagged_consultants, tagged_packages").order("name"),
      supabaseAdmin.from("design_towers").select("id, project_id, tower_name, tagged_consultants, tagged_packages").order("tower_name"),
      supabaseAdmin.from("design_packages").select("id, code, name").order("name"),
      supabaseAdmin.from("design_sub_packages").select("id, discipline_id, discipline_name, package_name, sub_package_name, default_consultant").order("package_name"),
      supabaseAdmin.from("design_consultants").select("id, firm_name, discipline, categories, packages, sub_packages, active_projects").order("firm_name"),
      supabaseAdmin.from("dmac_departments").select("id, code, name, legacy_package_id"),
      supabaseAdmin.from("dmac_projects").select("id, name, legacy_design_project_id"),
      supabaseAdmin.from("dmac_buildings").select("id, code, name"),
      fetchAllRows(() => supabaseAdmin.from("dmac_drawings").select("id, project_id, building_id, department_id, drawing_number, reference_number, title, sub_package, consultant_name, current_status, latest_rev_no, legacy_drawing_id").is("deleted_at", null).order("id")),
      fetchAllRows(() => supabaseAdmin.from("design_drawings").select("id, status, code").order("id")),
      fetchAllRows(() => supabaseAdmin.from("drawing_coordination_tracker").select("*").eq("is_deleted", false).order("id")),
      supabaseAdmin.from("drawing_coordination_statuses").select("code, name"),
      supabaseAdmin.from("drawing_sla_statuses").select("code, name"),
      supabaseAdmin.from("design_departments").select("id, name").eq("is_deleted", false),
      getDesignModuleUsers({ includeInactive: true }),
    ]);

    if (dmacDrwRes.error) throw dmacDrwRes.error;
    // Only the person's own projects reach the browser
    if (allowedDmac) {
      const allowedLegacy = new Set(
        (dmacProjRes.data || [])
          .filter((p: any) => allowedDmac.has(p.id))
          .flatMap((p: any) => [p.id, p.legacy_design_project_id].filter(Boolean))
      );
      dmacDrwRes.data = dmacDrwRes.data.filter((d: any) => allowedDmac.has(d.project_id));
      trackerRes.data = trackerRes.data.filter((t: any) => allowedDmac.has(t.project_id));
      projRes.data = (projRes.data || []).filter((p: any) => allowedLegacy.has(p.id));
      towerRes.data = (towerRes.data || []).filter((t: any) => allowedLegacy.has(t.project_id));
    }

    const dmacDeptMap = new Map((dmacDeptRes.data || []).map((d: any) => [d.id, d]));
    const dmacProjMap = new Map((dmacProjRes.data || []).map((p: any) => [p.id, p]));
    const dmacBldMap = new Map((dmacBldRes.data || []).map((b: any) => [b.id, b]));
    const designDrwById = new Map((designDrwRes.data || []).map((r: any) => [r.id, r]));
    const trackerByDrawingId = new Map((trackerRes.data || []).map((t: any) => [t.drawing_id, t]));
    const coordStMap = new Map((coordStRes.data || []).map((s: any) => [s.code, s.name]));
    const slaStMap = new Map((slaStRes.data || []).map((s: any) => [s.code, s.name]));
    const deptMap = new Map((deptRes.data || []).map((d: any) => [d.id, d.name]));
    const userMap = new Map(userRes.map((u) => [u.id, u.fullName || u.email]));

    const drawings: LiveMatrixDrawingRow[] = (dmacDrwRes.data || []).map((dr: any) => {
      const dp = dmacProjMap.get(dr.project_id);
      const dd = dmacDeptMap.get(dr.department_id);
      const db = dmacBldMap.get(dr.building_id);
      const refId = dr.legacy_drawing_id || dr.id;
      const legacyRow = designDrwById.get(refId);
      const tr = trackerByDrawingId.get(dr.id);

      // Single source of truth: exact Drawing Register status
      const drawingRegisterStatus =
        legacyRow?.status || DMAC_STATUS_TO_REGISTER[dr.current_status] || dr.current_status;

      return {
        drawingId: dr.id,
        drawingNumber: dr.drawing_number,
        referenceNumber: dr.reference_number || null,
        title: dr.title,
        projectId: dp?.legacy_design_project_id || dr.project_id,
        projectName: dp?.name || "—",
        towerName: db && db.code !== "GEN" ? db.name : null,
        packageId: dd?.legacy_package_id || dr.department_id,
        packageName: dd?.name || "—",
        subPackageName: dr.sub_package || null,
        consultantName: dr.consultant_name || null,
        revNo: dr.latest_rev_no ?? 0,
        drawingRegisterStatus,
        trackerId: tr?.id || null,
        coordinationStatusCode: tr?.coordination_status_code || null,
        coordinationStatusName: tr?.coordination_status_code
          ? coordStMap.get(tr.coordination_status_code) || tr.coordination_status_code
          : null,
        taskId: tr?.active_task_id || tr?.id || null,
        taskCode: tr?.task_code || null,
        taskStatusName: tr?.coordination_status_code
          ? coordStMap.get(tr.coordination_status_code) || tr.coordination_status_code
          : null,
        responsibleDepartmentName: tr?.current_responsible_department_id
          ? deptMap.get(tr.current_responsible_department_id) || null
          : null,
        responsibleUserName: tr?.current_responsible_user_id
          ? userMap.get(tr.current_responsible_user_id) || null
          : null,
        nextCheckAt: tr?.next_check_at || null,
        nextCreationAt: tr?.next_creation_at || null,
        slaStatusCode: tr?.sla_status_code || null,
        slaStatusName: tr?.sla_status_code ? slaStMap.get(tr.sla_status_code) || tr.sla_status_code : null,
        lastReturnReason: tr?.last_return_reason || null,
        isClosed: !!tr?.is_closed,
        slaPaused: !!tr?.sla_paused,
      };
    });

    const summary = {
      totalDeliverables: drawings.length,
      submitted: drawings.filter((d) => d.drawingRegisterStatus !== "Not Submitted").length,
      approved: drawings.filter(
        (d) =>
          d.drawingRegisterStatus === "Approved" ||
          d.drawingRegisterStatus === "Approved (GFC)" ||
          d.drawingRegisterStatus === "Site Handed Over"
      ).length,
      received: drawings.filter(
        (d) =>
          d.coordinationStatusCode === "DRAWING_RECEIVED" ||
          d.coordinationStatusCode === "DESIGN_RECEIVED"
      ).length,
      underReview: drawings.filter(
        (d) =>
          d.drawingRegisterStatus === "Under Review" ||
          d.coordinationStatusCode === "UNDER_REVIEW"
      ).length,
      returnedForRevision: drawings.filter(
        (d) =>
          d.drawingRegisterStatus === "Revision Requested" ||
          d.coordinationStatusCode === "RETURNED_FOR_REVISION"
      ).length,
      completed: drawings.filter(
        (d) =>
          d.isClosed ||
          d.coordinationStatusCode === "DRAWING_COORDINATION_COMPLETED" ||
          d.coordinationStatusCode === "CLOSED"
      ).length,
      slaBreached: drawings.filter((d) => d.slaStatusCode === "SLA_BREACHED" && !d.isClosed && !(d as any).slaPaused).length,
    };

    return {
      success: true,
      data: {
        projects: (projRes.data || []).map((p: any) => ({
          id: p.id,
          code: p.code,
          name: p.name,
          taggedConsultants: p.tagged_consultants || [],
          taggedPackages: p.tagged_packages || [],
        })),
        towers: (towerRes.data || []).map((t: any) => ({
          id: t.id,
          projectId: t.project_id,
          name: t.tower_name,
          taggedConsultants: t.tagged_consultants || [],
          taggedPackages: t.tagged_packages || [],
        })),
        packages: (pkgRes.data || []).map((p: any) => ({ id: p.id, code: p.code, name: p.name })),
        subPackages: (subPkgRes.data || []).map((sp: any) => ({
          id: sp.id,
          disciplineId: sp.discipline_id,
          disciplineName: sp.discipline_name,
          packageName: sp.package_name,
          subPackageName: sp.sub_package_name || sp.package_name,
          defaultConsultant: sp.default_consultant || null,
        })),
        consultants: (consRes.data || []).map((c: any) => ({
          id: c.id,
          firmName: c.firm_name,
          discipline: c.discipline || "",
          categories: c.categories || [],
          packages: c.packages || [],
          subPackages: c.sub_packages || [],
          activeProjects: c.active_projects || [],
        })),
        drawings,
        summary,
      },
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to load live Tender Design Matrix." };
  }
}
