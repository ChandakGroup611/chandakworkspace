import { addDaysYYYYMMDD, formatTenantDate } from "@/lib/utils/date-utils";

/**
 * What the Timeline page and the mailed dashboard share: the period picker, which projects are
 * open, how far a line was extended, and when it was completed. No data access here.
 */

export type PeriodKind = "month" | "week" | "all";
/** day is any date inside the month or week. */
export interface Period {
  kind: PeriodKind;
  day: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const isDate = (v: string | null | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}/.test(v);
const add = (day: string, n: number) => addDaysYYYYMMDD(day, n) || day;
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86400000);

/** First and last day of the period, or null for all dates. Weeks run Monday to Sunday. */
export function periodRange(p: Period): { from: string; to: string } | null {
  if (p.kind === "all") return null;
  if (p.kind === "week") {
    const from = add(p.day, -((new Date(`${p.day}T00:00:00Z`).getUTCDay() + 6) % 7));
    return { from, to: add(from, 6) };
  }
  const [y, m] = p.day.split("-").map(Number);
  return { from: `${p.day.slice(0, 7)}-01`, to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
}

/** The month or week before (-1) or after (1). */
export function shiftPeriod(p: Period, by: 1 | -1): Period {
  const r = periodRange(p);
  if (!r) return p;
  return { kind: p.kind, day: by > 0 ? add(r.to, 1) : periodRange({ kind: p.kind, day: add(r.from, -1) })!.from };
}

export function periodLabel(p: Period): string {
  const r = periodRange(p);
  if (!r) return "All dates";
  if (p.kind === "week") return `${formatTenantDate(r.from)} – ${formatTenantDate(r.to)}`;
  return `${MONTHS[Number(p.day.slice(5, 7)) - 1]} ${p.day.slice(0, 4)}`;
}

/** From the address: "all", "2026-12" or "w2026-12-28"; anything else is the current month. */
export function periodFromParam(raw: string | null | undefined, today: string): Period {
  const v = String(raw || "");
  const real = (d: string) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
  if (v === "all") return { kind: "all", day: today };
  if (/^w\d{4}-\d{2}-\d{2}$/.test(v) && real(v.slice(1))) return { kind: "week", day: v.slice(1) };
  if (/^\d{4}-\d{2}$/.test(v) && real(`${v}-01`)) return { kind: "month", day: `${v}-01` };
  return { kind: "month", day: today };
}

/**
 * True when a line belongs in the period. Open work that is past its end is still running today, so
 * late lines stay in every period up to today and are not lost with last month. A line without dates
 * always shows, as it can't be placed.
 */
export function inPeriod(line: { start: string | null | undefined; end: string | null | undefined; closed: boolean; completedOn?: string | null }, p: Period, today: string): boolean {
  const r = periodRange(p);
  if (!r) return true;
  const start = isDate(line.start) ? line.start : isDate(line.end) ? line.end : null;
  if (!start) return true;
  let end = isDate(line.end) ? line.end : start;
  if (line.closed) {
    if (isDate(line.completedOn) && line.completedOn > end) end = line.completedOn;
  } else if (end < today) end = today;
  return start.slice(0, 10) <= r.to && end.slice(0, 10) >= r.from;
}

export interface TimelineProject {
  id: string;
  name: string;
  closed: boolean;
}

/** A project is closed when it has milestones and every one of them is closed. Without milestones it stays open. */
export function timelineProjects(projects: { id: string; name: string }[], milestones: { project_id: string; closed: boolean }[]): TimelineProject[] {
  const open = new Set<string>();
  const any = new Set<string>();
  for (const m of milestones) {
    any.add(m.project_id);
    if (!m.closed) open.add(m.project_id);
  }
  return projects
    .map((p) => ({ id: p.id, name: p.name, closed: any.has(p.id) && !open.has(p.id) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The first end date and the days added since, or null when the line was not extended. */
export function extensionOf(v: { original: string | null | undefined; end: string | null | undefined; days: number | null | undefined }): { originalEnd: string; days: number } | null {
  if (!isDate(v.end) || !(Number(v.days) > 0)) return null;
  // The dates say it best; the saved day count is used only when the first end date is missing.
  if (isDate(v.original)) {
    const days = dayDiff(v.original, v.end);
    return days > 0 ? { originalEnd: v.original.slice(0, 10), days } : null;
  }
  return { originalEnd: add(v.end.slice(0, 10), -Number(v.days)), days: Number(v.days) };
}

export const daysAdded = (n: number) => `+${n} ${n === 1 ? "day" : "days"}`;

/** What a finished line says under its name. The date is left out when it was never recorded. */
export function finishedNote(status: string, completedOn: string | null | undefined): string {
  const s = String(status || "").trim();
  if (/^(dropped|skipped)$/i.test(s)) return s;
  return isDate(completedOn) ? `Completed on ${formatTenantDate(completedOn.slice(0, 10))}` : "Completed";
}

/** Dates over a timeline, 0 to 100: days for a month or week, else months, at most about five. */
function isoWeekNo(d: Date): number {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil((((t.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
}

export function monthTicks(minIso: string, maxIso: string, mode: PeriodKind = "month"): { label: string; pct: number }[] {
  const start = new Date(`${minIso.slice(0, 10)}T00:00:00Z`);
  const end = new Date(`${maxIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return [];
  const totalMs = end.getTime() - start.getTime();
  const span = Math.round(totalMs / 86400000) + 1;

  if (mode === "week") {
    // Full span labeled week-wise (e.g. W45 · W02 · W12 · W22), evenly spaced to prevent overlap
    const all: { label: string; pct: number }[] = [];
    const cur = new Date(start.getTime());
    while (cur <= end) {
      const pct = Math.max(0, Math.min(100, ((cur.getTime() - start.getTime()) / totalMs) * 100));
      all.push({ label: `W${String(isoWeekNo(cur)).padStart(2, "0")} '${String(cur.getUTCFullYear()).slice(2)}`, pct });
      cur.setUTCDate(cur.getUTCDate() + 7);
    }
    const step = Math.max(1, Math.ceil(all.length / 4));
    const picked: { label: string; pct: number }[] = [];
    for (let i = 0; i < all.length; i += step) {
      const t = all[i];
      if (picked.length && t.pct - picked[picked.length - 1].pct < 24) continue;
      picked.push(t);
    }
    return picked;
  }

  if (mode === "all") {
    // Full span labeled by exact dates (e.g. 01 Nov 26 · 01 Mar 27 · 01 Jul 27 · 01 Nov 27)
    const count = 4;
    const picked: { label: string; pct: number }[] = [];
    for (let i = 0; i < count; i++) {
      const pct = Math.round((i / (count - 1)) * 100);
      const d = new Date(start.getTime() + (totalMs * i) / (count - 1)).toISOString();
      picked.push({ label: `${d.slice(8, 10)} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(2, 4)}`, pct });
    }
    return picked;
  }

  if (span <= 45) {
    // Short span in Month mode: name days cleanly
    const every = span <= 8 ? 2 : 10;
    return Array.from({ length: Math.ceil(span / every) }, (_, i) => {
      const d = new Date(start.getTime() + i * every * 86400000).toISOString();
      return { label: `${d.slice(8, 10)} ${MONTHS[Number(d.slice(5, 7)) - 1]}`, pct: ((i * every) / span) * 100 };
    });
  }
  const cur = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  const all: { label: string; pct: number }[] = [];
  while (cur <= end) {
    const pct = Math.max(0, Math.min(100, ((cur.getTime() - start.getTime()) / totalMs) * 100));
    all.push({ label: `${MONTHS[cur.getUTCMonth()]} ${String(cur.getUTCFullYear()).slice(2)}`, pct });
    cur.setUTCMonth(cur.getUTCMonth() + 1);
  }
  const step = Math.max(1, Math.ceil(all.length / 4));
  const picked: { label: string; pct: number }[] = [];
  for (let i = 0; i < all.length; i += step) {
    const t = all[i];
    // Prevent adjacent axis labels from colliding inside narrow timeline columns
    if (picked.length && t.pct - picked[picked.length - 1].pct < 24) continue;
    picked.push(t);
  }
  return picked;
}
