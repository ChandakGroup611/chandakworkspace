/**
 * Leadership Action Meeting: fixed lists and shared types (client and server).
 * Statuses and rules follow the Zoho Projects portal they replace (review of 24 Dec 2026).
 */

export const TASK_STATUSES = ["Open", "In progress", "In review", "On hold", "Closed", "Cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Statuses that count as done (Zoho: closed type). */
export const DONE_STATUSES: readonly string[] = ["Closed", "Cancelled"];
/** Moving a task into one of these needs a short reason, posted as an update. */
export const REASON_STATUSES: readonly string[] = ["On hold", "Cancelled"];

export const PRIORITIES = ["None", "Low", "Medium", "High"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PROJECT_STATUSES = ["Active", "On hold", "Completed", "Cancelled"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** Reason types for a due-date change (spec of 24 Dec 2026). Stored as "Type: note" in the reason text. */
export const DUE_REASON_TYPES = ["Design change", "Authority delay", "Vendor delay", "Site condition", "Funds", "Other"] as const;
/** Split a stored reason into its type and note; reasons without a known type count as "Other". */
export function splitDueReason(reason: string | null | undefined, types: readonly string[] = DUE_REASON_TYPES): { type: string; note: string } {
  const r = String(reason || "").trim();
  for (const t of types) if (r.startsWith(`${t}:`)) return { type: t, note: r.slice(t.length + 1).trim() };
  return { type: "Other", note: r };
}

/** Alert types an admin can switch between app and email, app only, or off. */
export const HOD_ALERT_EVENTS: { id: string; label: string }[] = [
  { id: "HOD_MEET_TASK_ASSIGNED", label: "A task is assigned to someone" },
  { id: "HOD_MEET_TASK_STATUS", label: "A task's status changes" },
  { id: "HOD_MEET_TASK_DUE", label: "A due date moves" },
  { id: "HOD_MEET_TASK_COMMENT", label: "Someone posts an update on a task" },
  { id: "HOD_MEET_MENTION", label: "Someone is @mentioned" },
  { id: "HOD_MEET_TASK_UPDATED", label: "A task is edited" },
  { id: "HOD_MEET_TASK_HEALTH", label: "A check-in says at risk or blocked" },
  { id: "HOD_MEET_DAILY_REMINDER", label: "Daily reminder of due and overdue tasks" },
  { id: "HOD_MEET_DIGEST", label: "Personal daily or weekly digest" },
  { id: "HOD_MEET_TASK_REMINDER", label: "A reminder someone set on a task" },
  { id: "HOD_MEET_EXPORT", label: "Scheduled export ready" },
];

/** Widgets a custom dashboard can hold. */
export const HOD_WIDGETS = [
  { kind: "kpi:open", label: "Number: open tasks" },
  { kind: "kpi:overdue", label: "Number: overdue" },
  { kind: "kpi:week", label: "Number: due in 7 days" },
  { kind: "kpi:nodate", label: "Number: no due date" },
  { kind: "kpi:closed_month", label: "Number: closed this month" },
  { kind: "kpi:slipped", label: "Number: due date moved" },
  { kind: "block:status", label: "Chart: tasks by status" },
  { kind: "block:owner", label: "Chart: open tasks by owner" },
  { kind: "block:priority", label: "Chart: open tasks by priority" },
  { kind: "block:milestone", label: "Chart: open tasks by milestone" },
  { kind: "block:milestone_status", label: "Chart: milestones by status" },
  { kind: "block:completion", label: "Chart: completion by owner" },
  { kind: "matrix", label: "Heatmap: status by owner" },
  { kind: "weekly", label: "Chart: created and closed per week" },
] as const;

/** Dependency link types (finish-to-start is the usual one). */
export const DEP_TYPES = [
  { id: "FS", label: "Finish to start", hint: "starts after it finishes" },
  { id: "SS", label: "Start to start", hint: "starts after it starts" },
  { id: "FF", label: "Finish to finish", hint: "finishes after it finishes" },
  { id: "SF", label: "Start to finish", hint: "finishes after it starts" },
] as const;
export function depLabel(type: string | undefined, lag: number | undefined): string {
  const t = DEP_TYPES.find((d) => d.id === (type || "FS"))?.label || "Finish to start";
  return lag ? `${t}, ${lag > 0 ? "+" : ""}${lag} day${Math.abs(lag) === 1 ? "" : "s"}` : t;
}

/** Approval tracker: stages and the usual approvals for a Maharashtra real-estate project (others can be typed). */
export const APPROVAL_STAGES = ["Not applied", "Applied", "Query raised", "Approved", "Rejected", "Not needed"] as const;
export const APPROVAL_TYPES = [
  "RERA registration",
  "IOD / layout approval",
  "Commencement certificate (CC)",
  "Plinth CC",
  "Further CC",
  "Fire NOC",
  "Environment clearance",
  "Tree NOC",
  "Water and sewerage NOC",
  "Height clearance (AAI)",
  "Occupation certificate (OC)",
  "Building completion certificate",
  "Society registration",
  "Conveyance",
] as const;

/** Weekly check-in values. */
export const HOD_HEALTH = ["On track", "At risk", "Blocked"] as const;

export const isDone = (status: string | null | undefined) => DONE_STATUSES.includes(String(status || ""));

/** One colour per status, using the shared --status-* tokens (same tones as Liaison). */
const TONE: Record<string, string> = {
  Open: "not-started",
  "In progress": "in-progress",
  "In review": "waiting",
  "On hold": "on-hold",
  Closed: "closed",
  Cancelled: "dropped",
  Active: "in-progress",
  Completed: "closed",
};
/** CSS name part for a status or priority, for the colours an admin picks (set on .hod-ui by the module layout). */
export function hodColorKey(name: string): string {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x";
}

/** Builds the CSS that applies admin-picked colours. Only #rrggbb values get through. */
export function hodListColorsCss(colors: { status?: Record<string, string>; priority?: Record<string, string> } | null | undefined): string {
  const hex = /^#[0-9a-fA-F]{6}$/;
  const out: string[] = [];
  for (const [kind, map] of [["s", colors?.status || {}], ["p", colors?.priority || {}]] as const) {
    for (const [name, c] of Object.entries(map)) {
      if (!hex.test(c)) continue;
      const k = `--hod-c${kind}-${hodColorKey(name)}`;
      out.push(`${k}-text: color-mix(in srgb, ${c} 82%, var(--color-heading)); ${k}-bg: color-mix(in srgb, ${c} 14%, var(--color-surface)); ${k}-border: color-mix(in srgb, ${c} 45%, transparent);`);
    }
  }
  return out.length ? `.hod-ui { ${out.join(" ")} }` : "";
}

/** Which of the six status shapes a status uses (custom statuses look like Open). */
export function hodStatusTone(status: string): string {
  return TONE[status] || "not-started";
}

export function hodStatusStyle(status: string): { color: string; backgroundColor: string; borderColor: string } {
  const t = TONE[status] || "not-started";
  const k = `--hod-cs-${hodColorKey(status)}`;
  return { color: `var(${k}-text, var(--status-${t}-text))`, backgroundColor: `var(${k}-bg, var(--status-${t}-soft))`, borderColor: `var(${k}-border, var(--status-${t}-border))` };
}

export interface HodPerson {
  id: string;
  name: string;
}

export interface HodTaskRow {
  id: string;
  code: string;
  title: string;
  status: string;
  priority: string;
  project_id: string;
  project_code: string;
  project_name: string;
  tasklist_id: string | null;
  tasklist_name: string | null;
  parent_task_id: string | null;
  owner_id: string | null;
  owner_name: string | null;
  legacy_owner_names: string[];
  helper_names: string[];
  start_date: string | null;
  due_date: string | null;
  original_due_date: string | null;
  due_change_count: number;
  last_due_change_reason: string | null;
  completed_on: string | null;
  updated_at: string;
  comment_count: number;
  /** Working days to the due date (negative = late); null when the working-day calendar is off. */
  work_days: number | null;
  /** Weekly check-in; null until the first one. */
  health: string | null;
  health_note: string | null;
  health_at: string | null;
  /** Sub-tasks and checklist items, for roll-up progress. */
  sub_total: number;
  sub_done: number;
  check_total: number;
  check_done: number;
  repeat_every: string | null;
  weight?: number;
  baseline_start?: string | null;
  baseline_due?: string | null;
  custom?: Record<string, string>;
  tags?: string[];
  /** Completion % the owner sets (Zoho's field); null when not set. */
  completion_pct?: number | null;
  follow_up?: boolean;
  team_id?: string | null;
  team_name?: string | null;
  /** Working days from start to due, when the working-day calendar is on. */
  work_duration?: number | null;
}

/** Calendar days from start to due, counting both ends; null without both dates. */
export function durationDays(start: string | null | undefined, due: string | null | undefined): number | null {
  if (!start || !due) return null;
  const d = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
  return d > 0 ? d : null;
}

/** Days past the due date for an open task (0 when not late). */
export function daysLate(due: string | null | undefined, today: string, done: boolean): number {
  if (!due || done || due >= today) return 0;
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / 86400000);
}

/** Tags are short, lower-case-insensitive labels; keep them tidy and unique. */
export function cleanTags(input: unknown): string[] {
  const arr = Array.isArray(input) ? input : String(input || "").split(",");
  const out: string[] = [];
  for (const raw of arr) {
    const t = String(raw || "").replace(/^#/, "").replace(/\s+/g, " ").trim().slice(0, 30);
    if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
  }
  return out.slice(0, 10);
}

/** How often a repeating task comes back. */
export const REPEAT_OPTIONS = ["Weekly", "Fortnightly", "Monthly", "Quarterly", "Yearly"] as const;

/** Done share of a task from its sub-tasks and checklist; null when it has neither. */
export function rollUp(t: { sub_total: number; sub_done: number; check_total: number; check_done: number }): number | null {
  const total = t.sub_total + t.check_total;
  return total ? Math.round(((t.sub_done + t.check_done) / total) * 100) : null;
}

export interface HodProjectRow {
  id: string;
  code: string;
  name: string;
  status: string;
  group_id: string | null;
  group_name: string | null;
  owner_id: string | null;
  owner_name: string | null;
  start_date: string | null;
  end_date: string | null;
  stage?: string | null;
  total: number;
  done: number;
  open: number;
  overdue: number;
  progress: number;
  milestones_total?: number;
  milestones_open?: number;
}

export const PROGRESS_METHODS = [
  { id: "count", label: "Share of tasks closed" },
  { id: "average", label: "Average progress of main tasks (counts sub-tasks)" },
  { id: "weight", label: "By task weight" },
] as const;
export const MILESTONE_CLOSE_RULES = [
  { id: "allow", label: "Allow closing with open tasks" },
  { id: "warn", label: "Warn, then allow" },
  { id: "block", label: "Don't allow until its tasks are closed" },
] as const;

export interface HodGroup {
  id: string;
  name: string;
  sort_order: number;
}

export interface HodSettings {
  reminders_on: boolean;
  email_alerts: boolean;
  remind_days_before: number;
  escalate_after_days: number;
}

export const DEFAULT_HOD_SETTINGS: HodSettings = { reminders_on: true, email_alerts: false, remind_days_before: 3, escalate_after_days: 7 };

/* ------------------------------------------------------------------ */
/* Email alerts an admin builds (hod_email_rules)                       */
/* ------------------------------------------------------------------ */

/** What a rule watches. "change" events look at what happened since the last send; "state" events list the tasks that match on the day. */
export const HOD_EMAIL_EVENTS = [
  { id: "task_created", label: "A task is added", kind: "change" },
  { id: "status_changed", label: "A task's status changes", kind: "change" },
  { id: "task_closed", label: "A task is closed", kind: "change" },
  { id: "due_changed", label: "A due date is moved", kind: "change" },
  { id: "owner_changed", label: "A task gets a new owner", kind: "change" },
  { id: "update_posted", label: "An update is posted on a task", kind: "change" },
  { id: "overdue", label: "Tasks are overdue", kind: "state" },
  { id: "due_today", label: "Original due date is today", kind: "state" },
  { id: "due_soon", label: "Tasks are due in the next few days", kind: "state" },
  { id: "due_today_updated", label: "Updated due date is today", kind: "state" },
  { id: "due_soon_updated", label: "Updated due date is in the next few days", kind: "state" },
  { id: "no_update", label: "Tasks with no update for some days", kind: "state" },
  { id: "no_due_date", label: "Open tasks with no due date", kind: "state" },
] as const;
export type HodEmailEvent = (typeof HOD_EMAIL_EVENTS)[number]["id"];

/** Who gets a rule's email. Specific people are picked from the people who have this module. */
export const HOD_EMAIL_RECIPIENTS = [
  { id: "owner", label: "Task owner" },
  { id: "co_owners", label: "Other owners" },
  { id: "followers", label: "Followers" },
  { id: "creator", label: "Person who added the task" },
  { id: "project_owner", label: "Project owner" },
] as const;

/** Task details a rule can show, in this order. */
export const HOD_EMAIL_FIELDS = [
  { id: "code", label: "Task ID" },
  { id: "title", label: "Task name" },
  { id: "project", label: "Project" },
  { id: "tasklist", label: "Task list" },
  { id: "status", label: "Status" },
  { id: "priority", label: "Priority" },
  { id: "owner", label: "Owner" },
  { id: "start_date", label: "Start date" },
  { id: "due_date", label: "Due date" },
  { id: "original_due", label: "First due date" },
  { id: "days_late", label: "Days late" },
  { id: "change", label: "What changed" },
  { id: "changed_by", label: "Changed by" },
  { id: "last_update", label: "Latest update" },
] as const;

/** Words that a rule's subject and message can use; each is filled in when the email goes out. */
export const HOD_EMAIL_PLACEHOLDERS = ["{name}", "{count}", "{rule}", "{date}", "{project}"] as const;

export interface HodEmailSchedule {
  /** instant: within about 10 minutes; daily and weekly: once, at the time given (India time). */
  mode: "instant" | "daily" | "weekly";
  time?: string;
  /** 0 Sunday to 6 Saturday. */
  day?: number;
}
