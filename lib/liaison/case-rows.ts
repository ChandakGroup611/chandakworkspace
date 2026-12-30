import { isClosedCaseStatus } from "@/lib/liaison/constants";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { todayIST } from "@/lib/utils/date-utils";
import { buildTracker, type StepKind } from "@/lib/liaison/tracker";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** One milestone row of the Milestones list (journey, current step, ball, finish forecast). */
export interface CaseRow {
  id: string;
  case_no: string;
  title: string;
  project_id: string;
  project_name: string;
  type_name: string | null;
  owner_id?: string | null;
  owner_name: string | null;
  status: string;
  approval_status?: string | null;
  /** 1 or 2 while the milestone waits for approval. */
  approval_level?: number | null;
  /** Sent back by an approver and not sent again yet. */
  approval_sent_back?: boolean;
  parent_case_id?: string | null;
  parent_case_ids?: string[];
  priority: string;
  target_date: string | null;
  start_date?: string | null;
  end_date?: string | null;
  original_start_date: string | null;
  original_end_date: string | null;
  extended_start_date: string | null;
  extended_end_date: string | null;
  extended_days: number;
  extension_count: number;
  last_extended_at: string | null;
  last_extended_by_name: string | null;
  stages_total: number;
  stages_done: number;
  current_stage: string | null;
  open_tasks: number;
  overdue_stages: number;
  /** Mini step tracker for the list: one entry per stage, in order. */
  track: { kind: StepKind; status: string; key: boolean; current: boolean; name: string }[];
  /** Whose move it is on the current step, and whether that is an authority. */
  ball: string | null;
  ball_is_authority: boolean;
  /** Authorities holding other open steps (steps can run side by side). */
  also_with: string[];
  /** Days the current step is past its plan. */
  slip_days: number;
  planned_end: string | null;
  forecast_end: string | null;
}

/**
 * Milestones list rows, without a user check: the caller decides the scope.
 * projectIds null = every project; caseIds narrows to those milestones.
 */
