import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getModuleScopedUsers } from "@/lib/permissions/module-users";
import { canLiaison, type LiaisonPermission } from "@/lib/permissions/modules/liaison";
import { mergeSameApprover, pickApprovalLevels, type ApprovalLevels } from "@/lib/liaison/approval-levels";
import type { WorkflowApproverType, WorkflowTriggerType } from "@/lib/liaison/constants";
import { getRequesterManagerChain } from "@/lib/liaison/milestone-versions";

/** Any one of these ticks lets a person approve this kind of request. */
export const APPROVE_TICKS: Record<WorkflowTriggerType | "MILESTONE", LiaisonPermission[]> = {
  MILESTONE: ["LIAISON_APPROVE", "LIAISON_STAGE_APPROVE"],
  DUE_DATE_EXTENSION: ["LIAISON_EXTENSION_APPROVE"],
  DAILY_SIGNOFF: ["LIAISON_DAILY_TRACKER_APPROVE"],
  // Answering a call for help approves nothing, so the Approvals page is enough.
  ESCALATION: ["LIAISON_APPROVALS_VIEW"],
};

/** An approver needs the tick for this kind of request and the Approvals page it is decided on. */
async function mayApprove(userId: string, projectId: string | null, kind: keyof typeof APPROVE_TICKS): Promise<boolean> {
  const record = projectId ? { project_id: projectId } : undefined;
  if (!(await canLiaison(userId, "LIAISON_APPROVALS_VIEW", record))) return false;
  for (const tick of APPROVE_TICKS[kind]) if (await canLiaison(userId, tick, record)) return true;
  return false;
}

/** The L1 and L2 approver for a person's request, with stand-ins where Users has no usable manager. */
export async function getApprovalLevels(
  requesterId: string,
  projectId: string | null,
  kind: keyof typeof APPROVE_TICKS
): Promise<ApprovalLevels & { canApprove: ReadonlySet<string> }> {
  const [chain, scoped] = await Promise.all([
    getRequesterManagerChain(requesterId),
    getModuleScopedUsers("LIAISON", { includeSuperAdmins: true, entityScope: projectId ? { projectId } : undefined }),
  ]);
  const people = [...scoped].sort((a, b) => a.full_name.localeCompare(b.full_name) || a.id.localeCompare(b.id));
  const withRole = (...codes: string[]) => people.filter((u) => codes.includes(String(u.role_code || "").toUpperCase())).map((u) => u.id);
  const checks = await Promise.all(people.map((u) => mayApprove(u.id, projectId, kind)));
  const canApprove = new Set(people.filter((_, i) => checks[i]).map((u) => u.id));
  return {
    ...pickApprovalLevels({
      requesterId,
      chain,
      canApprove,
      managers: withRole("LIAISON_MANAGER"),
      management: withRole("LIAISON_MANAGEMENT", "LIAISON_ADMIN"),
    }),
    canApprove,
  };
}

export interface ApprovalStep {
  seq: number;
  approver_type: WorkflowApproverType;
  specific_user_id: string | null;
  step_label: string;
}

/**
 * Resolves L1 and L2 approvers for an escalation using the active ESCALATION workflow configured in
 * Settings -> Approval workflows (project-specific first, else global default). Falls back cleanly to
 * the default manager chain if no custom workflow is active or a step has no usable approver.
 */
export async function getEscalationApprovers(
  requesterId: string,
  projectId: string | null
): Promise<ApprovalLevels & { canApprove: ReadonlySet<string> }> {
  const base = await getApprovalLevels(requesterId, projectId, "ESCALATION");
  const { data: candidates, error: wfErr } = await supabaseAdmin
    .from("liaison_approval_workflows")
    .select("id, project_id")
    .eq("trigger_type", "ESCALATION")
    .eq("is_deleted", false)
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  if (wfErr) return base;
  const exact = projectId ? (candidates || []).find((w) => w.project_id === projectId) : null;
  const fallback = (candidates || []).find((w) => !w.project_id);
  const wf = exact || fallback || null;
  if (!wf) return base;

  const { data: stepRows, error: stepErr } = await supabaseAdmin
    .from("liaison_approval_workflow_steps")
    .select("seq, approver_type, specific_user_id")
    .eq("workflow_id", wf.id)
    .order("seq", { ascending: true });
  if (stepErr || !stepRows?.length) return base;

  let headId: string | null = null;
  if (projectId && stepRows.some((s) => s.approver_type === "PROJECT_HEAD")) {
    const { data } = await supabaseAdmin.from("liaison_projects").select("project_head_id").eq("id", projectId).maybeSingle();
    headId = data?.project_head_id ? String(data.project_head_id) : null;
  }

  const usable = (id: string | null) => (id && id !== requesterId && base.canApprove.has(id) ? id : null);
  const resolveStep = (step: { approver_type: string; specific_user_id: string | null } | undefined, defaultSlot: ApprovalLevels["l1"]): ApprovalLevels["l1"] => {
    if (!step) return defaultSlot;
    if (step.approver_type === "SPECIFIC_USER") {
      const uid = usable(step.specific_user_id ? String(step.specific_user_id) : null);
      return uid ? { id: uid, standIn: false } : defaultSlot;
    }
    if (step.approver_type === "PROJECT_HEAD") {
      const uid = usable(headId);
      return uid ? { id: uid, standIn: false } : defaultSlot;
    }
    if (step.approver_type === "LIAISON_MANAGEMENT") return base.l2;
    return base.l1;
  };

  const l1 = resolveStep(stepRows[0], base.l1);
  const l2 = resolveStep(stepRows[1], base.l2);
  return { l1, l2, canApprove: base.canApprove };
}

