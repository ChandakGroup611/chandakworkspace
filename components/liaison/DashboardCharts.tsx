"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CHART_THEME, SERIES, STATUS_COLOR } from "@/components/ui/charts/chartTheme";
import type { LiaisonAnalytics } from "@/lib/actions/liaison";

const ct = CHART_THEME;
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

function SimpleTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[13px]">
        <thead className="text-[12px] text-muted">
          <tr className="border-b border-border">
            {head.map((h, i) => (
              <th key={h} className={`py-2 pr-3 font-medium ${i ? "text-right" : ""}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-border last:border-0">
              {r.map((c, j) => (
                <td key={j} className={`py-2 pr-3 ${j ? "text-right tabular-nums" : "text-foreground"}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const empty = (msg: string) => <p className="py-8 text-center text-[13px] text-muted">{msg}</p>;

/** Horizontal stacked bars: on time vs overdue (and done for projects). */
function StackedBars({ data, keys, height }: { data: Record<string, string | number>[]; keys: [string, string, string][]; height: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }} barCategoryGap={8}>
        <CartesianGrid {...ct.grid} horizontal={false} vertical />
        <XAxis type="number" allowDecimals={false} {...ct.axis} />
        <YAxis type="category" dataKey="name" width={120} {...ct.axis} tick={{ ...ct.axis.tick, width: 116 }} interval={0} />
        <Tooltip {...ct.tooltip} />
        {keys.map(([key, label, color], i) => (
          <Bar key={key} dataKey={key} name={label} stackId="a" fill={color} stroke="var(--bg-surface)" strokeWidth={2} radius={i === keys.length - 1 ? [0, 4, 4, 0] : 0} maxBarSize={18} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function DashboardCharts({ a, showTeam }: { a: LiaisonAnalytics; showTeam: boolean }) {
  const openTotal = a.byStatus.reduce((n, s) => n + s.count, 0);
  const hasTrend = a.weekly.some((w) => w.created || w.completed);
  const h = (n: number) => Math.max(120, n * 34 + 30);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel
        title="Work in and out"
        sub="Tasks created and completed per week, last 8 weeks"
        table={<SimpleTable head={["Week of", "Created", "Completed"]} rows={a.weekly.map((w) => [w.label, w.created, w.completed])} />}
      >
        {hasTrend ? (
          <>
            <Legend items={[["Created", BLUE], ["Completed", AMBER]]} />
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={a.weekly} margin={{ top: 8, right: 16, bottom: 0, left: -16 }}>
                <CartesianGrid {...ct.grid} />
                <XAxis dataKey="label" {...ct.axis} />
                <YAxis allowDecimals={false} {...ct.axis} />
                <Tooltip {...ct.tooltip} cursor={{ stroke: "var(--border-strong, var(--border-subtle))" }} />
                <Line type="monotone" dataKey="created" name="Created" stroke={BLUE} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: "var(--bg-surface)", fill: BLUE }} activeDot={{ r: 5 }} />
                <Line type="monotone" dataKey="completed" name="Completed" stroke={AMBER} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: "var(--bg-surface)", fill: AMBER }} activeDot={{ r: 5 }} />
              </LineChart>
            </ResponsiveContainer>
          </>
        ) : (
          empty("No tasks created or completed in the last 8 weeks.")
        )}
      </Panel>

      <Panel
        title="Open tasks by status"
        sub={`${openTotal} open`}
        table={<SimpleTable head={["Status", "Tasks"]} rows={a.byStatus.map((s) => [s.status, s.count])} />}
      >
        {openTotal ? (
          <ul className="space-y-3 py-1">
            {a.byStatus.map((s) => (
              <li key={s.status}>
                <Link href={`/liaison/tasks?status=${encodeURIComponent(s.status)}`} className="group block">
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
        table={<SimpleTable head={["Authority", "On time", "Overdue"]} rows={a.byAuthority.map((r) => [r.name, r.onTime, r.overdue])} />}
      >
        {a.byAuthority.length ? (
          <>
            <Legend items={[["On time", BLUE], ["Overdue", LATE]]} />
            <StackedBars data={a.byAuthority} keys={[["onTime", "On time", BLUE], ["overdue", "Overdue", LATE]]} height={h(a.byAuthority.length)} />
          </>
        ) : (
          empty("Nothing open.")
        )}
      </Panel>

      <Panel
        title="Project health"
        sub="Every task in each project: done, open on time, overdue"
        table={<SimpleTable head={["Project", "Done", "On time", "Overdue"]} rows={a.byProject.map((r) => [r.name, r.done, r.onTime, r.overdue])} />}
      >
        {a.byProject.length ? (
          <>
            <Legend items={[["Done", DONE], ["On time", BLUE], ["Overdue", LATE]]} />
            <StackedBars data={a.byProject} keys={[["done", "Done", DONE], ["onTime", "On time", BLUE], ["overdue", "Overdue", LATE]]} height={h(a.byProject.length)} />
          </>
        ) : (
          empty("No tasks yet.")
        )}
      </Panel>

      {showTeam && (
        <Panel
          title="Team workload"
          sub="Open tasks per owner"
          table={<SimpleTable head={["Owner", "On time", "Overdue"]} rows={a.byOwner.map((r) => [r.name, r.onTime, r.overdue])} />}
        >
          {a.byOwner.length ? (
            <>
              <Legend items={[["On time", BLUE], ["Overdue", LATE]]} />
              <StackedBars data={a.byOwner} keys={[["onTime", "On time", BLUE], ["overdue", "Overdue", LATE]]} height={h(a.byOwner.length)} />
            </>
          ) : (
            empty("Nothing open.")
          )}
        </Panel>
      )}
    </div>
  );
}
