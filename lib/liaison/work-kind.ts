/**
 * What kind of work a daily log or task row is, in words people understand.
 * Two separate answers:
 * - Kind (where the work came from): a daily activity logged in the Daily tracker,
 *   a planned task, a task made from a milestone stage, a repeating task, or a
 *   general log with no task behind it.
 * - Linked to (what it is for): a milestone stage, a milestone, a sub-project, or the project only.
 * Client-safe: no database access here (see work-origin.ts for the loader).
 */

export type WorkOrigin = "daily" | "task" | "stage" | "repeat" | "none";
export type WorkLink = "milestone" | "project";

export const WORK_ORIGIN_LABEL: Record<WorkOrigin, string> = {
  daily: "Daily activity",
  task: "Planned work",
  stage: "Milestone stage",
  repeat: "Repeating activity",
  none: "General log",
};

export const WORK_ORIGIN_HELP: Record<WorkOrigin, string> = {
  daily: "Added from Log activity in the Daily tracker",
  task: "Planned earlier, before work moved to milestones and stages",
  stage: "Made from a milestone stage",
  repeat: "Made by a repeating activity",
  none: "A log with no planned work behind it",
};

export const WORK_ORIGIN_VARIANT: Record<WorkOrigin, "info" | "accent" | "success" | "neutral" | "warning"> = {
  daily: "info",
  task: "neutral",
  stage: "accent",
  repeat: "warning",
  none: "neutral",
};

export function workLinkOf(row: { case_id?: string | null }): WorkLink {
  return row.case_id ? "milestone" : "project";
}

/** "Milestone MS-0003 · Step 2", "Sub-project Tower A", or "Project only". */
export function workLinkLabel(row: { case_id?: string | null; case_no?: string | null; stage_seq?: number | null; sub_project_name?: string | null }): string {
  if (row.case_id) return `Milestone ${row.case_no || ""}${row.stage_seq ? ` · Step ${row.stage_seq}` : ""}`.trim();
  if (row.sub_project_name) return `Sub-project ${row.sub_project_name}`;
  return "Project only";
}
