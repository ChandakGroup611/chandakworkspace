"use client";

import React, { useMemo } from "react";
import { Target, FolderOpen, LayoutDashboard, CheckCircle, Clock, FileText, Layers, GitMerge, AlertTriangle, CalendarClock, UserX, ShieldAlert, CheckCircle2, Activity } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { BaseWidget } from "./BaseWidget";
import { DrillDownFilter } from "./MetricsListModal";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import {
  computeOperationalHealth,
  getDashboardDrilldownHref,
  getModuleListHref,
  getRequiredPermissionForRecord,
} from "@/lib/dashboard/metric-filters";
import { usePermissions } from "@/hooks/usePermissions";

interface ExecutiveKPIWidgetProps {
  metrics?: any[];
  analytics?: any;
  kpis?: any;
  onDrillDown?: (filter: DrillDownFilter) => void;
}

export function ExecutiveKPIWidget({ metrics = [], analytics, kpis: globalKpis }: ExecutiveKPIWidgetProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { hasPermission, hasAnyPermission } = usePermissions();
  const kpis = globalKpis || analytics?.kpis || analytics || {};

  const health = useMemo(() => computeOperationalHealth(metrics), [metrics]);

  const openSlice = (slice: string, title: string) => {
    router.push(getDashboardDrilldownHref({ slice, title }, pathname));
  };

  const handleCardClick = (moduleName: string, title: string) => {
    const reqPerm = getRequiredPermissionForRecord({ module: moduleName });
    const allowed = !reqPerm
      ? true
      : Array.isArray(reqPerm)
      ? hasAnyPermission(reqPerm)
      : hasPermission(reqPerm);
    if (!allowed) {
      toast.info(`You do not have permission to view ${title}.`);
      return;
    }
    const targetHref =
      getModuleListHref(moduleName) ||
      getDashboardDrilldownHref({ module: moduleName, title: `${title} Deliverables` }, pathname);
    router.push(targetHref);
  };

  const totalCount = (kpis.workspaces?.total || 0) + (kpis.sub_workspaces?.total || 0) + (kpis.tasks?.total || 0) + (kpis.sub_tasks?.total || 0) + (kpis.requirements?.total || 0) + (kpis.tickets?.total || 0);

  const healthCards = [
    { label: "Open / Active", value: health.open, slice: "open", icon: Activity, tone: "text-primary bg-accent-soft", border: "hover:border-primary/50" },
    { label: "Overdue", value: health.overdue, slice: "overdue", icon: AlertTriangle, tone: health.overdue > 0 ? "text-danger-text bg-danger-soft" : "text-muted bg-sunken", border: "hover:border-danger-border" },
    { label: "Due Soon (0–3d)", value: health.dueSoon, slice: "due_soon", icon: CalendarClock, tone: health.dueSoon > 0 ? "text-warning-text bg-warning-soft" : "text-muted bg-sunken", border: "hover:border-warning-border" },
    { label: "Pending Approval", value: health.pendingApproval, slice: "pending_approval", icon: ShieldAlert, tone: health.pendingApproval > 0 ? "text-info-text bg-info-soft" : "text-muted bg-sunken", border: "hover:border-info-border" },
    { label: "Unassigned", value: health.unassigned, slice: "unassigned", icon: UserX, tone: health.unassigned > 0 ? "text-warning-text bg-warning-soft" : "text-muted bg-sunken", border: "hover:border-warning-border" },
    { label: "On-Time Rate", value: `${health.onTimeRate}%`, slice: "on_time", icon: CheckCircle2, tone: "text-success-text bg-success-soft", border: "hover:border-success-border" },
  ];

  return (
    <BaseWidget
      id="kpi-main-group"
      title="Operational health & deliverables"
      subtitle="Click any KPI card to open its detailed tabular view"
      icon={<Target className="w-5 h-5 text-accent-soft-text" />}
      badge={
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-accent-soft text-accent-soft-text border border-border-active shrink-0 inline-flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
          <AnimatedCounter value={totalCount} duration={600} /> Total items
        </span>
      }
      collapsible={true}
    >
      {/* Row 1: Actionable Operational Health Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 w-full mb-4">
        {healthCards.map((c) => {
          const Icon = c.icon;
          return (
            <button
              key={c.slice}
              type="button"
              onClick={() => openSlice(c.slice, c.label)}
              className={`text-left rounded-xl bg-surface border border-border ${c.border} hover:bg-surface hover:shadow-md transition-all p-3.5 flex flex-col justify-between min-h-[96px] cursor-pointer`}
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-[11.5px] font-semibold leading-tight text-muted-foreground line-clamp-2 break-words">{c.label}</span>
                <span className={`inline-flex h-8 w-8 items-center justify-center rounded-[10px] shrink-0 ${c.tone}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <div className="text-[26px] sm:text-[28px] font-bold tracking-[-0.02em] text-foreground tabular-nums mt-1">
                {typeof c.value === "number" ? <AnimatedCounter value={c.value} /> : c.value}
              </div>
            </button>
          );
        })}
      </div>

      {/* Row 2: Module Volume KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5 w-full">
        {/* Workspaces KPI */}
        <div 
          onClick={() => handleCardClick("Workspaces", "Workspaces")} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
          className="block group cursor-pointer"
        >
          <div className="min-h-[120px] h-full overflow-hidden relative rounded-lg bg-surface/60 border border-border hover:border-success-border hover:bg-surface transition-all shadow-xs p-3.5 flex flex-col justify-between kpi-tile-interactive" style={{ "--kpi-glow-color": "color-mix(in srgb, var(--success) 25%, transparent)" } as React.CSSProperties}>
            <div className="absolute -bottom-3 -right-3 p-2 opacity-[0.05] dark:opacity-[0.08] kpi-watermark-icon text-success-text">
              <FolderOpen className="h-14 w-14" />
            </div>

            <div className="flex justify-between items-center mb-1 relative z-10">
              <h3 className="text-xs font-semibold leading-tight text-muted-foreground tracking-wide line-clamp-2 break-words">Workspaces</h3>
              <div className="p-1 rounded-md bg-success-soft text-success-text transition-transform duration-200">
                <FolderOpen className="h-3.5 w-3.5" />
              </div>
            </div>
            
            <div className="my-1 relative z-10">
              <span className="text-2xl sm:text-3xl font-semibold text-foreground drop-shadow-sm group-hover:text-success-text transition-colors">
                <AnimatedCounter value={kpis.workspaces?.total || 0} />
              </span>
            </div>

            <div className="flex items-center gap-1 text-[11px] text-muted-foreground relative z-10">
              <span className="text-success-text font-semibold"><AnimatedCounter value={kpis.workspaces?.resolved || 0} /> Done</span>
              <span>·</span>
              <span><AnimatedCounter value={(kpis.workspaces?.total || 0) - (kpis.workspaces?.resolved || 0)} /> Open</span>
            </div>
          </div>
        </div>

        {/* Sub Workspaces KPI */}
        <div 
          onClick={() => handleCardClick("Sub Workspaces", "Sub Workspaces")} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
          className="block group cursor-pointer"
        >
          <div className="min-h-[120px] h-full overflow-hidden relative rounded-lg bg-surface/60 border border-border hover:border-info-border hover:bg-surface transition-all shadow-xs p-3.5 flex flex-col justify-between kpi-tile-interactive" style={{ "--kpi-glow-color": "color-mix(in srgb, var(--info) 25%, transparent)" } as React.CSSProperties}>
            <div className="absolute -bottom-3 -right-3 p-2 opacity-[0.05] dark:opacity-[0.08] kpi-watermark-icon text-info-text">
              <Layers className="h-14 w-14" />
            </div>

            <div className="flex justify-between items-center mb-1 relative z-10">
              <h3 className="text-xs font-semibold leading-tight text-muted-foreground tracking-wide line-clamp-2 break-words">Sub workspaces</h3>
              <div className="p-1 rounded-md bg-info-soft text-info-text transition-transform duration-200">
                <Layers className="h-3.5 w-3.5" />
              </div>
            </div>
            
            <div className="my-1 relative z-10">
              <span className="text-2xl sm:text-3xl font-semibold text-foreground drop-shadow-sm group-hover:text-info-text transition-colors">
                <AnimatedCounter value={kpis.sub_workspaces?.total || 0} />
              </span>
            </div>

            <div className="flex items-center gap-1 text-[11px] text-muted-foreground relative z-10">
              <span className="text-info-text font-semibold"><AnimatedCounter value={kpis.sub_workspaces?.resolved || 0} /> Done</span>
              <span>·</span>
              <span><AnimatedCounter value={(kpis.sub_workspaces?.total || 0) - (kpis.sub_workspaces?.resolved || 0)} /> Open</span>
            </div>
          </div>
        </div>

        {/* Tasks KPI */}
        <div 
          onClick={() => handleCardClick("Tasks", "Tasks")} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
          className="block group cursor-pointer"
        >
          <div className="min-h-[120px] h-full overflow-hidden relative rounded-lg bg-surface/60 border border-border hover:border-info-border hover:bg-surface transition-all shadow-xs p-3.5 flex flex-col justify-between kpi-tile-interactive" style={{ "--kpi-glow-color": "color-mix(in srgb, var(--info) 25%, transparent)" } as React.CSSProperties}>
            <div className="absolute -bottom-3 -right-3 p-2 opacity-[0.05] dark:opacity-[0.08] kpi-watermark-icon text-info-text">
              <Target className="h-14 w-14" />
            </div>

            <div className="flex justify-between items-center mb-1 relative z-10">
              <h3 className="text-xs font-semibold leading-tight text-muted-foreground tracking-wide line-clamp-2 break-words">Tasks</h3>
              <div className="p-1 rounded-md bg-info-soft text-info-text transition-transform duration-200">
                <Target className="h-3.5 w-3.5" />
              </div>
            </div>
            
            <div className="my-1 relative z-10">
              <span className="text-2xl sm:text-3xl font-semibold text-foreground drop-shadow-sm group-hover:text-info-text transition-colors">
                <AnimatedCounter value={kpis.tasks?.total || 0} />
              </span>
            </div>
            
            <div className="flex flex-wrap items-center gap-1 text-[11px] font-medium text-muted-foreground relative z-10">
              <span className="text-info-text flex items-center gap-0.5 whitespace-nowrap"><CheckCircle className="h-3 w-3 shrink-0" /> <AnimatedCounter value={kpis.tasks?.resolved || 0} /> Done</span>
              <span className="text-muted-foreground/50">·</span>
              <span className="whitespace-nowrap"><AnimatedCounter value={(kpis.tasks?.total || 0) - (kpis.tasks?.resolved || 0)} /> Open</span>
            </div>
          </div>
        </div>

        {/* Sub Tasks KPI */}
        <div 
          onClick={() => handleCardClick("Sub Tasks", "Sub Tasks")} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
          className="block group cursor-pointer"
        >
          <div className="min-h-[120px] h-full overflow-hidden relative rounded-lg bg-surface/60 border border-border hover:border-border-active hover:bg-surface transition-all shadow-xs p-3.5 flex flex-col justify-between kpi-tile-interactive" style={{ "--kpi-glow-color": "color-mix(in srgb, var(--chart-3) 25%, transparent)" } as React.CSSProperties}>
            <div className="absolute -bottom-3 -right-3 p-2 opacity-[0.05] dark:opacity-[0.08] kpi-watermark-icon text-accent-soft-text">
              <GitMerge className="h-14 w-14" />
            </div>

            <div className="flex justify-between items-center mb-1 relative z-10">
              <h3 className="text-xs font-semibold leading-tight text-muted-foreground tracking-wide line-clamp-2 break-words">Sub tasks</h3>
              <div className="p-1 rounded-md bg-surface text-accent-soft-text transition-transform duration-200">
                <GitMerge className="h-3.5 w-3.5" />
              </div>
            </div>
            
            <div className="my-1 relative z-10">
              <span className="text-2xl sm:text-3xl font-semibold text-foreground drop-shadow-sm group-hover:text-accent-soft-text transition-colors">
                <AnimatedCounter value={kpis.sub_tasks?.total || 0} />
              </span>
            </div>
            
            <div className="flex flex-wrap items-center gap-1 text-[11px] font-medium text-muted-foreground relative z-10">
              <span className="text-accent-soft-text flex items-center gap-0.5 whitespace-nowrap"><CheckCircle className="h-3 w-3 shrink-0" /> <AnimatedCounter value={kpis.sub_tasks?.resolved || 0} /> Done</span>
              <span className="text-muted-foreground/50">·</span>
              <span className="whitespace-nowrap"><AnimatedCounter value={(kpis.sub_tasks?.total || 0) - (kpis.sub_tasks?.resolved || 0)} /> Open</span>
            </div>
          </div>
        </div>

        {/* Requirements KPI */}
        <div 
          onClick={() => handleCardClick("Requirements", "Requirements")} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
          className="block group cursor-pointer"
        >
          <div className="min-h-[120px] h-full overflow-hidden relative rounded-lg bg-surface/60 border border-border hover:border-border-active hover:bg-surface transition-all shadow-xs p-3.5 flex flex-col justify-between kpi-tile-interactive" style={{ "--kpi-glow-color": "color-mix(in srgb, var(--chart-1) 25%, transparent)" } as React.CSSProperties}>
            <div className="absolute -bottom-3 -right-3 p-2 opacity-[0.05] dark:opacity-[0.08] kpi-watermark-icon text-accent-soft-text">
              <FileText className="h-14 w-14" />
            </div>

            <div className="flex justify-between items-center mb-1 relative z-10">
              <h3 className="text-xs font-semibold leading-tight text-muted-foreground tracking-wide line-clamp-2 break-words">Requirements</h3>
              <div className="p-1 rounded-md bg-surface text-accent-soft-text transition-transform duration-200">
                <FileText className="h-3.5 w-3.5" />
              </div>
            </div>
            
            <div className="my-1 relative z-10">
              <span className="text-2xl sm:text-3xl font-semibold text-foreground drop-shadow-sm group-hover:text-accent-soft-text transition-colors">
                <AnimatedCounter value={kpis.requirements?.total || 0} />
              </span>
            </div>
            
            <div className="flex flex-wrap items-center gap-1 text-[11px] font-medium text-muted-foreground relative z-10">
              <span className="text-accent-soft-text flex items-center gap-0.5 whitespace-nowrap"><CheckCircle className="h-3 w-3 shrink-0" /> <AnimatedCounter value={kpis.requirements?.resolved || 0} /> Done</span>
              <span className="text-muted-foreground/50">·</span>
              <span className="whitespace-nowrap"><AnimatedCounter value={(kpis.requirements?.total || 0) - (kpis.requirements?.resolved || 0)} /> Open</span>
            </div>
          </div>
        </div>

        {/* Tickets KPI */}
        <div 
          onClick={() => handleCardClick("Tickets", "Tickets")} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
          className="block group cursor-pointer"
        >
          <div className="min-h-[120px] h-full overflow-hidden relative rounded-lg bg-surface/60 border border-border hover:border-border-active hover:bg-surface transition-all shadow-xs p-3.5 flex flex-col justify-between kpi-tile-interactive" style={{ "--kpi-glow-color": "color-mix(in srgb, var(--chart-1) 25%, transparent)" } as React.CSSProperties}>
            <div className="absolute -bottom-3 -right-3 p-2 opacity-[0.05] dark:opacity-[0.08] kpi-watermark-icon text-accent-soft-text">
              <LayoutDashboard className="h-14 w-14" />
            </div>

            <div className="flex justify-between items-center mb-1 relative z-10">
              <h3 className="text-xs font-semibold leading-tight text-muted-foreground tracking-wide line-clamp-2 break-words">Tickets</h3>
              <div className="p-1 rounded-md bg-surface text-accent-soft-text transition-transform duration-200">
                <LayoutDashboard className="h-3.5 w-3.5" />
              </div>
            </div>
            
            <div className="my-1 relative z-10">
              <span className="text-2xl sm:text-3xl font-semibold text-foreground drop-shadow-sm group-hover:text-accent-soft-text transition-colors">
                <AnimatedCounter value={kpis.tickets?.total || 0} />
              </span>
            </div>
            
            <div className="flex flex-wrap items-center gap-1 text-[11px] font-medium text-muted-foreground relative z-10">
              <span className="text-accent-soft-text flex items-center gap-0.5 whitespace-nowrap"><CheckCircle className="h-3 w-3 shrink-0" /> <AnimatedCounter value={kpis.tickets?.resolved || 0} /> Done</span>
              <span className="text-muted-foreground/50">·</span>
              <span className="whitespace-nowrap"><AnimatedCounter value={(kpis.tickets?.total || 0) - (kpis.tickets?.resolved || 0)} /> Open</span>
            </div>
          </div>
        </div>
      </div>
    </BaseWidget>
  );
}
