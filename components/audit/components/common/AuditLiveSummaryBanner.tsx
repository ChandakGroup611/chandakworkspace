"use client";

import React from "react";
import { ArrowRight, RefreshCw } from "lucide-react";
import { useAudit } from "../../context/AuditContext";
import {
  formatAuditExposureInr,
  isHighRiskRuleSummary,
  type AuditLiveRuleSummary,
} from "@/lib/audit/live-summary";
import { formatTenantDate } from "@/lib/utils/date-utils";

interface AuditLiveSummaryBannerProps {
  title?: string;
  ruleFilter?: (rule: AuditLiveRuleSummary) => boolean;
}

export const AuditLiveSummaryBanner: React.FC<AuditLiveSummaryBannerProps> = ({
  title = "Live automated checks",
  ruleFilter,
}) => {
  const {
    liveSummary,
    liveSummaryLoading,
    refreshLiveSummary,
    setActiveTab,
    openDatasetView,
  } = useAudit();

  const matchingRules = liveSummary
    ? ruleFilter
      ? liveSummary.rules.filter(ruleFilter)
      : liveSummary.rules
    : [];

  const openExceptions = ruleFilter
    ? matchingRules.reduce((sum, r) => sum + r.openExceptionsCount, 0)
    : liveSummary?.totalOpenExceptions ?? 0;
  const exposureInr = ruleFilter
    ? matchingRules.reduce((sum, r) => sum + r.exposureInr, 0)
    : liveSummary?.totalExposureInr ?? 0;
  const highRiskRules = ruleFilter
    ? matchingRules.filter((r) => isHighRiskRuleSummary(r)).length
    : liveSummary?.highRiskRulesCount ?? 0;

  const dataAsOfText = liveSummary?.dataAsOf
    ? `${formatTenantDate(liveSummary.dataAsOf, { withTime: true })} (IN4 may lag up to 2 hours)`
    : "Awaiting first hourly run (IN4 may lag up to 2 hours)";

  return (
    <div
      className="cal-card mb-5"
      style={{
        padding: "12px 16px",
        borderLeft: "4px solid var(--accent-teal, #0f766e)",
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span style={{ fontSize: "0.875rem", fontWeight: 700 }}>{title}</span>
            <span className="tabular-nums" style={{ fontSize: "0.875rem", color: "var(--text-secondary)" }}>
              · {liveSummaryLoading && !liveSummary ? "Loading…" : `${openExceptions} open exceptions`}
              {!liveSummaryLoading || liveSummary ? ` (${formatAuditExposureInr(exposureInr)})` : ""}
            </span>
            {(liveSummary?.scopeFiltered ?? false) && (
              <span className="badge badge-gold">Project-scoped</span>
            )}
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>
            {highRiskRules} high-risk {highRiskRules === 1 ? "rule" : "rules"} flagged · Data as of {dataAsOfText}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshLiveSummary()}
            disabled={liveSummaryLoading}
            className="btn btn-ghost btn-sm min-h-10 sm:min-h-8"
            title="Refresh live summary"
          >
            <RefreshCw size={13} className={liveSummaryLoading ? "animate-spin" : ""} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => openDatasetView({ dataset: "expense_bills" })}
            className="btn btn-secondary btn-sm min-h-10 sm:min-h-8"
          >
            <span>Explore datasets</span>
            <ArrowRight size={13} />
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("LIVE_DATA_FEEDS")}
            className="btn btn-secondary btn-sm min-h-10 sm:min-h-8"
          >
            <span>Open Live tracking</span>
            <ArrowRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
};
