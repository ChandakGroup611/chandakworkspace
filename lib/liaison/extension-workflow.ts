/**
 * Server-side boundary approval workflow helper for Liaison Milestones & Stages.
 * Enforces tiered day thresholds (e.g. <=2d self, 3-10d Manager, >10d Management)
 * AND active custom DUE_DATE_EXTENSION approval workflows configured in Settings.
 */

import { supabaseAdmin } from "@/lib/supabase/service_role";
import { readExtendedSettingsRaw, resolveWorkflowAndSteps } from "@/lib/actions/liaison-daily";
import { assignStepApprovers } from "@/lib/liaison/approval-chain";
import { milestonePhase, milestoneWaitingError } from "@/lib/liaison/milestone-metrics";
import { formatTenantDate } from "@/lib/utils/date-utils";

export interface StageBoundaryRequestParams {
  actorUserId: string;
  actorName: string;
  projectId: string;
  caseId: string;
  caseNo: string;
  caseTitle: string;
  stageId: string;
  stageSeq: number;
  stageName: string;
  previousStart: string | null;
  previousEnd: string | null;
  previousDurationDays: number | null;
  requestedStart: string;
  requestedEnd: string;
  requestedDurationDays: number | null;
  milestoneStart: string;
  milestoneEnd: string;
  deltaDays: number;
  boundaryType: "start" | "end" | "both";
  reason: string;
}

export async function processStageBoundaryGovernance(
  params: StageBoundaryRequestParams
): Promise<
  | { mode: "DIRECT" }
  | { mode: "PENDING_APPROVAL"; requestId: string; requestNo: string; tierLabel: string }
  | { error: string }
> {
  // Before the first approval everything can change without approval; while it waits nothing can.
  const { data: kase } = await supabaseAdmin.from("liaison_cases").select("approval_status").eq("id", params.caseId).maybeSingle();
  const phase = milestonePhase(kase?.approval_status);
  if (phase === "open") return { mode: "DIRECT" };
  if (phase === "waiting") return { error: milestoneWaitingError(params.caseNo) };

  const settings = await readExtendedSettingsRaw();
  const { workflowId, steps: levelSteps, autoApproved, governance } = await resolveWorkflowAndSteps(
    "DUE_DATE_EXTENSION",
    params.projectId,
    { deltaDays: params.deltaDays, settings }
  );

  if (autoApproved) {
    return { mode: "DIRECT" };
  }

  // Cancel any stale pending request for the exact same stage before filing the updated one
  await supabaseAdmin
    .from("liaison_approval_requests")
    .update({ status: "Cancelled", updated_at: new Date().toISOString() })
    .eq("stage_id", params.stageId)
    .eq("request_type", "DUE_DATE_EXTENSION")
    .eq("status", "Pending");

  const steps = await assignStepApprovers(levelSteps, params.projectId, params.actorUserId, "DUE_DATE_EXTENSION");
  const firstApprover = steps[0].approver_id;

  const summaryDates = `${formatTenantDate(params.requestedStart)} → ${formatTenantDate(params.requestedEnd)}`;
  const { data: reqRow, error: reqErr } = await supabaseAdmin
    .from("liaison_approval_requests")
    .insert({
      request_type: "DUE_DATE_EXTENSION",
      workflow_id: workflowId,
      project_id: params.projectId,
      case_id: params.caseId,
      stage_id: params.stageId,
      requester_id: params.actorUserId,
      title: `${params.caseNo} · Stage ${params.stageSeq} (${params.stageName})`,
      reason: params.reason || `${governance?.reasonSummary || "Milestone boundary extension"} (${summaryDates})`,
      payload_json: {
        kind: "STAGE_BOUNDARY_EXTENSION",
        case_id: params.caseId,
        case_no: params.caseNo,
        case_title: params.caseTitle,
        stage_id: params.stageId,
        stage_seq: params.stageSeq,
        stage_name: params.stageName,
        boundary_type: params.boundaryType,
        delta_days: params.deltaDays,
        tier: governance?.tier || "MANAGER",
        milestone_start: params.milestoneStart,
        milestone_end: params.milestoneEnd,
        previous_start: params.previousStart,
        previous_end: params.previousEnd,
        previous_duration_days: params.previousDurationDays,
        requested_start: params.requestedStart,
        requested_end: params.requestedEnd,
        requested_duration_days: params.requestedDurationDays,
      },
      current_step_seq: 1,
      total_steps: steps.length,
      current_approver_id: firstApprover,
      status: "Pending",
    })
    .select("id, request_no")
    .single();

  if (reqErr || !reqRow) {
    return { error: reqErr?.message || "Could not create boundary extension approval request." };
  }

  const stepLogs = steps.map((st, i) => ({
    request_id: reqRow.id,
    step_seq: st.seq,
    step_label: st.step_label,
    approver_type: st.approver_type,
    approver_id: st.approver_id,
    decision: i === 0 ? "Pending" : "Waiting",
  }));
  await supabaseAdmin.from("liaison_approval_step_logs").insert(stepLogs);

  // Mark pending snapshot on stage so UI shows pending approval state without overwriting Milestone bounds
  await supabaseAdmin
    .from("liaison_case_stages")
    .update({
      pending_boundary_dates: {
        request_id: reqRow.id,
        request_no: reqRow.request_no,
        tier: governance?.tier || "MANAGER",
        boundary_type: params.boundaryType,
        delta_days: params.deltaDays,
        previous_start: params.previousStart,
        previous_end: params.previousEnd,
        previous_duration_days: params.previousDurationDays,
        requested_start: params.requestedStart,
        requested_end: params.requestedEnd,
        requested_duration_days: params.requestedDurationDays,
        requested_at: new Date().toISOString(),
        requester_name: params.actorName,
      },
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.stageId);

  if (firstApprover) {
    try {
      const { dispatchNotification } = await import("@/lib/actions/notifications");
      await dispatchNotification(
        firstApprover,
        `Milestone boundary extension: ${params.caseNo}`,
        `${params.actorName} moved Stage ${params.stageSeq} "${params.stageName}" to ${summaryDates} (+${params.deltaDays}d beyond milestone bounds). Approve in Approvals.`,
        `/liaison/approvals?filter=DUE_DATE_EXTENSION`,
        "LIAISON",
        "LIAISON_EXTENSION_REQUESTED",
        { _disableEmail: false }
      );
    } catch (notifyErr) {
      console.warn("[Liaison Extension] Notification dispatch failed:", notifyErr);
    }
  }

  return {
    mode: "PENDING_APPROVAL",
    requestId: String(reqRow.id),
    requestNo: String(reqRow.request_no),
    tierLabel: steps[0]?.step_label || "Liaison manager",
  };
}
