"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Flag, Moon, Search, Sun } from "lucide-react";
import type { ReportSnapshot, SnapshotDailyActivity } from "@/lib/liaison/report-schedules";
import { escalatedLabel, escalationLink, type EscalationLevel } from "@/lib/liaison/escalation-rules";
import { MASTER_COLOR_HEX, type MasterColorKey } from "@/lib/liaison/constants";
import { daysAdded, extensionOf, finishedNote, inPeriod, periodLabel, periodRange, shiftPeriod, timelineProjects, type Period, type PeriodKind } from "@/lib/liaison/timeline-view";
import { buildPeriodReport, finishedStatuses, type ReportKind } from "@/lib/liaison/period-report";
import { MAIL_THEME, type ExportCard, type ExportDoc } from "@/lib/liaison/export/doc";
import { periodReportDoc } from "@/lib/liaison/export/period-doc";
import { DocView } from "./export/DocView";
import { ExportMenu } from "./export/ExportMenu";
import { mailActivityDoc, mailTimelineDoc } from "./export/mail-docs";
import "./report-snapshot.css";

type Tab = "timeline" | "report" | "period";
type ThemeMode = "light" | "dark";
type CardKey = "delayed" | "current" | "upcoming" | "core";
type StatusKey = "ns" | "open" | "prog" | "rev" | "hold" | "late" | "done";

const STATUS_META: { key: StatusKey; label: string }[] = [
  { key: "ns", label: "Not Started" },
  { key: "open", label: "Open" },
  { key: "prog", label: "In progress" },
  { key: "rev", label: "Under review" },
  { key: "hold", label: "On hold" },
  { key: "late", label: "Delayed" },
  { key: "done", label: "Completed" },
];

const CARD_LABEL: Record<CardKey, string> = {
  delayed: "Delayed milestones",
  current: "Current milestones",
  upcoming: "Upcoming milestones",
  core: "Core milestones",
};

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function fmtDate(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "—";
  const m = Number(iso.slice(5, 7)) - 1;
  return `${iso.slice(8, 10)} ${SHORT_MONTHS[m] || ""} ${iso.slice(0, 4)}`;
}

function diffDays(a: string, b: string): number {
  return Math.round(
    (new Date(`${b.slice(0, 10)}T00:00:00Z`).getTime() - new Date(`${a.slice(0, 10)}T00:00:00Z`).getTime()) / 86400000
  );
}

function normalizeStatusKey(raw?: string | null): StatusKey {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "completed" || s === "complete" || s === "done" || s === "closed") return "done";
  if (s.includes("hold")) return "hold";
  if (s.includes("review") || s.includes("waiting")) return "rev";
  if (s.includes("progress")) return "prog";
  if (s.includes("not started")) return "ns";
  if (s.includes("delay") || s.includes("late") || s.includes("behind") || s.includes("breach")) return "late";
  return "open";
}

/** The icon of a status in the master: by its name, else by its category, so a renamed status keeps a fitting icon. */
function iconForStatus(name: string, category?: string | null): StatusKey {
  if (/^done$/i.test(String(category || "").trim())) return "done";
  const byName = normalizeStatusKey(name);
  return byName === "open" && category ? normalizeStatusKey(category) : byName;
}

/** Work that is over (done, skipped or dropped) can't be late. */
const isOver = (raw: string) => /^(skipped|dropped)$/i.test(raw.trim());

interface RowStatus {
  key: string;
  iconKey: StatusKey;
  label: string;
  /** Colour picked for the status in the status master; null keeps this page's own colour for it. */
  color: string | null;
  finished: boolean;
  /** Days past the planned end, 0 when on time or finished. Shown next to the status, never instead of it. */
  lateDays: number;
}

const matchesStatus = (d: RowStatus, picked: string[]) => picked.includes(d.key) || (d.lateDays > 0 && picked.includes("delayed"));
const lateText = (n: number) => `Late by ${n} ${n === 1 ? "day" : "days"}`;
const masterPillStyle = (color: string | null) => (color ? ({ "--mc": color } as React.CSSProperties) : undefined);
const pillClass = (d: { iconKey: StatusKey; color: string | null }) => `mt-pill ${d.color ? "mt-p-master" : `mt-p-${d.iconKey}`}`;

function StatusPill({ d }: { d: RowStatus }) {
  return (
    <span className={pillClass(d)} style={{ flexShrink: 0, ...masterPillStyle(d.color) }}>
      {/* A finished line is struck through, so it needs no tick. */}
      {!d.finished && <StatusIcon k={d.iconKey} />}
      {d.label}
    </span>
  );
}

/** The stage's own owner, else its milestone's owner in lighter text. */
function StageOwner({ stage, milestoneOwner, onOpen }: { stage: { owner_name?: string | null }; milestoneOwner: string | null; onOpen: (owner: string) => void }) {
  const name = stage.owner_name || milestoneOwner;
  if (!name) return <span style={{ color: "var(--soft)" }}>—</span>;
  return (
    <button type="button" className="mt-row-link" style={stage.owner_name ? undefined : { color: "var(--soft)" }} title={stage.owner_name ? undefined : "Milestone owner"} onClick={() => onOpen(name)}>
      {name}
    </button>
  );
}

/** Under the planned dates of an extended line: its first end date and the days added since. */
function ExtendedNote({ line }: { line: { original_end?: string | null; extended_days?: number; end: string | null } }) {
  const ext = extensionOf({ original: line.original_end, end: line.end, days: line.extended_days });
  if (!ext) return null;
  return (
    <div className="mt-ext-note">
      Original end {fmtDate(ext.originalEnd)} <strong>{daysAdded(ext.days)}</strong>
    </div>
  );
}

/**
 * Opens the app's Escalate form for this line, or shows who was asked when the report was sent.
 * Escalating needs a sign-in, because this page does not know who is reading it.
 */
function EscalateLink({ id, name, levels, stagesEscalated = 0, finished, enabled }: { id: string; name: string; levels?: EscalationLevel[]; stagesEscalated?: number; finished: boolean; enabled?: boolean }) {
  const asked = levels?.length ? escalatedLabel(levels) : "";
  return (
    <>
      {enabled && (asked || !finished) && (
        <a className={`mt-esc ${asked ? "is-open" : ""}`} href={escalationLink(id)} target="_blank" rel="noopener noreferrer" aria-label={`${asked || "Escalate"}: ${name}, opens the app`}>
          <Flag size={13} aria-hidden="true" /> {asked || "Escalate"}
        </a>
      )}
      {stagesEscalated > 0 && <div className="mt-esc-note">{stagesEscalated} {stagesEscalated === 1 ? "stage" : "stages"} escalated</div>}
    </>
  );
}

