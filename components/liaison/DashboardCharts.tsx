"use client";

import React, { useState } from "react";
import Link from "next/link";
import { SERIES, STATUS_COLOR } from "@/components/ui/charts/chartTheme";
import type { LiaisonAnalytics } from "@/lib/actions/liaison";

/* Validated pairs (light surface): blue/amber for the trend lines; done/on time/overdue = success, blue, danger. */
const BLUE = SERIES[1];
const AMBER = SERIES[3];
const DONE = STATUS_COLOR.success;
const LATE = STATUS_COLOR.danger;

function Panel({ title, sub, children, table }: { title: string; sub?: string; children: React.ReactNode; table: React.ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="rounded-xl border border-border bg-surface shadow-sm">
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-heading">{title}</h2>
          {sub && <p className="text-[12.5px] text-muted">{sub}</p>}
        </div>
        <button type="button" onClick={() => setAsTable((v) => !v)} className="shrink-0 text-[12.5px] font-medium text-primary hover:underline">
          {asTable ? "Show chart" : "Show table"}
        </button>
      </div>
      <div className="p-4">{asTable ? table : children}</div>
    </section>
  );
}

function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-subtle">
      {items.map(([label, color]) => (
        <span key={label} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} aria-hidden />
          {label}
        </span>
      ))}
    </div>
  );
}

type CellV = string | number | { v: string | number; href: string };
const cellNode = (c: CellV) => (typeof c === "object" ? <Link href={c.href} className="hover:underline">{c.v}</Link> : c);

