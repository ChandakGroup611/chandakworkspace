"use client";

import React, { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Copy, ExternalLink, Pencil, Plus, RefreshCw, Search, Share2, Trash2, X } from "lucide-react";
import { toast } from "react-toastify";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { confirmAction, promptAction } from "@/components/ui/feedback/confirm";
import { Widget } from "@/components/hod-meet/ReportBlocks";
import { deleteHodDashboard, saveHodDashboard, type HodDashboard, type HodDashboardWidget, type HodReports } from "@/lib/actions/hod-meet";
import { HOD_WIDGETS } from "@/lib/hod-meet/constants";

export interface PortfolioSummary {
  activeProjects: number;
  completedProjects: number;
  onHoldProjects: number;
  totalProjects: number;
  projectGroups: number;
  byStatus: { label: string; count: number; color: string }[];
  byGroup: { label: string; count: number }[];
  byOwner: { label: string; count: number }[];
  timeline: { month: string; starting: number; running: number; finishing: number }[];
}

const KPI_THEMES = [
  "var(--color-primary)",
  "var(--color-success)",
  "var(--color-info)",
  "var(--color-accent)",
  "var(--color-warning)",
  "var(--color-danger)",
  "var(--hod-tone-blue)",
  "var(--hod-tone-teal)",
  "var(--hod-tone-purple)",
  "var(--color-muted)",
];

const GALLERY_GROUPS = [
  {
    category: "Projects Widgets",
    items: [
      { kind: "custom_kpi", module: "Project" as const, metric: "active_projects", title: "Active Projects", type: "KPI" },
      { kind: "custom_kpi", module: "Project" as const, metric: "completed_projects", title: "Completed Projects", type: "KPI" },
      { kind: "custom_kpi", module: "Project" as const, metric: "project_groups", title: "Project Groups", type: "KPI" },
      { kind: "custom_kpi", module: "Project" as const, metric: "total_projects", title: "Total Projects", type: "KPI" },
    ],
  },
  {
    category: "Task Widgets",
    items: [
      { kind: "kpi:open", module: "Task" as const, metric: "open", title: "Open Tasks", type: "KPI" },
      { kind: "kpi:overdue", module: "Task" as const, metric: "overdue", title: "Overdue Tasks", type: "KPI" },
      { kind: "kpi:week", module: "Task" as const, metric: "week", title: "Due in 7 Days", type: "KPI" },
      { kind: "kpi:closed_month", module: "Task" as const, metric: "closed_month", title: "Closed This Month", type: "KPI" },
      { kind: "block:status", module: "Task" as const, metric: "", title: "Task Status Report", type: "Chart" },
      { kind: "block:owner", module: "Task" as const, metric: "", title: "Open Tasks by Owner", type: "Chart" },
      { kind: "block:priority", module: "Task" as const, metric: "", title: "Open Tasks by Priority", type: "Chart" },
      { kind: "weekly", module: "Task" as const, metric: "", title: "Created vs Closed", type: "Chart" },
      { kind: "matrix", module: "Task" as const, metric: "", title: "Status by Owner Heatmap", type: "Heatmap" },
    ],
  },
  {
    category: "Milestone Widgets",
    items: [
      { kind: "block:milestone", module: "Milestone" as const, metric: "", title: "Open Tasks by Milestone", type: "Chart" },
      { kind: "block:milestone_status", module: "Milestone" as const, metric: "", title: "Milestone Status Report", type: "Chart" },
    ],
  },
];

function kpiOf(report: HodReports, id: string): number {
  return report.kpis.find((k) => k.id === id)?.value ?? 0;
}

function computeMetricValue(metric: string | null | undefined, report: HodReports, portfolio: PortfolioSummary): number {
  switch (metric) {
    case "active_projects": return portfolio.activeProjects;
    case "completed_projects": return portfolio.completedProjects;
    case "project_groups": return portfolio.projectGroups;
    case "total_projects": return portfolio.totalProjects;
    case "overdue": return kpiOf(report, "overdue");
    case "week": return kpiOf(report, "week");
    case "nodate": return kpiOf(report, "nodate");
    case "closed_month": return kpiOf(report, "closed_month");
    case "slipped": return kpiOf(report, "slipped");
    case "open":
    default: return kpiOf(report, "open");
  }
}

function formatKpiVal(val: number, unit?: string | null, unitPos?: "L" | "R" | null): string {
  const n = val.toLocaleString("en-IN");
  if (!unit) return n;
  return unitPos === "L" ? `${unit}${n}` : `${n} ${unit}`;
}

