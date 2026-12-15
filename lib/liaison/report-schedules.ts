import { supabaseAdmin } from "@/lib/supabase/service_role";
import { addDaysYYYYMMDD, formatTenantDate, todayIST } from "@/lib/utils/date-utils";
import { escapeHtml } from "@/lib/email/email-renderer";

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
    filters: {
      project_ids: Array.isArray(s.filters?.project_ids) ? s.filters!.project_ids.map(String) : [],
      owner_ids: Array.isArray(s.filters?.owner_ids) ? s.filters!.owner_ids.map(String) : [],
      case_ids: Array.isArray(s.filters?.case_ids) ? s.filters!.case_ids.map(String) : [],
      include_closed: Boolean(s.filters?.include_closed),
    },
    sections: { summary: s.sections?.summary !== false, stages: s.sections?.stages !== false, tasks: s.sections?.tasks !== false },
    tasks: { overdue: s.tasks?.overdue !== false, due_soon: s.tasks?.due_soon !== false, open: Boolean(s.tasks?.open) },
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
    owner: string;
    status: string;
    start: string | null;
    end: string | null;
    done: number;
    total: number;
    behind: boolean;
    stages: { seq: number; name: string; owner: string; start: string | null; end: string | null; actual_end: string | null; status: string; late_days: number }[];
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

  const [{ data: stages }, { data: tasks }, { data: projects }] = await Promise.all([
    supabaseAdmin
      .from("liaison_case_stages")
      .select("case_id, seq, name, owner_id, planned_start, planned_end, actual_end, status")
      .in("case_id", caseIds.length ? caseIds : none)
      .order("seq"),
    wantTasks ? tq : Promise.resolve({ data: [] as Row[] }),
    supabaseAdmin.from("liaison_projects").select("id, name"),
  ]);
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
      owner: nameOf.get(String(c.owner_id)) || "—",
      status: String(c.status),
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
const STATUS_TONE: Record<string, string> = {
  Open: "not-started", "Not started": "not-started", Planned: "not-started",
  "In progress": "in-progress", Submitted: "in-progress",
  "Waiting on authority": "waiting", Pending: "waiting",
  "On hold": "on-hold",
  Returned: "behind", Rejected: "behind",
  Done: "closed", Closed: "closed", Completed: "closed", Approved: "closed",
  Dropped: "dropped", Skipped: "dropped",
};
const PRIORITY_HEX: Record<string, string> = { High: "#dc2626", Medium: "#ea580c", Low: "#0d9488" };

function pill(text: string, hex: string): string {
  return `<span style="display:inline-block;padding:2px 8px;border-radius:6px;border:1px solid ${hex}66;background:${hex}1f;color:${hex};font-size:12px;font-weight:600;white-space:nowrap;">${escapeHtml(text)}</span>`;
}
const statusPill = (s: string) => pill(s, STATUS_HEX[STATUS_TONE[s] || "not-started"]);
const date = (d: string | null) => (d ? formatTenantDate(d) : "—");

const TH = "padding:8px 10px;border-bottom:1px solid #e2e8f0;background:#f8fafc;text-align:left;font-size:12px;font-weight:600;color:#475569;white-space:nowrap;";
const TD = "padding:8px 10px;border-bottom:1px solid #eef2f6;font-size:13px;color:#0f172a;vertical-align:top;";

function table(head: string[], rows: string[][]): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;">
<tr>${head.map((h) => `<th style="${TH}">${escapeHtml(h)}</th>`).join("")}</tr>
${rows.map((r) => `<tr>${r.map((c) => `<td style="${TD}">${c}</td>`).join("")}</tr>`).join("\n")}
</table>`;
}

function filtersLine(s: ReportSchedule, projectNames: string[]): string {
  const bits = [
    projectNames.length ? `Projects: ${projectNames.join(", ")}` : "All projects",
    s.filters.case_ids.length ? `${s.filters.case_ids.length} picked milestone${s.filters.case_ids.length === 1 ? "" : "s"}` : null,
    s.filters.owner_ids.length ? `${s.filters.owner_ids.length} owner${s.filters.owner_ids.length === 1 ? "" : "s"}` : null,
    s.filters.include_closed ? "closed milestones included" : "milestones in progress",
  ].filter(Boolean);
  return bits.join(" · ");
}

export function renderReportHtml(s: ReportSchedule, d: ReportData, site: string, projectNames: string[]): string {
  const link = (path: string, text: string) => `<a href="${site}${path}" style="color:#2563eb;text-decoration:none;">${text}</a>`;
  const parts: string[] = [];
  const behind = d.milestones.filter((m) => m.behind).length;
  const overdue = d.tasks.filter((t) => t.bucket === "Overdue").length;

  parts.push(`<p style="margin:0 0 4px;font-size:20px;font-weight:700;color:#0f172a;">${escapeHtml(s.name)}</p>
<p style="margin:0 0 16px;font-size:13px;color:#64748b;">${escapeHtml(formatTenantDate(d.today))} · ${escapeHtml(filtersLine(s, projectNames))}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;"><tr>
${[
  ["Milestones", String(d.milestones.length), "#0f172a"],
  ["Behind plan", String(behind), behind ? "#dc2626" : "#0f172a"],
  ["Overdue tasks", String(overdue), overdue ? "#dc2626" : "#0f172a"],
]
  .map(([k, v, c]) => `<td style="padding:10px 16px;border:1px solid #e2e8f0;border-radius:8px;"><div style="font-size:12px;color:#64748b;">${k}</div><div style="font-size:20px;font-weight:700;color:${c};">${v}</div></td><td style="width:8px;"></td>`)
  .join("")}
