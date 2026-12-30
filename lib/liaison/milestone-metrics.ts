import { isClosedCaseStatus } from "@/lib/liaison/constants";
import { todayIST } from "@/lib/utils/date-utils";

const DAY_MS = 86_400_000;

function diffCalendarDays(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / DAY_MS);
}

export interface MilestoneDateFields {
  status: string;
  approval_status?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  target_date?: string | null;
  original_start_date?: string | null;
  original_end_date?: string | null;
  extended_end_date?: string | null;
  extended_days?: number | null;
  extension_count?: number | null;
  forecast_end?: string | null;
  slip_days?: number | null;
  overdue_stages?: number | null;
}

/**
 * Where a milestone stands with its first approval. "open": not sent yet, so everything on it can
 * change without approval and without a version. "waiting": sent, and locked until it is decided.
 * "approved": it has versions, and date changes follow the approval day limits.
 */
export type MilestonePhase = "open" | "waiting" | "approved";

export function milestonePhase(approvalStatus: unknown): MilestonePhase {
  const v = String(approvalStatus || "APPROVED").toUpperCase();
  return v === "APPROVED" ? "approved" : v === "PENDING" ? "waiting" : "open";
}

export const milestoneWaitingError = (caseNo: unknown) =>
  `${caseNo || "This milestone"} is waiting for approval. It can be changed once it is decided.`;

/** True until a milestone is closed or dropped. A milestone counts from the day it is created, approved or not. */
export function isMilestoneOpen(row: Pick<MilestoneDateFields, "status">): boolean {
  return !isClosedCaseStatus(row.status);
}

/**
 * Shared overdue calculation across Milestones list, Dashboard, Timeline, and Reports.
 * Every open milestone can be overdue.
 */
export function getMilestoneOverdueDays(row: MilestoneDateFields, today = todayIST()): number {
  if (!isMilestoneOpen(row)) return 0;
  const slip = Math.max(0, Number(row.slip_days || 0));
  const activeEnd = row.extended_end_date || row.forecast_end || row.end_date || row.target_date || null;
  const pastEnd = activeEnd && activeEnd.slice(0, 10) < today ? diffCalendarDays(activeEnd, today) : 0;
  return Math.max(slip, pastEnd);
}

export function isMilestoneBehindPlan(row: MilestoneDateFields, today = todayIST()): boolean {
  if (!isMilestoneOpen(row)) return false;
  return Number(row.overdue_stages || 0) > 0 || getMilestoneOverdueDays(row, today) > 0;
}

/** The approval badge next to a milestone's status, only while the milestone or a change of it waits for a decision. */
export function getMilestoneApprovalBadge(row: { status: string; change_approval_level?: number | null }): { label: string; tone: "warning" } | null {
  if (isClosedCaseStatus(row.status) || !row.change_approval_level) return null;
  return { label: `Waiting for L${row.change_approval_level} approval`, tone: "warning" };
}

/** Computes the active start/end window and duration in calendar days. */
export function getMilestoneWindow(row: MilestoneDateFields): {
  start: string | null;
  end: string | null;
  days: number | null;
} {
  const start = row.start_date || row.original_start_date || null;
  // The milestone's own dates, not the stage roll-up: stages can run past it, and the Days column must show the milestone's planned length (28 Dec 2026).
  const end = row.end_date || row.target_date || row.original_end_date || null;
  const days = start && end && end >= start ? diffCalendarDays(start, end) : null;
  return { start, end, days };
}

/** Computes extended target date & extension days from real DB baseline vs extended fields. */
export function getMilestoneExtensionInfo(row: MilestoneDateFields): {
  isExtended: boolean;
  extendedDate: string | null;
  extendedDays: number;
} {
  // Before the first approval a changed date is the plan, not an extension.
  if (milestonePhase(row.approval_status) !== "approved") {
    return { isExtended: false, extendedDate: null, extendedDays: 0 };
  }
  const explicitDays = Number(row.extended_days || 0);
  const explicitCount = Number(row.extension_count || 0);
  const activeEnd = row.extended_end_date || row.end_date || row.target_date || null;
  const baseEnd = row.original_end_date || null;

  if (row.extended_end_date && (explicitDays !== 0 || explicitCount > 0)) {
    return {
      isExtended: true,
      extendedDate: row.extended_end_date,
      extendedDays: explicitDays || (baseEnd ? diffCalendarDays(baseEnd, row.extended_end_date) : 0),
    };
  }
  if (baseEnd && activeEnd && activeEnd.slice(0, 10) > baseEnd.slice(0, 10)) {
    return {
      isExtended: true,
      extendedDate: activeEnd,
      extendedDays: diffCalendarDays(baseEnd, activeEnd),
    };
  }
  return { isExtended: false, extendedDate: null, extendedDays: 0 };
}
