import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { hasPermission } from "@/lib/permissions";
import { getTaskExtensionPolicy } from "@/lib/actions/task-governance";
import { isUserWorkspaceOrAncestorLeader } from "@/lib/tasks/workspace-leader";
import { resolveExtensionApprovalTier } from "@/lib/tasks/extension-policy";
import { pickApproverForTier, resolveUserReportingChain } from "@/lib/tasks/reporting-hierarchy";
import { computeDateExtensionPayload, diffDaysCalendar, isValidYmd } from "@/lib/utils/date-extension";
import { todayIST, toISTDateString, toISTNoonTimestamp } from "@/lib/utils/date-utils";
import { formatExtDate, type ExtensionEntityType } from "@/lib/tasks/extension-approvals-shared";

export interface SubmitExtensionRoutingParams {
  entityType: ExtensionEntityType;
  entityId: string;
  entityCode: string;
  entityTitle: string;
  userId: string;
  isSuperAdmin: boolean;
  workspaceId?: string | null;
  departmentId?: string | null;
  currentEndDate: string | null;
  originalEndDate: string | null;
  requestedEndDate: string;
  addedDays: number;
  reason?: string | null;
  actorName: string;
}

export type SubmitExtensionRoutingResult =
  | { handled: false }
  | { handled: true; error: string }
  | {
      handled: true;
      pendingApproval: true;
      tier: "TL" | "MANAGER";
      approverName: string;
      request: any;
    };

function moduleNotificationBucket(entityType: ExtensionEntityType): {
  entityType: string;
  module: string;
  redirectUrl: string;
  queueUrl: string;
  label: string;
} {
  if (entityType === "TICKET") {
    return {
      entityType: "tickets",
      module: "tickets",
      redirectUrl: `/tickets`,
      queueUrl: `/tickets/approvals`,
      label: "Ticket",
    };
  }
  if (entityType === "REQUIREMENT") {
    return {
      entityType: "requirements",
      module: "requirements",
      redirectUrl: `/requirements`,
      queueUrl: `/requirements/approvals?tab=extensions`,
      label: "Requirement",
    };
  }
  return {
    entityType: "tasks",
    module: "workspaces",
    redirectUrl: `/tasks`,
    queueUrl: `/workspaces/approvals`,
    label: "Task",
  };
}

/**
 * Evaluates due-date extension policy & reporting hierarchy for Tasks, Tickets, and Requirements.
 * When approval is required, records a Pending request, writes module audit/activity logs,
 * notifies the routed approver pointing to `/approvals/extensions`, and holds the entity due date unchanged.
 */
