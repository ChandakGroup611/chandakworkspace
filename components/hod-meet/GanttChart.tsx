import React from "react";
import Link from "next/link";
import { fmtDate, ownerLabel } from "@/components/hod-meet/bits";
import { ScrollStart } from "@/components/hod-meet/ScrollStart";
import { hodStatusStyle, isDone, rollUp, type HodTaskRow } from "@/lib/hod-meet/constants";
import { todayIST } from "@/lib/utils/date-utils";
import { isWorkingDay, type HodCalendar } from "@/lib/hod-meet/workdays";

const day = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86400000);
const ROW = 36;
const LABEL = 280;
export const GANTT_SCALES = [
  { id: "day", label: "Days", px: 44 },
  { id: "week", label: "Weeks", px: 22 },
  { id: "month", label: "Months", px: 7 },
  { id: "quarter", label: "Quarters", px: 2.5 },
  { id: "year", label: "Years", px: 0.9 },
] as const;

type Milestone = { id: string; name: string; status: string; start_date: string | null; end_date: string | null };
type List = { id: string; name: string; milestone_id: string | null };
type Line = { kind: "list"; name: string } | { kind: "milestones" } | { kind: "task"; t: HodTaskRow };

/**
 * Gantt chart for one project: task lists as sections, a bar per task from start to due with its progress,
 * milestones as diamonds, arrows from a task to the tasks that wait for it, and a line for today.
 */