export async function loadCaseRows(projectIds: string[] | null, caseIds?: string[]): Promise<{ error: string | null; rows: CaseRow[] }> {
  let q = supabaseAdmin
    .from("liaison_cases")
    .select("id, case_no, title, project_id, owner_id, parent_case_id, parent_case_ids, approval_status, status, priority, start_date, end_date, target_date, original_start_date, original_end_date, extended_start_date, extended_end_date, extended_days, extension_count, last_extended_at, last_extended_by, project:liaison_projects(name), type:liaison_types(name), owner:user_master!liaison_cases_owner_id_fkey(full_name)")
    .eq("is_deleted", false)
    .order("case_no");
  if (projectIds) q = q.in("project_id", projectIds.length ? projectIds : ["00000000-0000-0000-0000-000000000000"]);
  if (caseIds) q = q.in("id", caseIds.length ? caseIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data, error } = await q;
  if (error) return { error: error.message, rows: [] };
  const extIds = Array.from(new Set((data || []).map((c: any) => c?.last_extended_by).filter(Boolean)));
  const extMap = new Map<string, string>();
  if (extIds.length > 0) {
    const { data: extUsers } = await supabaseAdmin.from("user_master").select("id, full_name").in("id", extIds);
    (extUsers || []).forEach((u: any) => {
      if (u?.id && u?.full_name) extMap.set(String(u.id), String(u.full_name));
    });
  }
  const ids = (data || []).map((c) => c.id);
  // The approval step is read on its own, so the list still loads if it can't be read.
  const approvalOf = new Map<string, { level: number; sentBack: boolean }>();
  const inApproval = (data || []).filter((c) => c.approval_status !== "APPROVED").map((c) => c.id);
  for (let i = 0; i < inApproval.length; i += 200) {
    const { data: steps } = await supabaseAdmin.from("liaison_cases").select("id, approval_level, approval_note").in("id", inApproval.slice(i, i + 200));
    (steps || []).forEach((x) => approvalOf.set(String(x.id), { level: Number(x.approval_level || 1), sentBack: !!x.approval_note }));
  }
  const none = ["00000000-0000-0000-0000-000000000000"];
  const [stages, tasks] = await Promise.all([
    supabaseAdmin.from("liaison_case_stages").select("id, case_id, seq, name, status, planned_start, planned_end, actual_start, actual_end, is_milestone, plan_status, responsible_party, owner_id, authority:liaison_authorities(name)").in("case_id", ids.length ? ids : none).order("seq"),
    supabaseAdmin.from("liaison_tasks").select("case_id, status").eq("is_deleted", false).in("case_id", ids.length ? ids : none),
  ]);
  const stageOwnerIds = Array.from(new Set((stages.data || []).map((s: any) => s?.owner_id).filter(Boolean)));
  const stageOwners = new Map<string, string>();
  if (stageOwnerIds.length) {
    const { data: so } = await supabaseAdmin.from("user_master").select("id, full_name").in("id", stageOwnerIds);
    (so || []).forEach((u: any) => u?.id && u?.full_name && stageOwners.set(String(u.id), String(u.full_name)));
  }
  const today = todayIST();
  const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
  return {
    error: null,
    rows: (data || []).map((c: Record<string, unknown>) => {
      const st = (stages.data || []).filter((s) => s.case_id === c.id);
      const done = st.filter((s) => s.status === "Done" || s.status === "Skipped");
      const current = st.find((s) => s.status !== "Done" && s.status !== "Skipped");
      const tr = buildTracker(
        st.map((s) => ({
          id: String(s.id), seq: Number(s.seq), name: String(s.name), status: String(s.status), is_milestone: Boolean(s.is_milestone),
          planned_start: s.planned_start || null, planned_end: s.planned_end || null, actual_start: s.actual_start || null, actual_end: s.actual_end || null,
          owner_name: (s.owner_id && stageOwners.get(String(s.owner_id))) || null, responsible_party: s.responsible_party || null, authority_name: one(s.authority as { name: string } | { name: string }[] | null)?.name || null,
          approver_name: null, plan_status: s.plan_status || null, depends_on_stage_ids: [],
        })),
        today
      );
      const cur = tr.currentIndex >= 0 ? tr.steps[tr.currentIndex] : null;
      const ownerName = one(c.owner as { full_name: string } | null)?.full_name || null;
      const caseOpen = !isClosedCaseStatus(c.status);
      const waitingWith = Array.from(new Set(tr.steps.filter((x) => x.kind === "waiting").map((x) => x.ball)));
      const ball = caseOpen && cur ? (cur.ball === "Owner not set" ? ownerName : cur.ball) : null;
      return {
        id: String(c.id),
        case_no: String(c.case_no),
        title: String(c.title),
        project_id: String(c.project_id),
        owner_id: c.owner_id ? String(c.owner_id) : null,
        project_name: one(c.project as { name: string } | null)?.name || "—",
        type_name: one(c.type as { name: string } | null)?.name || null,
        owner_name: one(c.owner as { full_name: string } | null)?.full_name || null,
        status: String(c.status),
        approval_status: c.approval_status ? String(c.approval_status) : null,
        approval_level: c.approval_status === "PENDING" ? approvalOf.get(String(c.id))?.level ?? 1 : null,
        approval_sent_back: c.approval_status === "DRAFT" && !!approvalOf.get(String(c.id))?.sentBack,
        parent_case_id: c.parent_case_id ? String(c.parent_case_id) : null,
        parent_case_ids: Array.isArray(c.parent_case_ids) && c.parent_case_ids.length
          ? (c.parent_case_ids as unknown[]).map(String)
          : c.parent_case_id
            ? [String(c.parent_case_id)]
            : [],
        priority: String(c.priority),
        target_date: (c.target_date as string) || null,
        start_date: (c.start_date as string) || null,
        end_date: (c.end_date as string) || null,
        original_start_date: (c.original_start_date as string) || null,
        original_end_date: (c.original_end_date as string) || null,
        extended_start_date: (c.extended_start_date as string) || null,
        extended_end_date: (c.extended_end_date as string) || null,
        extended_days: Number(c.extended_days || 0),
        extension_count: Number(c.extension_count || 0),
        last_extended_at: (c.last_extended_at as string) || null,
        last_extended_by_name: c.last_extended_by ? (extMap.get(String(c.last_extended_by)) || null) : null,
        stages_total: st.length,
        stages_done: done.length,
        current_stage: current ? `${current.seq}. ${current.name}` : null,
        open_tasks: (tasks.data || []).filter((t) => t.case_id === c.id && t.status !== "Done").length,
        overdue_stages: st.filter((s) => s.status !== "Done" && s.status !== "Skipped" && s.planned_end && s.planned_end < today).length,
        track: tr.steps.map((x) => ({ kind: x.kind, status: x.status, key: x.isKey, current: x.isCurrent, name: `${x.seq}. ${x.name} · ${x.state}` })),
        ball,
        ball_is_authority: caseOpen && waitingWith.length > 0,
        also_with: caseOpen ? waitingWith.filter((w) => w !== ball) : [],
        slip_days: tr.slipDays,
        planned_end: tr.plannedEnd,
        forecast_end: tr.forecastEnd,
      };
    }),
  };
}
