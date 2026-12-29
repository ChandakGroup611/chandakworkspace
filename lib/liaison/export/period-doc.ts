import { formatTenantDate } from "@/lib/utils/date-utils";
import { daysAdded } from "@/lib/liaison/timeline-view";
import { activityText, countText, dateOf, lateBy, reportTitle, upcomingTitle, type PeriodReport, type ReportLine } from "@/lib/liaison/period-report";
import { safeFileName, type ExportCell, type ExportDoc, type ExportTheme } from "./doc";

const d = (v: string | null) => (v ? formatTenantDate(v) : "—");

/** The weekly or monthly report as cards and tables. The screens and the downloaded files are all drawn from this. */
export function periodReportDoc(r: PeriodReport, opt: { theme: ExportTheme; asOf: string; statusColor: (status: string) => string | null; note?: string }): ExportDoc {
  const th = opt.theme;
  const word = r.kind === "week" ? "week" : "month";
  const future = r.from > r.until;
  const people = new Set(r.activities.map((a) => a.user_name).filter((n) => n && n !== "—")).size;
  const name = (l: ReportLine): ExportCell => [
    { text: l.name, bold: l.kind === "Milestone" },
    { text: l.kind === "Milestone" ? ["Milestone", l.plan].filter(Boolean).join(", ") : `Stage of ${l.milestone}${l.plan ? ` (${l.plan})` : ""}`, small: true, color: th.soft },
  ];
  const plan = (l: ReportLine): ExportCell => [
    { text: `${d(l.start)} – ${d(l.end)}` },
    ...(l.extended_days > 0 ? [{ text: `Extended ${daysAdded(l.extended_days)}`, small: true, color: th.soft }] : []),
  ];
  const status = (l: ReportLine): ExportCell => [{ text: l.status, bold: true, color: opt.statusColor(l.status) || undefined }];
  const line = { header: "Milestone / Stage", width: 34 };
  const owner = { header: "Owner", width: 16 };

  return {
    fileName: safeFileName([r.kind === "week" ? "weekly-report" : "monthly-report", r.project, r.kind === "week" ? r.from : r.from.slice(0, 7)]),
    title: `${reportTitle(r.kind)}: ${r.project}`,
    lines: [r.kind === "week" ? r.label : `${r.label} (${d(r.from)} – ${d(r.to)})`, ...(r.until < r.to && !future ? [`This ${word} is still running. Data up to ${d(r.until)}.`] : [])],
    footer: `Liaison Tracker, data as of ${d(opt.asOf)}`,
    cards: [
      { value: String(r.completed.length), label: "Completed", detail: r.completed.length ? countText(r.completed) : `Nothing completed this ${word}` },
      { value: String(r.late.length), label: "Late", detail: r.late.length ? `${countText(r.late)}, longest ${r.late[0].late_days} ${r.late[0].late_days === 1 ? "day" : "days"}` : "Nothing is late", late: r.late.length > 0 },
      { value: String(r.upcoming.length), label: "Coming up", detail: r.upcoming.length ? `Next on ${d(dateOf(r.upcoming[0]))}` : `Nothing until ${d(r.next_to)}` },
      { value: String(r.activities.length), label: "Activities", detail: r.activities.length ? `By ${people} ${people === 1 ? "person" : "people"}` : "None logged" },
    ],
    sections: [
      {
        title: "Completed",
        columns: [line, owner, { header: "Planned dates", width: 22 }, { header: "Completed on", width: 14 }, { header: "Result", width: 14 }],
        rows: r.completed.map((l) => ({
          cells: [name(l), l.owner || "—", plan(l), d(l.completed_on), !l.end ? "—" : l.late_days > 0 ? [{ text: lateBy(l.late_days), bold: true, color: th.late }] : "On time"],
        })),
        empty: `No milestone or stage was completed this ${word}.`,
      },
      {
        title: "Late",
        note: future ? undefined : `Past the planned end and still open on ${d(r.until)}`,
        columns: [line, owner, { header: "Planned dates", width: 22 }, { header: "Status now", width: 14 }, { header: "Late", width: 14 }],
        rows: r.late.map((l) => ({ cells: [name(l), l.owner || "—", plan(l), status(l), [{ text: lateBy(l.late_days), bold: true, color: th.late }]] })),
        empty: future ? `This ${word} has not started yet.` : "Nothing is late.",
      },
      {
        title: upcomingTitle(r),
        columns: [{ header: "Date", width: 12 }, { header: "What", width: 10 }, line, owner, { header: "Status now", width: 14 }],
        rows: r.upcoming.map((l) => ({ cells: [d(dateOf(l)), l.what, name(l), l.owner || "—", status(l)] })),
        empty: "No milestone or stage starts or is due in these days.",
      },
      {
        title: "Activities",
        note: opt.note,
        columns: [{ header: "Date", width: 12 }, line, { header: "Person", width: 16 }, { header: "Work done", width: 50 }],
        rows: r.activities.map((a) => ({
          cells: [d(a.log_date), a.case_title ? [{ text: a.case_title, bold: true }, ...(a.plan ? [{ text: a.plan, small: true, color: th.soft }] : []), ...(a.stage_name ? [{ text: a.stage_name, small: true, color: th.soft }] : [])] : "—", a.user_name, activityText(a).map((text) => ({ text }))],
        })),
        empty: `No activity was logged this ${word}.`,
      },
    ],
    theme: th,
  };
}
