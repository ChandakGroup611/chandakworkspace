"use client";

import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

type GanttScale = "auto" | "month" | "week" | "day";

export interface EmailGanttStatus {
  label: string;
  finished: boolean;
  lateDays: number;
  iconKey: string;
  color: string | null;
}

export interface EmailGanttStage {
  id: string;
  name?: string;
  title?: string;
  owner_name?: string | null;
  sStart: string;
  sEnd: string;
  actual_end?: string | null;
  disp: EmailGanttStatus;
  escalated?: unknown[];
}

export interface EmailGanttMilestone {
  id: string;
  case_no: string;
  title: string;
  project_name: string;
  owner_name: string | null;
  start: string;
  end: string;
  target_date?: string | null;
  disp: EmailGanttStatus;
  stages: EmailGanttStage[];
  completedOn: string | null;
  escalated?: unknown[];
}

export interface EmailGanttCalendar {
  weekly_off: number[];
  holidays: string[];
  names?: Record<string, string>;
}

interface Props {
  milestones: EmailGanttMilestone[];
  bounds: { min: string; max: string; span: number };
  asOf: string;
  showClosed: boolean;
  calendar?: EmailGanttCalendar;
  initialScale?: "month" | "week" | "all";
  isExpanded: (m: EmailGanttMilestone) => boolean;
  onToggleExpand: (id: string) => void;
  onOpenMilestone: (caseNo: string) => void;
  onOpenOwner: (owner: string) => void;
  onResetFilters: () => void;
  emptyText: string;
  fmtDate: (d: string | null | undefined) => string;
  renderStatusPill: (d: EmailGanttStatus) => React.ReactNode;
  renderFinishedNote?: (label: string, completedOn: string | null) => React.ReactNode;
  renderDateExtra?: (m: EmailGanttMilestone, s?: EmailGanttStage) => React.ReactNode;
  renderStatusExtra?: (m: EmailGanttMilestone, s?: EmailGanttStage) => React.ReactNode;
  renderCompareBar?: (m: EmailGanttMilestone, pxFor: (iso: string) => number) => React.ReactNode;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const COL_W: Record<"month" | "week" | "day", number> = { month: 52, week: 38, day: 24 };
const ISO_RE = /^\d{4}-\d{2}-\d{2}/;

function toUtc(iso: string | null | undefined): Date | null {
  if (!iso || !ISO_RE.test(iso)) return null;
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function diffDays(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function safeDaysLabel(start: string | null | undefined, end: string | null | undefined): string {
  const a = toUtc(start);
  const b = toUtc(end);
  if (!a || !b || b < a) return "—";
  return `${diffDays(a, b) + 1}d`;
}

function isoStr(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function isoWeekNo(d: Date): number {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export function EmailGanttGrid({
  milestones,
  bounds,
  asOf,
  showClosed,
  calendar,
  isExpanded,
  onToggleExpand,
  onOpenMilestone,
  onOpenOwner,
  onResetFilters,
  emptyText,
  fmtDate,
  renderStatusPill,
  renderFinishedNote,
  renderDateExtra,
  renderStatusExtra,
  renderCompareBar,
}: Props) {
  const [picked, setPicked] = useState<GanttScale>("auto");

  const activeScale: "month" | "week" | "day" = useMemo(() => {
    if (picked !== "auto") return picked;
    if (bounds.span <= 45) return "day";
    if (bounds.span <= 180) return "week";
    return "month";
  }, [picked, bounds.span]);

  const colW = COL_W[activeScale];
  const offDays = useMemo(() => new Set(calendar?.weekly_off ?? [0]), [calendar]);
  const holidays = useMemo(() => new Set((calendar?.holidays ?? []).map((h) => h.slice(0, 10))), [calendar]);
  const holidayNames = calendar?.names ?? {};

  const { cols, groups, minDate, endDate, totalW, totalDays } = useMemo(() => {
    const start = toUtc(bounds.min) || new Date("2026-12-01T00:00:00Z");
    const maxD = toUtc(bounds.max) || start;
    const cList: { key: string; label: string; group: string; isOff: boolean; holiday?: string }[] = [];
    const cur = new Date(start.getTime());

    if (activeScale === "month") {
      cur.setUTCDate(1);
      while (cur <= maxD) {
        cList.push({
          key: `${cur.getUTCFullYear()}-${cur.getUTCMonth()}`,
          label: MONTHS[cur.getUTCMonth()],
          group: String(cur.getUTCFullYear()),
          isOff: false,
        });
        cur.setUTCMonth(cur.getUTCMonth() + 1);
      }
      if (!cList.length) {
        cList.push({ key: "m0", label: MONTHS[start.getUTCMonth()], group: String(start.getUTCFullYear()), isOff: false });
      }
    } else if (activeScale === "week") {
      const dow = cur.getUTCDay() || 7;
      cur.setUTCDate(cur.getUTCDate() - (dow - 1));
      while (cur <= maxD) {
        cList.push({
          key: isoStr(cur),
          label: `W${isoWeekNo(cur)}`,
          group: `${MONTHS[cur.getUTCMonth()]} ${cur.getUTCFullYear()}`,
          isOff: false,
        });
        cur.setUTCDate(cur.getUTCDate() + 7);
      }
    } else {
      let guard = 0;
      while (cur <= maxD && guard++ < 180) {
        const s = isoStr(cur);
        cList.push({
          key: s,
          label: String(cur.getUTCDate()).padStart(2, "0"),
          group: `${MONTHS[cur.getUTCMonth()]} ${cur.getUTCFullYear()}`,
          isOff: offDays.has(cur.getUTCDay()) || holidays.has(s),
          holiday: holidayNames[s],
        });
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
    }

    const gList: { label: string; count: number }[] = [];
    for (const c of cList) {
      if (!gList.length || gList[gList.length - 1].label !== c.group) {
        gList.push({ label: c.group, count: 1 });
      } else {
        gList[gList.length - 1].count += 1;
      }
    }

    // Align grid start & end with actual rendered columns so Today and bars match column borders exactly
    const gStart = activeScale === "month"
      ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1))
      : activeScale === "week"
        ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() - ((start.getUTCDay() || 7) - 1)))
        : start;
    const endD = activeScale === "month"
      ? new Date(Date.UTC(maxD.getUTCFullYear(), maxD.getUTCMonth() + 1, 0))
      : activeScale === "week"
        ? new Date(gStart.getTime() + cList.length * 7 * 86400000 - 86400000)
        : new Date(gStart.getTime() + Math.max(0, cList.length - 1) * 86400000);
    const width = cList.length * colW;
    const tDays = Math.max(1, diffDays(gStart, endD) + 1);
    return { cols: cList, groups: gList, minDate: gStart, endDate: endD, totalW: width, totalDays: tDays };
  }, [bounds.min, bounds.max, activeScale, colW, offDays, holidays, holidayNames]);

  const pxFor = (iso: string) => {
    const d = toUtc(iso);
    if (!d) return 0;
    return Math.max(0, Math.min(totalW, (diffDays(minDate, d) / totalDays) * totalW));
  };

  const todayD = toUtc(asOf);
  const showToday = Boolean(todayD && todayD >= minDate && todayD <= endDate);
  const todayLeft = showToday ? pxFor(asOf) : 0;

  const flatRows = useMemo(() => {
    const out: Array<
      | { kind: "milestone"; m: EmailGanttMilestone; pct: number; visibleStages: EmailGanttStage[]; hasStages: boolean; expanded: boolean }
      | { kind: "stage"; m: EmailGanttMilestone; s: EmailGanttStage; pct: number }
    > = [];
    for (const m of milestones) {
      const hasStages = m.stages.length > 0;
      const doneStages = m.stages.filter((s) => s.disp.finished).length;
      // Strict data-backed progress only (never invent fake percentages for stage-less items)
      const pct = m.disp.finished ? 100 : hasStages ? Math.round((doneStages / m.stages.length) * 100) : 0;
      const visibleStages = m.stages.filter((s) => showClosed || !s.disp.finished);
      const expanded = hasStages && isExpanded(m);
      out.push({ kind: "milestone", m, pct, visibleStages, hasStages, expanded });
      if (expanded) {
        for (const s of visibleStages) {
          out.push({ kind: "stage", m, s, pct: s.disp.finished ? 100 : 0 });
        }
      }
    }
    return out;
  }, [milestones, showClosed, isExpanded]);

  if (milestones.length === 0) {
    return (
      <div className="mt-empty">
        <p style={{ margin: "0 0 12px" }}>{emptyText}</p>
        <button type="button" className="mt-btn-outline" onClick={onResetFilters}>
          Reset filters
        </button>
      </div>
    );
  }

  return (
    <div className="mtg-wrap mt-desktop-only">
      <div className="mtg-toolbar">
        <span className="mtg-bar-lbl">Gantt scale:</span>
        <div className="mtg-scale" role="group" aria-label="Gantt scale">
          {(["auto", "month", "week", "day"] as GanttScale[]).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={picked === s}
              className={picked === s ? "is-active" : ""}
              onClick={() => setPicked(s)}
            >
              {s === "auto" ? "Auto" : s === "month" ? "Month" : s === "week" ? "Week" : "Day"}
            </button>
          ))}
        </div>
        {activeScale === "day" && bounds.span > 180 && (
          <span className="mtg-hint">Showing first 180 days — switch to Week or Month for full span.</span>
        )}
      </div>

      {/* Single unified horizontal scroll container: guarantees ZERO vertical row drift */}
      <div className="mtg-scroll">
        <div className="mtg-canvas" style={{ width: `${746 + totalW}px` }}>
          {/* Unified sticky header row */}
          <div className="mtg-row mtg-head-row">
            <div className="mtg-sticky mtg-l-cells mtg-l-head-cells">
              <span>Milestone / Stage</span>
              <span>Project</span>
              <span>Owner</span>
              <span>Planned dates</span>
              <span className="mtg-days-h">Days</span>
              <span>Status</span>
            </div>
            <div className="mtg-r-head" style={{ width: `${totalW}px` }}>
              <div className="mtg-g-top">
                {groups.map((g, i) => (
                  <div key={`${g.label}-${i}`} className="mtg-grp" style={{ width: `${g.count * colW}px` }}>
                    {g.label}
                  </div>
                ))}
              </div>
              <div className="mtg-g-sub">
                {cols.map((c) => (
                  <div
                    key={c.key}
                    className={`mtg-col ${c.isOff ? "is-off" : ""}`}
                    style={{ width: `${colW}px` }}
                    title={c.holiday || (c.isOff ? "Day off" : undefined)}
                  >
                    {c.label}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Unified body rows (left sticky info + right Gantt track always share exact height) */}
          {flatRows.map((row) => {
            const isStage = row.kind === "stage";
            const m = row.m;
            const s = isStage ? row.s : undefined;
            const start = s ? s.sStart : m.start;
            const end = s ? s.sEnd : m.end;
            const disp = s ? s.disp : m.disp;
            const label = s ? (s.name || s.title || "Stage") : m.title;
            const hasStages = !isStage && row.hasStages;
            const expanded = !isStage && row.expanded;
            const doneCount = hasStages ? m.stages.filter((x) => x.disp.finished).length : 0;
            const x1 = pxFor(start);
            const x2 = pxFor(end);
            const bw = Math.max(8, x2 - x1);
            const barTone = disp.finished ? "is-done" : disp.lateDays > 0 ? "is-late" : disp.label.toLowerCase().includes("progress") ? "is-prog" : isStage ? "is-stage" : "";

            return (
              <div key={isStage ? `row-s-${m.id}-${s?.id}` : `row-m-${m.id}`} className={`mtg-row mtg-body-row ${isStage ? "is-stage" : ""}`}>
                <div className="mtg-sticky mtg-l-cells">
                  <div className="mtg-title-cell">
                    {hasStages ? (
                      <button
                        type="button"
                        className="mt-caret"
                        aria-expanded={expanded}
                        aria-label={`${expanded ? "Collapse" : "Expand"} stages for ${m.case_no}`}
                        onClick={() => onToggleExpand(m.id)}
                      >
                        {expanded ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
                      </button>
                    ) : null}
                    <div style={{ minWidth: 0 }}>
                      {isStage ? (
                        <span className={`mt-name ${disp.finished ? "is-done" : ""}`}>{label}</span>
                      ) : (
                        <button
                          type="button"
                          className={`mt-row-link mt-name ${disp.finished ? "is-done" : ""}`}
                          onClick={() => onOpenMilestone(m.case_no)}
                        >
                          {label}
                        </button>
                      )}
                      {disp.finished && renderFinishedNote?.(disp.label, isStage ? s?.actual_end || null : m.completedOn)}
                      {hasStages && (
                        <button
                          type="button"
                          className="mt-stage-meta mt-stage-toggle"
                          aria-expanded={expanded}
                          onClick={() => onToggleExpand(m.id)}
                        >
                          {`${m.stages.length} ${m.stages.length === 1 ? "stage" : "stages"}${doneCount ? `, ${doneCount} done${!showClosed ? " (hidden)" : ""}` : ""}${row.pct > 0 ? ` · ${row.pct}%` : ""}`}
                        </button>
                      )}
                    </div>
                  </div>
                  <div style={{ color: isStage ? "var(--soft)" : "inherit" }}>{m.project_name}</div>
                  <div>
                    {isStage ? (
                      s?.owner_name || m.owner_name || "—"
                    ) : m.owner_name ? (
                      <button type="button" className="mt-row-link" onClick={() => onOpenOwner(m.owner_name || "")}>
                        {m.owner_name}
                      </button>
                    ) : (
                      "—"
                    )}
                  </div>
                  <div className="mtg-dates">
                    <div>{`${fmtDate(start)} – ${fmtDate(end)}`}</div>
                    {renderDateExtra?.(m, s)}
                  </div>
                  <div className="mtg-days">{safeDaysLabel(start, end)}</div>
                  <div className="mt-status-cell">
                    {renderStatusPill(disp)}
                    {renderStatusExtra?.(m, s)}
                  </div>
                </div>

                <div className="mtg-r-track" style={{ width: `${totalW}px` }}>
                  {cols.map((c) => (
                    <div key={c.key} className={`mtg-cell ${c.isOff ? "is-off" : ""}`} style={{ width: `${colW}px` }} />
                  ))}
                  {!isStage && renderCompareBar?.(m, pxFor)}
                  <div
                    className={`mtg-bar ${barTone}`}
                    style={{ left: `${x1}px`, width: `${bw}px` }}
                    title={`${label} · ${fmtDate(start)} – ${fmtDate(end)} · ${disp.label}${row.pct > 0 ? ` (${row.pct}%)` : ""}`}
                  >
                    {row.pct > 0 && <div className="mtg-bar-fill" style={{ width: `${row.pct}%` }} />}
                  </div>
                  {showToday && <div className="mtg-now" style={{ left: `${todayLeft}px` }} aria-hidden="true" />}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
