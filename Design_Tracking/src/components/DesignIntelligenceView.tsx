"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Download, ExternalLink, RefreshCw, ShieldCheck, Zap } from "lucide-react";
import {
  fetchDesignIntelligenceAction,
  exportDesignRegisterCsvAction,
  type DesignIntelligencePayload,
} from "@/lib/actions/design-intelligence";
import { AppCard, AppCardContent, AppCardHeader, AppCardTitle } from "@/components/ui/AppCard";
import { EmptyState } from "@/components/ui/feedback/States";
import { MetricStrip } from "@/components/ui/MetricStrip";

const SEV_CLASS = {
  CRITICAL: "bg-danger-soft text-danger-text border border-danger-border",
  HIGH: "bg-warning-soft text-warning-text border border-warning-border",
  MEDIUM: "bg-info-soft text-info-text border border-info-border",
};

export function DesignIntelligenceView() {
  const [loading, setLoading] = useState(true);
  const [projectFilter, setProjectFilter] = useState("");
  const [data, setData] = useState<DesignIntelligencePayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetchDesignIntelligenceAction(projectFilter || undefined);
    if (!res.success || !res.data) {
      setError(res.error || "Failed to load design intelligence");
    } else {
      setData(res.data);
    }
    setLoading(false);
  }, [projectFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleExportCsv = async () => {
    const res = await exportDesignRegisterCsvAction(projectFilter || undefined);
    if (!res.success || !res.csv) {
      setError(res.error || "CSV export failed");
      return;
    }
    const blob = new Blob([res.csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = res.filename || "design-register.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <select
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="px-3 py-2 min-h-11 rounded-md border border-border bg-surface text-sm"
        >
          <option value="">All Projects</option>
          {(data?.projects || []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-11 rounded-md border border-border bg-surface text-sm hover:bg-elevated"
          >
            <Download className="w-4 h-4" />
            Export Register CSV
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-11 rounded-md border border-border bg-surface text-sm hover:bg-elevated"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-text">
          {error}
        </div>
      )}

      {loading || !data ? (
        <p className="text-sm text-muted-foreground py-8 text-center">Analyzing portfolio design intelligence...</p>
      ) : (
        <>
          <MetricStrip
            columns={4}
            items={[
              {
                id: "gfc",
                label: "GFC Readiness Index",
                value: `${data.gfcReadinessPct}%`,
                sublabel: `${data.gfcApprovedCount} / ${data.totalDrawings} drawings ready`,
                tone: "success",
              },
              {
                id: "churn",
                label: "High Revision Churn",
                value: data.highChurnCount,
                sublabel: "Drawings with 2+ revisions",
                tone: data.highChurnCount > 0 ? "warning" : "neutral",
              },
              {
                id: "stalled",
                label: "Stalled Trackers",
                value: data.stalledCount,
                sublabel: "Idle 7+ days",
                tone: data.stalledCount > 0 ? "info" : "neutral",
              },
              {
                id: "overdue",
                label: "Overdue Expected",
                value: data.overdueExpectedCount,
                sublabel: "Unmatched past due date",
                tone: data.overdueExpectedCount > 0 ? "danger" : "neutral",
              },
            ]}
          />

          <AppCard>
            <AppCardHeader>
              <AppCardTitle className="text-base">30-day deliverables forecast</AppCardTitle>
            </AppCardHeader>
            <AppCardContent>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {data.forecastBuckets.map((b) => (
                  <div key={b.label} className="rounded-md border border-border p-3 space-y-1">
                    <div className="text-xs font-medium text-muted-foreground">{b.label}</div>
                    <div className="text-xl font-semibold tabular-nums">{b.expectedCount} expected</div>
                    <div className="text-xs text-muted-foreground">
                      {b.matchedCount} matched · {b.overdueCount} overdue
                    </div>
                  </div>
                ))}
              </div>
            </AppCardContent>
          </AppCard>

          <AppCard>
            <AppCardHeader>
              <AppCardTitle className="text-base flex items-center gap-2">
                <Zap className="w-4 h-4" />
                Risks and bottlenecks found ({data.anomalies.length})
              </AppCardTitle>
            </AppCardHeader>
            <AppCardContent>
              {data.anomalies.length === 0 ? (
                <EmptyState
                  kind="empty"
                  title="No anomalies detected"
                  description="All active drawings, trackers, and deliverables are progressing normally."
                />
              ) : (
                <div className="divide-y divide-border">
                  {data.anomalies.map((a) => (
                    <div key={a.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${SEV_CLASS[a.severity]}`}>
                            <AlertTriangle className="w-3 h-3" />
                            {a.severity}
                          </span>
                          <span className="text-sm font-medium">{a.title}</span>
                          <span className="text-xs text-muted-foreground">({a.projectName})</span>
                        </div>
                        <p className="text-xs text-muted-foreground">{a.detail}</p>
                      </div>
                      <Link
                        href={a.linkUrl}
                        className="inline-flex items-center gap-1 px-3 py-1.5 min-h-9 rounded border border-border text-xs hover:bg-elevated shrink-0"
                      >
                        Inspect
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </AppCardContent>
          </AppCard>
        </>
      )}
    </div>
  );
}
