import { randomBytes } from "crypto";
import ExcelJS from "exceljs";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { loadCaseRows, type CaseRow } from "@/lib/liaison/case-rows";
import { addDaysYYYYMMDD, formatTenantDate, todayIST } from "@/lib/utils/date-utils";
import { escapeHtml } from "@/lib/email/email-renderer";
import { milestoneTone as appMilestoneTone, stageTone, statusTone } from "@/components/liaison/statusColors";
import { computeDateSla, computeWorkloadBand, type SlaHealthLabel, type WorkloadBand } from "@/lib/liaison/constants";
import { getModuleScopedUsers } from "@/lib/permissions/module-users";
import { isCorporateEmailDomain } from "@/lib/email/recipient-policy";

/*
 * Liaison scheduled email reports.
 *
 * A schedule says who gets the report (To and CC), when (daily, weekly or monthly at a time of
 * day, India time), which milestones and tasks it covers, and which parts it holds. Schedules are
 * kept as JSON in core_module_settings (liaison, report_schedules), so no database change is needed.
 * The app's own job loop (lib/server/meet-scheduler.ts) calls runDueReportSchedules() every
 * 10 minutes; each schedule goes out once per slot (its date), marked before it is sent.
 */

const STORE = { module_key: "liaison", key: "report_schedules" } as const;
const MAX_HISTORY = 20;

export type Frequency = "daily" | "weekly" | "monthly";
/** Which app view the email's button opens (authenticated @chandakgroup.com access only). */
export type LinkView = "timeline" | "dashboard" | "list" | "daily-tracker" | "performance";

export interface ReportRun {
  at: string;
  kind: "scheduled" | "now" | "test";
  ok: boolean;
  recipients: number;
  error?: string;
}

export interface ReportSchedule {
  id: string;
  name: string;
  active: boolean;
  to: string[];
  cc: string[];
  frequency: Frequency;
  /** Weekly: days of the week, 0 = Sunday. */
  days: number[];
  /** Monthly: day of the month, 1 to 31 (a short month uses its last day). */
  day_of_month: number;
  /** Time of day, India time, HH:MM. */
  time: string;
  filters: { project_ids: string[]; owner_ids: string[]; case_ids: string[]; include_closed: boolean };
  sections: {
    summary: boolean;
    stages: boolean;
    tasks: boolean;
    daily_tracker?: boolean;
    extensions?: boolean;
    performance?: boolean;
    attach_excel?: boolean;
  };
  tasks: { overdue: boolean; due_soon: boolean; open: boolean };
  link_view: LinkView;
  created_by: string | null;
  created_by_name: string | null;
  updated_at: string;
  /** The last slot (YYYY-MM-DD) a scheduled send went out for. */
  last_slot: string | null;
  last_sent_at: string | null;
  history: ReportRun[];
}

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

export function cleanEmails(list: unknown): string[] {
  const arr = Array.isArray(list) ? list : String(list || "").split(/[,;\s]+/);
  return Array.from(new Set(arr.map((x) => String(x).trim().toLowerCase()).filter(Boolean)));
}

export function badEmails(list: string[]): string[] {
  return list.filter((e) => !EMAIL_RE.test(e));
}

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

export async function readSchedules(): Promise<ReportSchedule[]> {
  const { data } = await supabaseAdmin.from("core_module_settings").select("value_json").eq("module_key", STORE.module_key).eq("key", STORE.key).maybeSingle();
  const v = (data?.value_json || {}) as { schedules?: ReportSchedule[] };
  return Array.isArray(v.schedules) ? v.schedules.map(normalise) : [];
}

export async function writeSchedules(list: ReportSchedule[], userId: string | null): Promise<string | null> {
  const { error } = await supabaseAdmin
    .from("core_module_settings")
    .upsert({ ...STORE, value_json: { schedules: list }, updated_by: userId, updated_at: new Date().toISOString() }, { onConflict: "module_key,key" });
  return error ? error.message : null;
}

function normalise(s: Partial<ReportSchedule>): ReportSchedule {
  return {
    id: String(s.id || ""),
    name: String(s.name || "Liaison report"),
    active: s.active !== false,
    to: cleanEmails(s.to),
    cc: cleanEmails(s.cc),
    frequency: s.frequency === "weekly" || s.frequency === "monthly" ? s.frequency : "daily",
    days: Array.isArray(s.days) ? s.days.map(Number).filter((d) => d >= 0 && d <= 6) : [1],
    day_of_month: Math.min(31, Math.max(1, Number(s.day_of_month) || 1)),
    time: /^\d{2}:\d{2}$/.test(String(s.time)) ? String(s.time) : "09:00",
    // Reports go out without filters (owner, picked milestones, closed); the linked page filters.
    // project_ids only holds the projects of a creator limited to some projects.
    filters: {
      project_ids: Array.isArray(s.filters?.project_ids) ? s.filters!.project_ids.map(String) : [],
      owner_ids: [],
      case_ids: [],
      include_closed: true,
    },
    sections: {
      summary: s.sections?.summary !== false,
      stages: s.sections?.stages !== false,
      tasks: s.sections?.tasks !== false,
      daily_tracker: Boolean(s.sections?.daily_tracker),
      extensions: Boolean(s.sections?.extensions),
      performance: Boolean(s.sections?.performance),
      attach_excel: Boolean(s.sections?.attach_excel),
    },
    tasks: { overdue: s.tasks?.overdue !== false, due_soon: s.tasks?.due_soon !== false, open: Boolean(s.tasks?.open) },
    link_view:
      s.link_view === "dashboard" || s.link_view === "list" || s.link_view === "daily-tracker" || s.link_view === "performance"
        ? s.link_view
        : "timeline",
    created_by: s.created_by ?? null,
    created_by_name: s.created_by_name ?? null,
    updated_at: String(s.updated_at || new Date().toISOString()),
    last_slot: s.last_slot ?? null,
    last_sent_at: s.last_sent_at ?? null,
    history: Array.isArray(s.history) ? s.history.slice(0, MAX_HISTORY) : [],
  };
}

export function withRun(s: ReportSchedule, run: ReportRun): ReportSchedule {
  return { ...s, history: [run, ...s.history].slice(0, MAX_HISTORY), last_sent_at: run.ok ? run.at : s.last_sent_at };
}

/* ------------------------------------------------------------------ */
/* Timing (India time)                                                 */
/* ------------------------------------------------------------------ */

function istNow(now = new Date()) {
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  return { date: ist.toISOString().slice(0, 10), minutes: ist.getUTCHours() * 60 + ist.getUTCMinutes(), dow: ist.getUTCDay(), dom: ist.getUTCDate() };
}

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const lastDayOfMonth = (date: string) => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate();

/** True when the schedule runs on this India-time date. */
export function runsOn(s: Pick<ReportSchedule, "frequency" | "days" | "day_of_month">, date: string): boolean {
  const d = new Date(`${date}T12:00:00Z`);
  if (s.frequency === "daily") return true;
  if (s.frequency === "weekly") return s.days.includes(d.getUTCDay());
  return d.getUTCDate() === Math.min(s.day_of_month, lastDayOfMonth(date));
}

/** The slot (date) due now, if any: today's run time has passed and it was not sent yet. */
export function dueSlot(s: ReportSchedule, now = new Date()): string | null {
  if (!s.active || !s.to.length) return null;
  const n = istNow(now);
  if (!runsOn(s, n.date) || n.minutes < toMinutes(s.time)) return null;
  return s.last_slot === n.date ? null : n.date;
}

/** When a schedule is saved after today's time has passed, its first send is the next slot, not right away. */
export function slotToSkip(s: ReportSchedule, now = new Date()): string | null {
  const n = istNow(now);
  return runsOn(s, n.date) && n.minutes >= toMinutes(s.time) ? n.date : null;
}