export function GanttChart({
  tasks,
  lists,
  milestones,
  dependencies,
  scale = "month",
  calendar = null,
  showBaseline = false,
  labels = false,
}: {
  tasks: HodTaskRow[];
  lists: List[];
  milestones: Milestone[];
  dependencies: { task_id: string; depends_on_id: string; dep_type?: string; lag_days?: number }[];
  scale?: string;
  calendar?: HodCalendar | null;
  showBaseline?: boolean;
  labels?: boolean;
}) {
  const px = (GANTT_SCALES.find((s) => s.id === scale) || GANTT_SCALES[1]).px;
  const today = todayIST();
  const dated = tasks.filter((t) => t.due_date || t.start_date);
  const undated = tasks.length - dated.length;
  const msDated = milestones.filter((m) => m.end_date || m.start_date);
  if (!dated.length && !msDated.length) return <p className="text-[13px] text-muted">No task here has a start or due date, so there is nothing to draw.</p>;

  const all = [...dated.flatMap((t) => [t.start_date, t.due_date]), ...msDated.flatMap((m) => [m.start_date, m.end_date]), today].filter(Boolean) as string[];
  const min = Math.min(...all.map(day)) - 7;
  const max = Math.max(...all.map(day)) + 14;
  const width = Math.max((max - min) * px + (labels ? 220 : 0), 600);
  const x = (v: number) => (v - min) * px;

  // rows: milestones first, then each task list with its tasks (sub-tasks right under their parent)
  const lines: Line[] = [];
  if (msDated.length) lines.push({ kind: "milestones" });
  const byParent = new Map<string, HodTaskRow[]>();
  dated.filter((t) => t.parent_task_id).forEach((t) => byParent.set(t.parent_task_id!, [...(byParent.get(t.parent_task_id!) || []), t]));
  const placed = new Set<string>();
  const push = (t: HodTaskRow) => {
    if (placed.has(t.id)) return;
    placed.add(t.id);
    lines.push({ kind: "task", t });
    (byParent.get(t.id) || []).sort(byStart).forEach(push);
  };
  const top = dated.filter((t) => !t.parent_task_id || !dated.some((p) => p.id === t.parent_task_id));
  const sections: { name: string; rows: HodTaskRow[] }[] = [
    ...lists.map((l) => ({ name: l.name, rows: top.filter((t) => t.tasklist_id === l.id) })),
    { name: "No task list", rows: top.filter((t) => !t.tasklist_id || !lists.some((l) => l.id === t.tasklist_id)) },
  ].filter((s) => s.rows.length);
  sections.forEach((s) => {
    if (sections.length > 1 || s.name !== "No task list") lines.push({ kind: "list", name: s.name });
    s.rows.sort(byStart).forEach(push);
  });
  const rowOf = new Map<string, number>();
  lines.forEach((l, i) => l.kind === "task" && rowOf.set(l.t.id, i));
  const height = lines.length * ROW;
  const taskById = new Map(dated.map((t) => [t.id, t]));

  // header ticks
  const ticks: { label: string; at: number }[] = [];
  const first = new Date(min * 86400000);
  if (scale === "day") {
    for (let v = min; v <= max; v++) {
      const d = new Date(v * 86400000);
      if (d.getUTCDay() === 1 || v === min) ticks.push({ label: d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }), at: v });
    }
  } else if (scale === "year") {
    for (let y = first.getUTCFullYear(); Date.UTC(y, 0, 1) / 86400000 <= max; y++) ticks.push({ label: String(y), at: Math.round(Date.UTC(y, 0, 1) / 86400000) });
  } else if (scale === "week") {
    const d = new Date(first);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    for (; d.getTime() / 86400000 <= max; d.setUTCDate(d.getUTCDate() + 7)) ticks.push({ label: d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }), at: Math.round(d.getTime() / 86400000) });
  } else {
    const stepM = scale === "quarter" ? 3 : 1;
    const d = new Date(Date.UTC(first.getUTCFullYear(), Math.floor(first.getUTCMonth() / stepM) * stepM, 1));
    for (; d.getTime() / 86400000 <= max; d.setUTCMonth(d.getUTCMonth() + stepM)) {
      const q = Math.floor(d.getUTCMonth() / 3) + 1;
      ticks.push({ label: scale === "quarter" ? `Q${q} ${String(d.getUTCFullYear()).slice(2)}` : d.toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }), at: Math.round(d.getTime() / 86400000) });
    }
  }

  // non-working days (weekly offs and the company's holidays), shaded on the day and week scales
  const offDays: number[] = [];
  if (calendar && (scale === "day" || scale === "week") && max - min < 2500) {
    const hs = new Set(calendar.holidays);
    for (let v = min; v <= max; v++) if (!isWorkingDay(new Date(v * 86400000).toISOString().slice(0, 10), calendar, hs)) offDays.push(v);
  }

  const bar = (t: HodTaskRow) => {
    const s = day(t.start_date || t.due_date!);
    const e = Math.max(day(t.due_date || t.start_date!), s) + 1;
    return { s: x(s), e: x(e) };
  };

  // a task that starts before something it waits for is due gets a warning outline
  const clash = new Set<string>();
  dependencies.forEach((d) => {
    const t = taskById.get(d.task_id);
    const p = taskById.get(d.depends_on_id);
    if (!t || !p || isDone(p.status)) return;
    // the date on each side that the link type ties together, plus the lag
    const type = d.dep_type || "FS";
    const from = type === "SS" || type === "SF" ? p.start_date || p.due_date : p.due_date || p.start_date;
    const to = type === "FF" || type === "SF" ? t.due_date || t.start_date : t.start_date || t.due_date;
    if (from && to && day(to) < day(from) + (d.lag_days || 0)) clash.add(t.id);
  });

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex">
        <div className="shrink-0 border-r border-border" style={{ width: LABEL }}>
          <div className="h-8 border-b border-border px-3 py-1.5 text-[12px] text-muted">Task</div>
          {lines.map((l, i) =>
            l.kind === "list" ? (
              <div key={`l${i}`} className="flex items-center truncate bg-surface-hover/60 px-3 text-[12.5px] font-semibold" style={{ height: ROW }}>{l.name}</div>
            ) : l.kind === "milestones" ? (
              <div key="ms" className="flex items-center px-3 text-[12.5px] font-semibold" style={{ height: ROW }}>Milestones</div>
            ) : (
              <Link key={l.t.id} href={`/hod-meet/tasks/${l.t.id}`} className="flex flex-col justify-center truncate border-b border-border/50 px-3 hover:bg-surface-hover" style={{ height: ROW, paddingLeft: l.t.parent_task_id ? 24 : 12 }} title={`${l.t.code} ${l.t.title}`}>
                <span className="truncate text-[12.5px] font-medium">{l.t.parent_task_id ? "↳ " : ""}{l.t.title}</span>
                <span className="truncate text-[11px] text-muted">{l.t.code} · {ownerLabel(l.t)}</span>
              </Link>
            ),
          )}
        </div>
        <ScrollStart left={x(day(today))} className="min-w-0 flex-1 overflow-x-auto">
          <div style={{ width }} className="relative">
            <div className="relative h-8 border-b border-border text-[11px] text-muted">
              {ticks.map((t) => (
                <span key={t.at} className="absolute top-0 h-full border-l border-border/60 pl-1 pt-1.5" style={{ left: x(t.at) }}>{t.label}</span>
              ))}
            </div>
            <svg width={width} height={height} className="block" role="img" aria-label="Gantt chart">
              <defs>
                <marker id="gantt-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0,0 L8,4 L0,8 z" fill="currentColor" className="text-subtle" />
                </marker>
              </defs>
              {offDays.map((v) => <rect key={`off${v}`} x={x(v)} y={0} width={px} height={height} className="fill-surface-hover" fillOpacity={0.8} />)}
              {ticks.map((t) => <line key={t.at} x1={x(t.at)} x2={x(t.at)} y1={0} y2={height} className="stroke-border" strokeOpacity={0.5} />)}
              {lines.map((l, i) => l.kind === "list" && <rect key={`b${i}`} x={0} y={i * ROW} width={width} height={ROW} className="fill-surface-hover" fillOpacity={0.5} />)}
              {/* milestones */}
              {lines.map((l, i) =>
                l.kind !== "milestones"
                  ? null
                  : msDated.map((m) => {
                      const cx = x(day(m.end_date || m.start_date!)) + px / 2;
                      const cy = i * ROW + ROW / 2;
                      const late = m.status !== "Completed" && (m.end_date || "") < today;
                      return (
                        <g key={m.id}>
                          <title>{`${m.name} · ${fmtDate(m.end_date || m.start_date)} · ${m.status}`}</title>
                          <rect x={cx - 6} y={cy - 6} width={12} height={12} transform={`rotate(45 ${cx} ${cy})`} className={m.status === "Completed" ? "fill-success-text" : late ? "fill-danger-text" : "fill-primary"} />
                        </g>
                      );
                    }),
              )}
              {/* dependency arrows: from the end of the task waited for to the start of the waiting task */}
              {dependencies.map((d) => {
                const a = taskById.get(d.depends_on_id);
                const b = taskById.get(d.task_id);
                const ra = rowOf.get(d.depends_on_id);
                const rb = rowOf.get(d.task_id);
                if (!a || !b || ra === undefined || rb === undefined) return null;
                const x1 = bar(a).e;
                const y1 = ra * ROW + ROW / 2;
                const x2 = bar(b).s;
                const y2 = rb * ROW + ROW / 2;
                const mid = Math.max(x1 + 8, Math.min(x2 - 8, x1 + 16));
                return <path key={`${d.task_id}-${d.depends_on_id}`} d={`M${x1},${y1} H${mid} V${y2} H${x2}`} fill="none" className={clash.has(b.id) ? "stroke-warning-text" : "stroke-subtle"} strokeWidth={1.25} markerEnd="url(#gantt-arrow)" />;
              })}
              {/* bars */}
              {lines.map((l, i) => {
                if (l.kind !== "task") return null;
                const t = l.t;
                const { s, e } = bar(t);
                const w = Math.max(e - s, 6);
                const late = !isDone(t.status) && !!t.due_date && t.due_date < today;
                const st = hodStatusStyle(t.status);
                const pct = isDone(t.status) ? 100 : rollUp(t) ?? 0;
                const y = i * ROW + 10;
                return (
                  <a key={t.id} href={`/hod-meet/tasks/${t.id}`}>
                    <title>{`${t.code} ${t.title}\n${t.start_date ? fmtDate(t.start_date) : "No start"} to ${fmtDate(t.due_date)} · ${t.status}${pct ? ` · ${pct}% done` : ""}${clash.has(t.id) ? "\nStarts before a task it waits for is due" : ""}`}</title>
                    <rect x={s} y={y} width={w} height={ROW - 20} rx={4} fill={late ? "var(--status-danger-bg, #fde2e2)" : st.backgroundColor} stroke={clash.has(t.id) ? "var(--status-warning-text, #b45309)" : late ? "var(--status-danger-border, #f5a3a3)" : st.borderColor} strokeWidth={clash.has(t.id) ? 2 : 1} />
                    {pct > 0 && <rect x={s} y={y} width={(w * pct) / 100} height={ROW - 20} rx={4} fill={st.color} fillOpacity={0.35} />}
                    {showBaseline && (t.baseline_due || t.baseline_start) && (() => {
                      const bs = x(day(t.baseline_start || t.baseline_due!));
                      const be = x(Math.max(day(t.baseline_due || t.baseline_start!), day(t.baseline_start || t.baseline_due!)) + 1);
                      return <rect x={bs} y={y + ROW - 18} width={Math.max(be - bs, 4)} height={4} rx={2} className="fill-subtle" fillOpacity={0.55}><title>{`Baseline: ${t.baseline_start ? fmtDate(t.baseline_start) : ""} to ${fmtDate(t.baseline_due)}`}</title></rect>;
                    })()}
                    {labels && (
                      <text x={s + w + 6} y={y + (ROW - 20) / 2 + 4} className="fill-subtle" fontSize={11}>
                        {`${t.code} · ${ownerLabel(t)} · ${fmtDate(t.due_date)}`}
                      </text>
                    )}
                  </a>
                );
              })}
              <line x1={x(day(today))} x2={x(day(today))} y1={0} y2={height} className="stroke-danger-text" strokeOpacity={0.7} strokeWidth={1.5} />
            </svg>
          </div>
        </ScrollStart>
      </div>
      <p className="border-t border-border px-3 py-2 text-[12px] text-muted">
        The red line is today.{showBaseline ? ` The thin grey line under a bar is its baseline; ${dated.filter((t) => t.baseline_due && t.due_date && t.due_date > t.baseline_due).length} of ${dated.filter((t) => t.baseline_due).length} tasks are now due later than planned.` : ""}{offDays.length ? " Shaded columns are weekly offs and holidays." : ""} Red bars are overdue, the darker part of a bar is the share done, and arrows run from a task to the tasks waiting for it. A bar outlined in amber breaks its link: for the usual link, it starts before the task it waits for is due (plus any lag).
        {undated ? ` ${undated} task${undated === 1 ? " has" : "s have"} no dates and ${undated === 1 ? "is" : "are"} not shown.` : ""}
      </p>
    </div>
  );
}

function byStart(a: HodTaskRow, b: HodTaskRow) {
  return (a.start_date || a.due_date || "").localeCompare(b.start_date || b.due_date || "") || a.code.localeCompare(b.code);
}
