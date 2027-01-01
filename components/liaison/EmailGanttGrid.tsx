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
  disp: EmailGanttStatus;
}

export interface EmailGanttMilestone {
  id: string;
  case_no: string;
  title: string;
  project_name: string;
  owner_name: string | null;
  start: string;
  end: string;
  disp: EmailGanttStatus;
  stages: EmailGanttStage[];
  completedOn: string | null;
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
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const COL_W: Record<"month" | "week" | "day", number> = { month: 52, week: 38, day: 24 };

function toUtc(iso: string): Date {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`);
}

function diffDays(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86400000);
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
    const start = toUtc(bounds.min);
    const maxD = toUtc(bounds.max);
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
      // Align Monday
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
        const hName = holidayNames[s];
        cList.push({
          key: s,
          label: String(cur.getUTCDate()).padStart(2, "0"),
          group: `${MONTHS[cur.getUTCMonth()]} ${cur.getUTCFullYear()}`,
          isOff: offDays.has(cur.getUTCDay()) || holidays.has(s),
          holiday: hName,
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

    // Use the actual aligned grid start & end so Today and bars match column boundaries to the exact pixel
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
    return Math.max(0, Math.min(totalW, (diffDays(minDate, d) / totalDays) * totalW));
  };

  const todayD = toUtc(asOf);
  const showToday = todayD >= minDate && todayD <= endDate;
  const todayLeft = showToday ? pxFor(asOf) : 0;

  const flatRows = useMemo(() => {
    const out: Array<
      | { kind: "milestone"; m: EmailGanttMilestone; pct: number; visibleStages: EmailGanttStage[]; hasStages: boolean; expanded: boolean }
      | { kind: "stage"; m: EmailGanttMilestone; s: EmailGanttStage; pct: number }
    > = [];
    for (const m of milestones) {
      const hasStages = m.stages.length > 0;
      const doneStages = m.stages.filter((s) => s.disp.finished).length;
      const pct = m.disp.finished ? 100 : hasStages ? Math.round((doneStages / m.stages.length) * 100) : m.disp.label.toLowerCase().includes("progress") ? 45 : 0;
      const visibleStages = m.stages.filter((s) => showClosed || !s.disp.finished);
      const expanded = hasStages && isExpanded(m);
      out.push({ kind: "milestone", m, pct, visibleStages, hasStages, expanded });
      if (expanded) {
        for (const s of visibleStages) {
          const spct = s.disp.finished ? 100 : s.disp.label.toLowerCase().includes("progress") ? 50 : 0;
          out.push({ kind: "stage", m, s, pct: spct });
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

      <div className="mtg-split">
        {/* Sticky left info pane */}
        <div className="mtg-left">
          <div className="mtg-l-head">
            <span>Milestone / Stage</span>
            <span>Project</span>
            <span>Owner</span>
            <span>Planned dates</span>
            <span className="mtg-days-h">Days</span>
            <span>Status</span>
          </div>
          {flatRows.map((row) => {
            if (row.kind === "milestone") {
              const { m, hasStages, expanded, pct } = row;
              const doneCount = m.stages.filter((s) => s.disp.finished).length;
              return (
                <div key={`l-m-${m.id}`} className="mtg-l-row">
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
                      <button
                        type="button"
                        className={`mt-row-link mt-name ${m.disp.finished ? "is-done" : ""}`}
                        onClick={() => onOpenMilestone(m.case_no)}
                      >
                        {m.title}
                      </button>
                      {hasStages && (
                        <div className="mt-stage-meta">{`${m.stages.length} ${m.stages.length === 1 ? "stage" : "stages"}${doneCount ? `, ${doneCount} done${!showClosed ? " (hidden)" : ""}` : ""}${pct > 0 ? ` · ${pct}%` : ""}`}</div>
                      )}
                    </div>
                  </div>
                  <div>{m.project_name}</div>
                  <div>
                    {m.owner_name ? (
                      <button type="button" className="mt-row-link" onClick={() => onOpenOwner(m.owner_name || "")}>
                        {m.owner_name}
                      </button>
                    ) : (
                      "—"
                    )}
                  </div>
                  <div className="mtg-dates">{`${fmtDate(m.start)} – ${fmtDate(m.end)}`}</div>
                  <div className="mtg-days">{`${Math.max(1, diffDays(toUtc(m.start), toUtc(m.end)) + 1)}d`}</div>
                  <div>{renderStatusPill(m.disp)}</div>
                </div>
              );
            }
            const { m, s } = row;
            const stageLabel = s.name || s.title || "Stage";
            return (
              <div key={`l-s-${m.id}-${s.id}`} className="mtg-l-row is-stage">
                <div className="mtg-title-cell">
                  <span className={`mt-name ${s.disp.finished ? "is-done" : ""}`}>{stageLabel}</span>
                </div>
                <div style={{ color: "var(--soft)" }}>{m.project_name}</div>
                <div>{s.owner_name || m.owner_name || "—"}</div>
                <div className="mtg-dates">{`${fmtDate(s.sStart)} – ${fmtDate(s.sEnd)}`}</div>
                <div className="mtg-days">{`${Math.max(1, diffDays(toUtc(s.sStart), toUtc(s.sEnd)) + 1)}d`}</div>
                <div>{renderStatusPill(s.disp)}</div>
              </div>
            );
          })}
        </div>

        {/* Scrollable right Gantt grid */}
        <div className="mtg-right">
          <div className="mtg-grid-inner" style={{ width: `${totalW}px` }}>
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
            {flatRows.map((row) => {
              const isStage = row.kind === "stage";
              const start = isStage ? row.s.sStart : row.m.start;
              const end = isStage ? row.s.sEnd : row.m.end;
              const disp = isStage ? row.s.disp : row.m.disp;
              const x1 = pxFor(start);
              const x2 = pxFor(end);
              const bw = Math.max(8, x2 - x1);
              const barTone = disp.finished ? "is-done" : disp.lateDays > 0 ? "is-late" : disp.label.toLowerCase().includes("progress") ? "is-prog" : isStage ? "is-stage" : "";
              return (
                <div key={isStage ? `r-s-${row.m.id}-${row.s.id}` : `r-m-${row.m.id}`} className={`mtg-g-row ${isStage ? "is-stage" : ""}`}>
                  {cols.map((c) => (
                    <div key={c.key} className={`mtg-cell ${c.isOff ? "is-off" : ""}`} style={{ width: `${colW}px` }} />
                  ))}
                  <div
                    className={`mtg-bar ${barTone}`}
                    style={{ left: `${x1}px`, width: `${bw}px` }}
                    title={`${isStage ? (row.s.name || row.s.title || "Stage") : row.m.title} · ${fmtDate(start)} – ${fmtDate(end)} · ${disp.label}${row.pct > 0 ? ` (${row.pct}%)` : ""}`}
                  >
                    {row.pct > 0 && <div className="mtg-bar-fill" style={{ width: `${row.pct}%` }} />}
                  </div>
                </div>
              );
            })}
            {showToday && <div className="mtg-now" style={{ left: `${todayLeft}px` }} aria-hidden="true" />}
          </div>
        </div>
      </div>
    </div>
  );
}
