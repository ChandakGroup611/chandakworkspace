import { randomBytes } from "crypto";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { loadCaseRows, type CaseRow } from "@/lib/liaison/case-rows";
import { addDaysYYYYMMDD, formatTenantDate, todayIST } from "@/lib/utils/date-utils";
import { escapeHtml } from "@/lib/email/email-renderer";
import { milestoneTone as appMilestoneTone, stageTone, statusTone } from "@/components/liaison/statusColors";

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
/** Which app view the email's button opens (read-only copy, no login). */
export type LinkView = "timeline" | "dashboard" | "list";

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
  sections: { summary: boolean; stages: boolean; tasks: boolean };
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
    sections: { summary: s.sections?.summary !== false, stages: s.sections?.stages !== false, tasks: s.sections?.tasks !== false },
    tasks: { overdue: s.tasks?.overdue !== false, due_soon: s.tasks?.due_soon !== false, open: Boolean(s.tasks?.open) },
    link_view: s.link_view === "dashboard" || s.link_view === "list" ? s.link_view : "timeline",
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
  return { today, milestones, tasks: outTasks };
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
  const link = (path: string, text: string) => `<a href="${site}${path}" style="color:#2563eb;text-decoration:none;">${text}</a>`;
  const behind = d.milestones.filter((m) => m.behind).length;
  const done = d.milestones.filter((m) => m.status === "Closed").length;
  const onTrack = d.milestones.length - behind - done - d.milestones.filter((m) => m.status === "Dropped").length;
  const overdue = d.tasks.filter((t) => t.bucket === "Overdue").length;
  const out: string[] = [];

  // Header band
  out.push(`<tr><td bgcolor="#0f172a" style="background:#0f172a;padding:22px 24px;border-radius:14px 14px 0 0;">
<div style="font-size:11px;letter-spacing:.08em;color:#93c5fd;font-weight:700;">LIAISON TRACKER</div>
<div style="font-size:22px;font-weight:700;color:#ffffff;margin-top:4px;line-height:28px;">${escapeHtml(s.name)}</div>
<div style="font-size:12.5px;color:#cbd5e1;margin-top:4px;">${escapeHtml(formatTenantDate(d.today))} · ${escapeHtml(filtersLine(s, projectNames, ownerNames))}</div>
</td></tr>`);

  // KPI tiles
  const tile = (label: string, value: number, hex: string) =>
    `<td class="tile" width="25%" style="width:25%;padding:0 4px;vertical-align:top;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0;border-radius:10px;border-top:3px solid ${hex};"><tr><td style="padding:10px 12px;"><div style="font-size:11.5px;color:#64748b;">${label}</div><div style="font-size:24px;font-weight:800;color:${value && hex !== "#0f172a" ? hex : "#0f172a"};line-height:30px;">${value}</div></td></tr></table></td>`;
  out.push(`<tr><td style="padding:18px 20px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
${tile("Milestones", d.milestones.length, "#0f172a")}${tile("On track", Math.max(0, onTrack), STATUS_HEX["in-progress"])}${tile("Behind plan", behind, STATUS_HEX.behind)}${tile("Overdue tasks", overdue, STATUS_HEX.behind)}
</tr></table></td></tr>`);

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

  out.push(`<tr><td style="padding:22px 24px 24px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#2563eb" style="background:#2563eb;border-radius:8px;"><a href="${snapshotUrl || `${site}/liaison/timeline`}" style="display:inline-block;padding:10px 18px;font-size:13.5px;font-weight:700;color:#ffffff;text-decoration:none;">${snapshotUrl ? (s.link_view === "dashboard" ? "View dashboard" : s.link_view === "list" ? "View milestones list" : "View full timeline") : "Open the live timeline"}</a></td></tr></table>
${snapshotUrl ? `<div style="font-size:11.5px;color:#64748b;margin-top:8px;">Opens the same ${s.link_view === "dashboard" ? "dashboard" : s.link_view === "list" ? "Milestones list" : "Timeline view"} as the app (with Dashboard, Milestones and Timeline tabs), read only and as of ${escapeHtml(formatTenantDate(d.today))}. No login needed. The link works for ${SNAPSHOT_DAYS} days.</div>` : ""}
<div style="font-size:11.5px;color:#94a3b8;margin-top:14px;">Sent by Chandak Workspace, Liaison Tracker. ${link("/liaison/settings#email-reports", "Manage this schedule")}</div></td></tr>`);

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light">
<style>@media (max-width:600px){.tile{display:inline-block!important;width:50%!important;box-sizing:border-box;padding-bottom:8px!important;}}</style></head>
<body style="margin:0;padding:0;background:#eef2f7;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;-webkit-text-size-adjust:100%;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef2f7" style="background:#eef2f7;"><tr><td align="center" style="padding:20px 8px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:920px;background:#ffffff;border-radius:14px;border:1px solid #e2e8f0;">
${out.join("\n")}
</table></td></tr></table></body></html>`;
}

/* ------------------------------------------------------------------ */
/* Sending (To and CC, through the active email provider)              */
/* ------------------------------------------------------------------ */

export async function sendReportEmail(to: string[], cc: string[], subject: string, html: string): Promise<string | null> {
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
      await dispatchEmail({ recipient_email: allowedTo.join(", "), cc: allowedCc.length ? allowedCc.join(", ") : undefined, subject, html_body: html, body_template: html }, p);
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
export async function renderSchedule(s: ReportSchedule, opts: { snapshotDays?: number } = {}): Promise<{ subject: string; html: string; snapshotUrl: string | null }> {
  const data = await buildReportData(s);
  const snapshotUrl = await saveSnapshot(s, data, opts.snapshotDays ?? SNAPSHOT_DAYS).catch((e) => {
    console.warn("[liaison-reports] snapshot not saved:", e);
    return null;
  });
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
  return { subject: `${s.name} · ${formatTenantDate(data.today)}`, html: renderReportHtml(s, data, siteUrl(), projectNames, ownerNames, snapshotUrl), snapshotUrl };
}

/** Builds and sends one schedule's report. Returns null when sent, else the error. */
export async function sendSchedule(s: ReportSchedule, to: string[], cc: string[]): Promise<string | null> {
  try {
    const { subject, html } = await renderSchedule(s);
    return await sendReportEmail(to, cc, subject, html);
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
