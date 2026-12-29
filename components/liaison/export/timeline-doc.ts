import type { CaseTimelineData } from "@/lib/actions/liaison";
import { isClosedCaseStatus } from "@/lib/liaison/constants";
import { escalatedLabel, type EscalationMarks } from "@/lib/liaison/escalation-rules";
import { APP_THEME as T, APP_TONES, safeFileName, type ExportCell, type ExportDoc, type ExportSection, type ExportText } from "@/lib/liaison/export/doc";
import { daysAdded, extensionOf, finishedNote, inPeriod, monthTicks, periodLabel, periodRange, type Period } from "@/lib/liaison/timeline-view";
import { formatTenantDate } from "@/lib/utils/date-utils";
import { statusFill } from "../statusColors";

type Stage = CaseTimelineData["stages"][number];
interface Row {
  name: string;
  note: string;
  bold: boolean;
  first: string;
  owner: string | null;
  start: string | null;
  end: string | null;
  ext: { originalEnd: string; days: number } | null;
  status: string;
  finished: string | null;
  late: boolean;
  escalated: string;
  stage: boolean;
}
interface CompareRow {
  case_no: string;
  title: string;
  baseStart?: string | null;
  baseEnd?: string | null;
  curEnd?: string | null;
  deltaDays: number;
}

const d = (v: string | null | undefined) => (v ? formatTenantDate(v.slice(0, 10)) : "—");
const days = (a: string, b: string) => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86400000);
const soft = (text: string): ExportText => ({ text, small: true, color: T.soft });
const closedStage = (s: string) => ["Done", "Skipped", "Completed", "Closed", "Dropped"].includes(s);

