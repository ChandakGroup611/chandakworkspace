"use client";

import React, { useEffect, useState } from "react";
import { Award, BarChart3, History, Zap } from "lucide-react";
import type { ConsultantPartner, DrawingItem } from "../types";
import { DesignReportsAnalytics } from "./DesignReportsAnalytics";
import { DesignIntelligenceView } from "./DesignIntelligenceView";
import { ConsultantPerformanceView } from "./ConsultantPerformanceView";
import { RevisionHistoryLogs } from "./RevisionHistoryLogs";

export type ReportsHubTab = "OVERVIEW" | "INTELLIGENCE" | "CONSULTANTS" | "REVISIONS";

interface DesignReportsHubProps {
  drawings: DrawingItem[];
  consultants: ConsultantPartner[];
  onOpenMarkupStudio?: (drawing: { id: string; code: string; title: string; discipline: string; project?: string }) => void;
  initialTab?: ReportsHubTab;
}

export const DesignReportsHub: React.FC<DesignReportsHubProps> = ({
  drawings,
  consultants,
  onOpenMarkupStudio,
  initialTab = "OVERVIEW",
}) => {
  const [activeTab, setActiveTab] = useState<ReportsHubTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-border bg-surface p-1.5 shadow-xs">
        {[
          { id: "OVERVIEW" as const, label: "Overview", icon: BarChart3 },
          { id: "INTELLIGENCE" as const, label: "Design intelligence & CSV", icon: Zap },
          { id: "CONSULTANTS" as const, label: "Consultant scorecard", icon: Award },
          { id: "REVISIONS" as const, label: "Revision history", icon: History },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-sunken hover:text-foreground"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === "OVERVIEW" && (
        <DesignReportsAnalytics drawings={drawings} consultants={consultants} />
      )}
      {activeTab === "INTELLIGENCE" && <DesignIntelligenceView />}
      {activeTab === "CONSULTANTS" && <ConsultantPerformanceView />}
      {activeTab === "REVISIONS" && (
        <RevisionHistoryLogs drawings={drawings} onOpenMarkupStudio={onOpenMarkupStudio} />
      )}
    </div>
  );
};
