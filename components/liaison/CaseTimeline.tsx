"use client";

import { isClosedCaseStatus } from "@/lib/liaison/constants";
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { BookmarkPlus, Check, FileSpreadsheet } from "lucide-react";
import { saveProjectAsPreDefinedTemplate, type CaseTimelineData } from "@/lib/actions/liaison";
import type { MilestoneVersionRow } from "@/lib/liaison/milestone-versions";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { todayIST } from "@/lib/utils/date-utils";
import { MultiPick, joinIds, pass, splitIds } from "@/components/ui/MultiPick";
import { SERIES } from "@/components/ui/charts/chartTheme";
import { statusFill } from "./statusColors";
import { downloadWorkbook } from "./excel";
import { AppButton } from "@/components/ui/AppButton";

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
  /** Fixed bar colour and its legend name, such as a status. Without it the bar takes its group's colour. */
  tone?: { label: string; color: string };
  closed?: boolean;
  late?: boolean;
  href?: string;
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
}: {
  rows: GanttRow[];
  calendar?: WorkCalendar;
  labelHead: string;
  groupHead: string;
  ownerHead?: string;
  groupLegend?: boolean;
  summary?: React.ReactNode;
  emptyText: string;
}) {
  const today = todayIST();
  const [picked, setPicked] = useState<Scale | "auto">("auto");
  const planned = rows.filter((r) => r.start && r.end);

  const { first, last, colours } = useMemo(() => {
    const dates = planned.flatMap((r) => [r.start as string, r.end as string, ...(r.marker ? [r.marker] : [])]).sort();
    // Joint parties (with "+" or "&") go last so single parties keep the first colours.
    const names = Array.from(new Set(rows.map((r) => (r.group || "Unassigned").trim())));
    names.sort((a, b) => Number(/[+&]/.test(a)) - Number(/[+&]/.test(b)));
    return { first: dates[0], last: dates[dates.length - 1], colours: new Map(names.map((n, i) => [n, PALETTE[i % PALETTE.length]])) };
  }, [planned, rows]);

  if (!planned.length || !first || !last) return <p className="text-[13.5px] text-muted">{emptyText}</p>;

  const auto = autoScale(first, last);
  const scale: Scale = picked === "auto" ? auto : picked;
  const cols = buildColumns(first, last, scale);
  const W = COL[scale];
  const chartStart = cols[0].start;
  /** Left edge, in px, of a date inside the chart. */
  const x = (d: string) => {
    const i = Math.max(0, cols.findIndex((c) => d >= c.start && d <= c.end));
    const c = cols[i];
    return i * W + (diff(c.start, d) / c.days) * W;
  };
  const dayW = (d: string) => {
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
          <span className="text-muted">Period</span> {Math.max(0, diff(first, last))} {diff(first, last) === 1 ? "day" : "days"}, {shortY(first)} to {shortY(last)}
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
            <tr className="bg-sunken text-left text-xs text-muted">
              <th rowSpan={scale === "day" ? 3 : 2} className="sticky left-0 z-[2] min-w-[78px] whitespace-nowrap border-b border-r border-border bg-sunken px-2.5 py-2 font-medium">#</th>
              <th rowSpan={scale === "day" ? 3 : 2} className="sticky left-[78px] z-[2] min-w-[160px] max-w-[190px] border-b border-r border-border bg-sunken px-2.5 py-2 font-medium sm:min-w-[220px] sm:max-w-[260px]">{labelHead}</th>
              <th rowSpan={scale === "day" ? 3 : 2} className="hidden whitespace-nowrap border-b border-r border-border bg-sunken px-2.5 py-2 font-medium sm:table-cell">{groupHead}</th>
              {ownerHead && <th rowSpan={scale === "day" ? 3 : 2} className="hidden whitespace-nowrap border-b border-r border-border bg-sunken px-2.5 py-2 font-medium sm:table-cell">{ownerHead}</th>}
              <th rowSpan={scale === "day" ? 3 : 2} className="hidden whitespace-nowrap border-b border-r border-border bg-sunken px-2.5 py-2 font-medium sm:table-cell">Dates</th>
              <th rowSpan={scale === "day" ? 3 : 2} className="hidden border-b border-r border-border bg-sunken px-2.5 py-2 font-medium sm:table-cell">Days</th>
              {top.map((m, i) => (
                <th key={`${m.label}-${i}`} colSpan={m.span} className="border-b border-r border-border bg-sunken px-1 py-1 text-center text-xs font-semibold text-heading">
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
                    className={`relative border-b border-r border-border font-semibold ${now ? "bg-primary text-primary-foreground" : hol.length && scale === "day" ? "bg-warning-soft text-warning-text" : "bg-sunken text-heading"}`}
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
                    <span className={`flex items-center gap-1.5 ${r.closed ? "text-subtle" : "text-foreground"}`}>
                      {r.closed && <Check className="h-3.5 w-3.5 shrink-0 text-success" aria-label="Done" />}
                      {name}
                    </span>
                    <span className="mt-0.5 block text-xs font-normal text-muted sm:hidden">{range(r.start, r.end)}</span>
                    {(r.extendedDays ?? 0) > 0 && (
                      <span className="mt-0.5 inline-flex items-center rounded-full border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-warning-text">
                        +{r.extendedDays}d ext
                      </span>
                    )}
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
                        <Link href={r.ownerHref} className="hover:text-primary hover:underline">
                          {r.owner}
                        </Link>
                      ) : (
                        r.owner || "—"
                      )}
                    </td>
                  )}
                  <td className="hidden whitespace-nowrap border-r border-border px-2.5 py-2 tabular-nums text-foreground sm:table-cell">
                    <div>{range(r.start, r.end)}</div>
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
                  <td colSpan={cols.length} className="relative h-10 p-0" style={{ minWidth: chartW }}>
                    <div className="absolute inset-0" aria-hidden>
                      {cols.map((c, i) => (
                        <span key={c.start} className={`absolute inset-y-0 border-r border-border ${scale === "day" ? (holidays.has(c.start) || rowHol.has(c.start) ? "bg-warning-soft/70" : isWeeklyOff(c.start) ? "bg-sunken" : "") : holidaysIn(c).length || rowHolIn(c) ? "bg-warning-soft/40" : ""}`} style={{ left: i * W, width: W }} />
                      ))}
                      {todayX !== null && <span className="absolute inset-y-0 w-px bg-primary/70" style={{ left: todayX }} />}
                      {r.marker && <span className="absolute inset-y-1 w-0.5 rounded bg-heading/60" style={{ left: x(r.marker) + dayW(r.marker) / 2 }} title={`Target ${shortY(r.marker)}`} />}
                      {r.originalEnd && (r.extendedDays ?? 0) > 0 && (
                        <span
                          className="absolute inset-y-0.5 w-0.5 bg-heading/70"
                          style={{ left: x(r.originalEnd) + dayW(r.originalEnd) }}
                          title={`Original due ${shortY(r.originalEnd)} (+${r.extendedDays}d extended)`}
                        />
                      )}
                    </div>
                    {r.start && r.end && right > left &&
                      (r.milestone && r.start === r.end ? (
                        <span className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rotate-45" style={{ left: (left + right) / 2, background: color }} title={`${r.label}: ${shortY(r.end)}`} />
                      ) : (
                        <>
                          <Bar left={left} width={right - left} color={color} late={!!r.late} closed={!!r.closed} progress={r.progress} title={(() => { const wd = workingDays(r.start, r.end); const extTxt = (r.extendedDays ?? 0) > 0 && r.originalEnd ? ` · Extended +${r.extendedDays}d (orig ${shortY(r.originalEnd)})` : ""; const actTxt = r.actualEnd && r.end && r.actualEnd !== r.end ? ` · Actual ${shortY(r.actualEnd)}${(r.slipDays ?? 0) > 0 ? ` (+${r.slipDays}d slip)` : ""}` : ""; return `${r.label}: ${shortY(r.start)} to ${shortY(r.end)} · ${wd} ${wd === 1 ? "working day" : "working days"}${extTxt}${actTxt}`; })()} href={r.href} />
                          {r.originalEnd && (r.extendedDays ?? 0) > 0 && r.end > r.originalEnd && (() => {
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

const closedStage = (s: string) => s === "Done" || s === "Skipped";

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
export function CaseTimeline({ data, calendar, showCaseLink = false }: { data: CaseTimelineData; calendar?: WorkCalendar; showCaseLink?: boolean }) {
  const today = todayIST();
  const isTasks = data.id === "tasks";
  const doneCount = data.stages.filter((s) => closedStage(s.status)).length;
  const rows: GanttRow[] = data.stages.map((s) => ({
    id: s.id,
    seq: s.seq,
    label: s.name,
    group: s.responsible_party,
    start: s.planned_start,
    end: s.planned_end,
    originalEnd: s.original_end_date || null,
    extendedDays: s.extended_days ?? null,
    milestone: s.is_milestone,
    closed: closedStage(s.status),
    late: !closedStage(s.status) && !!s.planned_end && s.planned_end < today,
    // The bar shows the stage's own status, in its colour from the status master. Late work keeps it and gets a red outline.
    tone: statusTag(s.status),
    owner: s.owner_name || null,
    href: s.href,
  }));
  // One milestone: its project's holidays, its region's included, are the chart's holidays.
  const cal = calendar && data.holidays ? { ...calendar, holidays: Array.from(new Set([...calendar.holidays, ...data.holidays])) } : calendar;
  return (
    <Gantt
      rows={rows}
      calendar={cal}
      labelHead={isTasks ? "Task" : "Activity"}
      groupHead={isTasks ? "Owner" : "Responsibility"}
      ownerHead={isTasks ? undefined : "Owner"}
      emptyText="No planned dates on this milestone yet. Stages get dates when a milestone is given planned dates."
      summary={
        <>
          {data.route && <span><span className="text-muted">Route</span> {data.route}</span>}
          {!isTasks && <span><span className="text-muted">Progress</span> {doneCount} of {data.stages.length} stages</span>}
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
}: {
  timelines: CaseTimelineData[];
  calendar?: WorkCalendar;
  readOnly?: boolean;
  backHref?: string;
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
      const started = t.stages.some((s) => !/^not started$/i.test(s.status));
      const tone = statusTag(t.status);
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
          ? `/liaison/reports?tab=daily${projParam}${ownerParam}${caseParam}&returnTo=${backUrl}`
          : null,
        holidays: t.holidays,
        tone,
        // Keep Dates, Days and bar strictly on planned schedule; show actual end separately.
        start: plannedStart,
        end: plannedEnd,
        progress: t.stages.length ? done / t.stages.length : null,
        marker: t.target_date,
        originalEnd: t.original_end_date || null,
        extendedDays: t.extended_days ?? null,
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

/** Timeline page and Reports tab: one view switch (milestones, one milestone's stages, my tasks), then filters. */
/** readOnly: a copy opened without a login (email report link): nothing links into the app. */
export function TimelineExplorer({
  timelines,
  calendar,
  readOnly = false,
  canExport = false,
  canCreateTemplate = false,
  initialFilters,
}: {
  timelines: CaseTimelineData[];
  calendar?: WorkCalendar;
  readOnly?: boolean;
  canExport?: boolean;
  canCreateTemplate?: boolean;
  initialFilters?: {
    project?: string;
    owner?: string;
    scope?: "open" | "all";
    view?: "milestones" | "stages" | "tasks";
  };
}) {
  const router = useRouter();
  const [view, setView] = useState<"milestones" | "stages" | "tasks">(initialFilters?.view || "milestones");
  // Closed milestones show too (in green), so the chart tells the whole story; "In progress only" narrows it.
  const [caseScope, setCaseScope] = useState<"open" | "all">(initialFilters?.scope === "open" ? "open" : "all");
  // Links may name a project by its id or by its name; the filter works on names.
  const [projectsPicked, setProjectsPicked] = useState<string[]>(() =>
    splitIds(initialFilters?.project || "").map((p) => timelines.find((t) => t.project_id === p)?.project_name || p)
  );
  const [ownersPicked, setOwnersPicked] = useState<string[]>(() => splitIds(initialFilters?.owner || ""));
  const [versionPick, setVersionPick] = useState<string>("latest");
  const [comparePick, setComparePick] = useState<string>("none");
  const project = joinIds(projectsPicked);
  const owner = joinIds(ownersPicked);

  // Keep filters mirrored into the URL so Back to Timeline, browser Back, and refresh all restore exact state.
  useEffect(() => {
    if (readOnly || typeof window === "undefined") return;
    if (window.location.pathname !== "/liaison/timeline") return;
    const sp = new URLSearchParams();
    if (project) sp.set("project", project);
    if (owner) sp.set("owner", owner);
    if (caseScope !== "all") sp.set("scope", caseScope);
    if (view !== "milestones") sp.set("view", view);
    const qs = sp.toString();
    const nextUrl = qs ? `/liaison/timeline?${qs}` : "/liaison/timeline";
    if (window.location.pathname + window.location.search !== nextUrl) {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [project, owner, caseScope, view, readOnly]);
  const cases = timelines.filter((t) => t.id !== "tasks");
  const tasks = timelines.find((t) => t.id === "tasks") || null;
  const projects = Array.from(new Set(cases.map((t) => t.project_name))).sort();
  const owners = Array.from(new Set(cases.map((t) => t.owner_name).filter(Boolean) as string[])).sort();
  const inScope = cases.filter(
    (t) =>
      (caseScope === "all" || (!isClosedCaseStatus(t.status))) &&
      pass(projectsPicked, t.project_name) &&
      (ownersPicked.length === 0 || ownersPicked.includes(t.owner_name || NO_OWNER))
  );
  const availableVersionNos = useMemo(() => {
    const nums = new Set<number>([1]);
    for (const c of cases) {
      if (c.current_version_no) nums.add(c.current_version_no);
      for (const v of c.versions || []) nums.add(v.version_no);
    }
    return Array.from(nums).sort((a, b) => a - b);
  }, [cases]);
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
  const [picked, setPicked] = useState("");
  const current = withStages.find((t) => t.id === picked) || withStages[0] || null;
  const fieldCls = "h-10 rounded-md border border-border bg-surface px-3 text-[16px] sm:h-9 sm:text-[13.5px]";
  const views: { id: "milestones" | "stages"; label: string; note: string }[] = [
    { id: "milestones", label: "Milestone timeline", note: `Every milestone as one bar, from its first planned start to its last planned or actual end.${readOnly ? "" : " Click a bar to open it."}` },
    { id: "stages", label: "Stage timeline", note: "One milestone's stages, phase by phase, with who is responsible." },
  ];
  const activityReportHref = useMemo(() => {
    const qs = new URLSearchParams();
    qs.set("tab", "daily");
    qs.set("returnTo", "/liaison/timeline");
    if (projectsPicked.length === 1) {
      const match = inScope.find((c) => c.project_name === projectsPicked[0]);
      if (match?.project_id) qs.set("projectId", match.project_id);
      else qs.set("q", projectsPicked[0]);
    }
    if (ownersPicked.length === 1 && ownersPicked[0] !== NO_OWNER) {
      qs.set("owner", ownersPicked[0]);
    }
    if (view === "stages" && current?.id) {
      qs.set("caseId", current.id);
    } else if (inScope.length === 1) {
      qs.set("caseId", inScope[0].id);
    }
    return `/liaison/reports?${qs.toString()}`;
  }, [projectsPicked, ownersPicked, view, current, inScope]);
  const [exporting, setExporting] = useState(false);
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
  const exportTimeline = async () => {
    setExporting(true);
    try {
      const today = todayIST();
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
    } finally {
      setExporting(false);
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
        {view !== "tasks" && (
          <div className="flex flex-wrap gap-2">
            <select aria-label="Milestones" value={caseScope} onChange={(e) => setCaseScope(e.target.value as "open" | "all")} className={fieldCls}>
              <option value="all">All milestones, closed too</option>
              <option value="open">Milestones in progress</option>
            </select>
            <MultiPick
              ariaLabel="Project"
              allLabel="Any project"
              noun="projects"
              value={projectsPicked}
              onChange={setProjectsPicked}
              options={projects.map((p) => ({ id: p, label: p }))}
            />
            <MultiPick
              ariaLabel="Milestone owner"
              allLabel="Any owner"
              noun="owners"
              value={ownersPicked}
              onChange={setOwnersPicked}
              options={[
                ...owners.map((o) => ({ id: o, label: o })),
                ...(cases.some((t) => !t.owner_name) ? [{ id: NO_OWNER, label: "No owner" }] : []),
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
              <AppButton
                type="button"
                size="sm"
                variant="outline"
                isLoading={exporting}
                disabled={view === "tasks" ? !tasks?.stages.length : inScope.length === 0}
                onClick={exportTimeline}
                leftIcon={<FileSpreadsheet className="h-3.5 w-3.5" />}
              >
                Export to Excel
              </AppButton>
            )}
          </div>
        )}
      </div>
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
        {view === "milestones" &&
          (versionedScope.length ? (
            <CasesOverviewTimeline
              timelines={versionedScope}
              calendar={calendar}
              readOnly={readOnly}
              backHref={(() => {
                const p = new URLSearchParams();
                if (project) p.set("project", project);
                if (owner) p.set("owner", owner);
                if (caseScope !== "all") p.set("scope", caseScope);
                if (view !== "milestones") p.set("view", view);
                return p.toString() ? `/liaison/timeline?${p.toString()}` : "/liaison/timeline";
              })()}
            />
          ) : (
            <p className="text-[13.5px] text-muted">No milestones match these filters.</p>
          ))}
        {view === "stages" &&
          (current ? (
            <CaseTimeline data={current} calendar={calendar} showCaseLink={!readOnly} />
          ) : (
            <p className="text-[13.5px] text-muted">No milestone here has planned stages yet. Add stages with dates to see them phase by phase.</p>
          ))}
        {view === "tasks" && tasks && <CaseTimeline data={tasks} calendar={calendar} />}
      </section>
    </div>
  );
}
