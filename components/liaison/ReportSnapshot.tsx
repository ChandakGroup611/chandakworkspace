"use client";

import React, { useState } from "react";
import { Clock, Eye, Search } from "lucide-react";
import type { LinkView, ReportSnapshot } from "@/lib/liaison/report-schedules";
import type { CaseTimelineData } from "@/lib/actions/liaison";
import { EmptyState } from "@/components/ui/feedback/States";
import { TimelineExplorer } from "./CaseTimeline";
import { MilestoneRows } from "./MilestoneList";
import { CaseProgress } from "./CaseProgress";
import { Card, fmtDate } from "./bits";

const TABS: { id: LinkView; label: string }[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "list", label: "Milestones" },
  { id: "timeline", label: "Timeline" },
];

/** Read-only copy of a report (dashboard, Milestones list and timeline), opened from the email without a login. */
export function LiaisonReportSnapshot({ snapshot, initialView }: { snapshot: ReportSnapshot | null; initialView?: string }) {
  const start = (TABS.some((t) => t.id === initialView) ? initialView : snapshot?.view || "timeline") as LinkView;
  const [view, setView] = useState<LinkView>(start);
  if (!snapshot) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
        <Clock className="h-10 w-10 text-muted" />
        <h1 className="text-[18px] font-semibold text-heading">This link has expired</h1>
        <p className="text-[13.5px] text-muted">Report links work for 30 days. The next report email has a fresh link, or ask the sender to send it again.</p>
      </main>
    );
  }
  return <SnapshotBody snapshot={snapshot} view={view} setView={setView} />;
}

const STATUS_FILTERS = [
  { id: "", label: "Any status" },
  { id: "open", label: "In progress (not closed)" },
  { id: "behind", label: "Behind plan" },
  { id: "authority", label: "With an authority" },
  { id: "Closed", label: "Closed" },
  { id: "Dropped", label: "Dropped" },
];

