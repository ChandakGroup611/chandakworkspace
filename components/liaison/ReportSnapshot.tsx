"use client";

import React, { useMemo, useState } from "react";
import { ArrowLeft, BarChart3, ClipboardList, RotateCcw, Search } from "lucide-react";
import type { ReportSnapshot, SnapshotDailyActivity } from "@/lib/liaison/report-schedules";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";

type Tab = "timeline" | "report";
type RangeKey = "7d" | "30d" | "all";

interface FilterSnapshot {
  range: RangeKey;
  search: string;
  project: string;
  milestone: string;
  owner: string;
  status: string;
  session: string;
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmtDate(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "—";
  const m = Number(iso.slice(5, 7)) - 1;
  return `${iso.slice(8, 10)} ${SHORT_MONTHS[m] || ""} ${iso.slice(0, 4)}`;
}

function addDaysIso(iso: string, days: number): string {
  const base = (iso || "").slice(0, 10);
  const d = new Date(`${base}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return base;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function diffDays(a: string, b: string): number {
  return Math.round(
    (new Date(`${b.slice(0, 10)}T00:00:00Z`).getTime() - new Date(`${a.slice(0, 10)}T00:00:00Z`).getTime()) / 86400000
  );
}

function statusVariant(status: string): "success" | "warning" | "danger" | "info" | "accent" | "neutral" {
  const s = status.toLowerCase();
  if (s.includes("closed") || s.includes("done") || s.includes("completed") || s.includes("on time")) return "success";
  if (s.includes("behind") || s.includes("late") || s.includes("breach") || s.includes("dropped")) return "danger";
  if (s.includes("pending") || s.includes("waiting") || s.includes("hold") || s.includes("extended")) return "warning";
  if (s.includes("progress")) return "accent";
  return "info";
}

function SessionCell({ kind, note }: { kind: string | null; note: string | null }) {
  if (!kind && !note) return <span className="text-muted">—</span>;
  return (
    <div className="space-y-1">
      {kind && (
        <span className="inline-block rounded bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-primary">
          {kind}
        </span>
      )}
      {note && <div className="whitespace-pre-wrap break-words text-[12px] text-foreground">{note}</div>}
    </div>
  );
}

export function LiaisonReportSnapshot({
  snapshot,
  initialView,
}: {
  snapshot: ReportSnapshot | null;
  initialView?: string;
}) {
  const [tab, setTab] = useState<Tab>(
    initialView === "report" || initialView === "daily-tracker" ? "report" : "timeline"
  );
  const [timelineRange, setTimelineRange] = useState<RangeKey>("all");
  const [reportRange, setReportRange] = useState<RangeKey>("7d");
  const range = tab === "timeline" ? timelineRange : reportRange;
  const setRange = (next: RangeKey) => {
    if (tab === "timeline") setTimelineRange(next);
    else setReportRange(next);
  };
  const [search, setSearch] = useState("");
  const [project, setProject] = useState("");
  const [milestone, setMilestone] = useState("");
  const [owner, setOwner] = useState("");
  const [status, setStatus] = useState("");
  const [session, setSession] = useState("");
  const [cameFromTimeline, setCameFromTimeline] = useState(false);
  const [savedTimelineState, setSavedTimelineState] = useState<FilterSnapshot | null>(null);

  const projects = useMemo(() => {
    if (!snapshot) return [];
    const set = new Set<string>();
    for (const t of snapshot.timelines) if (t.project_name) set.add(t.project_name);
    for (const a of snapshot.daily_activities || []) if (a.project_name && a.project_name !== "—") set.add(a.project_name);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [snapshot]);

  const milestones = useMemo(() => {
    if (!snapshot) return [];
    const map = new Map<string, string>();
    for (const t of snapshot.timelines) {
      if (t.case_no) map.set(t.case_no, t.title ? `${t.case_no} · ${t.title}` : t.case_no);
    }
    for (const a of snapshot.daily_activities || []) {
      if (a.case_no && !map.has(a.case_no)) {
        map.set(a.case_no, a.case_title ? `${a.case_no} · ${a.case_title}` : a.case_no);
      }
    }
    return Array.from(map.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.value.localeCompare(b.value));
  }, [snapshot]);

  const owners = useMemo(() => {
    if (!snapshot) return [];
    const set = new Set<string>();
    for (const t of snapshot.timelines) if (t.owner_name) set.add(t.owner_name);
    for (const a of snapshot.daily_activities || []) if (a.user_name && a.user_name !== "—") set.add(a.user_name);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [snapshot]);

  const statuses = useMemo(() => {
    if (!snapshot) return [];
    const set = new Set<string>();
    for (const t of snapshot.timelines) {
      if (t.status) set.add(t.status);
      for (const st of t.stages) if (st.status) set.add(st.status);
    }
    for (const a of snapshot.daily_activities || []) {
      if (a.case_status) set.add(a.case_status);
      if (a.stage_status) set.add(a.stage_status);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [snapshot]);

  // Lookup milestone/stage date windows so Activity Report rows show a live Timeline bar.
  const timelineLookup = useMemo(() => {
    const byCase = new Map<string, { start: string; end: string; stages: Map<string, { start: string; end: string }> }>();
    if (!snapshot) return byCase;
    for (const t of snapshot.timelines) {
      const tStart = t.start_date || t.stages.map((s) => s.planned_start).find(Boolean) || snapshot.as_of;
      const tEnd = t.target_date || t.stages.map((s) => s.planned_end).filter(Boolean).slice(-1)[0] || tStart;
      const stageMap = new Map<string, { start: string; end: string }>();
      for (const st of t.stages) {
        const sStart = st.planned_start || tStart;
        const sEnd = st.planned_end || st.actual_end || sStart;
        if (st.name) stageMap.set(st.name.toLowerCase(), { start: sStart, end: sEnd });
      }
      if (t.case_no) byCase.set(t.case_no, { start: tStart, end: tEnd, stages: stageMap });
    }
    return byCase;
  }, [snapshot]);

  const winStart = useMemo(() => {
    if (!snapshot || timelineRange === "all") return null;
    return addDaysIso(snapshot.as_of, timelineRange === "7d" ? -6 : -29);
  }, [snapshot, timelineRange]);

  const filteredTimelines = useMemo(() => {
    if (!snapshot) return [];
    const q = search.trim().toLowerCase();
    const ref = snapshot.as_of;
    return snapshot.timelines.filter((t) => {
      if (winStart) {
        const tStart = t.start_date || t.stages.map((s) => s.planned_start).find(Boolean) || ref;
        const tEnd = t.target_date || t.stages.map((s) => s.planned_end).filter(Boolean).slice(-1)[0] || tStart;
        if (tEnd < winStart || tStart > ref) return false;
      }
      if (project && t.project_name !== project) return false;
      if (milestone && t.case_no !== milestone) return false;
      if (owner && t.owner_name !== owner) return false;
      if (status && t.status !== status && !t.stages.some((st) => st.status === status)) return false;
      if (q) {
        const hay = `${t.project_name} ${t.case_no} ${t.title} ${t.owner_name || ""} ${t.stages.map((x) => x.name).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot, winStart, project, milestone, owner, status, search]);

  const filteredActivities = useMemo<SnapshotDailyActivity[]>(() => {
    if (!snapshot) return [];
    const q = search.trim().toLowerCase();
    const ref = snapshot.as_of;
    return (snapshot.daily_activities || []).filter((a) => {
      if (reportRange === "7d" && diffDays(a.log_date, ref) > 6) return false;
      if (reportRange === "30d" && diffDays(a.log_date, ref) > 29) return false;
      if (project && a.project_name !== project) return false;
      if (milestone && a.case_no !== milestone) return false;
      if (owner && a.user_name !== owner) return false;
      if (status && a.case_status !== status && a.stage_status !== status) return false;
      if (session === "1st" && !a.h1_note && !a.h1_kind) return false;
      if (session === "2nd" && !a.h2_note && !a.h2_kind) return false;
      if (session === "full" && !a.fd_note && !a.fd_kind) return false;
      if (q) {
        const hay = `${a.project_name} ${a.case_no} ${a.case_title} ${a.stage_name || ""} ${a.user_name} ${a.h1_note || ""} ${a.h2_note || ""} ${a.fd_note || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot, reportRange, project, milestone, owner, status, session, search]);

  const bounds = useMemo(() => {
    const fallbackStart = snapshot?.as_of || "2026-12-01";
    const fallbackEnd = snapshot?.as_of || "2027-01-31";
    let min = fallbackStart;
    let max = fallbackEnd;
    for (const t of snapshot?.timelines || []) {
      const ds = [
        t.start_date,
        t.target_date,
        ...t.stages.flatMap((s) => [s.planned_start, s.planned_end, s.actual_end]),
      ].filter((d): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}/.test(d)));
      for (const d of ds) {
        if (d < min) min = d;
        if (d > max) max = d;
      }
    }
    const span = Math.max(14, diffDays(min, max) + 1);
    return { min, max, span };
  }, [snapshot]);

  const drillToActivity = (next: { project?: string; milestone?: string; owner?: string; stageQuery?: string }) => {
    setSavedTimelineState({ range: timelineRange, search, project, milestone, owner, status, session });
    setProject(next.project ?? "");
    setMilestone(next.milestone ?? "");
    setOwner(next.owner ?? "");
    setSearch(next.stageQuery ?? "");
    setReportRange("7d");
    setCameFromTimeline(true);
    setTab("report");
  };

  const backToTimeline = () => {
    if (savedTimelineState) {
      setTimelineRange(savedTimelineState.range);
      setSearch(savedTimelineState.search);
      setProject(savedTimelineState.project);
      setMilestone(savedTimelineState.milestone);
      setOwner(savedTimelineState.owner);
      setStatus(savedTimelineState.status);
      setSession(savedTimelineState.session);
      setSavedTimelineState(null);
    }
    setCameFromTimeline(false);
    setTab("timeline");
  };

  const resetFilters = () => {
    setTimelineRange("all");
    setReportRange("7d");
    setSearch("");
    setProject("");
    setMilestone("");
    setOwner("");
    setStatus("");
    setSession("");
  };

  if (!snapshot) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <div className="rounded-2xl border border-border bg-surface p-8 shadow-sm">
          <h1 className="text-lg font-bold text-heading">Report link expired or unavailable</h1>
          <p className="mt-2 text-[13.5px] text-muted">
            This read-only Liaison Tracker report link is invalid or older than 30 days. Open the latest email from Chandak Workspace for an updated link.
          </p>
        </div>
      </div>
    );
  }

  const freqLabel =
    snapshot.frequency === "weekly" ? "Weekly" : snapshot.frequency === "monthly" ? "Monthly" : "Daily";
  const todayPct = Math.max(0, Math.min(100, (diffDays(bounds.min, snapshot.as_of) / bounds.span) * 100));
  const linkBtnCls =
    "cursor-pointer text-left font-semibold text-primary underline decoration-primary/40 underline-offset-2 transition-colors hover:bg-accent-soft/60 hover:decoration-primary";

  return (
    <div className="min-h-screen bg-bg px-3 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto max-w-[1320px] overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
        {/* Header */}
        <header className="bg-primary px-5 py-5 text-white sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-white/85">
                Chandak Workspace · Liaison Tracker
              </div>
              <h1 className="mt-1 text-xl font-bold leading-tight text-white sm:text-2xl">
                {snapshot.name || `${freqLabel} Liaison Tracker Report`}
              </h1>
            </div>
            <div className="flex flex-wrap gap-2 text-[11.5px] font-semibold text-white">
              <span className="rounded-full bg-white/15 px-3 py-1">As of {fmtDate(snapshot.as_of)}</span>
              <span className="rounded-full bg-white/20 px-3 py-1">No sign-in required</span>
              <span className="rounded-full bg-white/15 px-3 py-1">
                Expires {fmtDate(snapshot.expires_at.slice(0, 10))}
              </span>
            </div>
          </div>
        </header>

        {/* Tabs & Back navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-sunken/60 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            {tab === "report" && cameFromTimeline && (
              <AppButton
                type="button"
                variant="outline"
                size="md"
                className="min-h-[44px]"
                leftIcon={<ArrowLeft className="h-4 w-4" />}
                onClick={backToTimeline}
              >
                Back to Timeline
              </AppButton>
            )}
            <div role="tablist" aria-label="Report view" className="grid grid-cols-2 gap-2">
              <AppButton
                type="button"
                role="tab"
                aria-selected={tab === "timeline"}
                variant={tab === "timeline" ? "primary" : "outline"}
                size="md"
                className="min-h-[44px] justify-center font-bold"
                leftIcon={<BarChart3 className="h-4 w-4" />}
                onClick={() => {
                  setCameFromTimeline(false);
                  setTab("timeline");
                }}
              >
                Daily Timeline
              </AppButton>
              <AppButton
                type="button"
                role="tab"
                aria-selected={tab === "report"}
                variant={tab === "report" ? "primary" : "outline"}
                size="md"
                className="min-h-[44px] justify-center font-bold"
                leftIcon={<ClipboardList className="h-4 w-4" />}
                onClick={() => setTab("report")}
              >
                Activity Report
              </AppButton>
            </div>
          </div>
          <span className="text-[12px] text-muted">
            {tab === "timeline"
              ? "Click any Project, Milestone, Stage, or Owner to open its Activity Report"
              : "Read-only snapshot · Matches the Reports module format"}
          </span>
        </div>

        <main className="space-y-3 p-4 sm:p-6">
          {/* Shared filter bar (dropdowns only — no extra filter chip row) */}
          <div className="rounded-xl border border-border bg-surface p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["7d", "7 days"],
                    ["30d", "30 days"],
                    ["all", "All dates"],
                  ] as const
                ).map(([k, lbl]) => (
                  <AppButton
                    key={k}
                    type="button"
                    size="sm"
                    variant={range === k ? "primary" : "outline"}
                    onClick={() => setRange(k)}
                  >
                    {lbl}
                  </AppButton>
                ))}
              </div>
              <AppButton
                type="button"
                size="sm"
                variant="outline"
                leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                onClick={resetFilters}
              >
                Reset filters
              </AppButton>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted" aria-hidden />
                <input
                  id="snap-search"
                  name="snap-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search milestone, stage, note…"
                  className="h-9 w-full rounded-md border border-border bg-surface pl-8 pr-2.5 text-[13px] text-foreground outline-none focus:border-primary"
                />
              </div>
              <select
                id="snap-project"
                name="snap-project"
                value={project}
                onChange={(e) => setProject(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] text-foreground outline-none focus:border-primary"
              >
                <option value="">All projects</option>
                {projects.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <select
                id="snap-milestone"
                name="snap-milestone"
                value={milestone}
                onChange={(e) => setMilestone(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] text-foreground outline-none focus:border-primary"
              >
                <option value="">All milestones</option>
                {milestones.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
              <select
                id="snap-owner"
                name="snap-owner"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] text-foreground outline-none focus:border-primary"
              >
                <option value="">All owners</option>
                {owners.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
              <select
                id="snap-status"
                name="snap-status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] text-foreground outline-none focus:border-primary"
              >
                <option value="">All statuses</option>
                {statuses.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <select
                id="snap-session"
                name="snap-session"
                value={session}
                onChange={(e) => setSession(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] text-foreground outline-none focus:border-primary"
              >
                <option value="">All sessions</option>
                <option value="1st">1st Half</option>
                <option value="2nd">2nd Half</option>
                <option value="full">Full Day</option>
              </select>
            </div>
            <div className="mt-2 text-[12px] text-muted">
              Showing{" "}
              <strong className="text-foreground">
                {tab === "timeline" ? filteredTimelines.length : filteredActivities.length}
              </strong>{" "}
              {tab === "timeline" ? "milestones" : "activity records"}
            </div>
          </div>

          {/* TAB 1: DAILY TIMELINE */}
          {tab === "timeline" && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-3 rounded-lg border border-border bg-sunken/50 px-3 py-2 text-[11.5px] text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-primary" /> Milestone bar
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-muted/60" /> Stage bar
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-0.5 bg-danger" /> As of ({fmtDate(snapshot.as_of)})
                </span>
                <span className="ml-auto tabular-nums">
                  {winStart ? `${fmtDate(winStart)} – ${fmtDate(snapshot.as_of)}` : `${fmtDate(bounds.min)} – ${fmtDate(bounds.max)}`}
                </span>
              </div>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[820px] border-collapse text-left text-[12.5px]">
                  <thead>
                    <tr className="border-b border-border bg-sunken/70 text-[11.5px] uppercase tracking-wide text-muted">
                      <th className="px-3 py-2.5">Project</th>
                      <th className="px-3 py-2.5">Milestone / Stage</th>
                      <th className="px-3 py-2.5">Owner</th>
                      <th className="px-3 py-2.5">Planned dates</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="min-w-[280px] px-3 py-2.5">Timeline</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredTimelines.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-10 text-center text-muted">
                          No milestones match the selected filters.
                        </td>
                      </tr>
                    ) : (
                      filteredTimelines.map((t) => {
                        const tStart = t.start_date || t.stages.map((s) => s.planned_start).find(Boolean) || snapshot.as_of;
                        const tEnd = t.target_date || t.stages.map((s) => s.planned_end).filter(Boolean).slice(-1)[0] || tStart;
                        const leftPct = Math.max(0, Math.min(98, (diffDays(bounds.min, tStart) / bounds.span) * 100));
                        const widthPct = Math.max(2, Math.min(100 - leftPct, ((diffDays(tStart, tEnd) + 1) / bounds.span) * 100));
                        return (
                          <React.Fragment key={t.id}>
                            <tr className="bg-surface">
                              <td className="px-3 py-2.5">
                                <button
                                  type="button"
                                  className={linkBtnCls}
                                  onClick={() => drillToActivity({ project: t.project_name })}
                                  title={`Open Activity Report for ${t.project_name}`}
                                >
                                  {t.project_name}
                                </button>
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="text-[11px] font-bold text-primary">{t.case_no}</div>
                                <button
                                  type="button"
                                  className={linkBtnCls}
                                  onClick={() => drillToActivity({ project: t.project_name, milestone: t.case_no })}
                                  title={`Open Activity Report for ${t.case_no}`}
                                >
                                  {t.title}
                                </button>
                              </td>
                              <td className="px-3 py-2.5">
                                {t.owner_name ? (
                                  <button
                                    type="button"
                                    className={linkBtnCls}
                                    onClick={() => drillToActivity({ owner: t.owner_name || "" })}
                                    title={`Open Activity Report for ${t.owner_name}`}
                                  >
                                    {t.owner_name}
                                  </button>
                                ) : (
                                  <span className="text-muted">—</span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 tabular-nums text-subtle">
                                {fmtDate(tStart)} – {fmtDate(tEnd)}
                              </td>
                              <td className="px-3 py-2.5">
                                <AppBadge variant={statusVariant(t.status)}>{t.status}</AppBadge>
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="relative h-5 w-full rounded bg-sunken">
                                  <div
                                    className="absolute top-1 h-3 rounded bg-primary"
                                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                                    title={`${t.case_no}: ${fmtDate(tStart)} – ${fmtDate(tEnd)}`}
                                  />
                                  <div
                                    className="absolute bottom-0 top-0 w-0.5 bg-danger"
                                    style={{ left: `${todayPct}%` }}
                                    title={`As of ${fmtDate(snapshot.as_of)}`}
                                  />
                                </div>
                              </td>
                            </tr>
                            {t.stages.map((st) => {
                              const sStart = st.planned_start || tStart;
                              const sEnd = st.planned_end || st.actual_end || sStart;
                              const sLeft = Math.max(0, Math.min(98, (diffDays(bounds.min, sStart) / bounds.span) * 100));
                              const sWidth = Math.max(2, Math.min(100 - sLeft, ((diffDays(sStart, sEnd) + 1) / bounds.span) * 100));
                              return (
                                <tr key={st.id} className="bg-sunken/30 text-[12px]">
                                  <td className="px-3 py-2 text-muted">—</td>
                                  <td className="py-2 pl-7 pr-3">
                                    <button
                                      type="button"
                                      className="cursor-pointer text-left font-medium text-primary underline decoration-primary/35 underline-offset-2 hover:bg-accent-soft/60 hover:decoration-primary"
                                      onClick={() =>
                                        drillToActivity({
                                          project: t.project_name,
                                          milestone: t.case_no,
                                          stageQuery: st.name,
                                        })
                                      }
                                      title={`Open Activity Report for ${st.name}`}
                                    >
                                      ↳ {st.seq}. {st.name}
                                    </button>
                                  </td>
                                  <td className="px-3 py-2 text-muted">{st.responsible_party || "—"}</td>
                                  <td className="px-3 py-2 tabular-nums text-muted">
                                    {fmtDate(sStart)} – {fmtDate(sEnd)}
                                  </td>
                                  <td className="px-3 py-2">
                                    <AppBadge variant={statusVariant(st.status)}>{st.status}</AppBadge>
                                  </td>
                                  <td className="px-3 py-2">
                                    <div className="relative h-4 w-full rounded bg-sunken">
                                      <div
                                        className="absolute top-0.5 h-3 rounded bg-muted/60"
                                        style={{ left: `${sLeft}%`, width: `${sWidth}%` }}
                                        title={`${st.name}: ${fmtDate(sStart)} – ${fmtDate(sEnd)}`}
                                      />
                                      <div
                                        className="absolute bottom-0 top-0 w-0.5 bg-danger/70"
                                        style={{ left: `${todayPct}%` }}
                                      />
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
            </div>
          )}

          {/* TAB 2: ACTIVITY REPORT (exact 10-column ReportsClient format) */}
          {tab === "report" && (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[1120px] border-collapse text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-border bg-sunken/70 text-[11.5px] uppercase tracking-wide text-muted">
                    <th className="px-3 py-2.5">Date / SLA</th>
                    <th className="px-3 py-2.5">Project</th>
                    <th className="min-w-[210px] px-3 py-2.5">Milestone &amp; Stage</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="min-w-[130px] px-3 py-2.5">Timeline</th>
                    <th className="px-3 py-2.5">Owner</th>
                    <th className="min-w-[150px] px-3 py-2.5">1st Half</th>
                    <th className="min-w-[140px] px-3 py-2.5">2nd Half</th>
                    <th className="min-w-[130px] px-3 py-2.5">Full Day</th>
                    <th className="px-3 py-2.5">Original / Extended due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredActivities.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-10 text-center text-muted">
                        No activity records match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredActivities.map((a) => {
                      const displayStatus = a.stage_status || a.case_status || "";
                      const tl = a.case_no ? timelineLookup.get(a.case_no) : undefined;
                      const stageRange = a.stage_name && tl ? tl.stages.get(a.stage_name.toLowerCase()) : undefined;
                      const barRange = stageRange || tl;
                      const bLeft = barRange
                        ? Math.max(0, Math.min(98, (diffDays(bounds.min, barRange.start) / bounds.span) * 100))
                        : 0;
                      const bWidth = barRange
                        ? Math.max(2, Math.min(100 - bLeft, ((diffDays(barRange.start, barRange.end) + 1) / bounds.span) * 100))
                        : 0;
                      return (
                        <tr key={a.id} className="bg-surface align-top">
                          <td className="whitespace-nowrap px-3 py-2.5">
                            <div className="font-semibold tabular-nums text-heading">{fmtDate(a.log_date)}</div>
                            <div className="mt-1">
                              <AppBadge variant={statusVariant(a.sla_label)}>{a.sla_label}</AppBadge>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-semibold text-heading">{a.project_name}</td>
                          <td className="px-3 py-2.5">
                            {a.case_no || a.case_title ? (
                              <div className="font-semibold text-heading">
                                {a.case_no ? `${a.case_no} · ` : ""}
                                {a.case_title}
                              </div>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                            {a.stage_name && (
                              <div className="mt-1 text-[12px] text-subtle">↳ {a.stage_name}</div>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {displayStatus ? (
                              <AppBadge variant={statusVariant(displayStatus)}>{displayStatus}</AppBadge>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {barRange ? (
                              <div
                                className="relative mt-1 h-4 w-full min-w-[110px] rounded bg-sunken"
                                title={`${fmtDate(barRange.start)} – ${fmtDate(barRange.end)}`}
                              >
                                <div
                                  className={`absolute top-0.5 h-3 rounded ${a.stage_name ? "bg-muted/60" : "bg-primary"}`}
                                  style={{ left: `${bLeft}%`, width: `${bWidth}%` }}
                                />
                                <div
                                  className="absolute bottom-0 top-0 w-0.5 bg-danger"
                                  style={{ left: `${todayPct}%` }}
                                />
                              </div>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-subtle">{a.user_name}</td>
                          <td className="px-3 py-2.5">
                            <SessionCell kind={a.h1_kind} note={a.h1_note} />
                          </td>
                          <td className="px-3 py-2.5">
                            <SessionCell kind={a.h2_kind} note={a.h2_note} />
                          </td>
                          <td className="px-3 py-2.5">
                            <SessionCell kind={a.fd_kind} note={a.fd_note} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-subtle">
                            {a.extended_due || "—"}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
