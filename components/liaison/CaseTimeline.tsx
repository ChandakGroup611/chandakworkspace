"use client";

import { isClosedCaseStatus } from "@/lib/liaison/constants";
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { BookmarkPlus, ChevronLeft, ChevronRight, Flag } from "lucide-react";
import { saveProjectAsPreDefinedTemplate, type CaseTimelineData } from "@/lib/actions/liaison";
import type { MilestoneVersionRow } from "@/lib/liaison/milestone-versions";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { todayIST } from "@/lib/utils/date-utils";
import { MultiPick, joinIds, splitIds } from "@/components/ui/MultiPick";
import { daysAdded, extensionOf, finishedNote, inPeriod, periodFromParam, periodLabel, periodRange, periodToParam, shiftPeriod, type Period, type PeriodKind, type TimelineProject } from "@/lib/liaison/timeline-view";
import { SERIES } from "@/components/ui/charts/chartTheme";
import { statusFill } from "./statusColors";
import { downloadWorkbook } from "./excel";
import { ExportMenu } from "./export/ExportMenu";
import { timelineDoc } from "./export/timeline-doc";
import { AppButton } from "@/components/ui/AppButton";
import { escalatedLabel, type EscalationLevel, type EscalationMarks } from "@/lib/liaison/escalation-rules";
import { EscalationDialog } from "./EscalationDialog";

/*
 * One Gantt for every timeline in Liaison: a case's stages, open tasks, and all cases side by side.
 * Nothing here is fixed to the data: the period runs from the earliest start to the latest end,
 * the scale (day, week or month) follows the length of that period unless the person picks one,
 * and days off come from Settings (weekly off days and holidays).
 */

/* Colours come from the theme's chart series, in the printed chart's order: blue, amber, teal, then plum. */
const PALETTE = [SERIES[1], SERIES[3], SERIES[2], SERIES[0], SERIES[5], SERIES[4]];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

type Scale = "day" | "week" | "month";
/** Column width per scale. A day column fits a two-digit date; a month column fits "Sep". */
const COL: Record<Scale, number> = { day: 22, week: 28, month: 44 };
/** Auto scale: the finest one whose chart stays within about this many columns. */
const MAX_AUTO_COLUMNS = 120;

/** Days off: weekly off days, all-region holidays, and holiday names by date. */
export type WorkCalendar = { weekly_off: number[]; holidays: string[]; names?: Record<string, string> };

const toUTC = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => iso(toUTC(d) + n * 86400000);
const diff = (a: string, b: string) => Math.round((toUTC(b) - toUTC(a)) / 86400000);
const short = (d: string | null) => (d ? `${d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]}` : "—");
const shortY = (d: string | null) => (d ? `${short(d)} ${d.slice(0, 4)}` : "—");

function range(a: string | null, b: string | null) {
  if (!a || !b || a === b) return shortY(a || b);
  if (a.slice(0, 7) === b.slice(0, 7)) return `${a.slice(8, 10)}–${shortY(b)}`;
  if (a.slice(0, 4) === b.slice(0, 4)) return `${short(a)} – ${shortY(b)}`;
  return `${shortY(a)} – ${shortY(b)}`;
}

export interface GanttRow {
  id: string;
  seq: string | number;
  seqHref?: string | null;
  label: string;
  /** Second column: responsibility, owner or project. Also picks the bar colour. */
  group: string | null;
  groupHref?: string | null;
  start: string | null;
  end: string | null;
  /** Share done, 0 to 1, drawn as a darker fill inside the bar. */
  progress?: number | null;
  /** A date to mark on the row with a small tick, such as a case's target date. */
  marker?: string | null;
  /** Original due/end date before extension (draws amber extended highlight segment). */
  originalEnd?: string | null;
  /** Number of days extended beyond original due/end date. */
  extendedDays?: number | null;
  /** Latest actual stage completion date (shown separately so planned Days stay intact). */
  actualEnd?: string | null;
  /** Positive days completed after planned end. */
  slipDays?: number | null;
  milestone?: boolean;
  /** Third column, when the chart has one: the person who answers for the row. */
  owner?: string | null;
  ownerHref?: string | null;
  /** True when the name is the milestone's owner, shown because the stage has none of its own. */
  ownerIsFallback?: boolean;
  /** Under a finished line's name, such as "Completed on 05 Dec 2026". */
  finished?: string | null;
  /** Fixed bar colour and its legend name, such as a status. Without it the bar takes its group's colour. */
  tone?: { label: string; color: string };
  closed?: boolean;
  late?: boolean;
  href?: string;
  /** Levels with an open escalation on this row. */
  escalated?: EscalationLevel[];
  /** On a milestone: how many of its stages have an open escalation. */
  escalatedStages?: number;
  /** This row's own holidays (its project's region), shaded on the row only. */
  holidays?: string[];
}

type Column = { start: string; end: string; days: number };

function buildColumns(first: string, last: string, scale: Scale): Column[] {
  const cols: Column[] = [];
  if (scale === "day") {
    for (let d = first; d <= last; d = addDays(d, 1)) cols.push({ start: d, end: d, days: 1 });
  } else if (scale === "week") {
    // Weeks start on Monday.
    let d = addDays(first, -((new Date(toUTC(first)).getUTCDay() + 6) % 7));
    for (; d <= last; d = addDays(d, 7)) cols.push({ start: d, end: addDays(d, 6), days: 7 });
  } else {
    let y = +first.slice(0, 4);
    let m = +first.slice(5, 7) - 1;
    for (;;) {
      const start = iso(Date.UTC(y, m, 1));
      if (start > last) break;
      const end = iso(Date.UTC(y, m + 1, 0));
      cols.push({ start, end, days: diff(start, end) + 1 });
      m += 1;
      if (m === 12) {
        m = 0;
        y += 1;
      }
    }
  }
  return cols;
}

function autoScale(first: string, last: string): Scale {
  const span = diff(first, last) + 1;
  if (span <= MAX_AUTO_COLUMNS) return "day";
  if (span / 7 <= MAX_AUTO_COLUMNS) return "week";
  return "month";
}

function groupHeader(cols: Column[], key: (c: Column) => string) {
  const out: { label: string; span: number }[] = [];
  for (const c of cols) {
    const label = key(c);
    const last = out[out.length - 1];
    if (last && last.label === label) last.span++;
    else out.push({ label, span: 1 });
  }
  return out;
}