/** Next send, as an India-time date and time, for the list. */
export function nextSend(s: ReportSchedule, now = new Date()): string | null {
  if (!s.active) return null;
  const n = istNow(now);
  for (let i = 0; i < 62; i++) {
    const date = addDaysYYYYMMDD(n.date, i) || n.date;
    if (!runsOn(s, date)) continue;
    if (i === 0 && (n.minutes >= toMinutes(s.time) || s.last_slot === date)) continue;
    return `${date} ${s.time}`;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* The report's data                                                   */
/* ------------------------------------------------------------------ */

type Row = Record<string, unknown>;

export interface ReportDailyRow {
  id: string;
  task_id: string | null;
  task_no: number | null;
  title: string;
  project_id: string;
  project_name: string;
  sub_project_name: string | null;
  owner_id: string;
  owner_name: string;
  priority: string;
  status: string;
  start_date: string;
  due_date: string;
  extended_days: number;
  tat_days: number;
  plan_days: number;
  sla_label: SlaHealthLabel;
}

export interface ReportData {
  today: string;
  milestones: {
    id: string;
    case_no: string;
    title: string;
    project: string;
    project_id: string;
    owner: string;
    status: string;
    route: string | null;
    start_date: string | null;
    target_date: string | null;
    start: string | null;
    end: string | null;
    done: number;
    total: number;
    behind: boolean;
    stages: { id: string; task_statuses: string[]; responsible_party: string | null; is_milestone: boolean; seq: number; name: string; owner: string; start: string | null; end: string | null; actual_end: string | null; status: string; late_days: number }[];
  }[];
  tasks: { id: string; task_no: number; title: string; milestone: string; owner: string; priority: string; due: string | null; status: string; bucket: "Overdue" | "Due soon" | "Open" }[];
  daily?: {
    total: number;
    on_time: number;
    extended: number;
    breached: number;
    projects: { project_id: string; project_name: string; total: number; on_time: number; extended: number; breached: number }[];
    rows: ReportDailyRow[];
  };
  extensions?: {
    id: string;
    request_no: string;
    request_type: string;
    title: string;
    project_name: string;
    requester_name: string;
    current_step_seq: number;
    total_steps: number;
    current_due: string | null;
    requested_due: string | null;
    add_days: number | null;
    reason: string | null;
  }[];
  performance?: {
    capacity: number;
    overloaded_count: number;
    officers: {
      user_id: string;
      user_name: string;
      active_count: number;
      capacity: number;
      overdue_count: number;
      workload: WorkloadBand;
      completed: number;
      orig_sla_pct: number;
      approved_sla_pct: number;
      ext_count: number;
      ext_days: number;
      daily_log_pct: number;
    }[];
  };
}

const closedStage = (s: string) => s === "Done" || s === "Skipped";
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

export async function buildReportData(s: ReportSchedule): Promise<ReportData> {
  const today = todayIST();
  let q = supabaseAdmin
    .from("liaison_cases")
    .select("*")
    .eq("is_deleted", false)
    .order("case_no");
  if (s.filters.project_ids.length) q = q.in("project_id", s.filters.project_ids);
  if (s.filters.owner_ids.length) q = q.in("owner_id", s.filters.owner_ids);
  if (s.filters.case_ids.length) q = q.in("id", s.filters.case_ids);
  if (!s.filters.include_closed) q = q.not("status", "in", "(Closed,Dropped)");
  const { data: cases } = await q;
  const caseRows = (cases || []) as Row[];
  const caseIds = caseRows.map((c) => String(c.id));
  const none = ["00000000-0000-0000-0000-000000000000"];

  const wantTasks = s.sections.tasks && (s.tasks.overdue || s.tasks.due_soon || s.tasks.open);
  let tq = supabaseAdmin.from("liaison_tasks").select("id, task_no, title, owner_id, case_id, project_id, priority, due_date, status").eq("is_deleted", false).neq("status", "Done").order("due_date");
  if (s.filters.case_ids.length || s.filters.owner_ids.length) tq = tq.in("case_id", caseIds.length ? caseIds : none);
  else if (s.filters.project_ids.length) tq = tq.in("project_id", s.filters.project_ids);

  const [{ data: stages }, { data: tasks }, { data: projects }, { data: stageTasks }] = await Promise.all([
    supabaseAdmin
      .from("liaison_case_stages")
      .select("id, case_id, seq, name, responsible_party, is_milestone, owner_id, planned_start, planned_end, actual_end, status")
      .in("case_id", caseIds.length ? caseIds : none)
      .order("seq"),
    wantTasks ? tq : Promise.resolve({ data: [] as Row[] }),
    supabaseAdmin.from("liaison_projects").select("id, name"),
    supabaseAdmin.from("liaison_tasks").select("stage_id, status").in("case_id", caseIds.length ? caseIds : none).eq("is_deleted", false).not("stage_id", "is", null).limit(10000),
  ]);
  const taskStatuses = new Map<string, string[]>();
  for (const t of (stageTasks || []) as Row[]) {
    const list = taskStatuses.get(String(t.stage_id)) || [];
    list.push(String(t.status));
    taskStatuses.set(String(t.stage_id), list);
  }
  const stageRows = (stages || []) as Row[];
  const taskRows = (tasks || []) as Row[];

  const userIds = Array.from(new Set([...caseRows.map((c) => c.owner_id), ...stageRows.map((x) => x.owner_id), ...taskRows.map((t) => t.owner_id)].filter(Boolean).map(String)));
  const { data: users } = userIds.length ? await supabaseAdmin.from("user_master").select("id, full_name, email").in("id", userIds) : { data: [] as Row[] };
  const nameOf = new Map(((users || []) as Row[]).map((u) => [String(u.id), String(u.full_name || u.email || "")]));
  const projectOf = new Map(((projects || []) as Row[]).map((p) => [String(p.id), String(p.name)]));
  const caseNo = new Map(caseRows.map((c) => [String(c.id), String(c.case_no)]));

  const milestones = caseRows.map((c) => {
    const own = stageRows.filter((x) => String(x.case_id) === String(c.id));
    const st = own.map((x) => {
      const end = (x.planned_end as string) || null;
      const open = !closedStage(String(x.status));
      return {
        id: String(x.id),
        task_statuses: taskStatuses.get(String(x.id)) || [],
        responsible_party: (x.responsible_party as string) || null,
        is_milestone: Boolean(x.is_milestone),
        seq: Number(x.seq),
        name: String(x.name),
        owner: nameOf.get(String(x.owner_id)) || "—",
        start: (x.planned_start as string) || null,
        end,
        actual_end: (x.actual_end as string) || null,
        status: String(x.status),
        late_days: open && end && end < today ? dayDiff(end, today) : 0,
      };
    });
    const closed = c.status === "Closed" || c.status === "Dropped";
    const target = (c.end_date as string) || (c.target_date as string) || null;
    const starts = st.map((x) => x.start).filter(Boolean) as string[];
    const ends = st.flatMap((x) => [x.end, x.actual_end]).filter(Boolean) as string[];
    return {
      id: String(c.id),
      case_no: String(c.case_no),
      title: String(c.title),
      project: projectOf.get(String(c.project_id)) || "—",
      project_id: String(c.project_id),
      owner: nameOf.get(String(c.owner_id)) || "—",
      status: String(c.status),
      route: (c.route as string) || null,
      start_date: (c.start_date as string) || null,
      target_date: (c.target_date as string) || (c.end_date as string) || null,
      start: starts.sort()[0] || (c.start_date as string) || null,
      end: ends.sort()[ends.length - 1] || target,
      done: st.filter((x) => closedStage(x.status)).length,
      total: st.length,
      behind: !closed && (st.some((x) => x.late_days > 0) || (!!target && target < today)),
      stages: st,
    };
  });

  const soon = addDaysYYYYMMDD(today, 7) || today;
  const outTasks: ReportData["tasks"] = [];
  for (const t of taskRows) {
    const due = (t.due_date as string) || null;
    const bucket: "Overdue" | "Due soon" | "Open" = due && due < today ? "Overdue" : due && due <= soon ? "Due soon" : "Open";
    if ((bucket === "Overdue" && !s.tasks.overdue) || (bucket === "Due soon" && !s.tasks.due_soon) || (bucket === "Open" && !s.tasks.open)) continue;
    outTasks.push({
      id: String(t.id),
      task_no: Number(t.task_no),
      title: String(t.title),
      milestone: t.case_id ? caseNo.get(String(t.case_id)) || "" : "",
      owner: nameOf.get(String(t.owner_id)) || "—",
      priority: String(t.priority || "Medium"),
      due,
      status: String(t.status),
      bucket,
    });
  }
  const order = { Overdue: 0, "Due soon": 1, Open: 2 };
  outTasks.sort((a, b) => order[a.bucket] - order[b.bucket] || String(a.due || "9").localeCompare(String(b.due || "9")));

  let daily: ReportData["daily"] = undefined;
  let extensions: ReportData["extensions"] = undefined;
  let performance: ReportData["performance"] = undefined;

  const needDaily = Boolean(s.sections.daily_tracker);
  const needExt = Boolean(s.sections.extensions);
  const needPerf = Boolean(s.sections.performance);

  if (needDaily || needExt || needPerf) {
    const projectIdsFilter = s.filters.project_ids.length ? s.filters.project_ids : null;

    const [dailyTasksRes, extReqsRes, dailyLogsRes, extSetRes, scopedUsers] = await Promise.all([
      needDaily || needPerf
        ? (() => {
            let qAll = supabaseAdmin
              .from("liaison_tasks")
              .select("id, task_no, title, status, priority, project_id, sub_project_id, owner_id, start_date, due_date, original_end_date, extended_days, extension_count, completed_at, approval_status")
              .eq("is_deleted", false)
              .is("parent_task_id", null)
              .order("due_date", { ascending: true })
              .limit(1000);
            if (projectIdsFilter) qAll = qAll.in("project_id", projectIdsFilter);
            return qAll;
          })()
        : Promise.resolve({ data: [] as Row[] }),
      needExt
        ? (() => {
            let qr = supabaseAdmin
              .from("liaison_approval_requests")
              .select("id, request_no, request_type, title, project_id, requester_id, current_step_seq, total_steps, payload_json, reason, created_at")
              .eq("status", "Pending")
              .order("created_at", { ascending: false })
              .limit(50);
            if (projectIdsFilter) qr = qr.in("project_id", projectIdsFilter);
            return qr;
          })()
        : Promise.resolve({ data: [] as Row[] }),
      needDaily || needPerf
        ? (() => {
            const fromDate = addDaysYYYYMMDD(today, -30) || today;
            let ql = supabaseAdmin
              .from("liaison_daily_work_logs")
              .select("id, log_date, user_id, project_id, task_id, activity_title, priority, status, start_date, due_date, original_end_date, extended_days, completed_at, approval_status")
              .eq("is_deleted", false)
              .gte("log_date", fromDate)
              .order("log_date", { ascending: false })
              .limit(1000);
            if (projectIdsFilter) ql = ql.in("project_id", projectIdsFilter);
            return ql;
          })()
        : Promise.resolve({ data: [] as Row[] }),
      needPerf
        ? supabaseAdmin.from("core_module_settings").select("value_json").eq("module_key", "liaison").eq("key", "extended_settings").maybeSingle()
        : Promise.resolve({ data: null }),
      getModuleScopedUsers("LIAISON", { includeSuperAdmins: true }),
    ]);

    const corporateUsers = scopedUsers.filter((u) => isCorporateEmailDomain(u.email || ""));
    for (const u of corporateUsers) {
      if (!nameOf.has(u.id)) nameOf.set(u.id, u.full_name || u.email || "—");
    }

    const allTaskRows = (dailyTasksRes.data || []) as Row[];
    const extraUserIds = Array.from(
      new Set([
        ...allTaskRows.map((t) => String(t.owner_id || "")),
        ...((extReqsRes.data || []) as Row[]).map((r) => String(r.requester_id || "")),
      ].filter((id) => id && !nameOf.has(id)))
    );
    if (extraUserIds.length) {
      const { data: extraUsers } = await supabaseAdmin.from("user_master").select("id, full_name, email").in("id", extraUserIds);
      for (const u of (extraUsers || []) as Row[]) {
        nameOf.set(String(u.id), String(u.full_name || u.email || "—"));
      }
    }

    if (needDaily) {
      const logsToday = ((dailyLogsRes.data || []) as Row[]).filter((l) => String(l.log_date) === today);
      const loggedTaskIds = new Set(logsToday.map((l) => String(l.task_id || "")).filter(Boolean));
      const dRows: ReportDailyRow[] = [];

      for (const l of logsToday) {
        const startDate = String(l.start_date || today);
        const dueDate = String(l.due_date || today);
        const isDone = String(l.status) === "Done";
        const sla = computeDateSla({
          startDate,
          dueDate,
          originalEndDate: l.original_end_date ? String(l.original_end_date) : null,
          extendedDays: Number(l.extended_days || 0),
          completedDate: l.completed_at ? String(l.completed_at).slice(0, 10) : null,
          isDone,
          today,
        });
        dRows.push({
          id: String(l.id),
          task_id: l.task_id ? String(l.task_id) : null,
          task_no: null,
          title: String(l.activity_title),
          project_id: String(l.project_id),
          project_name: projectOf.get(String(l.project_id)) || "—",
          sub_project_name: null,
          owner_id: String(l.user_id),
          owner_name: nameOf.get(String(l.user_id)) || "—",
          priority: String(l.priority || "Medium"),
          status: String(l.status || "Open"),
          start_date: startDate,
          due_date: dueDate,
          extended_days: Number(l.extended_days || 0),
          tat_days: sla.tatDays,
          plan_days: sla.planDays,
          sla_label: sla.label,
        });
      }

      for (const t of allTaskRows) {
        const tid = String(t.id);
        if (loggedTaskIds.has(tid)) continue;
        const startDate = String(t.start_date || t.due_date || today);
        const dueDate = String(t.due_date || today);
        const isDone = String(t.status) === "Done";
        const compDate = t.completed_at ? String(t.completed_at).slice(0, 10) : null;
        if (isDone && compDate !== today) continue;
        if (startDate > today) continue;
        const sla = computeDateSla({
          startDate,
          dueDate,
          originalEndDate: t.original_end_date ? String(t.original_end_date) : null,
          extendedDays: Number(t.extended_days || 0),
          completedDate: compDate,
          isDone,
          today,
        });
        dRows.push({
          id: `task:${tid}`,
          task_id: tid,
          task_no: Number(t.task_no || 0) || null,
          title: String(t.title),
          project_id: String(t.project_id),
          project_name: projectOf.get(String(t.project_id)) || "—",
          sub_project_name: null,
          owner_id: String(t.owner_id),
          owner_name: nameOf.get(String(t.owner_id)) || "—",
          priority: String(t.priority || "Medium"),
          status: String(t.status || "Open"),
          start_date: startDate,
          due_date: dueDate,
          extended_days: Number(t.extended_days || 0),
          tat_days: sla.tatDays,
          plan_days: sla.planDays,
          sla_label: sla.label,
        });
      }

      const projRollup = new Map<string, { project_id: string; project_name: string; total: number; on_time: number; extended: number; breached: number }>();
      let onTime = 0;
      let extended = 0;
      let breached = 0;
      for (const r of dRows) {
        if (r.sla_label === "On time") onTime++;
        else if (r.sla_label === "Extended") extended++;
        else breached++;
        const cur = projRollup.get(r.project_id) || { project_id: r.project_id, project_name: r.project_name, total: 0, on_time: 0, extended: 0, breached: 0 };
        cur.total += 1;
        if (r.sla_label === "On time") cur.on_time += 1;
        else if (r.sla_label === "Extended") cur.extended += 1;
        else cur.breached += 1;
        projRollup.set(r.project_id, cur);
      }
      daily = {
        total: dRows.length,
        on_time: onTime,
        extended,
        breached,
        projects: Array.from(projRollup.values()).sort((a, b) => b.breached - a.breached || b.total - a.total),
        rows: dRows.sort((a, b) => {
          const w = { Breached: 0, Extended: 1, "On time": 2 };
          return w[a.sla_label] - w[b.sla_label] || a.due_date.localeCompare(b.due_date);
        }),
      };
    }

    if (needExt) {
      extensions = ((extReqsRes.data || []) as Row[]).map((r) => {
        const p = (r.payload_json || {}) as Record<string, unknown>;
        return {
          id: String(r.id),
          request_no: String(r.request_no),
          request_type: String(r.request_type),
          title: String(r.title),
          project_name: r.project_id ? projectOf.get(String(r.project_id)) || "—" : "—",
          requester_name: nameOf.get(String(r.requester_id)) || "—",
          current_step_seq: Number(r.current_step_seq || 1),
          total_steps: Number(r.total_steps || 1),
          current_due: typeof p.current_due_date === "string" ? p.current_due_date : null,
          requested_due: typeof p.requested_due_date === "string" ? p.requested_due_date : null,
          add_days: typeof p.add_days === "number" ? p.add_days : null,
          reason: r.reason ? String(r.reason) : null,
        };
      });
    }

    if (needPerf) {
      const extCfg = (extSetRes?.data?.value_json || {}) as { user_capacity?: number };
      const capacity = Math.max(1, Number(extCfg.user_capacity || 4));
      const allLogs30 = (dailyLogsRes.data || []) as Row[];
      const officers = corporateUsers.map((u) => {
        const uTasks = allTaskRows.filter((t) => String(t.owner_id) === u.id);
        const activeTasks = uTasks.filter((t) => String(t.status) !== "Done");
        const closedTasks = uTasks.filter((t) => String(t.status) === "Done");
        const overdueCount = activeTasks.filter((t) => String(t.due_date) < today).length;
        let origOk = 0;
        let apprOk = 0;
        let extCount = 0;
        let extDays = 0;
        for (const t of closedTasks) {
          const due = String(t.due_date);
          const origEnd = String(t.original_end_date || due);
          const comp = t.completed_at ? String(t.completed_at).slice(0, 10) : today;
          if (comp <= origEnd) origOk++;
          if (comp <= due) apprOk++;
          extCount += Number(t.extension_count || 0);
          extDays += Number(t.extended_days || 0);
        }
        const totalClosed = closedTasks.length;
        const distinctDays = new Set(allLogs30.filter((l) => String(l.user_id) === u.id).map((l) => String(l.log_date))).size;
        return {
          user_id: u.id,
          user_name: u.full_name || u.email || "—",
          active_count: activeTasks.length,
          capacity,
          overdue_count: overdueCount,
          workload: computeWorkloadBand(activeTasks.length, overdueCount, capacity),
          completed: totalClosed,
          orig_sla_pct: totalClosed ? Math.round((origOk / totalClosed) * 100) : 100,
          approved_sla_pct: totalClosed ? Math.round((apprOk / totalClosed) * 100) : 100,
          ext_count: extCount,
          ext_days: extDays,
          daily_log_pct: Math.min(100, Math.round((distinctDays / 22) * 100)),
        };
      });
      performance = {
        capacity,
        overloaded_count: officers.filter((o) => o.workload === "Overloaded").length,
        officers: officers.sort((a, b) => b.active_count - a.active_count || b.completed - a.completed),
      };
    }
  }

  return { today, milestones, tasks: outTasks, daily, extensions, performance };
}

/* ------------------------------------------------------------------ */
/* The email (HTML that works in Outlook, Gmail and on phones)         */
/* ------------------------------------------------------------------ */

/* Same colours as the app (app/styles/themes.css --status-* / --priority-*): emails can't read CSS variables. */
const STATUS_HEX: Record<string, string> = {
  "not-started": "#94a3b8",
  "in-progress": "#2563eb",
  waiting: "#d97706",
  "on-hold": "#7c3aed",
  behind: "#dc2626",
  closed: "#16a34a",
  dropped: "#db2777",
};
/* Same status → colour mapping as the app (components/liaison/statusColors.ts). */
const toneOf = (status: string): string => statusTone(status);
const PRIORITY_HEX: Record<string, string> = { High: "#dc2626", Medium: "#ea580c", Low: "#0d9488" };

function pill(text: string, hex: string): string {
  return `<span style="display:inline-block;padding:2px 8px;border-radius:6px;border:1px solid ${hex}66;background:${hex}1f;color:${hex};font-size:12px;font-weight:600;white-space:nowrap;">${escapeHtml(text)}</span>`;
}
const statusPill = (s: string) => pill(s, STATUS_HEX[toneOf(s)]);
const date = (d: string | null) => (d ? formatTenantDate(d) : "—");

/* Timeline maths: dates as day numbers, the chart from the 1st of the first month to the end of the last. */
const dayNo = (d: string) => Math.floor(Date.parse(`${d}T00:00:00Z`) / 86400000);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

interface Range { from: number; to: number; months: { label: string; year: number; m: number; pct: number; current: boolean }[] }

function timelineRange(d: ReportData): Range | null {
  const dates: string[] = [];
  for (const m of d.milestones) {
    for (const x of [m.start, m.end]) if (x) dates.push(x);
    for (const st of m.stages) for (const x of [st.start, st.end, st.actual_end]) if (x) dates.push(x);
  }
  if (!dates.length) return null;
  dates.push(d.today);
  dates.sort();
  const first = dates[0];
  const last = dates[dates.length - 1];
  let y = Number(first.slice(0, 4));
  let mo = Number(first.slice(5, 7)) - 1;
  const endY = Number(last.slice(0, 4));
  const endM = Number(last.slice(5, 7)) - 1;
  const from = dayNo(`${y}-${String(mo + 1).padStart(2, "0")}-01`);
  const to = dayNo(new Date(Date.UTC(endY, endM + 1, 1)).toISOString().slice(0, 10));
  const total = to - from;
  const list: Range["months"] = [];
  const cur = d.today.slice(0, 7);
  while (y < endY || (y === endY && mo <= endM)) {
    const a = dayNo(`${y}-${String(mo + 1).padStart(2, "0")}-01`);
    const b = dayNo(new Date(Date.UTC(y, mo + 1, 1)).toISOString().slice(0, 10));
    list.push({ label: MONTHS[mo], year: y, m: mo, pct: ((b - a) / total) * 100, current: `${y}-${String(mo + 1).padStart(2, "0")}` === cur });
    mo += 1;
    if (mo === 12) { mo = 0; y += 1; }
  }
  return { from, to, months: list };
}

const pct = (n: number) => `${Math.max(0, Math.round(n * 10) / 10)}%`;

/** One bar on the chart: a row of three cells (gap, bar, rest), which every mail app draws the same way. */
function bar(r: Range, start: string | null, end: string | null, hex: string, height: number, title: string): string {
  if (!start && !end) return `<span style="font-size:11px;color:#94a3b8;">No dates</span>`;
  const a = dayNo(start || end!);
  const b = dayNo(end || start!) + 1;
  const total = r.to - r.from;
  const left = ((Math.min(a, b - 1) - r.from) / total) * 100;
  const width = Math.max(1.2, ((Math.max(b, a + 1) - Math.min(a, b - 1)) / total) * 100);
  const rest = 100 - left - width;
  const gap = (w: number) => (w > 0.05 ? `<td width="${pct(w)}" style="width:${pct(w)};font-size:0;line-height:0;">&nbsp;</td>` : "");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed;"><tr>${gap(left)}<td width="${pct(width)}" bgcolor="${hex}" title="${escapeHtml(title)}" style="width:${pct(width)};background:${hex};height:${height}px;border-radius:${Math.min(5, height / 2)}px;font-size:0;line-height:0;">&nbsp;</td>${gap(rest)}</tr></table>`;
}

/* Stage and milestone colours: the same rules as the app's timelines (components/liaison/statusColors.ts). */
function stageHex(x: ReportData["milestones"][number]["stages"][number], today: string): string {
  return STATUS_HEX[stageTone({ status: x.status, planned_end: x.end, task_statuses: x.task_statuses }, today)];
}

const TONE_LABEL: Record<string, string> = {
  "not-started": "Not started",
  "in-progress": "In progress",
  waiting: "Waiting on authority",
  "on-hold": "On hold",
  behind: "Behind plan",
  closed: "Closed",
  dropped: "Dropped",
};
function milestoneTone(m: ReportData["milestones"][number], today: string): { hex: string; label: string } {
  const t = appMilestoneTone({ status: m.status, target_date: m.target_date, stages: m.stages.map((x) => ({ status: x.status, planned_end: x.end, task_statuses: x.task_statuses })) }, today);
  return { hex: STATUS_HEX[t], label: TONE_LABEL[t] };
}

function legend(): string {
  const items: [string, string][] = [
    ["Not started", STATUS_HEX["not-started"]],
    ["In progress", STATUS_HEX["in-progress"]],
    ["Waiting on authority", STATUS_HEX.waiting],
    ["On hold", STATUS_HEX["on-hold"]],
    ["Behind plan", STATUS_HEX.behind],
    ["Closed", STATUS_HEX.closed],
    ["Dropped", STATUS_HEX.dropped],
  ];
  return items
    .map(([t, c]) => `<span style="display:inline-block;margin:0 12px 4px 0;font-size:11.5px;color:#475569;white-space:nowrap;"><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${c};vertical-align:-1px;"></span>&nbsp;${t}</span>`)
    .join("");
}

function timelineChart(d: ReportData, r: Range, withStages: boolean, link: (p: string, t: string) => string): string {
  const LABEL = "34%";
  const showEvery = r.months.length > 14 ? 3 : r.months.length > 8 ? 2 : 1;
  const head = r.months
    .map((m, i) => {
      const show = i % showEvery === 0 || m.current;
      const text = show ? `${m.label}${m.m === 0 || i === 0 ? ` ${String(m.year).slice(2)}` : ""}` : "&nbsp;";
      return `<td width="${pct(m.pct)}" bgcolor="${m.current ? "#dbeafe" : "#f8fafc"}" style="width:${pct(m.pct)};background:${m.current ? "#dbeafe" : "#f8fafc"};border-left:1px solid #e2e8f0;padding:6px 0 6px 4px;font-size:10.5px;font-weight:600;color:${m.current ? "#1d4ed8" : "#64748b"};white-space:nowrap;overflow:hidden;">${text}</td>`;
    })
    .join("");
  const todayLeft = ((dayNo(d.today) - r.from) / (r.to - r.from)) * 100;
  const todayRow = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed;"><tr>${todayLeft > 0.5 ? `<td width="${pct(todayLeft - 0.5)}" style="width:${pct(todayLeft - 0.5)};font-size:0;">&nbsp;</td>` : ""}<td style="font-size:10px;font-weight:700;color:#1d4ed8;white-space:nowrap;line-height:12px;">&#9660; Today</td></tr></table>`;

  const rows: string[] = [];
  d.milestones.forEach((m, i) => {
    const bg = i % 2 ? "#fbfcfe" : "#ffffff";
    const hex = milestoneTone(m, d.today).hex;
    rows.push(`<tr>
<td width="${LABEL}" bgcolor="${bg}" style="width:${LABEL};background:${bg};padding:9px 10px;border-top:1px solid #eef2f6;vertical-align:top;">
<div style="font-size:12.5px;font-weight:700;color:#0f172a;line-height:16px;">${link(`/liaison/milestones/${m.id}`, escapeHtml(m.case_no))} <span style="font-weight:600;">${escapeHtml(m.title)}</span></div>
<div style="font-size:11px;color:#64748b;line-height:15px;margin-top:2px;">${escapeHtml(m.owner)} · ${date(m.start)} – ${date(m.end)}</div>
</td>
<td bgcolor="${bg}" style="background:${bg};padding:12px 8px 0 0;border-top:1px solid #eef2f6;vertical-align:top;">${bar(r, m.start, m.end, hex, 14, `${m.case_no} · ${milestoneTone(m, d.today).label}`)}
<div style="font-size:10.5px;color:${hex};font-weight:600;margin-top:3px;">${escapeHtml(milestoneTone(m, d.today).label)}${m.total ? ` · ${m.done} of ${m.total} stages done` : ""}</div></td>
</tr>`);
    if (withStages) {
      for (const x of m.stages) {
        rows.push(`<tr>
<td width="${LABEL}" bgcolor="${bg}" style="width:${LABEL};background:${bg};padding:3px 10px 3px 22px;vertical-align:middle;font-size:11.5px;color:#334155;line-height:15px;">${x.seq}. ${escapeHtml(x.name)}${x.late_days ? ` <span style="color:#dc2626;font-weight:600;">${x.late_days}d late</span>` : ""}</td>
<td bgcolor="${bg}" style="background:${bg};padding:3px 8px 3px 0;vertical-align:middle;">${bar(r, x.start, x.actual_end || x.end, stageHex(x, d.today), 8, `${x.name} · ${x.status}`)}</td>
</tr>`);
      }
      if (m.stages.length) rows.push(`<tr><td colspan="2" bgcolor="${bg}" style="background:${bg};height:6px;font-size:0;line-height:0;">&nbsp;</td></tr>`);
    }
  });

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0;border-radius:10px;border-collapse:separate;overflow:hidden;">
<tr><td width="${LABEL}" bgcolor="#f8fafc" style="width:${LABEL};background:#f8fafc;padding:6px 10px;font-size:10.5px;font-weight:600;color:#64748b;">Milestone</td>
<td bgcolor="#f8fafc" style="background:#f8fafc;padding:0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed;"><tr>${head}</tr></table></td></tr>
<tr><td style="font-size:0;">&nbsp;</td><td style="padding:2px 0 0;">${todayRow}</td></tr>
${rows.join("\n")}
</table>`;
}

function progressBar(done: number, total: number, hex: string): string {
  if (!total) return "";
  const p = Math.round((done / total) * 100);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed;margin-top:8px;"><tr>${p > 0 ? `<td width="${p}%" bgcolor="${hex}" style="width:${p}%;background:${hex};height:6px;border-radius:3px;font-size:0;line-height:0;">&nbsp;</td>` : ""}${p < 100 ? `<td bgcolor="#e2e8f0" style="background:#e2e8f0;height:6px;border-radius:3px;font-size:0;line-height:0;">&nbsp;</td>` : ""}</tr></table>`;
}

function filtersLine(s: ReportSchedule, projectNames: string[], ownerNames: string[] = []): string {
  const bits = [
    projectNames.length ? projectNames.join(", ") : "All projects",
    s.filters.case_ids.length ? `${s.filters.case_ids.length} picked milestone${s.filters.case_ids.length === 1 ? "" : "s"}` : null,
    s.filters.owner_ids.length ? `Owner: ${ownerNames.length ? ownerNames.join(", ") : `${s.filters.owner_ids.length} picked`}` : null,
    s.filters.include_closed ? "closed included" : "milestones in progress",
  ].filter(Boolean);
  return bits.join(" · ");
}

function sectionTitle(text: string, sub?: string): string {
  return `<tr><td style="padding:26px 24px 10px;"><div style="font-size:16px;font-weight:700;color:#0f172a;">${text}</div>${sub ? `<div style="font-size:12px;color:#64748b;margin-top:2px;">${sub}</div>` : ""}</td></tr>`;
}

export function renderReportHtml(s: ReportSchedule, d: ReportData, site: string, projectNames: string[], ownerNames: string[] = [], snapshotUrl: string | null = null): string {
  const link = (path: string, text: string) => `<a href="${site}${path}" style="color:#702963;font-weight:600;text-decoration:none;">${text}</a>`;
  const behind = d.milestones.filter((m) => m.behind).length;
  const done = d.milestones.filter((m) => m.status === "Closed").length;
  const onTrack = d.milestones.length - behind - done - d.milestones.filter((m) => m.status === "Dropped").length;
  const overdue = d.tasks.filter((t) => t.bucket === "Overdue").length;
  const out: string[] = [];

  // Header band (Chandak Classic plum)
  out.push(`<tr><td bgcolor="#702963" style="background:#702963;padding:22px 24px;border-radius:14px 14px 0 0;">
<div style="font-size:11px;letter-spacing:.08em;color:#f3e8ff;font-weight:700;">LIAISON TRACKER · @CHANDAKGROUP.COM INTERNAL</div>
<div style="font-size:22px;font-weight:700;color:#ffffff;margin-top:4px;line-height:28px;">${escapeHtml(s.name)}</div>
<div style="font-size:12.5px;color:#f1e8f5;margin-top:4px;">${escapeHtml(formatTenantDate(d.today))} · ${escapeHtml(filtersLine(s, projectNames, ownerNames))}</div>
</td></tr>`);

  // Clickable KPI tiles
  const tile = (label: string, value: number | string, hex: string, href?: string) => {
    const inner = `<div style="font-size:11.5px;color:#64748b;">${label}</div><div style="font-size:22px;font-weight:800;color:${hex};line-height:28px;margin-top:2px;">${value}</div>${href ? `<div style="font-size:11px;color:#702963;font-weight:600;margin-top:4px;">View details →</div>` : ""}`;
    return `<td class="tile" width="25%" style="width:25%;padding:0 4px;vertical-align:top;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e5eb;border-radius:10px;border-top:3px solid ${hex};"><tr><td style="padding:10px 12px;">${href ? `<a href="${site}${href}" style="text-decoration:none;display:block;">${inner}</a>` : inner}</td></tr></table></td>`;
  };

  if (d.daily || d.extensions || d.performance) {
    const tiles: string[] = [];
    if (d.daily) {
      tiles.push(tile("Daily activities", d.daily.total, "#0d1220", `/liaison/daily-tracker?date=${d.today}`));
      tiles.push(tile("On time", d.daily.on_time, "#16a34a", `/liaison/daily-tracker?date=${d.today}&sla=On+time`));
      tiles.push(tile("Extended", d.daily.extended, "#d97706", `/liaison/daily-tracker?date=${d.today}&sla=Extended`));
      tiles.push(tile("Breached", d.daily.breached, "#dc2626", `/liaison/daily-tracker?date=${d.today}&sla=Breached`));
    } else {
      tiles.push(tile("Milestones", d.milestones.length, "#0d1220", "/liaison/milestones"));
      tiles.push(tile("On track", Math.max(0, onTrack), STATUS_HEX["in-progress"], "/liaison/milestones"));
      tiles.push(tile("Behind plan", behind, STATUS_HEX.behind, "/liaison/milestones"));
      tiles.push(tile("Overdue tasks", overdue, STATUS_HEX.behind, "/liaison/tasks"));
    }
    out.push(`<tr><td style="padding:18px 20px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${tiles.join("")}</tr></table></td></tr>`);
  } else {
    out.push(`<tr><td style="padding:18px 20px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
${tile("Milestones", d.milestones.length, "#0f172a")}${tile("On track", Math.max(0, onTrack), STATUS_HEX["in-progress"])}${tile("Behind plan", behind, STATUS_HEX.behind)}${tile("Overdue tasks", overdue, STATUS_HEX.behind)}
</tr></table></td></tr>`);
  }

  // Daily Work Summary by Project + Quick Anchor to Detail
  if (d.daily) {
    out.push(sectionTitle("Daily work summary by project", `${d.daily.total} activit${d.daily.total === 1 ? "y" : "ies"} · Click any project for live drilldown or jump to details below.`));
    if (d.daily.projects.length === 0) {
      out.push(`<tr><td style="padding:0 24px;"><p style="font-size:13px;color:#64748b;margin:0;">No daily activities match this schedule.</p></td></tr>`);
    } else {
      out.push(`<tr><td style="padding:0 24px 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e5eb;border-radius:10px;border-collapse:separate;">
<tr style="background:#f8fafc;"><th align="left" style="padding:8px 12px;font-size:11px;color:#64748b;text-transform:uppercase;">Project</th><th align="right" style="padding:8px 10px;font-size:11px;color:#64748b;text-transform:uppercase;">Active</th><th align="right" style="padding:8px 10px;font-size:11px;color:#16a34a;text-transform:uppercase;">On time</th><th align="right" style="padding:8px 10px;font-size:11px;color:#d97706;text-transform:uppercase;">Ext</th><th align="right" style="padding:8px 10px;font-size:11px;color:#dc2626;text-transform:uppercase;">Breached</th><th align="right" style="padding:8px 12px;font-size:11px;color:#64748b;text-transform:uppercase;">Detail</th></tr>
${d.daily.projects
  .map(
    (p, i) => `<tr><td style="padding:9px 12px;${i ? "border-top:1px solid #eef2f6;" : ""}font-size:13px;font-weight:700;color:#0d1220;">${escapeHtml(p.project_name)}</td>
<td align="right" style="padding:9px 10px;${i ? "border-top:1px solid #eef2f6;" : ""}font-size:13px;color:#0d1220;font-weight:600;">${p.total}</td>
<td align="right" style="padding:9px 10px;${i ? "border-top:1px solid #eef2f6;" : ""}font-size:13px;color:#16a34a;font-weight:600;">${p.on_time}</td>
<td align="right" style="padding:9px 10px;${i ? "border-top:1px solid #eef2f6;" : ""}font-size:13px;color:#d97706;font-weight:600;">${p.extended}</td>
<td align="right" style="padding:9px 10px;${i ? "border-top:1px solid #eef2f6;" : ""}font-size:13px;color:#dc2626;font-weight:700;">${p.breached}</td>
<td align="right" style="padding:9px 12px;${i ? "border-top:1px solid #eef2f6;" : ""}font-size:12px;white-space:nowrap;">${link(`/liaison/daily-tracker?date=${d.today}&projectId=${p.project_id}`, "Open live →")} &nbsp;·&nbsp; <a href="#daily-details" style="color:#475569;text-decoration:none;">Table ↓</a></td></tr>`
  )
  .join("\n")}
</table></td></tr>`);
    }
  }

  // User Performance & Workload Summary
  if (d.performance) {
    out.push(sectionTitle("Officer workload & SLA summary", `Active task capacity: ${d.performance.capacity} · Overloaded: ${d.performance.overloaded_count}`));
    if (d.performance.officers.length === 0) {
      out.push(`<tr><td style="padding:0 24px;"><p style="font-size:13px;color:#64748b;margin:0;">No scoped Liaison officers found.</p></td></tr>`);
    } else {
      out.push(`<tr><td style="padding:0 24px 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e5eb;border-radius:10px;border-collapse:separate;">
<tr style="background:#f8fafc;"><th align="left" style="padding:8px 12px;font-size:11px;color:#64748b;text-transform:uppercase;">Officer</th><th align="left" style="padding:8px 10px;font-size:11px;color:#64748b;text-transform:uppercase;">Workload</th><th align="right" style="padding:8px 10px;font-size:11px;color:#64748b;text-transform:uppercase;">Closed</th><th align="right" style="padding:8px 10px;font-size:11px;color:#64748b;text-transform:uppercase;">Orig SLA</th><th align="right" style="padding:8px 10px;font-size:11px;color:#64748b;text-transform:uppercase;">Appr SLA</th><th align="right" style="padding:8px 12px;font-size:11px;color:#64748b;text-transform:uppercase;">Drilldown</th></tr>
${d.performance.officers
  .map((o, i) => {
    const wHex = o.workload === "Overloaded" ? "#dc2626" : o.workload === "Loaded" ? "#d97706" : "#16a34a";
    return `<tr><td style="padding:9px 12px;${i ? "border-top:1px solid #eef2f6;" : ""}font-size:13px;font-weight:700;color:#0d1220;">${escapeHtml(o.user_name)}</td>
<td style="padding:9px 10px;${i ? "border-top:1px solid #eef2f6;" : ""}white-space:nowrap;">${pill(`${o.workload} (${o.active_count}/${o.capacity})`, wHex)}</td>
<td align="right" style="padding:9px 10px;${i ? "border-top:1px solid #eef2f6;" : ""}font-size:13px;color:#0d1220;">${o.completed}</td>
<td align="right" style="padding:9px 10px;${i ? "border-top:1px solid #eef2f6;" : ""}font-size:13px;color:#0d1220;">${o.orig_sla_pct}%</td>
<td align="right" style="padding:9px 10px;${i ? "border-top:1px solid #eef2f6;" : ""}font-size:13px;font-weight:700;color:#0d1220;">${o.approved_sla_pct}%</td>
<td align="right" style="padding:9px 12px;${i ? "border-top:1px solid #eef2f6;" : ""}font-size:12px;white-space:nowrap;">${link(`/liaison/performance?userId=${o.user_id}&open=workload`, "Workload →")} &nbsp;·&nbsp; ${link(`/liaison/performance?userId=${o.user_id}&open=breakdown`, "Projects →")}</td></tr>`;
  })
  .join("\n")}
</table></td></tr>`);
    }
  }

  // Pending Extensions & Daily Work Sign-offs
  if (d.extensions) {
    out.push(`<tr id="extensions-details"><td style="padding:20px 24px 8px;"><div style="font-size:14px;font-weight:700;color:#0d1220;">Pending extensions &amp; workflow approvals (${d.extensions.length})</div><div style="font-size:12px;color:#64748b;margin-top:2px;">Click Review to approve or send back inside Chandak Workspace.</div></td></tr>`);
    if (!d.extensions.length) {
      out.push(`<tr><td style="padding:0 24px;"><p style="font-size:13px;color:#64748b;margin:0;">No pending extension or daily sign-off requests.</p></td></tr>`);
    } else {
      out.push(`<tr><td style="padding:0 24px 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e5eb;border-radius:10px;border-collapse:separate;">
${d.extensions
  .map(
    (e, i) => `<tr><td style="padding:9px 12px;${i ? "border-top:1px solid #eef2f6;" : ""}vertical-align:top;">
<div style="font-size:13px;color:#0d1220;"><b style="color:#702963;">${escapeHtml(e.request_no)}</b> · ${escapeHtml(e.title)}</div>
<div style="font-size:11.5px;color:#64748b;margin-top:2px;">${escapeHtml(e.requester_name)} · ${escapeHtml(e.project_name)} · Step ${e.current_step_seq}/${e.total_steps}${e.current_due && e.requested_due ? ` · ${date(e.current_due)} → ${date(e.requested_due)} (+${e.add_days || 0}d)` : ""}</div>
${e.reason ? `<div style="font-size:12px;color:#475569;margin-top:3px;">${escapeHtml(e.reason)}</div>` : ""}</td>
<td align="right" style="padding:9px 12px;${i ? "border-top:1px solid #eef2f6;" : ""}vertical-align:top;white-space:nowrap;font-size:12px;">${link(`/liaison/approvals?filter=${encodeURIComponent(e.request_type)}`, "Review →")}</td></tr>`
  )
  .join("\n")}
</table></td></tr>`);
    }
  }

  // Detailed Daily Activities Table inside Email (#daily-details)
  if (d.daily && d.daily.rows.length > 0) {
    const shown = d.daily.rows.slice(0, 25);
    out.push(`<tr id="daily-details"><td style="padding:20px 24px 8px;"><div style="font-size:14px;font-weight:700;color:#0d1220;">Daily activity details (${shown.length}${d.daily.rows.length > shown.length ? ` of ${d.daily.rows.length}` : ""})</div><div style="font-size:12px;color:#64748b;margin-top:2px;">Click any activity to inspect task history, sub-tasks, or request an extension.</div></td></tr>`);
    out.push(`<tr><td style="padding:0 24px 10px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e5eb;border-radius:10px;border-collapse:separate;">
${shown
  .map((r, i) => {
    const slaHex = r.sla_label === "On time" ? "#16a34a" : r.sla_label === "Extended" ? "#d97706" : "#dc2626";
    const taskLink = r.task_id ? `/liaison/tasks/${r.task_id}` : `/liaison/daily-tracker?date=${d.today}&projectId=${r.project_id}`;
    return `<tr><td style="padding:9px 12px;${i ? "border-top:1px solid #eef2f6;" : ""}vertical-align:top;">
<div style="font-size:13px;color:#0d1220;line-height:18px;">${r.task_no ? `${link(taskLink, `T-${r.task_no}`)} ` : ""}<b>${escapeHtml(r.title)}</b></div>
<div style="font-size:11.5px;color:#64748b;margin-top:2px;">${escapeHtml(r.project_name)} · ${escapeHtml(r.owner_name)} · ${date(r.start_date)} → ${date(r.due_date)}${r.extended_days > 0 ? ` (+${r.extended_days}d ext)` : ""} · ${r.tat_days}d / ${r.plan_days}d</div></td>
<td align="right" style="padding:9px 12px;${i ? "border-top:1px solid #eef2f6;" : ""}vertical-align:top;white-space:nowrap;">${pill(r.status, "#475569")} ${pill(r.sla_label, slaHex)}</td></tr>`;
  })
  .join("\n")}
</table></td></tr>`);
  }

  const r = timelineRange(d);
  if (s.sections.summary || s.sections.stages) {
    out.push(sectionTitle("Milestone timeline", s.sections.stages ? "Each milestone with its stages. Red means behind plan." : "Red means behind plan."));
    out.push(`<tr><td style="padding:0 24px 8px;">${legend()}</td></tr>`);
    out.push(
      `<tr><td style="padding:0 24px;">${
        d.milestones.length && r ? timelineChart(d, r, s.sections.stages, link) : `<p style="font-size:13px;color:#64748b;margin:0;">${d.milestones.length ? "These milestones have no dates yet." : "No milestones match this schedule."}</p>`
      }</td></tr>`
    );
  }

  if (s.sections.summary && d.milestones.length) {
    out.push(sectionTitle("Milestones"));
    const cards = d.milestones.map((m) => {
      const hex = milestoneTone(m, d.today).hex;
      const next = m.stages.find((x) => x.status !== "Done" && x.status !== "Skipped");
      return `<tr><td style="padding:0 24px 10px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0;border-left:4px solid ${hex};border-radius:10px;"><tr><td style="padding:12px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="vertical-align:top;"><div style="font-size:12px;font-weight:700;">${link(`/liaison/milestones/${m.id}`, escapeHtml(m.case_no))} <span style="color:#64748b;font-weight:500;">· ${escapeHtml(m.project)}</span></div>
<div style="font-size:14.5px;font-weight:700;color:#0f172a;margin-top:2px;line-height:19px;">${escapeHtml(m.title)}</div></td>
<td style="vertical-align:top;text-align:right;white-space:nowrap;padding-left:8px;">${pill(milestoneTone(m, d.today).label, hex)}</td>
</tr></table>
<div style="font-size:12px;color:#475569;margin-top:6px;line-height:18px;">Owner <b style="color:#0f172a;">${escapeHtml(m.owner)}</b> &nbsp;·&nbsp; ${date(m.start)} – ${date(m.end)}${m.total ? ` &nbsp;·&nbsp; ${m.done} of ${m.total} stages done` : " &nbsp;·&nbsp; No stages yet"}</div>
${next ? `<div style="font-size:12px;color:#475569;margin-top:2px;">Now: <b style="color:#0f172a;">${escapeHtml(next.name)}</b>${next.end ? `, due ${date(next.end)}` : ""}${next.late_days ? ` <span style="color:#dc2626;font-weight:600;">· ${next.late_days} day${next.late_days === 1 ? "" : "s"} late</span>` : ""}</div>` : ""}
${progressBar(m.done, m.total, hex)}
</td></tr></table></td></tr>`;
    });
    out.push(cards.join("\n"));
  }

  if (s.sections.tasks) {
    out.push(sectionTitle("Tasks", d.tasks.length ? `${overdue} overdue · ${d.tasks.filter((t) => t.bucket === "Due soon").length} due in the next 7 days` : undefined));
    if (!d.tasks.length) out.push(`<tr><td style="padding:0 24px;"><p style="font-size:13px;color:#64748b;margin:0;">No tasks match this schedule.</p></td></tr>`);
    for (const bucket of ["Overdue", "Due soon", "Open"] as const) {
      const list = d.tasks.filter((t) => t.bucket === bucket);
      if (!list.length) continue;
      const hex = bucket === "Overdue" ? STATUS_HEX.behind : bucket === "Due soon" ? STATUS_HEX.waiting : STATUS_HEX["not-started"];
      out.push(`<tr><td style="padding:4px 24px 12px;">
<div style="font-size:12px;font-weight:700;color:${hex};margin-bottom:6px;">${bucket === "Due soon" ? "Due in the next 7 days" : bucket === "Open" ? "Other open tasks" : "Overdue"} (${list.length})</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0;border-radius:10px;border-collapse:separate;">
${list
  .map(
    (t, i) => `<tr><td style="padding:9px 12px;${i ? "border-top:1px solid #eef2f6;" : ""}vertical-align:top;">
<div style="font-size:13px;color:#0f172a;line-height:18px;">${link(`/liaison/tasks/${t.id}`, `T-${t.task_no}`)} <b>${escapeHtml(t.title)}</b></div>
<div style="font-size:11.5px;color:#64748b;margin-top:2px;">${escapeHtml(t.owner)}${t.milestone ? ` · ${escapeHtml(t.milestone)}` : ""} · Due <span style="color:${bucket === "Overdue" ? "#dc2626" : "#334155"};font-weight:600;">${date(t.due)}</span></div></td>
<td style="padding:9px 12px;${i ? "border-top:1px solid #eef2f6;" : ""}text-align:right;vertical-align:top;white-space:nowrap;">${pill(t.priority, PRIORITY_HEX[t.priority] || PRIORITY_HEX.Low)} ${statusPill(t.status)}</td></tr>`
  )
  .join("\n")}
</table></td></tr>`);
    }
  }

  const ctaUrl =
    s.link_view === "daily-tracker"
      ? `${site}/liaison/daily-tracker?date=${d.today}`
      : s.link_view === "performance"
        ? `${site}/liaison/performance`
        : s.link_view === "dashboard"
          ? `${site}/liaison`
          : s.link_view === "list"
            ? `${site}/liaison/milestones`
            : snapshotUrl || `${site}/liaison/timeline`;
  const ctaLabel =
    s.link_view === "daily-tracker"
      ? "Open Daily Work Tracker"
      : s.link_view === "performance"
        ? "Open User Performance & Workload"
        : s.link_view === "dashboard"
          ? "Open Liaison Dashboard"
          : s.link_view === "list"
            ? "Open Milestones List"
            : "Open Timeline in Workspace";

  out.push(`<tr><td style="padding:22px 24px 24px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#702963" style="background:#702963;border-radius:8px;"><a href="${ctaUrl}" style="display:inline-block;padding:10px 18px;font-size:13.5px;font-weight:700;color:#ffffff;text-decoration:none;">${ctaLabel}</a></td></tr></table>
<div style="font-size:11.5px;color:#64748b;margin-top:8px;">Internal @chandakgroup.com access only. Sign in with your Chandak Workspace account to inspect live drilldowns.${s.sections.attach_excel ? " Full tabular Excel workbook (.xlsx) attached." : ""}</div>
<div style="font-size:11.5px;color:#94a3b8;margin-top:10px;">Sent by Chandak Workspace, Liaison Tracker. ${link("/liaison/settings#email-reports", "Manage this schedule")}</div></td></tr>`);

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light">
<style>@media (max-width:600px){.tile{display:inline-block!important;width:50%!important;box-sizing:border-box;padding-bottom:8px!important;}}</style></head>
<body style="margin:0;padding:0;background:#eef2f7;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;-webkit-text-size-adjust:100%;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef2f7" style="background:#eef2f7;"><tr><td align="center" style="padding:20px 8px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:920px;background:#ffffff;border-radius:14px;border:1px solid #e2e8f0;">
${out.join("\n")}
</table></td></tr></table></body></html>`;
}

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export async function buildReportExcelBuffer(s: ReportSchedule, d: ReportData): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Chandak Workspace · Liaison Tracker";
  wb.created = new Date();

  const styleHeader = (row: ExcelJS.Row) => {
    row.font = { bold: true, color: { argb: "FFFFFFFF" } };
    row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF702963" } };
  };

  // 1. Summary Sheet
  const wsSum = wb.addWorksheet("Summary");
  wsSum.columns = [{ width: 32 }, { width: 22 }, { width: 16 }, { width: 16 }, { width: 16 }];
  styleHeader(wsSum.addRow(["Report", "Date (IST)", "Total", "On Time", "Breached"]));
  wsSum.addRow([
    s.name,
    formatTenantDate(d.today),
    d.daily ? d.daily.total : d.milestones.length,
    d.daily ? d.daily.on_time : d.milestones.filter((m) => !m.behind).length,
    d.daily ? d.daily.breached : d.milestones.filter((m) => m.behind).length,
  ]);
  if (d.daily && d.daily.projects.length) {
    wsSum.addRow([]);
    styleHeader(wsSum.addRow(["Project", "Active", "On time", "Extended", "Breached"]));
    for (const p of d.daily.projects) wsSum.addRow([p.project_name, p.total, p.on_time, p.extended, p.breached]);
  }

  // 2. Daily Tracker Sheet
  if (d.daily) {
    const wsDaily = wb.addWorksheet("Daily Tracker");
    wsDaily.columns = [{ width: 12 }, { width: 38 }, { width: 22 }, { width: 22 }, { width: 12 }, { width: 18 }, { width: 14 }, { width: 14 }, { width: 12 }, { width: 14 }];
    styleHeader(wsDaily.addRow(["Task", "Activity", "Project", "Owner", "Priority", "Status", "Start Date", "Due Date", "TAT / SLA", "SLA Health"]));
    for (const r of d.daily.rows) {
      wsDaily.addRow([
        r.task_no ? `T-${r.task_no}` : "LOG",
        r.title,
        r.project_name,
        r.owner_name,
        r.priority,
        r.status,
        formatTenantDate(r.start_date),
        formatTenantDate(r.due_date),
        `${r.tat_days}d / ${r.plan_days}d`,
        r.sla_label,
      ]);
    }
  }

  // 3. Extensions & Approvals Sheet
  if (d.extensions) {
    const wsExt = wb.addWorksheet("Pending Approvals");
    wsExt.columns = [{ width: 14 }, { width: 20 }, { width: 34 }, { width: 22 }, { width: 22 }, { width: 16 }, { width: 16 }, { width: 12 }, { width: 34 }];
    styleHeader(wsExt.addRow(["Request #", "Type", "Title", "Project", "Requester", "Current Due", "Requested Due", "+Days", "Reason"]));
    for (const e of d.extensions) {
      wsExt.addRow([
        e.request_no,
        e.request_type,
        e.title,
        e.project_name,
        e.requester_name,
        e.current_due ? formatTenantDate(e.current_due) : "—",
        e.requested_due ? formatTenantDate(e.requested_due) : "—",
        e.add_days ?? 0,
        e.reason || "—",
      ]);
    }
  }

  // 4. User Performance Sheet
  if (d.performance) {
    const wsPerf = wb.addWorksheet("User Performance");
    wsPerf.columns = [{ width: 24 }, { width: 14 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }];
    styleHeader(wsPerf.addRow(["Officer", "Workload", "Active", "Capacity", "Closed", "Orig SLA %", "Appr SLA %", "Extensions", "Daily Logs %"]));
    for (const o of d.performance.officers) {
      wsPerf.addRow([
        o.user_name,
        o.workload,
        o.active_count,
        o.capacity,
        o.completed,
        `${o.orig_sla_pct}%`,
        `${o.approved_sla_pct}%`,
        `${o.ext_count}x (+${o.ext_days}d)`,
        `${o.daily_log_pct}%`,
      ]);
    }
  }

  // 5. Milestones Sheet
  if (d.milestones.length) {
    const wsMil = wb.addWorksheet("Milestones");
    wsMil.columns = [{ width: 14 }, { width: 36 }, { width: 22 }, { width: 22 }, { width: 14 }, { width: 16 }, { width: 16 }];
    styleHeader(wsMil.addRow(["Case #", "Milestone", "Project", "Owner", "Status", "Start Date", "Target Date"]));
    for (const m of d.milestones) {
      wsMil.addRow([
        m.case_no,
        m.title,
        m.project,
        m.owner,
        m.status,
        m.start ? formatTenantDate(m.start) : "—",
        m.target_date ? formatTenantDate(m.target_date) : "—",
      ]);
    }
  }

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

/* ------------------------------------------------------------------ */
/* Sending (To and CC, through the active email provider)              */
/* ------------------------------------------------------------------ */

export async function sendReportEmail(to: string[], cc: string[], subject: string, html: string, attachments?: EmailAttachment[]): Promise<string | null> {
  const { evaluateEmailRecipients } = await import("@/lib/email/recipient-policy");
  const [toEval, ccEval] = await Promise.all([
    evaluateEmailRecipients(to),
    evaluateEmailRecipients(cc),
  ]);
  const allowedTo = toEval.allowed;
  const toSet = new Set(allowedTo);
  const allowedCc = ccEval.allowed.filter((e) => !toSet.has(e));
  if (!allowedTo.length) {
    return "Skipped: no active @chandakgroup.com recipients remain on this schedule.";
  }

  const { data: providers } = await supabaseAdmin.from("email_providers").select("*").eq("is_active", true).order("priority_level", { ascending: true });
  if (!providers?.length) return "No email provider is set up. Add one in the system email settings.";
  const { dispatchEmail } = await import("@/lib/actions/email-queue");
  let last = "";
  for (const p of providers) {
    try {
      await dispatchEmail({ recipient_email: allowedTo.join(", "), cc: allowedCc.length ? allowedCc.join(", ") : undefined, subject, html_body: html, body_template: html, ...(attachments?.length ? { attachments } : {}) }, p);
      return null;
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
  }
  return last || "The email was not sent.";
}

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://chandakgroup.tech").replace(/\/+$/, "");
}

/** The email exactly as it would go out now: subject and HTML body. */
export async function renderSchedule(s: ReportSchedule, opts: { snapshotDays?: number; withExcel?: boolean } = {}): Promise<{ subject: string; html: string; snapshotUrl: string | null; attachments: EmailAttachment[] }> {
  const data = await buildReportData(s);
  const needsLegacySnapshot = !["daily-tracker", "performance"].includes(s.link_view);
  const snapshotUrl = needsLegacySnapshot
    ? await saveSnapshot(s, data, opts.snapshotDays ?? SNAPSHOT_DAYS).catch((e) => {
        console.warn("[liaison-reports] snapshot not saved:", e);
        return null;
      })
    : null;
  let projectNames: string[] = [];
  if (s.filters.project_ids.length) {
    const { data: ps } = await supabaseAdmin.from("liaison_projects").select("name").in("id", s.filters.project_ids);
    projectNames = ((ps || []) as Row[]).map((p) => String(p.name));
  }
  let ownerNames: string[] = [];
  if (s.filters.owner_ids.length) {
    const { data: us } = await supabaseAdmin.from("user_master").select("full_name").in("id", s.filters.owner_ids);
    ownerNames = ((us || []) as Row[]).map((u) => String(u.full_name || "")).filter(Boolean);
  }
  const attachments: EmailAttachment[] = [];
  if (opts.withExcel && s.sections.attach_excel) {
    const buf = await buildReportExcelBuffer(s, data);
    attachments.push({
      filename: `Liaison-Summary-${data.today}.xlsx`,
      content: buf,
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  }
  return { subject: `${s.name} · ${formatTenantDate(data.today)}`, html: renderReportHtml(s, data, siteUrl(), projectNames, ownerNames, snapshotUrl), snapshotUrl, attachments };
}

/** Builds and sends one schedule's report. Returns null when sent, else the error. */
export async function sendSchedule(s: ReportSchedule, to: string[], cc: string[]): Promise<string | null> {
  try {
    const { subject, html, attachments } = await renderSchedule(s, { withExcel: Boolean(s.sections.attach_excel) });
    return await sendReportEmail(to, cc, subject, html, attachments);
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** Job loop: sends every schedule that is due now, once per slot. */
export async function runDueReportSchedules(now = new Date()): Promise<{ sent: number; failed: number }> {
  if (now.getUTCMinutes() < 10) await purgeExpiredSnapshots().catch(() => undefined);
  const list = await readSchedules();
  const due = list.map((s) => ({ s, slot: dueSlot(s, now) })).filter((x) => x.slot);
  if (!due.length) return { sent: 0, failed: 0 };
  // Mark the slots first, so a second server process or a slow send never sends twice.
  const marked = list.map((s) => {
    const d = due.find((x) => x.s.id === s.id);
    return d ? { ...s, last_slot: d.slot } : s;
  });
  const err = await writeSchedules(marked, null);
  if (err) {
    console.warn("[liaison-reports] could not mark slots:", err);
    return { sent: 0, failed: 0 };
  }
  let sent = 0;
  let failed = 0;
  const runs = new Map<string, ReportRun>();
  for (const { s } of due) {
    const e = await sendSchedule(s, s.to, s.cc);
    runs.set(s.id, { at: new Date().toISOString(), kind: "scheduled", ok: !e, recipients: s.to.length + s.cc.length, ...(e ? { error: e.slice(0, 300) } : {}) });
    if (e) failed += 1;
    else sent += 1;
  }
  // Save the history on top of whatever is stored now (someone may have edited a schedule meanwhile).
  const fresh = await readSchedules();
  await writeSchedules(
    fresh.map((s) => (runs.has(s.id) ? withRun(s, runs.get(s.id)!) : s)),
    null
  );
  return { sent, failed };
}

/* ------------------------------------------------------------------ */
/* Read-only timeline links (no login)                                 */
/* ------------------------------------------------------------------ */

/** Each sent report saves a frozen copy of its timeline; the email's button opens it without a login. */
export const SNAPSHOT_DAYS = 30;
const SNAPSHOT_MODULE = "liaison_report_snapshot";
export const SNAPSHOT_PREFIX = "lr-";

export interface SnapshotStage {
  id: string;
  seq: number;
  name: string;
  responsible_party: string | null;
  planned_start: string | null;
  planned_end: string | null;
  actual_end: string | null;
  status: string;
  is_milestone: boolean;
  task_statuses: string[];
}
export interface SnapshotTimeline {
  id: string;
  case_no: string;
  title: string;
  project_name: string;
  owner_name: string | null;
  holidays: string[];
  status: string;
  route: string | null;
  start_date: string | null;
  target_date: string | null;
  stages: SnapshotStage[];
}
export interface ReportSnapshot {
  name: string;
  as_of: string;
  created_at: string;
  expires_at: string;
  calendar: { weekly_off: number[]; holidays: string[]; names: Record<string, string> };
  timelines: SnapshotTimeline[];
  /** Milestones list rows, as the app's Milestones page shows them. */
  rows?: CaseRow[];
  view?: LinkView;
}

type HolidayRow = { date: string; name: string; region: string | null };

/** Weekly off days and holidays as Settings has them (all-region ones, plus each project's region). */
async function readWorkCalendar(): Promise<{ weekly_off: number[]; list: HolidayRow[]; project_region: Record<string, string> }> {
  const [{ data: st }, { data: cal }] = await Promise.all([
    supabaseAdmin.from("liaison_settings").select("weekly_off, holidays").eq("id", 1).maybeSingle(),
    supabaseAdmin.from("core_module_settings").select("value_json").eq("module_key", "liaison").eq("key", "holiday_calendar").maybeSingle(),
  ]);
  const v = (cal?.value_json || {}) as { holidays?: HolidayRow[]; project_region?: Record<string, string> };
  const list: HolidayRow[] = (Array.isArray(v.holidays) ? v.holidays : [])
    .filter((h) => h && /^\d{4}-\d{2}-\d{2}$/.test(String(h.date)))
    .map((h) => ({ date: String(h.date), name: String(h.name || ""), region: h.region ? String(h.region) : null }));
  for (const d of ((st?.holidays as string[]) || []).map(String)) if (!list.some((h) => h.date === d && !h.region)) list.push({ date: d, name: "", region: null });
  return { weekly_off: ((st?.weekly_off as number[]) || [0]).map(Number), list, project_region: v.project_region || {} };
}

async function saveSnapshot(s: ReportSchedule, d: ReportData, days: number): Promise<string> {
  const cal = await readWorkCalendar();
  const names: Record<string, string> = {};
  for (const h of cal.list) {
    const label = [h.name || "Holiday", h.region ? `(${h.region})` : ""].filter(Boolean).join(" ");
    names[h.date] = names[h.date] ? `${names[h.date]}, ${label}` : label;
  }
  const holidaysFor = (projectId: string) => {
    const region = cal.project_region[projectId] || null;
    return Array.from(new Set(cal.list.filter((h) => !h.region || (region && h.region === region)).map((h) => h.date))).sort();
  };
  const caseRows = await loadCaseRows(null, d.milestones.map((m) => m.id));
  const now = new Date();
  const snap: ReportSnapshot = {
    name: s.name,
    view: s.link_view,
    rows: caseRows.rows,
    as_of: d.today,
    created_at: now.toISOString(),
    expires_at: new Date(now.getTime() + days * 86400000).toISOString(),
    calendar: { weekly_off: cal.weekly_off, holidays: Array.from(new Set(cal.list.filter((h) => !h.region).map((h) => h.date))).sort(), names },
    timelines: d.milestones.map((m) => ({
      id: m.id,
      case_no: m.case_no,
      title: m.title,
      project_name: m.project,
      owner_name: m.owner === "—" ? null : m.owner,
      holidays: holidaysFor(m.project_id),
      status: m.status,
      route: m.route,
      start_date: m.start_date,
      target_date: m.target_date,
      stages: m.stages.map((x) => ({
        id: x.id,
        seq: x.seq,
        name: x.name,
        responsible_party: x.responsible_party,
        planned_start: x.start,
        planned_end: x.end,
        actual_end: x.actual_end,
        status: x.status,
        is_milestone: x.is_milestone,
        task_statuses: x.task_statuses,
      })),
    })),
  };
  const token = `${SNAPSHOT_PREFIX}${randomBytes(24).toString("base64url")}`;
  const { error } = await supabaseAdmin
    .from("core_module_settings")
    .insert({ module_key: SNAPSHOT_MODULE, key: token, value_json: snap, updated_by: null, updated_at: snap.created_at });
  if (error) throw new Error(error.message);
  return `${siteUrl()}/share/${token}${s.link_view && s.link_view !== "timeline" ? `?view=${s.link_view}` : ""}`;
}

/** The frozen copy behind a link, or null when the link is unknown or has expired. */
export async function readSnapshot(token: string): Promise<ReportSnapshot | null> {
  if (!token.startsWith(SNAPSHOT_PREFIX) || token.length > 80) return null;
  const { data } = await supabaseAdmin.from("core_module_settings").select("value_json").eq("module_key", SNAPSHOT_MODULE).eq("key", token).maybeSingle();
  const snap = (data?.value_json || null) as ReportSnapshot | null;
  if (!snap || !snap.expires_at || Date.parse(snap.expires_at) < Date.now()) return null;
  return snap;
}

/** Removes copies whose links have expired. */
export async function purgeExpiredSnapshots(): Promise<void> {
  await supabaseAdmin.from("core_module_settings").delete().eq("module_key", SNAPSHOT_MODULE).lt("value_json->>expires_at", new Date().toISOString());
}
