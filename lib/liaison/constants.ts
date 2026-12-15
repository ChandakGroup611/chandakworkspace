/** Shared, client-safe constants and types for the Liaison Tracker module. */

export const TASK_TYPES = [
  "Authority visit",
  "Letter or submission",
  "Follow-up call",
  "Meeting",
  "Document collection",
  "Site inspection",
  "Payment",
  "Internal approval",
  "Drafting",
  "Other",
] as const;

export const TASK_STATUSES = ["Open", "In progress", "Waiting on authority", "On hold", "Done"] as const;
export const PRIORITIES = ["High", "Medium", "Low"] as const;
export const CASE_STATUSES = ["Open", "Waiting on authority", "On hold", "Closed", "Dropped"] as const;
export const STAGE_STATUSES = ["Not started", "In progress", "Waiting on authority", "Done", "Skipped"] as const;
export const PROJECT_STATUSES = ["Active", "On hold", "Completed", "Archived"] as const;
export const AUTHORITY_TYPES = ["Central PSU", "State authority", "Municipal", "Police", "Utility", "Registration", "Other"] as const;
export const LIAISON_CATEGORIES = ["Lease or allotment", "NOC", "Permission", "Registration", "Utility", "Renewal", "Other"] as const;
export const REMINDERS = ["None", "On the due date, 9:00 am", "1 day before, 9:00 am", "2 days before, 9:00 am", "1 week before"] as const;
export const REPEAT_RULES = ["Does not repeat", "Daily", "Weekly", "Every 2 weeks", "Monthly"] as const;
export const RISK_LEVELS = ["High", "Medium", "Low"] as const;
export const RISK_STATUSES = ["Open", "Watching", "Closed"] as const;
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Days before the due date that a task's reminder goes out; null means no reminder. */
export const REMINDER_LEAD_DAYS: Record<string, number | null> = {
  None: null,
  "On the due date, 9:00 am": 0,
  "1 day before, 9:00 am": 1,
  "2 days before, 9:00 am": 2,
  "1 week before": 7,
};

/** Module settings kept in liaison_settings (one row). */
export interface LiaisonSettings {
  /** Yes: every task and every case stage needs approval before it is done. */
  approval_mandatory: boolean;
  /** Yes: alerts also go by email (the system email settings still apply). */
  email_alerts: boolean;
  /** Days of the week with no work, 0 = Sunday. */
  weekly_off: number[];
  /**
   * Holidays that count, YYYY-MM-DD: those for all regions, plus the project's region's own when
   * the settings were read for a project.
   */
  holidays: string[];
  /** Every holiday with its name and region (null = all regions). */
  holiday_list: HolidayEntry[];
  /** Region names, such as Maharashtra or Gujarat. */
  regions: string[];
  /** Region of each project, by project id. A project without one follows all-region holidays only. */
  project_region: Record<string, string>;
  updated_at: string | null;
  updated_by_name: string | null;
}

/** One holiday. region null means it applies everywhere. */
export interface HolidayEntry {
  date: string;
  name: string;
  region: string | null;
}

/** Holidays for one project: all-region ones plus its region's. */
export function projectHolidays(s: Pick<LiaisonSettings, "holiday_list" | "project_region">, projectId: string | null | undefined): string[] {
  const region = projectId ? s.project_region[projectId] || null : null;
  return Array.from(new Set(s.holiday_list.filter((h) => !h.region || (region && h.region === region)).map((h) => h.date))).sort();
}

export const DEFAULT_SETTINGS: LiaisonSettings = { approval_mandatory: false, email_alerts: false, weekly_off: [0], holidays: [], holiday_list: [], regions: [], project_region: {}, updated_at: null, updated_by_name: null };

/** Next date for a repeating task, or null when it does not repeat. */
export function nextRepeatDate(date: string, rule: string): string | null {
  const d = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  if (rule === "Daily") d.setUTCDate(d.getUTCDate() + 1);
  else if (rule === "Weekly") d.setUTCDate(d.getUTCDate() + 7);
  else if (rule === "Every 2 weeks") d.setUTCDate(d.getUTCDate() + 14);
  else if (rule === "Monthly") {
    // Same day next month, or that month's last day (31 Jan → 28 Feb), never spilling into the month after.
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + 1);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
  }
  else return null;
  return d.toISOString().slice(0, 10);
}

export type TaskStatus = (typeof TASK_STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];

