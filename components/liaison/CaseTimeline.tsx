"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import type { CaseTimelineData } from "@/lib/actions/liaison";
import { todayIST } from "@/lib/utils/date-utils";
import { SERIES } from "@/components/ui/charts/chartTheme";

/* Party colours come from the theme's chart series, in the printed chart's order: blue, amber, teal, then plum for joint work. */
const PALETTE = [SERIES[1], SERIES[3], SERIES[2], SERIES[0], SERIES[5], SERIES[4]];
const DAY = 22; // px per day column
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

const toUTC = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const diff = (a: string, b: string) => Math.round((toUTC(b) - toUTC(a)) / 86400000);
const short = (d: string | null) => (d ? `${d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]}` : "—");

function range(a: string | null, b: string | null) {
  if (!a || !b || a === b) return short(a || b);
  return a.slice(0, 7) === b.slice(0, 7) ? `${a.slice(8, 10)}–${short(b)}` : `${short(a)} – ${short(b)}`;
}

function partyKey(p: string | null) {
  return (p || "Unassigned").trim();
}

/** Gantt of one case's stages: bars coloured by who is responsible, milestones as diamonds, Sundays shaded, today marked. */
export function CaseTimeline({ data, showCaseLink = false }: { data: CaseTimelineData; showCaseLink?: boolean }) {
  const today = todayIST();
  const planned = data.stages.filter((s) => s.planned_start && s.planned_end);

  const { start, days, parties } = useMemo(() => {
    const starts = planned.map((s) => s.planned_start as string).sort();
    const ends = planned.map((s) => (s.actual_end && s.actual_end > (s.planned_end as string) ? s.actual_end : (s.planned_end as string))).sort();
    const first = starts[0];
    const last = ends[ends.length - 1];
    const list: string[] = [];
    if (first && last) {
      const n = Math.min(diff(first, last), 180);
      for (let i = 0; i <= n; i++) list.push(new Date(toUTC(first) + i * 86400000).toISOString().slice(0, 10));
    }
    // Joint parties (with "+" or "&") go last so single parties keep the first colours.
    const names = Array.from(new Set(data.stages.map((s) => partyKey(s.responsible_party))));
    names.sort((a, b) => Number(/[+&]/.test(a)) - Number(/[+&]/.test(b)));
    return { start: first, days: list, parties: new Map(names.map((n, i) => [n, PALETTE[i % PALETTE.length]])) };
  }, [planned, data.stages]);

  if (!planned.length || !start) {
    return <p className="text-[13.5px] text-muted">No planned dates on this case yet. Stages get dates when a case is opened from a process template.</p>;
  }

  const months: { label: string; span: number }[] = [];
  days.forEach((d) => {
    const label = `${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
    const m = months[months.length - 1];
    if (m && m.label === label) m.span++;
    else months.push({ label, span: 1 });
  });
  const todayIdx = diff(start, today);
  const doneCount = data.stages.filter((s) => s.status === "Done" || s.status === "Skipped").length;
  const lastEnd = days[days.length - 1];
  const behind = data.stages.filter((s) => s.status !== "Done" && s.status !== "Skipped" && s.planned_end && s.planned_end < today).length;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12.5px] text-subtle">
        <span><span className="text-muted">Period</span> {days.length} days, {short(start)} to {short(lastEnd)}</span>
        {data.route && <span><span className="text-muted">Route</span> {data.route}</span>}
        {data.id !== "tasks" && <span><span className="text-muted">Progress</span> {doneCount} of {data.stages.length} stages</span>}
        {behind > 0 && <span className="text-danger-text">{behind} behind plan</span>}
        {showCaseLink && data.id !== "tasks" && (
          <Link href={`/liaison/cases/${data.id}`} className="ml-auto font-medium text-primary hover:underline">
            Open case
          </Link>
        )}
      </div>

      <p className="mb-1.5 text-[12px] text-muted sm:hidden">Swipe the chart sideways to see all days.</p>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="min-w-max border-collapse text-[12.5px]">
          <thead>
            <tr className="bg-sunken text-left text-[12px] text-subtle">
              <th rowSpan={3} className="sticky left-0 z-[2] w-8 border-b border-r border-border bg-sunken px-2 py-1.5 font-medium">#</th>
              <th rowSpan={3} className="sticky left-8 z-[2] min-w-[150px] max-w-[170px] border-b border-r sm:min-w-[220px] sm:max-w-[260px] border-border bg-sunken px-2 py-1.5 font-medium">{data.id === "tasks" ? "Task" : "Activity"}</th>
              <th rowSpan={3} className="hidden whitespace-nowrap border-b border-r border-border px-2 py-1.5 font-medium sm:table-cell">{data.id === "tasks" ? "Owner" : "Responsibility"}</th>
              <th rowSpan={3} className="hidden whitespace-nowrap border-b border-r border-border px-2 py-1.5 font-medium sm:table-cell">Dates</th>
              <th rowSpan={3} className="hidden border-b border-r border-border px-2 py-1.5 font-medium sm:table-cell">Days</th>
              {months.map((m) => (
                <th key={m.label} colSpan={m.span} className="border-b border-r border-border px-1 py-1 text-center font-semibold text-heading">
                  {m.label}
                </th>
              ))}
            </tr>
            <tr className="bg-sunken text-center text-[11px] tabular-nums">
              {days.map((d, i) => (
                <th key={d} className={`border-b border-r border-border font-semibold ${i === todayIdx ? "bg-primary text-primary-foreground" : "text-heading"}`} style={{ width: DAY, minWidth: DAY, maxWidth: DAY }}>
                  {+d.slice(8, 10)}
                </th>
              ))}
            </tr>
            <tr className="bg-sunken text-center text-[10.5px] text-muted">
              {days.map((d) => (
                <th key={d} className="border-b border-r border-border font-normal" style={{ width: DAY, minWidth: DAY, maxWidth: DAY }}>{WEEKDAYS[new Date(toUTC(d)).getUTCDay()]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.stages.map((s) => {
              const closed = s.status === "Done" || s.status === "Skipped";
              const late = !closed && !!s.planned_end && s.planned_end < today;
              const color = parties.get(partyKey(s.responsible_party)) || PALETTE[0];
              const a = s.planned_start ? diff(start, s.planned_start) : -1;
              const b = s.planned_end ? diff(start, s.planned_end) : -1;
              const len = s.planned_start && s.planned_end ? diff(s.planned_start, s.planned_end) + 1 : null;
              return (
                <tr key={s.id} className={`border-b border-border last:border-0 ${s.is_milestone ? "font-semibold" : ""}`}>
                  <td className="sticky left-0 z-[1] border-r border-border bg-surface px-2 py-1.5 text-center tabular-nums text-muted">{s.seq}</td>
                  <td className="sticky left-8 z-[1] max-w-[170px] border-r sm:max-w-[260px] border-border bg-surface px-2 py-1.5">
                    <span className={`flex items-center gap-1.5 ${closed ? "text-subtle" : "text-foreground"}`}>
                      {closed && <Check className="h-3.5 w-3.5 shrink-0 text-success" aria-label="Done" />}
                      {s.href ? (
                        <Link href={s.href} className="line-clamp-2 hover:underline">{s.name}</Link>
                      ) : (
                        <span className="line-clamp-2">{s.name}</span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-[11.5px] font-normal text-muted sm:hidden">{range(s.planned_start, s.planned_end)}</span>
                  </td>
                  <td className="hidden whitespace-nowrap border-r border-border px-2 py-1.5 text-subtle sm:table-cell">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
                      {s.responsible_party || "—"}
                    </span>
                  </td>
                  <td className="hidden whitespace-nowrap border-r border-border px-2 py-1.5 tabular-nums text-subtle sm:table-cell">
                    {range(s.planned_start, s.planned_end)}
                  </td>
                  <td className="hidden border-r border-border px-2 py-1.5 text-center tabular-nums text-subtle sm:table-cell">{len ?? "—"}</td>
                  <td colSpan={days.length} className="relative h-10 p-0">
                    <div className="absolute inset-0" aria-hidden>
                      {days.map((d, i) => (
                        <span
                          key={d}
                          className={`absolute inset-y-0 border-r border-border ${new Date(toUTC(d)).getUTCDay() === 0 ? "bg-sunken" : ""} ${i === todayIdx ? "bg-primary/5" : ""}`}
                          style={{ left: i * DAY, width: DAY }}
                        />
                      ))}
                      {todayIdx >= 0 && todayIdx < days.length && <span className="absolute inset-y-0 w-px bg-primary/70" style={{ left: todayIdx * DAY + DAY / 2 }} />}
                    </div>
                    {a >= 0 && b >= a && (s.is_milestone && a === b ? (
                      <span
                        className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rotate-45"
                        style={{ left: a * DAY + DAY / 2, background: color }}
                        title={`${s.name}: ${short(s.planned_end)}`}
                      />
                    ) : (
                      <span
                        className={`absolute top-1/2 h-4 -translate-y-1/2 rounded ${late ? "ring-2 ring-danger ring-offset-1" : ""}`}
                        style={{ left: a * DAY + 3, width: (b - a + 1) * DAY - 6, background: color, opacity: closed ? 0.45 : 1 }}
                        title={`${s.name}: ${short(s.planned_start)} to ${short(s.planned_end)}`}
                      />
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-subtle">
        {Array.from(parties.entries()).map(([name, color]) => (
          <span key={name} className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-5 rounded-sm" style={{ background: color }} aria-hidden /> {name}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rotate-45 bg-subtle" aria-hidden /> Milestone</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 border border-border bg-sunken" aria-hidden /> Sunday</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-px bg-primary" aria-hidden /> Today</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-5 rounded-sm ring-2 ring-inset ring-danger" aria-hidden /> Behind plan</span>
      </div>
    </div>
  );
}

/** Dashboard card: pick an open case and see its timeline. */
export function CaseTimelinePanel({ timelines }: { timelines: CaseTimelineData[] }) {
  const [id, setId] = useState(timelines[0]?.id || "");
  const current = timelines.find((t) => t.id === id) || timelines[0];
  if (!current) {
    return (
      <section className="rounded-xl border border-border bg-surface shadow-sm">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-[15px] font-semibold text-heading">Timeline chart</h2>
        </div>
        <p className="p-4 text-[13.5px] text-muted">
          Nothing to plot yet. Open tasks with a due date, and cases opened from a process template, appear here as bars on a day-by-day chart.
        </p>
      </section>
    );
  }
  return (
    <section className="rounded-xl border border-border bg-surface shadow-sm">
      <div className="flex flex-col gap-2 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-heading">Timeline chart</h2>
          <p className="truncate text-[12.5px] text-muted">{current.id === "tasks" ? `${current.title} · ${current.project_name}` : `${current.case_no} · ${current.title} · ${current.project_name}`}</p>
        </div>
        {timelines.length > 1 && (
          <select
            aria-label="Case"
            value={current.id}
            onChange={(e) => setId(e.target.value)}
            className="h-10 w-full rounded-md border border-border bg-surface px-3 text-[16px] sm:h-9 sm:w-72 sm:text-[13.5px]"
          >
            {timelines.map((t) => (
              <option key={t.id} value={t.id}>{t.id === "tasks" ? t.title : `${t.case_no} · ${t.title}`}</option>
            ))}
          </select>
        )}
      </div>
      <div className="p-4">
        <CaseTimeline data={current} showCaseLink />
      </div>
    </section>
  );
}
