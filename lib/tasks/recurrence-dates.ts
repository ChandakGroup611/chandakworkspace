export type RecurrenceFrequency = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";

export const RECURRENCE_PERIOD_OPTIONS: { value: RecurrenceFrequency; label: string }[] = [
  { value: "DAILY", label: "Daily" },
  { value: "WEEKLY", label: "Weekly" },
  { value: "MONTHLY", label: "Monthly" },
  { value: "YEARLY", label: "Yearly" },
];

export const RECURRENCE_PERIOD_LABELS: Record<RecurrenceFrequency, string> = {
  DAILY: "Daily",
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
  YEARLY: "Yearly",
};

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function isValidDateStr(value: string | null | undefined): value is string {
  if (!value || typeof value !== "string") return false;
  const m = value.trim().match(DATE_RE);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === mo - 1 &&
    dt.getUTCDate() === d
  );
}

export function daysInMonthUTC(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

export function parseDateParts(dateStr: string): { year: number; month: number; day: number } {
  const m = dateStr.trim().match(DATE_RE);
  if (!m) throw new Error(`Invalid YYYY-MM-DD date string: ${dateStr}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

export function formatPartsToDateStr(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const { year, month, day } = parseDateParts(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return formatPartsToDateStr(
    dt.getUTCFullYear(),
    dt.getUTCMonth() + 1,
    dt.getUTCDate()
  );
}

export function diffDaysDateStr(startStr: string, endStr: string): number {
  const s = parseDateParts(startStr);
  const e = parseDateParts(endStr);
  const sMs = Date.UTC(s.year, s.month - 1, s.day);
  const eMs = Date.UTC(e.year, e.month - 1, e.day);
  return Math.max(0, Math.round((eMs - sMs) / 86400000));
}

/**
 * Advances `currentDateStr` by one recurrence step anchored to `anchorDay` / `anchorMonth`
 * so month-end dates (e.g. 31st -> Feb 28/29 -> Mar 31) and leap days stay consistent.
 */
export function computeNextOccurrenceDate(
  currentDateStr: string,
  frequency: RecurrenceFrequency,
  anchorDay: number,
  anchorMonth: number
): string {
  if (frequency === "DAILY") {
    return addDaysToDateStr(currentDateStr, 1);
  }
  if (frequency === "WEEKLY") {
    return addDaysToDateStr(currentDateStr, 7);
  }
  const { year, month } = parseDateParts(currentDateStr);
  if (frequency === "MONTHLY") {
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    const clampedDay = Math.min(Math.max(1, anchorDay), daysInMonthUTC(nextYear, nextMonth));
    return formatPartsToDateStr(nextYear, nextMonth, clampedDay);
  }
  // YEARLY
  const nextYear = year + 1;
  const targetMonth = Math.min(12, Math.max(1, anchorMonth));
  const clampedDay = Math.min(Math.max(1, anchorDay), daysInMonthUTC(nextYear, targetMonth));
  return formatPartsToDateStr(nextYear, targetMonth, clampedDay);
}

export function computeNextDateOnOrBeforeEnd(
  currentDateStr: string,
  endDateStr: string,
  frequency: RecurrenceFrequency,
  anchorDay: number,
  anchorMonth: number
): string | null {
  const next = computeNextOccurrenceDate(currentDateStr, frequency, anchorDay, anchorMonth);
  return next <= endDateStr ? next : null;
}

/** Formats YYYY-MM-DD as `07 Dec 2026` per ui-standard.md. */
export function formatRecurrenceDateDisplay(dateStr: string | null | undefined): string {
  if (!isValidDateStr(dateStr)) return dateStr || "—";
  const { year, month, day } = parseDateParts(dateStr);
  return `${pad2(day)} ${MONTHS_SHORT[month - 1]} ${year}`;
}

export function previewOccurrenceDates(
  startDateStr: string,
  endDateStr: string,
  frequency: RecurrenceFrequency,
  maxPreview = 4
): { dates: string[]; totalCount: number; capped: boolean } {
  if (!isValidDateStr(startDateStr) || !isValidDateStr(endDateStr) || endDateStr < startDateStr) {
    return { dates: [], totalCount: 0, capped: false };
  }
  const { month: anchorMonth, day: anchorDay } = parseDateParts(startDateStr);
  const dates: string[] = [];
  let cursor: string | null = startDateStr;
  let totalCount = 0;
  const MAX_COUNT = 1000;

  while (cursor && cursor <= endDateStr && totalCount < MAX_COUNT) {
    totalCount++;
    if (dates.length < maxPreview) {
      dates.push(cursor);
    }
    cursor = computeNextDateOnOrBeforeEnd(cursor, endDateStr, frequency, anchorDay, anchorMonth);
  }

  return {
    dates,
    totalCount,
    capped: totalCount >= MAX_COUNT && cursor !== null,
  };
}