/** One month, one week or all dates (when allLabel is given), with steps to the period before and after. */
function PeriodControl({ period, asOf, allLabel, onChange }: { period: Period; asOf: string; allLabel?: string; onChange: (p: Period) => void }) {
  const kinds: [PeriodKind, string][] = [["month", "Month"], ["week", "Week"]];
  if (allLabel) kinds.push(["all", allLabel]);
  return (
    <div className="mt-period">
      <div className="mt-seg" role="group" aria-label="Period">
        {kinds.map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            aria-pressed={period.kind === k}
            className={`mt-seg-btn ${period.kind === k ? "is-active" : ""}`}
            onClick={() => period.kind !== k && onChange({ kind: k, day: asOf })}
          >
            {lbl}
          </button>
        ))}
      </div>
      {period.kind !== "all" && (
        <div className="mt-period-step">
          <button type="button" className="mt-step" aria-label={`Previous ${period.kind}`} onClick={() => onChange(shiftPeriod(period, -1))}>
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <span aria-live="polite">{periodLabel(period)}</span>
          <button type="button" className="mt-step" aria-label={`Next ${period.kind}`} onClick={() => onChange(shiftPeriod(period, 1))}>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

type Plan = { start: string | null; end: string | null };

/** What changed between two plans, in plain words. Days are calendar days. */
function planChange(from: Plan, to: Plan): { text: string; tone: "later" | "earlier" | "same" } {
  const say = (word: string, a: string | null, b: string | null) => {
    if (a === b) return null;
    if (!a || !b) return { n: 0, text: `${word} date ${b ? "added" : "removed"}` };
    const n = diffDays(a, b);
    return n === 0 ? null : { n, text: `${word}s ${Math.abs(n)} ${Math.abs(n) === 1 ? "day" : "days"} ${n > 0 ? "later" : "earlier"}` };
  };
  const start = say("Start", from.start, to.start);
  const end = say("End", from.end, to.end);
  const parts = [end, start].filter((x): x is { n: number; text: string } => x !== null);
  if (parts.length === 0) return { text: "Same dates", tone: "same" };
  return { text: parts.map((x) => x.text).join(", "), tone: (parts.find((x) => x.n !== 0)?.n ?? 1) > 0 ? "later" : "earlier" };
}

function StatusIcon({ k }: { k: StatusKey }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {k === "ns" ? (
        <circle cx="12" cy="12" r="9.5" strokeDasharray="3.2 2.8" />
      ) : (
        <circle cx="12" cy="12" r="9.5" />
      )}
      {k === "open" && <path d="M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z" fill="currentColor" stroke="none" />}
      {k === "prog" && <path d="M12 6a6 6 0 0 1 0 12z" fill="currentColor" stroke="none" />}
      {k === "rev" && <path d="M12 7v5l3.5 2" />}
      {k === "hold" && <path d="M9.6 8.7v6.6M14.4 8.7v6.6" />}
      {k === "late" && <path d="M12 7v5.6M12 16.4v.2" />}
      {k === "done" && <path d="M7.8 12.4l2.9 2.9 5.6-6" />}
    </svg>
  );
}

function monthTicks(minIso: string, maxIso: string): { label: string; pct: number }[] {
  const start = new Date(`${minIso.slice(0, 10)}T00:00:00Z`);
  const end = new Date(`${maxIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return [];
  const totalMs = end.getTime() - start.getTime();
  const span = Math.round(totalMs / 86400000) + 1;
  if (span <= 45) {
    // One month or week: name days, not months.
    const every = span <= 8 ? 2 : 10;
    return Array.from({ length: Math.ceil(span / every) }, (_, i) => {
      const d = new Date(start.getTime() + i * every * 86400000).toISOString();
      return { label: `${d.slice(8, 10)} ${SHORT_MONTHS[Number(d.slice(5, 7)) - 1]}`, pct: ((i * every) / span) * 100 };
    });
  }
  const cur = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  const all: { label: string; pct: number }[] = [];
  while (cur <= end) {
    const pct = Math.max(0, Math.min(100, ((cur.getTime() - start.getTime()) / totalMs) * 100));
    all.push({ label: `${SHORT_MONTHS[cur.getUTCMonth()]} ${String(cur.getUTCFullYear()).slice(2)}`, pct });
    cur.setUTCMonth(cur.getUTCMonth() + 1);
  }
  const step = Math.max(1, Math.ceil(all.length / 5));
  return all.filter((_, i) => i % step === 0);
}

function stageSummaryText(stages: { status: string }[]): string {
  const n = stages.length;
  if (n === 0) return "";
  const doneCount = stages.filter((s) => normalizeStatusKey(s.status) === "done").length;
  const startedCount = stages.filter((s) => normalizeStatusKey(s.status) !== "ns").length;
  if (startedCount === 0) return `${n} ${n === 1 ? "stage" : "stages"}, none started`;
  if (doneCount === n) return `${n} ${n === 1 ? "stage" : "stages"}, all completed`;
  return `${n} ${n === 1 ? "stage" : "stages"}, ${doneCount} completed`;
}

function MultiFilter({
  id,
  nounPlural,
  allLabel,
  options,
  selected,
  openId,
  onToggleOpen,
  onChange,
  renderIcon,
}: {
  id: string;
  nounPlural: string;
  allLabel: string;
  options: { value: string; label: string; iconKey?: StatusKey; color?: string | null }[];
  selected: string[];
  openId: string | null;
  onToggleOpen: (id: string | null) => void;
  onChange: (next: string[]) => void;
  renderIcon?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const isOpen = openId === id;

  useEffect(() => {
    if (!isOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onToggleOpen(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onToggleOpen(null);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [isOpen, onToggleOpen]);

  const btnText =
    selected.length === 0
      ? allLabel
      : selected.length === 1
        ? options.find((o) => o.value === selected[0])?.label || selected[0]
        : `${selected.length} ${nounPlural}`;

  const toggleVal = (val: string) => {
    if (selected.includes(val)) onChange(selected.filter((x) => x !== val));
    else onChange([...selected, val]);
  };

  return (
    <div ref={ref} className="mt-ms">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        className={`mt-ms-btn ${selected.length > 0 ? "is-active" : ""}`}
        onClick={() => onToggleOpen(isOpen ? null : id)}
      >
        <span className="mt-ms-val">{btnText}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {isOpen && (
        <div className="mt-ms-panel" role="listbox" aria-multiselectable="true">
          <div className="mt-ms-list">
            {options.map((opt) => {
              const checked = selected.includes(opt.value);
              return (
                <label key={opt.value} className="mt-ms-opt">
                  <input type="checkbox" checked={checked} onChange={() => toggleVal(opt.value)} />
                  {renderIcon && opt.iconKey && (
                    <span style={{ color: opt.color || `var(--s-${opt.iconKey})`, display: "inline-flex" }}>
                      <StatusIcon k={opt.iconKey} />
                    </span>
                  )}
                  <span>{opt.label}</span>
                </label>
              );
            })}
          </div>
          <div className="mt-ms-foot">
            <button
              type="button"
              className="mt-ms-action"
              onClick={() => onChange(options.map((o) => o.value))}
            >
              Select all
            </button>
            <button type="button" className="mt-ms-action" onClick={() => onChange([])}>
              Clear
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function SessionCell({ kind, note }: { kind: string | null; note: string | null }) {
  if (!kind && !note) return <span style={{ color: "var(--soft)" }}>—</span>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {kind && <span className="mt-pill mt-p-open" style={{ alignSelf: "flex-start" }}>{kind}</span>}
      {note && <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 12 }}>{note}</div>}
    </div>
  );
}

function PlanCompare({ fromName, toName, from, to, showTo, stagesChanged }: { fromName: string; toName: string; from: Plan | null; to: Plan | null; showTo: boolean; stagesChanged?: boolean }) {
  const line = (name: string, p: Plan | null) => (
    <div className="mt-cmp-line">{p ? `${name}: ${fmtDate(p.start)} – ${fmtDate(p.end)}` : `Not in ${name.toLowerCase()}`}</div>
  );
  const change = from && to ? planChange(from, to) : null;
  return (
    <div className="mt-cmp-cell">
      {line(fromName, from)}
      {showTo && line(toName, to)}
      {change && <div className={`mt-cmp-diff is-${change.tone}`}>{change.tone === "same" && stagesChanged ? "Same dates, stages changed" : change.text}</div>}
    </div>
  );
}

function WasBar({ plan, bounds, name }: { plan: Plan; bounds: { min: string; span: number }; name: string }) {
  if (!plan.start || !plan.end) return null;
  const left = Math.max(0, Math.min(99, (diffDays(bounds.min, plan.start) / bounds.span) * 100));
  const width = Math.max(0.8, Math.min(100 - left, ((diffDays(plan.start, plan.end) + 1) / bounds.span) * 100));
  return <div className="mt-was" style={{ left: `${left}%`, width: `${width}%` }} title={`${name}: ${fmtDate(plan.start)} – ${fmtDate(plan.end)}`} />;
}

const THEME_STORAGE_KEY = "cw-mt-share-theme";

export function LiaisonReportSnapshot({
  snapshot,
  initialView,
}: {
  snapshot: ReportSnapshot | null;
  initialView?: string;
}) {
  const [theme, setTheme] = useState<ThemeMode>("light");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "light" || saved === "dark") {
        setTheme(saved);
      } else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
        setTheme("dark");
      }
    } catch {
      // Ignore storage access errors in restricted browsers.
    }
  }, []);

  const [tab, setTab] = useState<Tab>(
    initialView === "period" ? "period" : initialView === "report" || initialView === "daily-tracker" ? "report" : "timeline"
  );
  // Each tab keeps its own period. Both start on the report's month; a link into the Activity Report opens all dates.
  const thisMonth: Period = { kind: "month", day: snapshot?.as_of || "2026-01-01" };
  const allDates: Period = { ...thisMonth, kind: "all" };
  const [period, setPeriod] = useState<Period>(thisMonth);
  const [reportPeriod, setReportPeriod] = useState<Period>(thisMonth);
  /** The week or month of the weekly and monthly report; the email says which one it was sent for. */
  const [workPeriod, setWorkPeriod] = useState<{ kind: ReportKind; day: string }>(snapshot?.period || { kind: "week", day: thisMonth.day });

  const [search, setSearch] = useState("");
  /** One project at a time; nothing is listed until it is picked. */
  const [project, setProject] = useState(snapshot?.open_project || "");
  const [showClosed, setShowClosed] = useState(false);
  const [selMilestones, setSelMilestones] = useState<string[]>([]);
  const [selOwners, setSelOwners] = useState<string[]>([]);
  const [selStatuses, setSelStatuses] = useState<string[]>([]);
  const [selSessions, setSelSessions] = useState<string[]>([]);
  /** Version comparison: "" is off; the other side is a version number or "now" (the dates in this report). */
  const [cmpFrom, setCmpFrom] = useState("");
  const [cmpTo, setCmpTo] = useState("now");
  const [cmpChangedOnly, setCmpChangedOnly] = useState(false);
  const [selCard, setSelCard] = useState<CardKey | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [openFilter, setOpenFilter] = useState<string | null>(null);
  // Stages start closed; this holds the milestones the reader has clicked open (or shut).
  const [toggledIds, setToggledIds] = useState<Set<string>>(() => new Set());
  const [cameFromTimeline, setCameFromTimeline] = useState(false);

  // Status pills come from the status master, plus any other status still saved on this report's rows, plus Delayed.
  const activeStatuses = useMemo<{ key: string; label: string; iconKey: StatusKey; category: string; color: string | null }[]>(() => {
    const ms = snapshot?.master_statuses || [];
    const list: { key: string; label: string; iconKey: StatusKey; category: string; color: string | null }[] =
      ms.length > 0
        ? ms.map((s) => ({
            key: s.name.trim().toLowerCase(),
            label: s.name,
            iconKey: iconForStatus(s.name, s.category),
            category: s.category || "Open",
            color: MASTER_COLOR_HEX[s.color as MasterColorKey] || null,
          }))
        : STATUS_META.filter((s) => s.key !== "late").map((s) => ({
            key: s.label.toLowerCase(),
            label: s.label,
            iconKey: s.key,
            category: s.key === "done" ? "Done" : "Open",
            color: null,
          }));
    const saved = [
      ...(snapshot?.timelines || []).map((t) => t.status),
      ...(snapshot?.daily_activities || []).map((a) => a.stage_status || a.case_status),
    ];
    for (const raw of saved) {
      const label = String(raw || "").trim();
      const key = label.toLowerCase();
      if (!label || list.some((s) => s.key === key)) continue;
      const iconKey = normalizeStatusKey(label);
      list.push({ key, label, iconKey, category: iconKey === "done" ? "Done" : "Open", color: null });
    }
    if (!list.some((s) => s.key === "delayed")) {
      list.push({ key: "delayed", label: "Delayed", iconKey: "late", category: "Delayed", color: null });
    }
    return list;
  }, [snapshot]);

  const mapRowStatus = (raw: string | null | undefined, plannedEnd: string | null | undefined, asOf: string): RowStatus => {
    const label = String(raw || "").trim() || "Not Started";
    const match = activeStatuses.find((s) => s.key === label.toLowerCase());
    const iconKey = match ? match.iconKey : normalizeStatusKey(label);
    const finished = match?.category === "Done" || match?.category === "Dropped" || iconKey === "done" || isOver(label);
    const late = !finished && plannedEnd && /^\d{4}-\d{2}-\d{2}/.test(plannedEnd) ? Math.max(0, diffDays(plannedEnd, asOf)) : 0;
    return { key: label.toLowerCase(), iconKey, label: match ? match.label : label, color: match?.color || null, finished, lateDays: late };
  };

  const enrichedTimelines = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.timelines.map((t) => {
      const start = t.start_date || t.stages.map((s) => s.planned_start).find(Boolean) || snapshot.as_of;
      const end = t.target_date || t.stages.map((s) => s.planned_end).filter(Boolean).slice(-1)[0] || start;
      const disp = mapRowStatus(t.status, end, snapshot.as_of);
      const stages = t.stages.map((st) => {
        const sStart = st.planned_start || start;
        const sEnd = st.planned_end || st.actual_end || sStart;
        const sDisp = mapRowStatus(st.status, sEnd, snapshot.as_of);
        return { ...st, sStart, sEnd, disp: sDisp };
      });
      const lastDone = (t.stages.map((s) => s.actual_end).filter(Boolean) as string[]).sort().pop() || null;
      return { ...t, start, end, disp, stages, completedOn: disp.finished ? t.closed_on || lastDone : null };
    }).sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.case_no.localeCompare(b.case_no));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot, activeStatuses]);

  const projects = useMemo(() => {
    if (!snapshot) return [];
    const names = new Set<string>(snapshot.projects || []);
    for (const t of snapshot.timelines) if (t.project_name) names.add(t.project_name);
    for (const a of snapshot.daily_activities || []) if (a.project_name && a.project_name !== "—") names.add(a.project_name);
    return timelineProjects(
      Array.from(names, (name) => ({ id: name, name })),
      enrichedTimelines.map((t) => ({ project_id: t.project_name, closed: t.disp.finished }))
    );
  }, [snapshot, enrichedTimelines]);
  const allInProject = useMemo(() => enrichedTimelines.filter((t) => t.project_name === project), [enrichedTimelines, project]);
  /** What the cards, filters and list work on: the picked project, without closed milestones unless asked for. */
  const projectTimelines = useMemo(() => allInProject.filter((t) => showClosed || !t.disp.finished), [allInProject, showClosed]);
  const closedHidden = allInProject.length - projectTimelines.length;
  const projectActivities = useMemo(() => (snapshot?.daily_activities || []).filter((a) => a.project_name === project), [snapshot, project]);

  const milestoneOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of tab === "report" ? allInProject : projectTimelines) if (t.case_no) map.set(t.case_no, t.title || t.case_no);
    if (tab === "report") for (const a of projectActivities) if (a.case_no && !map.has(a.case_no)) map.set(a.case_no, a.case_title || a.case_no);
    return Array.from(map.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [tab, allInProject, projectTimelines, projectActivities]);

  const owners = useMemo(() => {
    const set = new Set<string>();
    for (const t of tab === "report" ? allInProject : projectTimelines) {
      if (t.owner_name) set.add(t.owner_name);
      for (const st of t.stages) if (st.owner_name) set.add(st.owner_name);
    }
    if (tab === "report") for (const a of projectActivities) if (a.user_name && a.user_name !== "—") set.add(a.user_name);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [tab, allInProject, projectTimelines, projectActivities]);

  const versionNos = useMemo(() => {
    const set = new Set<number>();
    for (const t of projectTimelines) for (const v of t.versions || []) set.add(v.no);
    return Array.from(set).sort((a, b) => a - b);
  }, [projectTimelines]);
  const versionName = (v: string) => (v === "now" ? "Current plan" : `Version ${v}`);

  // Both plans of every milestone and its stages. A milestone that never had one of the versions gets null.
  const comparison = useMemo(() => {
    if (!cmpFrom) return null;
    const map = new Map<string, { from: Plan | null; to: Plan | null; changed: boolean; stages: Map<string, { from: Plan | null; to: Plan | null }> }>();
    for (const t of enrichedTimelines) {
      const find = (v: string) => (t.versions || []).find((x) => String(x.no) === v) || null;
      const side = (v: string): Plan | null => {
        if (v === "now") return { start: t.start_date, end: t.target_date };
        const hit = find(v);
        return hit ? { start: hit.start, end: hit.end } : null;
      };
      const stageSide = (v: string, st: (typeof t.stages)[number]): Plan | null => {
        if (v === "now") return { start: st.planned_start, end: st.planned_end };
        const all = find(v)?.stages || [];
        const hit = all.find((x) => x.id === st.id) || all.find((x) => !x.id && x.name === st.name);
        return hit ? { start: hit.start, end: hit.end } : null;
      };
      const from = side(cmpFrom);
      const to = side(cmpTo);
      const stages = new Map(t.stages.map((st) => [st.id, { from: stageSide(cmpFrom, st), to: stageSide(cmpTo, st) }]));
      const differs = (a: Plan | null, b: Plan | null) => (a && b ? planChange(a, b).tone !== "same" : Boolean(a) !== Boolean(b));
      const comparable = Boolean(from && to);
      const changed = comparable && (differs(from, to) || Array.from(stages.values()).some((x) => differs(x.from, x.to)));
      map.set(t.id, { from, to, changed, stages });
    }
    return map;
  }, [enrichedTimelines, cmpFrom, cmpTo]);

  const timelineLookup = useMemo(() => {
    const byCase = new Map<string, { start: string; end: string; stages: Map<string, { start: string; end: string }> }>();
    for (const t of enrichedTimelines) {
      const stageMap = new Map<string, { start: string; end: string }>();
      for (const st of t.stages) {
        if (st.name) stageMap.set(st.name.toLowerCase(), { start: st.sStart, end: st.sEnd });
      }
      if (t.case_no) byCase.set(t.case_no, { start: t.start, end: t.end, stages: stageMap });
    }
    return byCase;
  }, [enrichedTimelines]);

  // Summary cards calculated strictly from snapshot data
  const summary = useMemo(() => {
    const ref = snapshot?.as_of || "";
    const pastEnd = projectTimelines
      .filter((t) => t.disp.lateDays > 0)
      .sort((a, b) => b.disp.lateDays - a.disp.lateDays);
    const underWay = projectTimelines
      .filter((t) => !t.disp.finished && t.disp.lateDays === 0 && t.start <= ref && t.end >= ref)
      .sort((a, b) => a.end.localeCompare(b.end));
    const toBegin = projectTimelines
      .filter((t) => !t.disp.finished && t.start > ref)
      .sort((a, b) => a.start.localeCompare(b.start));
    const core = projectTimelines
      .filter((t) => Boolean(t.is_core))
      .sort((a, b) => a.start.localeCompare(b.start));
    return { delayed: pastEnd, current: underWay, upcoming: toBegin, core };
  }, [projectTimelines, snapshot]);

  /** An activity's status, late against its stage's planned end (or its milestone's when it has no stage). */
  const activityRange = (a: SnapshotDailyActivity) => {
    const tl = a.case_no ? timelineLookup.get(a.case_no) : undefined;
    return (a.stage_name && tl ? tl.stages.get(a.stage_name.toLowerCase()) : undefined) || tl;
  };
  const activityStatus = (a: SnapshotDailyActivity, asOf: string) => mapRowStatus(a.stage_status || a.case_status, activityRange(a)?.end, asOf);

  // Rows after every filter except status. The status counts and the list both start here, so a pill's number is the rows it shows.
  const timelinesBeforeStatus = useMemo(() => {
    if (!snapshot) return [];
    const q = search.trim().toLowerCase();
    const cardIds = selCard ? new Set(summary[selCard].map((t) => t.id)) : null;
    return projectTimelines.filter((t) => {
      if (!inPeriod({ start: t.start, end: t.end, closed: t.disp.finished, completedOn: t.completedOn }, period, snapshot.as_of)) return false;
      if (cardIds && !cardIds.has(t.id)) return false;
      if (comparison && cmpChangedOnly && !comparison.get(t.id)?.changed) return false;
      if (selMilestones.length > 0 && !selMilestones.includes(t.case_no)) return false;
      if (selOwners.length > 0 && !selOwners.includes(t.owner_name || "") && !t.stages.some((st) => selOwners.includes(st.owner_name || ""))) return false;
      if (q) {
        const hay = `${t.project_name} ${t.case_no} ${t.title} ${t.owner_name || ""} ${t.stages.map((x) => `${x.name} ${x.owner_name || ""}`).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot, projectTimelines, period, selMilestones, selOwners, search, selCard, summary, comparison, cmpChangedOnly]);

  const activitiesBeforeStatus = useMemo<SnapshotDailyActivity[]>(() => {
    if (!snapshot) return [];
    const q = search.trim().toLowerCase();
    const days = periodRange(reportPeriod);
    return projectActivities.filter((a) => {
      if (days && (a.log_date < days.from || a.log_date > days.to)) return false;
      if (selMilestones.length > 0 && !selMilestones.includes(a.case_no)) return false;
      if (selOwners.length > 0 && !selOwners.includes(a.user_name)) return false;
      if (selSessions.length > 0) {
        const hasMatch =
          (selSessions.includes("1st") && (a.h1_note || a.h1_kind)) ||
          (selSessions.includes("2nd") && (a.h2_note || a.h2_kind)) ||
          (selSessions.includes("full") && (a.fd_note || a.fd_kind));
        if (!hasMatch) return false;
      }
      if (q) {
        const hay = `${a.project_name} ${a.case_no} ${a.case_title} ${a.stage_name || ""} ${a.user_name} ${a.h1_note || ""} ${a.h2_note || ""} ${a.fd_note || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot, projectActivities, reportPeriod, selMilestones, selOwners, selSessions, search]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    const rows =
      tab === "timeline"
        ? timelinesBeforeStatus.map((t) => t.disp)
        : activitiesBeforeStatus.map((a) => activityStatus(a, snapshot?.as_of || ""));
    for (const d of rows) for (const s of activeStatuses) if (matchesStatus(d, [s.key])) counts[s.key] = (counts[s.key] || 0) + 1;
    return counts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timelinesBeforeStatus, activitiesBeforeStatus, tab, activeStatuses, timelineLookup]);

  const filteredTimelines = useMemo(
    () => (selStatuses.length === 0 ? timelinesBeforeStatus : timelinesBeforeStatus.filter((t) => matchesStatus(t.disp, selStatuses))),
    [timelinesBeforeStatus, selStatuses]
  );
  const filteredActivities = useMemo(
    () => (selStatuses.length === 0 ? activitiesBeforeStatus : activitiesBeforeStatus.filter((a) => matchesStatus(activityStatus(a, snapshot?.as_of || ""), selStatuses))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activitiesBeforeStatus, selStatuses, activeStatuses, timelineLookup]
  );

  const bounds = useMemo(() => {
    const days = periodRange(period);
    if (days) return { min: days.from, max: days.to, span: diffDays(days.from, days.to) + 1 };
    const fallback = snapshot?.as_of || "2026-12-01";
    let min = fallback;
    let max = fallback;
    for (const t of projectTimelines) {
      for (const d of [t.start, t.end, ...t.stages.flatMap((s) => [s.sStart, s.sEnd]), ...(t.versions || []).filter((v) => String(v.no) === cmpFrom).flatMap((v) => [v.start, v.end])]) {
        if (d && /^\d{4}-\d{2}-\d{2}/.test(d)) {
          if (d < min) min = d;
          if (d > max) max = d;
        }
      }
    }
    const span = Math.max(14, diffDays(min, max) + 1);
    return { min, max, span };
  }, [projectTimelines, snapshot, cmpFrom, period]);

  const months = useMemo(() => monthTicks(bounds.min, bounds.max), [bounds]);
  const todayShown = Boolean(snapshot && snapshot.as_of >= bounds.min && snapshot.as_of <= bounds.max);
  /** A bar cut to the days on the calendar, or null when none of it falls there. */
  const barBox = (start: string, end: string, minWidth: number) => {
    if (end < bounds.min || start > bounds.max) return null;
    const from = start < bounds.min ? bounds.min : start;
    const to = end > bounds.max ? bounds.max : end;
    const left = Math.min(100 - minWidth, (diffDays(bounds.min, from) / bounds.span) * 100);
    return { left: `${left}%`, width: `${Math.max(minWidth, Math.min(100 - left, ((diffDays(from, to) + 1) / bounds.span) * 100))}%` };
  };
  const todayPct = snapshot ? Math.max(0, Math.min(100, (diffDays(bounds.min, snapshot.as_of) / bounds.span) * 100)) : 0;

  const tlHeadRef = useRef<HTMLTableCellElement>(null);
  const [nowLinePos, setNowLinePos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (tab !== "timeline" || !todayShown) {
      setNowLinePos(null);
      return;
    }
    const update = () => {
      const th = tlHeadRef.current;
      if (!th) {
        setNowLinePos(null);
        return;
      }
      const pad = 12;
      const innerW = Math.max(0, th.offsetWidth - pad * 2);
      setNowLinePos({
        top: th.offsetHeight,
        left: th.offsetLeft + pad + (innerW * todayPct) / 100,
      });
    };
    update();
    window.addEventListener("resize", update);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && tlHeadRef.current) {
      ro = new ResizeObserver(update);
      ro.observe(tlHeadRef.current);
    }
    return () => {
      window.removeEventListener("resize", update);
      ro?.disconnect();
    };
  }, [tab, todayPct, todayShown, filteredTimelines.length, toggledIds]);

  const toggleStatusPill = (k: string) => {
    setSelStatuses((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  };

  // A card lists exactly the milestones it counts, so it starts from clean filters. Pressing it again shows all.
  const toggleCard = (k: CardKey) => {
    const next = selCard === k ? null : k;
    resetFilters();
    setSelCard(next);
    // The cards count the whole project, so the list shows all dates while one is pressed.
    if (next) setPeriod(allDates);
    setTab("timeline");
    if (!next) return;
    window.requestAnimationFrame(() => {
      const el = listRef.current;
      // On phones the list sits below the fold; bring it up so the press has a visible result.
      if (!el || el.getBoundingClientRect().top < window.innerHeight * 0.75) return;
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
    });
  };

  const resetFilters = () => {
    setSelCard(null);
    setCmpFrom("");
    setCmpTo("now");
    setCmpChangedOnly(false);
    setSearch("");
    setPeriod(thisMonth);
    setReportPeriod(thisMonth);
    setSelMilestones([]);
    setSelOwners([]);
    setSelStatuses([]);
    setSelSessions([]);
    setOpenFilter(null);
  };

  const pickProject = (name: string) => {
    resetFilters();
    setProject(name);
    setCameFromTimeline(false);
  };

  const toggleClosed = (on: boolean) => {
    setShowClosed(on);
    setSelCard(null);
    // A closed project has no button any more, so it can't stay picked.
    if (!on && projects.find((p) => p.name === project)?.closed) pickProject("");
  };

  // Always inside the picked project: all its activities, or one milestone's, or one owner's.
  const drillToActivity = (opts: { milestone?: string; owner?: string; stageQuery?: string }) => {
    setSelCard(null);
    setSelStatuses([]);
    setSelSessions([]);
    setSelMilestones(opts.milestone ? [opts.milestone] : []);
    setSelOwners(opts.owner ? [opts.owner] : []);
    setSearch(opts.stageQuery || "");
    setReportPeriod(allDates);
    setOpenFilter(null);
    setCameFromTimeline(true);
    setTab("report");
  };

  // Back to the project alone, without the milestone or owner that was opened.
  const backToTimeline = () => {
    setSelOwners([]);
    setSelMilestones([]);
    setSelStatuses([]);
    setSelSessions([]);
    setSearch("");
    setCameFromTimeline(false);
    setTab("timeline");
  };

  const workDoc = useMemo(() => {
    if (!snapshot || !project || tab !== "period") return null;
    const finished = finishedStatuses(snapshot.master_statuses);
    const report = buildPeriodReport({ project, timelines: snapshot.timelines, activities: snapshot.daily_activities || [], period: workPeriod, asOf: snapshot.as_of, finished });
    const since = snapshot.activities_since;
    return periodReportDoc(report, {
      theme: MAIL_THEME,
      asOf: snapshot.as_of,
      statusColor: (raw) => activeStatuses.find((x) => x.key === raw.trim().toLowerCase())?.color || null,
      note: since && report.from < since ? `This report holds activities from ${fmtDate(since)}` : undefined,
    });
  }, [snapshot, project, tab, workPeriod, activeStatuses]);

  const toggleExpand = (id: string) => {
    setToggledIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (!snapshot) {
    return (
      <div className={`mt-root ${theme === "dark" ? "th-dark" : "th-light"}`}>
        <div className="mt-head-band">
          <div className="mt-container mt-head-inner">
            <span className="mt-logo" role="img" aria-label="Chandak Group" />
          </div>
        </div>
        <div className="mt-container mt-main">
          <div className="mt-table-card mt-empty">
            <h1 className="mt-title" style={{ fontSize: 24, marginBottom: 8 }}>Report link expired or unavailable</h1>
            <p style={{ margin: 0 }}>
              This read-only Liaison Tracker report link is invalid or older than 30 days. Open the latest email from Chandak Workspace for an updated link.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const emptyTimeline = !allInProject.length
    ? "This project has no approved milestones in this report."
    : !projectTimelines.length
      ? "Every milestone in this project is closed. Turn on Show closed to see them."
      : period.kind === "all"
        ? "No milestones match these filters."
        : `No milestones match these filters in ${periodLabel(period)}. Try All dates.`;
  const more = (n: number) => (n > 1 ? ` +${n - 1} more` : "");
  const { delayed, current, upcoming, core } = summary;
  const cards: { key: CardKey; detail: string }[] = [
    {
      key: "delayed",
      detail: delayed.length
        ? `${delayed[0].title}, ${delayed[0].disp.lateDays} ${delayed[0].disp.lateDays === 1 ? "day" : "days"} late${more(delayed.length)}`
        : "Nothing is late",
    },
    {
      key: "current",
      detail: current.length ? `${current[0].title}, due ${fmtDate(current[0].end)}${more(current.length)}` : "None planned for today",
    },
    {
      key: "upcoming",
      detail: upcoming.length ? `Next starts ${fmtDate(upcoming[0].start)}` : "None still to start",
    },
    {
      key: "core",
      detail: core.length ? `${core[0].title}${more(core.length)}` : "No core milestones",
    },
  ];

  const countText =
    tab === "timeline"
      ? `Showing ${filteredTimelines.length} of ${allInProject.length} ${allInProject.length === 1 ? "milestone" : "milestones"} in ${project}, ${period.kind === "all" ? "all dates" : periodLabel(period)}${closedHidden > 0 ? `. ${closedHidden} closed ${closedHidden === 1 ? "milestone is" : "milestones are"} hidden` : ""}`
      : `Showing ${filteredActivities.length} of ${projectActivities.length} activity records in ${project}${snapshot.activities_since ? `. This report holds activities from ${fmtDate(snapshot.activities_since)}${snapshot.activities_cut ? ", and older ones were left out because there were too many" : ""}` : ""}`;

  // A search that matches a stage opens its milestone, so the match can be seen.
  const stagesOpen = (t: (typeof filteredTimelines)[number]) => {
    const q = search.trim().toLowerCase();
    return (q !== "" && t.stages.some((st) => st.name.toLowerCase().includes(q))) !== toggledIds.has(t.id);
  };

  /** The open tab as a file: same cards, rows and filters as on the screen. */
  const buildExport = ({ allStages }: { allStages: boolean }): ExportDoc => {
    if (workDoc) return workDoc;
    const names = (label: string, values: string[]) => (values.length ? [`${label}: ${values.join(", ")}`] : []);
    const filters = [
      ...(tab === "timeline" && selCard ? [`Only ${CARD_LABEL[selCard].toLowerCase()}`] : []),
      ...names("Milestones", selMilestones.map((v) => milestoneOptions.find((o) => o.value === v)?.label || v)),
      ...names("Owners", selOwners),
      ...names("Statuses", selStatuses.map((v) => activeStatuses.find((x) => x.key === v)?.label || v)),
      ...(tab === "report" ? names("Sessions", selSessions.map((v) => ({ "1st": "1st Half", "2nd": "2nd Half", full: "Full Day" })[v] || v)) : []),
      ...names("Search", search.trim() ? [search.trim()] : []),
      ...(tab === "timeline" && comparison ? [`Comparing ${versionName(cmpFrom)} with ${versionName(cmpTo).toLowerCase()}${cmpChangedOnly ? ", changed milestones only" : ""}`] : []),
    ];
    const docCards: ExportCard[] = cards.map((c) => ({ value: String(summary[c.key].length), label: CARD_LABEL[c.key], detail: c.detail, late: c.key === "delayed" && summary.delayed.length > 0 }));
    const base = { project, asOf: snapshot.as_of, filters, count: countText, cards: docCards };
    if (tab === "report") {
      const r = periodRange(reportPeriod);
      return mailActivityDoc({
        ...base,
        period: r ? periodLabel(reportPeriod) : snapshot.activities_since ? "Last 90 days" : "All dates",
        rows: filteredActivities.map((a) => ({ a, status: activityStatus(a, snapshot.as_of), plan: activityRange(a) })),
      });
    }
    const compareText = (from: Plan | null | undefined, to: Plan | null | undefined, stagesChanged = false) => {
      const side = (name: string, p: Plan | null | undefined) => (p ? `${name}: ${fmtDate(p.start)} – ${fmtDate(p.end)}` : `Not in ${name.toLowerCase()}`);
      const change = from && to ? planChange(from, to) : null;
      return [side(versionName(cmpFrom), from), ...(cmpTo === "now" ? [] : [side(versionName(cmpTo), to)]), ...(change ? [change.tone === "same" && stagesChanged ? "Same dates, stages changed" : change.text] : [])];
    };
    return mailTimelineDoc({
      ...base,
      period: periodLabel(period),
      ticks: months,
      todayPct: todayShown ? todayPct : null,
      empty: emptyTimeline,
      lines: filteredTimelines.map((t) => {
        const cmp = comparison?.get(t.id);
        return {
          name: t.title,
          note: stageSummaryText(t.stages),
          project: t.project_name,
          owner: t.owner_name,
          start: t.start,
          end: t.end,
          plannedEnd: t.target_date,
          originalEnd: t.original_end,
          extendedDays: t.extended_days,
          status: t.disp,
          completedOn: t.completedOn,
          compare: cmp ? compareText(cmp.from, cmp.to, cmp.changed) : [],
          bar: barBox(t.start, t.end, 0.8),
          stages: (allStages || stagesOpen(t) ? t.stages.filter((st) => showClosed || !st.disp.finished) : []).map((st) => ({
            name: st.name,
            owner: st.owner_name || null,
            responsible: st.responsible_party,
            start: st.sStart,
            end: st.sEnd,
            plannedEnd: st.planned_end,
            originalEnd: st.original_end,
            extendedDays: st.extended_days,
            status: st.disp,
            completedOn: st.actual_end,
            compare: cmp?.from && cmp.to ? compareText(cmp.stages.get(st.id)?.from, cmp.stages.get(st.id)?.to) : [],
            bar: barBox(st.sStart, st.sEnd, 0.8),
          })),
        };
      }),
    });
  };

  return (
    <div className={`mt-root ${theme === "dark" ? "th-dark" : "th-light"}`}>
      {/* 1. Header band */}
      <header className="mt-head-band">
        <div className="mt-container mt-head-inner">
          <span className="mt-logo" role="img" aria-label="Chandak Group" />
          <div className="mt-head-meta">
            <span className="mt-meta-pill">As of <strong>{fmtDate(snapshot.as_of)}</strong></span>
            <span className="mt-meta-pill">No sign-in required</span>
            <span className="mt-meta-pill">Link expires {fmtDate(snapshot.expires_at.slice(0, 10))}</span>
            <div className="mt-theme-seg" role="group" aria-label="Theme">
              <button
                type="button"
                aria-pressed={theme === "light"}
                className={`mt-theme-opt ${theme === "light" ? "is-active" : ""}`}
                onClick={() => {
                  setTheme("light");
                  try { window.localStorage.setItem(THEME_STORAGE_KEY, "light"); } catch { /* ignore */ }
                }}
              >
                <Sun size={14} aria-hidden="true" />
                <span>Light</span>
              </button>
              <button
                type="button"
                aria-pressed={theme === "dark"}
                className={`mt-theme-opt ${theme === "dark" ? "is-active" : ""}`}
                onClick={() => {
                  setTheme("dark");
                  try { window.localStorage.setItem(THEME_STORAGE_KEY, "dark"); } catch { /* ignore */ }
                }}
              >
                <Moon size={14} aria-hidden="true" />
                <span>Dark</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="mt-container mt-main">
        {/* 2. Title + 3 Summary Cards */}
        <section className="mt-hero" aria-label="Overview">
          <div>
            <p className="mt-eyebrow">Chandak Workspace, Liaison Tracker</p>
            <h1 className="mt-title">Project Milestone Tracker</h1>
            <div className="mt-underline" aria-hidden="true" />
          </div>
          {/* The weekly and monthly report has its own numbers, for its week or month. */}
          {tab !== "period" && <div className="mt-kpi-grid">
            {cards.map((c) => (
              <button
                key={c.key}
                type="button"
                aria-pressed={selCard === c.key}
                disabled={!project}
                className={`mt-kpi-card ${selCard === c.key ? "is-selected" : ""}`}
                onClick={() => toggleCard(c.key)}
              >
                <span className={`mt-kpi-num ${c.key === "delayed" && summary.delayed.length > 0 ? "is-late" : ""}`}>
                  {project ? summary[c.key].length : "—"}
                </span>
                <span className="mt-kpi-text">
                  <span className="mt-kpi-label">{CARD_LABEL[c.key]}</span>
                  <span className="mt-kpi-detail">{project ? c.detail : "Choose a project"}</span>
                </span>
              </button>
            ))}
          </div>}
        </section>

        {/* 3. Project: open ones as buttons, closed ones on request */}
        <div className="mt-projects">
          <div className="mt-proj-list" role="group" aria-label="Project">
            {projects.filter((p) => showClosed || !p.closed || p.name === project).map((p) => (
              <button key={p.id} type="button" aria-pressed={project === p.name} className={`mt-proj ${project === p.name ? "is-active" : ""}`} onClick={() => pickProject(p.name)}>
                {p.name}
                {p.closed && <span className="mt-proj-tag">Closed</span>}
              </button>
            ))}
          </div>
          <label className="mt-cmp-check">
            <input type="checkbox" role="switch" checked={showClosed} onChange={(e) => toggleClosed(e.target.checked)} />
            <span>Show closed</span>
          </label>
        </div>

        {/* 4. Tabs */}
        <div className="mt-tabs-bar">
          <div className="mt-tabs" role="tablist" aria-label="Report views">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "timeline"}
              className={`mt-tab ${tab === "timeline" ? "is-active" : ""}`}
              onClick={() => {
                if (cameFromTimeline) backToTimeline();
                else setTab("timeline");
              }}
            >
              Project Timeline
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "report"}
              className={`mt-tab ${tab === "report" ? "is-active" : ""}`}
              onClick={() => {
                setSelCard(null);
                setTab("report");
              }}
            >
              Activity Report
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "period"}
              className={`mt-tab ${tab === "period" ? "is-active" : ""}`}
              onClick={() => {
                if (cameFromTimeline) backToTimeline();
                setSelCard(null);
                setTab("period");
              }}
            >
              Weekly / Monthly
            </button>
          </div>
          {tab === "timeline" && (
            <div className="mt-hint">
              Select any milestone, stage or owner to open its Activity Report
            </div>
          )}
        </div>

        {!project ? (
          <div className="mt-table-card mt-empty">
            <p style={{ margin: 0 }}>
              {projects.some((p) => showClosed || !p.closed) ? "Choose a project above to see its milestones and activities." : projects.length ? "Every project is closed. Turn on Show closed to see them." : "This report has no projects."}
            </p>
          </div>
        ) : workDoc ? (
        <>
          <div className="mt-filter-row1">
            <PeriodControl period={workPeriod} asOf={snapshot.as_of} onChange={(p) => p.kind !== "all" && setWorkPeriod({ kind: p.kind, day: p.day })} />
            <ExportMenu skin="mail" build={buildExport} />
          </div>
          <DocView doc={workDoc} skin="mail" />
        </>
        ) : (
        <>
        {tab === "report" && cameFromTimeline && (
          <div style={{ marginBottom: 12 }}>
            <button type="button" className="mt-btn-outline" onClick={backToTimeline}>
              <ArrowLeft size={14} aria-hidden="true" />
              Back to {project} timeline
            </button>
          </div>
        )}

        {/* 5. Filter row 1 */}
        <div className="mt-filter-row1">
          {tab === "report" ? (
            <PeriodControl period={reportPeriod} asOf={snapshot.as_of} allLabel={snapshot.activities_since ? "90 days" : "All dates"} onChange={setReportPeriod} />
          ) : (
            <PeriodControl
              period={period}
              asOf={snapshot.as_of}
              allLabel="All dates"
              onChange={(p) => {
                setSelCard(null);
                setPeriod(p);
              }}
            />
          )}
          <div className="mt-search-wrap">
            <Search size={15} className="mt-search-ico" aria-hidden="true" />
            <input
              id="mt-search"
              type="search"
              className="mt-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search milestone, stage, note…"
              aria-label="Search milestone, stage, note"
            />
          </div>
          <button type="button" className="mt-btn-outline" onClick={resetFilters}>
            Reset filters
          </button>
          <ExportMenu skin="mail" build={buildExport} stagesOption={tab === "timeline"} />
        </div>

        {/* 5. Filter row 2: multi-select dropdowns */}
        <div className="mt-filter-row2">
          <MultiFilter
            id="milestone"
            nounPlural="milestones"
            allLabel="All milestones"
            options={milestoneOptions}
            selected={selMilestones}
            openId={openFilter}
            onToggleOpen={setOpenFilter}
            onChange={setSelMilestones}
          />
          <MultiFilter
            id="owner"
            nounPlural="owners"
            allLabel="All owners"
            options={owners.map((o) => ({ value: o, label: o }))}
            selected={selOwners}
            openId={openFilter}
            onToggleOpen={setOpenFilter}
            onChange={setSelOwners}
          />
          <MultiFilter
            id="status"
            nounPlural="statuses"
            allLabel="All statuses"
            options={activeStatuses.map((s) => ({ value: s.key, label: s.label, iconKey: s.iconKey, color: s.color }))}
            selected={selStatuses}
            openId={openFilter}
            onToggleOpen={setOpenFilter}
            onChange={setSelStatuses}
            renderIcon
          />
          {tab === "report" && (
            <MultiFilter
              id="session"
              nounPlural="sessions"
              allLabel="All sessions"
              options={[
                { value: "1st", label: "1st Half" },
                { value: "2nd", label: "2nd Half" },
                { value: "full", label: "Full Day" },
              ]}
              selected={selSessions}
              openId={openFilter}
              onToggleOpen={setOpenFilter}
              onChange={setSelSessions}
            />
          )}
        </div>

        {tab === "timeline" && versionNos.length > 0 && (
          <div className="mt-cmp" role="group" aria-label="Compare versions">
            <label className="mt-cmp-field">
              <span>Compare</span>
              <select
                className="mt-cmp-select"
                value={cmpFrom}
                onChange={(e) => {
                  setCmpFrom(e.target.value);
                  if (e.target.value === cmpTo) setCmpTo("now");
                  if (!e.target.value) setCmpChangedOnly(false);
                }}
              >
                <option value="">Choose a version</option>
                {versionNos.map((n) => (
                  <option key={n} value={String(n)}>{`Version ${n}${n === 1 ? " (first plan)" : ""}`}</option>
                ))}
              </select>
            </label>
            {cmpFrom && (
              <>
                <label className="mt-cmp-field">
                  <span>with</span>
                  <select className="mt-cmp-select" value={cmpTo} onChange={(e) => setCmpTo(e.target.value)}>
                    <option value="now">Current plan</option>
                    {versionNos.filter((n) => String(n) !== cmpFrom).map((n) => (
                      <option key={n} value={String(n)}>{`Version ${n}${n === 1 ? " (first plan)" : ""}`}</option>
                    ))}
                  </select>
                </label>
                <label className="mt-cmp-check">
                  <input type="checkbox" checked={cmpChangedOnly} onChange={(e) => setCmpChangedOnly(e.target.checked)} />
                  <span>Show only changed milestones</span>
                </label>
                <span className="mt-cmp-sum" aria-live="polite">
                  {`${Array.from(comparison?.values() || []).filter((x) => x.changed).length} of ${projectTimelines.length} milestones changed`}
                </span>
                <button type="button" className="mt-ms-action" onClick={() => { setCmpFrom(""); setCmpTo("now"); setCmpChangedOnly(false); }}>
                  Stop comparing
                </button>
              </>
            )}
          </div>
        )}

        {/* 7. Status row (driven dynamically from liaison_task_statuses master + Delayed) */}
        <div className="mt-status-row" aria-label="Filter by status">
          {activeStatuses.map((s) => {
            const active = selStatuses.includes(s.key);
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={active}
                className={`${pillClass(s)} mt-pill-btn ${active ? "is-selected" : ""}`}
                style={masterPillStyle(s.color)}
                onClick={() => toggleStatusPill(s.key)}
              >
                <StatusIcon k={s.iconKey} />
                <span>{s.label}</span>
                <span className="mt-pill-count">{statusCounts[s.key] || 0}</span>
              </button>
            );
          })}
        </div>

        {/* 8. Count + legend */}
        <div ref={listRef} className="mt-count-legend">
          <span>
            {countText}
          </span>
          {tab === "timeline" && (
            <div className="mt-legend">
              <span className="mt-lg-item"><span className="mt-sw-bar" /> Milestone</span>
              <span className="mt-lg-item"><span className="mt-sw-stage" /> Stage</span>
              {comparison && <span className="mt-lg-item"><span className="mt-sw-was" /> {versionName(cmpFrom)}</span>}
              <span className="mt-lg-item"><span className="mt-sw-late" /> Past planned end</span>
              <span className="mt-lg-item"><span className="mt-sw-now" /> {fmtDate(snapshot.as_of)}</span>
            </div>
          )}
        </div>

        {/* 9. Table Card (Desktop table + Tablet/Mobile native cards) */}
        <section className="mt-table-card is-cards">
          {tab === "timeline" ? (
            <>
              <div className="mt-mobile-cards" aria-label="Milestones list">
                {filteredTimelines.length === 0 ? (
                  <div className="mt-m-card mt-empty">
                    <p style={{ margin: "0 0 12px" }}>{emptyTimeline}</p>
                    <button type="button" className="mt-btn-outline" onClick={resetFilters}>
                      Reset filters
                    </button>
                  </div>
                ) : (
                  filteredTimelines.map((t) => {
                    const hasStages = t.stages.length > 0;
                    const isExpanded = stagesOpen(t);
                    const bar = barBox(t.start, t.end, 1.2);
                    const stages = t.stages.filter((st) => showClosed || !st.disp.finished);
                    return (
                      <div key={`m-${t.id}`} className="mt-m-card">
                        <div className="mt-m-top">
                          <div style={{ minWidth: 0 }}>
                            <div>
                              <button
                                type="button"
                                className={`mt-row-link mt-name ${t.disp.finished ? "is-done" : ""}`}
                                onClick={() => drillToActivity({ milestone: t.case_no })}
                              >
                                {t.title}
                              </button>
                              {t.disp.finished && <div className="mt-stage-meta">{finishedNote(t.disp.label, t.completedOn)}</div>}
                            </div>
                          </div>
                          <div style={{ flexShrink: 0, textAlign: "right" }}>
                            <StatusPill d={t.disp} />
                            {t.disp.lateDays > 0 && <div className="mt-late-note">{lateText(t.disp.lateDays)}</div>}
                            <EscalateLink id={t.id} name={t.title} levels={t.escalated} stagesEscalated={t.stages.filter((x) => x.escalated?.length).length} finished={t.disp.finished} enabled={snapshot?.can_escalate} />
                          </div>
                        </div>
                        <div className="mt-m-meta">
                          <button type="button" className="mt-row-link" onClick={() => drillToActivity({})}>
                            {t.project_name}
                          </button>
                          <span aria-hidden="true">·</span>
                          {t.owner_name ? (
                            <button type="button" className="mt-row-link" onClick={() => drillToActivity({ owner: t.owner_name || "" })}>
                              {t.owner_name}
                            </button>
                          ) : (
                            <span>—</span>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="mt-date-nowrap">{fmtDate(t.start)} – {fmtDate(t.end)}</span>
                        </div>
                        <ExtendedNote line={{ ...t, end: t.target_date }} />
                        <div className="mt-track">
                          {bar && <div className={`mt-bar ${t.disp.lateDays > 0 ? "is-late" : ""}`} style={bar} />}
                          {todayShown && <div className="mt-m-now" style={{ left: `${todayPct}%` }} aria-hidden="true" />}
                        </div>
                        {hasStages && (
                          <>
                            <button
                              type="button"
                              className="mt-m-stage-btn"
                              aria-expanded={isExpanded}
                              onClick={() => toggleExpand(t.id)}
                            >
                              <span>{isExpanded ? "Hide" : "Show"} {t.stages.length} {t.stages.length === 1 ? "stage" : "stages"}</span>
                              {isExpanded ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
                            </button>
                            {isExpanded && (
                              <div className="mt-m-stages">
                                {stages.map((st) => (
                                  <div key={`ms-${st.id}`} className="mt-m-stage-row">
                                    <div style={{ minWidth: 0 }}>
                                      <button
                                        type="button"
                                        className={`mt-row-link ${st.disp.finished ? "is-done" : ""}`}
                                        style={{ fontWeight: 500, minWidth: 0, textAlign: "left" }}
                                        onClick={() => drillToActivity({ milestone: t.case_no, stageQuery: st.name })}
                                      >
                                        {st.name}
                                      </button>
                                      {st.disp.finished && <div className="mt-stage-meta">{finishedNote(st.disp.label, st.actual_end)}</div>}
                                      <div className="mt-stage-meta">
                                        <span className="mt-date-nowrap">{fmtDate(st.sStart)} – {fmtDate(st.sEnd)}</span>
                                        <ExtendedNote line={{ ...st, end: st.planned_end }} />
                                      </div>
                                      <div className="mt-stage-meta">
                                        <StageOwner stage={st} milestoneOwner={t.owner_name} onOpen={(owner) => drillToActivity({ owner })} />
                                      </div>
                                    </div>
                                    <div style={{ flexShrink: 0, textAlign: "right" }}>
                                      <StatusPill d={st.disp} />
                                      {st.disp.lateDays > 0 && <div className="mt-late-note">{lateText(st.disp.lateDays)}</div>}
                                      <EscalateLink id={st.id} name={st.name} levels={st.escalated} finished={t.disp.finished || st.disp.finished} enabled={snapshot?.can_escalate} />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
              <div className="mt-table-scroll mt-desktop-only">
              {nowLinePos && (
                <div
                  className="mt-now-overlay"
                  style={{ left: nowLinePos.left, top: nowLinePos.top }}
                  aria-hidden="true"
                />
              )}
              <table className="mt-table is-timeline">
                <thead>
                  <tr>
                    <th style={{ width: "29%" }}>Milestone / Stage</th>
                    <th style={{ width: "8%" }}>Project</th>
                    <th style={{ width: "11%" }}>Owner</th>
                    <th style={{ width: "18%" }}>Planned dates</th>
                    <th style={{ width: "12%" }}>Status</th>
                    <th ref={tlHeadRef} style={{ width: "22%" }}>
                      <div className="mt-cal-head">
                        {months.map((m) => (
                          <span
                            key={m.label}
                            className={`mt-cal-tick ${m.pct < 8 ? "is-first" : m.pct > 85 ? "is-last" : ""}`}
                            style={{ left: `${m.pct}%` }}
                          >
                            {m.label}
                          </span>
                        ))}
                      </div>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTimelines.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="mt-empty">
                        <p style={{ margin: "0 0 12px" }}>{emptyTimeline}</p>
                        <button type="button" className="mt-btn-outline" onClick={resetFilters}>
                          Reset filters
                        </button>
                      </td>
                    </tr>
                  ) : (
                    filteredTimelines.map((t) => {
                      const hasStages = t.stages.length > 0;
                      const isExpanded = stagesOpen(t);
                      const cmp = comparison?.get(t.id);
                      const bar = barBox(t.start, t.end, 0.8);
                      const stages = t.stages.filter((st) => showClosed || !st.disp.finished);
                      return (
                        <React.Fragment key={t.id}>
                          <tr>
                            <td>
                              <div className="mt-ms-cell">
                                {hasStages ? (
                                  <button
                                    type="button"
                                    className="mt-caret"
                                    aria-expanded={isExpanded}
                                    aria-label={`${isExpanded ? "Collapse" : "Expand"} stages for ${t.case_no}`}
                                    onClick={() => toggleExpand(t.id)}
                                  >
                                    {isExpanded ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
                                  </button>
                                ) : (
                                  <span style={{ width: 28, flexShrink: 0 }} aria-hidden="true" />
                                )}
                                <div style={{ minWidth: 0 }}>
                                  <button
                                    type="button"
                                    className={`mt-row-link mt-name ${t.disp.finished ? "is-done" : ""}`}
                                    onClick={() => drillToActivity({ milestone: t.case_no })}
                                  >
                                    {t.title}
                                  </button>
                                  {t.disp.finished && <div className="mt-stage-meta">{finishedNote(t.disp.label, t.completedOn)}</div>}
                                  {hasStages && (
                                    <button
                                      type="button"
                                      className="mt-stage-meta mt-stage-toggle"
                                      aria-expanded={isExpanded}
                                      onClick={() => toggleExpand(t.id)}
                                    >
                                      {stageSummaryText(t.stages)}{isExpanded && stages.length < t.stages.length ? " (hidden)" : ""}
                                    </button>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="mt-row-link"
                                style={{ fontWeight: 500 }}
                                onClick={() => drillToActivity({})}
                              >
                                {t.project_name}
                              </button>
                            </td>
                            <td>
                              {t.owner_name ? (
                                <button
                                  type="button"
                                  className="mt-row-link"
                                  onClick={() => drillToActivity({ owner: t.owner_name || "" })}
                                >
                                  {t.owner_name}
                                </button>
                              ) : (
                                <span style={{ color: "var(--soft)" }}>—</span>
                              )}
                            </td>
                            <td className="mt-date-nowrap">
                              {fmtDate(t.start)} – {fmtDate(t.end)}
                              <ExtendedNote line={{ ...t, end: t.target_date }} />
                              {cmp && <PlanCompare fromName={versionName(cmpFrom)} toName={versionName(cmpTo)} from={cmp.from} to={cmp.to} showTo={cmpTo !== "now"} stagesChanged={cmp.changed} />}
                            </td>
                            <td>
                              <div className="mt-status-cell">
                                <StatusPill d={t.disp} />
                                {t.disp.lateDays > 0 && (
                                  <div className="mt-late-note">{lateText(t.disp.lateDays)}</div>
                                )}
                                <EscalateLink id={t.id} name={t.title} levels={t.escalated} stagesEscalated={t.stages.filter((x) => x.escalated?.length).length} finished={t.disp.finished} enabled={snapshot?.can_escalate} />
                              </div>
                            </td>
                            <td className="mt-tl-cell">
                              <div className="mt-track-box">
                                {cmp?.from?.start && cmp.from.end && <WasBar plan={cmp.from} bounds={bounds} name={versionName(cmpFrom)} />}
                                <div className="mt-track">
                                  {bar && <div className={`mt-bar ${t.disp.lateDays > 0 ? "is-late" : ""}`} style={bar} title={`${t.title}: ${fmtDate(t.start)} – ${fmtDate(t.end)}`} />}
                                </div>
                                {todayShown && <div className="mt-now-line" style={{ left: `${todayPct}%` }} aria-hidden="true" />}
                              </div>
                            </td>
                          </tr>
                          {hasStages && isExpanded && stages.map((st) => {
                            const sBar = barBox(st.sStart, st.sEnd, 0.8);
                            return (
                              <tr key={st.id} className="mt-row-stage">
                                <td style={{ paddingLeft: 48 }}>
                                  <button
                                    type="button"
                                    className={`mt-row-link ${st.disp.finished ? "is-done" : ""}`}
                                    style={{ fontWeight: 500, fontSize: 13 }}
                                    onClick={() => drillToActivity({ milestone: t.case_no, stageQuery: st.name })}
                                  >
                                    {st.name}
                                  </button>
                                  {st.disp.finished && <div className="mt-stage-meta">{finishedNote(st.disp.label, st.actual_end)}</div>}
                                  {st.responsible_party && <div className="mt-stage-meta">Responsible: {st.responsible_party}</div>}
                                </td>
                                <td style={{ color: "var(--soft)" }}>
                                  <button
                                    type="button"
                                    className="mt-row-link"
                                    onClick={() => drillToActivity({})}
                                  >
                                    {t.project_name}
                                  </button>
                                </td>
                                <td>
                                  <StageOwner stage={st} milestoneOwner={t.owner_name} onOpen={(owner) => drillToActivity({ owner })} />
                                </td>
                                <td className="mt-date-nowrap" style={{ color: "var(--soft)" }}>
                                  {fmtDate(st.sStart)} – {fmtDate(st.sEnd)}
                                  <ExtendedNote line={{ ...st, end: st.planned_end }} />
                                  {cmp && cmp.from && cmp.to && (
                                    <PlanCompare
                                      fromName={versionName(cmpFrom)}
                                      toName={versionName(cmpTo)}
                                      from={cmp.stages.get(st.id)?.from || null}
                                      to={cmp.stages.get(st.id)?.to || null}
                                      showTo={cmpTo !== "now"}
                                    />
                                  )}
                                </td>
                                <td>
                                  <StatusPill d={st.disp} />
                                  {st.disp.lateDays > 0 && (
                                    <div className="mt-late-note">{lateText(st.disp.lateDays)}</div>
                                  )}
                                  <EscalateLink id={st.id} name={st.name} levels={st.escalated} finished={t.disp.finished || st.disp.finished} enabled={snapshot?.can_escalate} />
                                </td>
                                <td className="mt-tl-cell">
                                  <div className="mt-track-box" style={{ height: 34 }}>
                                    <div className="mt-track is-stage">
                                      {sBar && <div className="mt-bar is-stage" style={sBar} title={`${st.name}: ${fmtDate(st.sStart)} – ${fmtDate(st.sEnd)}`} />}
                                    </div>
                                    {todayShown && <div className="mt-now-line" style={{ left: `${todayPct}%` }} aria-hidden="true" />}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            </>
          ) : (
            <>
              <div className="mt-mobile-cards" aria-label="Activity records list">
                {filteredActivities.length === 0 ? (
                  <div className="mt-m-card mt-empty">
                    <p style={{ margin: "0 0 12px" }}>No activity records match the selected filters</p>
                    <button type="button" className="mt-btn-outline" onClick={backToTimeline}>
                      <ArrowLeft size={14} aria-hidden="true" />
                      Back to project timeline
                    </button>
                  </div>
                ) : (
                  filteredActivities.map((a) => {
                    const barRange = activityRange(a);
                      const disp = activityStatus(a, snapshot.as_of);
                    return (
                      <div key={`ma-${a.id}`} className="mt-m-card">
                        <div className="mt-m-top">
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 12, color: "var(--gold)" }}>
                              {fmtDate(a.log_date)} · {a.project_name}
                            </div>
                            <div className="mt-name" style={{ marginTop: 2 }}>
                              {a.case_title || "—"}
                            </div>
                            {a.stage_name && <div className="mt-stage-meta">{a.stage_name}</div>}
                          </div>
                          <div style={{ flexShrink: 0, textAlign: "right" }}>
                            <StatusPill d={disp} />
                            {disp.lateDays > 0 && <div className="mt-late-note">{lateText(disp.lateDays)}</div>}
                          </div>
                        </div>
                        <div className="mt-m-meta" style={{ marginBottom: 0 }}>
                          <span>{a.user_name}</span>
                          {barRange && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="mt-date-nowrap">Planned {fmtDate(barRange.start)} – {fmtDate(barRange.end)}</span>
                            </>
                          )}
                          {a.extended_due && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Due {a.extended_due}</span>
                            </>
                          )}
                        </div>
                        {(a.h1_note || a.h2_note || a.fd_note || a.h1_kind || a.h2_kind || a.fd_kind) && (
                          <div className="mt-m-sessions">
                            {(a.h1_kind || a.h1_note) && <div><strong>1st Half:</strong> {[a.h1_kind, a.h1_note].filter(Boolean).join(": ")}</div>}
                            {(a.h2_kind || a.h2_note) && <div><strong>2nd Half:</strong> {[a.h2_kind, a.h2_note].filter(Boolean).join(": ")}</div>}
                            {(a.fd_kind || a.fd_note) && <div><strong>Full Day:</strong> {[a.fd_kind, a.fd_note].filter(Boolean).join(": ")}</div>}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
              <div className="mt-table-scroll mt-desktop-only">
              <table className="mt-table is-activity">
                <thead>
                  <tr>
                    <th>Activity date</th>
                    <th>Project</th>
                    <th style={{ minWidth: 210 }}>Milestone &amp; Stage</th>
                    <th>Status</th>
                    <th>Planned dates</th>
                    <th>Owner</th>
                    <th style={{ minWidth: 150 }}>1st Half</th>
                    <th style={{ minWidth: 140 }}>2nd Half</th>
                    <th style={{ minWidth: 130 }}>Full Day</th>
                    <th>Original / Extended due</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredActivities.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="mt-empty">
                        <p style={{ margin: "0 0 12px" }}>No activity records match the selected filters</p>
                        <button
                          type="button"
                          className="mt-btn-outline"
                          onClick={backToTimeline}
                        >
                          <ArrowLeft size={14} aria-hidden="true" />
                          Back to project timeline
                        </button>
                      </td>
                    </tr>
                  ) : (
                    filteredActivities.map((a) => {
                      const barRange = activityRange(a);
                      const disp = activityStatus(a, snapshot.as_of);
                      return (
                        <tr key={a.id}>
                          <td className="mt-date-nowrap">
                            <div style={{ fontWeight: 600 }}>{fmtDate(a.log_date)}</div>
                          </td>
                          <td style={{ fontWeight: 600 }}>{a.project_name}</td>
                          <td>
                            {a.case_title ? (
                              <div style={{ fontWeight: 600 }}>{a.case_title}</div>
                            ) : (
                              <span style={{ color: "var(--soft)" }}>—</span>
                            )}
                            {a.stage_name && (
                              <div className="mt-stage-meta">{a.stage_name}</div>
                            )}
                          </td>
                          <td>
                            <StatusPill d={disp} />
                            {disp.lateDays > 0 && <div className="mt-late-note">{lateText(disp.lateDays)}</div>}
                          </td>
                          <td className="mt-date-nowrap">
                            {barRange ? `${fmtDate(barRange.start)} – ${fmtDate(barRange.end)}` : <span style={{ color: "var(--soft)" }}>—</span>}
                          </td>
                          <td style={{ color: "var(--soft)" }}>{a.user_name}</td>
                          <td><SessionCell kind={a.h1_kind} note={a.h1_note} /></td>
                          <td><SessionCell kind={a.h2_kind} note={a.h2_note} /></td>
                          <td><SessionCell kind={a.fd_kind} note={a.fd_note} /></td>
                          <td className="mt-date-nowrap" style={{ color: "var(--soft)" }}>{a.extended_due || "—"}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            </>
          )}
        </section>

        </>
        )}
      </main>
    </div>
  );
}
