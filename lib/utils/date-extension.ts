export interface DateExtensionInfo {
  isExtended: boolean;
  originalStartDate: string | null;
  originalEndDate: string | null;
  extendedStartDate: string | null;
  extendedEndDate: string | null;
  extendedDays: number;
  extensionCount: number;
  lastExtendedAt: string | null;
  lastExtendedByName: string | null;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function toYmd(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    const m = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (m && DATE_RE.test(m[1])) return m[1];
  }
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function parseYmdUtcMs(ymd: string): number {
  const m = ymd.match(DATE_RE);
  if (!m) throw new Error(`Invalid date string: ${ymd}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function isValidYmd(value: string | null | undefined): value is string {
  if (!value || typeof value !== "string") return false;
  const m = value.trim().match(DATE_RE);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === mo - 1 &&
    dt.getUTCDate() === d
  );
}

/** Signed calendar day difference (`toStr - fromStr`) in whole UTC days. */
export function diffDaysCalendar(fromStr: string, toStr: string): number {
  const fromMs = parseYmdUtcMs(fromStr);
  const toMs = parseYmdUtcMs(toStr);
  return Math.round((toMs - fromMs) / 86400000);
}

export function addDaysCalendar(dateStr: string, days: number): string {
  const m = dateStr.trim().match(DATE_RE);
  if (!m) return dateStr;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${d}`;
}

export interface ComputedExtensionResult {
  error?: string;
  original_start_date: string;
  original_end_date: string;
  extended_start_date: string;
  extended_end_date: string;
  extended_days: number;
  added_days: number;
  extension_count: number;
}

/**
 * Computes validated date-extension values, locking `original_start_date` and
 * `original_end_date` on first extension while keeping `extended_start_date` = `todayStr`.
 */
export function computeDateExtensionPayload(params: {
  todayStr: string;
  newExtendedEndDate: string;
  currentStartDate?: string | null;
  currentEndDate?: string | null;
  existingOriginalStart?: string | null;
  existingOriginalEnd?: string | null;
  existingExtensionCount?: number | null;
}): ComputedExtensionResult | { error: string } {
  const todayStr = toYmd(params.todayStr);
  const newEnd = toYmd(params.newExtendedEndDate);

  if (!todayStr || !isValidYmd(todayStr)) {
    return { error: "Invalid reference date." };
  }
  if (!newEnd || !isValidYmd(newEnd)) {
    return { error: "Please select a valid extended due date." };
  }
  if (newEnd < todayStr) {
    return { error: "Extended due date cannot be earlier than extended start date (today)." };
  }

  const curStart = toYmd(params.currentStartDate);
  const curEnd = toYmd(params.currentEndDate);
  if (curEnd && newEnd <= curEnd) {
    return { error: "Extended due date must be later than the current due date." };
  }

  const origStart = toYmd(params.existingOriginalStart) || curStart || todayStr;
  const origEnd = toYmd(params.existingOriginalEnd) || curEnd || todayStr;
  const extendedDays = Math.max(0, diffDaysCalendar(origEnd, newEnd));
  const addedDays = curEnd ? Math.max(0, diffDaysCalendar(curEnd, newEnd)) : extendedDays;
  const extensionCount = Number(params.existingExtensionCount || 0) + 1;

  return {
    original_start_date: origStart,
    original_end_date: origEnd,
    extended_start_date: todayStr,
    extended_end_date: newEnd,
    extended_days: extendedDays,
    added_days: addedDays,
    extension_count: extensionCount,
  };
}

export function extractDateExtension(row: any): DateExtensionInfo | null {
  if (!row) return null;
  const count = Number(row.extension_count ?? row.extensionCount ?? 0);
  const days = Number(row.extended_days ?? row.extendedDays ?? 0);
  const extEnd = toYmd(row.extended_end_date ?? row.extendedEndDate);
  if (!(count > 0 || days > 0 || extEnd)) return null;

  return {
    isExtended: true,
    originalStartDate:
      toYmd(row.original_start_date ?? row.originalStartDate) ||
      toYmd(row.start_date ?? row.startDate ?? row.planned_start ?? row.plannedStart),
    originalEndDate:
      toYmd(row.original_end_date ?? row.originalEndDate) ||
      toYmd(
        row.end_date ??
          row.endDate ??
          row.due_date ??
          row.dueDate ??
          row.expected_completion_date ??
          row.expectedCompletionDate ??
          row.target_date ??
          row.targetDate ??
          row.planned_end ??
          row.plannedEnd
      ),
    extendedStartDate: toYmd(row.extended_start_date ?? row.extendedStartDate),
    extendedEndDate:
      extEnd ||
      toYmd(
        row.end_date ??
          row.endDate ??
          row.due_date ??
          row.dueDate ??
          row.expected_completion_date ??
          row.expectedCompletionDate ??
          row.target_date ??
          row.targetDate ??
          row.planned_end ??
          row.plannedEnd
      ),
    extendedDays: days,
    extensionCount: Math.max(1, count),
    lastExtendedAt: row.last_extended_at ?? row.lastExtendedAt ?? null,
    lastExtendedByName: row.last_extended_by_name ?? row.lastExtendedByName ?? null,
  };
}