/** A status colour of the app (a theme token) as the hex a file needs. */
function toHex(css: string, seen: Map<string, string>): string {
  const known = seen.get(css);
  if (known) return known;
  const probe = document.createElement("span");
  probe.style.color = css;
  document.body.appendChild(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  const ctx = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d");
  let hex = T.accent;
  if (ctx) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    hex = `#${Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3), (n) => n.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  }
  seen.set(css, hex);
  return hex;
}

/** The app's Timeline as a file: every milestone as one bar, or one milestone's stages. */
export function timelineDoc(v: {
  view: "milestones" | "stages";
  timelines: CaseTimelineData[];
  project: string;
  today: string;
  period: Period;
  showClosed: boolean;
  allStages: boolean;
  escalations?: EscalationMarks;
  filters: string[];
  compare: { from: string; to: string; rows: CompareRow[] } | null;
}): ExportDoc {
  const seen = new Map<string, string>();
  const range = periodRange(v.period);
  const asked = (id: string) => (v.escalations?.[id]?.length ? escalatedLabel(v.escalations[id]) : "");

  const stageRow = (t: CaseTimelineData, s: Stage, nested: boolean): Row => ({
    name: s.name,
    note: "",
    bold: false,
    first: nested ? "" : s.responsible_party || "—",
    owner: s.owner_name || t.owner_name || null,
    start: s.planned_start,
    end: s.planned_end,
    ext: extensionOf({ original: s.original_end_date, end: s.planned_end, days: s.extended_days }),
    status: s.status || "Not Started",
    finished: closedStage(s.status) ? finishedNote(s.status, s.actual_end) : null,
    late: !closedStage(s.status) && !!s.planned_end && s.planned_end < v.today,
    escalated: asked(s.id),
    stage: nested,
  });
  const stagesOf = (t: CaseTimelineData) =>
    t.stages.filter((s) => (v.showClosed || !closedStage(s.status)) && inPeriod({ start: s.planned_start, end: s.planned_end, closed: closedStage(s.status), completedOn: s.actual_end }, v.period, v.today));

  const groups = v.timelines.map((t): Row[] => {
    if (v.view === "stages") return stagesOf(t).map((s) => stageRow(t, s, false));
    const closed = !!t.status && isClosedCaseStatus(t.status);
    const pick = (list: (string | null)[]) => (list.filter(Boolean) as string[]).sort();
    const start = pick(t.stages.map((s) => s.planned_start))[0] || t.start_date || null;
    const end = pick(t.stages.map((s) => s.planned_end)).pop() || t.target_date || null;
    const done = t.stages.filter((s) => closedStage(s.status)).length;
    return [
      {
        name: t.title,
        note: [t.case_no, t.stages.length ? `${done} of ${t.stages.length} stages done` : ""].filter(Boolean).join(", "),
        bold: true,
        first: t.project_name,
        owner: t.owner_name || null,
        start,
        end,
        ext: extensionOf({ original: t.original_end_date, end: t.target_date, days: t.extended_days }),
        status: String(t.status || "").trim() || "Not Started",
        finished: closed ? finishedNote(t.status || "", t.closed_on || pick(t.stages.map((s) => s.actual_end)).pop() || null) : null,
        late: !closed && (t.stages.some((s) => !closedStage(s.status) && !!s.planned_end && s.planned_end < v.today) || (!!t.target_date && t.target_date < v.today)),
        escalated: asked(t.id),
        stage: false,
      },
      ...(v.allStages ? stagesOf(t).map((s) => stageRow(t, s, true)) : []),
    ];
  });
  if (v.view === "milestones") groups.sort((a, b) => (a[0].start || "9").localeCompare(b[0].start || "9") || a[0].note.localeCompare(b[0].note));
  const rows = groups.flat();

  const dates = rows.flatMap((r) => (r.start && r.end ? [r.start.slice(0, 10), r.end.slice(0, 10)] : [])).sort();
  const min = range?.from || dates[0] || v.today;
  const max = range?.to || dates[dates.length - 1] || v.today;
  const span = days(min, max) + 1;
  const bar = (r: Row): ExportCell => {
    if (!r.start || !r.end || r.end < min || r.start > max) return { bars: [], thin: r.stage };
    const from = (Math.max(0, days(min, r.start)) / span) * 100;
    const to = Math.min(100, ((days(min, r.end) + 1) / span) * 100);
    // The days added since the first plan are amber, as in the chart on screen.
    const split = r.ext ? Math.max(from, Math.min(to, ((days(min, r.ext.originalEnd) + 1) / span) * 100)) : to;
    const bars = [{ from, to: split, color: toHex(statusFill(r.status), seen) }, { from: split, to, color: APP_TONES.warning }].filter((b) => b.to > b.from);
    return { bars, thin: r.stage };
  };
  const one = v.view === "stages" ? v.timelines[0] : undefined;
  const count = rows.filter((r) => !r.stage).length;
  const noun = v.view === "stages" ? "stage" : "milestone";

  const chart: ExportSection = {
    columns: [
      { header: v.view === "stages" ? "Stage" : "Milestone", width: 26 },
      { header: v.view === "stages" ? "Responsibility" : "Project", width: 11 },
      { header: "Owner", width: 11 },
      { header: "Planned dates", width: 18 },
      { header: "Days", width: 5, align: "right" },
      { header: "Status", width: 12 },
      { header: "Timeline", width: 28 },
    ],
    ticks: monthTicks(min, max),
    today: v.today >= min && v.today <= max ? { pct: ((days(min, v.today) + 0.5) / span) * 100 } : null,
    rows: rows.map((r) => ({
      indent: r.stage,
      shade: r.stage,
      cells: [
        [{ text: r.name, bold: r.bold, strike: Boolean(r.finished) }, ...[r.finished || "", r.note].filter(Boolean).map(soft)],
        r.first,
        r.owner || "—",
        [{ text: r.start || r.end ? `${d(r.start)} – ${d(r.end)}` : "—" }, ...(r.ext ? [soft(`Original end ${d(r.ext.originalEnd)} ${daysAdded(r.ext.days)}`)] : [])],
        r.start && r.end ? String(days(r.start, r.end)) : "—",
        [
          { text: r.status, bold: true, color: toHex(statusFill(r.status), seen) },
          ...(r.late ? [{ text: "Late", small: true, color: T.late }] : []),
          ...(r.escalated ? [soft(r.escalated)] : []),
        ],
        bar(r),
      ],
    })),
    note: rows.some((r) => r.ext) ? "Amber is the time added by an extension" : undefined,
    empty: `No ${noun}s in these dates.`,
  };

  const dated = (v.compare?.rows || []).filter((r) => r.baseStart && r.baseEnd && r.curEnd);
  const sections: ExportSection[] = [];
  if (v.compare && dated.length) {
    const lo = dated.map((r) => r.baseStart!).sort()[0];
    const hi = dated.flatMap((r) => [r.baseEnd!, r.curEnd!]).sort().pop()!;
    const pct = (x: string) => Math.max(0, Math.min(100, (days(lo, x) / Math.max(1, days(lo, hi))) * 100));
    sections.push({
      title: `Version comparison (${v.compare.from} to ${v.compare.to})`,
      note: `Grey is ${v.compare.from}, amber is the days added since`,
      columns: [{ header: "Milestone", width: 32 }, { header: `End in ${v.compare.from}`, width: 14 }, { header: `End in ${v.compare.to}`, width: 14 }, { header: "Change", width: 14 }, { header: "Chart", width: 26 }],
      rows: dated.map((r) => ({
        cells: [
          [{ text: r.title, bold: true }, soft(r.case_no)],
          d(r.baseEnd),
          d(r.curEnd),
          r.deltaDays === 0 ? "Same end" : `${Math.abs(r.deltaDays)} ${Math.abs(r.deltaDays) === 1 ? "day" : "days"} ${r.deltaDays > 0 ? "later" : "earlier"}`,
          { bars: [{ from: pct(r.baseStart!), to: pct(r.baseEnd!), color: APP_TONES.quiet }, ...(r.deltaDays > 0 ? [{ from: pct(r.baseEnd!), to: pct(r.curEnd!), color: APP_TONES.warning }] : [])] },
        ],
      })),
      empty: "",
    });
  }
  sections.push({ ...chart, title: "Timeline" });

  return {
    fileName: safeFileName([v.view === "stages" ? "stage-timeline" : "milestone-timeline", v.project, one?.case_no || "", v.today]),
    title: one ? `Stage timeline: ${one.title}` : `Milestone timeline: ${v.project}`,
    lines: [one ? `${one.case_no}, ${v.project}` : "", v.period.kind === "all" ? "All dates" : periodLabel(v.period), `${count} ${noun}${count === 1 ? "" : "s"}`, ...v.filters].filter(Boolean),
    footer: `Liaison Tracker, data as of ${d(v.today)}`,
    cards: [],
    sections,
    theme: T,
  };
}
