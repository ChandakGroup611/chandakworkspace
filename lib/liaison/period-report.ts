import { addDaysYYYYMMDD, formatTenantDate } from "@/lib/utils/date-utils";
import { isClosedCaseStatus } from "@/lib/liaison/constants";
import { extensionOf, periodLabel, periodRange, shiftPeriod, type Period } from "@/lib/liaison/timeline-view";
import type { SnapshotDailyActivity, SnapshotTimeline } from "@/lib/liaison/report-schedules";

/**
 * The weekly and monthly report of one project: what was completed, what is late, what comes next and
 * the activities logged. The app page, the mailed dashboard, the email and the downloads all use this.
 * No data access here.
 */

export type ReportKind = "week" | "month";

export interface ReportLine {
  id: string;
  kind: "Milestone" | "Stage";
  /** The milestone's name, or the stage's. */
  name: string;
  /** For a stage: the milestone it belongs to. */
  milestone: string | null;
  case_no: string;
  owner: string | null;
  status: string;
  start: string | null;
  end: string | null;
  completed_on: string | null;
  /** Days past the planned end: when it was completed, or up to the report's last day while open. */
  late_days: number;
  extended_days: number;
  /** Set when the milestone's plan is not approved, also on its stages: "Draft plan". */
  plan?: string | null;
}

export interface PeriodReport {
  project: string;
  kind: ReportKind;
  label: string;
  from: string;
  to: string;
  /** The last day the report can speak about: the period's end, or the day of the data when that is earlier. */
  until: string;
  /** Last day of "coming up": the end of the next week or month. */
  next_to: string;
  completed: ReportLine[];
  late: ReportLine[];
  upcoming: (ReportLine & { what: "Starts" | "Due" })[];
  activities: SnapshotDailyActivity[];
}

const isDate = (v: string | null | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}/.test(v);
const day = (v: string | null | undefined) => (isDate(v) ? v.slice(0, 10) : null);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const given_up = (status: string) => /^(dropped|skipped|cancelled)$/i.test(status.trim());

/** What to say about a milestone whose plan is not approved. Milestones saved before approvals existed have no approval status and count as approved. */
export function planLabel(approval: unknown): string | null {
  const a = String(approval || "APPROVED").trim().toUpperCase();
  return a === "APPROVED" ? null : a === "PENDING" ? "Waiting for approval" : a === "REJECTED" ? "Plan not approved" : "Draft plan";
}

/** Which statuses mean the work is over: the master's Done and Dropped categories, and the built-in names. */
export function finishedStatuses(master: { name: string; category: string }[] | undefined): (status: string) => boolean {
  const over = new Set((master || []).filter((s) => /^(done|dropped)$/i.test(s.category)).map((s) => s.name.trim().toLowerCase()));
  return (status) => over.has(status.trim().toLowerCase()) || isClosedCaseStatus(status) || /^(done|skipped|dropped|completed|complete|closed)$/i.test(status.trim());
}

