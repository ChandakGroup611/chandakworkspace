"use client";

import React from "react";
import Link from "next/link";
import { Briefcase, ListTodo, Layers, ArrowUpRight } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";

export function WorkloadIntelligence({ workload }: { workload: any }) {
  const maxLoad = Math.max(
    1,
    Number(workload?.active_tickets) || 0,
    Number(workload?.active_tasks) || 0,
    Number(workload?.active_requirements) || 0
  );
  const pct = (val: number) => `${Math.round(((Number(val) || 0) / maxLoad) * 100)}%`;

  return (
    <div className="p-6 rounded-lg border bg-card text-card-foreground shadow-sm h-full">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h3 className="text-sm font-semibold tracking-tight">Tactical workload</h3>
          
        </div>
        <div className="p-2 bg-accent-soft text-accent-soft-text rounded-lg">
          <Briefcase className="w-5 h-5" />
        </div>
      </div>

      <div className="space-y-4">
        {/* Workload Bars */}
        <div className="space-y-2">
          <div className="flex justify-between text-xs font-medium">
            <span className="flex items-center gap-2"><ListTodo className="w-4 h-4 text-accent-soft-text" /> Active tickets</span>
            <span>{workload.active_tickets}</span>
          </div>
          <div className="w-full bg-muted h-2 rounded-full overflow-hidden">
            <div className="bg-primary h-full rounded-full" style={{ width: pct(workload.active_tickets) }} />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs font-medium">
            <span className="flex items-center gap-2"><Layers className="w-4 h-4 text-accent-soft-text" /> Active tasks</span>
            <span>{workload.active_tasks}</span>
          </div>
          <div className="w-full bg-muted h-2 rounded-full overflow-hidden">
            <div className="bg-primary h-full rounded-full" style={{ width: pct(workload.active_tasks) }} />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs font-medium">
            <span className="flex items-center gap-2"><Briefcase className="w-4 h-4 text-success-text" /> Active requirements</span>
            <span>{workload.active_requirements}</span>
          </div>
          <div className="w-full bg-muted h-2 rounded-full overflow-hidden">
            <div className="bg-success h-full rounded-full" style={{ width: pct(workload.active_requirements) }} />
          </div>
        </div>
      </div>
      
      <Link href="/workspaces/tasks" className="block mt-6">
        <AppButton 
          variant="secondary" 
          className="w-full bg-accent-soft hover:bg-surface-hover text-accent-soft-text hover:text-accent-soft-text border-none rounded-lg"
          rightIcon={<ArrowUpRight className="w-3 h-3" />}
        >
          View assignment queue
        </AppButton>
      </Link>
    </div>
  );
}