</tr></table>`);

  if (s.sections.summary) {
    parts.push(`<p style="margin:20px 0 8px;font-size:16px;font-weight:700;color:#0f172a;">Milestones</p>`);
    parts.push(
      d.milestones.length
        ? table(
            ["Milestone", "Project", "Owner", "Status", "Start", "Target", "Progress"],
            d.milestones.map((m) => [
              `${link(`/liaison/milestones/${m.id}`, escapeHtml(m.case_no))}<br><span style="color:#334155;">${escapeHtml(m.title)}</span>`,
              escapeHtml(m.project),
              escapeHtml(m.owner),
              `${statusPill(m.status)}${m.behind ? `<br>${pill("Behind plan", STATUS_HEX.behind)}` : ""}`,
              date(m.start),
              date(m.end),
              m.total ? `${m.done} of ${m.total} stages` : "No stages",
            ])
          )
        : `<p style="font-size:13px;color:#64748b;">No milestones match this schedule.</p>`
    );
  }

  if (s.sections.stages) {
    const withStages = d.milestones.filter((m) => m.stages.length);
    if (withStages.length) parts.push(`<p style="margin:24px 0 8px;font-size:16px;font-weight:700;color:#0f172a;">Stages by milestone</p>`);
    for (const m of withStages) {
      parts.push(`<p style="margin:16px 0 6px;font-size:14px;font-weight:600;color:#0f172a;">${link(`/liaison/milestones/${m.id}`, escapeHtml(m.case_no))} · ${escapeHtml(m.title)} <span style="font-weight:400;color:#64748b;">· ${escapeHtml(m.owner)}</span></p>`);
      parts.push(
        table(
          ["Step", "Stage", "Owner", "Planned", "Status"],
          m.stages.map((x) => [
            String(x.seq),
            escapeHtml(x.name),
            escapeHtml(x.owner),
            `${date(x.start)} – ${date(x.end)}${x.actual_end ? `<br><span style="color:#64748b;">Done ${date(x.actual_end)}</span>` : ""}`,
            `${statusPill(x.status)}${x.late_days ? `<br><span style="color:#dc2626;font-size:12px;">${x.late_days} day${x.late_days === 1 ? "" : "s"} late</span>` : ""}`,
          ])
        )
      );
    }
  }

  if (s.sections.tasks) {
    parts.push(`<p style="margin:24px 0 8px;font-size:16px;font-weight:700;color:#0f172a;">Tasks</p>`);
    parts.push(
      d.tasks.length
        ? table(
            ["Task", "Milestone", "Owner", "Priority", "Due", "Status"],
            d.tasks.map((t) => [
              `${link(`/liaison/tasks/${t.id}`, `T-${t.task_no}`)} ${escapeHtml(t.title)}`,
              escapeHtml(t.milestone || "—"),
              escapeHtml(t.owner),
              pill(t.priority, PRIORITY_HEX[t.priority] || PRIORITY_HEX.Low),
              `${date(t.due)}${t.bucket === "Overdue" ? `<br><span style="color:#dc2626;font-size:12px;">Overdue</span>` : ""}`,
              statusPill(t.status),
            ])
          )
        : `<p style="font-size:13px;color:#64748b;">No tasks match this schedule.</p>`
    );
  }

  parts.push(`<p style="margin:24px 0 0;font-size:12px;color:#94a3b8;">Sent by Chandak Workspace, Liaison Tracker. ${link("/liaison/timeline", "Open the timeline")} · ${link("/liaison/settings#email-reports", "Manage this schedule")}</p>`);

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f1f5f9;"><tr><td align="center" style="padding:16px 8px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:960px;background:#ffffff;border-radius:12px;border:1px solid #e2e8f0;"><tr><td style="padding:20px 16px;overflow-x:auto;">
${parts.join("\n")}
</td></tr></table></td></tr></table></body></html>`;
}

/* ------------------------------------------------------------------ */
/* Sending (To and CC, through the active email provider)              */
/* ------------------------------------------------------------------ */

export async function sendReportEmail(to: string[], cc: string[], subject: string, html: string): Promise<string | null> {
  const { data: providers } = await supabaseAdmin.from("email_providers").select("*").eq("is_active", true).order("priority_level", { ascending: true });
  if (!providers?.length) return "No email provider is set up. Add one in the system email settings.";
  const { dispatchEmail } = await import("@/lib/actions/email-queue");
  let last = "";
  for (const p of providers) {
    try {
      await dispatchEmail({ recipient_email: to.join(", "), cc: cc.length ? cc.join(", ") : undefined, subject, html_body: html, body_template: html }, p);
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
export async function renderSchedule(s: ReportSchedule): Promise<{ subject: string; html: string }> {
  const data = await buildReportData(s);
  let projectNames: string[] = [];
  if (s.filters.project_ids.length) {
    const { data: ps } = await supabaseAdmin.from("liaison_projects").select("name").in("id", s.filters.project_ids);
    projectNames = ((ps || []) as Row[]).map((p) => String(p.name));
  }
  return { subject: `${s.name} · ${formatTenantDate(data.today)}`, html: renderReportHtml(s, data, siteUrl(), projectNames) };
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
