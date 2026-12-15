"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Calendar,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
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
  status?: string;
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

type SectionTab = "details" | "calendar" | "progress" | "owners";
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

function taskStatusClass(status: string): string {
  if (/done|closed|complete/i.test(status)) return "border-success-border bg-success-soft text-success-text";
  if (/in progress|active|working/i.test(status)) return "border-primary/30 bg-primary/10 text-primary";
  if (/wait|hold|pending|review/i.test(status)) return "border-warning-border bg-warning-soft text-warning-text";
  if (/late|overdue|reject|block/i.test(status)) return "border-danger-border bg-danger-soft text-danger-text";
  return "border-info-border bg-info-soft text-info-text";
}

function inputStatusClass(status: string, ok: boolean): string {
  if (ok || /accepted|submitted|collected|paid|logged|ready|done/i.test(status)) {
    return "border-success-border bg-success-soft text-success-text";
  }
  if (/reject|overdue|fail/i.test(status)) {
    return "border-danger-border bg-danger-soft text-danger-text";
  }
  return "border-warning-border bg-warning-soft text-warning-text";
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
  const [activeSection, setActiveSection] = useState<SectionTab>("details");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [showPlanGhost, setShowPlanGhost] = useState<boolean>(true);
  const [whatIfOffset, setWhatIfOffset] = useState<number>(0); // 0 = live, -999 = simulate 0d cleared, +3/+7 = extra risk
  const [mobileView, setMobileView] = useState<MobileView>("cards");
  const [hoveredStepId, setHoveredStepId] = useState<string | null>(null);

  const calScrollRef = useRef<HTMLDivElement>(null);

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

  // Center calendar horizontal scroll whenever scrollTick or calendar tab opens
  useEffect(() => {
    if (activeSection !== "calendar") return;
    const el = calScrollRef.current;
    if (!el || !calStart || !calDays.length) return;
    const offsetDays = daysBetween(calStart, scrollTick.date);
    if (offsetDays < 0 || offsetDays >= calDays.length) return;
    const targetPx = offsetDays * dayWidth - el.clientWidth * 0.38;
    el.scrollTo({ left: Math.max(0, targetPx), behavior: scrollTick.seq <= 2 ? "auto" : "smooth" });
  }, [scrollTick, calStart, calDays.length, dayWidth, mobileView, activeSection]);

  if (!steps.length) return null;

  const selected = enrichedSteps[Math.min(sel, enrichedSteps.length - 1)];
  const activeStepItem = enrichedSteps[defaultIndex];
  const hasOpenStage = enrichedSteps.some((e) => e.step.kind !== "done" && e.step.kind !== "skipped");
  const currentStageId = hasOpenStage ? activeStepItem.step.id : null;
  const step = selected.step;
  const p = selected.panel;

  const totalChecks = enrichedSteps.reduce((a, b) => a + b.checksTotal, 0);
  const doneChecks = enrichedSteps.reduce((a, b) => a + b.checksDone, 0);
  const pendingChecksCount = Math.max(0, totalChecks - doneChecks);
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

  function focusStage(idx: number) {
    const safeIdx = Math.max(0, Math.min(steps.length - 1, idx));
    setSel(safeIdx);
    const item = enrichedSteps[safeIdx];
    const targetDate =
      item?.liveStart || item?.planStart || item?.liveEnd || item?.planEnd || todayIso;
    scrollToDateInCalendar(targetDate);
  }

  function openStageInDetails(idx: number) {
    const safeIdx = Math.max(0, Math.min(steps.length - 1, idx));
    setSel(safeIdx);
    setActiveSection("details");
  }

  function openStageOnCalendar(idx: number) {
    const safeIdx = Math.max(0, Math.min(steps.length - 1, idx));
    setSel(safeIdx);
    setActiveSection("calendar");
    setMobileView("calendar");
    const item = enrichedSteps[safeIdx];
    const targetDate =
      item?.liveStart || item?.planStart || item?.liveEnd || item?.planEnd || todayIso;
    scrollToDateInCalendar(targetDate);
  }

  function focusToday() {
    setSel(defaultIndex);
    scrollToDateInCalendar(todayIso);
  }

  // Group stage & task workload by person for Section 4
  const ownerSummary = (() => {
    const map = new Map<
      string,
      {
        name: string;
        stageCount: number;
        taskCount: number;
        openCount: number;
        delayedCount: number;
        firstStageIndex: number;
        hasCurrentToday: boolean;
      }
    >();
    const ensure = (name: string, stageIdx: number) => {
      let rec = map.get(name);
      if (!rec) {
        rec = {
          name,
          stageCount: 0,
          taskCount: 0,
          openCount: 0,
          delayedCount: 0,
          firstStageIndex: stageIdx,
          hasCurrentToday: false,
        };
        map.set(name, rec);
      }
      return rec;
    };
    for (const item of enrichedSteps) {
      const closed = item.step.kind === "done" || item.step.kind === "skipped";
      const isCurrent = item.step.id === currentStageId;
      if (item.stageOwner) {
        const rec = ensure(item.stageOwner, item.index);
        rec.stageCount += 1;
        if (!closed) rec.openCount += 1;
        if (item.effectiveKind === "late") rec.delayedCount += 1;
        if (isCurrent) rec.hasCurrentToday = true;
      }
      for (const taskOwner of item.taskOwners) {
        const rec = ensure(taskOwner, item.index);
        rec.taskCount += 1;
        if (!closed && taskOwner !== item.stageOwner) rec.openCount += 1;
        if (isCurrent) rec.hasCurrentToday = true;
      }
    }
    return Array.from(map.values());
  })();

  const pendingInputsList = (() => {
    const out: {
      key: string;
      label: string;
      kind: string;
      inputStatus: string;
      stageSeq: number;
      stageName: string;
      stageOwner: string | null;
      stageState: string;
      effectiveKind: StepKind;
      stageIndex: number;
      isCurrentToday: boolean;
    }[] = [];
    for (const item of enrichedSteps) {
      const checks = item.panel?.checks || [];
      checks.forEach((chk, cIdx) => {
        if (!chk.ok) {
          out.push({
            key: `${item.step.id}-${cIdx}`,
            label: chk.label,
            kind: chk.kind,
            inputStatus: chk.status || "Pending",
            stageSeq: item.step.seq,
            stageName: item.step.name,
            stageOwner: item.stageOwner,
            stageState: item.step.state,
            effectiveKind: item.effectiveKind,
            stageIndex: item.index,
            isCurrentToday: Boolean(currentStageId && item.step.id === currentStageId),
          });
        }
      });
    }
    return out;
  })();

  const unclosedImpactSteps = enrichedSteps.filter(
    (e) => e.step.kind !== "done" && e.step.kind !== "skipped"
  );
  const keyMilestoneSteps = enrichedSteps.filter((e) => e.step.isKey);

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

  const filterButtonsRow = (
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
  );

  const selectedIsCurrentToday = Boolean(currentStageId && selected.step.id === currentStageId);
  const simOptions = [
    { val: -999, label: "0d Clear" },
    { val: 0, label: "Live" },
    { val: 3, label: "+3d" },
    { val: 7, label: "+7d" },
  ];

  const sectionTabs: { id: SectionTab; label: string; badge?: string; badgeTone?: string }[] = [
    { id: "details", label: "Today & Stage Details" },
    { id: "calendar", label: "Calendar Timeline" },
    {
      id: "progress",
      label: "Progress & Delays",
      badge: activeWhatIfSlip > 0 ? `+${activeWhatIfSlip}d` : "0d",
      badgeTone: activeWhatIfSlip > 0 ? "bg-danger-soft text-danger-text" : "bg-success-soft text-success-text",
    },
    {
      id: "owners",
      label: "Owners & Inputs",
      badge: pendingChecksCount > 0 ? String(pendingChecksCount) : undefined,
      badgeTone: "bg-warning-soft text-warning-text",
    },
  ];

  return (
    <section
      className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm"
      aria-label="Milestone control tower"
    >
      {/* Always-Visible Compact Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15.5px] font-bold tracking-tight text-heading">
              {curStep
                ? `Milestone tracker · Step ${curStep.seq} of ${summary.total}`
                : `Milestone tracker · All ${summary.total} steps closed`}
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-[12px] font-semibold tabular-nums text-primary">
              Today · {fmtFullIso(todayIso)}
            </span>
            {whatIfOffset !== 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-warning-border bg-warning-soft px-2.5 py-0.5 text-[12px] font-semibold text-warning-text">
                Simulation ({whatIfOffset === -999 ? "0d cleared" : `+${whatIfOffset}d`})
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasOpenStage ? (
            <button
              type="button"
              onClick={() => openStageInDetails(defaultIndex)}
              title={`Jump to Today's current stage: Step ${String(activeStepItem.step.seq).padStart(2, "0")} — ${activeStepItem.step.name} (${activeStepItem.step.state})`}
              className="inline-flex min-h-9 max-w-[360px] flex-wrap items-center gap-1.5 rounded-lg border border-primary/35 bg-primary/10 px-2.5 py-1 text-left text-[12px] font-semibold text-primary hover:bg-primary/15 cursor-pointer sm:min-h-8 sm:max-w-[460px]"
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${STEP_TONE[activeStepItem.effectiveKind].dot}`} aria-hidden />
              <span className="min-w-0 truncate">
                Today&apos;s stage: Step {String(activeStepItem.step.seq).padStart(2, "0")} · {activeStepItem.step.name}
              </span>
              <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold ${STEP_TONE[activeStepItem.effectiveKind].chip}`}>
                {activeStepItem.step.state}
              </span>
            </button>
          ) : (
            <span className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-success-border bg-success-soft px-2.5 py-1 text-[12px] font-semibold text-success-text">
              <Check className="h-3.5 w-3.5" aria-hidden />
              All stages closed · Done
            </span>
          )}

          <span className="inline-flex min-h-8 items-center rounded-lg border border-border bg-sunken px-2.5 py-1 text-[12px] font-medium tabular-nums text-foreground">
            <strong className="mr-1 text-heading">{summary.done} of {summary.total}</strong> done ({isPct}%)
          </span>

          <span
            className={`inline-flex min-h-8 items-center rounded-lg border px-2.5 py-1 text-[12px] font-medium tabular-nums ${
              activeWhatIfSlip > 0
                ? "border-danger-border bg-danger-soft text-danger-text"
                : "border-border bg-sunken text-foreground"
            }`}
          >
            <strong className="mr-1">{activeWhatIfSlip > 0 ? `+${activeWhatIfSlip}d behind` : "On schedule"}</strong>
            · {displayForecastEnd ? fmtFullIso(displayForecastEnd) : forecastLabel || plannedEndLabel || "Not planned"}
          </span>
        </div>
      </div>

      {/* 4 Section Tabs */}
      <div
        role="tablist"
        aria-label="Milestone tracker sections"
        className="grid grid-cols-2 gap-1.5 border-b border-border bg-sunken/40 p-2 sm:flex sm:flex-wrap sm:gap-1 sm:bg-surface sm:px-4 sm:py-0"
      >
        {sectionTabs.map((t) => {
          const active = activeSection === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setActiveSection(t.id);
                if (t.id === "calendar") scrollToDateInCalendar(selected.liveStart || selected.planStart || todayIso);
              }}
              className={`inline-flex min-h-10 items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer sm:min-h-11 sm:justify-center sm:rounded-none sm:border-0 sm:border-b-2 sm:bg-transparent sm:px-3 sm:py-2.5 sm:text-[13px] ${
                active
                  ? "border-primary/35 bg-primary/10 text-primary sm:border-primary"
                  : "border-border bg-surface text-muted hover:text-foreground sm:border-transparent"
              }`}
            >
              <span className="truncate">{t.label}</span>
              {t.badge && (
                <span className={`inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${t.badgeTone || ""}`}>
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Section Panel Content */}
      <div className="bg-sunken/30 p-3 sm:p-4">
        {/* SECTION 1: TODAY & STAGE DETAILS */}
        {activeSection === "details" && (
          <div className="grid gap-4 lg:grid-cols-[310px_minmax(0,1fr)] lg:items-start">
            {/* Left Stage Rail */}
            <aside className="overflow-hidden rounded-xl border border-border bg-surface" aria-label="Stages list">
              <div className="space-y-2.5 border-b border-border bg-sunken/30 p-2.5">
                {filterButtonsRow}

                {/* Mobile quick selector (< lg) */}
                <div className="space-y-2 lg:hidden">
                  <select
                    aria-label="Choose stage"
                    value={selected.step.id}
                    onChange={(e) => {
                      const idx = enrichedSteps.findIndex((item) => item.step.id === e.target.value);
                      if (idx >= 0) openStageInDetails(idx);
                    }}
                    className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-[16px] font-medium text-heading sm:h-9 sm:text-[13.5px]"
                  >
                    {(filteredSteps.length ? filteredSteps : enrichedSteps).map((item) => {
                      const isCur = Boolean(currentStageId && item.step.id === currentStageId);
                      return (
                        <option key={item.step.id} value={item.step.id}>
                          {isCur ? "★ Today — " : ""}
                          Step {String(item.step.seq).padStart(2, "0")}. {item.step.name} [{item.step.state}] ({item.stageOwner || "Unassigned"})
                        </option>
                      );
                    })}
                  </select>
                  {hasOpenStage && !selectedIsCurrentToday && (
                    <button
                      type="button"
                      onClick={() => openStageInDetails(defaultIndex)}
                      className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-primary/35 bg-primary/10 px-3 py-1.5 text-[12.5px] font-semibold text-primary cursor-pointer"
                    >
                      <Focus className="h-3.5 w-3.5" aria-hidden />
                      Jump to Today&apos;s stage (Step {String(activeStepItem.step.seq).padStart(2, "0")} · {activeStepItem.step.state})
                    </button>
                  )}
                </div>
              </div>

              {/* Desktop clickable stage list */}
              {filteredSteps.length === 0 ? (
                <div className="hidden p-4 text-center text-[13px] text-muted lg:block">
                  No stages match this filter.{" "}
                  <button
                    type="button"
                    onClick={() => setFilterMode("all")}
                    className="font-semibold text-primary underline cursor-pointer"
                  >
                    Show all {steps.length}
                  </button>
                </div>
              ) : (
                <ul className="hidden max-h-[560px] divide-y divide-border overflow-y-auto lg:block">
                  {filteredSteps.map((item) => {
                    const isCur = Boolean(currentStageId && item.step.id === currentStageId);
                    const isSel = item.index === sel;
                    const tone = STEP_TONE[item.effectiveKind];
                    return (
                      <li key={item.step.id}>
                        <button
                          type="button"
                          onClick={() => openStageInDetails(item.index)}
                          aria-pressed={isSel}
                          className={`flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors cursor-pointer ${
                            isCur
                              ? `border-l-4 border-l-primary bg-primary/[0.08] hover:bg-primary/[0.12] ${
                                  isSel ? "ring-1 ring-inset ring-primary/35" : ""
                                }`
                              : isSel
                                ? "border-l-4 border-l-border-active bg-selected"
                                : "hover:bg-surface-hover"
                          }`}
                        >
                          <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${tone.dot} ${isCur ? "ring-2 ring-primary/30" : ""}`} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11.5px] tabular-nums text-muted">
                              <span className={isCur ? "font-bold text-primary" : "font-medium"}>
                                Step {String(item.step.seq).padStart(2, "0")}
                                {item.step.isKey ? " · ◆" : ""}
                              </span>
                              {isCur ? (
                                <span className="inline-flex items-center rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                                  Today · Current
                                </span>
                              ) : (
                                <span>{fmtShortIso(item.liveEnd || item.planEnd)}</span>
                              )}
                            </div>
                            <p className={`mt-0.5 line-clamp-2 text-[13px] leading-snug ${isCur ? "font-bold text-heading" : "font-semibold text-foreground"}`}>
                              {item.step.name}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[11.5px]">
                              <span className="truncate text-subtle">{item.stageOwner || "Unassigned"}</span>
                              <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold ${tone.chip}`}>
                                {item.step.state}
                              </span>
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </aside>

            {/* Right Stage Inspector */}
            <div
              className={`min-w-0 overflow-hidden rounded-xl border bg-surface shadow-xs ${
                selectedIsCurrentToday ? "border-primary/45 ring-1 ring-primary/20" : "border-border"
              }`}
              aria-label="Selected stage details"
            >
              {/* Top Spotlight Banner */}
              {selectedIsCurrentToday ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/25 bg-primary/[0.08] px-4 py-2 text-[12px] font-semibold text-primary">
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${STEP_TONE[selected.effectiveKind].dot}`} aria-hidden />
                    <span>Today&apos;s current stage · {fmtFullIso(todayIso)}</span>
                    <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${STEP_TONE[selected.effectiveKind].chip}`}>
                      {step.state}
                    </span>
                  </span>
                  <span className="text-foreground">Stage owner: {selected.stageOwner || "Unassigned"}</span>
                </div>
              ) : !hasOpenStage ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-success-border bg-success-soft/50 px-4 py-2 text-[12px] font-semibold text-success-text">
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <Check className="h-3.5 w-3.5" aria-hidden />
                    <span>All stages completed</span>
                    <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${STEP_TONE[selected.effectiveKind].chip}`}>
                      {step.state}
                    </span>
                  </span>
                  <span className="text-foreground">Stage owner: {selected.stageOwner || "Unassigned"}</span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-sunken/50 px-4 py-2 text-[12px] text-subtle">
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <span>
                      Viewing Stage {String(step.seq).padStart(2, "0")} of {summary.total}
                    </span>
                    <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${STEP_TONE[selected.effectiveKind].chip}`}>
                      {step.state}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => openStageInDetails(defaultIndex)}
                    className="inline-flex items-center gap-1 font-semibold text-primary hover:underline cursor-pointer"
                  >
                    Back to Today&apos;s stage (Step {String(activeStepItem.step.seq).padStart(2, "0")} · {activeStepItem.step.state})
                  </button>
                </div>
              )}

              <div className="space-y-4 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
                      <span className="font-semibold tabular-nums text-heading">
                        Stage {String(step.seq).padStart(2, "0")} of {summary.total}
                      </span>
                      {selectedIsCurrentToday && (
                        <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                          Today · Current
                        </span>
                      )}
                      {step.isKey && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-warning-border bg-warning-soft px-2 py-0.5 text-[11.5px] font-semibold text-warning-text">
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
                      onClick={() => openStageOnCalendar(selected.index)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-3 py-1.5 text-[12.5px] font-semibold text-primary hover:bg-primary/15 cursor-pointer sm:min-h-8"
                    >
                      <Calendar className="h-3.5 w-3.5" aria-hidden /> View on Calendar
                    </button>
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

                {/* 4-Column Ownership & Schedule Grid */}
                <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-border bg-sunken/50 px-3 py-2.5">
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

                  <div className="rounded-lg border border-border bg-sunken/50 px-3 py-2.5">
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

                  <div className="rounded-lg border border-border bg-sunken/50 px-3 py-2.5">
                    <dt className="text-[12px] font-medium text-muted">Planned window</dt>
                    <dd className="mt-1 text-[13.5px] font-bold tabular-nums text-heading">{p.plan}</dd>
                    <p className="mt-0.5 text-[11.5px] tabular-nums text-subtle">
                      {step.planDays !== null ? `${step.usedDays ?? 0} of ${step.planDays} planned days` : "Duration not set"}
                    </p>
                  </div>

                  <div className="rounded-lg border border-border bg-sunken/50 px-3 py-2.5">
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

                {/* Two-Column Body: Linked Tasks & Required Inputs */}
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                  {/* Linked Stage Tasks */}
                  <div className="rounded-xl border border-border bg-surface p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                      <span className="inline-flex flex-wrap items-center gap-2 text-[13px] font-bold text-heading">
                        <span>Linked stage tasks ({selected.taskCount})</span>
                        {p.tasks && p.tasks.length > 0 && (() => {
                          const doneTasks = p.tasks.filter((t) => /done|closed|complete/i.test(t.status)).length;
                          const allDone = doneTasks === p.tasks.length;
                          return (
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                                allDone
                                  ? "border-success-border bg-success-soft text-success-text"
                                  : "border-warning-border bg-warning-soft text-warning-text"
                              }`}
                            >
                              {allDone ? `${doneTasks}/${p.tasks.length} done` : `${p.tasks.length - doneTasks} open`}
                            </span>
                          );
                        })()}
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
                              className={`shrink-0 rounded-md border px-2.5 py-0.5 text-[11.5px] font-semibold ${taskStatusClass(t.status)}`}
                            >
                              {t.status}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="py-3 text-[12.5px] text-muted">
                        No tasks linked to this stage yet. Jump to stage actions above to assign or add a task.
                      </p>
                    )}
                  </div>

                  {/* Required Inputs / Exit Checklist */}
                  <div className="rounded-xl border border-border bg-surface p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                      <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-heading">
                        <ListChecks className="h-4 w-4 text-primary" aria-hidden />
                        Required inputs &amp; exit checklist
                      </span>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11.5px] font-semibold tabular-nums ${
                          selected.checksTotal > 0 && selected.checksDone === selected.checksTotal
                            ? "border-success-border bg-success-soft text-success-text"
                            : selected.checksTotal > 0
                              ? "border-warning-border bg-warning-soft text-warning-text"
                              : "border-border bg-sunken text-muted"
                        }`}
                      >
                        {selected.checksDone} of {selected.checksTotal} ready
                      </span>
                    </div>

                    {p.checks.length > 0 ? (
                      <ul className="divide-y divide-border">
                        {p.checks.map((c, i) => {
                          const inpStatus = c.status || (c.ok ? "Ready" : "Pending");
                          return (
                            <li key={i} className="flex min-h-9 flex-wrap items-center gap-2 py-1.5 text-[12.5px]">
                              <span
                                className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded ${
                                  c.ok ? "bg-success text-primary-foreground" : "ring-2 ring-inset ring-border"
                                }`}
                              >
                                {c.ok && <Check className="h-3.5 w-3.5" aria-hidden />}
                              </span>
                              <span className={`min-w-0 flex-1 ${c.ok ? "text-subtle line-through" : "font-medium text-foreground"}`}>{c.label}</span>
                              <span className="flex shrink-0 items-center gap-1.5">
                                <span className="rounded bg-sunken px-1.5 py-0.5 text-[11px] text-muted">{c.kind}</span>
                                <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${inputStatusClass(inpStatus, c.ok)}`}>
                                  {inpStatus}
                                </span>
                              </span>
                            </li>
                          );
                        })}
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
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SECTION 2: CALENDAR TIMELINE */}
        {activeSection === "calendar" && (
          <div className="space-y-3">
            {/* Single Compact Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {filterButtonsRow}

              <div className="flex flex-wrap items-center gap-2">
                {/* Mobile Stages / Calendar Switcher */}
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

            {/* Mobile Stage Cards View (< 640px when mobileView === "cards") */}
            <ol className={`space-y-2.5 ${mobileView === "cards" ? "sm:hidden" : "hidden"}`}>
              {filteredSteps.map((item) => {
                const on = item.index === sel;
                const isCur = item.step.id === currentStageId;
                const tone = STEP_TONE[item.effectiveKind];
                return (
                  <li key={item.step.id} className="flex items-stretch gap-2.5">
                    <span className="flex flex-col items-center pt-2">
                      <span
                        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-bold tabular-nums ${
                          item.effectiveKind === "done"
                            ? "bg-success text-primary-foreground"
                            : isCur
                              ? "bg-primary text-primary-foreground ring-2 ring-primary/30"
                              : item.effectiveKind === "late"
                                ? "bg-danger-soft text-danger-text ring-2 ring-danger"
                                : "border border-border bg-surface text-muted"
                        }`}
                      >
                        {item.effectiveKind === "done" ? <Check className="h-3.5 w-3.5" aria-hidden /> : item.step.seq}
                      </span>
                    </span>
                    <div
                      className={`min-w-0 flex-1 overflow-hidden rounded-xl border transition-colors ${
                        isCur
                          ? "border-primary bg-primary/[0.06] ring-1 ring-primary/30"
                          : `${tone.card} ${on ? "ring-2 ring-primary ring-offset-1 ring-offset-surface shadow-sm" : ""}`
                      }`}
                    >
                      <span aria-hidden className={`block h-1 w-full ${isCur ? "bg-primary" : tone.accent}`} />
                      <div className="flex flex-col gap-1.5 px-3 py-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-semibold text-muted">
                          <span className="inline-flex flex-wrap items-center gap-1.5">
                            <span>Step {String(item.step.seq).padStart(2, "0")}</span>
                            {isCur && (
                              <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                                Today · Current
                              </span>
                            )}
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
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px] tabular-nums text-muted">
                          <span>
                            {item.planStart || item.planEnd
                              ? `${fmtShortIso(item.liveStart)} – ${fmtFullIso(item.liveEnd)}`
                              : "Dates not planned"}
                            {item.effectiveSlipDays > 0 && (
                              <strong className="ml-1.5 text-danger-text">+{item.effectiveSlipDays}d</strong>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => openStageInDetails(item.index)}
                            className="inline-flex min-h-9 items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2.5 py-1 text-[12px] font-semibold text-primary cursor-pointer"
                          >
                            Open details
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>

            {/* Real Exact Calendar View */}
            {calStart ? (
              <div
                className={`overflow-hidden rounded-xl border border-border bg-surface ${
                  mobileView === "calendar" ? "block" : "hidden sm:block"
                }`}
              >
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
                          Click any stage to center dates &amp; inspect
                        </span>
                      </div>

                      <div className="shrink-0" style={{ width: canvasW }}>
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
                                <span className={`text-[11px] leading-tight ${d.isToday ? "text-primary-foreground/85" : "text-muted"}`}>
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
                          const isCur = item.step.id === currentStageId;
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
                                isCur
                                  ? "bg-primary/[0.06]"
                                  : on
                                    ? "bg-selected/60"
                                    : "hover:bg-surface-hover/50"
                              }`}
                            >
                              {/* Sticky Left Stage + Stage Owner + Task Owner Cell */}
                              <button
                                type="button"
                                onClick={() => focusStage(item.index)}
                                aria-pressed={on}
                                className={`sticky left-0 z-10 flex w-[150px] shrink-0 items-center justify-between gap-2 border-r border-border px-2.5 text-left cursor-pointer sm:w-[270px] lg:w-[340px] lg:px-3.5 ${
                                  isCur
                                    ? "border-l-4 border-l-primary bg-primary/[0.08]"
                                    : on
                                      ? "bg-selected"
                                      : "bg-surface"
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 text-[12.5px]">
                                    <span className={`h-2 w-2 shrink-0 rounded-full ${tone.dot}`} />
                                    <span className={`truncate ${isCur || on ? "font-bold text-heading" : "font-semibold text-foreground"}`}>
                                      {String(item.step.seq).padStart(2, "0")}. {item.step.name}
                                    </span>
                                    {isCur && (
                                      <span className="shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-[11px] font-semibold text-primary-foreground">
                                        Today
                                      </span>
                                    )}
                                    {item.step.isKey && (
                                      <Diamond className="h-3 w-3 shrink-0 fill-current text-warning-text" aria-label="Key milestone" />
                                    )}
                                  </div>
                                  <div className="mt-0.5 flex flex-col gap-0.5 pl-3.5 text-[11px] leading-tight text-subtle">
                                    <span className="inline-flex min-w-0 items-center gap-1">
                                      {item.stageOwner && (
                                        <span className="hidden h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary sm:inline-flex">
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

                                <span className={`hidden shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold md:inline-flex ${tone.chip}`}>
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

                                {todayX !== null && (
                                  <span
                                    aria-hidden
                                    style={{ left: todayX }}
                                    className="pointer-events-none absolute top-0 bottom-0 z-[2] w-0.5 bg-primary/80"
                                  />
                                )}

                                {hasPlanBar && (
                                  <div
                                    style={{ left: ghostLeft, width: ghostWidth, top: 10, height: 6 }}
                                    className="pointer-events-none absolute z-[3] rounded-full border border-border-active bg-sunken"
                                    title={`Plan: ${fmtShortIso(item.planStart)} – ${fmtShortIso(item.planEnd)}`}
                                  />
                                )}

                                {hasLiveBar ? (
                                  <button
                                    type="button"
                                    onClick={() => focusStage(item.index)}
                                    style={{
                                      left: barLeft,
                                      width: barWidth,
                                      top: showPlanGhost ? 23 : 17,
                                      height: 24,
                                    }}
                                    className={`absolute z-[4] flex items-center justify-between gap-1 overflow-hidden rounded-md px-2 text-[11.5px] font-semibold shadow-xs transition-shadow cursor-pointer ${tone.bar} ${
                                      isCur
                                        ? "ring-2 ring-primary ring-offset-1 ring-offset-surface"
                                        : on
                                          ? "ring-2 ring-heading ring-offset-1 ring-offset-surface"
                                          : "hover:shadow-sm"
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
                                    onClick={() => focusStage(item.index)}
                                    className="absolute left-3 top-4 z-[4] rounded-md border border-border bg-sunken px-2.5 py-1 text-[11.5px] font-medium text-muted hover:text-foreground cursor-pointer"
                                  >
                                    Dates not planned yet · click to select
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

                {/* Compact 1-Row Quick Stage Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border bg-surface px-3.5 py-2.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-2 text-[12.5px]">
                    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11.5px] font-semibold ${STEP_TONE[selected.effectiveKind].chip}`}>
                      {step.state}
                    </span>
                    {selectedIsCurrentToday && (
                      <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                        Today · Current
                      </span>
                    )}
                    <strong className="truncate text-heading">
                      {String(step.seq).padStart(2, "0")}. {step.name}
                    </strong>
                    <span className="text-muted">
                      Stage: <strong className="text-foreground">{selected.stageOwner || "—"}</strong>
                      {selected.taskOwners.length ? (
                        <>
                          {" "}
                          · Task: <strong className="text-foreground">{selected.taskOwners.join(", ")}</strong>
                        </>
                      ) : null}
                    </span>
                    {(selected.planEnd || selected.liveEnd) && (
                      <span className="tabular-nums text-muted">
                        Plan {fmtShortIso(selected.planEnd)} → Live {fmtFullIso(selected.liveEnd)}
                      </span>
                    )}
                  </div>
                  <AppButton size="sm" onClick={() => openStageInDetails(selected.index)}>
                    Open full stage details <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                  </AppButton>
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
                    <div className="font-medium tabular-nums text-heading">
                      {String(hoveredItem.step.seq).padStart(2, "0")}. {hoveredItem.step.name} · Stage:{" "}
                      {hoveredItem.stageOwner || "—"}
                      {hoveredItem.taskOwners.length ? ` · Task: ${hoveredItem.taskOwners.join(", ")}` : ""} ·{" "}
                      {fmtShortIso(hoveredItem.liveStart)}–{fmtShortIso(hoveredItem.liveEnd)}
                    </div>
                  ) : (
                    <span className="text-muted">Click any stage row or bar to inspect</span>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-border bg-surface p-4 text-[13px] text-muted">
                No planned dates are set on stages yet. Open Today &amp; Stage Details to view or edit stage details and owners.
              </div>
            )}
          </div>
        )}

        {/* SECTION 3: PROGRESS & DELAYS */}
        {activeSection === "progress" && (
          <div className="space-y-4">
            {/* 3 KPI Cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {/* KPI 1: Progress & Pace */}
              <div className="flex items-center gap-3.5 rounded-xl border border-border bg-surface p-3.5">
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
                  <p className="text-[12px] font-medium text-muted">Progress &amp; pace</p>
                  <p className="text-[15.5px] font-bold tabular-nums text-heading">
                    {summary.done} of {summary.total} done ({isPct}%)
                  </p>
                  <p className={`text-[12px] font-medium ${behind ? "text-danger-text" : "text-muted"}`}>
                    Plan expects {summary.shouldBeDone} of {summary.total} by today
                  </p>
                </div>
              </div>

              {/* KPI 2: Schedule Drift & Ripple */}
              <div className="flex flex-col justify-between rounded-xl border border-border bg-surface p-3.5">
                <p className="text-[12px] font-medium text-muted">Schedule drift &amp; ripple</p>
                <p className={`mt-1 text-[16px] font-bold tabular-nums ${activeWhatIfSlip > 0 ? "text-danger-text" : "text-success-text"}`}>
                  {activeWhatIfSlip > 0 ? `+${activeWhatIfSlip}d behind baseline` : "On baseline schedule"}
                </p>
                <p className="mt-1 text-[12px] text-subtle">
                  {activeWhatIfSlip > 0
                    ? `${downstreamShifted} downstream stage${downstreamShifted === 1 ? "" : "s"} shifted`
                    : `${openTasksCount} open task${openTasksCount === 1 ? "" : "s"} · ${checksPct}% inputs ready`}
                </p>
              </div>

              {/* KPI 3: Target vs Forecast */}
              <div className="flex flex-col justify-between rounded-xl border border-border bg-surface p-3.5">
                <p className="text-[12px] font-medium text-muted">Target vs forecast</p>
                <p className={`mt-1 text-[15px] font-bold tabular-nums ${activeWhatIfSlip > 0 ? "text-danger-text" : "text-heading"}`}>
                  {plannedEndLabel || "Not planned"}
                  {displayForecastEnd && summary.plannedEnd && displayForecastEnd !== summary.plannedEnd
                    ? ` → ${fmtFullIso(displayForecastEnd)}`
                    : ""}
                </p>
                <p className="mt-1 text-[12px] text-muted">
                  {startLabel ? `Started ${startLabel}` : "Start date not set"}
                  {forecastLabel ? ` · Forecast ${forecastLabel}` : ""}
                </p>
              </div>
            </div>

            {/* What-If Delay Simulator & Downstream Impact */}
            <div className="rounded-xl border border-border bg-surface p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5 border-b border-border pb-3">
                <div>
                  <h3 className="text-[14px] font-bold text-heading">What-if delay simulator &amp; downstream impact</h3>
                  <p className="text-[12px] text-muted">
                    Preview how delay on the current stage shifts every remaining stage and milestone completion.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {simOptions.map((opt) => {
                    const active = whatIfOffset === opt.val;
                    return (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => setWhatIfOffset(opt.val)}
                        className={`min-h-9 rounded-md border px-2.5 py-1 text-[12px] font-semibold transition-colors cursor-pointer sm:min-h-8 ${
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

              {unclosedImpactSteps.length === 0 ? (
                <p className="py-3 text-[13px] text-muted">All stages are closed.</p>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full border-collapse text-left text-[12.5px]">
                      <thead>
                        <tr className="border-b border-border bg-sunken text-[11.5px] font-semibold text-muted">
                          <th className="px-3 py-2">Stage</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2">Stage owner</th>
                          <th className="px-3 py-2">Task owner(s)</th>
                          <th className="px-3 py-2">Planned end</th>
                          <th className="px-3 py-2">Forecast end</th>
                          <th className="px-3 py-2">Shift</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {unclosedImpactSteps.map((item) => {
                          const isCur = item.step.id === currentStageId;
                          return (
                            <tr
                              key={item.step.id}
                              className={isCur ? "bg-primary/[0.06]" : "hover:bg-surface-hover"}
                            >
                              <td className="px-3 py-2.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openStageInDetails(item.index)}
                                    className="text-left font-semibold text-heading hover:text-primary hover:underline cursor-pointer"
                                  >
                                    {String(item.step.seq).padStart(2, "0")}. {item.step.name}
                                  </button>
                                  {isCur && (
                                    <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                                      Today · Current
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 py-2.5">
                                <span className={`inline-flex rounded-md px-2 py-0.5 text-[11.5px] font-semibold ${STEP_TONE[item.effectiveKind].chip}`}>
                                  {item.step.state}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-foreground">{item.stageOwner || "—"}</td>
                              <td className="px-3 py-2.5 text-subtle">
                                {item.taskOwners.length ? item.taskOwners.join(", ") : "None"}
                              </td>
                              <td className="px-3 py-2.5 tabular-nums text-subtle">
                                {fmtFullIso(item.planEnd)}
                              </td>
                              <td className={`px-3 py-2.5 font-semibold tabular-nums ${item.effectiveSlipDays > 0 ? "text-danger-text" : "text-heading"}`}>
                                {fmtFullIso(item.liveEnd)}
                              </td>
                              <td className="px-3 py-2.5 tabular-nums">
                                <span
                                  className={`inline-flex rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${
                                    item.effectiveSlipDays > 0
                                      ? "bg-danger-soft text-danger-text"
                                      : "bg-success-soft text-success-text"
                                  }`}
                                >
                                  {item.effectiveSlipDays > 0 ? `+${item.effectiveSlipDays}d` : "0d"}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Cards */}
                  <ul className="space-y-2 md:hidden">
                    {unclosedImpactSteps.map((item) => {
                      const isCur = item.step.id === currentStageId;
                      return (
                        <li
                          key={item.step.id}
                          className={`rounded-lg border p-3 ${
                            isCur ? "border-primary bg-primary/[0.06]" : "border-border bg-surface"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => openStageInDetails(item.index)}
                              className="text-left text-[13px] font-bold text-heading hover:text-primary cursor-pointer"
                            >
                              {String(item.step.seq).padStart(2, "0")}. {item.step.name}
                            </button>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold tabular-nums ${
                                item.effectiveSlipDays > 0
                                  ? "bg-danger-soft text-danger-text"
                                  : "bg-success-soft text-success-text"
                              }`}
                            >
                              {item.effectiveSlipDays > 0 ? `+${item.effectiveSlipDays}d` : "0d"}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${STEP_TONE[item.effectiveKind].chip}`}>
                              {item.step.state}
                            </span>
                            {isCur && (
                              <span className="inline-flex rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                                Today · Current
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-[12px] text-subtle">
                            Stage: {item.stageOwner || "—"} · Forecast:{" "}
                            <strong className={`tabular-nums ${item.effectiveSlipDays > 0 ? "text-danger-text" : "text-foreground"}`}>
                              {fmtFullIso(item.liveEnd)}
                            </strong>
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>

            {/* Key Milestones Watchlist */}
            <div className="rounded-xl border border-border bg-surface p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Diamond className="h-4 w-4 fill-current text-warning-text" aria-hidden />
                  <h3 className="text-[14px] font-bold text-heading">
                    Key milestones watchlist ({keyMilestoneSteps.length})
                  </h3>
                </div>
                <span className="text-[12px] text-muted">
                  {summary.keyDone} of {summary.keyTotal} closed
                  {nextKeyLabel ? ` · Next: ${nextKeyLabel}` : ""}
                </span>
              </div>

              {keyMilestoneSteps.length === 0 ? (
                <p className="py-2 text-[13px] text-muted">No stages are marked as a key milestone yet.</p>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {keyMilestoneSteps.map((k) => {
                    const isCur = k.step.id === currentStageId;
                    const tone = STEP_TONE[k.effectiveKind];
                    return (
                      <button
                        key={k.step.id}
                        type="button"
                        onClick={() => openStageInDetails(k.index)}
                        className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                          isCur
                            ? "border-primary bg-primary/[0.08] ring-1 ring-primary/30"
                            : tone.card
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-warning-text">
                            <Diamond className="h-3 w-3 fill-current" aria-hidden /> Step {String(k.step.seq).padStart(2, "0")}
                            {isCur && (
                              <span className="rounded-full bg-primary px-1.5 py-0.5 text-[11px] font-semibold text-primary-foreground">
                                Today
                              </span>
                            )}
                          </span>
                          <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${tone.chip}`}>
                            {k.step.state}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-[13.5px] font-bold text-heading">{k.step.name}</p>
                        <p className="mt-1 truncate text-[12px] text-subtle">
                          Stage: {k.stageOwner || "—"} {k.taskOwners.length ? `· Task: ${k.taskOwners.join(", ")}` : ""}
                        </p>
                        <p className="mt-1 text-[12px] font-medium tabular-nums text-foreground">
                          Plan {fmtShortIso(k.planEnd)} → Forecast {fmtFullIso(k.liveEnd)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SECTION 4: OWNERS & INPUTS */}
        {activeSection === "owners" && (
          <div className="space-y-4">
            {/* Workload by Owner */}
            <div className="rounded-xl border border-border bg-surface p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                <h3 className="text-[14px] font-bold text-heading">Workload by owner ({ownerSummary.length})</h3>
                <span className="text-[12px] text-muted">Stage owners and task owners across this milestone</span>
              </div>

              {ownerSummary.length === 0 ? (
                <p className="py-2 text-[13px] text-muted">No owners assigned on stages or tasks yet.</p>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full border-collapse text-left text-[12.5px]">
                      <thead>
                        <tr className="border-b border-border bg-sunken text-[11.5px] font-semibold text-muted">
                          <th className="px-3 py-2">Person</th>
                          <th className="px-3 py-2">Stages owned</th>
                          <th className="px-3 py-2">Tasks owned</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {ownerSummary.map((o) => (
                          <tr
                            key={o.name}
                            className={o.hasCurrentToday ? "bg-primary/[0.06]" : "hover:bg-surface-hover"}
                          >
                            <td className="px-3 py-2.5">
                              <div className="flex flex-wrap items-center gap-2 font-semibold text-heading">
                                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary">
                                  {initialsOf(o.name)}
                                </span>
                                <span>{o.name}</span>
                                {o.hasCurrentToday && (
                                  <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                                    On Today&apos;s stage
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 tabular-nums text-foreground">{o.stageCount}</td>
                            <td className="px-3 py-2.5 tabular-nums text-foreground">{o.taskCount}</td>
                            <td className="px-3 py-2.5 tabular-nums">
                              {o.delayedCount > 0 ? (
                                <span className="inline-flex rounded-full bg-danger-soft px-2 py-0.5 text-[11.5px] font-semibold text-danger-text">
                                  {o.delayedCount} delayed
                                </span>
                              ) : o.openCount > 0 ? (
                                <span className="inline-flex rounded-full bg-warning-soft px-2 py-0.5 text-[11.5px] font-semibold text-warning-text">
                                  {o.openCount} open
                                </span>
                              ) : (
                                <span className="inline-flex rounded-full bg-success-soft px-2 py-0.5 text-[11.5px] font-semibold text-success-text">
                                  All closed
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <button
                                type="button"
                                onClick={() => openStageInDetails(o.firstStageIndex)}
                                className="inline-flex min-h-8 items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2.5 py-1 text-[12px] font-semibold text-primary hover:bg-primary/15 cursor-pointer"
                              >
                                Open stage <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Cards */}
                  <ul className="space-y-2 md:hidden">
                    {ownerSummary.map((o) => (
                      <li
                        key={o.name}
                        className={`flex items-center justify-between gap-2.5 rounded-lg border p-3 ${
                          o.hasCurrentToday ? "border-primary bg-primary/[0.06]" : "border-border bg-surface"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-[13px] font-bold text-heading">{o.name}</span>
                            {o.hasCurrentToday && (
                              <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                                Today
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[12px] tabular-nums text-subtle">
                            {o.stageCount} stage{o.stageCount === 1 ? "" : "s"} · {o.taskCount} task{o.taskCount === 1 ? "" : "s"}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openStageInDetails(o.firstStageIndex)}
                          className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-3 py-1.5 text-[12px] font-semibold text-primary cursor-pointer"
                        >
                          Open
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>

            {/* Pending Required Inputs */}
            <div className="rounded-xl border border-border bg-surface p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                <h3 className="text-[14px] font-bold text-heading">
                  Pending required inputs ({pendingInputsList.length})
                </h3>
                <span className="text-[12px] text-muted">
                  Documents, letters, payments and visits still needed across stages
                </span>
              </div>

              {pendingInputsList.length === 0 ? (
                <p className="py-3 text-[13px] font-medium text-success-text">
                  All required inputs across stages are ready ({doneChecks} of {totalChecks}).
                </p>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full border-collapse text-left text-[12.5px]">
                      <thead>
                        <tr className="border-b border-border bg-sunken text-[11.5px] font-semibold text-muted">
                          <th className="px-3 py-2">Input item</th>
                          <th className="px-3 py-2">Type</th>
                          <th className="px-3 py-2">Stage</th>
                          <th className="px-3 py-2">Owner</th>
                          <th className="px-3 py-2">Stage status</th>
                          <th className="px-3 py-2">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {pendingInputsList.map((item) => (
                          <tr
                            key={item.key}
                            className={item.isCurrentToday ? "bg-primary/[0.06]" : "hover:bg-surface-hover"}
                          >
                            <td className="px-3 py-2.5 font-semibold text-heading">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span>{item.label}</span>
                                <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${inputStatusClass(item.inputStatus, false)}`}>
                                  {item.inputStatus}
                                </span>
                                {item.isCurrentToday && (
                                  <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                                    Today
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              <span className="inline-flex rounded-md bg-sunken px-2 py-0.5 text-[11.5px] font-medium text-subtle">
                                {item.kind}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-foreground">
                              Step {String(item.stageSeq).padStart(2, "0")} · {item.stageName}
                            </td>
                            <td className="px-3 py-2.5 text-subtle">{item.stageOwner || "—"}</td>
                            <td className="px-3 py-2.5">
                              <span className={`inline-flex rounded-md px-2 py-0.5 text-[11.5px] font-semibold ${STEP_TONE[item.effectiveKind].chip}`}>
                                {item.stageState}
                              </span>
                            </td>
                            <td className="px-3 py-2.5">
                              <button
                                type="button"
                                onClick={() => openStageInDetails(item.stageIndex)}
                                className="inline-flex min-h-8 items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-[12px] font-semibold text-foreground hover:bg-surface-hover cursor-pointer"
                              >
                                Open stage <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Cards */}
                  <ul className="space-y-2 md:hidden">
                    {pendingInputsList.map((item) => (
                      <li
                        key={item.key}
                        className={`rounded-lg border p-3 ${
                          item.isCurrentToday ? "border-primary bg-primary/[0.06]" : "border-border bg-surface"
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <span className="text-[13px] font-bold text-heading">{item.label}</span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <span className="rounded-md bg-sunken px-2 py-0.5 text-[11.5px] font-medium text-subtle">
                              {item.kind}
                            </span>
                            <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${inputStatusClass(item.inputStatus, false)}`}>
                              {item.inputStatus}
                            </span>
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-subtle">
                          <span className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${STEP_TONE[item.effectiveKind].chip}`}>
                            {item.stageState}
                          </span>
                          {item.isCurrentToday && (
                            <span className="inline-flex rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                              Today
                            </span>
                          )}
                          <span>Step {String(item.stageSeq).padStart(2, "0")} · {item.stageName} ({item.stageOwner || "—"})</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openStageInDetails(item.stageIndex)}
                          className="mt-2 inline-flex min-h-10 w-full items-center justify-center gap-1 rounded-md border border-border bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-foreground cursor-pointer"
                        >
                          Open stage <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
