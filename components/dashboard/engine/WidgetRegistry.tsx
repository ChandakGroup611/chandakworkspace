"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React from "react";
import dynamic from "next/dynamic";

// Base wrappers
const ExecutiveKPIWidget = dynamic(() => import("../widgets/ExecutiveKPIWidget").then(m => m.ExecutiveKPIWidget), { ssr: false, loading: () => <div className="flex h-32 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });
const ChartWidget = dynamic(() => import("../widgets/ChartWidget").then(m => m.ChartWidget), { ssr: false, loading: () => <div className="flex h-64 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });
const KanbanWidget = dynamic(() => import("../widgets/KanbanWidget").then(m => m.KanbanWidget), { ssr: false, loading: () => <div className="flex h-64 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });
const DataTableWidget = dynamic(() => import("../widgets/DataTableWidget").then(m => m.DataTableWidget), { ssr: false, loading: () => <div className="flex h-64 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });
const ActivityFeedWidget = dynamic(() => import("../widgets/ActivityFeedWidget").then(m => m.ActivityFeedWidget), { ssr: false, loading: () => <div className="flex h-64 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });
const DeadlinesWidget = dynamic(() => import("../widgets/DeadlinesWidget").then(m => m.DeadlinesWidget), { ssr: false, loading: () => <div className="flex h-64 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });
const PerformanceWidget = dynamic(() => import("../widgets/PerformanceWidget").then(m => m.PerformanceWidget), { ssr: false, loading: () => <div className="flex h-64 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });
const SlaGovernanceWidget = dynamic(() => import("../widgets/SlaGovernanceWidget").then(m => m.SlaGovernanceWidget), { ssr: false, loading: () => <div className="flex h-64 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });
const WorkloadIntelligenceWidget = dynamic(() => import("../widgets/WorkloadIntelligenceWidget").then(m => m.WorkloadIntelligenceWidget), { ssr: false, loading: () => <div className="flex h-64 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });

const StatusComparisonWidget = dynamic(() => import("../widgets/StatusComparisonWidget").then(m => m.StatusComparisonWidget), { ssr: false, loading: () => <div className="flex h-64 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });
const RiskIntelligenceWidget = dynamic(() => import("../widgets/RiskIntelligenceWidget").then(m => m.RiskIntelligenceWidget), { ssr: false, loading: () => <div className="flex h-64 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });
const ResolutionVelocityWidget = dynamic(() => import("../widgets/ResolutionVelocityWidget").then(m => m.ResolutionVelocityWidget), { ssr: false, loading: () => <div className="flex h-64 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });

// Next-Gen Enterprise Additions
const ExecutiveDigestWidget = dynamic(() => import("../widgets/ExecutiveDigestWidget").then(m => m.ExecutiveDigestWidget), { ssr: false, loading: () => <div className="flex h-48 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });
const SlaCountdownWidget = dynamic(() => import("../widgets/SlaCountdownWidget").then(m => m.SlaCountdownWidget), { ssr: false, loading: () => <div className="flex h-64 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });
const BottleneckRadarWidget = dynamic(() => import("../widgets/BottleneckRadarWidget").then(m => m.BottleneckRadarWidget), { ssr: false, loading: () => <div className="flex h-64 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });
const DepartmentalHealthWidget = dynamic(() => import("../widgets/DepartmentalHealthWidget").then(m => m.DepartmentalHealthWidget), { ssr: false, loading: () => <div className="flex h-64 w-full items-center justify-center"><ChandakLoader size="sm" /></div> });

export const WidgetRegistry: Record<string, React.ComponentType<any>> = {
  executive_digest: ExecutiveDigestWidget,
  sla_countdown: SlaCountdownWidget,
  bottleneck_radar: BottleneckRadarWidget,
  departmental_health: DepartmentalHealthWidget,
  kpi: ExecutiveKPIWidget,
  charts: ChartWidget,
  kanban: KanbanWidget,
  recent_tickets: DataTableWidget,
  activity_feed: ActivityFeedWidget,
  upcoming_deadlines: DeadlinesWidget,
  team_performance: PerformanceWidget,
  sla_governance: SlaGovernanceWidget,
  workload_intelligence: WorkloadIntelligenceWidget,
  status_comparison: StatusComparisonWidget,
  risk_intelligence: RiskIntelligenceWidget,
  resolution_velocity: ResolutionVelocityWidget,
};