function CustomKpiCard({
  widget,
  report,
  portfolio,
  projectName,
  onRemove,
}: {
  widget: HodDashboardWidget;
  report: HodReports;
  portfolio: PortfolioSummary;
  projectName?: string;
  onRemove?: () => void;
}) {
  const color = widget.color || "var(--color-primary)";
  const value = computeMetricValue(widget.metric, report, portfolio);
  return (
    <div className="relative overflow-hidden rounded-lg border border-border bg-surface p-4" style={{ borderTopWidth: 3, borderTopColor: color }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-[13px] font-semibold text-heading">{widget.title || "Custom KPI"}</div>
          <div className="mt-0.5 text-[10.5px] font-bold uppercase tracking-wider text-subtle">{widget.label || `Count of ${widget.module || "Task"}`}</div>
        </div>
        {onRemove && (
          <button type="button" onClick={onRemove} aria-label="Remove widget" className="inline-flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-surface-hover hover:text-danger-text">
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="mt-2 text-[30px] font-bold leading-tight tabular-nums" style={{ color }}>
        {formatKpiVal(value, widget.unit, widget.unitPos)}
      </div>
      {widget.showComparison && (
        <div className="mt-1 text-[11.5px] font-semibold text-success-text">
          Live snapshot{projectName ? ` · ${projectName}` : ""}
        </div>
      )}
      {widget.showSparkline && (
        <svg className="mt-2 h-10 w-full" viewBox="0 0 240 44" preserveAspectRatio="none" aria-hidden>
          <path d="M0,36 L40,28 L80,32 L120,18 L160,22 L200,10 L240,6 L240,44 L0,44 Z" fill={color} opacity="0.14" />
          <path d="M0,36 L40,28 L80,32 L120,18 L160,22 L200,10 L240,6" fill="none" stroke={color} strokeWidth="2.2" />
        </svg>
      )}
    </div>
  );
}

export function DashboardStudio({
  dashboards,
  initialActiveId,
  baseReport,
  projectReports,
  projects,
  portfolio,
  canShare,
  ready,
}: {
  dashboards: HodDashboard[];
  initialActiveId: string;
  baseReport: HodReports;
  projectReports: Record<string, HodReports>;
  projects: { id: string; name: string }[];
  portfolio: PortfolioSummary;
  canShare: boolean;
  ready: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [activeId, setActiveId] = useState<string>(initialActiveId || "portfolio");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherSearch, setSwitcherSearch] = useState("");
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [gallerySearch, setGallerySearch] = useState("");
  const [selectedGal, setSelectedGal] = useState<number[]>([]);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [embedOpen, setEmbedOpen] = useState(false);
  const [embedTitle, setEmbedTitle] = useState("Embedded Report");
  const [embedUrl, setEmbedUrl] = useState("");

  // Builder state
  const [bTitle, setBTitle] = useState("Overdue Tasks");
  const [bModule, setBModule] = useState<"Task" | "Project" | "Milestone">("Task");
  const [bMetric, setBMetric] = useState("overdue");
  const [bLabel, setBLabel] = useState("Count of Task");
  const [bUnit, setBUnit] = useState("");
  const [bUnitPos, setBUnitPos] = useState<"L" | "R">("R");
  const [bColor, setBColor] = useState("var(--color-primary)");
  const [bComp, setBComp] = useState(true);
  const [bSpark, setBSpark] = useState(true);
  const [bProject, setBProject] = useState("");

  const activeDash = dashboards.find((d) => d.id === activeId) || null;
  const activeTitle = activeId === "portfolio" ? "Portfolio Dashboard" : activeDash?.name || "Portfolio Dashboard";
  const pname = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);

  const flatGallery = useMemo(() => GALLERY_GROUPS.flatMap((g) => g.items.map((item) => ({ ...item, category: g.category }))), []);
  const filteredDashboards = useMemo(
    () => dashboards.filter((d) => d.name.toLowerCase().includes(switcherSearch.trim().toLowerCase())),
    [dashboards, switcherSearch]
  );

  const selectDash = (id: string) => {
    setActiveId(id);
    setSwitcherOpen(false);
    if (id === "portfolio") router.push("/leadership-action-meeting/dashboards");
    else router.push(`/leadership-action-meeting/dashboards?d=${id}`);
  };

  const persistWidgets = (dash: HodDashboard | null, name: string, widgets: HodDashboardWidget[], shared: boolean) => {
    start(async () => {
      const r = await saveHodDashboard(dash?.id || null, { name, widgets, shared });
      if (!r.success) return showActionError(r.error);
      toast.success("Dashboard saved");
      setActiveId(r.data.id);
      router.push(`/leadership-action-meeting/dashboards?d=${r.data.id}`);
      router.refresh();
    });
  };

  const createCustomDashboard = async () => {
    const name = await promptAction({
      title: "Create custom dashboard",
      description: "Give your new dashboard a name.",
      label: "Dashboard name",
      confirmLabel: "Create",
    });
    if (!name) return;
    persistWidgets(null, name, [{ kind: "kpi:open" }, { kind: "kpi:overdue" }, { kind: "block:status" }, { kind: "block:owner" }], false);
  };

  const renameCurrent = async () => {
    if (!activeDash?.mine) return;
    const name = await promptAction({
      title: "Rename dashboard",
      description: "Enter the new name for this dashboard.",
      label: "Dashboard name",
      defaultValue: activeDash.name,
      confirmLabel: "Save",
    });
    if (!name) return;
    persistWidgets(activeDash, name, activeDash.widgets, activeDash.shared);
  };

  const cloneCurrent = async () => {
    const baseName = `${activeTitle} (Copy)`.slice(0, 80);
    const widgets: HodDashboardWidget[] = activeDash
      ? activeDash.widgets
      : [
          { kind: "custom_kpi", title: "Active Projects", module: "Project", metric: "active_projects", label: "Count of Project", color: "var(--color-primary)", showComparison: true },
          { kind: "kpi:open" },
          { kind: "kpi:overdue" },
          { kind: "block:status" },
          { kind: "block:owner" },
        ];
    persistWidgets(null, baseName, widgets, false);
  };

  const toggleShare = () => {
    if (!activeDash?.mine || !canShare) return;
    persistWidgets(activeDash, activeDash.name, activeDash.widgets, !activeDash.shared);
  };

  const deleteCurrent = async () => {
    if (!activeDash?.mine) return;
    if (!(await confirmAction(`Delete dashboard "${activeDash.name}"?`))) return;
    start(async () => {
      const r = await deleteHodDashboard(activeDash.id);
      if (!r.success) return showActionError(r.error);
      toast.success("Dashboard deleted");
      setActiveId("portfolio");
      router.push("/leadership-action-meeting/dashboards");
      router.refresh();
    });
  };

  const addSelectedFromGallery = () => {
    const chosen: HodDashboardWidget[] = selectedGal.slice(0, 10).map((idx) => {
      const it = flatGallery[idx];
      if (it.kind === "custom_kpi") {
        return {
          kind: "custom_kpi",
          title: it.title,
          module: it.module,
          metric: it.metric,
          label: `Count of ${it.module}`,
          color: "var(--color-primary)",
          showComparison: true,
          showSparkline: false,
        };
      }
      return { kind: it.kind };
    });
    if (!chosen.length) return;
    const targetDash = activeDash?.mine ? activeDash : null;
    const targetName = targetDash ? targetDash.name : `Custom Dashboard`;
    const nextWidgets = targetDash ? [...targetDash.widgets, ...chosen] : chosen;
    setSelectedGal([]);
    setGalleryOpen(false);
    persistWidgets(targetDash, targetName, nextWidgets, targetDash?.shared || false);
  };

  const saveEmbedWidget = () => {
    const cleanUrl = embedUrl.trim();
    if (!/^https:\/\//i.test(cleanUrl)) return toast.error("Enter a valid https:// URL.");
    const w: HodDashboardWidget = { kind: "embed", title: embedTitle.trim() || "Embedded Link", url: cleanUrl };
    const targetDash = activeDash?.mine ? activeDash : null;
    const targetName = targetDash ? targetDash.name : "Custom Dashboard";
    const nextWidgets = targetDash ? [...targetDash.widgets, w] : [w];
    setEmbedOpen(false);
    setEmbedUrl("");
    persistWidgets(targetDash, targetName, nextWidgets, targetDash?.shared || false);
  };

  const saveBuilderWidget = () => {
    const w: HodDashboardWidget = {
      kind: "custom_kpi",
      title: bTitle.trim() || "Untitled KPI",
      module: bModule,
      metric: bMetric,
      label: bLabel.trim() || `Count of ${bModule}`,
      unit: bUnit || null,
      unitPos: bUnitPos,
      color: bColor,
      project: bProject || null,
      showComparison: bComp,
      showSparkline: bSpark,
    };
    const targetDash = activeDash?.mine ? activeDash : null;
    const targetName = targetDash ? targetDash.name : "Custom Dashboard";
    const nextWidgets = targetDash ? [...targetDash.widgets, w] : [w];
    setBuilderOpen(false);
    persistWidgets(targetDash, targetName, nextWidgets, targetDash?.shared || false);
  };

  // SVG donut segments (reliable across all browsers and CSS themes)
  const donutSegments = useMemo(() => {
    const total = Math.max(1, portfolio.totalProjects);
    const r = 54;
    const c = 2 * Math.PI * r;
    let offset = 0;
    return portfolio.byStatus.map((s) => {
      const len = (s.count / total) * c;
      const seg = { ...s, len, offset, c, r };
      offset += len;
      return seg;
    });
  }, [portfolio]);

  const maxGroup = Math.max(1, ...portfolio.byGroup.map((g) => g.count));
  const maxOwner = Math.max(1, ...portfolio.byOwner.map((o) => o.count));
  const maxTimeline = Math.max(1, ...portfolio.timeline.flatMap((m) => [m.starting, m.running, m.finishing]));

  return (
    <div className="space-y-4">
      {/* Zoho-style Dashboard Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-2.5">
        <div className="relative flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSwitcherOpen((v) => !v)}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-surface px-3 text-[14px] font-bold text-heading hover:bg-surface-hover"
          >
            <span>{activeTitle}</span>
            <ChevronDown className="h-4 w-4 text-subtle" />
          </button>
          {switcherOpen && (
            <div className="absolute left-0 top-11 z-30 w-64 rounded-lg border border-border bg-surface p-2">
              <div className="relative mb-2">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                <input
                  value={switcherSearch}
                  onChange={(e) => setSwitcherSearch(e.target.value)}
                  placeholder="Search dashboards..."
                  className="h-8 w-full rounded-md border border-border bg-surface pl-7 pr-2 text-[12.5px] focus:border-primary focus:outline-none"
                />
              </div>
              <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted">System Dashboards</div>
              <button
                type="button"
                onClick={() => selectDash("portfolio")}
                className={`block w-full rounded px-2.5 py-1.5 text-left text-[13px] ${activeId === "portfolio" ? "bg-primary/10 font-semibold text-primary" : "hover:bg-surface-hover"}`}
              >
                Portfolio Dashboard
              </button>
              {filteredDashboards.length > 0 && (
                <>
                  <div className="mt-2 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted">Saved Dashboards</div>
                  <div className="max-h-48 overflow-y-auto">
                    {filteredDashboards.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => selectDash(d.id)}
                        className={`block w-full truncate rounded px-2.5 py-1.5 text-left text-[13px] ${activeId === d.id ? "bg-primary/10 font-semibold text-primary" : "hover:bg-surface-hover"}`}
                      >
                        {d.name}
                        {!d.mine && <span className="ml-1 text-[11px] text-muted">· {d.owner_name}</span>}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {ready && (
                <button
                  type="button"
                  onClick={() => {
                    setSwitcherOpen(false);
                    createCustomDashboard();
                  }}
                  className="mt-2 flex w-full items-center gap-1.5 border-t border-border px-2.5 pt-2 text-left text-[12.5px] font-semibold text-primary hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" /> Create Custom Dashboard
                </button>
              )}
            </div>
          )}
          {activeDash?.mine && (
            <button type="button" onClick={renameCurrent} title="Rename dashboard" className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border text-subtle hover:bg-surface-hover hover:text-heading">
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
          <button type="button" onClick={() => router.refresh()} title="Refresh" className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border text-subtle hover:bg-surface-hover hover:text-heading">
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {ready && (
            <button
              type="button"
              disabled={pending}
              onClick={() => setGalleryOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
            >
              <Plus className="h-4 w-4" /> Add Widget
            </button>
          )}
          {ready && (
            <button type="button" disabled={pending} onClick={cloneCurrent} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[12.5px] font-semibold text-heading hover:bg-surface-hover">
              <Copy className="h-3.5 w-3.5" /> Clone
            </button>
          )}
          {activeDash?.mine && canShare && (
            <button type="button" disabled={pending} onClick={toggleShare} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[12.5px] font-semibold text-heading hover:bg-surface-hover">
              <Share2 className="h-3.5 w-3.5" /> {activeDash.shared ? "Shared" : "Share"}
            </button>
          )}
          {activeDash?.mine && (
            <button type="button" disabled={pending} onClick={deleteCurrent} aria-label="Delete dashboard" className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border text-danger-text hover:bg-danger-soft">
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Portfolio Dashboard Preset */}
      {activeId === "portfolio" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: "Active Projects", val: portfolio.activeProjects, sub: "In progress", tone: "text-primary" },
              { label: "Completed Projects", val: portfolio.completedProjects, sub: "Finished", tone: "text-heading" },
              { label: "Open Tasks", val: kpiOf(baseReport, "open"), sub: "Across all projects", tone: "text-heading" },
              { label: "Overdue Tasks", val: kpiOf(baseReport, "overdue"), sub: "Needs attention", tone: "text-danger-text" },
              { label: "Due This Week", val: kpiOf(baseReport, "week"), sub: "Next 7 days", tone: "text-warning-text" },
              { label: "Project Groups", val: portfolio.projectGroups, sub: "Portfolios", tone: "text-heading" },
            ].map((k) => (
              <div key={k.label} className="rounded-lg border border-border bg-surface px-3.5 py-3">
                <div className="text-[11.5px] font-semibold text-subtle">{k.label}</div>
                <div className={`mt-1 text-[26px] font-bold leading-tight tabular-nums ${k.tone}`}>{k.val.toLocaleString("en-IN")}</div>
                <div className="mt-1 text-[11px] text-muted">{k.sub}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {/* Project Status Donut */}
            <section className="overflow-hidden rounded-lg border border-border bg-surface">
              <div className="flex items-center justify-between border-b border-border bg-surface-hover/50 px-4 py-2.5">
                <div>
                  <h2 className="text-[13.5px] font-semibold text-heading">Project Status Report</h2>
                  <p className="text-[11.5px] text-subtle">Total: {portfolio.totalProjects} projects</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-6 p-5">
                <div className="relative flex h-36 w-36 shrink-0 items-center justify-center">
                  <svg className="h-36 w-36 -rotate-90" viewBox="0 0 140 140" aria-hidden>
                    <circle cx="70" cy="70" r="54" fill="none" strokeWidth="18" className="stroke-border" />
                    {donutSegments.map((s) => (
                      <circle
                        key={s.label}
                        cx="70"
                        cy="70"
                        r={s.r}
                        fill="none"
                        stroke={s.color}
                        strokeWidth="18"
                        strokeDasharray={`${s.len} ${s.c}`}
                        strokeDashoffset={-s.offset}
                      />
                    ))}
                  </svg>
                  <div className="absolute flex flex-col items-center justify-center">
                    <span className="text-[22px] font-bold text-heading tabular-nums">{portfolio.totalProjects}</span>
                    <span className="text-[11px] text-muted">Projects</span>
                  </div>
                </div>
                <ul className="space-y-2 text-[13px]">
                  {portfolio.byStatus.map((s) => (
                    <li key={s.label} className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
                      <span className="font-semibold text-heading">{s.label}</span>
                      <span className="tabular-nums text-subtle">— {s.count}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            {/* Project Group Report */}
            <section className="overflow-hidden rounded-lg border border-border bg-surface">
              <div className="border-b border-border bg-surface-hover/50 px-4 py-2.5">
                <h2 className="text-[13.5px] font-semibold text-heading">Project Group Report</h2>
                <p className="text-[11.5px] text-subtle">Total: {portfolio.totalProjects} projects</p>
              </div>
              <div className="space-y-2.5 p-4">
                {portfolio.byGroup.slice(0, 7).map((g) => (
                  <div key={g.label} className="grid grid-cols-[140px_minmax(0,1fr)_32px] items-center gap-2.5 text-[12.5px]">
                    <span className="truncate font-medium text-heading">{g.label}</span>
                    <div className="h-4 overflow-hidden rounded border border-border bg-surface-hover">
                      <div className="h-full bg-primary" style={{ width: `${Math.round((g.count / maxGroup) * 100)}%` }} />
                    </div>
                    <span className="text-right font-semibold tabular-nums text-heading">{g.count}</span>
                  </div>
                ))}
              </div>
            </section>

            {/* Projects by Owner */}
            <section className="overflow-hidden rounded-lg border border-border bg-surface">
              <div className="border-b border-border bg-surface-hover/50 px-4 py-2.5">
                <h2 className="text-[13.5px] font-semibold text-heading">Project Owner Report</h2>
                <p className="text-[11.5px] text-subtle">Projects owned per lead</p>
              </div>
              <div className="space-y-2.5 p-4">
                {portfolio.byOwner.slice(0, 7).map((o) => (
                  <div key={o.label} className="grid grid-cols-[140px_minmax(0,1fr)_32px] items-center gap-2.5 text-[12.5px]">
                    <span className="truncate font-medium text-heading">{o.label}</span>
                    <div className="h-4 overflow-hidden rounded border border-border bg-surface-hover">
                      <div className="h-full bg-info" style={{ width: `${Math.round((o.count / maxOwner) * 100)}%` }} />
                    </div>
                    <span className="text-right font-semibold tabular-nums text-heading">{o.count}</span>
                  </div>
                ))}
              </div>
            </section>

            {/* Project Timeline Summary */}
            <section className="overflow-hidden rounded-lg border border-border bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-hover/50 px-4 py-2.5">
                <div>
                  <h2 className="text-[13.5px] font-semibold text-heading">Project Timeline Summary</h2>
                  <p className="text-[11.5px] text-subtle">Starting / Running / Finishing</p>
                </div>
                <div className="flex items-center gap-3 text-[11px] font-medium text-subtle">
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-info" />Starting</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-primary" />Running</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-warning" />Finishing</span>
                </div>
              </div>
              <div className="grid grid-cols-6 items-end gap-2 p-4 pt-6" style={{ height: 180 }}>
                {portfolio.timeline.slice(0, 6).map((m) => (
                  <div key={m.month} className="flex h-full flex-col items-center justify-end gap-1.5">
                    <div className="flex h-28 items-end gap-1">
                      <div title={`Starting: ${m.starting}`} className="w-2.5 rounded-t bg-info" style={{ height: `${Math.max(4, Math.round((m.starting / maxTimeline) * 100))}%` }} />
                      <div title={`Running: ${m.running}`} className="w-2.5 rounded-t bg-primary" style={{ height: `${Math.max(4, Math.round((m.running / maxTimeline) * 100))}%` }} />
                      <div title={`Finishing: ${m.finishing}`} className="w-2.5 rounded-t bg-warning" style={{ height: `${Math.max(4, Math.round((m.finishing / maxTimeline) * 100))}%` }} />
                    </div>
                    <span className="text-[11px] font-semibold text-subtle">{m.month}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      ) : (
        /* Saved Custom Dashboard Grid */
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(activeDash?.widgets || []).map((w, i) => {
            const d = (w.project && projectReports[w.project]) || baseReport;
            const note = w.project ? pname.get(w.project) || "a project you can't see" : undefined;
            const removeFn = activeDash?.mine
              ? () => persistWidgets(activeDash, activeDash.name, activeDash.widgets.filter((_, j) => j !== i), activeDash.shared)
              : undefined;
            if (w.kind === "custom_kpi") {
              return <CustomKpiCard key={i} widget={w} report={d} portfolio={portfolio} projectName={note} onRemove={removeFn} />;
            }
            if (w.kind === "embed" && w.url) {
              return (
                <section key={i} className="overflow-hidden rounded-lg border border-border bg-surface sm:col-span-2">
                  <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-hover/50 px-3.5 py-2">
                    <span className="truncate text-[13px] font-semibold text-heading">{w.title || "Embedded Link"}</span>
                    <div className="flex items-center gap-1.5">
                      <a href={w.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-6 items-center gap-1 rounded border border-border bg-surface px-2 text-[11px] font-medium text-subtle hover:text-heading">
                        Open <ExternalLink className="h-3 w-3" />
                      </a>
                      {removeFn && (
                        <button type="button" onClick={removeFn} aria-label="Remove widget" className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted hover:text-danger-text">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <iframe
                    src={w.url}
                    title={w.title || "Embedded widget"}
                    sandbox="allow-scripts allow-same-origin allow-forms"
                    className="h-72 w-full border-0 bg-surface"
                  />
                </section>
              );
            }
            const wide = !w.kind.startsWith("kpi:");
            return (
              <div key={i} className={`relative ${wide ? "sm:col-span-2" : ""}`}>
                {removeFn && (
                  <button
                    type="button"
                    onClick={removeFn}
                    aria-label="Remove widget"
                    className="absolute right-2 top-2 z-10 inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted hover:text-danger-text"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                <Widget kind={w.kind} data={d} note={note} />
              </div>
            );
          })}
          {(activeDash?.widgets || []).length === 0 && (
            <div className="col-span-full rounded-lg border border-border bg-surface p-8 text-center">
              <p className="text-[13.5px] font-medium text-heading">No widgets on this dashboard yet.</p>
              <button type="button" onClick={() => setGalleryOpen(true)} className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-[13px] font-semibold text-primary-foreground">
                <Plus className="h-4 w-4" /> Add Widget
              </button>
            </div>
          )}
        </div>
      )}

      {/* Widgets Gallery Modal */}
      {galleryOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="flex max-h-[88dvh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-border bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-hover/50 px-4 py-3">
              <div className="text-[15px] font-bold text-heading">Widgets Gallery</div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={gallerySearch}
                  onChange={(e) => setGallerySearch(e.target.value)}
                  placeholder="Search widgets..."
                  className="h-8 w-48 rounded-md border border-border bg-surface px-2.5 text-[12.5px] focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    setGalleryOpen(false);
                    setEmbedOpen(true);
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-surface px-3 text-[12.5px] font-semibold text-heading hover:bg-surface-hover"
                >
                  + Embed URL
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGalleryOpen(false);
                    setBuilderOpen(true);
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-3 text-[12.5px] font-semibold text-primary-foreground"
                >
                  <Plus className="h-3.5 w-3.5" /> Create Widget
                </button>
                <button type="button" onClick={() => setGalleryOpen(false)} aria-label="Close" className="inline-flex h-8 w-8 items-center justify-center rounded border border-border text-subtle hover:bg-surface-hover">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              {GALLERY_GROUPS.map((g) => {
                const items = g.items.filter((it) => it.title.toLowerCase().includes(gallerySearch.trim().toLowerCase()));
                if (!items.length) return null;
                return (
                  <div key={g.category}>
                    <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-subtle">{g.category}</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {items.map((it) => {
                        const idx = flatGallery.findIndex((x) => x.title === it.title && x.category === g.category);
                        const sel = selectedGal.includes(idx);
                        return (
                          <button
                            key={it.title}
                            type="button"
                            onClick={() =>
                              setSelectedGal((prev) => (sel ? prev.filter((x) => x !== idx) : prev.length < 10 ? [...prev, idx] : prev))
                            }
                            className={`rounded-lg border p-3 text-left transition-colors ${sel ? "border-primary bg-primary/10" : "border-border bg-surface hover:border-primary/60"}`}
                          >
                            <div className="text-[10px] font-bold uppercase tracking-wider text-muted">{it.type}</div>
                            <div className="mt-1 text-[13px] font-semibold text-heading">{it.title}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {/* Fallback legacy widgets list reference to keep HOD_WIDGETS used */}
              <div className="text-[11px] text-muted">{HOD_WIDGETS.length} standard metrics available.</div>
            </div>
            <div className="flex items-center justify-between border-t border-border bg-surface-hover/50 px-4 py-2.5">
              <span className="text-[12.5px] font-semibold text-subtle">{selectedGal.length} / 10 selected</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setGalleryOpen(false)} className="h-9 rounded-md border border-border bg-surface px-3.5 text-[13px] font-medium">Cancel</button>
                <button type="button" disabled={selectedGal.length === 0 || pending} onClick={addSelectedFromGallery} className="h-9 rounded-md bg-primary px-4 text-[13px] font-semibold text-primary-foreground disabled:opacity-50">
                  Add Selected
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Embedded URL Widget Builder Modal */}
      {embedOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-border bg-surface">
            <div className="flex items-center justify-between border-b border-border bg-surface-hover/50 px-4 py-3">
              <div className="text-[15px] font-bold text-heading">Add Embedded URL Widget</div>
              <button type="button" onClick={() => setEmbedOpen(false)} aria-label="Close" className="inline-flex h-8 w-8 items-center justify-center rounded border border-border text-subtle hover:bg-surface-hover">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-4">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-subtle">Widget Title</label>
                <input value={embedTitle} onChange={(e) => setEmbedTitle(e.target.value)} maxLength={60} className="h-9 w-full rounded-md border border-border px-2.5 text-[13px]" />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-subtle">Embedded URL (https:// only)</label>
                <input value={embedUrl} onChange={(e) => setEmbedUrl(e.target.value)} placeholder="https://" className="h-9 w-full rounded-md border border-border px-2.5 text-[13px]" />
              </div>
              <div className="overflow-hidden rounded-lg border border-border bg-background">
                {/^https:\/\//i.test(embedUrl.trim()) ? (
                  <iframe
                    src={embedUrl.trim()}
                    title={embedTitle || "Embed preview"}
                    sandbox="allow-scripts allow-same-origin allow-forms"
                    className="h-56 w-full border-0 bg-surface"
                  />
                ) : (
                  <div className="flex h-44 items-center justify-center px-4 text-center text-[12.5px] text-muted">
                    Add a valid https:// link to preview embedded content here.
                  </div>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-border bg-surface-hover/50 px-4 py-2.5">
              <button type="button" onClick={() => setEmbedOpen(false)} className="h-9 rounded-md border border-border bg-surface px-3.5 text-[13px] font-medium">Cancel</button>
              <button type="button" disabled={!/^https:\/\//i.test(embedUrl.trim()) || pending} onClick={saveEmbedWidget} className="h-9 rounded-md bg-primary px-4 text-[13px] font-semibold text-primary-foreground disabled:opacity-50">
                Save Widget
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2-Pane Live Custom KPI Widget Builder Modal */}
      {builderOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="flex max-h-[90dvh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-border bg-surface">
            <div className="flex items-center justify-between border-b border-border bg-surface-hover/50 px-4 py-3">
              <div className="text-[15px] font-bold text-heading">Create Custom KPI Widget</div>
              <button type="button" onClick={() => setBuilderOpen(false)} aria-label="Close" className="inline-flex h-8 w-8 items-center justify-center rounded border border-border text-subtle hover:bg-surface-hover">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1.3fr)_360px]">
              {/* Left live preview */}
              <div className="flex flex-col items-center justify-center bg-background p-6">
                <div className="mb-3 text-[11px] font-bold uppercase tracking-wider text-muted">Live Preview</div>
                <div className="w-full max-w-sm">
                  <CustomKpiCard
                    widget={{
                      kind: "custom_kpi",
                      title: bTitle,
                      module: bModule,
                      metric: bMetric,
                      label: bLabel,
                      unit: bUnit || null,
                      unitPos: bUnitPos,
                      color: bColor,
                      showComparison: bComp,
                      showSparkline: bSpark,
                    }}
                    report={(bProject && projectReports[bProject]) || baseReport}
                    portfolio={portfolio}
                    projectName={bProject ? pname.get(bProject) : undefined}
                  />
                </div>
              </div>
              {/* Right Widget Settings */}
              <div className="space-y-4 border-t border-border bg-surface p-4 lg:border-l lg:border-t-0">
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-subtle">Widget Title</label>
                  <input value={bTitle} onChange={(e) => setBTitle(e.target.value)} maxLength={60} className="h-9 w-full rounded-md border border-border px-2.5 text-[13px]" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-subtle">Module</label>
                    <select
                      value={bModule}
                      onChange={(e) => {
                        const m = e.target.value as "Task" | "Project" | "Milestone";
                        setBModule(m);
                        setBMetric(m === "Project" ? "active_projects" : "open");
                        setBLabel(`Count of ${m}`);
                      }}
                      className="h-9 w-full rounded-md border border-border bg-surface px-2 text-[12.5px]"
                    >
                      <option value="Task">Task</option>
                      <option value="Project">Project</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-subtle">Metric</label>
                    <select value={bMetric} onChange={(e) => setBMetric(e.target.value)} className="h-9 w-full rounded-md border border-border bg-surface px-2 text-[12.5px]">
                      {bModule === "Project" ? (
                        <>
                          <option value="active_projects">Active projects</option>
                          <option value="completed_projects">Completed projects</option>
                          <option value="project_groups">Project groups</option>
                          <option value="total_projects">Total projects</option>
                        </>
                      ) : (
                        <>
                          <option value="open">Open tasks</option>
                          <option value="overdue">Overdue tasks</option>
                          <option value="week">Due in 7 days</option>
                          <option value="nodate">No due date</option>
                          <option value="closed_month">Closed this month</option>
                          <option value="slipped">Due date moved</option>
                        </>
                      )}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-subtle">Label</label>
                  <input value={bLabel} onChange={(e) => setBLabel(e.target.value)} maxLength={60} className="h-9 w-full rounded-md border border-border px-2.5 text-[13px]" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-subtle">Project Scope</label>
                  <select value={bProject} onChange={(e) => setBProject(e.target.value)} className="h-9 w-full rounded-md border border-border bg-surface px-2 text-[12.5px]">
                    <option value="">All my projects</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-subtle">Unit & Position</label>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: "None", u: "", pos: "R" as const },
                      { label: "₹", u: "₹", pos: "L" as const },
                      { label: "%", u: "%", pos: "R" as const },
                      { label: "days", u: "d", pos: "R" as const },
                    ].map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => {
                          setBUnit(opt.u);
                          setBUnitPos(opt.pos);
                        }}
                        className={`h-8 rounded border px-2.5 text-[12px] font-semibold ${bUnit === opt.u ? "border-primary bg-primary text-primary-foreground" : "border-border text-heading hover:bg-surface-hover"}`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-subtle">Themes (10 Presets)</label>
                  <div className="flex flex-wrap gap-2">
                    {KPI_THEMES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-label={`Theme ${c}`}
                        onClick={() => setBColor(c)}
                        className={`h-6 w-6 rounded-full border-2 ${bColor === c ? "scale-110 border-heading" : "border-transparent"}`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
                <div className="space-y-2 border-t border-border pt-3 text-[12.5px]">
                  <label className="flex cursor-pointer items-center gap-2 font-medium">
                    <input type="checkbox" checked={bComp} onChange={(e) => setBComp(e.target.checked)} />
                    Show comparison subtitle
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 font-medium">
                    <input type="checkbox" checked={bSpark} onChange={(e) => setBSpark(e.target.checked)} />
                    Show trend-line sparkline
                  </label>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-border bg-surface-hover/50 px-4 py-2.5">
              <button type="button" onClick={() => setBuilderOpen(false)} className="h-9 rounded-md border border-border bg-surface px-3.5 text-[13px] font-medium">Cancel</button>
              <button type="button" disabled={pending} onClick={saveBuilderWidget} className="h-9 rounded-md bg-primary px-4 text-[13px] font-semibold text-primary-foreground disabled:opacity-50">
                Save Widget
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