export async function maybeRouteExtensionForApproval(
  params: SubmitExtensionRoutingParams
): Promise<SubmitExtensionRoutingResult> {
  const policy = await getTaskExtensionPolicy();
  const tier = resolveExtensionApprovalTier(params.addedDays, policy);

  if (tier === "SELF" || (params.isSuperAdmin && policy.super_admin_can_direct_extend)) {
    return { handled: false };
  }

  const chain = await resolveUserReportingChain(
    params.userId,
    params.workspaceId ?? null,
    params.departmentId ?? null
  );
  const routed = pickApproverForTier(tier, chain, params.userId);

  if (!routed.requiresApproval) {
    return { handled: false };
  }

  if (!routed.approver) {
    if (tier === "MANAGER" && chain.reportingLevel === "L1") {
      return {
        handled: true,
        error: "No Reporting Manager (TL) or Level 2 Manager is configured in User Master to approve this extension.",
      };
    }
    return { handled: false };
  }

  const approverId = routed.approver.id;
  const approverName = routed.approver.full_name || (tier === "MANAGER" ? "Manager" : "TL");
  const cleanReason = params.reason?.trim() || null;
  const nowIso = new Date().toISOString();

  await supabaseAdmin
    .from("task_due_extension_requests")
    .update({ status: "Cancelled", updated_at: nowIso })
    .eq("entity_type", params.entityType)
    .eq("entity_id", params.entityId)
    .eq("status", "Pending");

  const { data: reqRow, error: reqErr } = await supabaseAdmin
    .from("task_due_extension_requests")
    .insert({
      task_id: params.entityType === "TASK" ? params.entityId : null,
      entity_type: params.entityType,
      entity_id: params.entityId,
      requested_by: params.userId,
      original_end_date: params.originalEndDate,
      current_end_date: params.currentEndDate,
      requested_end_date: params.requestedEndDate,
      extension_days: Math.max(1, params.addedDays),
      reason: cleanReason,
      approval_tier: tier,
      approver_id: approverId,
      status: "Pending",
    })
    .select()
    .single();

  if (reqErr || !reqRow) {
    return { handled: true, error: reqErr?.message || "Failed to submit extension approval request." };
  }

  const meta = moduleNotificationBucket(params.entityType);
  const displayTarget = `${params.entityCode ? `${params.entityCode} · ` : ""}${params.entityTitle}`;

  const logWrites: Promise<unknown>[] = [
    Promise.resolve(
      supabaseAdmin.from("notification_queue").insert({
        entity_type: meta.entityType,
        entity_id: params.entityId,
        module: meta.module,
        action_type: "DATE_EXTENSION_REQUESTED",
        actor: params.actorName,
        target_user_id: approverId,
        payload: {
          message: `${params.actorName} (${chain.reportingLevel}) requested +${params.addedDays}d ${meta.label.toLowerCase()} due-date extension (${tier} approval) on ${displayTarget} -> ${formatExtDate(params.requestedEndDate)}`,
          entity_type: params.entityType,
          entity_id: params.entityId,
          request_id: reqRow.id,
        },
        redirect_url: meta.queueUrl,
        priority_level: "HIGH",
        is_read: false,
      })
    ),
  ];

  if (params.entityType === "TASK") {
    logWrites.push(
      Promise.resolve(
        supabaseAdmin.from("task_activity_logs").insert({
          task_id: params.entityId,
          actor_id: params.userId,
          action: "DATE_EXTENSION_REQUESTED",
          old_state: { end_date: params.currentEndDate },
          new_state: {
            request_id: reqRow.id,
            requested_end_date: params.requestedEndDate,
            extension_days: params.addedDays,
            tier,
            reporting_level: chain.reportingLevel,
            approver_id: approverId,
            approver_name: approverName,
            reason: cleanReason,
          },
        })
      )
    );
  } else if (params.entityType === "TICKET") {
    const auditPayload = {
      request_id: reqRow.id,
      requested_end_date: params.requestedEndDate,
      extension_days: params.addedDays,
      tier,
      approver_id: approverId,
      approver_name: approverName,
      reason: cleanReason,
    };
    logWrites.push(
      Promise.resolve(
        supabaseAdmin.from("ticket_activity_stream").insert({
          ticket_id: params.entityId,
          actor: params.userId,
          action: `Due-date extension requested -> ${formatExtDate(params.requestedEndDate)} (+${params.addedDays}d, awaiting ${approverName})`,
          event_type: "DATE_EXTENSION_REQUESTED",
          before_values: { due_date: params.currentEndDate },
          after_values: auditPayload,
          created_at: nowIso,
        })
      ),
      Promise.resolve(
        supabaseAdmin.from("activity_events").insert({
          module_type: "TICKET",
          record_id: params.entityId,
          event_type: "DATE_EXTENSION_REQUESTED",
          old_value: { due_date: params.currentEndDate },
          new_value: auditPayload,
          performed_by: params.userId,
          performed_at: nowIso,
        })
      )
    );
  } else if (params.entityType === "REQUIREMENT") {
    const auditPayload = {
      request_id: reqRow.id,
      requested_end_date: params.requestedEndDate,
      extension_days: params.addedDays,
      tier,
      approver_id: approverId,
      approver_name: approverName,
      reason: cleanReason,
    };
    logWrites.push(
      Promise.resolve(
        supabaseAdmin.from("requirement_audit_logs").insert({
          requirement_id: params.entityId,
          actor_id: params.userId,
          operation: "DATE_EXTENSION_REQUESTED",
          before_values: { due_date: params.currentEndDate },
          after_values: auditPayload,
        })
      ),
      Promise.resolve(
        supabaseAdmin.from("activity_events").insert({
          module_type: "REQUIREMENT",
          record_id: params.entityId,
          event_type: "DATE_EXTENSION_REQUESTED",
          old_value: { due_date: params.currentEndDate },
          new_value: auditPayload,
          performed_by: params.userId,
          performed_at: nowIso,
        })
      )
    );
  }

  await Promise.all(logWrites).catch((err) => {
    console.error("[maybeRouteExtensionForApproval] Non-fatal log/notify error:", err);
  });

  revalidatePath("/approvals");
  revalidatePath(meta.queueUrl.split("?")[0]);
  revalidatePath(`${meta.redirectUrl}/${params.entityId}`);
  if (params.entityType === "TASK") {
    revalidatePath("/workspaces/tasks");
  }

  return {
    handled: true,
    pendingApproval: true,
    tier,
    approverName,
    request: {
      ...reqRow,
      requester_name: params.actorName,
      approver_name: approverName,
    },
  };
}