export function buildPeriodReport(input: {
  project: string;
  timelines: SnapshotTimeline[];
  activities: SnapshotDailyActivity[];
  period: { kind: ReportKind; day: string };
  /** The day the data was read. */
  asOf: string;
  finished: (status: string) => boolean;
}): PeriodReport {
  const period: Period = input.period;
  const { from, to } = periodRange(period)!;
  const until = input.asOf < to ? input.asOf : to;
  const next_to = periodRange(shiftPeriod(period, 1))!.to;

  const lines: ReportLine[] = [];
  for (const t of input.timelines) {
    if (t.project_name !== input.project) continue;
    const over = input.finished(t.status);
    const lastStage = t.stages.map((s) => day(s.actual_end)).filter(isDate).sort().pop() || null;
    const push = (l: Omit<ReportLine, "late_days" | "extended_days" | "completed_on">, isOver: boolean, doneOn: string | null, ext: Parameters<typeof extensionOf>[0]) => {
      if (isOver && given_up(l.status)) return;
      const completed_on = isOver ? doneOn : null;
      const upTo = completed_on && completed_on <= until ? completed_on : until;
      lines.push({ ...l, completed_on, late_days: l.end && (!isOver || completed_on) && l.end < upTo ? daysBetween(l.end, upTo) : 0, extended_days: extensionOf(ext)?.days || 0 });
    };
    push(
      { id: t.id, kind: "Milestone", name: t.title, milestone: null, case_no: t.case_no, owner: t.owner_name, status: t.status, start: day(t.start_date), end: day(t.target_date), plan: t.plan },
      over,
      day(t.closed_on) || lastStage,
      { original: t.original_end, end: t.target_date, days: t.extended_days }
    );
    // Stages left open on a closed or dropped milestone are no longer work to do.
    for (const s of t.stages) {
      const done = input.finished(s.status);
      if (over && !done) continue;
      push(
        { id: s.id, kind: "Stage", name: s.name, milestone: t.title, case_no: t.case_no, owner: s.owner_name || t.owner_name, status: s.status, start: day(s.planned_start), end: day(s.planned_end), plan: t.plan },
        done,
        day(s.actual_end),
        { original: s.original_end, end: s.planned_end, days: s.extended_days }
      );
    }
  }

  const doneBy = (l: ReportLine, d: string) => !!l.completed_on && l.completed_on <= d;
  /** Finished without a recorded date: it can't be placed in time, so it is never called late or coming up. */
  const undated = (l: ReportLine) => !l.completed_on && input.finished(l.status);
  const openAt = lines.filter((l) => !undated(l) && !doneBy(l, until));
  const started = (l: ReportLine) => !!l.start && l.start <= until;

  return {
    project: input.project,
    kind: input.period.kind,
    label: periodLabel(period),
    from,
    to,
    until,
    next_to,
    completed: lines.filter((l) => l.completed_on && l.completed_on >= from && l.completed_on <= until).sort((a, b) => a.completed_on!.localeCompare(b.completed_on!) || a.case_no.localeCompare(b.case_no)),
    late: until < from ? [] : openAt.filter((l) => l.end && l.end < until).sort((a, b) => b.late_days - a.late_days || a.case_no.localeCompare(b.case_no)),
    upcoming: openAt
      .filter((l) => !l.end || l.end >= until)
      .flatMap((l) => {
        const out: PeriodReport["upcoming"] = [];
        if (!started(l) && l.start && l.start <= next_to) out.push({ ...l, what: "Starts" });
        if (l.end && l.end <= next_to) out.push({ ...l, what: "Due" });
        return out;
      })
      .sort((a, b) => dateOf(a).localeCompare(dateOf(b)) || a.case_no.localeCompare(b.case_no)),
    activities: input.activities.filter((a) => a.project_name === input.project && a.log_date >= from && a.log_date <= to).sort((a, b) => a.log_date.localeCompare(b.log_date)),
  };
}

/** The date an upcoming line is listed under. */
export const dateOf = (l: PeriodReport["upcoming"][number]) => (l.what === "Starts" ? l.start : l.end) || "";

/** "2 milestones, 5 stages". */
export function countText(lines: { kind: "Milestone" | "Stage" }[]): string {
  const m = lines.filter((l) => l.kind === "Milestone").length;
  const s = lines.length - m;
  return [m ? `${m} ${m === 1 ? "milestone" : "milestones"}` : "", s ? `${s} ${s === 1 ? "stage" : "stages"}` : ""].filter(Boolean).join(", ") || "None";
}

export const lateBy = (n: number) => `Late by ${n} ${n === 1 ? "day" : "days"}`;
export const reportTitle = (kind: ReportKind) => (kind === "week" ? "Weekly report" : "Monthly report");
export const upcomingTitle = (r: PeriodReport) => `Coming up until ${formatTenantDate(r.next_to)}`;

/** What was done in each activity, in one text: "1st half: Site visit, met the officer". */
export function activityText(a: SnapshotDailyActivity): string[] {
  const part = (label: string, kind: string | null, note: string | null) => (kind || note ? `${label}: ${[kind, note].filter(Boolean).join(", ")}` : "");
  return [part("1st half", a.h1_kind, a.h1_note), part("2nd half", a.h2_kind, a.h2_note), part("Full day", a.fd_kind, a.fd_note)].filter(Boolean);
}

/**
 * The week or month an emailed report covers. Sent early in the week (Monday to Wednesday) or month
 * (up to the 15th) it covers the one that just ended, otherwise the one that is running.
 */
export function emailedPeriod(frequency: "daily" | "weekly" | "monthly", today: string): { kind: ReportKind; day: string } {
  if (frequency === "monthly") return { kind: "month", day: Number(today.slice(8, 10)) <= 15 ? addDaysYYYYMMDD(`${today.slice(0, 7)}-01`, -1) || today : today };
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const early = frequency === "weekly" && weekday >= 1 && weekday <= 3;
  return { kind: "week", day: early ? addDaysYYYYMMDD(today, -7) || today : today };
}