export interface ChecklistItem {
  text: string;
  done: boolean;
}

export interface LiaisonTask {
  id: string;
  task_no: number;
  title: string;
  description: string | null;
  task_type: string;
  priority: Priority;
  status: TaskStatus;
  project_id: string;
  sub_project_id: string | null;
  case_id: string | null;
  stage_id: string | null;
  authority_id: string | null;
  contact_id: string | null;
  owner_id: string;
  co_owner_ids: string[];
  watcher_ids: string[];
  reviewer_id: string | null;
  start_date: string | null;
  due_date: string;
  due_time: string | null;
  reminder: string;
  repeat_rule: string;
  estimated_hours: number | null;
  depends_on_task_id: string | null;
  needs_approval: boolean;
  approval_status: string | null;
  expected_outcome: string | null;
  location: string | null;
  expected_cost: number | null;
  tags: string[];
  checklist: ChecklistItem[];
  linked_documents: string[];
  completed_at: string | null;
  next_task_id?: string | null;
  original_start_date?: string | null;
  original_end_date?: string | null;
  extended_start_date?: string | null;
  extended_end_date?: string | null;
  extended_days?: number;
  extension_count?: number;
  last_extended_at?: string | null;
  last_extended_by?: string | null;
  last_extended_by_name?: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface LiaisonAuditRow {
  id: string;
  action: string;
  field_label: string;
  old_display: string | null;
  new_display: string | null;
  reason: string | null;
  actor_name: string | null;
  actor_role: string | null;
  actor_department_name: string | null;
  source: string;
  created_at: string;
}

/** Fields of a task that are written to the per-task audit log, with their labels. */
export const TASK_FIELD_LABELS: Record<string, string> = {
  title: "Title",
  description: "Description",
  task_type: "Task type",
  priority: "Priority",
  status: "Status",
  project_id: "Project",
  sub_project_id: "Sub-project",
  case_id: "Linked milestone",
  stage_id: "Linked stage",
  authority_id: "Authority",
  contact_id: "Authority contact",
  owner_id: "Owner",
  co_owner_ids: "Co-owners",
  watcher_ids: "Watchers",
  reviewer_id: "Reviewer",
  start_date: "Start date",
  due_date: "Due date",
  due_time: "Due time",
  reminder: "Reminder",
  repeat_rule: "Repeat",
  estimated_hours: "Estimated hours",
  depends_on_task_id: "Depends on",
  needs_approval: "Needs approval",
  expected_outcome: "Expected outcome",
  location: "Location",
  expected_cost: "Expected cost",
  tags: "Tags",
  checklist: "Checklist",
  linked_documents: "Linked documents",
};

export const EDITABLE_TASK_FIELDS = Object.keys(TASK_FIELD_LABELS);

/* Recycle bin */

export type BinKind =
  | "cases" | "tasks" | "letters" | "documents" | "payments" | "followups" | "risks" | "files"
  | "templates" | "projects" | "sub_projects" | "authorities" | "contacts" | "types";

export const BIN_LABEL: Record<BinKind, string> = {
  cases: "Milestone",
  tasks: "Task",
  letters: "Letter",
  documents: "Document",
  payments: "Payment",
  followups: "Visit or call",
  risks: "Risk",
  files: "File",
  templates: "Saved route",
  projects: "Project",
  sub_projects: "Sub-project",
  authorities: "Authority",
  contacts: "Authority contact",
  types: "Liaison type",
};

/* ------------------------------------------------------------------ */
/* Milestones                                                          */
/* ------------------------------------------------------------------ */

/** A stage that is not done and is due within this many days counts as at risk. */
export const AT_RISK_DAYS = 3;

export type MilestoneHealth = "On track" | "At risk" | "Late" | "Done";

/**
 * Health of one stage against its due date, on India "today":
 * Late when the due date has passed and it is not done; At risk when it is due within
 * AT_RISK_DAYS days and has not started, or when a stage it waits for is late.
 */
export function stageHealth(st: { status: string; planned_end: string | null }, today: string, waitsOnLate = false): MilestoneHealth {
  if (st.status === "Done" || st.status === "Skipped") return "Done";
  if (st.planned_end && st.planned_end < today) return "Late";
  if (waitsOnLate) return "At risk";
  if (st.planned_end && st.status === "Not started") {
    const days = Math.round((Date.parse(`${st.planned_end}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
    if (days <= AT_RISK_DAYS) return "At risk";
  }
  return "On track";
}
