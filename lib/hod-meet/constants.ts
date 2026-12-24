/**
 * Chandak HOD Meet: fixed lists and shared types (client and server).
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
export function hodStatusStyle(status: string): { color: string; backgroundColor: string; borderColor: string } {
  const t = TONE[status] || "not-started";
  return { color: `var(--status-${t}-text)`, backgroundColor: `var(--status-${t}-soft)`, borderColor: `var(--status-${t}-border)` };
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
  total: number;
  done: number;
  open: number;
  overdue: number;
  progress: number;
}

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