/** The copy with one filter bar (project, owner, status, search) that every tab follows. */
function SnapshotBody({ snapshot, view, setView }: { snapshot: ReportSnapshot; view: LinkView; setView: (v: LinkView) => void }) {
  const [project, setProject] = useState("");
  const [owner, setOwner] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const allRows = snapshot.rows || [];
  const allTimelines = snapshot.timelines as CaseTimelineData[];
  const projects = Array.from(new Set(allTimelines.map((t) => t.project_name))).sort();
  const owners = Array.from(new Set(allTimelines.map((t) => t.owner_name).filter(Boolean) as string[])).sort();
  const rowOf = new Map(allRows.map((r) => [r.id, r]));
  const needle = q.trim().toLowerCase();
  const keep = (t: CaseTimelineData) => {
    const r = rowOf.get(t.id);
    const st = t.status || r?.status || "";
    const open = st !== "Closed" && st !== "Dropped";
    if (project && t.project_name !== project) return false;
    if (owner && (t.owner_name || "") !== owner) return false;
    if (needle && !`${t.case_no} ${t.title}`.toLowerCase().includes(needle)) return false;
    if (status === "open") return open;
    if (status === "behind") return open && !!r && (r.overdue_stages > 0 || r.slip_days > 0);
    if (status === "authority") return open && !!r?.ball_is_authority;
    if (status) return st === status;
    return true;
  };
  const timelines = allTimelines.filter(keep);
  const ids = new Set(timelines.map((t) => t.id));
  const rows = allRows.filter((r) => ids.has(r.id));
  const filtered = !!(project || owner || status || needle);
  const fieldCls = "h-10 w-full rounded-md border border-border bg-surface px-3 text-[16px] sm:h-9 sm:w-auto sm:text-[13.5px]";
  const shown = { ...snapshot, timelines, rows } as ReportSnapshot;
  return (
    <main className="mx-auto w-full max-w-[1400px] space-y-4 px-3 py-5 sm:px-6 sm:py-8">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-[12px] font-semibold text-primary">Liaison Tracker · Chandak Workspace</p>
          <h1 className="mt-0.5 text-[22px] font-semibold leading-tight text-heading">{snapshot.name}</h1>
          <p className="mt-1 text-[13px] text-muted">As of {fmtDate(snapshot.as_of)} · {filtered ? `${timelines.length} of ${allTimelines.length}` : timelines.length} milestone{allTimelines.length === 1 ? "" : "s"}</p>
        </div>
        <p className="inline-flex items-center gap-1.5 self-start rounded-md border border-border bg-surface px-2.5 py-1 text-[12px] text-subtle sm:self-auto">
          <Eye className="h-3.5 w-3.5" /> Read only · link works until {fmtDate(snapshot.expires_at.slice(0, 10))}
        </p>
      </header>

      <div role="tablist" aria-label="View" className="inline-flex rounded-lg border border-border bg-surface p-0.5 shadow-xs">
        {TABS.filter((t) => t.id !== "list" || allRows.length).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={view === t.id}
            onClick={() => setView(t.id)}
            className={`h-10 rounded-md px-4 text-[14px] font-medium sm:h-9 sm:text-[13.5px] ${view === t.id ? "bg-primary text-primary-foreground" : "text-subtle hover:bg-surface-hover hover:text-foreground"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid gap-2 sm:flex sm:flex-wrap sm:items-center">
        <label className="relative block sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input aria-label="Search milestone number or title" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search milestone number or title" className={`${fieldCls} pl-9 sm:w-64`} />
        </label>
        <select aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)} className={fieldCls}>
          <option value="">Any project</option>
          {projects.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
        <select aria-label="Milestone owner" value={owner} onChange={(e) => setOwner(e.target.value)} className={fieldCls}>
          <option value="">Any owner</option>
          {owners.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className={fieldCls}>
          {STATUS_FILTERS.map((f) => (
            <option key={f.id} value={f.id}>{f.label}</option>
          ))}
        </select>
        {filtered && (
          <button type="button" onClick={() => { setProject(""); setOwner(""); setStatus(""); setQ(""); }} className="h-10 rounded-md px-3 text-[13.5px] font-medium text-primary hover:underline sm:h-9">
            Clear filters
          </button>
        )}
      </div>

      {view === "dashboard" && <SnapshotDashboard snapshot={shown} />}
      {view === "list" &&
        (rows.length ? (
          <div className="space-y-2">
            <p className="text-[13px] text-muted">{rows.length} milestone{rows.length === 1 ? "" : "s"}</p>
            <MilestoneRows rows={rows} linkable={false} />
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-surface"><EmptyState title="No milestones match" description="Change the filters to see more." /></div>
        ))}
      {view === "timeline" && <TimelineExplorer key={`${project}|${owner}|${status}|${needle}`} timelines={timelines} calendar={snapshot.calendar} readOnly />}
    </main>
  );
}

/** The dashboard's milestone parts, from the copy: KPI tiles, what is behind, milestones in progress, projects. */
function SnapshotDashboard({ snapshot }: { snapshot: ReportSnapshot }) {
  const rows = snapshot.rows || [];
  const timelines = snapshot.timelines as CaseTimelineData[];
  const today = snapshot.as_of;
  const isOpen = (s: string) => s !== "Closed" && s !== "Dropped";
  const open = rows.filter((c) => isOpen(c.status));
  const behind = open.filter((c) => c.overdue_stages > 0 || c.slip_days > 0);
  const kpis = [
    { label: "Milestones", value: rows.length, hint: "In this report", alarm: false },
    { label: "In progress", value: open.length, hint: "Not closed or dropped", alarm: false },
    { label: "Behind plan", value: behind.length, hint: "A step past its plan", alarm: behind.length > 0 },
    { label: "With an authority", value: open.filter((c) => c.ball_is_authority).length, hint: "Waiting on an authority", alarm: false },
    { label: "Closed", value: rows.filter((c) => c.status === "Closed").length, hint: "Finished", alarm: false },
  ];
  const lateSteps = timelines.flatMap((t) => t.stages.filter((st) => st.status !== "Done" && st.status !== "Skipped" && st.planned_end && st.planned_end < today).map((st) => ({ t, st })));
  const projects = Array.from(new Set(rows.map((c) => c.project_name))).sort().map((name) => {
    const list = rows.filter((c) => c.project_name === name);
    return { name, total: list.length, open: list.filter((c) => isOpen(c.status)).length, behind: list.filter((c) => isOpen(c.status) && (c.overdue_stages > 0 || c.slip_days > 0)).length, closed: list.filter((c) => c.status === "Closed").length, tasks: list.reduce((n, c) => n + c.open_tasks, 0) };
  });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {kpis.map((k) => (
          <div key={k.label} className={`rounded-xl border p-4 shadow-sm ${k.alarm ? "border-danger-border bg-danger-soft" : "border-border bg-surface"}`}>
            <p className={`text-[12.5px] ${k.alarm ? "text-danger-text" : "text-subtle"}`}>{k.label}</p>
            <p className={`mt-1 text-[28px] font-bold leading-tight tabular-nums ${k.alarm ? "text-danger-text" : "text-heading"}`}>{k.value}</p>
            <p className={`text-[12px] ${k.alarm ? "text-danger-text" : "text-muted"}`}>{k.hint}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Needs attention">
          {lateSteps.length ? (
            <ul className="-mx-1 divide-y divide-border">
              {lateSteps.slice(0, 10).map(({ t, st }) => (
                <li key={st.id} className="flex items-start justify-between gap-3 px-1 py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate text-[13.5px] font-medium text-foreground">Step {st.seq}. {st.name}</span>
                    <span className="block truncate text-[12px] text-muted">{t.case_no} · {t.title}</span>
                  </span>
                  <span className="shrink-0 rounded-full bg-danger-soft px-2 py-0.5 text-[12px] font-semibold text-danger-text">Plan {fmtDate(st.planned_end)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact title="Nothing is behind plan" />
          )}
        </Card>
        <Card title="Milestones in progress">
          <CaseProgress cases={timelines.filter((t) => isOpen(t.status || "") && t.stages.length > 0).slice(0, 8)} linkable={false} />
        </Card>
      </div>

      <Card title="Projects">
        {projects.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-border bg-sunken text-[12px] font-semibold text-subtle">
                <tr>
                  <th className="px-3 py-2 font-semibold">Project</th>
                  <th className="px-3 py-2 text-right font-semibold">In progress</th>
                  <th className="px-3 py-2 text-right font-semibold">Behind plan</th>
                  <th className="px-3 py-2 text-right font-semibold">Open tasks</th>
                  <th className="px-3 py-2 text-right font-semibold">Milestones closed</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.name} className="border-b border-border last:border-0">
                    <td className="py-2 pr-3 font-medium text-foreground">{p.name}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{p.open}</td>
                    <td className={`py-2 pr-3 text-right tabular-nums ${p.behind ? "font-semibold text-danger-text" : ""}`}>{p.behind}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{p.tasks}</td>
                    <td className="py-2 text-right tabular-nums">{p.closed} of {p.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState compact title="No projects in this report" />
        )}
      </Card>
    </div>
  );
}