/** Names the approver of each step. Steps that land on the same person become one. */
export async function assignStepApprovers(
  steps: ApprovalStep[],
  projectId: string | null,
  requesterId: string,
  kind: WorkflowTriggerType
): Promise<(ApprovalStep & { approver_id: string | null })[]> {
  if (!steps.length) return [];
  const { l1, l2, canApprove } = await getApprovalLevels(requesterId, projectId, kind);
  let headId: string | null = null;
  if (projectId && steps.some((s) => s.approver_type === "PROJECT_HEAD")) {
    const { data } = await supabaseAdmin.from("liaison_projects").select("project_head_id").eq("id", projectId).maybeSingle();
    headId = data?.project_head_id ? String(data.project_head_id) : null;
  }
  const usable = (id: string | null) => !!id && id !== requesterId && canApprove.has(id);

  return mergeSameApprover(
    steps.map((s) => {
      if (s.approver_type === "SPECIFIC_USER" || s.approver_type === "PROJECT_HEAD") {
        const named = s.approver_type === "SPECIFIC_USER" ? s.specific_user_id : headId;
        if (usable(named)) return { ...s, approver_id: named };
        const other = s.approver_type === "SPECIFIC_USER" ? l2 : l1;
        return { ...s, approver_id: other.id, step_label: `${s.step_label} (stand-in: the named approver cannot approve this)` };
      }
      const isL2 = s.approver_type === "LIAISON_MANAGEMENT";
      const level = isL2 ? l2 : l1;
      return {
        ...s,
        approver_id: level.id,
        step_label: level.standIn ? `${s.step_label} (stand-in: no ${isL2 ? "L2" : "L1"} manager who can approve)` : s.step_label,
      };
    })
  );
}

export const L2_STEP: ApprovalStep = { seq: 2, approver_type: "LIAISON_MANAGEMENT", specific_user_id: null, step_label: "L2 · Management" };

/** Adds the L2 step to a request that L1 extended past the manager day limit. Undefined when L2 is not needed. */
export async function addL2Step(
  req: { id: string; requester_id: string; project_id: string | null },
  steps: { step_seq: number; approver_type?: string | null }[],
  actorId: string,
  days: number,
  settings: { require_extension_approval: boolean; manager_extend_max_days: number }
) {
  if (!settings.require_extension_approval || days <= settings.manager_extend_max_days) return undefined;
  if (steps.some((s) => s.approver_type === "LIAISON_MANAGEMENT")) return undefined;
  const [l2] = await assignStepApprovers([L2_STEP], req.project_id ? String(req.project_id) : null, String(req.requester_id), "DUE_DATE_EXTENSION");
  if (l2.approver_id === actorId) return undefined;
  const seq = Math.max(0, ...steps.map((s) => Number(s.step_seq))) + 1;
  const { data } = await supabaseAdmin
    .from("liaison_approval_step_logs")
    .insert({ request_id: req.id, step_seq: seq, step_label: l2.step_label, approver_type: l2.approver_type, approver_id: l2.approver_id, decision: "Waiting" })
    .select("*")
    .single();
  if (!data) throw new Error("The L2 approval step could not be added. Try again.");
  await supabaseAdmin.from("liaison_approval_requests").update({ total_steps: seq }).eq("id", req.id);
  return data;
}

/** Who each waiting milestone is with now, at its current level. null: only Management can decide. */
export async function milestoneApprovers(
  rows: { id: string; project_id: string; created_by?: string | null; approval_requested_by?: string | null; approval_level?: number | null }[]
): Promise<Map<string, string | null>> {
  const byRequest = new Map<string, ReturnType<typeof getApprovalLevels>>();
  const out = new Map<string, string | null>();
  for (const r of rows) {
    const requesterId = String(r.approval_requested_by || r.created_by || "");
    const key = `${requesterId}:${r.project_id}`;
    const levels = byRequest.get(key) || getApprovalLevels(requesterId, String(r.project_id), "MILESTONE");
    byRequest.set(key, levels);
    const { l1, l2 } = await levels;
    out.set(String(r.id), Number(r.approval_level || 1) === 2 ? l2.id : l1.id);
  }
  return out;
}
