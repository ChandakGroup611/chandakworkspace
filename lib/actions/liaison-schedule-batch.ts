"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getSessionUser } from "@/lib/permissions/authorize";
import { getModuleRole, isSuperAdmin } from "@/lib/permissions/module-access";
import { canLiaison } from "@/lib/permissions/modules/liaison";
import { todayIST, formatTenantDate } from "@/lib/utils/date-utils";
import { coversLiaisonProject, liaisonProjectIds } from "@/lib/liaison/project-scope";
import { addL2Step, assignStepApprovers } from "@/lib/liaison/approval-chain";
import {
  readExtendedSettingsRaw,
  resolveWorkflowAndSteps,
} from "@/lib/actions/liaison-daily";
import { snapshotMilestoneVersion, isLiaisonAdminOrManagement } from "@/lib/liaison/milestone-versions";
import { milestonePhase, milestoneWaitingError } from "@/lib/liaison/milestone-metrics";
import {
  computeCascadeChain,
  diffIsoDays,
  batchParentIds,
  isClosedMilestoneStatus,
  isClosedStageStatus,
  parentRuleError,
  planMilestoneDateChange,
  type BatchMilestoneItem,
  type BatchStageItem,
  type PendingScheduleBatchRow,
  type ScheduleBatchPayload,
  type WorkingCalendarInfo,
} from "@/lib/liaison/schedule-batch";

type Result<T = undefined> = { success: true; data: T } | { success: false; error: string };
const ok = <T,>(data: T): Result<T> => ({ success: true, data });
const fail = (error: string): Result<never> => ({ success: false, error });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadBatchCtx() {
  const user = await getSessionUser();
  if (!user) return null;
  const [role, superAdmin, profile] = await Promise.all([
    getModuleRole(user.id, "LIAISON"),
    isSuperAdmin(user.id),
    supabaseAdmin.from("user_master").select("full_name, email").eq("id", user.id).maybeSingle(),
  ]);
  if (!role && !superAdmin) return null;
  if (role?.scope?.type === "none") return null;
  const canView = await canLiaison(user.id, "LIAISON_VIEW");
  if (!canView) return null;
  const canManage = await canLiaison(user.id, "LIAISON_MANAGE");
  const canApprove =
    superAdmin ||
    canManage ||
    (await canLiaison(user.id, "LIAISON_EXTENSION_APPROVE"));
  const projectIds = superAdmin ? null : liaisonProjectIds(role?.scope);

  return {
    userId: user.id,
    name: profile.data?.full_name || user.email,
    roleCode: role?.role_code || (superAdmin ? "SUPER_ADMIN" : "STANDARD"),
    roleName: role?.role_name || (superAdmin ? "Super admin" : "Liaison user"),
    projectIds,
    canManage: superAdmin || canManage,
    canApprove,
    isMgmt: isLiaisonAdminOrManagement({
      roleCode: role?.role_code || (superAdmin ? "SUPER_ADMIN" : "STANDARD"),
      permissions: canManage ? ["LIAISON_MANAGE"] : [],
    }),
  };
}

function inProjectScope(ctx: { projectIds: string[] | null }, projectId: string): boolean {
  return ctx.projectIds === null || ctx.projectIds.includes(String(projectId));
}

async function readCalendarForProject(): Promise<WorkingCalendarInfo> {
  const { data } = await supabaseAdmin
    .from("liaison_settings")
    .select("weekly_off, holidays")
    .eq("id", 1)
    .maybeSingle();
  const weekly_off = Array.isArray(data?.weekly_off) ? data.weekly_off.map(Number) : [0];
  const holidaysRaw = Array.isArray(data?.holidays) ? data.holidays : [];
  const holidays: string[] = [];
  const holiday_names: Record<string, string> = {};
  for (const h of holidaysRaw) {
    if (typeof h === "string" && /^\d{4}-\d{2}-\d{2}$/.test(h)) {
      holidays.push(h);
      holiday_names[h] = "Holiday";
    } else if (h && typeof h === "object" && typeof (h as { date?: string }).date === "string") {
      const d = String((h as { date: string }).date).slice(0, 10);
      holidays.push(d);
      holiday_names[d] = String((h as { name?: string }).name || "Holiday");
    }
  }
  return { weekly_off, holidays, holiday_names };
}

/** Strict Universal User Scope: loads only active users with Liaison Tracker module access. */
async function loadScopedProjectPeople(projectId: string): Promise<{ id: string; name: string }[]> {
  const { data: accessRows } = await supabaseAdmin
    .from("user_module_access")
    .select("user_id, scope")
    .eq("module_code", "LIAISON");
  const eligibleIds = new Set<string>();
  for (const row of accessRows || []) {
    if (coversLiaisonProject(row.scope, [projectId])) eligibleIds.add(String(row.user_id));
  }
  if (!eligibleIds.size) return [];
  const { data: users } = await supabaseAdmin
    .from("user_master")
    .select("id, full_name")
    .in("id", Array.from(eligibleIds))
    .eq("is_deleted", false)
    .eq("is_active", true)
    .order("full_name", { ascending: true });
  return (users || []).map((u) => ({ id: String(u.id), name: String(u.full_name || "Unknown") }));
}

export interface ProjectScheduleEditorData {
  project: { id: string; name: string };
  currentVersionNo: number;
  baseStartDate: string;
  items: BatchMilestoneItem[];
  people: { id: string; name: string }[];
  calendar: WorkingCalendarInfo;
  canEdit: boolean;
}

