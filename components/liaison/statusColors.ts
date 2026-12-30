import { MASTER_COLOR_HEX, type MasterColorKey } from "@/lib/liaison/constants";
import type { StepKind } from "@/lib/liaison/tracker";

/*
 * One colour per status across Liaison: timeline bars and status badges.
 * The colour comes from the status master (Masters > Statuses): the Liaison layout writes one set of
 * CSS variables per status (statusMasterCss), and statusFill / statusBadgeStyle read them by name.
 * A word that isn't in the master (registers, approvals, old statuses) falls back to the fixed
 * tokens in app/styles/themes.css (--status-*).
 */

export type StatusTone = "not-started" | "in-progress" | "waiting" | "on-hold" | "behind" | "closed" | "dropped";

/** Legend name and bar colour of each tone, in legend order. */
export const TONE_INFO: Record<StatusTone, { label: string; color: string }> = {
  "not-started": { label: "Not Started", color: "var(--status-not-started)" },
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
  "Not Started": "not-started",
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

const BY_LOWER = new Map(Object.entries(BY_STATUS).map(([k, v]) => [k.toLowerCase(), v]));

export function statusTone(status: string): StatusTone {
  return BY_LOWER.get(String(status || "").trim().toLowerCase()) || "not-started";
}

/** The status name as a CSS variable part: letters, numbers and dashes only. */
const statusSlug = (status: string) =>
  String(status || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** CSS variables for every status in the master, in the colour picked for it there. */
export function statusMasterCss(statuses: { name: string; color: string }[]): string {
  const vars = statuses.flatMap((s) => {
    const slug = statusSlug(s.name);
    const hex = MASTER_COLOR_HEX[s.color as MasterColorKey];
    if (!slug || !hex) return [];
    return [
      `--lst-${slug}:${hex}`,
      `--lst-${slug}-soft:color-mix(in srgb, ${hex} 12%, var(--bg-surface))`,
      `--lst-${slug}-border:color-mix(in srgb, ${hex} 40%, transparent)`,
      `--lst-${slug}-text:color-mix(in srgb, ${hex} 78%, var(--text-primary))`,
    ];
  });
  return vars.length ? `:root{${vars.join(";")}}` : "";
}

function statusVar(status: string, part: "" | "-soft" | "-border" | "-text"): string {
  const slug = statusSlug(status);
  const fixed = `var(--status-${statusTone(status)}${part})`;
  return slug ? `var(--lst-${slug}${part}, ${fixed})` : fixed;
}

/** Solid colour of a status, for timeline bars. */
export const statusFill = (status: string) => statusVar(status, "");

/** Badge look (soft fill, border, text) for a status, as inline style. */
export function statusBadgeStyle(status: string): { color: string; backgroundColor: string; borderColor: string } {
  return { color: statusVar(status, "-text"), backgroundColor: statusVar(status, "-soft"), borderColor: statusVar(status, "-border") };
}

/**
 * Colours of one stage on the milestone page and in the Milestones list: its own status from the
 * status master. Late work keeps that colour and gets a red outline, as on the Timeline. "Needs
 * approval" is not a status, so it has its own look.
 */
export function stageStepColors(kind: StepKind, status: string): { fill: string; badge: { color: string; backgroundColor: string; borderColor: string } } {
  if (kind === "approval") return { fill: "var(--info)", badge: { color: "var(--info-text)", backgroundColor: "var(--info-soft)", borderColor: "var(--info-border)" } };
  const badge = statusBadgeStyle(status);
  return { fill: statusFill(status), badge: kind === "late" ? { ...badge, borderColor: "var(--status-behind)" } : badge };
}

/** Priority badge look: High red, Medium orange, Low teal, the same in every theme. */
export function priorityBadgeStyle(priority: string): { color: string; backgroundColor: string; borderColor: string } {
  const p = priority === "High" ? "high" : priority === "Medium" ? "medium" : "low";
  return { color: `var(--priority-${p}-text)`, backgroundColor: `var(--priority-${p}-soft)`, borderColor: `var(--priority-${p}-border)` };
}

/**
 * A stage's colour from the stage and its tasks together, the same in the stage timeline, the
 * milestone timeline and the email report:
 * Done → Closed, Skipped → Dropped; open past its planned end → Behind plan; every task done →
 * Closed; a stage or task waiting on authority → Waiting; any task moving or done → In progress;
 * tasks only on hold → On hold; otherwise Not started.
 */
export function stageTone(
  stage: { status: string; planned_end?: string | null; task_statuses?: string[] | null },
  today: string
): StatusTone {
  if (stage.status === "Done") return "closed";
  if (stage.status === "Skipped") return "dropped";
  if (stage.planned_end && stage.planned_end < today) return "behind";
  const tasks = stage.task_statuses || [];
  if (tasks.length && tasks.every((t) => t === "Done")) return "closed";
  if (stage.status === "On hold") return "on-hold";
  if (stage.status === "Waiting on authority" || tasks.includes("Waiting on authority")) return "waiting";
  if (stage.status === "In progress" || tasks.some((t) => t === "In progress" || t === "Done")) return "in-progress";
  if (tasks.length && tasks.every((t) => t === "On hold")) return "on-hold";
  return "not-started";
}

/** A milestone's colour from its own status and its stages' colours (stageTone). */
export function milestoneTone(
  m: { status?: string; target_date?: string | null; stages: { status: string; planned_end?: string | null; task_statuses?: string[] | null }[] },
  today: string
): StatusTone {
  if (m.status === "Closed" || m.status === "Done") return "closed";
  if (m.status === "Dropped") return "dropped";
  const tones = m.stages.map((s) => stageTone(s, today));
  if (tones.includes("behind") || (!!m.target_date && m.target_date < today)) return "behind";
  if (m.status === "On hold") return "on-hold";
  if (m.status === "Waiting on authority" || tones.includes("waiting")) return "waiting";
  if (tones.some((t) => t === "in-progress" || t === "closed")) return "in-progress";
  if (tones.length && tones.every((t) => t === "on-hold")) return "on-hold";
  return "not-started";
}
