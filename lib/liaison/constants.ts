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
  case_id: "Linked case",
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
