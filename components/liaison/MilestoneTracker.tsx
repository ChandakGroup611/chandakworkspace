"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Calendar,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Diamond,
  ExternalLink,
  Focus,
  Layers,
  ListChecks,
  UserCheck,
  Users,
} from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { addDays, daysBetween, type StepKind, type TrackerStep, type TrackerSummary } from "@/lib/liaison/tracker";

/** Linked Liaison task assigned under a milestone stage. */
export interface StepTask {
  id: string;
  taskNo: number;
  title: string;
  status: string;
  ownerName: string | null;
  dueDate: string | null;
}

/** One line of a step's exit checklist: a document, letter, payment or visit linked to the step. */
export interface StepCheck {
  label: string;
  kind: string;
  ok: boolean;
}

/** What the step panel shows, with display dates and ISO calendar dates supplied by the server. */
export interface StepPanel {
  authority: string | null;
  owner: string | null;
  stageOwner?: string | null;
  primaryOwner?: string | null;
  responsibleParty?: string | null;
  plan: string;
  actual: string;
  actualLate: boolean;
  since: string | null;
  plannedStart?: string | null;
  plannedEnd?: string | null;
  actualStart?: string | null;
  actualEnd?: string | null;
  dependsOnIds?: string[];
  remarks?: string | null;
  checks: StepCheck[];
  tasks?: StepTask[];
  taskHref: string | null;
  reviewHref: string | null;
}

export interface MilestoneTrackerProps {
  summary: TrackerSummary;
  panels: Record<string, StepPanel>;
  startLabel: string | null;
  plannedEndLabel: string | null;
  forecastLabel: string | null;
  nextKeyLabel: string | null;
  today?: string;
  calendar?: { weekly_off: number[]; holidays: string[] };
}

type RoleMode = "user" | "manager" | "management";
type ZoomMode = "day" | "week" | "month";
type FilterMode = "all" | "active" | "keys" | "missing";
type MobileView = "cards" | "calendar";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FULL_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const DOW_INIT = ["S", "M", "T", "W", "T", "F", "S"];

const STEP_TONE: Record<
  StepKind,
  {
    bar: string;
    chip: string;
    dot: string;
    card: string;
    accent: string;
    inspectorBorder: string;
    strokeVar: string;
  }
> = {
  done: {
    bar: "bg-success text-primary-foreground",
    chip: "border border-success-border bg-success-soft text-success-text",
    dot: "bg-success",
    card: "border-success-border bg-success-soft/25 hover:bg-success-soft/45",
    accent: "bg-success",
    inspectorBorder: "border-l-4 border-l-success",
    strokeVar: "var(--success)",
  },
  skipped: {
    bar: "bg-sunken text-subtle border border-border",
    chip: "border border-border bg-sunken text-muted",
    dot: "bg-border",
    card: "border-border bg-sunken/50 hover:bg-sunken/80",
    accent: "bg-border",
    inspectorBorder: "border-l-4 border-l-border",
    strokeVar: "var(--border-subtle)",
  },
  late: {
    bar: "bg-danger text-primary-foreground",
    chip: "border border-danger-border bg-danger-soft text-danger-text",
    dot: "bg-danger",
    card: "border-danger-border bg-danger-soft/25 hover:bg-danger-soft/45",
    accent: "bg-danger",
    inspectorBorder: "border-l-4 border-l-danger",
    strokeVar: "var(--danger)",
  },
  waiting: {
    bar: "bg-warning text-primary-foreground",
    chip: "border border-warning-border bg-warning-soft text-warning-text",
    dot: "bg-warning",
    card: "border-warning-border bg-warning-soft/25 hover:bg-warning-soft/45",
    accent: "bg-warning",
    inspectorBorder: "border-l-4 border-l-warning",
    strokeVar: "var(--warning)",
  },
  approval: {
    bar: "bg-info text-primary-foreground",
    chip: "border border-info-border bg-info-soft text-info-text",
    dot: "bg-info",
    card: "border-info-border bg-info-soft/25 hover:bg-info-soft/45",
    accent: "bg-info",
    inspectorBorder: "border-l-4 border-l-info",
    strokeVar: "var(--info)",
  },
  active: {
    bar: "bg-primary text-primary-foreground",
    chip: "border border-primary/30 bg-primary/10 text-primary",
    dot: "bg-primary",
    card: "border-primary/40 bg-primary/[0.04] hover:bg-primary/[0.08]",
    accent: "bg-primary",
    inspectorBorder: "border-l-4 border-l-primary",
    strokeVar: "var(--primary)",
  },
  todo: {
    bar: "bg-sunken text-foreground border border-border",
    chip: "border border-border bg-sunken text-subtle",
    dot: "bg-border",
    card: "border-border bg-surface hover:bg-surface-hover",
    accent: "bg-border",
    inspectorBorder: "border-l-4 border-l-border",
    strokeVar: "var(--border-subtle)",
  },
};

function toUtcMs(iso: string): number {
  return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
}

function fmtShortIso(iso: string | null | undefined): string {
  if (!iso || iso.length < 10) return "—";
  const m = Number(iso.slice(5, 7)) - 1;
  return `${iso.slice(8, 10)} ${MONTHS[m] || ""}`.trim();
}

function fmtFullIso(iso: string | null | undefined): string {
  if (!iso || iso.length < 10) return "—";
  const m = Number(iso.slice(5, 7)) - 1;
  return `${iso.slice(8, 10)} ${MONTHS[m] || ""} ${iso.slice(0, 4)}`.trim();
}

