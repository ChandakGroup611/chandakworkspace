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

/** True only when a milestone is APPROVED and neither Closed nor Dropped. */
export function isMilestoneApprovedActive(row: MilestoneDateFields): boolean {
  if (isClosedCaseStatus(row.status)) return false;
  return String(row.approval_status || "APPROVED").toUpperCase() === "APPROVED";
}

/**
 * Shared overdue calculation across Milestones list, Dashboard, Timeline, and Reports.
 * Only APPROVED active milestones can be overdue; Draft & Pending approval stay excluded.
 */
export function getMilestoneOverdueDays(row: MilestoneDateFields, today = todayIST()): number {
  if (!isMilestoneApprovedActive(row)) return 0;
  const slip = Math.max(0, Number(row.slip_days || 0));
  const activeEnd = row.extended_end_date || row.forecast_end || row.end_date || row.target_date || null;
  const pastEnd = activeEnd && activeEnd.slice(0, 10) < today ? diffCalendarDays(activeEnd, today) : 0;
  return Math.max(slip, pastEnd);
}

export function isMilestoneBehindPlan(row: MilestoneDateFields, today = todayIST()): boolean {
  if (!isMilestoneApprovedActive(row)) return false;
  return Number(row.overdue_stages || 0) > 0 || getMilestoneOverdueDays(row, today) > 0;
}

/** The approval badge next to a milestone's status. Nothing until it is sent for approval, and nothing once it is closed. */
export function getMilestoneApprovalBadge(row: {
  status: string;
  approval_status?: string | null;
  approval_level?: number | null;
  approval_sent_back?: boolean;
}): { label: string; tone: "warning" | "success" | "danger" } | null {
  if (isClosedCaseStatus(row.status)) return null;
  const approval = String(row.approval_status || "").toUpperCase();
  if (approval === "PENDING") return { label: `Waiting for L${row.approval_level === 2 ? 2 : 1} approval`, tone: "warning" };
  if (approval === "APPROVED") return { label: "Approved", tone: "success" };
  if (approval === "REJECTED" || (approval === "DRAFT" && row.approval_sent_back)) return { label: "Sent back", tone: "danger" };
  return null;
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
  // Before final approval the dates are still being planned: a changed date is the plan, not an extension (28 Dec 2026).
  if (String(row.approval_status || "APPROVED").toUpperCase() !== "APPROVED") {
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
