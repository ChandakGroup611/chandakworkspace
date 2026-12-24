"use client";

import React, { useEffect, useState } from "react";
import { PauseCircle, Workflow } from "lucide-react";
import { ApprovalChainsView } from "./ApprovalChainsView";
import { SlaCalendarDashboardView } from "./SlaCalendarDashboardView";

export type WorkflowSettingsTab = "CHAINS" | "SLA";

interface DesignWorkflowSettingsViewProps {
  initialTab?: WorkflowSettingsTab;
}

export const DesignWorkflowSettingsView: React.FC<DesignWorkflowSettingsViewProps> = ({
  initialTab = "CHAINS",
}) => {
  const [activeTab, setActiveTab] = useState<WorkflowSettingsTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-border bg-surface p-1.5 shadow-xs">
        {[
          { id: "CHAINS" as const, label: "Approval chains & delegation", icon: Workflow },
          { id: "SLA" as const, label: "SLA & holiday calendar", icon: PauseCircle },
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

      {activeTab === "CHAINS" && <ApprovalChainsView />}
      {activeTab === "SLA" && <SlaCalendarDashboardView />}
    </div>
  );
};