function SimpleTable({ head, rows }: { head: string[]; rows: CellV[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[13px]">
        <thead className="border-b border-border bg-sunken text-[12px] font-semibold text-subtle">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`px-3 py-2 font-semibold ${i ? "text-right" : ""}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-border last:border-0">
              {r.map((c, j) => (
                <td key={j} className={`py-2 pr-3 ${j ? "text-right tabular-nums" : "text-foreground"}`}>{cellNode(c)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const empty = (msg: string) => <p className="py-8 text-center text-[13px] text-muted">{msg}</p>;

/** Horizontal stacked bars (HTML): one row per item, segments with a 2px surface gap, hover shows the numbers. Each row and segment opens its list. */
function StackedBars({ data, keys, href }: { data: Record<string, string | number>[]; keys: [string, string, string][]; href: (row: Record<string, string | number>, key?: string) => string }) {
  const max = Math.max(1, ...data.map((r) => keys.reduce((n, [k]) => n + Number(r[k] || 0), 0)));
  return (
    <ul className="space-y-2.5">
      {data.map((r) => {
        const total = keys.reduce((n, [k]) => n + Number(r[k] || 0), 0);
        const tip = `${r.name}: ` + keys.map(([k, label]) => `${label} ${r[k]}`).join(", ");
        return (
          <li key={String(r.id ?? r.name)} className="group grid grid-cols-[minmax(0,9rem)_1fr_2.5rem] items-center gap-3 text-[13px]" title={tip}>
            <Link href={href(r)} className="truncate text-foreground hover:underline">{String(r.name)}</Link>
            <span className="flex h-3.5 gap-[2px] overflow-hidden rounded" style={{ width: `${(total / max) * 100}%`, minWidth: total ? 6 : 0 }}>
              {keys.map(([k, label, color]) =>
                Number(r[k]) > 0 ? (
                  <Link key={k} href={href(r, k)} aria-label={`${r.name}: ${label} ${r[k]}`} className="h-full first:rounded-l last:rounded-r hover:opacity-80" style={{ flex: Number(r[k]), background: color }} />
                ) : null
              )}
            </span>
            <Link href={href(r)} className="text-right tabular-nums text-subtle hover:underline">{total}</Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Two-series weekly line chart in plain SVG, with a hover readout per week. */
function TrendChart({ data, link }: { data: { week: string; to: string; label: string; created: number; completed: number }[]; link: (kind: "created" | "completed", w: { week: string; to: string }) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const W = 560, H = 190, L = 28, R = 24, T = 10, B = 24;
  const max = Math.max(1, ...data.flatMap((d) => [d.created, d.completed]));
  const top = Math.ceil(max / 2) * 2;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, data.length - 1);
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const path = (k: "created" | "completed") => data.map((d, i) => `${i ? "L" : "M"}${x(i)},${y(d[k])}`).join(" ");
  const ticks = [0, top / 2, top];
  const h = hover !== null ? data[hover] : null;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full cursor-pointer" role="img" aria-label="Tasks created and completed per week. Click a week to open its tasks." onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--border-subtle)" />
            <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--text-muted)">{t}</text>
          </g>
        ))}
        {data.map((d, i) => (
          <text key={d.label} x={x(i)} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--text-muted)">{d.label}</text>
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--border-subtle)" strokeWidth={1.5} />}
        <path d={path("created")} fill="none" stroke={BLUE} strokeWidth={2} />
        <path d={path("completed")} fill="none" stroke={AMBER} strokeWidth={2} />
        {data.map((d, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={y(d.created)} r={4} fill={BLUE} stroke="var(--bg-surface)" strokeWidth={2} />
            <circle cx={x(i)} cy={y(d.completed)} r={4} fill={AMBER} stroke="var(--bg-surface)" strokeWidth={2} />
            <rect x={x(i) - (W - L - R) / data.length / 2} y={T} width={(W - L - R) / data.length} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setPinned((p) => (p === i ? null : i))} />
          </g>
        ))}
      </svg>
      {h && pinned === null && (
        <div className="pointer-events-none absolute top-0 rounded-md border border-border bg-surface px-2.5 py-1.5 text-[12px] shadow-md" style={{ left: `${(x(hover!) / W) * 100}%`, transform: "translateX(-50%)" }}>
          <p className="font-semibold text-heading">Week of {h.label}</p>
          <p className="text-subtle">Created {h.created} · Completed {h.completed}</p>
          <p className="text-muted">Click to open the tasks</p>
        </div>
      )}
      {pinned !== null && data[pinned] && (
        <div className="absolute top-0 z-10 rounded-md border border-border bg-surface px-3 py-2 text-[12.5px] shadow-md" style={{ left: `${(x(pinned) / W) * 100}%`, transform: "translateX(-50%)" }}>
          <p className="font-semibold text-heading">Week of {data[pinned].label}</p>
          <Link href={link("created", data[pinned])} className="block text-primary hover:underline">Created: {data[pinned].created} →</Link>
          <Link href={link("completed", data[pinned])} className="block text-primary hover:underline">Completed: {data[pinned].completed} →</Link>
          <button type="button" onClick={() => setPinned(null)} className="mt-1 text-muted hover:underline">Close</button>
        </div>
      )}
    </div>
  );
}

export function DashboardCharts({ a, showTeam, scope }: { a: LiaisonAnalytics; showTeam: boolean; scope: string }) {
  const openTotal = a.byStatus.reduce((n, s) => n + s.count, 0);
  // Keys in o win over the dashboard's scope, so a link never carries the same filter twice.
  const T = (o: Record<string, string>) => {
    const p = new URLSearchParams(scope);
    for (const [k, v] of Object.entries(o)) p.set(k, v);
    return `/liaison/milestones?${p.toString()}`;
  };
  const week = (kind: "created" | "completed", w: { week: string; to: string }) => T({ status: "all", [kind]: `${w.week}..${w.to}` });
  // Segment keys → the list filter that matches them.
  const seg = (k?: string): Record<string, string> => (k === "done" ? { status: "Done" } : k === "overdue" ? { status: "open", due: "overdue" } : k === "onTime" ? { status: "open", due: "upcoming" } : { status: "open" });
  const hasTrend = a.weekly.some((w) => w.created || w.completed);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel
        title="Work in and out"
        sub="Tasks created and completed per week, last 8 weeks"
        table={<SimpleTable head={["Week of", "Created", "Completed"]} rows={a.weekly.map((w) => [w.label, { v: w.created, href: week("created", w) }, { v: w.completed, href: week("completed", w) }])} />}
      >
        {hasTrend ? (
          <>
            <Legend items={[["Created", BLUE], ["Completed", AMBER]]} />
            <TrendChart data={a.weekly} link={week} />
          </>
        ) : (
          empty("No tasks created or completed in the last 8 weeks.")
        )}
      </Panel>

      <Panel
        title="Open tasks by status"
        sub={`${openTotal} open`}
        table={<SimpleTable head={["Status", "Tasks"]} rows={a.byStatus.map((s) => [s.status, { v: s.count, href: T({ status: s.status }) }])} />}
      >
        {openTotal ? (
          <ul className="space-y-3 py-1">
            {a.byStatus.map((s) => (
              <li key={s.status}>
                <Link href={T({ status: s.status })} className="group block">
                  <span className="flex justify-between text-[13px]">
                    <span className="text-foreground group-hover:underline">{s.status}</span>
                    <span className="tabular-nums text-subtle">{s.count}</span>
                  </span>
                  <span className="mt-1 block h-2.5 overflow-hidden rounded-full bg-sunken">
                    <span className="block h-full rounded-full" style={{ width: `${openTotal ? (s.count / openTotal) * 100 : 0}%`, background: BLUE }} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          empty("Nothing open.")
        )}
      </Panel>

      <Panel
        title="Open tasks by authority"
        sub="Where work is waiting, and how much of it is late"
        table={<SimpleTable head={["Authority", "On time", "Overdue"]} rows={a.byAuthority.map((r) => [r.name, { v: r.onTime, href: T({ authority: r.id, ...seg("onTime") }) }, { v: r.overdue, href: T({ authority: r.id, ...seg("overdue") }) }])} />}
      >
        {a.byAuthority.length ? (
          <>
            <Legend items={[["On time", BLUE], ["Overdue", LATE]]} />
            <StackedBars data={a.byAuthority} keys={[["onTime", "On time", BLUE], ["overdue", "Overdue", LATE]]} href={(r, k) => T({ authority: String(r.id), ...seg(k) })} />
          </>
        ) : (
          empty("Nothing open.")
        )}
      </Panel>

      <Panel
        title="Project health"
        sub="Every task in each project: done, open on time, overdue"
        table={<SimpleTable head={["Project", "Done", "On time", "Overdue"]} rows={a.byProject.map((r) => [r.name, { v: r.done, href: T({ project: r.id, ...seg("done") }) }, { v: r.onTime, href: T({ project: r.id, ...seg("onTime") }) }, { v: r.overdue, href: T({ project: r.id, ...seg("overdue") }) }])} />}
      >
        {a.byProject.length ? (
          <>
            <Legend items={[["Done", DONE], ["On time", BLUE], ["Overdue", LATE]]} />
            <StackedBars data={a.byProject} keys={[["done", "Done", DONE], ["onTime", "On time", BLUE], ["overdue", "Overdue", LATE]]} href={(r, k) => T({ project: String(r.id), ...(k ? seg(k) : { status: "all" }) })} />
          </>
        ) : (
          empty("No tasks yet.")
        )}
      </Panel>

      {showTeam && (
        <Panel
          title="Team workload"
          sub="Open tasks per owner"
          table={<SimpleTable head={["Owner", "On time", "Overdue"]} rows={a.byOwner.map((r) => [r.name, { v: r.onTime, href: T({ owner: r.id, ...seg("onTime") }) }, { v: r.overdue, href: T({ owner: r.id, ...seg("overdue") }) }])} />}
        >
          {a.byOwner.length ? (
            <>
              <Legend items={[["On time", BLUE], ["Overdue", LATE]]} />
              <StackedBars data={a.byOwner} keys={[["onTime", "On time", BLUE], ["overdue", "Overdue", LATE]]} href={(r, k) => T({ owner: String(r.id), ...seg(k) })} />
            </>
          ) : (
            empty("Nothing open.")
          )}
        </Panel>
      )}
    </div>
  );
}
