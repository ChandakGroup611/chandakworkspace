/** Writes the reason for a change by itself: every changed field, with what it was and what it is now. */
import type { BatchMilestoneItem } from "@/lib/liaison/schedule-batch";

export interface FieldChange {
  label: string;
  from: string | null | undefined;
  to: string | null | undefined;
  /** Say only that it changed, for long text. */
  textOnly?: boolean;
}

const shown = (v: string | null | undefined) => ((v || "").trim().replace(/^—$/, "") || "none");

export function describeChanges(changes: FieldChange[]): string {
  return changes
    .filter((c) => (c.from || "").trim() !== (c.to || "").trim())
    .map((c) => (c.textOnly ? `${c.label} changed` : `${c.label} changed from ${shown(c.from)} to ${shown(c.to)}`))
    .join("; ");
}

/**
 * The reason field after the changes moved on. The written part is replaced by the new one, and
 * whatever the person added around it stays. A reason they wrote themselves is left alone.
 */
export function mergeAutoReason(current: string, previousAuto: string, nextAuto: string): string {
  if (!current.trim()) return nextAuto;
  if (previousAuto && current.includes(previousAuto)) return current.replace(previousAuto, () => nextAuto).trim();
  return current;
}

type ScheduleLine = Pick<
  BatchMilestoneItem,
  "id" | "case_no" | "title" | "added" | "removed" | "reordered" | "closed" | "manual_start" | "days" | "base_days" | "start" | "end" | "base_start" | "base_end" | "owner_id" | "base_owner_id" | "owner_name" | "base_owner_name"
>;

/** The reason for a linked schedule change: what was edited by hand, then how many linked milestones move with it. */
export function describeScheduleChange(chain: ScheduleLine[], showDate: (d: string | null) => string): string {
  const parts: string[] = [];
  let moved = 0;
  for (const x of chain) {
    if (x.closed) continue;
    if (x.added) {
      parts.push(`${x.title} added, ${showDate(x.start)} to ${showDate(x.end)}`);
      continue;
    }
    if (x.removed) {
      parts.push(`${x.case_no} removed`);
      continue;
    }
    const datesDiffer = x.start !== x.base_start || x.end !== x.base_end;
    const byHand = x.days !== x.base_days || Boolean(x.manual_start) || x.reordered;
    if (datesDiffer && !byHand) moved += 1;
    const text = describeChanges([
      ...(datesDiffer && byHand
        ? [
            { label: "Start date", from: showDate(x.base_start), to: showDate(x.start) },
            { label: "End date", from: showDate(x.base_end), to: showDate(x.end) },
          ]
        : []),
      ...(x.owner_id !== x.base_owner_id ? [{ label: "Owner", from: x.base_owner_name, to: x.owner_name }] : []),
    ]);
    if (text) parts.push(`${x.case_no}: ${text}`);
    else if (x.reordered && !datesDiffer) parts.push(`${x.case_no} moved in the order`);
  }
  if (moved) parts.push(`${moved} linked milestone${moved === 1 ? " moves" : "s move"} too`);
  return parts.join(". ");
}
