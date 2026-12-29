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

/** Used only when the Activity categories master cannot be read (29 Dec 2026). */
export const ACTIVITY_CATEGORIES = [
  "Authority visit",
  "Phone follow-up",
  "Email / letter",
  "Internal meeting",
  "Document submission",
  "Leave",
  "Other",
] as const;
/** The "On leave" tick boxes save this category, so it can't be renamed or archived. */
export const LEAVE_CATEGORY = "Leave";

export interface LiaisonActivityCategory {
  id: string;
  name: string;
  sort_order: number;
  is_protected: boolean;
  is_active: boolean;
}

/** Liaison tasks were removed (28 Dec 2026). Stages no longer make tasks and no new task can be added. */
export const LIAISON_TASKS_ENABLED = false;

export const TASK_STATUSES = ["Open", "In progress", "Waiting on authority", "On hold", "Done"] as const;
export const PRIORITIES = ["High", "Medium", "Low"] as const;
export const CASE_STATUSES = ["Open", "Waiting on authority", "On hold", "Closed", "Dropped"] as const;
/** A milestone is finished when it is Closed or Dropped (old values) or Done (the status master's Done, 28 Dec 2026). */
export const isClosedCaseStatus = (status: unknown): boolean => status === "Closed" || status === "Dropped" || status === "Done" || status === "Completed";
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
  templates: "Pre Defined Template",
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
  if (st.planned_end && /^not started$/i.test(st.status)) {
    const days = Math.round((Date.parse(`${st.planned_end}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
    if (days <= AT_RISK_DAYS) return "At risk";
  }
  return "On track";
}

/* ------------------------------------------------------------------ */
/* Global Status/Priority Masters, Workflows, Daily Tracker & SLA      */
/* ------------------------------------------------------------------ */

export type MasterColorKey = "slate" | "sky" | "amber" | "indigo" | "rose" | "emerald";
export type StatusCategory = "Open" | "In progress" | "Waiting" | "On hold" | "Done" | "Dropped";
export type WorkflowTriggerType = "DUE_DATE_EXTENSION" | "TASK_COMPLETION" | "DAILY_SIGNOFF";
export type WorkflowApproverType = "LIAISON_MANAGER" | "PROJECT_HEAD" | "LIAISON_MANAGEMENT" | "SPECIFIC_USER";
export type WorkloadBand = "Available" | "Loaded" | "Overloaded";
export type SlaHealthLabel = "On time" | "Extended" | "Breached";

export interface LiaisonTaskStatusMaster {
  id: string;
  code: string;
  name: string;
  category: StatusCategory;
  color: MasterColorKey;
  sort_order: number;
  is_default: boolean;
  is_active: boolean;
}

export interface LiaisonTaskPriorityMaster {
  id: string;
  code: string;
  name: string;
  color: MasterColorKey;
  default_sla_days: number;
  sort_order: number;
  is_default: boolean;
  is_active: boolean;
}

export interface LiaisonExtendedSettings {
  require_extension_approval: boolean;
  self_extend_max_days: number;
  manager_extend_max_days: number;
  follow_custom_workflow: boolean;
  follow_custom_workflow_for_all_days: boolean;
  require_daily_signoff: boolean;
  user_capacity: number;
  exclude_off_days_from_sla: boolean;
  lock_baseline_dates: boolean;
  daily_reminder: boolean;
  daily_cutoff: string;
  sla_breach_alerts: boolean;
}

export const DEFAULT_EXTENDED_SETTINGS: LiaisonExtendedSettings = {
  require_extension_approval: true,
  self_extend_max_days: 2,
  manager_extend_max_days: 10,
  follow_custom_workflow: true,
  follow_custom_workflow_for_all_days: false,
  require_daily_signoff: true,
  user_capacity: 4,
  exclude_off_days_from_sla: true,
  lock_baseline_dates: true,
  daily_reminder: true,
  daily_cutoff: "18:30",
  sla_breach_alerts: true,
};

export interface LiaisonApprovalWorkflowStep {
  id?: string;
  seq: number;
  approver_type: WorkflowApproverType;
  specific_user_id: string | null;
  specific_user_name?: string | null;
  step_label: string;
}

export interface LiaisonApprovalWorkflow {
  id: string;
  name: string;
  trigger_type: WorkflowTriggerType;
  project_id: string | null;
  project_name: string | null;
  is_active: boolean;
  steps: LiaisonApprovalWorkflowStep[];
}

export interface LiaisonApprovalStepLog {
  id: string;
  step_seq: number;
  step_label: string;
  approver_type: WorkflowApproverType;
  approver_id: string | null;
  approver_name: string | null;
  decision: "Pending" | "Approved" | "Rejected" | "Waiting";
  note: string | null;
  decided_at: string | null;
}

export interface LiaisonApprovalRequest {
  id: string;
  request_no: string;
  request_type: WorkflowTriggerType;
  project_id: string | null;
  project_name: string | null;
  task_id: string | null;
  task_no: number | null;
  task_title: string | null;
  case_id?: string | null;
  case_no?: string | null;
  case_title?: string | null;
  stage_id?: string | null;
  stage_seq?: number | null;
  stage_name?: string | null;
  daily_log_date: string | null;
  requester_id: string;
  requester_name: string;
  title: string;
  reason: string | null;
  payload_json: Record<string, unknown>;
  current_step_seq: number;
  total_steps: number;
  current_approver_id: string | null;
  status: "Pending" | "Approved" | "Rejected" | "Cancelled";
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
  can_act: boolean;
  steps: LiaisonApprovalStepLog[];
}

export interface LiaisonSubtaskRow {
  id: string;
  task_no: number;
  parent_task_id: string;
  title: string;
  status: string;
  priority: string;
  owner_id: string;
  owner_name: string;
  start_date: string | null;
  due_date: string;
}

export interface LiaisonDailyWorkRow {
  id: string;
  /** Where the work came from (see lib/liaison/work-kind.ts). */
  origin: import("@/lib/liaison/work-kind").WorkOrigin;
  log_no: number;
  log_date: string;
  user_id: string;
  user_name: string;
  project_id: string;
  project_name: string;
  sub_project_id: string | null;
  sub_project_name: string | null;
  task_id: string | null;
  task_no: number | null;
  case_id: string | null;
  case_no: string | null;
  case_title?: string | null;
  stage_id: string | null;
  stage_seq: number | null;
  stage_name: string | null;
  activity_title: string;
  activity_type: string;
  status: string;
  status_id: string | null;
  status_color: MasterColorKey;
  status_category: StatusCategory;
  priority: string;
  priority_id: string | null;
  priority_color: MasterColorKey;
  start_date: string;
  due_date: string;
  original_start_date: string | null;
  original_end_date: string | null;
  extended_start_date: string | null;
  extended_end_date: string | null;
  extended_days: number;
  extension_count: number;
  completed_at: string | null;
  approval_status: "Draft" | "Pending" | "Approved" | "Rejected";
  approval_request_id: string | null;
  notes: string | null;
  first_half_log: string | null;
  second_half_log: string | null;
  subtask_count: number;
  subtask_done_count: number;
  sla_label: SlaHealthLabel;
  tat_days: number;
  plan_days: number;
  can_edit: boolean;
  can_delete: boolean;
  has_pending_extension: boolean;
}

export interface UserPerformanceActiveTask {
  id: string;
  code: string;
  title: string;
  project_name: string;
  sub_project_name: string | null;
  case_no: string | null;
  case_title?: string | null;
  priority: string;
  due_date: string;
  status: string;
}

export interface UserPerformanceBreakdownRow {
  project_id: string;
  project_name: string;
  closed: number;
  orig_on_time: number;
  extended: number;
  breached: number;
  avg_tat: number;
  avg_sla: number;
}

export interface LiaisonPerformanceTimelineLog {
  id: string;
  /** Where the work came from (see lib/liaison/work-kind.ts). */
  origin: import("@/lib/liaison/work-kind").WorkOrigin;
  log_date: string;
  user_id: string;
  user_name: string;
  project_id: string;
  project_name: string;
  sub_project_name: string | null;
  case_id: string | null;
  case_no: string | null;
  case_title?: string | null;
  stage_seq: number | null;
  stage_name: string | null;
  task_id: string | null;
  task_no: number | null;
  activity_title: string;
  activity_type: string;
  status: string;
  notes: string | null;
  first_half_log: string | null;
  second_half_log: string | null;
}

export interface UserPerformanceRow {
  user_id: string;
  user_name: string;
  role_name: string;
  projects_label: string;
  active_count: number;
  capacity: number;
  high_count: number;
  overdue_count: number;
  due_week_count: number;
  workload: WorkloadBand;
  completed: number;
  orig_sla_pct: number;
  approved_sla_pct: number;
  avg_tat: number;
  avg_sla: number;
  ext_count: number;
  ext_days: number;
  first_pass_pct: number;
  daily_log_pct: number;
  /** Raw counts behind the percentages, so team totals can be weighted by work done. */
  orig_on_time: number;
  appr_on_time: number;
  sum_tat: number;
  sum_sla: number;
  rejected_count: number;
  logged_days: number;
  band: "Exceeds" | "On track" | "Needs attention" | "No data";
  active_tasks: UserPerformanceActiveTask[];
  breakdown: UserPerformanceBreakdownRow[];
}

export const MASTER_COLOR_HEX: Record<MasterColorKey, string> = {
  slate: "#94a3b8",
  sky: "#2563eb",
  amber: "#d97706",
  indigo: "#7c3aed",
  rose: "#dc2626",
  emerald: "#16a34a",
};

export function masterColorBadgeVariant(color: MasterColorKey | string | null | undefined): "neutral" | "info" | "warning" | "accent" | "danger" | "success" {
  switch (color) {
    case "emerald": return "success";
    case "sky": return "info";
    case "amber": return "warning";
    case "indigo": return "accent";
    case "rose": return "danger";
    default: return "neutral";
  }
}

export function diffCalendarDays(a: string, b: string): number {
  const t1 = Date.parse(`${a.slice(0, 10)}T12:00:00Z`);
  const t2 = Date.parse(`${b.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(t1) || Number.isNaN(t2)) return 0;
  return Math.round((t2 - t1) / 86400000);
}

/** Date-based Start Date -> Due Date SLA calculation (no live clock). */
export function computeDateSla(input: {
  startDate: string;
  dueDate: string;
  originalEndDate?: string | null;
  extendedDays?: number;
  completedDate?: string | null;
  isDone: boolean;
  today: string;
}): { label: SlaHealthLabel; tatDays: number; planDays: number } {
  const baselineDue = input.originalEndDate || input.dueDate;
  const planDays = Math.max(0, diffCalendarDays(input.startDate, baselineDue));
  const endRef = input.isDone ? (input.completedDate || input.today) : input.today;
  const tatDays = Math.max(0, diffCalendarDays(input.startDate, endRef));

  if (input.isDone) {
    if (endRef <= baselineDue) return { label: "On time", tatDays, planDays };
    if (endRef <= input.dueDate && (input.extendedDays || 0) > 0) return { label: "Extended", tatDays, planDays };
    return { label: "Breached", tatDays, planDays };
  }
  if (input.today > input.dueDate) return { label: "Breached", tatDays, planDays };
  if ((input.extendedDays || 0) > 0 && input.today > baselineDue) return { label: "Extended", tatDays, planDays };
  return { label: "On time", tatDays, planDays };
}

export function computeWorkloadBand(activeCount: number, overdueCount: number, capacity: number): WorkloadBand {
  const cap = Math.max(1, capacity || 4);
  if (activeCount > cap || overdueCount >= 2) return "Overloaded";
  if (activeCount > Math.floor(cap * 0.5)) return "Loaded";
  return "Available";
}
