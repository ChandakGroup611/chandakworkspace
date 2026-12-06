"use client";

import React, { useState, useMemo } from "react";
import { DrawingItem, ConsultantPartner } from "../types";
import { 
  LineChart, 
  TrendingUp, 
  BarChart3, 
  PieChart, 
  CheckCircle2, 
  Clock, 
  AlertCircle, 
  Building2, 
  Star, 
  FileSpreadsheet, 
  Sparkles,
  ArrowUpRight,
  ShieldCheck,
  Zap,
  Users
} from "lucide-react";
import { EmptyState } from "@/components/ui/feedback/States";

interface DesignReportsAnalyticsProps {
  drawings: DrawingItem[];
  consultants: ConsultantPartner[];
}

export const DesignReportsAnalytics: React.FC<DesignReportsAnalyticsProps> = ({
  drawings,
  consultants
}) => {
  const [timeRange, setTimeRange] = useState<"ALL" | "LAST_30D" | "LAST_90D">("ALL");

  const filteredDrawings = useMemo(() => {
    if (timeRange === "ALL") return drawings;
    const days = timeRange === "LAST_30D" ? 30 : 90;
    const cutoff = Date.now() - days * 86400000;
    return drawings.filter((d) => {
      const rawDate = d.submittedDate || d.approvedDate;
      if (!rawDate) return true;
      const ms = new Date(rawDate).getTime();
      return Number.isFinite(ms) && ms >= cutoff;
    });
  }, [drawings, timeRange]);

  // Summary Metrics
  const totalDrawings = filteredDrawings.length;
  const approvedGfc = filteredDrawings.filter(
    (d) => d.status === "Approved (GFC)" || d.status === "Approved" || d.status === "Site Handed Over"
  ).length;
  const underReview = filteredDrawings.filter(d => d.status === "Under Review").length;
  const revisionRequested = filteredDrawings.filter(d => d.status === "Revision Requested").length;

  const avgTatDays = useMemo(() => {
    const durations: number[] = [];
    for (const d of filteredDrawings) {
      if (!d.submittedDate || !d.approvedDate) continue;
      const start = new Date(d.submittedDate).getTime();
      const end = new Date(d.approvedDate).getTime();
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
        durations.push((end - start) / 86400000);
      }
    }
    if (durations.length === 0) return null;
    const avg = durations.reduce((a, b) => a + b, 0) / durations.length;
    return Math.round(avg * 10) / 10;
  }, [filteredDrawings]);

  const gfcApprovalRate = totalDrawings > 0 ? Math.round((approvedGfc / totalDrawings) * 100) : 0;

  // Breakdown by discipline
  const disciplineCounts = useMemo(() => {
    const map: Record<string, { total: number; gfc: number; pending: number }> = {};
    filteredDrawings.forEach(d => {
      if (!map[d.discipline]) map[d.discipline] = { total: 0, gfc: 0, pending: 0 };
      map[d.discipline].total += 1;
      if (d.status === "Approved (GFC)" || d.status === "Site Handed Over") {
        map[d.discipline].gfc += 1;
      } else {
        map[d.discipline].pending += 1;
      }
    });
    return map;
  }, [filteredDrawings]);

  // Breakdown by project
  const projectBreakdown = useMemo(() => {
    const map: Record<string, { total: number; gfc: number; review: number }> = {};
    filteredDrawings.forEach(d => {
      if (!map[d.project]) map[d.project] = { total: 0, gfc: 0, review: 0 };
      map[d.project].total += 1;
      if (d.status === "Approved (GFC)" || d.status === "Site Handed Over") {
        map[d.project].gfc += 1;
      } else {
        map[d.project].review += 1;
      }
    });
    return map;
  }, [filteredDrawings]);

  return (
    <div className="space-y-4 animate-in fade-in duration-150">
      {/* Top Banner Strip */}
      <div className="p-4 sm:p-5 rounded-lg border border-border bg-surface flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-info-soft text-info-text flex items-center justify-center border border-info-border shrink-0">
            <LineChart className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">
              Design analytics & reports
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {(["ALL", "LAST_30D", "LAST_90D"] as const).map(range => (
            <button
              key={range}
              type="button"
              onClick={() => setTimeRange(range)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                timeRange === range
                  ? "bg-theme-btn-primary text-theme-btn-primary-text shadow-sm"
                  : "bg-surface border border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {range === "ALL" ? "All Time" : range === "LAST_30D" ? "Past 30 Days" : "Past 90 Days"}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Cards Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 sm:p-5 rounded-lg bg-surface border border-border flex flex-col justify-between shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>Total drawing sheets</span>
            <div className="h-7 w-7 rounded-lg bg-info-soft text-info-text flex items-center justify-center">
              <BarChart3 className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3">
            <h3 className="text-2xl sm:text-3xl font-semibold text-foreground">{totalDrawings}</h3>
            <span className="text-[11px] text-muted-foreground">Across all active developments</span>
          </div>
        </div>

        <div className="p-4 sm:p-5 rounded-lg bg-surface border border-border flex flex-col justify-between shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>GFC release rate</span>
            <div className="h-7 w-7 rounded-lg bg-success-soft text-success-text flex items-center justify-center">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3">
            <h3 className="text-2xl sm:text-3xl font-semibold text-success-text font-mono">{gfcApprovalRate}%</h3>
            <span className="text-[11px] text-muted-foreground">{approvedGfc} of {totalDrawings} certified</span>
          </div>
        </div>

        <div className="p-4 sm:p-5 rounded-lg bg-surface border border-border flex flex-col justify-between shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>Review queue active</span>
            <div className="h-7 w-7 rounded-lg bg-warning-soft text-warning-text flex items-center justify-center">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3">
            <h3 className="text-2xl sm:text-3xl font-semibold text-warning-text">{underReview}</h3>
            <span className="text-[11px] text-muted-foreground">
              {revisionRequested} revision req. · Avg TAT: {avgTatDays !== null ? `${avgTatDays}d` : "—"}
            </span>
          </div>
        </div>

        <div className="p-4 sm:p-5 rounded-lg bg-surface border border-border flex flex-col justify-between shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>Empanelled partners</span>
            <div className="h-7 w-7 rounded-lg bg-surface text-accent-soft-text flex items-center justify-center">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3">
            <h3 className="text-2xl sm:text-3xl font-semibold text-accent-soft-text">{consultants.length}</h3>
            <span className="text-[11px] text-muted-foreground">Specialist firms engaged</span>
          </div>
        </div>
      </div>

      {/* 2-Column Analytics Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Discipline Delivery Matrix */}
        <div className="p-5 rounded-lg border border-border bg-surface shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div>
              <h4 className="text-sm font-semibold text-foreground">Discipline-wise delivery progress</h4>
            </div>
            <span className="text-xs font-mono font-semibold text-success-text">Live metric</span>
          </div>

          <div className="space-y-3.5">
            {Object.entries(disciplineCounts).map(([disc, stats]) => {
              const pct = Math.round((stats.gfc / stats.total) * 100) || 0;
              return (
                <div key={disc} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-foreground">{disc}</span>
                    <span className="text-muted-foreground font-mono">{stats.gfc} / {stats.total} GFC ({pct}%)</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-sunken overflow-hidden">
                    <div 
                      className="h-full bg-success rounded-full transition-all duration-500" 
                      style={{ width: `${pct}%` }} 
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Project-wise Status Breakdown */}
        <div className="p-5 rounded-lg border border-border bg-surface shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div>
              <h4 className="text-sm font-semibold text-foreground">Project readiness breakdown</h4>
            </div>
            <Building2 className="h-4 w-4 text-info-text" />
          </div>

          <div className="space-y-3">
            {Object.keys(projectBreakdown).length === 0 ? (
              <div className="p-4 rounded-lg bg-sunken text-center text-muted-foreground text-xs">
                No project drawings recorded yet.
              </div>
            ) : (
              Object.entries(projectBreakdown).map(([proj, stats]) => {
                const gfcPct = Math.round((stats.gfc / stats.total) * 100) || 0;
                return (
                  <div key={proj} className="p-3 rounded-lg bg-sunken border border-border flex items-center justify-between">
                    <div>
                      <h5 className="text-xs font-semibold text-foreground">{proj}</h5>
                      <span className="text-[11px] text-muted-foreground">{stats.total} Total drawing sheets</span>
                    </div>
                    <div className="text-right">
                      <span className="text-sm font-semibold font-mono text-success-text">{gfcPct}%</span>
                      <span className="block text-[11px] text-muted-foreground font-medium">{stats.gfc} GFC certified</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Consultant Scoreboard Table */}
      <div className="p-5 rounded-lg border border-border bg-surface shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div>
            <h4 className="text-sm font-semibold text-foreground">Consultant performance & TAT scoreboard</h4>
          </div>
        </div>

        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full text-left text-xs border-collapse min-w-[850px]">
            <thead>
              <tr className="bg-sunken border-b border-border text-[11px] text-muted-foreground font-semibold">
                <th className="p-3 whitespace-nowrap min-w-[200px]">Consultant firm</th>
                <th className="p-3 whitespace-nowrap min-w-[130px]">Category</th>
                <th className="p-3 whitespace-nowrap min-w-[160px]">Lead contact</th>
                <th className="p-3 text-center whitespace-nowrap min-w-[120px]">Sheets submitted</th>
                <th className="p-3 text-center whitespace-nowrap min-w-[120px]">Average TAT</th>
                <th className="p-3 text-center whitespace-nowrap min-w-[120px]">Quality rating</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {consultants.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-0">
                    <EmptyState compact kind="empty" title="No consultants recorded in directory yet." />
                  </td>
                </tr>
              ) : (
                consultants.map((c) => {
                  const consDrawings = filteredDrawings.filter(
                    (d) => (d.consultant || "").trim().toLowerCase() === c.name.trim().toLowerCase()
                  );
                  const liveSubmitted = consDrawings.length;
                  const consDurations = consDrawings
                    .filter((d) => d.submittedDate && d.approvedDate)
                    .map((d) => (new Date(d.approvedDate!).getTime() - new Date(d.submittedDate).getTime()) / 86400000)
                    .filter((days) => Number.isFinite(days) && days >= 0);
                  const liveAvgTat = consDurations.length
                    ? (consDurations.reduce((a, b) => a + b, 0) / consDurations.length).toFixed(1)
                    : null;
                  const approvedConsCount = consDrawings.filter(
                    (d) => d.status === "Approved (GFC)" || d.status === "Approved" || d.status === "Site Handed Over"
                  ).length;
                  const liveApprovalPct = liveSubmitted > 0 ? Math.round((approvedConsCount / liveSubmitted) * 100) : null;
                  return (
                  <tr key={c.id} className="hover:bg-sunken">
                    <td className="p-3 font-semibold text-foreground whitespace-nowrap min-w-[200px]">{c.name}</td>
                    <td className="p-3 whitespace-nowrap min-w-[130px]">
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary/10 text-primary border border-primary/20 whitespace-nowrap">
                        {c.category}
                      </span>
                    </td>
                    <td className="p-3 text-muted-foreground whitespace-nowrap min-w-[160px]">{c.leadContact}</td>
                    <td className="p-3 text-center font-mono font-semibold text-foreground whitespace-nowrap min-w-[120px]">
                      {liveSubmitted}
                    </td>
                    <td className="p-3 text-center font-mono text-foreground whitespace-nowrap min-w-[120px]">
                      {liveAvgTat !== null ? `${liveAvgTat} days` : "—"}
                    </td>
                    <td className="p-3 text-center whitespace-nowrap min-w-[120px]">
                      <span className="inline-flex items-center gap-1 font-semibold text-warning-text text-xs whitespace-nowrap">
                        <Star className="h-3.5 w-3.5 fill-warning" />
                        <span>{liveApprovalPct !== null ? `${liveApprovalPct}% GFC` : c.rating}</span>
                      </span>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
