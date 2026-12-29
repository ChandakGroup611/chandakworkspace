import type { SnapshotDailyActivity } from "@/lib/liaison/report-schedules";
import { formatTenantDate } from "@/lib/utils/date-utils";
import { daysAdded, extensionOf, finishedNote } from "@/lib/liaison/timeline-view";
import { MAIL_BARS, MAIL_THEME as T, safeFileName, type ExportCard, type ExportCell, type ExportDoc, type ExportText, type ExportTrack } from "@/lib/liaison/export/doc";

/** The mailed dashboard's Timeline and Activity Report, as they go into a PDF, PowerPoint or Excel file. */

interface Status {
  label: string;
  color: string | null;
  finished: boolean;
  lateDays: number;
}
interface Line {
  name: string;
  owner: string | null;
  start: string;
  end: string;
  plannedEnd: string | null;
  originalEnd?: string | null;
  extendedDays?: number;
  status: Status;
  completedOn: string | null;
  /** Dates of the compared versions, one text each. */
  compare?: string[];
  bar: { left: string; width: string } | null;
}
export interface MailTimelineLine extends Line {
  note: string;
  project: string;
  stages: (Line & { responsible: string | null })[];
}

const d = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? formatTenantDate(v.slice(0, 10)) : "—");
const soft = (text: string): ExportText => ({ text, small: true, color: T.soft });
const late = (n: number): ExportText => ({ text: `Late by ${n} ${n === 1 ? "day" : "days"}`, small: true, color: T.late });

const statusCell = (s: Status): ExportCell => [{ text: s.label, bold: true, color: s.color || undefined }, ...(s.lateDays > 0 ? [late(s.lateDays)] : [])];
const nameCell = (l: Line, bold: boolean, notes: string[]): ExportCell => [
  { text: l.name, bold, strike: l.status.finished },
  ...(l.status.finished ? [soft(finishedNote(l.status.label, l.completedOn))] : []),
  ...notes.filter(Boolean).map(soft),
];
const datesCell = (l: Line): ExportCell => {
  const ext = extensionOf({ original: l.originalEnd, end: l.plannedEnd, days: l.extendedDays });
  return [{ text: `${d(l.start)} – ${d(l.end)}` }, ...(ext ? [soft(`Original end ${d(ext.originalEnd)} ${daysAdded(ext.days)}`)] : []), ...(l.compare || []).map(soft)];
};
const track = (l: Line, color: string, thin = false): ExportTrack => {
  const from = l.bar ? parseFloat(l.bar.left) : 0;
  return { bars: l.bar ? [{ from, to: from + parseFloat(l.bar.width), color }] : [], thin };
};
const frame = (asOf: string) => ({ footer: `Liaison Tracker, data as of ${d(asOf)}`, theme: T });

export function mailTimelineDoc(v: { project: string; asOf: string; period: string; filters: string[]; count: string; cards: ExportCard[]; lines: MailTimelineLine[]; ticks: { label: string; pct: number }[]; todayPct: number | null; empty: string }): ExportDoc {
  return {
    fileName: safeFileName(["project-timeline", v.project, v.asOf]),
    title: `Project timeline: ${v.project}`,
    lines: [v.period, ...v.filters, v.count],
    ...frame(v.asOf),
    cards: v.cards,
    sections: [
      {
        columns: [
          { header: "Milestone / Stage", width: 27 },
          { header: "Project", width: 9 },
          { header: "Owner", width: 12 },
          { header: "Planned dates", width: 19 },
          { header: "Status", width: 11 },
          { header: "Timeline", width: 24 },
        ],
        ticks: v.ticks,
        today: v.todayPct === null ? null : { pct: v.todayPct },
        rows: v.lines.flatMap((t) => [
          { cells: [nameCell(t, true, [t.note]), t.project, t.owner || "—", datesCell(t), statusCell(t.status), track(t, t.status.lateDays > 0 ? T.late : MAIL_BARS.milestone)] },
          ...t.stages.map((s) => ({
            indent: true,
            shade: true,
            cells: [nameCell(s, false, [s.responsible ? `Responsible: ${s.responsible}` : ""]), t.project, s.owner || t.owner || "—", datesCell(s), statusCell(s.status), track(s, MAIL_BARS.stage, true)] as ExportCell[],
          })),
        ]),
        empty: v.empty,
      },
    ],
  };
}

export function mailActivityDoc(v: { project: string; asOf: string; period: string; filters: string[]; count: string; cards: ExportCard[]; rows: { a: SnapshotDailyActivity; status: Status; plan: { start: string; end: string } | undefined }[] }): ExportDoc {
  const session = (kind: string | null, note: string | null): ExportCell => (kind || note ? [...(kind ? [{ text: kind, bold: true }] : []), ...(note ? [{ text: note }] : [])] : "—");
  return {
    fileName: safeFileName(["activity-report", v.project, v.asOf]),
    title: `Activity report: ${v.project}`,
    lines: [v.period, ...v.filters, v.count],
    ...frame(v.asOf),
    cards: v.cards,
    sections: [
      {
        columns: [
          { header: "Activity date", width: 9 },
          { header: "Project", width: 8 },
          { header: "Milestone & Stage", width: 17 },
          { header: "Status", width: 9 },
          { header: "Planned dates", width: 10 },
          { header: "Owner", width: 9 },
          { header: "1st Half", width: 14 },
          { header: "2nd Half", width: 14 },
          { header: "Full Day", width: 13 },
          { header: "Extended due", width: 9 },
        ],
        rows: v.rows.map(({ a, status, plan }) => ({
          cells: [
            [{ text: d(a.log_date), bold: true }],
            a.project_name,
            a.case_title ? [{ text: a.case_title, bold: true }, ...(a.plan ? [soft(a.plan)] : []), ...(a.stage_name ? [soft(a.stage_name)] : [])] : "—",
            statusCell(status),
            plan ? [{ text: `${d(plan.start)} –` }, { text: d(plan.end) }] : "—",
            a.user_name,
            session(a.h1_kind, a.h1_note),
            session(a.h2_kind, a.h2_note),
            session(a.fd_kind, a.fd_note),
            a.extended_due || "—",
          ],
        })),
        empty: "No activity records match the selected filters",
      },
    ],
  };
}
