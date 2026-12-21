/**
 * Canonical KPI & Lifecycle Contract for Overview and My Portfolio dashboards.
 * Single source of truth for status categorization, IST date comparisons,
 * effective due dates, and safe completion rates.
 */

export type CanonicalLifecycle =
  | "not_started"
  | "active"
  | "review"
  | "escalated"
  | "done"
  | "closed";

export type NormalizedBucket = "Active" | "Review" | "Escalated" | "Resolved";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Returns YYYY-MM-DD in Asia/Kolkata (IST) for any Date/ISO string. */
export function toIstDateKey(value?: string | Date | null): string | null {
  if (!value) return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Current business date key (YYYY-MM-DD) in Asia/Kolkata (IST). */
export function getIstTodayKey(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Difference in whole calendar days in IST: targetDateKey - todayKey. */
export function getIstDaysRemaining(
  dueDate?: string | null,
  todayKey: string = getIstTodayKey()
): number | null {
  const dueKey = toIstDateKey(dueDate);
  if (!dueKey) return null;
  const dueMs = new Date(`${dueKey}T00:00:00+05:30`).getTime();
  const todayMs = new Date(`${todayKey}T00:00:00+05:30`).getTime();
  if (Number.isNaN(dueMs) || Number.isNaN(todayMs)) return null;
  return Math.round((dueMs - todayMs) / DAY_MS);
}

/**
 * Resolves effective due date strictly from approved extensions (never pending/rejected).
 * Original due date is preserved separately for historical reporting.
 */
export function resolveEffectiveDueDate(record: {
  end_date?: string | null;
  due_date?: string | null;
  original_end_date?: string | null;
  extended_end_date?: string | null;
}): { originalDueDate: string | null; effectiveDueDate: string | null; isExtended: boolean } {
  const baseDate = record.end_date ?? record.due_date ?? null;
  const originalDueDate = record.original_end_date ?? baseDate;
  const effectiveDueDate = record.extended_end_date ?? baseDate;
  const isExtended = Boolean(
    record.extended_end_date &&
      originalDueDate &&
      toIstDateKey(record.extended_end_date) !== toIstDateKey(originalDueDate)
  );
  return { originalDueDate, effectiveDueDate, isExtended };
}

/**
 * Authoritative lifecycle classifier using status_master flags first
 * (status_category, is_closed, is_terminal), falling back deterministically
 * only for legacy rows where status_category is NULL.
 */
export function classifyStatus(statusObj: {
  status_name?: string | null;
  is_closed?: boolean | null;
  is_terminal?: boolean | null;
  status_category?: string | null;
}): { lifecycle: CanonicalLifecycle; bucket: NormalizedBucket; isClosed: boolean } {
  const name = String(statusObj.status_name || "").trim().toLowerCase();
  const cat = String(statusObj.status_category || "").trim().toLowerCase();
  const flaggedClosed = Boolean(statusObj.is_closed || statusObj.is_terminal);

  if (flaggedClosed || cat === "closed") {
    return { lifecycle: "closed", bucket: "Resolved", isClosed: true };
  }
  if (cat === "done") {
    return { lifecycle: "done", bucket: "Resolved", isClosed: true };
  }
  if (cat === "not_started") {
    return { lifecycle: "not_started", bucket: "Active", isClosed: false };
  }
  if (cat === "active") {
    if (name.includes("escalat") || name.includes("block")) {
      return { lifecycle: "escalated", bucket: "Escalated", isClosed: false };
    }
    if (name.includes("review") || name.includes("qa") || name.includes("testing") || name.includes("approval") || name.includes("clarification")) {
      return { lifecycle: "review", bucket: "Review", isClosed: false };
    }
    return { lifecycle: "active", bucket: "Active", isClosed: false };
  }

  // Deterministic fallback for legacy status_master rows with status_category = NULL
  if (
    name.includes("resolv") ||
    name.includes("complet") ||
    name.includes("closed") ||
    name.includes("archiv") ||
    name.includes("action not required") ||
    name.includes("cannot be done") ||
    name === "done"
  ) {
    return { lifecycle: "closed", bucket: "Resolved", isClosed: true };
  }
  if (name.includes("escalat") || name.includes("block")) {
    return { lifecycle: "escalated", bucket: "Escalated", isClosed: false };
  }
  if (
    name.includes("review") ||
    name.includes("qa") ||
    name.includes("testing") ||
    name.includes("approval") ||
    name.includes("pending") ||
    name.includes("clarification") ||
    name.includes("uat")
  ) {
    return { lifecycle: "review", bucket: "Review", isClosed: false };
  }
  if (name === "new" || name === "to do" || name === "open" || name === "assigned" || name === "planning") {
    return { lifecycle: "not_started", bucket: "Active", isClosed: false };
  }
  return { lifecycle: "active", bucket: "Active", isClosed: false };
}

/** True iff open record has an effective due date strictly before IST today. */
export function isRecordOverdueIst(
  effectiveDueDate?: string | null,
  isClosed?: boolean,
  todayKey: string = getIstTodayKey()
): boolean {
  if (isClosed) return false;
  const days = getIstDaysRemaining(effectiveDueDate, todayKey);
  return days !== null && days < 0;
}

/** True iff open record is due on today's IST date. */
export function isRecordDueTodayIst(
  effectiveDueDate?: string | null,
  isClosed?: boolean,
  todayKey: string = getIstTodayKey()
): boolean {
  if (isClosed) return false;
  const dueKey = toIstDateKey(effectiveDueDate);
  return Boolean(dueKey && dueKey === todayKey);
}

/** True iff open record is due within [0..7] days in IST (inclusive). */
export function isRecordDueThisWeekIst(
  effectiveDueDate?: string | null,
  isClosed?: boolean,
  todayKey: string = getIstTodayKey()
): boolean {
  if (isClosed) return false;
  const days = getIstDaysRemaining(effectiveDueDate, todayKey);
  return days !== null && days >= 0 && days <= 7;
}

/**
 * Computes safe on-time completion percentage.
 * Returns null when there are 0 eligible completed records (never fakes 100%).
 */
export function computeSafeOnTimeRate(
  onTimeCompletedCount: number,
  eligibleCompletedCount: number
): number | null {
  if (!eligibleCompletedCount || eligibleCompletedCount <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((onTimeCompletedCount / eligibleCompletedCount) * 100)));
}