export function Gantt({
  rows,
  calendar,
  labelHead,
  groupHead,
  groupLegend = true,
  ownerHead,
  summary,
  emptyText,
  period = null,
  onEscalate,
}: {
  rows: GanttRow[];
  calendar?: WorkCalendar;
  labelHead: string;
  groupHead: string;
  ownerHead?: string;
  groupLegend?: boolean;
  summary?: React.ReactNode;
  emptyText: string;
  /** Show only these days on the calendar; without it the calendar covers every row. */
  period?: { from: string; to: string } | null;
  /** Adds the Escalation column. */
  onEscalate?: (rowId: string) => void;
}) {
  const today = todayIST();
  const [picked, setPicked] = useState<Scale | "auto">("auto");
  const planned = rows.filter((r) => r.start && r.end);

  const { first, last, colours } = useMemo(() => {
    const dates = planned.flatMap((r) => [r.start as string, r.end as string, ...(r.marker ? [r.marker] : [])]).sort();
    // Joint parties (with "+" or "&") go last so single parties keep the first colours.
    const names = Array.from(new Set(rows.map((r) => (r.group || "Unassigned").trim())));
    names.sort((a, b) => Number(/[+&]/.test(a)) - Number(/[+&]/.test(b)));
    return { first: period?.from || dates[0], last: period?.to || dates[dates.length - 1], colours: new Map(names.map((n, i) => [n, PALETTE[i % PALETTE.length]])) };
  }, [planned, rows, period?.from, period?.to]);

  if (!planned.length || !first || !last) return <p className="text-[13.5px] text-muted">{emptyText}</p>;

  const auto = autoScale(first, last);
  const scale: Scale = picked === "auto" ? auto : picked;
  const cols = buildColumns(first, last, scale);
  // One month or week has few columns, so they get wider and the chart keeps its size.
  const W = period ? Math.max(COL[scale], Math.floor(680 / cols.length)) : COL[scale];
  const chartStart = cols[0].start;
  const chartEnd = cols[cols.length - 1].end;
  const shown = (d: string) => d >= chartStart && d <= chartEnd;
  /** Left edge, in px, of a date. A date outside the chart sits on its nearest edge. */
  const x = (d: string) => {
    if (d < chartStart) return 0;
    if (d > chartEnd) return cols.length * W;
    const i = Math.max(0, cols.findIndex((c) => d >= c.start && d <= c.end));
    const c = cols[i];
    return i * W + (diff(c.start, d) / c.days) * W;
  };
  const dayW = (d: string) => {
    if (!shown(d)) return 0;
    const c = cols.find((k) => d >= k.start && d <= k.end);
    return c ? W / c.days : W;
  };
  const inChart = today >= chartStart && today <= cols[cols.length - 1].end;
  const todayX = inChart ? x(today) + dayW(today) / 2 : null;

  const off = new Set(calendar?.weekly_off ?? []);
  const holidays = new Set(calendar?.holidays ?? []);
  const isWeeklyOff = (d: string) => off.has(new Date(toUTC(d)).getUTCDay());
  const isOff = (d: string) => isWeeklyOff(d) || holidays.has(d);
  // Holidays inside the chart's period, by column, so week and month views can flag them too.
  const holidaysInView = Array.from(holidays).filter((h) => h >= cols[0].start && h <= cols[cols.length - 1].end).sort();
  const holidaysIn = (c: { start: string; end: string }) => holidaysInView.filter((h) => h >= c.start && h <= c.end);
  const holidaysShown = holidaysInView.length > 0;
  const names = calendar?.names || {};
  const holName = (d: string) => (names[d] ? `${shortY(d)} ${names[d]}` : shortY(d));
  // Regional holidays: on some rows only, not in the header.
  const regionalInView = Array.from(new Set(rows.flatMap((r) => (r.holidays || []).filter((h) => !holidays.has(h) && h >= cols[0].start && h <= cols[cols.length - 1].end)))).sort();
  const workingDays = (a: string, b: string) => {
    let n = 0;
    for (let d = a; d <= b; d = addDays(d, 1)) if (!isOff(d)) n += 1;
    return n;
  };
  const offNames = Array.from(off).sort().map((n) => DAY_NAMES[n]).filter(Boolean);

  const top =
    scale === "month"
      ? groupHeader(cols, (c) => c.start.slice(0, 4))
      : groupHeader(cols, (c) => `${MONTHS[+c.start.slice(5, 7) - 1]} ${c.start.slice(0, 4)}`);
  const behind = rows.filter((r) => r.late).length;
  // Status colours in the legend, only those on the chart.
  const tones = Array.from(new Map(rows.filter((r) => r.tone).map((r) => [r.tone!.label.toLowerCase(), r.tone!])).values());
  const chartW = cols.length * W;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] text-subtle">
        <span>
          <span className="text-muted">Period</span> {period ? "" : `${Math.max(0, diff(first, last))} ${diff(first, last) === 1 ? "day" : "days"}, `}{shortY(first)} to {shortY(last)}
        </span>
        {summary}
        {behind > 0 && <span className="text-danger-text">{behind} behind plan</span>}
        <span className="ml-auto inline-flex overflow-hidden rounded-md border border-border" role="group" aria-label="Scale">
          {(["auto", "day", "week", "month"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setPicked(k)}
              aria-pressed={picked === k}
              className={`min-h-10 px-2.5 text-[12px] sm:min-h-8 ${picked === k ? "bg-primary text-primary-foreground" : "bg-surface text-subtle hover:bg-surface-hover"}`}
            >
              {k === "auto" ? `Auto (${auto === "day" ? "days" : auto === "week" ? "weeks" : "months"})` : k === "day" ? "Days" : k === "week" ? "Weeks" : "Months"}
            </button>
          ))}
        </span>
      </div>

      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-border bg-sunken/50 px-3 py-2 text-xs text-subtle">
        {tones.map((t) => (
          <span key={t.label} className="inline-flex items-center gap-1.5 font-medium">
            <span className="h-2.5 w-4 rounded-sm" style={{ background: t.color }} aria-hidden /> {t.label}
          </span>
        ))}
        {groupLegend &&
          !tones.length &&
          Array.from(colours.entries()).map(([name, color]) => (
            <span key={name} className="inline-flex items-center gap-1.5 font-medium">
              <span className="h-2.5 w-4 rounded-sm" style={{ background: color }} aria-hidden /> {name}
            </span>
          ))}
        {rows.some((r) => r.milestone) && <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rotate-45 bg-subtle" aria-hidden /> Milestone</span>}
        {rows.some((r) => r.progress != null) && <span className="inline-flex items-center gap-1.5"><span className="relative h-2.5 w-4 overflow-hidden rounded-sm bg-subtle/40" aria-hidden><span className="absolute inset-y-0 left-0 w-1/2 bg-subtle" /></span> Stages done</span>}
        {rows.some((r) => r.marker) && <span className="inline-flex items-center gap-1.5"><span className="h-3 w-0.5 bg-heading/60" aria-hidden /> Target date</span>}
        {rows.some((r) => (r.extendedDays ?? 0) > 0 && r.originalEnd) && (
          <span className="inline-flex items-center gap-1.5 font-semibold text-warning-text">
            <span className="h-2.5 w-4 rounded-sm border border-warning-border bg-warning" aria-hidden /> Extended due date
          </span>
        )}
        {scale === "day" && offNames.length > 0 && (
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 border border-border bg-sunken" aria-hidden /> Weekly off ({offNames.join(", ")})</span>
        )}
        {holidaysShown && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 border border-warning-border bg-warning-soft" aria-hidden /> Holiday{holidaysInView.length > 1 ? "s" : ""}: {holidaysInView.map(holName).join(", ")}
          </span>
        )}
        {todayX !== null && <span className="inline-flex items-center gap-1.5"><span className="h-3 w-px bg-primary" aria-hidden /> Today</span>}
        {behind > 0 && <span className="inline-flex items-center gap-1.5 font-semibold text-danger-text"><span className="h-2.5 w-4 rounded-sm ring-2 ring-inset ring-danger" aria-hidden /> Behind plan</span>}
      </div>

      <p className="mb-1.5 text-xs text-muted sm:hidden">Swipe the chart sideways to see all dates.</p>
      <div className="max-h-[70vh] overflow-auto rounded-lg border border-border">
        <table className="min-w-max border-collapse text-sm">
          <thead className="sticky top-0 z-[3]">
            <tr className="bg-sunken text-left text-xs text-heading">
              <th rowSpan={scale === "day" ? 3 : 2} className="sticky left-0 z-[2] min-w-[78px] whitespace-nowrap border-b border-r border-border bg-sunken px-2.5 py-2 font-bold">#</th>
              <th rowSpan={scale === "day" ? 3 : 2} className="sticky left-[78px] z-[2] min-w-[160px] max-w-[190px] border-b border-r border-border bg-sunken px-2.5 py-2 font-bold sm:min-w-[220px] sm:max-w-[260px]">{labelHead}</th>
              <th rowSpan={scale === "day" ? 3 : 2} className="hidden whitespace-nowrap border-b border-r border-border bg-sunken px-2.5 py-2 font-bold sm:table-cell">{groupHead}</th>
              {ownerHead && <th rowSpan={scale === "day" ? 3 : 2} className="hidden whitespace-nowrap border-b border-r border-border bg-sunken px-2.5 py-2 font-bold sm:table-cell">{ownerHead}</th>}
              <th rowSpan={scale === "day" ? 3 : 2} className="hidden whitespace-nowrap border-b border-r border-border bg-sunken px-2.5 py-2 font-bold sm:table-cell">Dates</th>
              <th rowSpan={scale === "day" ? 3 : 2} className="hidden border-b border-r border-border bg-sunken px-2.5 py-2 font-bold sm:table-cell">Days</th>
              {onEscalate && <th rowSpan={scale === "day" ? 3 : 2} className="hidden whitespace-nowrap border-b border-r border-border bg-sunken px-2.5 py-2 font-bold sm:table-cell">Escalation</th>}
              {top.map((m, i) => (
                <th key={`${m.label}-${i}`} colSpan={m.span} className="border-b border-r border-border bg-sunken px-1 py-1 text-center text-xs font-bold text-heading">
                  {m.span * W >= 40 ? m.label : ""}
                </th>
              ))}
            </tr>
            <tr className="bg-sunken text-center text-xs tabular-nums">
              {cols.map((c) => {
                const now = today >= c.start && today <= c.end;
                const hol = holidaysIn(c);
                const when = c.days === 1 ? shortY(c.start) : `${shortY(c.start)} to ${shortY(c.end)}`;
                return (
                  <th
                    key={c.start}
                    title={hol.length ? `${when} · Holiday${hol.length > 1 ? "s" : ""}: ${hol.map(holName).join(", ")}` : when}
                    className={`relative border-b border-r border-border font-bold ${now ? "bg-primary text-primary-foreground" : hol.length && scale === "day" ? "bg-warning-soft text-warning-text" : "bg-sunken text-heading"}`}
                    style={{ width: W, minWidth: W, maxWidth: W }}
                  >
                    {scale === "month" ? MONTHS[+c.start.slice(5, 7) - 1] : +c.start.slice(8, 10)}
                    {hol.length > 0 && scale !== "day" && <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-warning" aria-hidden />}
                  </th>
                );
              })}
            </tr>
            {scale === "day" && (
              <tr className="bg-sunken text-center text-xs text-muted">
                {cols.map((c) => (
                  <th key={c.start} className={`border-b border-r border-border font-normal ${holidays.has(c.start) ? "bg-warning-soft text-warning-text" : "bg-sunken"}`} style={{ width: W, minWidth: W, maxWidth: W }}>
                    {holidays.has(c.start) ? "Hol" : WEEKDAYS[new Date(toUTC(c.start)).getUTCDay()]}
                  </th>
                ))}
              </tr>
            )}
          </thead>
          <tbody>
            {rows.map((r) => {
              const rowHol = new Set(r.holidays || []);
              const rowHolIn = (c: { start: string; end: string }) => (r.holidays || []).some((h) => h >= c.start && h <= c.end);
              const color = r.tone?.color || colours.get((r.group || "Unassigned").trim()) || PALETTE[0];
              const len = r.start && r.end ? Math.max(0, diff(r.start, r.end)) : null;
              const left = r.start ? x(r.start) : 0;
              const right = r.end ? x(r.end) + dayW(r.end) : 0;
              const name = r.href ? (
                <Link href={r.href} className="line-clamp-2 hover:underline">{r.label}</Link>
              ) : (
                <span className="line-clamp-2">{r.label}</span>
              );
              return (
                <tr key={r.id} className={`border-b border-border last:border-0 ${r.milestone ? "font-semibold" : ""}`}>
                  <td className="sticky left-0 z-[1] min-w-[78px] whitespace-nowrap border-r border-border bg-surface px-2.5 py-2 text-xs font-semibold tabular-nums text-primary">
                    {r.seqHref ? (
                      <Link href={r.seqHref} className="hover:underline" title={`Open ${r.seq} to edit`}>
                        {r.seq}
                      </Link>
                    ) : (
                      r.seq
                    )}
                  </td>
                  <td className="sticky left-[78px] z-[1] max-w-[190px] border-r border-border bg-surface px-2.5 py-2 sm:max-w-[260px]">
                    <span className={`block ${r.closed ? "text-muted line-through" : "text-foreground"}`}>{name}</span>
                    {r.closed && r.finished && <span className="mt-0.5 block text-xs font-normal text-muted">{r.finished}</span>}
                    <span className="mt-0.5 block text-xs font-normal text-muted sm:hidden">{range(r.start, r.end)}</span>
                    <Extension row={r} className="sm:hidden" />
                    {onEscalate && <EscalateButton row={r} onOpen={onEscalate} className="mt-1 min-h-10 sm:hidden" />}
                    {onEscalate && <EscalatedStages row={r} className="sm:hidden" />}
                  </td>
                  <td className="hidden whitespace-nowrap border-r border-border px-2.5 py-2 text-foreground sm:table-cell">
                    {r.groupHref ? (
                      <Link href={r.groupHref} className="inline-flex items-center gap-1.5 hover:text-primary hover:underline">
                        {!r.tone && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />}
                        {r.group || "—"}
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        {!r.tone && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />}
                        {r.group || "—"}
                      </span>
                    )}
                  </td>
                  {ownerHead && (
                    <td className="hidden whitespace-nowrap border-r border-border px-2.5 py-2 text-foreground sm:table-cell">
                      {r.ownerHref && r.owner ? (
                        <Link href={r.ownerHref} className={`hover:text-primary hover:underline ${r.ownerIsFallback ? "text-muted" : ""}`}>
                          {r.owner}
                        </Link>
                      ) : (
                        r.owner || "—"
                      )}
                      {r.ownerIsFallback && r.owner && <span className="block text-[11px] text-muted">Milestone owner</span>}
                    </td>
                  )}
                  <td className="hidden whitespace-nowrap border-r border-border px-2.5 py-2 tabular-nums text-foreground sm:table-cell">
                    <div>{range(r.start, r.end)}</div>
                    <Extension row={r} />
                    {r.actualEnd && r.end && r.actualEnd !== r.end && (
                      <div className="mt-0.5 text-[11px] font-normal text-muted">
                        Actual {shortY(r.actualEnd)}
                        {(r.slipDays ?? 0) > 0 && (
                          <span className="ml-1 font-semibold text-warning-text">+{r.slipDays}d</span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="hidden border-r border-border px-2.5 py-2 text-center tabular-nums text-foreground sm:table-cell">{len ?? "—"}</td>
                  {onEscalate && (
                    <td className="hidden border-r border-border px-2 py-2 sm:table-cell">
                      <EscalateButton row={r} onOpen={onEscalate} className="min-h-7" />
                      <EscalatedStages row={r} />
                    </td>
                  )}
                  <td colSpan={cols.length} className="relative h-10 p-0" style={{ minWidth: chartW }}>
                    <div className="absolute inset-0" aria-hidden>
                      {cols.map((c, i) => (
                        <span key={c.start} className={`absolute inset-y-0 border-r border-border ${scale === "day" ? (holidays.has(c.start) || rowHol.has(c.start) ? "bg-warning-soft/70" : isWeeklyOff(c.start) ? "bg-sunken" : "") : holidaysIn(c).length || rowHolIn(c) ? "bg-warning-soft/40" : ""}`} style={{ left: i * W, width: W }} />
                      ))}
                      {todayX !== null && <span className="absolute inset-y-0 w-px bg-primary/70" style={{ left: todayX }} />}
                      {r.marker && shown(r.marker) && <span className="absolute inset-y-1 w-0.5 rounded bg-heading/60" style={{ left: x(r.marker) + dayW(r.marker) / 2 }} title={`Target ${shortY(r.marker)}`} />}
                      {r.originalEnd && shown(r.originalEnd) && (r.extendedDays ?? 0) > 0 && (
                        <span
                          className="absolute inset-y-0.5 w-0.5 bg-heading/70"
                          style={{ left: x(r.originalEnd) + dayW(r.originalEnd) }}
                          title={`Original due ${shortY(r.originalEnd)} (+${r.extendedDays}d extended)`}
                        />
                      )}
                    </div>
                    {/* Planned to end before this period, and still open or closed late: no bar here, so say when it was due. */}
                    {r.end && r.end < chartStart && (
                      <span className={`absolute left-1.5 top-1/2 -translate-y-1/2 whitespace-nowrap rounded bg-surface px-1.5 text-[11.5px] font-medium ${r.closed ? "text-muted" : "text-danger-text"}`}>
                        Planned to end {shortY(r.end)}
                      </span>
                    )}
                    {r.start && r.end && right > left &&
                      (r.milestone && r.start === r.end ? (
                        <span className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rotate-45" style={{ left: (left + right) / 2, background: color }} title={`${r.label}: ${shortY(r.end)}`} />
                      ) : (
                        <>
                          <Bar left={left} width={right - left} color={color} late={!!r.late} closed={!!r.closed} progress={r.progress} title={(() => { const wd = workingDays(r.start, r.end); const extTxt = (r.extendedDays ?? 0) > 0 && r.originalEnd ? ` · Extended +${r.extendedDays}d (orig ${shortY(r.originalEnd)})` : ""; const actTxt = r.actualEnd && r.end && r.actualEnd !== r.end ? ` · Actual ${shortY(r.actualEnd)}${(r.slipDays ?? 0) > 0 ? ` (+${r.slipDays}d slip)` : ""}` : ""; return `${r.label}: ${shortY(r.start)} to ${shortY(r.end)} · ${wd} ${wd === 1 ? "working day" : "working days"}${extTxt}${actTxt}`; })()} href={r.href} />
                          {r.originalEnd && (r.extendedDays ?? 0) > 0 && r.end > r.originalEnd && r.end >= chartStart && r.originalEnd < chartEnd && (() => {
                            const extStartX = x(r.originalEnd) + dayW(r.originalEnd);
                            const extW = Math.max(4, right - extStartX);
                            return (
                              <span
                                className="pointer-events-none absolute top-1/2 h-4 -translate-y-1/2 rounded-r border border-warning-border bg-warning/80"
                                style={{ left: extStartX, width: extW }}
                                title={`Extended +${r.extendedDays}d (${shortY(r.originalEnd)} → ${shortY(r.end)})`}
                              />
                            );
                          })()}
                        </>
                      ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Bar({ left, width, color, late, closed, progress, title, href }: { left: number; width: number; color: string; late: boolean; closed: boolean; progress?: number | null; title: string; href?: string }) {
  const inset = width > 8 ? 2 : 0;
  const cls = `absolute top-1/2 block h-4 -translate-y-1/2 overflow-hidden rounded ${late ? "ring-2 ring-danger ring-offset-1" : ""}`;
  const style: React.CSSProperties = { left: left + inset, width: Math.max(4, width - inset * 2), background: color, opacity: closed ? 0.45 : progress != null ? 0.55 : 1 };
  const fill = progress != null && progress > 0 ? <span className="absolute inset-y-0 left-0 block" style={{ width: `${Math.min(1, progress) * 100}%`, background: color, filter: "brightness(0.7)" }} /> : null;
  return href ? (
    <Link href={href} className={cls} style={{ ...style, opacity: 1 }} title={title} aria-label={title}>
      <span className="absolute inset-0 block" style={{ background: color, opacity: style.opacity as number }} />
      {fill}
    </Link>
  ) : (
    <span className={cls} style={style} title={title}>
      {fill}
    </span>
  );
}

/** Asks for help on a row, or shows who was asked. A closed row with nothing open has no button. */
function EscalateButton({ row, onOpen, className = "" }: { row: GanttRow; onOpen: (rowId: string) => void; className?: string }) {
  const levels = row.escalated || [];
  if (row.closed && !levels.length) return null;
  return (
    <button
      type="button"
      onClick={() => onOpen(row.id)}
      aria-label={levels.length ? `${escalatedLabel(levels)}: ${row.label}` : `Escalate ${row.label}`}
      className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border px-2 text-[12px] font-medium ${levels.length ? "border-danger-border bg-danger-soft text-danger-text" : "border-border bg-surface text-subtle hover:bg-surface-hover hover:text-foreground"} ${className}`}
    >
      <Flag className={`h-3.5 w-3.5 ${levels.length ? "fill-current" : ""}`} aria-hidden />
      {levels.length ? escalatedLabel(levels) : "Escalate"}
    </button>
  );
}

function EscalatedStages({ row, className = "" }: { row: GanttRow; className?: string }) {
  if (!row.escalatedStages) return null;
  return <span className={`mt-0.5 block whitespace-nowrap text-[11.5px] font-medium text-danger-text ${className}`}>{row.escalatedStages} {row.escalatedStages === 1 ? "stage" : "stages"} escalated</span>;
}

/** The first end date of an extended line and the days added since. */
function Extension({ row, className = "" }: { row: GanttRow; className?: string }) {
  if (!row.originalEnd || !(Number(row.extendedDays) > 0)) return null;
  return (
    <div className={`mt-0.5 text-[11.5px] font-normal text-muted ${className}`}>
      Original end {shortY(row.originalEnd)} <span className="font-semibold text-warning-text">{daysAdded(Number(row.extendedDays))}</span>
    </div>
  );
}

const closedStage = (s: string) => ["Done", "Skipped", "Completed", "Closed", "Dropped"].includes(s);

/** Closed on the milestone itself, else when its last stage was finished. Null when neither was recorded. */
const milestoneCompletedOn = (t: CaseTimelineData) => t.closed_on || (t.stages.map((s) => s.actual_end).filter(Boolean) as string[]).sort().pop() || null;

/** Legend name and bar colour of a status, both as the status master has them. */
const statusTag = (status?: string | null) => {
  const label = String(status || "").trim() || "Not Started";
  return { label, color: statusFill(label) };
};

type TimelineStage = CaseTimelineData["stages"][number];

/** The stages with the dates they had in a saved version. A stage added after that version has no dates in it. */
function stagesAtVersion(stages: TimelineStage[], saved: MilestoneVersionRow["stages_snapshot"]): TimelineStage[] {
  if (!saved.length) return stages;
  return stages.map((s) => {
    const hit = saved.find((x) => x.stage_id === s.id) || saved.find((x) => !x.stage_id && x.name === s.name);
    return { ...s, planned_start: hit?.planned_start || null, planned_end: hit?.planned_end || null, original_end_date: null, extended_days: 0 };
  });
}

/** Gantt of one case's stages: bars coloured by who is responsible, milestones as diamonds, days off shaded, today marked. */
export function CaseTimeline({
  data,
  calendar,
  showCaseLink = false,
  hideClosed = false,
  period = null,
  backHref,
  escalations,
  onEscalate,
}: {
  data: CaseTimelineData;
  calendar?: WorkCalendar;
  showCaseLink?: boolean;
  /** Leave finished stages out; the summary still counts them. */
  hideClosed?: boolean;
  period?: Period | null;
  /** The Timeline address to come back to. With it, an owner opens the Activity Report for this project and that owner. */
  backHref?: string;
  escalations?: EscalationMarks;
  onEscalate?: (rowId: string) => void;
}) {
  const today = todayIST();
  const isTasks = data.id === "tasks";
  const doneCount = data.stages.filter((s) => closedStage(s.status)).length;
  const stages = data.stages.filter(
    (s) => (!hideClosed || !closedStage(s.status)) && (!period || inPeriod({ start: s.planned_start, end: s.planned_end, closed: closedStage(s.status), completedOn: s.actual_end }, period, today))
  );
  const closedHidden = hideClosed ? doneCount : 0;
  const ownerLink = (name: string | null) =>
    backHref && name && data.project_id
      ? `/liaison/reports?tab=daily&projectId=${encodeURIComponent(data.project_id)}&owner=${encodeURIComponent(name)}&returnTo=${encodeURIComponent(backHref)}`
      : null;
  const rows: GanttRow[] = stages.map((s) => {
    const ext = extensionOf({ original: s.original_end_date, end: s.planned_end, days: s.extended_days });
    const owner = s.owner_name || data.owner_name || null;
    return {
    id: s.id,
    seq: s.seq,
    label: s.name,
    group: s.responsible_party,
    start: s.planned_start,
    end: s.planned_end,
    originalEnd: ext?.originalEnd || null,
    extendedDays: ext?.days ?? null,
    milestone: s.is_milestone,
    finished: closedStage(s.status) ? finishedNote(s.status, s.actual_end) : null,
    closed: closedStage(s.status),
    late: !closedStage(s.status) && !!s.planned_end && s.planned_end < today,
    // The bar shows the stage's own status, in its colour from the status master. Late work keeps it and gets a red outline.
    tone: statusTag(s.status),
    owner,
    ownerHref: ownerLink(owner),
    ownerIsFallback: !s.owner_name && !!data.owner_name,
    escalated: escalations?.[s.id],
    href: s.href,
    };
  });
  // One milestone: its project's holidays, its region's included, are the chart's holidays.
  const cal = calendar && data.holidays ? { ...calendar, holidays: Array.from(new Set([...calendar.holidays, ...data.holidays])) } : calendar;
  return (
    <Gantt
      rows={rows}
      calendar={cal}
      period={period ? periodRange(period) : null}
      onEscalate={isTasks ? undefined : onEscalate}
      labelHead={isTasks ? "Task" : "Stage"}
      groupHead={isTasks ? "Owner" : "Responsibility"}
      ownerHead={isTasks ? undefined : "Owner"}
      emptyText={
        stages.length || !data.stages.length
          ? "No planned dates on this milestone yet. Stages get dates when a milestone is given planned dates."
          : closedHidden === data.stages.length
            ? "All stages of this milestone are closed. Turn on Show closed to see them."
            : "No stage of this milestone falls in this period. Choose another period or All dates."
      }
      summary={
        <>
          {data.route && <span><span className="text-muted">Route</span> {data.route}</span>}
          {!isTasks && <span><span className="text-muted">Progress</span> {doneCount} of {data.stages.length} stages</span>}
          {closedHidden > 0 && <span className="text-muted">{closedHidden} closed {closedHidden === 1 ? "stage" : "stages"} hidden</span>}
          {data.target_date && !isTasks && <span><span className="text-muted">Target</span> {shortY(data.target_date)}</span>}
          {showCaseLink && !isTasks && (
            <Link href={`/liaison/cases/${data.id}`} className="font-medium text-primary hover:underline">Open milestone</Link>
          )}
        </>
      }
    />
  );
}

/** Every case as one bar: first planned start to last planned (or actual) end, filled by the share of stages done. */
export function CasesOverviewTimeline({
  timelines,
  calendar,
  readOnly = false,
  backHref = "/liaison/timeline",
  period = null,
  escalations,
  onEscalate,
}: {
  timelines: CaseTimelineData[];
  calendar?: WorkCalendar;
  readOnly?: boolean;
  backHref?: string;
  period?: Period | null;
  escalations?: EscalationMarks;
  onEscalate?: (rowId: string) => void;
}) {
  const today = todayIST();
  const backUrl = encodeURIComponent(backHref);
  const rows: GanttRow[] = timelines
    .filter((t) => t.id !== "tasks")
    .map((t) => {
      const caseClosed = !!t.status && !(!isClosedCaseStatus(t.status));
      const starts = t.stages.map((s) => s.planned_start).filter(Boolean) as string[];
      const ends = t.stages.map((s) => s.planned_end).filter(Boolean) as string[];
      const actualEnds = t.stages.map((s) => s.actual_end).filter(Boolean) as string[];
      const plannedStart = starts.sort()[0] || t.start_date || null;
      const plannedEnd = ends.sort()[ends.length - 1] || t.target_date || null;
      const actualEnd = caseClosed && actualEnds.length ? actualEnds.sort()[actualEnds.length - 1] : null;
      const slip = actualEnd && plannedEnd && actualEnd > plannedEnd ? diff(plannedEnd, actualEnd) : null;
      const done = t.stages.filter((s) => closedStage(s.status)).length;
      const late = !caseClosed && (t.stages.some((s) => !closedStage(s.status) && !!s.planned_end && s.planned_end < today) || (!!t.target_date && t.target_date < today));
      const tone = statusTag(t.status);
      const ext = extensionOf({ original: t.original_end_date, end: t.target_date, days: t.extended_days });
      const completedOn = caseClosed ? milestoneCompletedOn(t) : null;
      const projParam = t.project_id ? `&projectId=${encodeURIComponent(t.project_id)}` : "";
      const caseParam = t.id ? `&caseId=${encodeURIComponent(t.id)}` : t.case_no ? `&q=${encodeURIComponent(t.case_no)}` : "";
      const ownerParam = t.owner_name ? `&owner=${encodeURIComponent(t.owner_name)}` : "";
      return {
        id: t.id,
        seq: t.case_no,
        seqHref: t.id ? `/liaison/milestones/${encodeURIComponent(t.id)}/edit` : null,
        label: t.title,
        group: t.project_name,
        groupHref: t.project_id
          ? `/liaison/reports?tab=daily&projectId=${encodeURIComponent(t.project_id)}&returnTo=${backUrl}`
          : `/liaison/reports?tab=daily${caseParam}&returnTo=${backUrl}`,
        owner: t.owner_name || null,
        ownerHref: t.owner_name
          ? `/liaison/reports?tab=daily${projParam}${ownerParam}&returnTo=${backUrl}`
          : null,
        holidays: t.holidays,
        escalated: escalations?.[t.id],
        escalatedStages: t.stages.filter((s) => escalations?.[s.id]).length,
        tone,
        // Keep Dates, Days and bar strictly on planned schedule; show actual end separately.
        start: plannedStart,
        end: plannedEnd,
        progress: t.stages.length ? done / t.stages.length : null,
        marker: t.target_date,
        originalEnd: ext?.originalEnd || null,
        extendedDays: ext?.days ?? null,
        finished: caseClosed ? finishedNote(t.status || "", completedOn) : null,
        actualEnd,
        slipDays: slip,
        closed: caseClosed,
        late,
        href: readOnly
          ? undefined
          : `/liaison/reports?tab=daily${projParam}${caseParam}&returnTo=${backUrl}`,
      };
    })
    .sort((a, b) => ((a.start || "9") < (b.start || "9") ? -1 : (a.start || "9") > (b.start || "9") ? 1 : String(a.seq).localeCompare(String(b.seq))));
  const unplanned = rows.filter((r) => !r.start || !r.end).length;
  return (
    <Gantt
      rows={rows}
      calendar={calendar}
      period={period ? periodRange(period) : null}
      onEscalate={onEscalate}
      labelHead="Milestone"
      groupHead="Project"
      ownerHead="Owner"
      emptyText="No milestone has planned stage dates yet. Add dates to a milestone's stages to see them here."
      summary={
        <>
          <span><span className="text-muted">Milestones</span> {rows.length}</span>
          {unplanned > 0 && <span>{unplanned} without planned dates</span>}
        </>
      }
    />
  );
}

const ALL = "__all__";
const NO_OWNER = "__none__";

/** Card with a picker: all cases side by side, one case's stages, or open tasks. */
export function CaseTimelinePanel({ timelines, calendar, title = "Timeline chart", moreHref }: { timelines: CaseTimelineData[]; calendar?: WorkCalendar; title?: string; moreHref?: string }) {
  const cases = timelines.filter((t) => t.id !== "tasks");
  const [id, setId] = useState(cases.length > 0 ? ALL : timelines[0]?.id || "");
  const current = id === ALL ? null : timelines.find((t) => t.id === id) || timelines[0];
  if (!timelines.length) {
    return (
      <section className="rounded-xl border border-border bg-surface shadow-sm">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-[15px] font-semibold text-heading">{title}</h2>
        </div>
        <p className="p-4 text-[13.5px] text-muted">
          Nothing to plot yet. Open tasks with a due date, and milestones with planned stages, appear here as bars on a timeline.
        </p>
      </section>
    );
  }
  return (
    <section className="rounded-xl border border-border bg-surface shadow-sm">
      <div className="flex flex-col gap-2 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-heading">{title}</h2>
          <p className="truncate text-[12.5px] text-muted">
            {!current ? `All ${cases.length} milestones, one bar each` : current.id === "tasks" ? `${current.title} · ${current.project_name}` : `${current.case_no} · ${current.title} · ${current.project_name}${current.owner_name ? ` · Owner ${current.owner_name}` : ""}`}
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {moreHref && <Link href={moreHref} className="text-[13px] font-medium text-primary hover:underline">Open full timeline</Link>}
          {(timelines.length > 1 || cases.length > 0) && (
            <select
              aria-label="What to show"
              value={current ? current.id : ALL}
              onChange={(e) => setId(e.target.value)}
              className="h-10 w-full rounded-md border border-border bg-surface px-3 text-[16px] sm:h-9 sm:w-72 sm:text-[13.5px]"
            >
              {cases.length > 0 && <option value={ALL}>Milestone timeline (all {cases.length})</option>}
              {timelines.map((t) => (
                <option key={t.id} value={t.id}>{t.id === "tasks" ? t.title : `${t.case_no} · ${t.title}`}</option>
              ))}
            </select>
          )}
        </div>
      </div>
      <div className="p-4">{current ? <CaseTimeline data={current} calendar={calendar} showCaseLink /> : <CasesOverviewTimeline timelines={cases} calendar={calendar} />}</div>
    </section>
  );
}

const chip = (on: boolean) =>
  `inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-[13.5px] font-medium transition-colors sm:min-h-9 ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-foreground hover:bg-surface-hover"}`;

/** Open projects as buttons; closed ones join them, marked, when Show closed is on. */
export function ProjectButtons({ projects, picked, showClosed, onPick, onShowClosed }: { projects: TimelineProject[]; picked: string; showClosed: boolean; onPick: (id: string) => void; onShowClosed: (on: boolean) => void }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
      <div role="group" aria-label="Project" className="flex min-w-0 gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap">
        {projects.filter((p) => showClosed || !p.closed).map((p) => (
          <button key={p.id} type="button" aria-pressed={picked === p.id} onClick={() => onPick(p.id)} className={chip(picked === p.id)}>
            {p.name}
            {p.closed && <span className="text-[11.5px] font-normal opacity-80">Closed</span>}
          </button>
        ))}
      </div>
      <label className="inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-2 text-[13.5px] text-foreground sm:min-h-9">
        <input type="checkbox" role="switch" className="h-4 w-4 accent-primary" checked={showClosed} onChange={(e) => onShowClosed(e.target.checked)} />
        Show closed
      </label>
    </div>
  );
}

export function PeriodPicker({ period, today, allDates = true, onChange }: { period: Period; today: string; allDates?: boolean; onChange: (p: Period) => void }) {
  const kinds: { id: PeriodKind; label: string }[] = [{ id: "month", label: "Month" }, { id: "week", label: "Week" }];
  if (allDates) kinds.push({ id: "all", label: "All dates" });
  const step = "inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-md border border-border bg-surface text-subtle hover:bg-surface-hover sm:h-9 sm:w-9";
  const range = periodRange(period);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Period" className="inline-flex overflow-hidden rounded-md border border-border">
        {kinds.map((k) => (
          <button
            key={k.id}
            type="button"
            aria-pressed={period.kind === k.id}
            onClick={() => period.kind !== k.id && onChange({ kind: k.id, day: today })}
            className={`min-h-10 cursor-pointer px-3 text-[13px] font-medium sm:min-h-9 ${period.kind === k.id ? "bg-primary text-primary-foreground" : "bg-surface text-subtle hover:bg-surface-hover"}`}
          >
            {k.label}
          </button>
        ))}
      </div>
      {range && (
        <div className="flex items-center gap-2">
          <button type="button" className={step} aria-label={`Previous ${period.kind}`} onClick={() => onChange(shiftPeriod(period, -1))}>
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </button>
          <span className="min-w-[76px] text-center text-[13.5px] font-semibold tabular-nums text-heading" aria-live="polite">{periodLabel(period)}</span>
          <button type="button" className={step} aria-label={`Next ${period.kind}`} onClick={() => onChange(shiftPeriod(period, 1))}>
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
          {(today < range.from || today > range.to) && (
            <button type="button" className="min-h-10 cursor-pointer px-1 text-[13px] font-medium text-primary hover:underline sm:min-h-9" onClick={() => onChange({ kind: period.kind, day: today })}>
              This {period.kind}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function NothingHere({ text, action }: { text: string; action: { label: string; run: () => void } | null }) {
  return (
    <div className="space-y-3 py-6 text-center">
      <p className="text-[14px] text-subtle">{text}</p>
      {action && <AppButton type="button" size="sm" variant="outline" onClick={action.run}>{action.label}</AppButton>}
    </div>
  );
}

/** Timeline page and Reports tab: one view switch (milestones, one milestone's stages, my tasks), then filters. */
/** readOnly: a copy opened without a login (email report link): nothing links into the app. */
export function TimelineExplorer({
  timelines,
  projects,
  calendar,
  readOnly = false,
  canExport = false,
  canCreateTemplate = false,
  escalations,
  escalateLine = "",
  initialFilters,
}: {
  timelines: CaseTimelineData[];
  projects: TimelineProject[];
  calendar?: WorkCalendar;
  readOnly?: boolean;
  canExport?: boolean;
  canCreateTemplate?: boolean;
  /** Open escalations by milestone or stage id. Without it the Timeline has no Escalate buttons. */
  escalations?: EscalationMarks;
  /** Milestone or stage whose escalation opens with the page, from a notice or the mail dashboard. */
  escalateLine?: string;
  initialFilters?: {
    project?: string;
    owner?: string;
    showClosed?: boolean;
    period?: string;
    view?: "milestones" | "stages" | "tasks";
  };
}) {
  const router = useRouter();
  const today = todayIST();
  // A link to an escalation opens on its project, and on its milestone's stages when it is a stage.
  const [linked] = useState(() => {
    const milestone = escalateLine ? timelines.find((t) => t.id === escalateLine || t.stages.some((s) => s.id === escalateLine)) : undefined;
    return milestone ? { milestone, isStage: milestone.id !== escalateLine } : null;
  });
  const [view, setView] = useState<"milestones" | "stages" | "tasks">(linked?.isStage ? "stages" : initialFilters?.view || "milestones");
  const [escalating, setEscalating] = useState(escalations ? escalateLine : "");
  // One project at a time; nothing is listed until it is picked. Links may name it by id or by name.
  const [projectId, setProjectId] = useState<string>(() => {
    const raw = linked?.milestone.project_id || initialFilters?.project || "";
    const hit = (v: string) => projects.find((p) => p.id === v || p.name === v);
    return (hit(raw) || splitIds(raw).map(hit).find(Boolean))?.id || "";
  });
  const project = projects.find((p) => p.id === projectId) || null;
  const [showClosed, setShowClosed] = useState<boolean>(Boolean(initialFilters?.showClosed || project?.closed));
  const [period, setPeriod] = useState<Period>(() => periodFromParam(initialFilters?.period, today));
  const [ownersPicked, setOwnersPicked] = useState<string[]>(() => splitIds(initialFilters?.owner || ""));
  const [versionPick, setVersionPick] = useState<string>("latest");
  const [comparePick, setComparePick] = useState<string>("none");
  const [picked, setPicked] = useState(linked?.isStage ? linked.milestone.id : "");
  const owner = joinIds(ownersPicked);
  // The way back from the Activity Report: the project, its period and Show closed, never a milestone or an owner.
  const periodParam = periodToParam(period, today);
  const backHref = useMemo(() => {
    const sp = new URLSearchParams();
    if (projectId) sp.set("project", projectId);
    if (periodParam) sp.set("period", periodParam);
    if (showClosed) sp.set("closed", "1");
    if (view !== "milestones") sp.set("view", view);
    return sp.size ? `/liaison/timeline?${sp}` : "/liaison/timeline";
  }, [projectId, periodParam, showClosed, view]);

  // Keep filters mirrored into the URL so Back to Timeline, browser Back, and refresh all restore exact state.
  useEffect(() => {
    if (readOnly || typeof window === "undefined") return;
    if (window.location.pathname !== "/liaison/timeline") return;
    const nextUrl = owner ? `${backHref}${backHref.includes("?") ? "&" : "?"}owner=${encodeURIComponent(owner)}` : backHref;
    if (window.location.pathname + window.location.search !== nextUrl) {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [backHref, owner, readOnly]);
  const cases = timelines.filter((t) => t.id !== "tasks");
  const tasks = timelines.find((t) => t.id === "tasks") || null;
  const inProject = projectId ? cases.filter((t) => t.project_id === projectId) : [];
  const owners = Array.from(new Set(inProject.map((t) => t.owner_name).filter(Boolean) as string[])).sort();
  const notClosed = inProject.filter((t) => showClosed || !isClosedCaseStatus(t.status));
  const closedHidden = inProject.length - notClosed.length;
  const byOwner = notClosed.filter((t) => ownersPicked.length === 0 || ownersPicked.includes(t.owner_name || NO_OWNER));
  const inScope = byOwner.filter((t) => {
    const starts = [t.start_date, ...t.stages.map((s) => s.planned_start)].filter(Boolean) as string[];
    const ends = [t.target_date, ...t.stages.map((s) => s.planned_end)].filter(Boolean) as string[];
    return inPeriod({ start: starts.sort()[0], end: ends.sort().pop(), closed: isClosedCaseStatus(t.status), completedOn: milestoneCompletedOn(t) }, period, today);
  });
  const pickProject = (id: string) => {
    setProjectId(id);
    setOwnersPicked([]);
    setPicked("");
    setVersionPick("latest");
    setComparePick("none");
  };
  const toggleClosed = (on: boolean) => {
    setShowClosed(on);
    // A closed project has no button any more, so it can't stay picked.
    if (!on && project?.closed) pickProject("");
  };
  const availableVersionNos = useMemo(() => {
    const nums = new Set<number>([1]);
    for (const c of cases.filter((t) => t.project_id === projectId)) {
      if (c.current_version_no) nums.add(c.current_version_no);
      for (const v of c.versions || []) nums.add(v.version_no);
    }
    return Array.from(nums).sort((a, b) => a - b);
  }, [cases, projectId]);
  const versionedScope = useMemo(() => {
    if (versionPick === "latest") return inScope;
    const targetNo = Number(versionPick);
    return inScope.map((c) => {
      const snap = (c.versions || []).find((v) => v.version_no === targetNo);
      if (!snap) return c;
      const snapEnd = snap.target_date || snap.end_date || c.target_date;
      return {
        ...c,
        start_date: snap.start_date || c.start_date,
        target_date: snapEnd,
        original_end_date: snapEnd,
        extended_days: 0,
        stages: stagesAtVersion(c.stages, snap.stages_snapshot || []),
      };
    });
  }, [inScope, versionPick]);
  const withoutVersion = versionPick === "latest" ? 0 : inScope.filter((c) => !(c.versions || []).some((v) => v.version_no === Number(versionPick))).length;
  const compareRows = useMemo(() => {
    if (comparePick === "none") return [];
    const baseNo = Number(comparePick);
    const curNo = versionPick === "latest" ? null : Number(versionPick);
    return inScope.map((c) => {
      const baseSnap = (c.versions || []).find((v) => v.version_no === baseNo);
      const curSnap = curNo ? (c.versions || []).find((v) => v.version_no === curNo) : null;
      const baseEnd = baseSnap?.target_date || baseSnap?.end_date || c.original_end_date || c.target_date;
      const curEnd = curSnap?.target_date || curSnap?.end_date || c.target_date;
      const baseStart = baseSnap?.start_date || c.start_date;
      const deltaDays = baseEnd && curEnd ? diff(baseEnd, curEnd) : 0;
      return {
        id: c.id,
        case_no: c.case_no,
        title: c.title,
        project_name: c.project_name,
        baseNo,
        curNo: curNo ?? (c.current_version_no || 1),
        baseStart,
        baseEnd,
        curEnd,
        deltaDays,
      };
    });
  }, [inScope, comparePick, versionPick]);
  const withStages = versionedScope.filter((t) => t.stages.some((s) => s.planned_start && s.planned_end));
  const current = withStages.find((t) => t.id === picked) || withStages[0] || null;
  const fieldCls = "h-10 rounded-md border border-border bg-surface px-3 text-[16px] sm:h-9 sm:text-[13.5px]";
  const views: { id: "milestones" | "stages"; label: string; note: string }[] = [
    { id: "milestones", label: "Milestone timeline", note: `Every milestone as one bar, from its first planned start to its last planned or actual end.${readOnly ? "" : " Click a bar to open it."}` },
    { id: "stages", label: "Stage timeline", note: "One milestone's stages, phase by phase, with who is responsible." },
  ];
  const stageCaseId = view === "stages" ? current?.id || "" : "";
  const activityReportHref = useMemo(() => {
    const qs = new URLSearchParams({ tab: "daily", returnTo: backHref });
    if (projectId) qs.set("projectId", projectId);
    if (ownersPicked.length === 1 && ownersPicked[0] !== NO_OWNER) qs.set("owner", ownersPicked[0]);
    if (stageCaseId) qs.set("caseId", stageCaseId);
    return `/liaison/reports?${qs.toString()}`;
  }, [projectId, ownersPicked, stageCaseId, backHref]);
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [tplSourceId, setTplSourceId] = useState("");
  const [tplName, setTplName] = useState("");
  const [savingTpl, setSavingTpl] = useState(false);
  const openSaveTemplate = () => {
    const src = (view === "stages" && current ? current : inScope[0]) || null;
    if (!src) return;
    setTplSourceId(src.id);
    setTplName(`${src.project_name} — ${src.title}`.slice(0, 120));
    setTplModalOpen(true);
  };
  const tplSource = inScope.find((t) => t.id === tplSourceId) || cases.find((t) => t.id === tplSourceId) || null;
  const tplPreview = useMemo(() => {
    if (!tplSource) return [];
    const starts = tplSource.stages.map((st) => st.planned_start).filter((d): d is string => Boolean(d)).sort();
    const base = starts[0] || todayIST();
    const diff = (a: string, b: string) => {
      const t1 = new Date(`${a.slice(0, 10)}T00:00:00Z`).getTime();
      const t2 = new Date(`${b.slice(0, 10)}T00:00:00Z`).getTime();
      return Number.isNaN(t1) || Number.isNaN(t2) ? 0 : Math.round((t2 - t1) / 86400000);
    };
    return tplSource.stages.map((st, idx) => {
      const ps = st.planned_start?.slice(0, 10);
      const pe = st.planned_end?.slice(0, 10);
      return {
        seq: idx + 1,
        name: st.name,
        party: st.responsible_party || st.owner_name || "",
        offset: ps ? Math.max(0, diff(base, ps)) : idx,
        days: ps && pe && pe >= ps ? Math.max(0, diff(ps, pe)) : 0,
      };
    });
  }, [tplSource]);
  const handleSaveTemplate = async () => {
    if (!tplSource?.project_id) return;
    setSavingTpl(true);
    try {
      const res = await saveProjectAsPreDefinedTemplate(tplSource.project_id, tplName, [tplSource.id]);
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      toast.success(`Saved template "${res.data.name}" (${res.data.stageCount} stages).`);
      setTplModalOpen(false);
      router.push(`/liaison/milestones/new?template=${encodeURIComponent(res.data.id)}`);
    } finally {
      setSavingTpl(false);
    }
  };
  const slipDays = (planned: string | null, actual: string | null, status: string) => {
    if (!planned) return null;
    const end = actual || (status !== "Closed" && status !== "Done" && status !== "Completed" ? todayIST() : null);
    if (!end || end <= planned) return 0;
    const d1 = new Date(`${planned}T00:00:00Z`).getTime();
    const d2 = new Date(`${end}T00:00:00Z`).getTime();
    return Number.isNaN(d1) || Number.isNaN(d2) ? null : Math.round((d2 - d1) / 86400000);
  };
  /** The chart on screen as a file, with the same project, owner, period, version and Show closed. */
  const buildExport = ({ allStages }: { allStages: boolean }) =>
    timelineDoc({
      view: view === "stages" ? "stages" : "milestones",
      timelines: view === "stages" ? (current ? [current] : []) : versionedScope,
      project: project?.name || "",
      today,
      period,
      showClosed,
      allStages,
      escalations,
      filters: [
        ...(ownersPicked.length ? [`Owners: ${ownersPicked.map((o) => (o === NO_OWNER ? "No owner" : o)).join(", ")}`] : []),
        ...(versionPick === "latest" ? [] : [`Dates of version ${versionPick}${withoutVersion ? `, current dates for ${withoutVersion} without it` : ""}`]),
        ...(showClosed ? ["Closed milestones and stages are included"] : closedHidden > 0 && view === "milestones" ? [`${closedHidden} closed ${closedHidden === 1 ? "milestone is" : "milestones are"} hidden`] : []),
      ],
      compare: view === "milestones" && comparePick !== "none" ? { from: `v${comparePick}`, to: versionPick === "latest" ? "Current" : `v${versionPick}`, rows: compareRows } : null,
    });
  /** Every column of the milestones and their stages as plain Excel tables. */
  const exportTimeline = async () => {
    if (view === "tasks" && tasks) {
      await downloadWorkbook(`liaison-my-tasks-timeline-${today}.xlsx`, [
        {
          name: "My tasks",
          columns: [
            { header: "#", key: "seq", width: 8 },
            { header: "Task", key: "name", width: 38 },
            { header: "Responsible", key: "responsible", width: 22 },
            { header: "Planned start", key: "start", width: 14 },
            { header: "Due date", key: "end", width: 14 },
            { header: "Actual end", key: "actual", width: 14 },
            { header: "Status", key: "status", width: 16 },
            { header: "Slip days", key: "slip", width: 11 },
          ],
          rows: tasks.stages.map((s) => ({
            seq: s.seq,
            name: s.name,
            responsible: s.responsible_party || s.owner_name || "",
            start: s.planned_start || "",
            end: s.planned_end || "",
            actual: s.actual_end || "",
            status: s.status,
            slip: slipDays(s.planned_end, s.actual_end, s.status),
          })),
        },
      ]);
    } else {
      const milestoneRows = inScope.map((t) => ({
        case_no: t.case_no,
        title: t.title,
        project: t.project_name,
        owner: t.owner_name || "",
        status: t.status || "",
        route: t.route || "",
        start: t.start_date || "",
        target: t.target_date || "",
        stages: t.stages.length,
        done: t.stages.filter((s) => ["Done", "Completed", "Closed", "Approved"].includes(s.status)).length,
      }));
      const stageSource = view === "stages" && current ? [current] : inScope;
      const stageRows = stageSource.flatMap((t) =>
        t.stages.map((s) => ({
          case_no: t.case_no,
          milestone: t.title,
          project: t.project_name,
          seq: s.seq,
          stage: s.name,
          responsible: s.responsible_party || s.owner_name || "",
          start: s.planned_start || "",
          end: s.planned_end || "",
          actual: s.actual_end || "",
          status: s.status,
          slip: slipDays(s.planned_end, s.actual_end, s.status),
        }))
      );
      await downloadWorkbook(`liaison-timeline-${today}.xlsx`, [
        {
          name: "Milestones",
          columns: [
            { header: "Milestone #", key: "case_no", width: 14 },
            { header: "Title", key: "title", width: 34 },
            { header: "Project", key: "project", width: 20 },
            { header: "Owner", key: "owner", width: 20 },
            { header: "Status", key: "status", width: 14 },
            { header: "Route", key: "route", width: 20 },
            { header: "Start date", key: "start", width: 14 },
            { header: "Target date", key: "target", width: 14 },
            { header: "Stages", key: "stages", width: 9 },
            { header: "Done", key: "done", width: 9 },
          ],
          rows: milestoneRows,
        },
        {
          name: "Stages",
          columns: [
            { header: "Milestone #", key: "case_no", width: 14 },
            { header: "Milestone", key: "milestone", width: 28 },
            { header: "Project", key: "project", width: 18 },
            { header: "Seq", key: "seq", width: 7 },
            { header: "Stage", key: "stage", width: 30 },
            { header: "Responsible", key: "responsible", width: 22 },
            { header: "Planned start", key: "start", width: 14 },
            { header: "Planned end", key: "end", width: 14 },
            { header: "Actual end", key: "actual", width: 14 },
            { header: "Status", key: "status", width: 14 },
            { header: "Slip days", key: "slip", width: 11 },
          ],
          rows: stageRows,
        },
      ]);
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Timeline view" className="inline-flex rounded-lg border border-border bg-surface p-0.5 shadow-xs">
          {views.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={view === v.id}
              onClick={() => setView(v.id)}
              className={`h-9 rounded-md px-3 text-[13.5px] font-medium cursor-pointer ${view === v.id ? "bg-primary text-primary-foreground" : "text-subtle hover:bg-surface-hover hover:text-foreground"}`}
            >
              {v.label}
            </button>
          ))}
          <Link
            href={activityReportHref}
            className="inline-flex h-9 items-center rounded-md px-3 text-[13.5px] font-medium text-subtle hover:bg-surface-hover hover:text-foreground"
          >
            Activity Report
          </Link>
        </div>
        {view !== "tasks" && project && (
          <div className="flex flex-wrap gap-2">
            <MultiPick
              ariaLabel="Milestone owner"
              allLabel="Any owner"
              noun="owners"
              value={ownersPicked}
              onChange={setOwnersPicked}
              options={[
                ...owners.map((o) => ({ id: o, label: o })),
                ...(inProject.some((t) => !t.owner_name) ? [{ id: NO_OWNER, label: "No owner" }] : []),
              ]}
            />
            {view === "stages" && withStages.length > 0 && (
              <select aria-label="Milestone" value={current?.id || ""} onChange={(e) => setPicked(e.target.value)} className={`${fieldCls} sm:w-72`}>
                {withStages.map((t) => (
                  <option key={t.id} value={t.id}>{`${t.case_no} · ${t.title}`}</option>
                ))}
              </select>
            )}
            {availableVersionNos.length > 0 && (
              <>
                <select
                  aria-label="Version"
                  value={versionPick}
                  onChange={(e) => setVersionPick(e.target.value)}
                  className={`${fieldCls} border-primary/40 text-primary font-medium`}
                >
                  <option value="latest">Version: Current (Latest)</option>
                  {availableVersionNos.map((n) => (
                    <option key={n} value={String(n)}>
                      Version: v{n}{n === 1 ? " Baseline" : ""}
                    </option>
                  ))}
                </select>
                {view === "milestones" && <select
                  aria-label="Compare with"
                  value={comparePick}
                  onChange={(e) => setComparePick(e.target.value)}
                  className={`${fieldCls} border-primary/40 text-primary font-medium`}
                >
                  <option value="none">Compare with: None</option>
                  {availableVersionNos.map((n) => (
                    <option key={n} value={String(n)}>
                      Compare with: v{n}{n === 1 ? " Baseline" : ""}
                    </option>
                  ))}
                </select>}
              </>
            )}
          </div>
        )}
      </div>
      {view !== "tasks" && (
        <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3 shadow-xs">
          <ProjectButtons projects={projects} picked={projectId} showClosed={showClosed} onPick={pickProject} onShowClosed={toggleClosed} />
          {project && <PeriodPicker period={period} today={today} onChange={setPeriod} />}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12.5px] text-muted">{views.find((v) => v.id === view)?.note} Days off follow Settings.{withoutVersion > 0 ? ` ${withoutVersion} ${withoutVersion === 1 ? "milestone has" : "milestones have"} no version ${versionPick}, so ${withoutVersion === 1 ? "its" : "their"} current dates show.` : ""}</p>
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            {canCreateTemplate && view !== "tasks" && inScope.length > 0 && (
              <AppButton
                type="button"
                size="sm"
                variant="primary"
                onClick={openSaveTemplate}
                leftIcon={<BookmarkPlus className="h-3.5 w-3.5" />}
              >
                Save as template
              </AppButton>
            )}
            {canExport && (
              <ExportMenu
                key={view}
                build={buildExport}
                stagesOption={view === "milestones"}
                disabled={view === "tasks" ? !tasks?.stages.length : view === "stages" ? !current : inScope.length === 0}
                extra={{ label: "Excel table, all columns", run: exportTimeline }}
              />
            )}
          </div>
        )}
      </div>
      {escalating && <EscalationDialog lineId={escalating} onClose={() => setEscalating("")} />}
      <Dialog open={tplModalOpen} onOpenChange={setTplModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Save as Pre Defined Template</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-muted">Milestone to capture</span>
              <select
                value={tplSourceId}
                onChange={(e) => {
                  const id = e.target.value;
                  setTplSourceId(id);
                  const found = inScope.find((t) => t.id === id);
                  if (found) setTplName(`${found.project_name} — ${found.title}`.slice(0, 120));
                }}
                className={`${fieldCls} w-full`}
              >
                {inScope.map((t) => (
                  <option key={t.id} value={t.id}>{`${t.case_no} · ${t.title} (${t.stages.length} stages)`}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-muted">Template name</span>
              <input
                type="text"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder="e.g. Kanheri — Municipal Approvals"
                className={`${fieldCls} w-full`}
              />
            </label>
            <div className="space-y-1">
              <span className="text-[12px] font-medium text-muted">Dates converted to relative offsets</span>
              {tplPreview.length === 0 ? (
                <p className="rounded-lg border border-border bg-sunken px-3 py-2 text-[12.5px] text-muted">This milestone has no stages yet.</p>
              ) : (
                <div className="max-h-52 divide-y divide-border overflow-y-auto rounded-lg border border-border text-[12.5px]">
                  {tplPreview.map((st) => (
                    <div key={st.seq} className="flex items-center justify-between gap-2 px-3 py-2">
                      <span className="min-w-0 truncate font-medium text-foreground">{st.seq}. {st.name}{st.party ? <span className="font-normal text-muted"> · {st.party}</span> : null}</span>
                      <span className="shrink-0 tabular-nums text-muted">Day +{st.offset} · {st.days}d</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <DialogFooter className="gap-2">
            <AppButton type="button" variant="outline" size="sm" onClick={() => setTplModalOpen(false)}>Cancel</AppButton>
            <AppButton type="button" variant="primary" size="sm" isLoading={savingTpl} disabled={!tplName.trim() || tplPreview.length === 0} onClick={handleSaveTemplate}>
              Save &amp; use template
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <section className="rounded-xl border border-border bg-surface p-4 shadow-sm">
        {view === "milestones" && comparePick !== "none" && compareRows.length > 0 && (() => {
          const dated = compareRows.filter((r) => r.baseStart && r.baseEnd && r.curEnd);
          const minD = dated.map((r) => r.baseStart as string).sort()[0];
          const maxD = dated.flatMap((r) => [r.baseEnd as string, r.curEnd as string]).sort().slice(-1)[0];
          const totalSpan = minD && maxD ? Math.max(1, diff(minD, maxD)) : 1;
          const pct = (d: string) => (minD ? Math.max(0, Math.min(100, (diff(minD, d) / totalSpan) * 100)) : 0);
          return (
            <div className="mb-5 space-y-2.5 rounded-xl border border-border bg-sunken/30 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <strong className="text-heading">Version comparison (v{comparePick} → {versionPick === "latest" ? "Current" : `v${versionPick}`})</strong>
                <div className="flex flex-wrap items-center gap-3 text-muted">
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-3.5 rounded-sm bg-subtle/50" /> v{comparePick} baseline</span>
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-3.5 rounded-sm bg-primary" /> {versionPick === "latest" ? "Current" : `v${versionPick}`}</span>
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-3.5 rounded-sm border border-warning-border bg-warning" /> Extension delta (+days)</span>
                </div>
              </div>
              <div className="max-h-[70vh] space-y-2 overflow-y-auto">
                {dated.map((r) => {
                  const left = pct(r.baseStart as string);
                  const baseW = Math.max(1.5, pct(r.baseEnd as string) - left);
                  const deltaW = r.deltaDays > 0 ? Math.max(1.5, pct(r.curEnd as string) - (left + baseW)) : 0;
                  return (
                    <div key={r.id} className="grid grid-cols-1 items-center gap-2 rounded-lg border border-border bg-surface p-2.5 sm:grid-cols-[220px_1fr_130px]">
                      <div className="min-w-0">
                        <div className="truncate text-[12.5px] font-semibold text-heading">{r.case_no} · {r.title}</div>
                        <div className="text-[11.5px] text-muted">{r.project_name} · v{r.baseNo} → v{r.curNo}</div>
                      </div>
                      <div className="relative h-8 overflow-hidden rounded-md bg-sunken">
                        <div className="absolute top-1 h-2.5 rounded-sm bg-subtle/50" style={{ left: `${left}%`, width: `${baseW}%` }} title={`v${r.baseNo}: ${shortY(r.baseStart ?? null)} → ${shortY(r.baseEnd ?? null)}`} />
                        <div className="absolute top-4 h-3 rounded-sm bg-primary" style={{ left: `${left}%`, width: `${baseW}%` }} title={`v${r.curNo}: ${shortY(r.baseStart ?? null)} → ${shortY(r.curEnd ?? null)}`} />
                        {deltaW > 0 && (
                          <div className="absolute top-4 h-3 rounded-r-sm border border-warning-border border-l-0 bg-warning" style={{ left: `${left + baseW}%`, width: `${deltaW}%` }} title={`+${r.deltaDays} days extended`} />
                        )}
                      </div>
                      <div className="text-left sm:text-right">
                        {r.deltaDays > 0 ? (
                          <span className="inline-flex items-center rounded-full border border-warning-border bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning-text tabular-nums">
                            +{r.deltaDays}d (v{r.baseNo} → v{r.curNo})
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success-text">
                            On v{r.baseNo} baseline
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}
        {view !== "tasks" && !project && (
          <p className="py-6 text-center text-[14px] text-subtle">
            {projects.some((p) => showClosed || !p.closed) ? "Choose a project above to see its timeline." : projects.length ? "Every project is closed. Turn on Show closed to see them." : "No projects to show yet."}
          </p>
        )}
        {project && view === "milestones" && inProject.length > 0 && (
          <p className="mb-3 text-[12.5px] text-subtle">
            Showing {inScope.length} of {inProject.length} {inProject.length === 1 ? "milestone" : "milestones"} in {project.name}, {period.kind === "all" ? "all dates" : periodLabel(period)}
            {closedHidden > 0 ? `. ${closedHidden} closed ${closedHidden === 1 ? "milestone is" : "milestones are"} hidden` : ""}
          </p>
        )}
        {project && view === "milestones" &&
          (versionedScope.length ? (
            <CasesOverviewTimeline
              timelines={versionedScope}
              calendar={calendar}
              readOnly={readOnly}
              backHref={backHref}
              period={period.kind === "all" ? null : period}
              escalations={escalations}
              onEscalate={escalations && !readOnly ? setEscalating : undefined}
            />
          ) : (
            <NothingHere
              text={inProject.length === 0 ? "This project has no milestones yet." : byOwner.length ? `No milestones in ${periodLabel(period)}.` : notClosed.length ? "No milestones for this owner." : "Every milestone in this project is closed."}
              action={byOwner.length > 0 && period.kind !== "all" ? { label: "Show all dates", run: () => setPeriod({ kind: "all", day: today }) } : inProject.length > 0 && !notClosed.length ? { label: "Show closed", run: () => setShowClosed(true) } : null}
            />
          ))}
        {project && view === "stages" &&
          (current ? (
            <CaseTimeline data={current} calendar={calendar} showCaseLink={!readOnly} hideClosed={!showClosed} period={period.kind === "all" ? null : period} backHref={readOnly ? undefined : backHref} escalations={escalations} onEscalate={escalations && !readOnly ? setEscalating : undefined} />
          ) : (
            <p className="text-[13.5px] text-muted">No milestone in this period has planned stages. Choose another period, or add stages with dates.</p>
          ))}
        {view === "tasks" && tasks && <CaseTimeline data={tasks} calendar={calendar} />}
      </section>
    </div>
  );
}
