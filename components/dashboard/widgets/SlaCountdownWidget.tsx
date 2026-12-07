"use client";

import React, { useState, useEffect, useMemo } from "react";
import { BaseWidget } from "./BaseWidget";
import { Clock, AlertTriangle, ShieldAlert, ArrowRight, ExternalLink, CheckCircle, Flame, Filter } from "lucide-react";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";
import { DrillDownFilter } from "./MetricsListModal";
import { isItemResolved } from "@/lib/dashboard/metric-filters";

interface SlaCountdownWidgetProps {
  metrics?: any[];
  onDrillDown?: (filter: DrillDownFilter) => void;
}

export function SlaCountdownWidget({ metrics = [], onDrillDown }: SlaCountdownWidgetProps) {
  const [currentTime, setCurrentTime] = useState<number>(() => Date.now());
  const [activeTab, setActiveTab] = useState<"all" | "critical" | "urgent" | "warning" | "breached">("all");

  // Update timers every 10 seconds, paused when tab is hidden
  useEffect(() => {
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      setCurrentTime(Date.now());
    }, 10000);
    return () => clearInterval(interval);
  }, []);

  const categorizedItems = useMemo(() => {
    const critical: any[] = [];
    const urgent: any[] = [];
    const warning: any[] = [];
    const breached: any[] = [];

    metrics.forEach(m => {
      if (isItemResolved(m) || !m.dueDate) return;

      const dueMs = new Date(m.dueDate).getTime();
      const diffMs = dueMs - currentTime;

      if (diffMs <= 0 || m.isOverdue || m.slaBreached) {
        breached.push({ ...m, diffMs });
      } else if (diffMs <= 2 * 3600 * 1000) {
        critical.push({ ...m, diffMs });
      } else if (diffMs <= 8 * 3600 * 1000) {
        urgent.push({ ...m, diffMs });
      } else if (diffMs <= 24 * 3600 * 1000) {
        warning.push({ ...m, diffMs });
      }
    });

    // Sort by most urgent first
    critical.sort((a, b) => a.diffMs - b.diffMs);
    urgent.sort((a, b) => a.diffMs - b.diffMs);
    warning.sort((a, b) => a.diffMs - b.diffMs);
    breached.sort((a, b) => a.diffMs - b.diffMs);

    return { critical, urgent, warning, breached };
  }, [metrics, currentTime]);

  const activeList = useMemo(() => {
    if (activeTab === "critical") return categorizedItems.critical;
    if (activeTab === "urgent") return categorizedItems.urgent;
    if (activeTab === "warning") return categorizedItems.warning;
    if (activeTab === "breached") return categorizedItems.breached;
    return [
      ...categorizedItems.critical,
      ...categorizedItems.urgent,
      ...categorizedItems.warning,
      ...categorizedItems.breached
    ].slice(0, 10);
  }, [categorizedItems, activeTab]);

  const formatCountdown = (diffMs: number) => {
    if (diffMs <= 0) {
      const overdueMs = Math.abs(diffMs);
      const hours = Math.floor(overdueMs / (1000 * 3600));
      const mins = Math.floor((overdueMs % (1000 * 3600)) / (1000 * 60));
      return `Breached by ${hours}h ${mins}m`;
    }

    const hours = Math.floor(diffMs / (1000 * 3600));
    const mins = Math.floor((diffMs % (1000 * 3600)) / (1000 * 60));
    const secs = Math.floor((diffMs % (1000 * 60)) / 1000);

    if (hours > 0) {
      return `${hours}h ${mins}m ${secs}s`;
    }
    return `${mins}m ${secs}s`;
  };

  const totalUrgent = categorizedItems.critical.length + categorizedItems.urgent.length + categorizedItems.warning.length + categorizedItems.breached.length;

  return (
    <BaseWidget 
      id="sla-countdown-radar" 
      title="SLA early warning & breach ticker"
      subtitle="Real-time resolution countdown for high-urgency active items"
      icon={<Flame className="w-5 h-5 text-danger-text animate-pulse" />}
      badge={
        categorizedItems.critical.length > 0 ? (
          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-danger-soft text-danger-text animate-pulse border border-danger-border shrink-0">
            {categorizedItems.critical.length} Critical alert{categorizedItems.critical.length > 1 ? "s" : ""}
          </span>
        ) : (
          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary/10 text-primary border border-primary/20 shrink-0">
            {totalUrgent} Tracked
          </span>
        )
      }
      collapsible={true}
      headerRight={
        onDrillDown && totalUrgent > 0 ? (
          <AppButton
            variant="outline"
            size="sm"
            onClick={() => onDrillDown({
              title: "SLA urgent & expiring items",
              description: "Items approaching or exceeding their service level deadlines.",
              urgency: "urgent"
            })}
            leftIcon={<Filter className="w-3.5 h-3.5" />}
            className="text-xs theme-card-structural"
          >
            View all ({totalUrgent})
          </AppButton>
        ) : undefined
      }
      noPadding
    >
      {/* Urgency Tabs */}
      <div className="px-4 sm:px-5 py-2.5 bg-surface/30 border-b border-border/40 flex items-center gap-2 overflow-x-auto text-xs custom-scrollbar">
        <button
          type="button"
          onClick={() => setActiveTab("all")}
          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
            activeTab === "all"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground hover:bg-surface"
          }`}
        >
          All urgencies ({totalUrgent})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("critical")}
          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap flex items-center gap-1.5 ${
            activeTab === "critical"
              ? "bg-danger text-white shadow-sm"
              : "text-danger-text hover:bg-danger-soft"
          }`}
        >
          <span className="w-2 h-2 rounded-full bg-danger animate-ping" />
          Critical &lt; 2h ({categorizedItems.critical.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("urgent")}
          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap flex items-center gap-1.5 ${
            activeTab === "urgent"
              ? "bg-warning text-white shadow-sm"
              : "text-warning-text hover:bg-warning-soft"
          }`}
        >
          Expiring today &lt; 8h ({categorizedItems.urgent.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("warning")}
          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
            activeTab === "warning"
              ? "bg-warning text-foreground shadow-sm"
              : "text-warning-text hover:bg-warning-soft"
          }`}
        >
          Next 24h ({categorizedItems.warning.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("breached")}
          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
            activeTab === "breached"
              ? "bg-danger-solid text-white shadow-sm"
              : "text-danger-text hover:bg-danger-soft"
          }`}
        >
          Breached ({categorizedItems.breached.length})
        </button>
      </div>

      {/* Items List */}
      <div className="divide-y divide-border/40 max-h-[360px] overflow-y-auto custom-scrollbar bg-surface/5">
        {activeList.length > 0 ? (
          activeList.map((item, idx) => {
            const isBreached = item.diffMs <= 0;
            const isCritical = item.diffMs > 0 && item.diffMs <= 2 * 3600 * 1000;
            const isUrgent = item.diffMs > 2 * 3600 * 1000 && item.diffMs <= 8 * 3600 * 1000;

            const itemUrl = item.module === "Tickets" ? `/tickets/${item.id}` :
                            item.module === "Requirements" ? `/requirements/${item.id}` :
                            item.module === "Workspaces" || item.module === "Sub Workspaces" ? `/workspaces?workspace=${item.id}` :
                            `/tasks/${item.id}`;

            return (
              <div key={`${item.id}-${idx}`} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-surface-hover/50 transition-colors group">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className={`p-2 rounded-lg shrink-0 mt-0.5 ${
                    isBreached ? 'bg-danger-soft text-danger-text border border-danger-border' :
                    isCritical ? 'bg-danger-soft text-danger-text border border-danger-border animate-pulse' :
                    isUrgent ? 'bg-warning-soft text-warning-text border border-warning-border' :
                    'bg-warning-soft text-warning-text border border-warning-border'
                  }`}>
                    {isBreached ? <ShieldAlert className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="font-mono text-[11px] font-semibold text-muted-foreground">{item.code}</span>
                      <span className="px-1.5 py-0.2 rounded text-[11px] font-semibold bg-surface border border-border text-foreground">
                        {item.module}
                      </span>
                      <span className="text-[11px] text-muted-foreground">• Assigned to: <strong className="text-foreground">{item.user}</strong> ({item.departmentName || "General"})</span>
                    </div>

                    <a href={itemUrl} className="text-xs font-semibold text-foreground hover:text-primary transition-colors line-clamp-1 block" title={item.title}>
                      {item.title}
                    </a>
                  </div>
                </div>

                {/* Countdown pill & Jump button */}
                <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                  <div className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-semibold flex items-center gap-1.5 ${
                    isBreached ? 'bg-danger-soft text-danger-text border-danger-border' :
                    isCritical ? 'bg-danger-soft text-danger-text border-danger-border' :
                    isUrgent ? 'bg-warning-soft text-warning-text border-warning-border' :
                    'bg-warning-soft text-warning-text border-warning-border'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${isBreached || isCritical ? 'bg-danger animate-ping' : 'bg-warning'}`} />
                    {formatCountdown(item.diffMs)}
                  </div>

                  <a
                    href={itemUrl}
                    className="p-1.5 rounded-lg bg-surface border border-border text-muted-foreground hover:text-foreground hover:bg-surface-hover transition-colors"
                    title="Jump to deliverable"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            );
          })
        ) : (
          <div className="p-8 text-center text-muted-foreground">
            <CheckCircle className="w-8 h-8 text-success-text mx-auto mb-2" />
            <div className="text-xs font-semibold text-foreground">No SLA Breaches or Critical Deadlines in this tier</div>
            <div className="text-[11px] text-muted-foreground mt-0.5">All active deliverables are running on schedule.</div>
          </div>
        )}
      </div>
    </BaseWidget>
  );
}