export async function getProjectScheduleEditorData(projectId: string): Promise<Result<ProjectScheduleEditorData>> {
  const ctx = await loadBatchCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!UUID_RE.test(projectId) || !inProjectScope(ctx, projectId)) return fail("Project not found or out of scope.");

  const [{ data: proj }, { data: cases }, people, calendar, canEdit] = await Promise.all([
    supabaseAdmin.from("liaison_projects").select("id, name").eq("id", projectId).eq("is_deleted", false).maybeSingle(),
    supabaseAdmin
      .from("liaison_cases")
      .select("id, case_no, title, status, approval_status, owner_id, parent_case_id, parent_case_ids, start_date, end_date, target_date, current_version_no, created_at")
      .eq("project_id", projectId)
      .eq("is_deleted", false)
      .order("start_date", { ascending: true })
      .order("created_at", { ascending: true }),
    loadScopedProjectPeople(projectId),
    readCalendarForProject(),
    canLiaison(ctx.userId, "LIAISON_CASE_EDIT", { project_id: projectId }),
  ]);

  if (!proj) return fail("Project not found.");
  const caseRows = cases || [];
  const caseIds = caseRows.map((c) => String(c.id));

  const [{ data: stages }, { data: acts }] = caseIds.length
    ? await Promise.all([
        supabaseAdmin
          .from("liaison_case_stages")
          .select("id, case_id, seq, name, status, planned_start, planned_end")
          .in("case_id", caseIds)
          .order("seq", { ascending: true }),
        supabaseAdmin
          .from("liaison_daily_work_logs")
          .select("id, case_id")
          .in("case_id", caseIds)
          .eq("is_deleted", false),
      ])
    : [{ data: [] }, { data: [] }];

  const peopleMap = new Map(people.map((p) => [p.id, p.name]));
  const actCountMap = new Map<string, number>();
  for (const a of acts || []) {
    const cid = String(a.case_id);
    actCountMap.set(cid, (actCountMap.get(cid) || 0) + 1);
  }
  const stagesByCase = new Map<string, BatchStageItem[]>();
  for (const s of stages || []) {
    const cid = String(s.case_id);
    const stStart = s.planned_start ? String(s.planned_start) : null;
    const stEnd = s.planned_end ? String(s.planned_end) : null;
    const dur = stStart && stEnd && stEnd >= stStart ? Math.max(0, diffIsoDays(stStart, stEnd)) : 0;
    const list = stagesByCase.get(cid) || [];
    list.push({
      id: String(s.id),
      seq: Number(s.seq),
      name: String(s.name || `Stage ${s.seq}`),
      status: String(s.status || "Not started"),
      planned_start: stStart,
      planned_end: stEnd,
      days: dur,
      closed: isClosedStageStatus(String(s.status || "")),
    });
    stagesByCase.set(cid, list);
  }

  let currentVersionNo = 1;
  let prevId: string | null = null;
  const inProject = new Set(caseIds);
  const items: BatchMilestoneItem[] = caseRows.map((c) => {
    const vNo = Number((c as Record<string, unknown>).current_version_no || 1);
    if (vNo > currentVersionNo) currentVersionNo = vNo;
    const start = c.start_date ? String(c.start_date) : todayIST();
    const end = (c.end_date || c.target_date || start) as string;
    const days = end >= start ? Math.max(0, diffIsoDays(start, end)) : 0;
    const ownerId = c.owner_id ? String(c.owner_id) : null;
    const ownerName = ownerId ? peopleMap.get(ownerId) || "Unassigned" : "Unassigned";
    // A parent that was deleted, or is in another project, no longer sets dates.
    const parentIds = batchParentIds({ parent_case_id: c.parent_case_id ?? null, parent_case_ids: c.parent_case_ids ?? undefined }).map(String).filter((id) => inProject.has(id));
    const row: BatchMilestoneItem = {
      id: String(c.id),
      case_no: String(c.case_no),
      title: String(c.title),
      status: String(c.status || "Open"),
      owner_id: ownerId,
      owner_name: ownerName,
      dep_id: prevId,
      parent_case_id: parentIds[0] || null,
      parent_case_ids: parentIds,
      base_start: start,
      base_end: end,
      base_days: days,
      base_owner_id: ownerId,
      base_owner_name: ownerName,
      days,
      start,
      end,
      closed: isClosedMilestoneStatus(String(c.status || "")),
      added: false,
      removed: false,
      reordered: false,
      approval_status: String((c as Record<string, unknown>).approval_status || "APPROVED").toUpperCase(),
      activity_count: actCountMap.get(String(c.id)) || 0,
      stages: stagesByCase.get(String(c.id)) || [],
      base_stages: (stagesByCase.get(String(c.id)) || []).map((x) => ({ ...x })),
    };
    prevId = row.id;
    return row;
  });

  return ok({
    project: { id: String(proj.id), name: String(proj.name) },
    currentVersionNo,
    baseStartDate: items[0]?.base_start || todayIST(),
    items,
    people,
    calendar,
    canEdit: Boolean(canEdit || ctx.canManage),
  });
}

