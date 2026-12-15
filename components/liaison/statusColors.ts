/*
 * One colour per status across Liaison: timeline bars, status badges and the stage tracker.
 * The colours are fixed tokens in app/styles/themes.css (--status-*), the same in every theme,
 * so a status always reads the same and no two states share a colour.
 */

export type StatusTone = "not-started" | "in-progress" | "waiting" | "on-hold" | "behind" | "closed" | "dropped";

/** Legend name and bar colour of each tone, in legend order. */
export const TONE_INFO: Record<StatusTone, { label: string; color: string }> = {
  "not-started": { label: "Not started", color: "var(--status-not-started)" },
  "in-progress": { label: "In progress", color: "var(--status-in-progress)" },
  waiting: { label: "Waiting on authority", color: "var(--status-waiting)" },
  "on-hold": { label: "On hold", color: "var(--status-on-hold)" },
  behind: { label: "Behind plan", color: "var(--status-behind)" },
  closed: { label: "Closed", color: "var(--status-closed)" },
  dropped: { label: "Dropped", color: "var(--status-dropped)" },
};

/** Tone of a status word used anywhere in Liaison (milestones, stages, tasks, registers, approvals). */
const BY_STATUS: Record<string, StatusTone> = {
  // Not begun yet
  Open: "not-started",
  "Not started": "not-started",
  Planned: "not-started",
  Archived: "not-started",
  // Moving
  "In progress": "in-progress",
  Submitted: "in-progress",
  Replied: "in-progress",
  Collected: "in-progress",
  // Waiting on someone else
  "Waiting on authority": "waiting",
  Pending: "waiting",
  Needed: "waiting",
  Watching: "waiting",
  // Paused
  "On hold": "on-hold",
  // Gone wrong
  Returned: "behind",
  Rejected: "behind",
  Overdue: "behind",
  // Finished well
  Done: "closed",
  Closed: "closed",
  Completed: "closed",
  Approved: "closed",
  Accepted: "closed",
  Paid: "closed",
  Active: "closed",
  // Called off
  Dropped: "dropped",
  Skipped: "dropped",
  Refunded: "dropped",
};

export function statusTone(status: string): StatusTone {
  return BY_STATUS[status] || "not-started";
}

/** Badge look (soft fill, border, text) for a status, as inline style. */
export function statusBadgeStyle(status: string): { color: string; backgroundColor: string; borderColor: string } {
  const t = statusTone(status);
  return { color: `var(--status-${t}-text)`, backgroundColor: `var(--status-${t}-soft)`, borderColor: `var(--status-${t}-border)` };
}

/** Priority badge look: High red, Medium orange, Low teal, the same in every theme. */
export function priorityBadgeStyle(priority: string): { color: string; backgroundColor: string; borderColor: string } {
  const p = priority === "High" ? "high" : priority === "Medium" ? "medium" : "low";
  return { color: `var(--priority-${p}-text)`, backgroundColor: `var(--priority-${p}-soft)`, borderColor: `var(--priority-${p}-border)` };
}