/**
 * Processes an Approved or Rejected decision for a TASK, TICKET, or REQUIREMENT extension request.
 * Supports an optional approver date override (`approvedEndDate`); when changed from `requested_end_date`,
 * applies the approver's chosen date to the entity and flags `date_modified_by_approver = true`.
 */
export async function decideTaskTicketRequirementExtension(params: {
  userId: string;
  requestId: string;
  decision: "Approved" | "Rejected";
  decisionNote?: string;
  approvedEndDate?: string | null;
}): Promise<{ success?: boolean; error?: string; entity?: any; request?: any }> {
  const { data: reqRow, error: reqErr } = await supabaseAdmin
    .from("task_due_extension_requests")
    .select("*")
    .eq("id", params.requestId)
    .maybeSingle();

  if (reqErr || !reqRow) return { error: "Extension request not found." };
  if (reqRow.status !== "Pending") {
    return { error: `This extension request was already ${String(reqRow.status).toLowerCase()}.` };
  }

  const entityType = (String(reqRow.entity_type || "TASK").toUpperCase() as ExtensionEntityType);
  const entityId = String(reqRow.entity_id || reqRow.task_id || "");
  if (!entityId) return { error: "Extension target record is missing." };

  const managePerm =
    entityType === "TICKET"
      ? "TICKETS_MANAGE"
      : entityType === "REQUIREMENT"
        ? "REQUIREMENTS_MANAGE"
        : "TASKS_MANAGE";
  const [isSA, isModuleManage] = await Promise.all([
    hasPermission(params.userId, "SUPER_ADMIN"),
    hasPermission(params.userId, managePerm),
  ]);
  const isAdmin = isSA || isModuleManage;

  let isRequesterManager = false;
  if (reqRow.requested_by) {
    const { data: rqUser } = await supabaseAdmin
      .from("user_master")
      .select("manager_id, level2_manager_id, level3_manager_id")
      .eq("id", reqRow.requested_by)
      .maybeSingle();
    isRequesterManager =
      rqUser?.manager_id === params.userId ||
      (rqUser as any)?.level2_manager_id === params.userId ||
      (rqUser as any)?.level3_manager_id === params.userId;
  }

  let entityCode = "";
  let entityTitle = "";
  let entityRedirectUrl = `/${entityType === "TICKET" ? "tickets" : entityType === "REQUIREMENT" ? "requirements" : "tasks"}/${entityId}`;
  let workspaceId: string | null = null;
  let currentStart: string | null = null;
  let currentEnd: string | null = null;
  let origStart: string | null = null;
  let origEnd: string | null = null;
  let extCount = 0;

  if (entityType === "TASK") {
    const { data: task } = await supabaseAdmin
      .from("tasks")
      .select("id, subject, task_code, workspace_id, start_date, end_date, original_start_date, original_end_date, extension_count")
      .eq("id", entityId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!task) return { error: "Task not found." };
    entityCode = task.task_code || "";
    entityTitle = task.subject || "Task";
    workspaceId = task.workspace_id || null;
    currentStart = toISTDateString(task.start_date);
    currentEnd = toISTDateString(task.end_date);
    origStart = toISTDateString((task as any).original_start_date);
    origEnd = toISTDateString((task as any).original_end_date);
    extCount = Number((task as any).extension_count || 0);
  } else if (entityType === "TICKET") {
    const { data: ticket } = await supabaseAdmin
      .from("tickets")
      .select("id, code, title, created_at, due_date, original_start_date, original_end_date, extension_count")
      .eq("id", entityId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!ticket) return { error: "Ticket not found." };
    entityCode = ticket.code || "";
    entityTitle = ticket.title || "Ticket";
    currentStart = toISTDateString(ticket.created_at);
    currentEnd = toISTDateString(ticket.due_date);
    origStart = toISTDateString((ticket as any).original_start_date);
    origEnd = toISTDateString((ticket as any).original_end_date);
    extCount = Number((ticket as any).extension_count || 0);
  } else {
    const { data: req } = await supabaseAdmin
      .from("requirements")
      .select("id, code, title, start_date, due_date, expected_completion_date, original_start_date, original_end_date, extension_count")
      .eq("id", entityId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!req) return { error: "Requirement not found." };
    entityCode = req.code || "";
    entityTitle = req.title || "Requirement";
    currentStart = toISTDateString(req.start_date);
    currentEnd = toISTDateString(req.due_date || req.expected_completion_date);
    origStart = toISTDateString((req as any).original_start_date);
    origEnd = toISTDateString((req as any).original_end_date);
    extCount = Number((req as any).extension_count || 0);
  }

  const isWsLeader = workspaceId ? await isUserWorkspaceOrAncestorLeader(params.userId, workspaceId) : false;
  const canDecide =
    isAdmin ||
    reqRow.approver_id === params.userId ||
    (reqRow.approval_tier === "TL" && isRequesterManager) ||
    isWsLeader;

  if (!canDecide) {
    return { error: "Only the assigned TL/Manager approver or Super Admin can decide this request." };
  }

  const nowIso = new Date().toISOString();
  const cleanNote = params.decisionNote?.trim() || null;
  const { data: actorRow } = await supabaseAdmin
    .from("user_master")
    .select("full_name")
    .eq("id", params.userId)
    .maybeSingle();
  const actorName = actorRow?.full_name || "Approver";

  const requestedEndStr = toISTDateString(reqRow.requested_end_date) || String(reqRow.requested_end_date);
  let approvedEndStr: string | null = null;
  let dateModifiedByApprover = false;
  let updatedEntity: any = null;

  if (params.decision === "Approved") {
    const overrideRaw = typeof params.approvedEndDate === "string" ? params.approvedEndDate.trim() : "";
    if (overrideRaw && !isValidYmd(overrideRaw)) {
      return { error: "Please select a valid approval due date." };
    }
    const targetEnd = overrideRaw || requestedEndStr;
    const ext = computeDateExtensionPayload({
      todayStr: todayIST(),
      newExtendedEndDate: targetEnd,
      currentStartDate: currentStart,
      currentEndDate: currentEnd,
      existingOriginalStart: origStart,
      existingOriginalEnd: origEnd,
      existingExtensionCount: extCount,
    });
    if ("error" in ext) return { error: ext.error };

    approvedEndStr = ext.extended_end_date;
    dateModifiedByApprover = approvedEndStr !== requestedEndStr;

    if (entityType === "TASK") {
      const { data: upd, error: updErr } = await supabaseAdmin
        .from("tasks")
        .update({
          end_date: ext.extended_end_date,
          original_start_date: ext.original_start_date,
          original_end_date: ext.original_end_date,
          extended_start_date: ext.extended_start_date,
          extended_end_date: ext.extended_end_date,
          extended_days: ext.extended_days,
          extension_count: ext.extension_count,
          last_extended_at: nowIso,
          last_extended_by: reqRow.requested_by,
          updated_at: nowIso,
        })
        .eq("id", entityId)
        .select()
        .single();
      if (updErr || !upd) return { error: updErr?.message || "Failed to apply task due-date extension." };
      updatedEntity = { ...upd, last_extended_by_name: actorName };
      try {
        await supabaseAdmin
          .from("ticket_sla_trackers")
          .update({ resolution_breached: false, escalation_triggered: false, updated_at: nowIso })
          .eq("task_id", entityId);
      } catch {}
    } else if (entityType === "TICKET") {
      const newDueTs = toISTNoonTimestamp(ext.extended_end_date);
      const { data: upd, error: updErr } = await supabaseAdmin
        .from("tickets")
        .update({
          due_date: newDueTs,
          original_start_date: ext.original_start_date,
          original_end_date: ext.original_end_date,
          extended_start_date: ext.extended_start_date,
          extended_end_date: ext.extended_end_date,
          extended_days: ext.extended_days,
          extension_count: ext.extension_count,
          last_extended_at: nowIso,
          last_extended_by: reqRow.requested_by,
          updated_at: nowIso,
        })
        .eq("id", entityId)
        .select("*")
        .single();
      if (updErr || !upd) return { error: updErr?.message || "Failed to apply ticket due-date extension." };
      updatedEntity = { ...upd, last_extended_by_name: actorName };
      try {
        await supabaseAdmin
          .from("ticket_sla_trackers")
          .update({ resolution_breached: false, escalation_triggered: false, updated_at: nowIso })
          .eq("ticket_id", entityId);
      } catch {}
    } else {
      const todayStr = todayIST();
      const newDueTs = toISTNoonTimestamp(ext.extended_end_date);
      const remainingDays = Math.max(0, diffDaysCalendar(todayStr, ext.extended_end_date));
      const { data: upd, error: updErr } = await supabaseAdmin
        .from("requirements")
        .update({
          due_date: newDueTs,
          expected_completion_date: newDueTs,
          original_start_date: ext.original_start_date,
          original_end_date: ext.original_end_date,
          extended_start_date: ext.extended_start_date,
          extended_end_date: ext.extended_end_date,
          extended_days: ext.extended_days,
          extension_count: ext.extension_count,
          last_extended_at: nowIso,
          last_extended_by: reqRow.requested_by,
          tat_status: "On Time",
          overdue_days: 0,
          remaining_days: remainingDays,
          updated_at: nowIso,
        })
        .eq("id", entityId)
        .select("*")
        .single();
      if (updErr || !upd) return { error: updErr?.message || "Failed to apply requirement due-date extension." };
      updatedEntity = { ...upd, last_extended_by_name: actorName };
      try {
        await supabaseAdmin
          .from("ticket_sla_trackers")
          .update({ resolution_breached: false, escalation_triggered: false, updated_at: nowIso })
          .eq("requirement_id", entityId);
      } catch {}
    }
  }

  const { data: updatedReq, error: decErr } = await supabaseAdmin
    .from("task_due_extension_requests")
    .update({
      status: params.decision,
      approved_end_date: approvedEndStr,
      date_modified_by_approver: dateModifiedByApprover,
      decision_note: cleanNote,
      decided_by: params.userId,
      decided_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", reqRow.id)
    .select()
    .single();

  if (decErr) return { error: decErr.message };

  const meta = moduleNotificationBucket(entityType);
  const labelTitle = entityCode ? `${entityCode} (${entityTitle})` : entityTitle;
  const notifyMessage =
    params.decision === "Approved"
      ? dateModifiedByApprover
        ? `${actorName} revised & approved your due-date extension on ${labelTitle}: ${formatExtDate(approvedEndStr)} (changed from requested ${formatExtDate(requestedEndStr)}).`
        : `${actorName} approved your due-date extension on ${labelTitle} until ${formatExtDate(approvedEndStr)}.`
      : `${actorName} rejected your due-date extension request on ${labelTitle}${cleanNote ? `: "${cleanNote}"` : "."}`;

  const sideWrites: Promise<unknown>[] = [
    Promise.resolve(
      supabaseAdmin.from("notification_queue").insert({
        entity_type: meta.entityType,
        entity_id: entityId,
        module: meta.module,
        action_type: params.decision === "Approved" ? "DATE_EXTENSION_APPROVED" : "DATE_EXTENSION_REJECTED",
        actor: actorName,
        target_user_id: reqRow.requested_by,
        payload: {
          message: notifyMessage,
          entity_type: entityType,
          entity_id: entityId,
          requested_end_date: requestedEndStr,
          approved_end_date: approvedEndStr,
          date_modified_by_approver: dateModifiedByApprover,
          decision_note: cleanNote,
        },
        redirect_url: entityRedirectUrl,
        priority_level: dateModifiedByApprover ? "HIGH" : "MEDIUM",
        is_read: false,
      })
    ),
  ];

  const prevDisp = formatExtDate(currentEnd || origEnd);
  const finalDisp = formatExtDate(approvedEndStr || requestedEndStr);
  const reqDisp = formatExtDate(requestedEndStr);

  if (entityType === "TASK") {
    sideWrites.push(
      Promise.resolve(
        supabaseAdmin.from("task_activity_logs").insert({
          task_id: entityId,
          actor_id: params.userId,
          action: params.decision === "Approved" ? "DATE_EXTENDED" : "DATE_EXTENSION_REJECTED",
          old_state: { end_date: currentEnd },
          new_state: {
            requested_end_date: requestedEndStr,
            to_end_date: approvedEndStr || requestedEndStr,
            date_modified_by_approver: dateModifiedByApprover,
            decision: params.decision,
            approved_by_name: actorName,
            reason: cleanNote || reqRow.reason,
          },
        })
      )
    );
  } else if (entityType === "TICKET") {
    const diffs = [
      {
        field: "Due Date",
        field_key: "due_date",
        old_value: prevDisp,
        new_value: dateModifiedByApprover
          ? `${finalDisp} (approver revised from ${reqDisp})`
          : finalDisp,
      },
    ];
    const op = params.decision === "Approved" ? "DATE_EXTENDED" : "DATE_EXTENSION_REJECTED";
    const summary =
      params.decision === "Approved"
        ? `Due Date extended (${actorName}): ${prevDisp} -> ${finalDisp}${dateModifiedByApprover ? ` [revised from ${reqDisp}]` : ""}`
        : `Due-date extension rejected by ${actorName}`;
    const afterVal = {
      diffs,
      actor_name: actorName,
      requested_end_date: requestedEndStr,
      approved_end_date: approvedEndStr,
      date_modified_by_approver: dateModifiedByApprover,
      remark: cleanNote || reqRow.reason,
    };
    sideWrites.push(
      Promise.resolve(
        supabaseAdmin.from("ticket_activity_stream").insert({
          ticket_id: entityId,
          actor: params.userId,
          action: summary,
          event_type: op,
          before_values: { due_date: currentEnd },
          after_values: afterVal,
          created_at: nowIso,
        })
      ),
      Promise.resolve(
        supabaseAdmin.from("ticket_audit_logs").insert({
          ticket_id: entityId,
          actor_id: params.userId,
          operation: op,
          before_values: { due_date: currentEnd },
          after_values: afterVal,
          created_at: nowIso,
        })
      ),
      Promise.resolve(
        supabaseAdmin.from("activity_events").insert({
          module_type: "TICKET",
          record_id: entityId,
          event_type: op,
          old_value: { due_date: currentEnd },
          new_value: afterVal,
          performed_by: params.userId,
          performed_at: nowIso,
        })
      )
    );
  } else {
    const op = params.decision === "Approved" ? "DATE_EXTENDED" : "DATE_EXTENSION_REJECTED";
    const afterVal = {
      field_name: "Due Date",
      requested_end_date: requestedEndStr,
      approved_end_date: approvedEndStr,
      date_modified_by_approver: dateModifiedByApprover,
      approved_by_name: actorName,
      reason: cleanNote || reqRow.reason,
      message:
        params.decision === "Approved"
          ? `Due date extended to ${finalDisp}${dateModifiedByApprover ? ` (approver revised from ${reqDisp})` : ""}.`
          : `Due-date extension rejected by ${actorName}.`,
    };
    sideWrites.push(
      Promise.resolve(
        supabaseAdmin.from("requirement_audit_logs").insert({
          requirement_id: entityId,
          actor_id: params.userId,
          operation: op,
          before_values: { due_date: currentEnd },
          after_values: afterVal,
        })
      ),
      Promise.resolve(
        supabaseAdmin.from("activity_events").insert({
          module_type: "REQUIREMENT",
          record_id: entityId,
          event_type: op,
          old_value: { due_date: currentEnd },
          new_value: afterVal,
          performed_by: params.userId,
          performed_at: nowIso,
        })
      )
    );
  }

  await Promise.all(sideWrites).catch((err) => {
    console.error("[decideTaskTicketRequirementExtension] Non-fatal log/notify error:", err);
  });

  revalidatePath(entityRedirectUrl);
  revalidatePath("/approvals");
  revalidatePath(meta.queueUrl.split("?")[0]);
  if (entityType === "TASK") {
    revalidatePath("/workspaces/tasks");
    revalidatePath("/workspaces");
  } else if (entityType === "TICKET") {
    revalidatePath("/tickets");
    revalidatePath("/tickets/reports");
    revalidatePath("/sla");
  } else {
    revalidatePath("/requirements");
    revalidatePath("/requirements/reports");
    revalidatePath("/sla");
  }

  return { success: true, entity: updatedEntity, request: updatedReq };
}