export async function submitProjectScheduleBatch(input: {
  projectId: string;
  projectName: string;
  baseVersionNo: number;
  baseStartDate: string;
  triggerCaseId: string;
  reason: string;
  items: BatchMilestoneItem[];
  baseItems: BatchMilestoneItem[];
}): Promise<Result<{ requestId: string; requestNo: string; applied: boolean; version: number | null }>> {
  const ctx = await loadBatchCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!inProjectScope(ctx, input.projectId)) return fail("Project out of scope.");
  const canEdit = await canLiaison(ctx.userId, "LIAISON_CASE_EDIT", { project_id: input.projectId });
  if (!canEdit && !ctx.canManage) return fail("Your role cannot submit schedule revisions.");

  const cleanReason = String(input.reason || "").trim();
  if (!cleanReason) return fail("Add a reason for this schedule revision.");

  // Recompute server-side to guarantee date integrity & strict closed exclusion
  const computed = computeCascadeChain(input.items, input.baseStartDate);
  if (computed.openImpactedCount === 0) return fail("No open milestones or stages were changed.");
  const ruleError = parentRuleError(computed.chain);
  if (ruleError) return fail(ruleError);

  const trig = computed.chain.find((x) => x.id === input.triggerCaseId) || computed.chain.find((x) => !x.closed);
  if (!trig) return fail("Trigger milestone not found.");

  // The day limits decide who approves, so days are counted from the saved dates, not from what the page sent.
  const savedIds = computed.chain.map((x) => x.id).filter((id) => UUID_RE.test(id));
  const { data: savedRows } = await supabaseAdmin
    .from("liaison_cases")
    .select("id, status, start_date, end_date, target_date, original_end_date, owner_id, approval_status")
    .in("id", savedIds)
    .eq("project_id", input.projectId)
    .eq("is_deleted", false);
  const saved = new Map((savedRows || []).map((c) => [String(c.id), c]));
  if (savedIds.some((id) => !saved.has(id))) return fail("A milestone in this schedule is no longer in the project. Reload the page and try again.");
  // Approval is for changes to approved milestones. New ones, and ones not approved yet, change freely.
  let addedDays = 0;
  let removesWork = false;
  let needsVersion = false;
  for (const item of computed.chain) {
    const row = saved.get(item.id);
    if (row && isClosedMilestoneStatus(row.status)) {
      if (!item.closed) return fail(`${item.case_no} is closed and cannot be changed. Reload the page and try again.`);
      continue;
    }
    if (item.closed) continue;
    if (!row || !scheduleItemChanged(item, row)) continue;
    const phase = milestonePhase(row.approval_status);
    if (phase === "waiting") return fail(milestoneWaitingError(item.case_no));
    if (phase === "open") continue;
    needsVersion = true;
    if (item.removed) removesWork = true;
    const from = row.original_end_date || row.target_date || row.end_date;
    if (from && item.end) addedDays = Math.max(addedDays, item.shift_days || 0, diffIsoDays(String(from), item.end));
  }

  if (!needsVersion) {
    const changedItems = computed.chain.filter((x) => !x.closed && (x.added || scheduleItemChanged(x, saved.get(x.id))));
    const saveError = await saveOpenItems(ctx, input.projectId, changedItems, computed.chain, cleanReason);
    if (saveError) return fail(saveError);
    revalidatePath("/liaison/milestones");
    revalidatePath("/liaison/timeline");
    revalidatePath("/liaison/reports");
    revalidatePath(`/liaison/projects/${input.projectId}/schedule`);
    return ok({ requestId: "", requestNo: "", applied: true, version: null });
  }

  const settings = await readExtendedSettingsRaw();
  // Removing an approved milestone needs both levels.
  const { workflowId, steps: levelSteps, autoApproved } = await resolveWorkflowAndSteps("DUE_DATE_EXTENSION", input.projectId, {
    deltaDays: removesWork ? Math.max(addedDays, settings.manager_extend_max_days + 1) : Math.max(1, addedDays),
    settings: removesWork ? { ...settings, require_extension_approval: true } : settings,
  });
  const steps = await assignStepApprovers(levelSteps, input.projectId, ctx.userId, "DUE_DATE_EXTENSION");
  const firstApprover = steps[0]?.approver_id || null;

  const targetVersionNo = Number(input.baseVersionNo || 1) + 1;
  const payload: ScheduleBatchPayload = {
    kind: "SCHEDULE_BATCH_REVISION",
    project_id: input.projectId,
    project_name: input.projectName,
    base_version_no: Number(input.baseVersionNo || 1),
    target_version_no: targetVersionNo,
    base_start_date: input.baseStartDate,
    trigger_case_id: trig.id,
    trigger_case_no: trig.case_no,
    trigger_case_title: trig.title,
    trigger_requested_days: trig.days,
    max_shift_days: computed.maxShiftDays,
    open_impacted_count: computed.openImpactedCount,
    closed_excluded_count: computed.closedCount,
    open_stages_shifted: computed.openStagesShifted,
    reason: cleanReason,
    items: computed.chain,
    base_items: input.baseItems,
  };

  const nowIso = new Date().toISOString();
  const { data: reqRow, error: reqErr } = await supabaseAdmin
    .from("liaison_approval_requests")
    .insert({
      workflow_id: workflowId,
      project_id: input.projectId,
      case_id: UUID_RE.test(trig.id) ? trig.id : null,
      request_type: "DUE_DATE_EXTENSION",
      status: "Pending",
      current_step_seq: 1,
      total_steps: Math.max(1, steps.length),
      current_approver_id: firstApprover,
      requester_id: ctx.userId,
      title: `${input.projectName} · Schedule Revision (v${input.baseVersionNo} → v${targetVersionNo})`,
      reason: cleanReason,
      payload_json: payload,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("*")
    .single();

  if (reqErr || !reqRow) return fail(reqErr?.message || "Could not submit batch schedule approval.");

  if (autoApproved) {
    // Within the limit a person may extend alone: applied now, and the request stays as the record of it.
    await applyScheduleBatch(ctx, reqRow, payload, "", undefined, true);
    return ok({ requestId: String(reqRow.id), requestNo: String(reqRow.request_no), applied: true, version: targetVersionNo });
  }

  if (steps.length) {
    const stepLogs = steps.map((st, i) => ({
      request_id: reqRow.id,
      step_seq: st.seq,
      step_label: st.step_label,
      approver_type: st.approver_type,
      approver_id: st.approver_id,
      decision: i === 0 ? "Pending" : "Waiting",
    }));
    await supabaseAdmin.from("liaison_approval_step_logs").insert(stepLogs);
  }

  if (firstApprover) {
    try {
      const { dispatchNotification } = await import("@/lib/actions/notifications");
      await dispatchNotification(
        firstApprover,
        `Schedule batch approval: ${input.projectName} (v${targetVersionNo})`,
        `${ctx.name} submitted ${computed.openImpactedCount} open impacted milestones (${computed.maxShiftDays > 0 ? `max +${computed.maxShiftDays}d` : "schedule update"}). Review in Approvals.`,
        `/liaison/approvals`,
        "LIAISON",
        "LIAISON_EXTENSION_REQUESTED",
        { _disableEmail: false }
      );
    } catch {
      // Non-blocking notification
    }
  }

  revalidatePath("/liaison/approvals");
  revalidatePath(`/liaison/projects/${input.projectId}/schedule`);
  return ok({ requestId: String(reqRow.id), requestNo: String(reqRow.request_no), applied: false, version: targetVersionNo });
}

export async function listPendingScheduleBatchRequests(): Promise<Result<PendingScheduleBatchRow[]>> {
  const ctx = await loadBatchCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!(await canLiaison(ctx.userId, "LIAISON_APPROVALS_VIEW"))) return fail("Your role cannot view approvals.");

  const { data: reqs, error } = await supabaseAdmin
    .from("liaison_approval_requests")
    .select("*, requester:user_master!liaison_approval_requests_requester_id_fkey(full_name)")
    .eq("request_type", "DUE_DATE_EXTENSION")
    .eq("status", "Pending")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) return fail(error.message);

  const batchReqs = (reqs || []).filter((r) => {
    const p = (r.payload_json || {}) as Record<string, unknown>;
    return p.kind === "SCHEDULE_BATCH_REVISION" && r.project_id && inProjectScope(ctx, String(r.project_id));
  });
  if (!batchReqs.length) return ok([]);

  const [calendar, extSettings] = await Promise.all([
    readCalendarForProject(),
    readExtendedSettingsRaw(),
  ]);
  const reqIds = batchReqs.map((r) => String(r.id));
  const allCaseIds = Array.from(
    new Set(
      batchReqs.flatMap((r) => {
        const p = r.payload_json as unknown as ScheduleBatchPayload;
        return (p.items || []).map((it) => it.id).filter((id) => UUID_RE.test(id));
      })
    )
  );

  const [{ data: stepRows }, { data: verRows }] = await Promise.all([
    supabaseAdmin
      .from("liaison_approval_step_logs")
      .select("id, request_id, step_seq, step_label, approver_type, approver_id, decision, approver:user_master!liaison_approval_step_logs_approver_id_fkey(full_name)")
      .in("request_id", reqIds)
      .order("step_seq", { ascending: true }),
    allCaseIds.length
      ? supabaseAdmin
          .from("liaison_milestone_versions")
          .select("case_id, version_no, start_date, end_date, target_date, stages_snapshot")
          .in("case_id", allCaseIds)
          .order("version_no", { ascending: true })
      : Promise.resolve({ data: [] }),
  ]);

  const stepMap = new Map<string, PendingScheduleBatchRow["steps"]>();
  for (const s of stepRows || []) {
    const rid = String(s.request_id);
    const appr = Array.isArray(s.approver) ? s.approver[0] : s.approver;
    const list = stepMap.get(rid) || [];
    list.push({
      id: String(s.id),
      step_seq: Number(s.step_seq),
      step_label: String(s.step_label),
      approver_type: String(s.approver_type || ""),
      approver_name: (appr as { full_name?: string } | null)?.full_name || null,
      decision: String(s.decision),
    });
    stepMap.set(rid, list);
  }

  const verByCase = new Map<string, { version_no: number; start: string | null; end: string | null; stages: BatchStageItem[] }[]>();
  for (const v of verRows || []) {
    const cid = String(v.case_id);
    const list = verByCase.get(cid) || [];
    const snaps = Array.isArray(v.stages_snapshot) ? v.stages_snapshot : [];
    list.push({
      version_no: Number(v.version_no),
      start: v.start_date ? String(v.start_date) : null,
      end: (v.target_date || v.end_date || null) as string | null,
      stages: snaps.map((s: Record<string, unknown>, idx: number) => ({
        id: String(s.stage_id || `${cid}-s${idx}`),
        seq: Number(s.seq || idx + 1),
        name: String(s.name || `Stage ${idx + 1}`),
        status: String(s.status || "Open"),
        planned_start: s.planned_start ? String(s.planned_start) : null,
        planned_end: s.planned_end ? String(s.planned_end) : null,
        days: 1,
        closed: isClosedStageStatus(String(s.status || "")),
      })),
    });
    verByCase.set(cid, list);
  }

  return ok(
    batchReqs.map((r) => {
      const p = r.payload_json as unknown as ScheduleBatchPayload;
      const rqObj = Array.isArray(r.requester) ? r.requester[0] : r.requester;
      const canAct =
        r.status === "Pending" &&
        ctx.canApprove &&
        (ctx.canManage || (String(r.requester_id) !== ctx.userId && String(r.current_approver_id || "") === ctx.userId));

      const version_map: PendingScheduleBatchRow["version_map"] = {};
      const verNums = new Set<number>([p.base_version_no || 1]);
      for (const it of p.items || []) {
        for (const vr of verByCase.get(it.id) || []) {
          verNums.add(vr.version_no);
          if (!version_map[vr.version_no]) version_map[vr.version_no] = {};
          version_map[vr.version_no][it.id] = { start: vr.start, end: vr.end, stages: vr.stages };
        }
      }

      return {
        id: String(r.id),
        request_no: String(r.request_no),
        project_id: String(r.project_id),
        project_name: p.project_name || "Project",
        requester_id: String(r.requester_id),
        requester_name: (rqObj as { full_name?: string } | null)?.full_name || "—",
        title: String(r.title),
        reason: r.reason ? String(r.reason) : null,
        status: r.status as PendingScheduleBatchRow["status"],
        current_step_seq: Number(r.current_step_seq || 1),
        total_steps: Number(r.total_steps || 1),
        current_approver_id: r.current_approver_id ? String(r.current_approver_id) : null,
        can_act: canAct,
        created_at: String(r.created_at),
        payload: p,
        calendar,
        self_extend_max_days: extSettings.self_extend_max_days,
        manager_extend_max_days: extSettings.manager_extend_max_days,
        steps: stepMap.get(String(r.id)) || [],
        version_map,
        available_versions: Array.from(verNums).sort((a, b) => a - b),
      };
    })
  );
}

