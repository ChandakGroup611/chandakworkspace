"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useState } from "react";
import { useDashboardConfig } from "@/hooks/useDashboardConfig";
import { WidgetRegistry } from "./WidgetRegistry";
import { CustomizeDashboardModal } from "./CustomizeDashboardModal";
import { MetricsListModal, DrillDownFilter } from "../widgets/MetricsListModal";
import { AppButton } from "@/components/ui/AppButton";
import { Settings2, AlertTriangle, Sparkles, SlidersHorizontal, LayoutDashboard, ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";

class WidgetErrorBoundary extends React.Component<{ children: React.ReactNode, type: string }, { hasError: boolean, error: Error | null }> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error(`[DashboardEngine] Widget "${this.props.type}" crashed:`, error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="h-full flex flex-col items-center justify-center p-6 border border-danger-border bg-danger-soft rounded-lg text-center">
          <AlertTriangle className="w-8 h-8 text-danger/50 mb-3" />
          <h3 className="text-sm font-semibold text-danger-text">Widget unavailable</h3>
          <p className="text-xs text-danger/70 mt-1 max-w-[200px] truncate">{this.state.error?.message || "An error occurred"}</p>
        </div>
      );
    }
    return this.props.children;
  }
}

export interface DashboardEngineProps {
  metrics: any[];
  kpis?: any;
  isCustomizeOpen?: boolean;
  onCustomizeOpenChange?: (open: boolean) => void;
  allCollapsed?: boolean;
}

const SECTIONS = [
  {
    id: "executive_center",
    title: "Executive command & action center",
    description: "Digest, KPI cards, SLA countdown, deadlines & live feed",
    icon: Sparkles,
    types: ["executive_digest", "sla_countdown", "kpi", "upcoming_deadlines", "recent_tickets", "activity_feed"]
  },
  {
    id: "operational_intelligence",
    title: "Operational & departmental intelligence",
    description: "Department health, bottleneck radar, workload & resolution velocity",
    icon: SlidersHorizontal,
    types: ["departmental_health", "bottleneck_radar", "risk_intelligence", "status_comparison", "resolution_velocity", "sla_governance", "workload_intelligence", "charts"]
  },
  {
    id: "execution_velocity",
    title: "Execution & active sprint velocity",
    description: "Active sprint Kanban board, flow stages & team throughput",
    icon: LayoutDashboard,
    types: ["kanban", "team_performance"]
  }
];

export function DashboardEngine({
  metrics,
  kpis,
  isCustomizeOpen: controlledCustomizeOpen,
  onCustomizeOpenChange,
  allCollapsed = false,
}: DashboardEngineProps) {
  const { layout, loading, saveLayout, resetToDefault } = useDashboardConfig();
  const [internalCustomizeOpen, setInternalCustomizeOpen] = useState(false);
  const isCustomizeOpen = controlledCustomizeOpen ?? internalCustomizeOpen;
  const setIsCustomizeOpen = onCustomizeOpenChange ?? setInternalCustomizeOpen;
  const [isListModalOpen, setIsListModalOpen] = useState(false);
  const [drillDownFilter, setDrillDownFilter] = useState<DrillDownFilter | null>(null);

  const handleDrillDown = (filter: DrillDownFilter) => {
    setDrillDownFilter(filter);
    setIsListModalOpen(true);
  };

  const handleOpenGeneralList = () => {
    setDrillDownFilter(null);
    setIsListModalOpen(true);
  };

  if (loading) {
    return <div className="flex h-64 w-full items-center justify-center"><ChandakLoader size="sm" subtitle="Loading the dashboard…" /></div>;
  }

  // Active widgets ordered by user preference (Executive smart digest & SLA ticker hidden per dashboard cleanup)
  const activeWidgets = layout
    .filter(w => w.order !== -1 && w.type !== "executive_digest" && w.type !== "sla_countdown")
    .sort((a, b) => a.order - b.order);

  return (
    <div id="dashboard-export-area" className="w-full relative">
      {!allCollapsed && activeWidgets.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {activeWidgets.map(widgetConfig => {
            const WidgetComponent = WidgetRegistry[widgetConfig.type];
            if (!WidgetComponent) return null;
            return (
              <div
                key={widgetConfig.id}
                className={cn(
                  widgetConfig.colSpan === 4 && "col-span-1 md:col-span-2 lg:col-span-4",
                  widgetConfig.colSpan === 3 && "col-span-1 md:col-span-2 lg:col-span-3",
                  widgetConfig.colSpan === 2 && "col-span-1 md:col-span-2 lg:col-span-2",
                  widgetConfig.colSpan === 1 && "col-span-1",
                  "h-full min-w-0"
                )}
              >
                <WidgetErrorBoundary type={widgetConfig.type}>
                  <WidgetComponent
                    metrics={metrics}
                    kpis={kpis}
                    {...widgetConfig.props}
                    onOpenList={handleOpenGeneralList}
                    onDrillDown={handleDrillDown}
                  />
                </WidgetErrorBoundary>
              </div>
            );
          })}
        </div>
      )}

      {allCollapsed && activeWidgets.length > 0 && (
        <div className="rounded-lg border border-border bg-surface/60 p-6 text-center text-xs text-muted-foreground">
          All dashboard sections are minimized. Click <strong>Expand All Sections</strong> above to view widgets.
        </div>
      )}

      {activeWidgets.length === 0 && (
        <div className="flex flex-col items-center justify-center p-12 mt-8 text-center rounded-lg theme-card-structural border-border">
          <Settings2 className="w-12 h-12 mb-4 text-muted-foreground/30" />
          <h3 className="text-lg font-semibold text-foreground">Dashboard is empty</h3>
          <p className="mt-2 text-sm text-muted-foreground max-w-md">
            All widgets have been hidden. Click customise to add enterprise widgets back to your command center.
          </p>
          <AppButton variant="primary" className="mt-6" onClick={() => setIsCustomizeOpen(true)}>
            Customise dashboard
          </AppButton>
        </div>
      )}

      {isCustomizeOpen && (
        <CustomizeDashboardModal 
          isOpen={isCustomizeOpen} 
          onClose={() => setIsCustomizeOpen(false)} 
          layout={layout}
          onSave={saveLayout}
          onReset={resetToDefault}
        />
      )}

      <MetricsListModal 
        isOpen={isListModalOpen} 
        onClose={() => {
          setIsListModalOpen(false);
          setDrillDownFilter(null);
        }} 
        metrics={metrics}
        filter={drillDownFilter}
      />
    </div>
  );
}