function todayISTClient(): string {
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return parts.length === 1
    ? parts[0].slice(0, 2).toUpperCase()
    : `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function uniqueTaskOwners(panel: StepPanel | undefined): string[] {
  if (!panel?.tasks?.length) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of panel.tasks) {
    const name = t.ownerName?.trim();
    if (name && !seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}

interface CalDay {
  iso: string;
  idx: number;
  dayStr: string;
  monthKey: string;
  monthLabel: string;
  dow: number;
  dowInit: string;
  isOff: boolean;
  isHoliday: boolean;
  isToday: boolean;
}

interface EnrichedStep {
  step: TrackerStep;
  panel: StepPanel;
  index: number;
  stageOwner: string | null;
  taskOwners: string[];
  taskCount: number;
  checksDone: number;
  checksTotal: number;
  checksPending: number;
  planStart: string | null;
  planEnd: string | null;
  liveStart: string | null;
  liveEnd: string | null;
  effectiveKind: StepKind;
  effectiveSlipDays: number;
  isActiveToday: boolean;
}

/** Pick default step: prioritize step active on Today's date, otherwise summary.currentIndex, else first. */
function pickDefaultStepIndex(
  steps: TrackerStep[],
  panels: Record<string, StepPanel>,
  currentIndex: number,
  todayIso: string,
  slipDays: number
): number {
  const matchingToday = steps.findIndex((s) => {
    const closed = s.kind === "done" || s.kind === "skipped";
    if (closed) return false;
    const p = panels[s.id];
    const start = p?.actualStart || p?.plannedStart || null;
    const end = p?.plannedEnd ? addDays(p.plannedEnd, s.isCurrent ? s.lateDays : slipDays) : null;
    if (start && end) return todayIso >= start && todayIso <= end;
    if (start && !end) return todayIso >= start;
    if (!start && end) return todayIso <= end;
    return false;
  });
  if (matchingToday >= 0) return matchingToday;
  if (currentIndex >= 0 && currentIndex < steps.length) return currentIndex;
  return 0;
}

/**
 * Liaison Milestone Control Tower + Real Exact Calendar Tracker:
 * - Defaults to Today's date centered in the calendar with Today's active stage details open.
 * - Clicking any stage scrolls the calendar onto that stage's exact dates and opens its Stage Details.
 * - Surfaces Stage Owner and Task Owner(s) clearly across desktop, tablet, and phone views.
 */
export function MilestoneTracker({
  summary,
  panels,
  startLabel,
  plannedEndLabel,
  forecastLabel,
  nextKeyLabel,
  today,
  calendar,
}: MilestoneTrackerProps) {
  const { steps } = summary;
  const todayIso = today || todayISTClient();
  const weeklyOff = calendar?.weekly_off?.length ? calendar.weekly_off : [0];
  const holidaySet = useMemo(() => new Set(calendar?.holidays || []), [calendar]);

  const defaultIndex = useMemo(
    () => pickDefaultStepIndex(steps, panels, summary.currentIndex, todayIso, summary.slipDays),
    [steps, panels, summary.currentIndex, todayIso, summary.slipDays]
  );

  const [sel, setSel] = useState<number>(defaultIndex);
  const [detailsOpen, setDetailsOpen] = useState<boolean>(true);
  const [roleMode, setRoleMode] = useState<RoleMode>("user");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [showPlanGhost, setShowPlanGhost] = useState<boolean>(true);
  const [whatIfOffset, setWhatIfOffset] = useState<number>(0); // 0 = live, -999 = simulate 0d cleared, +3/+7 = extra risk
  const [mobileView, setMobileView] = useState<MobileView>("cards");
  const [hoveredStepId, setHoveredStepId] = useState<string | null>(null);

  const calScrollRef = useRef<HTMLDivElement>(null);
  const detailsRef = useRef<HTMLElement>(null);

  // Determine overall schedule range across stages + Today
  const { spanFirst, spanLast, autoZoom } = useMemo(() => {
    const dates: string[] = [];
    for (const s of steps) {
      const p = panels[s.id];
      if (!p) continue;
      if (p.plannedStart) dates.push(p.plannedStart);
      if (p.plannedEnd) {
        dates.push(p.plannedEnd);
        dates.push(addDays(p.plannedEnd, Math.max(summary.slipDays + 7, s.lateDays + 7)));
      }
      if (p.actualStart) dates.push(p.actualStart);
      if (p.actualEnd) dates.push(p.actualEnd);
    }
    if (!dates.length) {
      return { spanFirst: null as string | null, spanLast: null as string | null, autoZoom: "day" as ZoomMode };
    }
    dates.sort();
    let minD = dates[0];
    let maxD = dates[dates.length - 1];
    // Include Today when within 75 days of case dates so Today line sits directly inside the same horizon
    if (daysBetween(todayIso, minD) <= 75 && daysBetween(maxD, todayIso) <= 75) {
      if (todayIso < minD) minD = todayIso;
      if (todayIso > maxD) maxD = todayIso;
    }
    const first = addDays(minD, -3);
    const last = addDays(maxD, 5);
    const totalDays = Math.max(1, daysBetween(first, last) + 1);
    const z: ZoomMode = totalDays <= 75 ? "day" : totalDays <= 190 ? "week" : "month";
    return { spanFirst: first, spanLast: last, autoZoom: z };
  }, [steps, panels, summary.slipDays, todayIso]);

  const [zoomMode, setZoomMode] = useState<ZoomMode>(autoZoom);
  const [winAnchor, setWinAnchor] = useState<string>(() => {
    const firstP = steps[defaultIndex] ? panels[steps[defaultIndex].id] : undefined;
    return firstP?.actualStart || firstP?.plannedStart || todayIso;
  });
  const [scrollTick, setScrollTick] = useState<{ date: string; seq: number }>({
    date: todayIso,
    seq: 1,
  });

  // Reset selected step if step count changes (e.g. page navigation)
  useEffect(() => {
    setSel(defaultIndex);
    setDetailsOpen(true);
    setScrollTick((prev) => ({ date: todayIso, seq: prev.seq + 1 }));
  }, [defaultIndex, todayIso]);

  const curStep = summary.currentIndex >= 0 ? steps[summary.currentIndex] : null;
  const activeWhatIfSlip =
    whatIfOffset === -999
      ? 0
      : Math.max(0, summary.slipDays + whatIfOffset);

  const enrichedSteps: EnrichedStep[] = useMemo(() => {
    return steps.map((s, idx) => {
      const p = panels[s.id];
      const closed = s.kind === "done" || s.kind === "skipped";
      const stageOwner = p?.stageOwner || p?.primaryOwner || p?.owner || null;
      const taskOwners = uniqueTaskOwners(p);
      const checksTotal = p?.checks.length || 0;
      const checksDone = p?.checks.filter((c) => c.ok).length || 0;
      const checksPending = checksTotal - checksDone;

      const planStart = p?.plannedStart || null;
      const planEnd = p?.plannedEnd || null;

      let effectiveSlipDays = 0;
      let liveStart = p?.actualStart || planStart;
      let liveEnd = closed ? p?.actualEnd || planEnd : planEnd;
      let effectiveKind: StepKind = s.kind;

      if (s.kind === "done") {
        effectiveSlipDays = s.lateDays;
      } else if (s.kind === "skipped") {
        effectiveSlipDays = 0;
      } else if (s.isCurrent) {
        effectiveSlipDays = activeWhatIfSlip;
        if (planEnd) {
          liveEnd = addDays(planEnd, effectiveSlipDays);
        }
        if (whatIfOffset === -999) {
          effectiveKind = "done";
        } else if (effectiveSlipDays > 0 && s.kind === "todo") {
          effectiveKind = "late";
        }
      } else {
        // Downstream unclosed stages shift when current stage slips (if sequential or dependent)
        const hasPlanned = Boolean(planStart || planEnd);
        if (hasPlanned && activeWhatIfSlip > 0) {
          effectiveSlipDays = activeWhatIfSlip;
          if (planStart) liveStart = addDays(planStart, effectiveSlipDays);
          if (planEnd) liveEnd = addDays(planEnd, effectiveSlipDays);
          if (s.kind === "todo") effectiveKind = "waiting";
        } else if (whatIfOffset === -999 && hasPlanned) {
          liveStart = planStart;
          liveEnd = planEnd;
          effectiveKind = "active";
        }
      }

      const isActiveToday =
        !closed &&
        Boolean(
          (liveStart && liveEnd && todayIso >= liveStart && todayIso <= liveEnd) ||
            s.isCurrent
        );

      return {
        step: s,
        panel: p,
        index: idx,
        stageOwner,
        taskOwners,
        taskCount: p?.tasks?.length || 0,
        checksDone,
        checksTotal,
        checksPending,
        planStart,
        planEnd,
        liveStart,
        liveEnd,
        effectiveKind,
        effectiveSlipDays,
        isActiveToday,
      };
    });
  }, [steps, panels, activeWhatIfSlip, whatIfOffset, todayIso]);

  // Visible rendered calendar window (capped smoothly at 110 days in Day mode so long projects stay fast)
  const { calStart, calDays, dayWidth, totalSpanDays } = useMemo(() => {
    if (!spanFirst || !spanLast) {
      return { calStart: null as string | null, calDays: [] as CalDay[], dayWidth: 34, totalSpanDays: 0 };
    }
    const fullDays = Math.max(1, daysBetween(spanFirst, spanLast) + 1);
    let wStart = spanFirst;
    let wEnd = spanLast;
    const maxWindow = zoomMode === "day" ? 96 : zoomMode === "week" ? 180 : 365;

    if (fullDays > maxWindow) {
      const half = Math.floor(maxWindow / 2);
      let cStart = addDays(winAnchor, -Math.floor(half * 0.6));
      let cEnd = addDays(cStart, maxWindow - 1);
      if (cStart < spanFirst) {
        cStart = spanFirst;
        cEnd = addDays(cStart, maxWindow - 1);
      }
      if (cEnd > spanLast) {
        cEnd = spanLast;
        cStart = addDays(cEnd, -(maxWindow - 1));
      }
      if (cStart < spanFirst) cStart = spanFirst;
      wStart = cStart;
      wEnd = cEnd;
    }

    const len = Math.max(1, daysBetween(wStart, wEnd) + 1);
    const out: CalDay[] = [];
    for (let i = 0; i < len; i++) {
      const iso = addDays(wStart, i);
      const dow = new Date(toUtcMs(iso)).getUTCDay();
      const mIdx = Number(iso.slice(5, 7)) - 1;
      const year = iso.slice(0, 4);
      out.push({
        iso,
        idx: i,
        dayStr: iso.slice(8, 10),
        monthKey: `${year}-${iso.slice(5, 7)}`,
        monthLabel: `${FULL_MONTHS[mIdx]} ${year}`,
        dow,
        dowInit: DOW_INIT[dow],
        isOff: weeklyOff.includes(dow),
        isHoliday: holidaySet.has(iso),
        isToday: iso === todayIso,
      });
    }

    const dw = zoomMode === "day" ? 34 : zoomMode === "week" ? 16 : 9;
    return { calStart: wStart, calDays: out, dayWidth: dw, totalSpanDays: fullDays };
  }, [spanFirst, spanLast, zoomMode, winAnchor, weeklyOff, holidaySet, todayIso]);

  // Month spans inside rendered calendar window
  const monthGroups = useMemo(() => {
    const groups: { key: string; label: string; days: number }[] = [];
    for (const d of calDays) {
      const last = groups[groups.length - 1];
      if (last && last.key === d.monthKey) last.days += 1;
      else groups.push({ key: d.monthKey, label: d.monthLabel, days: 1 });
    }
    return groups;
  }, [calDays]);

  // Week spans for Week zoom
  const weekGroups = useMemo(() => {
    const groups: { label: string; days: number; hasToday: boolean }[] = [];
    let i = 0;
    while (i < calDays.length) {
      const startDay = calDays[i];
      // End on Sunday (dow === 0) or last day
      let endIdx = i;
      while (endIdx + 1 < calDays.length && calDays[endIdx].dow !== 0) {
        endIdx += 1;
      }
      const slice = calDays.slice(i, endIdx + 1);
      const endDay = slice[slice.length - 1];
      const label =
        slice.length === 1
          ? fmtShortIso(startDay.iso)
          : `${startDay.dayStr}–${fmtShortIso(endDay.iso)}`;
      groups.push({
        label,
        days: slice.length,
        hasToday: slice.some((d) => d.isToday),
      });
      i = endIdx + 1;
    }
    return groups;
  }, [calDays]);

  // Center calendar horizontal scroll whenever scrollTick changes
  useEffect(() => {
    const el = calScrollRef.current;
    if (!el || !calStart || !calDays.length) return;
    const offsetDays = daysBetween(calStart, scrollTick.date);
    if (offsetDays < 0 || offsetDays >= calDays.length) return;
    const targetPx = offsetDays * dayWidth - el.clientWidth * 0.38;
    el.scrollTo({ left: Math.max(0, targetPx), behavior: scrollTick.seq <= 2 ? "auto" : "smooth" });
  }, [scrollTick, calStart, calDays.length, dayWidth, mobileView]);

  if (!steps.length) return null;

  const selected = enrichedSteps[Math.min(sel, enrichedSteps.length - 1)];
  const activeStepItem = enrichedSteps[defaultIndex];
  const step = selected.step;
  const p = selected.panel;

  const totalChecks = enrichedSteps.reduce((a, b) => a + b.checksTotal, 0);
  const doneChecks = enrichedSteps.reduce((a, b) => a + b.checksDone, 0);
  const checksPct = totalChecks ? Math.round((doneChecks / totalChecks) * 100) : 0;
  const openTasksCount = enrichedSteps.reduce(
    (a, b) => a + (b.panel?.tasks?.filter((t) => t.status !== "Done").length || 0),
    0
  );

  const isPct = summary.total ? Math.round((summary.done / summary.total) * 100) : 0;
  const shouldPct = summary.total ? Math.round((summary.shouldBeDone / summary.total) * 100) : 0;
  const behind = shouldPct > isPct;

  const displayForecastEnd = summary.plannedEnd ? addDays(summary.plannedEnd, activeWhatIfSlip) : null;
  const downstreamShifted = enrichedSteps.filter((e) => !e.step.isCurrent && e.effectiveSlipDays > 0).length;

  const filteredSteps = enrichedSteps.filter((e) => {
    if (filterMode === "active") {
      return (
        e.step.isCurrent ||
        e.effectiveKind === "late" ||
        e.effectiveKind === "waiting" ||
        e.isActiveToday
      );
    }
    if (filterMode === "keys") return e.step.isKey;
    if (filterMode === "missing") return e.checksPending > 0;
    return true;
  });

  function scrollToDateInCalendar(dateIso: string) {
    if (spanFirst && spanLast) {
      const targetClamped =
        dateIso < spanFirst ? spanFirst : dateIso > spanLast ? spanLast : dateIso;
      setWinAnchor(targetClamped);
      setScrollTick((prev) => ({ date: targetClamped, seq: prev.seq + 1 }));
    }
  }

  function focusStage(idx: number, opts?: { openCalendar?: boolean; scrollToDetails?: boolean }) {
    const safeIdx = Math.max(0, Math.min(steps.length - 1, idx));
    setSel(safeIdx);
    setDetailsOpen(true);

    const item = enrichedSteps[safeIdx];
    const targetDate =
      item?.liveStart || item?.planStart || item?.liveEnd || item?.planEnd || todayIso;

    if (opts?.openCalendar) {
      setMobileView("calendar");
    }
    scrollToDateInCalendar(targetDate);

    if (opts?.scrollToDetails) {
      requestAnimationFrame(() => {
        detailsRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
  }

  function focusToday() {
    setSel(defaultIndex);
    setDetailsOpen(true);
    scrollToDateInCalendar(todayIso);
  }

  // Donut progress metrics (r=22, circumference ~138.2)
  const C = 138.2;
  const cDone = (summary.done / Math.max(1, summary.total)) * C;
  const cLate = (enrichedSteps.filter((e) => e.effectiveKind === "late").length / Math.max(1, summary.total)) * C;
  const cWarn =
    (enrichedSteps.filter((e) => e.effectiveKind === "waiting" || e.effectiveKind === "approval").length /
      Math.max(1, summary.total)) *
    C;

  const todayDayIdx = calDays.findIndex((d) => d.isToday);
  const todayX = todayDayIdx >= 0 ? todayDayIdx * dayWidth + dayWidth / 2 : null;
  const rowH = 58;
  const canvasW = Math.max(1, calDays.length * dayWidth);

  const filterOptions: { key: FilterMode; label: string; count: number }[] = [
    { key: "all", label: "All stages", count: enrichedSteps.length },
    {
      key: "active",
      label: "Active & delayed",
      count: enrichedSteps.filter(
        (e) => e.step.isCurrent || e.effectiveKind === "late" || e.effectiveKind === "waiting" || e.isActiveToday
      ).length,
    },
    { key: "keys", label: "Key milestones", count: enrichedSteps.filter((e) => e.step.isKey).length },
    { key: "missing", label: "Pending inputs", count: enrichedSteps.filter((e) => e.checksPending > 0).length },
  ];

  const hoveredItem = hoveredStepId
    ? enrichedSteps.find((e) => e.step.id === hoveredStepId) || null
    : null;

  return (
    <div className="space-y-4">
      {/* 1. Control Tower Header + Role Switcher */}
      <section className="rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5" aria-label="Milestone control tower">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-border">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15.5px] font-bold tracking-tight text-heading">
                {curStep
                  ? `Milestone control tower · Step ${curStep.seq} of ${summary.total}`
                  : `Milestone control tower · All ${summary.total} steps closed`}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-[12px] font-semibold tabular-nums text-primary">
                Today · {fmtFullIso(todayIso)}
              </span>
              {whatIfOffset !== 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-warning-border bg-warning-soft px-2.5 py-0.5 text-[12px] font-semibold text-warning-text">
                  Simulation preview ({whatIfOffset === -999 ? "0d cleared" : `+${whatIfOffset}d extra`})
                </span>
              )}
            </div>
            <p className="mt-1 text-[12.5px] text-muted">
              Defaulting to Today&apos;s active stage and schedule. Click any stage to center its dates on the calendar and open full stage details.
            </p>
          </div>

          {/* Role Perspective Switcher */}
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-sunken p-1" role="tablist" aria-label="Role view perspective">
            {(
              [
                { id: "user", label: "User" },
                { id: "manager", label: "Manager" },
                { id: "management", label: "Management" },
              ] as const
            ).map((r) => {
              const active = roleMode === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setRoleMode(r.id)}
                  className={`min-h-9 rounded-md px-3 py-1 text-[12.5px] font-medium transition-colors cursor-pointer sm:min-h-8 ${
                    active ? "bg-surface text-heading shadow-xs" : "text-muted hover:text-foreground"
                  }`}
                >
                  {r.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Top 4-Card Telemetry Strip */}
        <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {/* KPI 1: Radial Progress & Drift Ring */}
          <div className="flex items-center gap-3.5 rounded-xl border border-border bg-surface-hover/40 p-3.5">
            <svg width="56" height="56" viewBox="0 0 56 56" className="shrink-0" aria-hidden>
              <circle cx="28" cy="28" r="22" fill="none" stroke="var(--border-subtle)" strokeWidth="5" />
              <circle
                cx="28"
                cy="28"
                r="22"
                fill="none"
                stroke="var(--success)"
                strokeWidth="5"
                strokeDasharray={`${cDone} ${C}`}
                transform="rotate(-90 28 28)"
              />
              <circle
                cx="28"
                cy="28"
                r="22"
                fill="none"
                stroke="var(--danger)"
                strokeWidth="5"
                strokeDasharray={`${cLate} ${C}`}
                strokeDashoffset={-cDone}
                transform="rotate(-90 28 28)"
              />
              <circle
                cx="28"
                cy="28"
                r="22"
                fill="none"
                stroke="var(--warning)"
                strokeWidth="5"
                strokeDasharray={`${cWarn} ${C}`}
                strokeDashoffset={-(cDone + cLate)}
                transform="rotate(-90 28 28)"
              />
              <text
                x="28"
                y="32"
                textAnchor="middle"
                fontSize="12"
                fontWeight="700"
                fill={activeWhatIfSlip > 0 ? "var(--danger-text)" : "var(--success-text)"}
              >
                {activeWhatIfSlip > 0 ? `+${activeWhatIfSlip}d` : "0d"}
              </text>
            </svg>
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-muted">Progress &amp; drift</p>
              <p className="text-[15px] font-bold tabular-nums text-heading">
                {summary.done} of {summary.total} done ({isPct}%)
              </p>
              <p className={`text-[12px] font-medium ${activeWhatIfSlip > 0 ? "text-danger-text" : "text-success-text"}`}>
                {activeWhatIfSlip > 0
                  ? `${downstreamShifted} stage${downstreamShifted === 1 ? "" : "s"} shifted`
                  : "On baseline schedule"}
              </p>
            </div>
          </div>

          {/* KPI 2: Inputs Readiness & Tasks */}
          <div className="flex flex-col justify-between rounded-xl border border-border bg-surface-hover/40 p-3.5">
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="font-medium text-muted">Inputs &amp; tasks</span>
              <span className="font-semibold tabular-nums text-primary">{checksPct}% ready</span>
            </div>
            <p className="mt-1 text-[15px] font-bold tabular-nums text-heading">
              {totalChecks ? `${doneChecks} of ${totalChecks} checklist items` : `${openTasksCount} open tasks`}
            </p>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-sunken">
              <div
                className={`h-full rounded-full transition-all ${checksPct === 100 && totalChecks > 0 ? "bg-success" : "bg-primary"}`}
                style={{ width: `${totalChecks ? checksPct : isPct}%` }}
              />
            </div>
            <p className="mt-1.5 truncate text-[12px] text-subtle">
              {openTasksCount} open task{openTasksCount === 1 ? "" : "s"} across stages
            </p>
          </div>

          {/* KPI 3: Today's Active Stage & Owners */}
          <div className="flex flex-col justify-between rounded-xl border border-border bg-surface-hover/40 p-3.5">
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="font-medium text-muted">Today&apos;s stage</span>
              <button
                type="button"
                onClick={focusToday}
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline cursor-pointer"
              >
                <Focus className="h-3.5 w-3.5" aria-hidden /> Focus Today
              </button>
            </div>
            <p className="mt-1 truncate text-[14px] font-bold text-heading">
              {String(activeStepItem.step.seq).padStart(2, "0")}. {activeStepItem.step.name}
            </p>
            <div className="mt-1 space-y-0.5 text-[12px] text-subtle">
              <p className="truncate">
                Stage owner:{" "}
                <span className="font-semibold text-foreground">{activeStepItem.stageOwner || "Unassigned"}</span>
              </p>
              <p className="truncate">
                Task owner:{" "}
                <span className="font-medium text-foreground">
                  {activeStepItem.taskOwners.length ? activeStepItem.taskOwners.join(", ") : "No task assigned"}
                </span>
              </p>
            </div>
          </div>

          {/* KPI 4: Forecast & What-If Simulator */}
          <div className="flex flex-col justify-between rounded-xl border border-border bg-surface-hover/40 p-3.5">
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="font-medium text-muted">Target vs forecast</span>
              <span className={`font-bold tabular-nums ${activeWhatIfSlip > 0 ? "text-danger-text" : "text-success-text"}`}>
                {plannedEndLabel || "Not planned"}
                {displayForecastEnd && summary.plannedEnd && displayForecastEnd !== summary.plannedEnd
                  ? ` → ${fmtFullIso(displayForecastEnd)}`
                  : ""}
              </span>
            </div>
            <p className="mt-1 text-[12px] text-muted">What-if slip preview:</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {[
                { val: -999, label: "0d Clear" },
                { val: 0, label: "Live" },
                { val: 3, label: "+3d" },
                { val: 7, label: "+7d" },
              ].map((opt) => {
                const active = whatIfOffset === opt.val;
                return (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => setWhatIfOffset(opt.val)}
                    className={`rounded-md border px-2 py-1 text-[12px] font-medium transition-colors cursor-pointer ${
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-surface text-subtle hover:bg-surface-hover hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 3. Role Guidance Banner */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary/[0.05] px-3.5 py-2.5 text-[12.5px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-primary px-2 py-0.5 text-[12px] font-semibold text-primary-foreground">
              {roleMode === "user" ? "User priority" : roleMode === "manager" ? "Manager focus" : "Management brief"}
            </span>
            <span className="text-foreground">
              {roleMode === "user" &&
                (activeStepItem.checksPending > 0
                  ? `Step ${activeStepItem.step.seq} has ${activeStepItem.checksPending} pending input${activeStepItem.checksPending === 1 ? "" : "s"}. Review the checklist below.`
                  : `Step ${activeStepItem.step.seq} (${activeStepItem.step.name}) is your active focus today${activeStepItem.taskOwners.length ? ` · Task with ${activeStepItem.taskOwners.join(", ")}` : ""}.`)}
              {roleMode === "manager" &&
                (activeWhatIfSlip > 0
                  ? `Step ${curStep?.seq ?? activeStepItem.step.seq} is +${activeWhatIfSlip}d behind plan (with ${curStep?.ball || activeStepItem.stageOwner || "owner"}), pushing ${downstreamShifted} downstream stages.`
                  : `All stages running on planned SLA. ${summary.done} of ${summary.total} steps closed cleanly.`)}
              {roleMode === "management" &&
                `${summary.keyTotal ? `${summary.keyDone} of ${summary.keyTotal} key milestones closed` : "None marked as key milestone"}. Planned end ${plannedEndLabel || "—"}, live forecast ${displayForecastEnd ? fmtFullIso(displayForecastEnd) : forecastLabel || "—"}. Next key milestone: ${nextKeyLabel || (summary.keyTotal ? "None left" : "—")}.`}
            </span>
          </div>
          <span className="text-[12px] font-medium text-muted tabular-nums">
            Plan expects {summary.shouldBeDone} of {summary.total} done by today
          </span>
        </div>

        {/* Management Quick Strip for Key Milestones ◆ */}
        {roleMode === "management" && (
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {enrichedSteps
              .filter((e) => e.step.isKey)
              .map((k) => {
                const tone = STEP_TONE[k.effectiveKind];
                return (
                  <button
                    key={k.step.id}
                    type="button"
                    onClick={() => focusStage(k.index, { scrollToDetails: true })}
                    className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${tone.card}`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="inline-flex items-center gap-1 font-semibold text-warning-text">
                        <Diamond className="h-3 w-3 fill-current" aria-hidden /> Step {String(k.step.seq).padStart(2, "0")}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${tone.chip}`}>{k.step.state}</span>
                    </div>
                    <p className="mt-1 truncate text-[13.5px] font-bold text-heading">{k.step.name}</p>
                    <p className="mt-1 truncate text-[12px] text-subtle">
                      Stage: {k.stageOwner || "—"} {k.taskOwners.length ? `· Task: ${k.taskOwners.join(", ")}` : ""}
                    </p>
                    <p className="mt-1 text-[12px] font-medium tabular-nums text-foreground">
                      Plan {fmtShortIso(k.planEnd)} → Forecast {fmtShortIso(k.liveEnd)}
                    </p>
                  </button>
                );
              })}
          </div>
        )}

        {/* 4. Toolbar: Filters + Mobile View Toggle + Calendar Controls */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-border pt-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {filterOptions.map((f) => {
              const on = filterMode === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setFilterMode(f.key)}
                  className={`min-h-9 rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer sm:min-h-8 ${
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-surface text-subtle hover:bg-surface-hover hover:text-foreground"
                  }`}
                >
                  {f.label} ({f.count})
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mobile Cards / Calendar Switcher */}
            <div className="inline-flex items-center rounded-lg border border-border bg-sunken p-0.5 sm:hidden">
              <button
                type="button"
                onClick={() => setMobileView("cards")}
                className={`inline-flex min-h-9 items-center gap-1 rounded-md px-2.5 py-1 text-[12px] font-medium cursor-pointer ${
                  mobileView === "cards" ? "bg-surface text-heading shadow-xs" : "text-muted"
                }`}
              >
                <Layers className="h-3.5 w-3.5" aria-hidden /> Stages
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileView("calendar");
                  scrollToDateInCalendar(selected.liveStart || selected.planStart || todayIso);
                }}
                className={`inline-flex min-h-9 items-center gap-1 rounded-md px-2.5 py-1 text-[12px] font-medium cursor-pointer ${
                  mobileView === "calendar" ? "bg-surface text-heading shadow-xs" : "text-muted"
                }`}
              >
                <Calendar className="h-3.5 w-3.5" aria-hidden /> Calendar
              </button>
            </div>

            {calStart && (
              <div className={`flex-wrap items-center gap-2 ${mobileView === "calendar" ? "flex" : "hidden sm:flex"}`}>
                <button
                  type="button"
                  onClick={() => setShowPlanGhost((v) => !v)}
                  className={`min-h-9 rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer sm:min-h-8 ${
                    showPlanGhost
                      ? "border-border-active bg-selected text-heading"
                      : "border-border bg-surface text-muted hover:text-foreground"
                  }`}
                >
                  Plan baseline: {showPlanGhost ? "On" : "Off"}
                </button>

                <button
                  type="button"
                  onClick={focusToday}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 text-[12px] font-semibold text-primary hover:bg-primary/15 cursor-pointer sm:min-h-8"
                >
                  <CalendarClock className="h-3.5 w-3.5" aria-hidden /> Today
                </button>

                <div className="inline-flex items-center rounded-lg border border-border bg-sunken p-0.5" role="group" aria-label="Calendar zoom">
                  {(["day", "week", "month"] as const).map((z) => {
                    const active = zoomMode === z;
                    return (
                      <button
                        key={z}
                        type="button"
                        onClick={() => {
                          setZoomMode(z);
                          setScrollTick((prev) => ({
                            date: selected.liveStart || selected.planStart || todayIso,
                            seq: prev.seq + 1,
                          }));
                        }}
                        className={`min-h-9 rounded-md px-2.5 py-1 text-[12px] font-medium capitalize transition-colors cursor-pointer sm:min-h-7 ${
                          active ? "bg-surface text-heading shadow-xs" : "text-muted hover:text-foreground"
                        }`}
                      >
                        {z}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 5A. Mobile Stage Cards View (< 640px when mobileView === "cards") */}
        <ol className={`mt-3.5 space-y-2.5 ${mobileView === "cards" ? "sm:hidden" : "hidden"}`}>
          {filteredSteps.map((item) => {
            const on = item.index === sel;
            const tone = STEP_TONE[item.effectiveKind];
            return (
              <li key={item.step.id} className="flex items-stretch gap-2.5">
                <span className="flex flex-col items-center pt-2">
                  <span
                    className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-bold tabular-nums ${
                      item.effectiveKind === "done"
                        ? "bg-success text-primary-foreground"
                        : item.effectiveKind === "late"
                          ? "bg-danger-soft text-danger-text ring-2 ring-danger"
                          : item.isActiveToday
                            ? "bg-primary text-primary-foreground"
                            : "border border-border bg-surface text-muted"
                    }`}
                  >
                    {item.effectiveKind === "done" ? <Check className="h-3.5 w-3.5" aria-hidden /> : item.step.seq}
                  </span>
                </span>
                <div
                  className={`min-w-0 flex-1 overflow-hidden rounded-xl border transition-colors ${tone.card} ${
                    on ? "ring-2 ring-primary ring-offset-1 ring-offset-surface shadow-sm" : ""
                  }`}
                >
                  <span aria-hidden className={`block h-1 w-full ${tone.accent}`} />
                  <button
                    type="button"
                    onClick={() => focusStage(item.index, { scrollToDetails: true })}
                    aria-pressed={on}
                    className="flex min-h-11 w-full flex-col gap-1.5 px-3 py-2.5 text-left cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-semibold text-muted">
                      <span>
                        Step {String(item.step.seq).padStart(2, "0")}
                        {item.isActiveToday ? " · Today focus" : ""}
                      </span>
                      <span className={`inline-flex rounded-md px-2 py-0.5 text-[11.5px] font-semibold ${tone.chip}`}>
                        {item.step.state}
                      </span>
                    </div>
                    <p className="break-words text-[13.5px] font-bold leading-snug text-heading">{item.step.name}</p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-subtle">
                      <span>
                        Stage owner: <strong className="text-foreground">{item.stageOwner || "Unassigned"}</strong>
                      </span>
                      <span>
                        Task owner:{" "}
                        <strong className="text-foreground">
                          {item.taskOwners.length ? item.taskOwners.join(", ") : "None"}
                        </strong>
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] tabular-nums text-muted">
                      <span>
                        {item.planStart || item.planEnd
                          ? `Plan ${fmtShortIso(item.planStart)}–${fmtShortIso(item.planEnd)}`
                          : "Dates not planned"}
                      </span>
                      <span>
                        {item.checksTotal ? `${item.checksDone}/${item.checksTotal} inputs` : `${item.taskCount} task${item.taskCount === 1 ? "" : "s"}`}
                      </span>
                    </div>
                  </button>
                  {calStart && (
                    <div className="flex items-center justify-end border-t border-border/60 px-3 py-1.5">
                      <button
                        type="button"
                        onClick={() => focusStage(item.index, { openCalendar: true })}
                        className="inline-flex min-h-8 items-center gap-1 text-[12px] font-semibold text-primary hover:underline cursor-pointer"
                      >
                        <Calendar className="h-3.5 w-3.5" aria-hidden /> View on calendar
                      </button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        {/* 5B. Real Exact Continuous Calendar + Synchronized Stage List */}
        {calStart ? (
          <div className={`mt-3.5 overflow-hidden rounded-xl border border-border ${mobileView === "calendar" ? "block" : "hidden sm:block"}`}>
            {/* Window indicator for very long spans > maxWindow */}
            {totalSpanDays > calDays.length && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-sunken px-3 py-1.5 text-[12px] text-subtle">
                <span>
                  Showing exact dates{" "}
                  <strong className="text-heading">
                    {fmtFullIso(calDays[0]?.iso)} – {fmtFullIso(calDays[calDays.length - 1]?.iso)}
                  </strong>{" "}
                  (of {totalSpanDays} total days)
                </span>
                <div className="flex items-center gap-1">
                  <AppButton
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-[12px]"
                    onClick={() => setWinAnchor(addDays(calDays[0].iso, -30))}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden /> Earlier
                  </AppButton>
                  <AppButton
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-[12px]"
                    onClick={() => setWinAnchor(addDays(calDays[calDays.length - 1].iso, 30))}
                  >
                    Later <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                  </AppButton>
                </div>
              </div>
            )}

            <div ref={calScrollRef} className="overflow-x-auto bg-surface">
              <div className="relative flex w-max min-w-full flex-col">
                {/* Calendar Header Row */}
                <div className="flex border-b border-border bg-sunken/80">
                  <div className="sticky left-0 z-20 flex w-[150px] shrink-0 flex-col justify-center border-r border-border bg-sunken px-2.5 py-2 sm:w-[270px] lg:w-[340px] lg:px-3.5">
                    <span className="truncate text-[12px] font-semibold text-heading">Stage &amp; owners</span>
                    <span className="hidden text-[11.5px] text-muted sm:block">
                      Click any stage to center dates &amp; open details
                    </span>
                  </div>

                  <div className="shrink-0" style={{ width: canvasW }}>
                    {/* Month Headers */}
                    <div className="flex border-b border-border bg-sunken text-[12px] font-semibold text-heading">
                      {monthGroups.map((mg) => (
                        <div
                          key={mg.key}
                          style={{ width: mg.days * dayWidth }}
                          className="shrink-0 truncate border-r border-border px-2.5 py-1.5"
                        >
                          {mg.label}
                        </div>
                      ))}
                    </div>

                    {/* Exact Date / Week / Month Sub-headers */}
                    {zoomMode === "day" ? (
                      <div className="flex">
                        {calDays.map((d) => (
                          <div
                            key={d.iso}
                            style={{ width: dayWidth }}
                            className={`flex h-10 shrink-0 flex-col items-center justify-center border-r border-border/70 text-[11.5px] tabular-nums select-none ${
                              d.isToday
                                ? "bg-primary font-bold text-primary-foreground"
                                : d.isHoliday
                                  ? "bg-danger-soft text-danger-text"
                                  : d.isOff
                                    ? "bg-sunken text-muted"
                                    : "bg-surface text-foreground"
                            }`}
                            title={d.isHoliday ? `${fmtFullIso(d.iso)} (Holiday)` : fmtFullIso(d.iso)}
                          >
                            <span className="leading-tight font-semibold">{d.dayStr}</span>
                            <span className={`text-[10.5px] leading-tight ${d.isToday ? "text-primary-foreground/85" : "text-muted"}`}>
                              {d.dowInit}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : zoomMode === "week" ? (
                      <div className="flex">
                        {weekGroups.map((wg, wi) => (
                          <div
                            key={`${wg.label}-${wi}`}
                            style={{ width: wg.days * dayWidth }}
                            className={`flex h-10 shrink-0 items-center justify-center truncate border-r border-border px-1 text-[11.5px] font-medium tabular-nums ${
                              wg.hasToday ? "bg-primary/10 font-semibold text-primary" : "bg-surface text-subtle"
                            }`}
                          >
                            {wg.label}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="flex">
                        {monthGroups.map((mg) => (
                          <div
                            key={`sub-${mg.key}`}
                            style={{ width: mg.days * dayWidth }}
                            className="flex h-10 shrink-0 items-center justify-center truncate border-r border-border px-2 text-[11.5px] font-medium text-muted"
                          >
                            {mg.days} days
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Stage Rows Body */}
                <div className="relative">
                  {filteredSteps.length === 0 ? (
                    <div className="p-6 text-center text-[13px] text-muted">
                      No stages match this filter.{" "}
                      <button
                        type="button"
                        onClick={() => setFilterMode("all")}
                        className="font-semibold text-primary underline cursor-pointer"
                      >
                        Show all {steps.length} stages
                      </button>
                    </div>
                  ) : (
                    filteredSteps.map((item) => {
                      const on = item.index === sel;
                      const tone = STEP_TONE[item.effectiveKind];

                      const planStartIdx = item.planStart ? daysBetween(calStart, item.planStart) : null;
                      const planEndIdx = item.planEnd ? daysBetween(calStart, item.planEnd) : planStartIdx;
                      const liveStartIdx = item.liveStart ? daysBetween(calStart, item.liveStart) : planStartIdx;
                      const liveEndIdx = item.liveEnd ? daysBetween(calStart, item.liveEnd) : liveStartIdx;

                      const hasLiveBar = liveStartIdx !== null && liveEndIdx !== null;
                      const clampedStart = hasLiveBar ? Math.max(0, Math.min(calDays.length - 1, liveStartIdx)) : 0;
                      const clampedEnd = hasLiveBar ? Math.max(clampedStart, Math.min(calDays.length - 1, liveEndIdx)) : 0;
                      const barLeft = clampedStart * dayWidth + 2;
                      const barWidth = Math.max(18, (clampedEnd - clampedStart + 1) * dayWidth - 4);

                      const hasPlanBar = showPlanGhost && planStartIdx !== null && planEndIdx !== null;
                      const pStartC = hasPlanBar ? Math.max(0, Math.min(calDays.length - 1, planStartIdx)) : 0;
                      const pEndC = hasPlanBar ? Math.max(pStartC, Math.min(calDays.length - 1, planEndIdx)) : 0;
                      const ghostLeft = pStartC * dayWidth + 2;
                      const ghostWidth = Math.max(12, (pEndC - pStartC + 1) * dayWidth - 4);

                      return (
                        <div
                          key={item.step.id}
                          style={{ height: rowH }}
                          className={`flex border-b border-border/70 transition-colors ${
                            on ? "bg-selected/60" : "hover:bg-surface-hover/50"
                          }`}
                        >
                          {/* Sticky Left Stage + Stage Owner + Task Owner Cell */}
                          <button
                            type="button"
                            onClick={() => focusStage(item.index, { scrollToDetails: false })}
                            aria-pressed={on}
                            className={`sticky left-0 z-10 flex w-[150px] shrink-0 items-center justify-between gap-2 border-r border-border px-2.5 text-left cursor-pointer sm:w-[270px] lg:w-[340px] lg:px-3.5 ${
                              on ? "bg-selected" : "bg-surface"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 text-[12.5px]">
                                <span className={`h-2 w-2 shrink-0 rounded-full ${tone.dot}`} />
                                <span className={`truncate ${on ? "font-bold text-heading" : "font-semibold text-foreground"}`}>
                                  {String(item.step.seq).padStart(2, "0")}. {item.step.name}
                                </span>
                                {item.step.isKey && (
                                  <Diamond className="h-3 w-3 shrink-0 fill-current text-warning-text" aria-label="Key milestone" />
                                )}
                              </div>
                              <div className="mt-0.5 flex flex-col gap-0.5 pl-3.5 text-[11px] leading-tight text-subtle">
                                <span className="inline-flex min-w-0 items-center gap-1">
                                  {item.stageOwner && (
                                    <span className="hidden h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[9px] font-bold text-primary sm:inline-flex">
                                      {initialsOf(item.stageOwner)}
                                    </span>
                                  )}
                                  <span className="truncate">
                                    Stage: <strong className="font-medium text-foreground">{item.stageOwner || "—"}</strong>
                                  </span>
                                </span>
                                <span className="hidden truncate sm:block">
                                  Task:{" "}
                                  <strong className="font-medium text-foreground">
                                    {item.taskOwners.length ? item.taskOwners.join(", ") : "None"}
                                  </strong>
                                </span>
                              </div>
                            </div>

                            <span className={`hidden shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold lg:inline-flex ${tone.chip}`}>
                              {item.step.state}
                            </span>
                          </button>

                          {/* Calendar Date Track for this Stage */}
                          <div
                            className="relative shrink-0"
                            style={{ width: canvasW }}
                            onMouseEnter={() => setHoveredStepId(item.step.id)}
                            onMouseLeave={() => setHoveredStepId(null)}
                          >
                            {/* Faint day grid background */}
                            <div className="pointer-events-none absolute inset-0 flex" aria-hidden>
                              {calDays.map((d) => (
                                <div
                                  key={`${item.step.id}-${d.iso}`}
                                  style={{ width: dayWidth }}
                                  className={`h-full shrink-0 ${
                                    zoomMode === "day" || d.dow === 0 || d.dayStr === "01"
                                      ? "border-r border-border/50"
                                      : ""
                                  } ${
                                    d.isToday
                                      ? "bg-primary/[0.06]"
                                      : d.isOff && zoomMode === "day"
                                        ? "bg-sunken/70"
                                        : ""
                                  }`}
                                />
                              ))}
                            </div>

                            {/* Today vertical marker cutting through row */}
                            {todayX !== null && (
                              <span
                                aria-hidden
                                style={{ left: todayX }}
                                className="pointer-events-none absolute top-0 bottom-0 z-[2] w-0.5 bg-primary/80"
                              />
                            )}

                            {/* Planned Baseline Ghost Bar */}
                            {hasPlanBar && (
                              <div
                                style={{ left: ghostLeft, width: ghostWidth, top: 10, height: 6 }}
                                className="pointer-events-none absolute z-[3] rounded-full border border-border-active bg-sunken"
                                title={`Plan: ${fmtShortIso(item.planStart)} – ${fmtShortIso(item.planEnd)}`}
                              />
                            )}

                            {/* Live / Forecast Interactive Stage Bar */}
                            {hasLiveBar ? (
                              <button
                                type="button"
                                onClick={() => focusStage(item.index, { scrollToDetails: false })}
                                style={{
                                  left: barLeft,
                                  width: barWidth,
                                  top: showPlanGhost ? 23 : 17,
                                  height: 24,
                                }}
                                className={`absolute z-[4] flex items-center justify-between gap-1 overflow-hidden rounded-md px-2 text-[11.5px] font-semibold shadow-xs transition-shadow cursor-pointer ${tone.bar} ${
                                  on ? "ring-2 ring-heading ring-offset-1 ring-offset-surface" : "hover:shadow-sm"
                                }`}
                              >
                                <span className="truncate">
                                  {item.step.isKey ? "◆ " : ""}
                                  {barWidth >= 110
                                    ? `${fmtShortIso(item.liveStart)}–${fmtShortIso(item.liveEnd)}`
                                    : barWidth >= 48
                                      ? fmtShortIso(item.liveEnd)
                                      : String(item.step.seq).padStart(2, "0")}
                                </span>
                                {item.effectiveSlipDays > 0 && barWidth >= 56 && (
                                  <span
                                    className="ml-auto shrink-0 rounded-sm px-1.5 py-0.5 tabular-nums"
                                    style={{
                                      backgroundImage:
                                        "repeating-linear-gradient(135deg, color-mix(in srgb, var(--bg-surface) 22%, transparent) 0 4px, transparent 4px 8px)",
                                    }}
                                  >
                                    +{item.effectiveSlipDays}d
                                  </span>
                                )}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => focusStage(item.index, { scrollToDetails: false })}
                                className="absolute left-3 top-4 z-[4] rounded-md border border-border bg-sunken px-2.5 py-1 text-[11.5px] font-medium text-muted hover:text-foreground cursor-pointer"
                              >
                                Dates not planned yet · click for details
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            {/* Footer Legend + Compact Hover Readout Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-sunken/60 px-3.5 py-2 text-[12px] text-subtle">
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-success" /> Done
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-primary" /> Current
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-warning" /> With authority / shifted
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-danger" /> Delayed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-0.5 bg-primary" /> Today ({fmtShortIso(todayIso)})
                </span>
                <span className="inline-flex items-center gap-1 text-warning-text">
                  <Diamond className="h-3 w-3 fill-current" aria-hidden /> Key milestone
                </span>
              </div>

              {hoveredItem ? (
                <div className="font-medium text-heading tabular-nums">
                  {String(hoveredItem.step.seq).padStart(2, "0")}. {hoveredItem.step.name} · Stage:{" "}
                  {hoveredItem.stageOwner || "—"}
                  {hoveredItem.taskOwners.length ? ` · Task: ${hoveredItem.taskOwners.join(", ")}` : ""} ·{" "}
                  {fmtShortIso(hoveredItem.liveStart)}–{fmtShortIso(hoveredItem.liveEnd)}
                </div>
              ) : (
                <span className="text-muted">Click any stage row or bar to open details below</span>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-3.5 rounded-xl border border-border bg-sunken/50 p-4 text-[13px] text-muted">
            No planned dates are set on stages yet. Click any stage below to view or edit its details and owners.
          </div>
        )}
      </section>

      {/* 6. Opened Stage Details Panel (Defaults to Today's stage; updates on any stage click) */}
      <section
        ref={detailsRef}
        className={`rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5 ${STEP_TONE[selected.effectiveKind].inspectorBorder}`}
        aria-label="Selected stage details"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
              <span className="font-semibold text-heading">
                Stage {String(step.seq).padStart(2, "0")} of {summary.total}
              </span>
              {selected.isActiveToday && (
                <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 font-semibold text-primary">
                  Today&apos;s active stage
                </span>
              )}
              {step.isKey && (
                <span className="inline-flex items-center gap-1 rounded-full border border-warning-border bg-warning-soft px-2 py-0.5 font-semibold text-warning-text">
                  <Diamond className="h-3 w-3 fill-current" aria-hidden /> Key milestone
                </span>
              )}
              {p.authority && <span>· {p.authority}</span>}
            </div>
            <h3 className="mt-1 text-[17.5px] font-bold leading-snug text-heading">{step.name}</h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center rounded-md px-3 py-1 text-[12px] font-semibold ${STEP_TONE[selected.effectiveKind].chip}`}>
              {step.state}
            </span>
            <button
              type="button"
              onClick={() => setDetailsOpen((o) => !o)}
              className="inline-flex min-h-9 items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-[12px] font-medium text-subtle hover:bg-surface-hover hover:text-foreground cursor-pointer sm:min-h-8"
              aria-expanded={detailsOpen}
            >
              {detailsOpen ? (
                <>
                  Hide details <ChevronUp className="h-3.5 w-3.5" aria-hidden />
                </>
              ) : (
                <>
                  Show details <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                </>
              )}
            </button>
          </div>
        </div>

        {detailsOpen && (
          <div className="mt-4 space-y-4">
            {/* 4-Column Ownership & Schedule Grid */}
            <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-border bg-surface-hover/50 px-3 py-2.5">
                <dt className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
                  <UserCheck className="h-3.5 w-3.5" aria-hidden /> Stage owner
                </dt>
                <dd className="mt-1 flex items-center gap-2 text-[13.5px] font-bold text-heading">
                  {selected.stageOwner ? (
                    <>
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary">
                        {initialsOf(selected.stageOwner)}
                      </span>
                      <span className="truncate">{selected.stageOwner}</span>
                    </>
                  ) : (
                    <span className="text-muted">Not assigned</span>
                  )}
                </dd>
                {p.responsibleParty && (
                  <p className="mt-0.5 truncate text-[11.5px] text-subtle">Party: {p.responsibleParty}</p>
                )}
              </div>

              <div className="rounded-lg border border-border bg-surface-hover/50 px-3 py-2.5">
                <dt className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
                  <Users className="h-3.5 w-3.5" aria-hidden /> Task owner{selected.taskOwners.length > 1 ? "s" : ""}
                </dt>
                <dd className="mt-1 text-[13.5px] font-bold text-heading">
                  {selected.taskOwners.length ? selected.taskOwners.join(", ") : "No task owner"}
                </dd>
                <p className="mt-0.5 text-[11.5px] text-subtle">
                  {selected.taskCount
                    ? `${selected.taskCount} linked task${selected.taskCount === 1 ? "" : "s"}`
                    : "No linked task yet"}
                </p>
              </div>

              <div className="rounded-lg border border-border bg-surface-hover/50 px-3 py-2.5">
                <dt className="text-[12px] font-medium text-muted">Planned window</dt>
                <dd className="mt-1 text-[13.5px] font-bold tabular-nums text-heading">{p.plan}</dd>
                <p className="mt-0.5 text-[11.5px] text-subtle tabular-nums">
                  {step.planDays !== null ? `${step.usedDays ?? 0} of ${step.planDays} planned days` : "Duration not set"}
                </p>
              </div>

              <div className="rounded-lg border border-border bg-surface-hover/50 px-3 py-2.5">
                <dt className="text-[12px] font-medium text-muted">Actual or forecast</dt>
                <dd
                  className={`mt-1 text-[13.5px] font-bold tabular-nums ${
                    p.actualLate || selected.effectiveSlipDays > 0 ? "text-danger-text" : "text-heading"
                  }`}
                >
                  {selected.liveEnd && selected.effectiveSlipDays > 0
                    ? `${fmtFullIso(selected.liveEnd)} (+${selected.effectiveSlipDays}d)`
                    : p.actual}
                </dd>
                <p className="mt-0.5 text-[11.5px] text-subtle">
                  {step.ball === "Closed"
                    ? "Step closed"
                    : `With ${step.ball}${p.since ? ` since ${p.since}` : ""}`}
                </p>
              </div>
            </dl>

            {/* Two-column Body: Linked Tasks & Owners | Required Inputs & Actions */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Linked Tasks */}
              <div className="rounded-xl border border-border bg-surface-hover/30 p-3.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
                  <span className="text-[13px] font-bold text-heading">
                    Linked stage tasks ({selected.taskCount})
                  </span>
                  {p.taskHref && (
                    <Link
                      href={p.taskHref}
                      className="inline-flex items-center gap-1 text-[12px] font-semibold text-primary hover:underline"
                    >
                      Open primary task <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  )}
                </div>

                {p.tasks && p.tasks.length > 0 ? (
                  <ul className="divide-y divide-border">
                    {p.tasks.map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-2.5 py-2.5">
                        <div className="min-w-0">
                          <Link
                            href={`/liaison/tasks/${t.id}`}
                            className="block truncate text-[13px] font-semibold text-heading hover:text-primary hover:underline"
                          >
                            T-{t.taskNo} · {t.title}
                          </Link>
                          <p className="mt-0.5 truncate text-[12px] text-subtle">
                            Task owner: <strong className="text-foreground">{t.ownerName || "Unassigned"}</strong>
                            {t.dueDate ? ` · Due ${t.dueDate}` : ""}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-md border px-2 py-0.5 text-[11.5px] font-semibold ${
                            t.status === "Done"
                              ? "border-success-border bg-success-soft text-success-text"
                              : "border-border bg-sunken text-foreground"
                          }`}
                        >
                          {t.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="py-3 text-[12.5px] text-muted">
                    No tasks linked to this stage yet. Jump to stage actions below to assign or add a task.
                  </p>
                )}
              </div>

              {/* Required Inputs / Exit Checklist */}
              <div className="rounded-xl border border-border bg-surface-hover/30 p-3.5 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-heading">
                      <ListChecks className="h-4 w-4 text-primary" aria-hidden />
                      Required inputs &amp; exit checklist
                    </span>
                    <span className="text-[12px] font-medium tabular-nums text-muted">
                      {selected.checksDone} of {selected.checksTotal} ready
                    </span>
                  </div>

                  {p.checks.length > 0 ? (
                    <ul className="divide-y divide-border">
                      {p.checks.map((c, i) => (
                        <li key={i} className="flex min-h-9 items-center gap-2.5 py-1.5 text-[12.5px]">
                          <span
                            className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded ${
                              c.ok ? "bg-success text-primary-foreground" : "ring-2 ring-inset ring-border"
                            }`}
                          >
                            {c.ok && <Check className="h-3.5 w-3.5" aria-hidden />}
                          </span>
                          <span className={c.ok ? "text-subtle line-through" : "text-foreground"}>{c.label}</span>
                          <span className="ml-auto shrink-0 text-[11.5px] text-muted">{c.kind}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="py-3 text-[12.5px] text-muted">
                      No documents, letters, payments or visits linked to this stage yet.
                    </p>
                  )}

                  {step.waitsOn.length > 0 && (
                    <p className="mt-2 text-[12px] font-medium text-warning-text">
                      Waiting on earlier stage{step.waitsOn.length > 1 ? "s" : ""}: {step.waitsOn.join(", ")}
                    </p>
                  )}
                  {p.remarks && <p className="mt-2 text-[12px] text-subtle">Note: {p.remarks}</p>}
                </div>

                {/* Pace note + Stage Actions Link */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                  <p className={`text-[12px] font-medium ${behind ? "text-danger-text" : "text-success-text"}`}>
                    Overall pace: {summary.done}/{summary.total} done ({summary.shouldBeDone} expected by today)
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {p.reviewHref && (
                      <Link
                        href={p.reviewHref}
                        className="inline-flex min-h-9 items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-[12.5px] font-semibold text-primary-foreground hover:bg-primary-hover sm:min-h-8"
                      >
                        Review &amp; approve <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        document
                          .getElementById(`liaison-stage-${step.id}`)
                          ?.scrollIntoView({ behavior: "smooth", block: "center" })
                      }
                      className="inline-flex min-h-9 items-center gap-1 rounded-md border border-border bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-foreground hover:bg-surface-hover cursor-pointer sm:min-h-8"
                    >
                      Jump to stage actions <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