export async function decideScheduleBatchRequest(
  requestId: string,
  decision: "Approved" | "SendBack" | "Rejected",
  note?: string,
  approvedTriggerDays?: number
): Promise<Result<{ status: string; targetVersionNo?: number }>> {
  const ctx = await loadBatchCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");

  const { data: reqRow } = await supabaseAdmin
    .from("liaison_approval_requests")
    .select("*")
    .eq("id", requestId)
    .maybeSingle();
  if (!reqRow) return fail("Batch approval request not found.");
  if (!reqRow.project_id || !inProjectScope(ctx, String(reqRow.project_id))) return fail("Out of project scope.");
  if (reqRow.status !== "Pending") return fail("This request is already decided.");
  if (!ctx.canApprove) return fail("Your role cannot approve schedule batch revisions.");
  if (!ctx.canManage && String(reqRow.requester_id) === ctx.userId) return fail("You cannot approve your own request.");
  if (!ctx.canManage && String(reqRow.current_approver_id || "") !== ctx.userId) {
    return fail(reqRow.current_approver_id ? "This approval step is assigned to another approver." : "Only Management can decide this request.");
  }

  const p = (reqRow.payload_json || {}) as unknown as ScheduleBatchPayload;
  if (p.kind !== "SCHEDULE_BATCH_REVISION") return fail("Invalid batch approval request.");

  const cleanNote = String(note || "").trim();
  const isAdjusted =
    decision === "Approved" &&
    typeof approvedTriggerDays === "number" &&
    approvedTriggerDays !== p.trigger_requested_days;

  if ((decision !== "Approved" || isAdjusted) && !cleanNote) {
    return fail(
      decision === "Approved"
        ? "Add an approver remark when adjusting requested days."
        : "Enter a reason before sending back or rejecting."
    );
  }

  const nowIso = new Date().toISOString();

  if (decision === "Rejected" || decision === "SendBack") {
    const decisionLabel = decision === "Rejected" ? "Rejected" : "Sent back";
    await supabaseAdmin
      .from("liaison_approval_requests")
      .update({
        status: decision === "Rejected" ? "Rejected" : "Cancelled",
        decision_note: cleanNote,
        decided_by: ctx.userId,
        decided_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", requestId);
    if (reqRow.requester_id) {
      try {
        const { dispatchNotification } = await import("@/lib/actions/notifications");
        await dispatchNotification(
          String(reqRow.requester_id),
          `Schedule batch ${decisionLabel.toLowerCase()}: ${p.project_name} (v${p.target_version_no})`,
          `${ctx.name} ${decisionLabel.toLowerCase()} the schedule revision for ${p.project_name}: ${cleanNote}`,
          `/liaison/projects/${p.project_id}/schedule`,
          "LIAISON",
          "LIAISON_BATCH_REJECTED",
          {
            project_name: p.project_name,
            version: `v${p.target_version_no}`,
            decision: decisionLabel,
            approver_name: ctx.name,
            remark: cleanNote,
            milestone_count: String(p.items?.length || 0),
          }
        );
      } catch {
        // Non-blocking notification
      }
    }
    revalidatePath("/liaison/approvals");
    revalidatePath(`/liaison/projects/${p.project_id}/schedule`);
    return ok({ status: decisionLabel });
  }

  // Multi-level approval (28 Dec 2026): an approval at L1 only hands the request on to L2.
  // Dates, extensions and the new version are applied only when the last level approves.
  {
    const { data: stepRows } = await supabaseAdmin
      .from("liaison_approval_step_logs")
      .select("id, step_seq, approver_type, approver_id, decision")
      .eq("request_id", requestId)
      .order("step_seq", { ascending: true });
    const ordered = stepRows || [];
    const curSeq = Number(reqRow.current_step_seq || 1);
    const curIdx = ordered.findIndex((st) => Number(st.step_seq) === curSeq);
    const cur = curIdx >= 0 ? ordered[curIdx] : null;
    let next = curIdx >= 0 ? ordered[curIdx + 1] : null;
    if (!next && !ctx.canManage && isAdjusted) {
      // L1 gave more days than it may approve alone, so L2 decides too.
      const shifted = computeCascadeChain(p.items || [], p.base_start_date || todayIST(), { caseId: p.trigger_case_id, days: Math.max(1, approvedTriggerDays) });
      next = (await addL2Step({ id: requestId, requester_id: String(reqRow.requester_id), project_id: reqRow.project_id }, ordered, ctx.userId, shifted.maxShiftDays, await readExtendedSettingsRaw())) || null;
    }
    // Someone who also holds the next level has already decided: do not ask them again.
    while (next && String(next.approver_id || "") === ctx.userId) {
      const done: typeof next = next;
      await supabaseAdmin
        .from("liaison_approval_step_logs")
        .update({ decision: "Approved", note: cleanNote || null, decided_by: ctx.userId, decided_at: nowIso })
        .eq("id", done.id);
      next = ordered.find((st) => Number(st.step_seq) > Number(done.step_seq)) || null;
    }
    if (cur) {
      await supabaseAdmin
        .from("liaison_approval_step_logs")
        .update({ decision: "Approved", note: cleanNote || null, decided_by: ctx.userId, decided_at: nowIso })
        .eq("id", cur.id);
    }
    if (next) {
      await supabaseAdmin.from("liaison_approval_step_logs").update({ decision: "Pending" }).eq("id", next.id);
      await supabaseAdmin
        .from("liaison_approval_requests")
        .update({
          current_step_seq: Number(next.step_seq),
          current_approver_id: next.approver_id || null,
          ...(typeof approvedTriggerDays === "number" ? { payload_json: { ...p, trigger_requested_days: Math.max(1, approvedTriggerDays) } } : {}),
          updated_at: nowIso,
        })
        .eq("id", requestId);
      if (next.approver_id) {
        try {
          const { dispatchNotification } = await import("@/lib/actions/notifications");
          await dispatchNotification(
            String(next.approver_id),
            `Schedule revision waiting for your approval: ${p.project_name} (v${p.target_version_no})`,
            `${ctx.name} approved level ${curSeq}. The schedule revision for ${p.project_name} now needs your decision.`,
            "/liaison/approvals",
            "LIAISON",
            "LIAISON_EXTENSION_REQUESTED",
            { project_name: p.project_name, version: `v${p.target_version_no}`, approver_name: ctx.name, milestone_count: String(p.items?.length || 0) }
          );
        } catch {
          // Non-blocking notification
        }
      }
      revalidatePath("/liaison/approvals");
      revalidatePath(`/liaison/projects/${p.project_id}/schedule`);
      return ok({ status: `Approved at level ${curSeq}, sent to level ${Number(next.step_seq)}` });
    }
  }

  await applyScheduleBatch(ctx, reqRow, p, cleanNote, approvedTriggerDays, false);
  return ok({ status: "Approved", targetVersionNo: p.target_version_no });
}

/** Parents picked together with new dates on the milestone page are written with those dates. */
function parentPatch(item: BatchMilestoneItem): Record<string, unknown> {
  if (!item.parents_changed) return {};
  const ids = batchParentIds(item);
  return { parent_case_id: ids[0] || null, parent_case_ids: ids };
}

type SavedDates = { start_date?: unknown; end_date?: unknown; target_date?: unknown; owner_id?: unknown };

/** Whether a line of the schedule differs from what is saved, by hand or because it moves with another one. */
function scheduleItemChanged(item: BatchMilestoneItem, row: SavedDates | undefined): boolean {
  if (!row) return false;
  return (
    item.removed ||
    item.reordered ||
    Boolean(item.parents_changed) ||
    item.start !== (row.start_date || item.base_start) ||
    item.end !== (row.end_date || row.target_date || item.base_end) ||
    (item.owner_id || null) !== (row.owner_id || null)
  );
}

/**
 * Saves milestones that are not approved yet straight from the schedule: no approval and no version.
 * Their dates are still the first plan, so the original dates follow. Returns an error, or null.
 */
async function saveOpenItems(
  ctx: NonNullable<Awaited<ReturnType<typeof loadBatchCtx>>>,
  projectId: string,
  items: BatchMilestoneItem[],
  chain: BatchMilestoneItem[],
  reason: string
): Promise<string | null> {
  const nowIso = new Date().toISOString();
  const audit: Record<string, unknown>[] = [];
  const names = (ids: string[]) => ids.map((id) => chain.find((x) => x.id === id)?.case_no || "—").join(", ") || "none";
  const entry = (caseId: string, action: string, field_label: string, old_display: string | null, new_display: string) =>
    audit.push({ entity_type: "case", entity_id: caseId, case_id: caseId, action, field_label, old_display, new_display, reason, actor_id: ctx.userId, actor_name: ctx.name, actor_role: ctx.roleName });
  let problem: string | null = null;
  for (const item of items) {
    if (item.added) {
      if (!item.start || !item.end) continue;
      const { data: created, error } = await supabaseAdmin
        .from("liaison_cases")
        .insert({
          title: item.title,
          project_id: projectId,
          owner_id: item.owner_id || ctx.userId,
          start_date: item.start,
          end_date: item.end,
          target_date: item.end,
          original_start_date: item.start,
          original_end_date: item.end,
          priority: "Medium",
          status: "Open",
          approval_status: "DRAFT",
          current_version_no: 1,
          created_by: ctx.userId,
        })
        .select("id, case_no")
        .single();
      if (error || !created) {
        problem = `Could not add ${item.title}: ${error?.message || "not saved"}`;
        break;
      }
      entry(String(created.id), "Milestone created", "Milestone", null, `${created.case_no} ${item.title}`);
      continue;
    }
    if (item.removed) {
      const { error } = await supabaseAdmin.from("liaison_cases").update({ is_deleted: true, updated_at: nowIso }).eq("id", item.id).eq("project_id", projectId);
      if (error) {
        problem = `Could not remove ${item.case_no}: ${error.message}`;
        break;
      }
      await supabaseAdmin.from("liaison_daily_work_logs").update({ is_deleted: true, updated_at: nowIso }).eq("case_id", item.id).eq("is_deleted", false);
      entry(item.id, "Milestone removed", "Milestone", `${item.case_no} ${item.title}`, "Removed");
      continue;
    }
    if (!item.start || !item.end) continue;
    const { data: updated, error } = await supabaseAdmin
      .from("liaison_cases")
      .update({
        start_date: item.start,
        end_date: item.end,
        target_date: item.end,
        original_start_date: item.start,
        original_end_date: item.end,
        owner_id: item.owner_id || undefined,
        ...parentPatch(item),
        updated_at: nowIso,
      })
      .eq("id", item.id)
      .eq("project_id", projectId)
      .eq("is_deleted", false)
      .neq("approval_status", "APPROVED")
      .select("id");
    if (error || !updated?.length) {
      problem = error ? `Could not save ${item.case_no}: ${error.message}` : `${item.case_no} was changed by someone else. Reload the page and try again.`;
      break;
    }
    for (const st of item.stages || []) {
      if (st.closed || !UUID_RE.test(st.id) || !st.planned_start || !st.planned_end) continue;
      const { error: stErr } = await supabaseAdmin
        .from("liaison_case_stages")
        .update({ planned_start: st.planned_start, planned_end: st.planned_end, ...(st.stretched ? { duration_days: st.days } : {}), updated_at: nowIso })
        .eq("id", st.id)
        .eq("case_id", item.id);
      if (stErr) problem = `Could not save stage "${st.name}": ${stErr.message}`;
    }
    if (item.parents_changed) entry(item.id, "Milestone updated", "Parent milestone", null, names(batchParentIds(item)));
    if (item.start !== item.base_start) entry(item.id, "Milestone updated", "Start date", formatTenantDate(item.base_start), formatTenantDate(item.start));
    if (item.end !== item.base_end) entry(item.id, "Milestone updated", "End date", formatTenantDate(item.base_end), formatTenantDate(item.end));
    if (item.owner_id !== item.base_owner_id) entry(item.id, "Milestone updated", "Owner", item.base_owner_name || "—", item.owner_name || "—");
    if (problem) break;
  }
  if (audit.length) {
    const { error } = await supabaseAdmin.from("liaison_audit_logs").insert(audit);
    if (error) console.error("[liaison] audit insert failed", error.message);
  }
  return problem;
}

/** Writes an approved schedule revision: dates, stages, the new version, and the closed request. */
async function applyScheduleBatch(
  ctx: NonNullable<Awaited<ReturnType<typeof loadBatchCtx>>>,
  reqRow: { id: string; requester_id: string | null },
  p: ScheduleBatchPayload,
  cleanNote: string,
  approvedTriggerDays: number | undefined,
  selfApproved: boolean
): Promise<void> {
  const nowIso = new Date().toISOString();
  // Recompute exact cascade server-side with approver's final trigger days
  const computed = computeCascadeChain(
    p.items || [],
    p.base_start_date || todayIST(),
    typeof approvedTriggerDays === "number"
      ? { caseId: p.trigger_case_id, days: Math.max(1, approvedTriggerDays) }
      : undefined
  );

  // New milestones, and ones not approved yet, take their dates without a version.
  const { data: phaseRows } = await supabaseAdmin
    .from("liaison_cases")
    .select("id, start_date, end_date, target_date, owner_id, approval_status")
    .in("id", computed.chain.map((x) => x.id).filter((id) => UUID_RE.test(id)));
  const savedRow = new Map((phaseRows || []).map((r) => [String(r.id), r]));
  const isOpenItem = (x: BatchMilestoneItem) => x.added || (savedRow.has(x.id) && milestonePhase(savedRow.get(x.id)?.approval_status) !== "approved");
  await saveOpenItems(
    ctx,
    p.project_id,
    computed.chain.filter((x) => !x.closed && isOpenItem(x) && (x.added || scheduleItemChanged(x, savedRow.get(x.id)))),
    computed.chain,
    cleanNote || p.reason
  );

  // Apply atomic updates strictly to OPEN milestones & OPEN stages; closed items remain frozen!
  for (const item of computed.chain) {
    if (item.closed || isOpenItem(item)) continue;

    if (item.removed && UUID_RE.test(item.id)) {
      // Soft-delete milestone + linked daily activities (Recycle Bin safe)
      await supabaseAdmin.from("liaison_cases").update({ is_deleted: true, updated_at: nowIso }).eq("id", item.id);
      await supabaseAdmin
        .from("liaison_daily_work_logs")
        .update({ is_deleted: true, updated_at: nowIso })
        .eq("case_id", item.id)
        .eq("is_deleted", false);
      continue;
    }

    if (!UUID_RE.test(item.id) || !item.start || !item.end) continue;

    const origEnd = item.base_end || item.end;
    const extDays = Math.max(0, diffIsoDays(origEnd, item.end));
    await supabaseAdmin
      .from("liaison_cases")
      .update({
        start_date: item.start,
        end_date: item.end,
        target_date: item.end,
        owner_id: item.owner_id || undefined,
        ...parentPatch(item),
        ...(extDays > 0
          ? {
              // Without an approver the original date stays, so small extensions add up towards the day limits.
              ...(selfApproved ? {} : { original_end_date: origEnd }),
              extended_end_date: item.end,
              extended_days: extDays,
              last_extended_at: nowIso,
              last_extended_by: ctx.userId,
            }
          : {}),
        updated_at: nowIso,
      })
      .eq("id", item.id);

    // Update open stages only (closed/Done stages remain frozen!)
    for (const st of item.stages || []) {
      if (st.closed || !UUID_RE.test(st.id)) continue;
      if (st.planned_start && st.planned_end) {
        await supabaseAdmin
          .from("liaison_case_stages")
          .update({
            planned_start: st.planned_start,
            planned_end: st.planned_end,
            ...(st.stretched ? { duration_days: st.days } : {}),
            updated_at: nowIso,
          })
          .eq("id", st.id)
          .eq("case_id", item.id);
      }
    }

    // Stamp the EXACT SAME version_no across every open milestone in the batch
    await snapshotMilestoneVersion({
      caseId: item.id,
      versionNo: p.target_version_no,
      reason:
        cleanNote ||
        p.reason ||
        `Batch schedule approval v${p.target_version_no} (${formatTenantDate(item.start)} → ${formatTenantDate(item.end)})`,
      requestedDays: item.id === p.trigger_case_id ? p.trigger_requested_days - (item.base_days || 0) : null,
      approvedDays:
        item.id === p.trigger_case_id
          ? (approvedTriggerDays ?? p.trigger_requested_days) - (item.base_days || 0)
          : item.shift_days ?? null,
      approvedBy: ctx.userId,
      approvedByName: ctx.name,
    });
  }

  await supabaseAdmin
    .from("liaison_approval_requests")
    .update({
      status: "Approved",
      decision_note: cleanNote || (selfApproved ? "Within the day limit that needs no approval" : "Approved batch schedule revision"),
      decided_by: ctx.userId,
      decided_at: nowIso,
      payload_json: {
        ...p,
        trigger_approved_days: approvedTriggerDays ?? p.trigger_requested_days,
        items: computed.chain,
      },
      updated_at: nowIso,
    })
    .eq("id", reqRow.id);

  if (reqRow.requester_id && !selfApproved) {
    try {
      const { dispatchNotification } = await import("@/lib/actions/notifications");
      await dispatchNotification(
        String(reqRow.requester_id),
        `Schedule batch approved: ${p.project_name} (v${p.target_version_no})`,
        `${ctx.name} approved the schedule revision for ${p.project_name} as v${p.target_version_no}.${cleanNote ? ` Remark: ${cleanNote}` : ""}`,
        `/liaison/projects/${p.project_id}/schedule`,
        "LIAISON",
        "LIAISON_BATCH_APPROVED",
        {
          project_name: p.project_name,
          version: `v${p.target_version_no}`,
          decision: "Approved",
          approver_name: ctx.name,
          remark: cleanNote || "Approved batch schedule revision",
          milestone_count: String(computed.openImpactedCount),
        }
      );
    } catch {
      // Non-blocking notification
    }
  }

  revalidatePath("/liaison/approvals");
  revalidatePath("/liaison/milestones");
  revalidatePath("/liaison/timeline");
  revalidatePath("/liaison/reports");
  revalidatePath(`/liaison/projects/${p.project_id}/schedule`);
}

/** The schedule revision of this project that still waits for a decision, if there is one. */
async function pendingScheduleRequestNo(projectId: string): Promise<string | null> {
  const { data } = await supabaseAdmin
    .from("liaison_approval_requests")
    .select("request_no")
    .eq("project_id", projectId)
    .eq("request_type", "DUE_DATE_EXTENSION")
    .eq("status", "Pending")
    .eq("payload_json->>kind", "SCHEDULE_BATCH_REVISION")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ? String(data.request_no) : null;
}

export interface MilestoneScheduleData {
  items: BatchMilestoneItem[];
  baseStartDate: string;
  /** A schedule revision of this project is waiting, so dates cannot change until it is decided. */
  pendingRequestNo: string | null;
}

/** The project's schedule for the milestone page, so new dates show what moves with them before saving. */
export async function getMilestoneScheduleData(projectId: string): Promise<Result<MilestoneScheduleData>> {
  const res = await getProjectScheduleEditorData(projectId);
  if (!res.success) return res;
  return ok({ items: res.data.items, baseStartDate: res.data.baseStartDate, pendingRequestNo: await pendingScheduleRequestNo(projectId) });
}

/**
 * Changes one milestone's dates, and its parents with them, from the milestone page. Linked
 * milestones and open stages move along. Milestones not approved yet are saved at once; for
 * approved ones the change is a schedule revision and follows the approval day limits.
 */
export async function changeMilestoneDates(input: {
  caseId: string;
  start: string;
  end: string;
  parentIds: string[];
  reason: string;
}): Promise<Result<{ outcome: "applied" | "sent"; requestNo: string | null; movedCount: number }>> {
  const ctx = await loadBatchCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const caseId = String(input.caseId || "");
  if (!UUID_RE.test(caseId)) return fail("This milestone was not found.");
  const reason = String(input.reason || "").trim();
  if (!reason) return fail("Give a reason for moving the dates.");
  const { data: row } = await supabaseAdmin.from("liaison_cases").select("project_id").eq("id", caseId).eq("is_deleted", false).maybeSingle();
  if (!row || !inProjectScope(ctx, String(row.project_id))) return fail("This milestone was not found.");
  const projectId = String(row.project_id);
  if (!(await canLiaison(ctx.userId, "LIAISON_CASE_EDIT", { project_id: projectId }))) return fail("Your role cannot edit milestones.");

  const [loaded, waiting] = await Promise.all([getProjectScheduleEditorData(projectId), pendingScheduleRequestNo(projectId)]);
  if (!loaded.success) return loaded;
  if (waiting) return fail(`Schedule revision ${waiting} is waiting for approval. Change the dates once it is decided.`);
  const { items, baseStartDate, project, currentVersionNo } = loaded.data;
  const target = items.find((x) => x.id === caseId);
  const plan = planMilestoneDateChange(items, { caseId, start: input.start, end: input.end, parentIds: (input.parentIds || []).map(String) }, baseStartDate);
  if (!plan.ok) return fail(plan.error);
  if (!plan.moved.length) return fail("The dates are the same as the saved ones.");

  const edited = plan.items.find((x) => x.id === caseId)!;
  const names = (ids: string[]) => ids.map((id) => items.find((x) => x.id === id)?.case_no || "—").join(", ") || "none";
  const parentNote = edited.parents_changed && !/parent milestone/i.test(reason) ? `${edited.case_no} parent milestone: ${names(batchParentIds(target!))} → ${names(batchParentIds(edited))}. ` : "";

  const res = await submitProjectScheduleBatch({
    projectId,
    projectName: project.name,
    baseVersionNo: currentVersionNo,
    baseStartDate,
    triggerCaseId: caseId,
    reason: `${parentNote}${reason}`,
    items: plan.items,
    baseItems: items,
  });
  if (!res.success) return res;
  revalidatePath(`/liaison/cases/${caseId}`);
  return ok({ outcome: res.data.applied ? "applied" : "sent", requestNo: res.data.requestNo || null, movedCount: plan.moved.length });
}
