"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { RefreshCw, Users } from "lucide-react";
import {
  fetchConsultantPerformanceAction,
  type ConsultantScorecardRow,
} from "@/lib/actions/design-operations";
import { AppCard, AppCardContent, AppCardHeader, AppCardTitle } from "@/components/ui/AppCard";
import { EmptyState } from "@/components/ui/feedback/States";
import { UniversalFilterBar } from "@/components/ui/UniversalFilterBar";
import { MetricStrip } from "@/components/ui/MetricStrip";

const TIER_BADGE: Record<ConsultantScorecardRow["tier"], string> = {
  EXEMPLARY: "bg-success-soft text-success-text border border-success-border",
  ON_TRACK: "bg-info-soft text-info-text border border-info-border",
  NEEDS_ATTENTION: "bg-warning-soft text-warning-text border border-warning-border",
  CRITICAL: "bg-danger-soft text-danger-text border border-danger-border",
  NO_DATA: "bg-surface text-muted-foreground border border-border",
};

export function ConsultantPerformanceView() {
  const [loading, setLoading] = useState(true);
  const [projectFilter, setProjectFilter] = useState("");
  const [search, setSearch] = useState("");
  const [scorecards, setScorecards] = useState<ConsultantScorecardRow[]>([]);
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [summary, setSummary] = useState({
    totalConsultants: 0,
    avgScore: 0,
    exemplaryCount: 0,
    atRiskCount: 0,
    avgFirstTimeApprovalPct: 0,
  });
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetchConsultantPerformanceAction(projectFilter || undefined);
    if (!res.success) {
      setError(res.error || "Failed to load consultant analytics");
    } else {
      setScorecards(res.scorecards);
      setProjects(res.projects);
      setSummary(res.summary);
    }
    setLoading(false);
  }, [projectFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scorecards
      .filter((s) => !q || s.consultantName.toLowerCase().includes(q) || (s.specialty || "").toLowerCase().includes(q))
      .sort((a, b) => b.performanceScore - a.performanceScore);
  }, [scorecards, search]);

  return (
    <div className="space-y-4">
      <UniversalFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search consultant or specialty..."
        searchAriaLabel="Search consultant or specialty"
        searchRight={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/design/consultants"
              className="inline-flex items-center gap-1.5 px-3 min-h-10 sm:h-9 rounded-[var(--radius-button)] border border-border bg-surface hover:bg-sunken text-xs font-medium"
            >
              <Users className="w-3.5 h-3.5 text-primary" />
              <span>Directory</span>
            </Link>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 px-3 min-h-10 sm:h-9 rounded-[var(--radius-button)] border border-border bg-surface text-xs font-medium hover:bg-sunken cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>
        }
        filters={
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Filter by project"
            className="px-3 min-h-10 sm:h-9 rounded-[var(--radius-input)] border border-border bg-surface text-xs font-medium text-foreground"
          >
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        }
        activeFilterCount={(search.trim() ? 1 : 0) + (projectFilter ? 1 : 0)}
        onResetFilters={() => {
          setSearch("");
          setProjectFilter("");
        }}
        showingCount={filtered.length}
        totalCount={scorecards.length}
        countLabel="consultants"
      />

      {error && (
        <div className="rounded-md border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-text">
          {error}
        </div>
      )}

      <MetricStrip
        columns={5}
        items={[
          { id: "total", label: "Consultants", value: summary.totalConsultants, tone: "neutral" },
          { id: "avg", label: "Average score", value: `${summary.avgScore}/100`, tone: "neutral" },
          { id: "exemplary", label: "Exemplary", value: summary.exemplaryCount, tone: "success" },
          { id: "risk", label: "At risk", value: summary.atRiskCount, tone: summary.atRiskCount > 0 ? "danger" : "neutral" },
          { id: "fta", label: "Avg first-time approval", value: `${summary.avgFirstTimeApprovalPct}%`, tone: "neutral" },
        ]}
      />

      <AppCard>
        <AppCardHeader>
          <AppCardTitle className="text-base">Consultant scorecards</AppCardTitle>
        </AppCardHeader>
        <AppCardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground py-6 text-center">Calculating consultant performance...</p>
          ) : filtered.length === 0 ? (
            <EmptyState kind="empty" title="No consultant records" description="Consultant performance metrics appear as packages and drawings are tracked." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2.5 pr-3">Consultant</th>
                    <th className="py-2.5 pr-3 text-right">Expected</th>
                    <th className="py-2.5 pr-3 text-right">Submitted</th>
                    <th className="py-2.5 pr-3 text-right">On-Time %</th>
                    <th className="py-2.5 pr-3 text-right">1st-Time Approval</th>
                    <th className="py-2.5 pr-3 text-right">Avg revs</th>
                    <th className="py-2.5 pr-3 text-right">Avg turnaround</th>
                    <th className="py-2.5 pr-3 text-right">SLA breaches</th>
                    <th className="py-2.5 pr-3 text-right">Open RFIs</th>
                    <th className="py-2.5 pr-3 text-right">Score</th>
                    <th className="py-2.5">Tier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map((c) => (
                    <tr key={c.consultantId} className="hover:bg-elevated/50">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium">{c.consultantName}</div>
                        <div className="text-xs text-muted-foreground">{c.specialty || c.email || "—"}</div>
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{c.expectedCount}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{c.submittedCount}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{c.tier === "NO_DATA" ? "—" : `${c.onTimeRatePct}%`}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{c.tier === "NO_DATA" ? "—" : `${c.firstTimeApprovalPct}%`}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{c.tier === "NO_DATA" ? "—" : c.avgRevisionsPerDrawing}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{c.tier === "NO_DATA" ? "—" : `${c.avgTurnaroundDays}d`}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-danger-text">{c.slaBreachedCount}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{c.openRfisCount}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">{c.tier === "NO_DATA" ? "—" : c.performanceScore}</td>
                      <td className="py-2.5 whitespace-nowrap">
                        <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${TIER_BADGE[c.tier]}`}>
                          {c.tier === "NO_DATA" ? "No activity" : c.tier.replace(/_/g, " ")}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AppCardContent>
      </AppCard>
    </div>
  );
}
