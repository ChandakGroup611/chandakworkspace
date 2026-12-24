"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FileWarning,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { useAudit } from "../../context/AuditContext";
import { resolveAuditRecordTargetAction } from "@/lib/actions/audit-drilldown";
import { AuditDatasetExplorer } from "../drilldown/AuditDatasetExplorer";
import {
  getAuditClusterRcaAction,
  getAuditRuleExceptionsAction,
  getWeeklyFalsePositiveReportAction,
  promoteClusterToFindingAction,
  raiseFindingFromExceptionAction,
  submitExceptionFeedbackAction,
} from "@/lib/actions/audit-auto";
import {
  formatAuditExposureInr,
  isHighRiskRuleSummary,
  type AuditClusterRcaItem,
  type AuditExceptionFeedback,
  type AuditLiveRuleSummary,
  type AuditRuleExceptionDetail,
  type AuditWeeklyFpRuleStat,
} from "@/lib/audit/live-summary";
import { formatTenantDate } from "@/lib/utils/date-utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AppButton } from "@/components/ui/AppButton";

function formatRecordKeyLabel(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatRecordValue(val: unknown): string {
  if (val === null || val === undefined || val === "") return "—";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "number") return val.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

function formatExactInr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.abs(amount) : 0;
  return `₹${safe.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function StatusPill({ status }: { status: AuditLiveRuleSummary["runStatus"] }) {
  if (status === "CLEAR") {
    return <span className="badge badge-pass">Clear</span>;
  }
  if (status === "EXCEPTIONS") {
    return <span className="badge badge-critical">Exceptions</span>;
  }
  if (status === "FAILED") {
    return <span className="badge badge-high">Failed</span>;
  }
  return <span className="badge badge-gold">Awaiting run</span>;
}

function RiskLabel({ risk }: { risk: AuditLiveRuleSummary["riskRating"] }) {
  if (risk === "CRITICAL") return "Critical risk";
  if (risk === "HIGH") return "High risk";
  if (risk === "MEDIUM") return "Medium risk";
  return "Low risk";
}

function RiskScorePill({ score }: { score: number | null }) {
  if (score === null || score === undefined) return null;
  const cls = score >= 75 ? "badge-critical" : score >= 50 ? "badge-high" : "badge-pass";
  return <span className={`badge ${cls} tabular-nums`}>Risk {score}/100</span>;
}

function FpLikelihoodPill({ fp }: { fp: AuditRuleExceptionDetail["aiFpLikelihood"] }) {
  if (!fp) return null;
  const label = fp === "HIGH" ? "FP: High" : fp === "MEDIUM" ? "FP: Med" : "FP: Low";
  const cls = fp === "HIGH" ? "badge-high" : fp === "MEDIUM" ? "badge-gold" : "badge-pass";
  return <span className={`badge ${cls}`}>{label}</span>;
}

const FEEDBACK_OPTIONS: Array<{ key: AuditExceptionFeedback; label: string }> = [
  { key: "VALID", label: "Valid" },
  { key: "FALSE_POSITIVE", label: "False positive" },
  { key: "NEEDS_DATA", label: "Needs data" },
];

function DeepDrillButton({
  exc,
  onClose,
  onDrillError,
}: {
  exc: AuditRuleExceptionDetail;
  onClose: () => void;
  onDrillError?: (message: string | null) => void;
}) {
  const { openRecordModal, addToast } = useAudit();
  const [busy, setBusy] = useState(false);

  const handleOpen = async () => {
    setBusy(true);
    onDrillError?.(null);
    try {
      const res = await resolveAuditRecordTargetAction({
        token: exc.recordKey,
        ruleKey: exc.ruleKey,
        rawRecord: exc.record,
      });
      if (res.ok && res.kind && res.id) {
        onClose();
        openRecordModal(res.kind, res.id);
      } else {
        const msg = res.error || `No cached chain record matched ${exc.recordKey}.`;
        onDrillError?.(msg);
        addToast("Source record unavailable", msg, "WARNING");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not reach Audit Lens chain lookup.";
      onDrillError?.(msg);
      addToast("Source record unavailable", msg, "WARNING");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppButton
      type="button"
      variant="secondary"
      size="md"
      isLoading={busy}
      leftIcon={!busy ? <ExternalLink size={14} /> : undefined}
      onClick={() => void handleOpen()}
      className="min-h-11 sm:min-h-9"
    >
      {busy ? "Loading chain…" : "Full Parent Chain"}
    </AppButton>
  );
}

export const LiveDataFeeds: React.FC = () => {
  const {
    liveSummary,
    liveSummaryLoading,
    liveSummaryError,
    refreshLiveSummary,
    refreshAuditData,
    hasAuditPermission,
    setActiveTab,
    setIsCopilotOpen,
    datasetViewSpec,
    openDatasetView,
    addToast,
  } = useAudit();

  const [viewMode, setViewMode] = useState<"RULES" | "EXPLORER">(
    datasetViewSpec ? "EXPLORER" : "RULES"
  );

  useEffect(() => {
    if (datasetViewSpec) {
      setViewMode("EXPLORER");
    }
  }, [datasetViewSpec]);

  const canManageFindings = hasAuditPermission("AUDIT_FINDINGS_MANAGE");

  const [selectedRule, setSelectedRule] = useState<AuditLiveRuleSummary | null>(null);
  const [exceptions, setExceptions] = useState<AuditRuleExceptionDetail[]>([]);
  const [exceptionsAsOf, setExceptionsAsOf] = useState<string | null>(null);
  const [loadingExceptions, setLoadingExceptions] = useState(false);
  const [exceptionsError, setExceptionsError] = useState<string | null>(null);

  const [selectedTransaction, setSelectedTransaction] = useState<AuditRuleExceptionDetail | null>(null);
  const [drillError, setDrillError] = useState<string | null>(null);
  const [raisingExceptionId, setRaisingExceptionId] = useState<string | null>(null);
  const [savingFeedbackId, setSavingFeedbackId] = useState<string | null>(null);

  const [fpRows, setFpRows] = useState<AuditWeeklyFpRuleStat[]>([]);
  const [fpTotals, setFpTotals] = useState<{ totalReviewed: number; overallFpRatePct: number }>({
    totalReviewed: 0,
    overallFpRatePct: 0,
  });
  const [clusters, setClusters] = useState<AuditClusterRcaItem[]>([]);
  const [promotingClusterId, setPromotingClusterId] = useState<string | null>(null);

  const exceptionsPanelRef = useRef<HTMLDivElement | null>(null);

  const loadPhase3Analytics = useCallback(async () => {
    try {
      const [fpRes, clRes] = await Promise.all([
        getWeeklyFalsePositiveReportAction(),
        getAuditClusterRcaAction(),
      ]);
      if (fpRes.ok) {
        setFpRows(fpRes.rows);
        setFpTotals({
          totalReviewed: fpRes.totalReviewed,
          overallFpRatePct: fpRes.overallFpRatePct,
        });
      }
      if (clRes.ok) {
        setClusters(clRes.clusters);
      }
    } catch {
      // Ignore transient load warnings
    }
  }, []);

  useEffect(() => {
    void loadPhase3Analytics();
  }, [loadPhase3Analytics]);

  const handleFeedback = useCallback(
    async (exc: AuditRuleExceptionDetail, feedback: AuditExceptionFeedback) => {
      if (!canManageFindings) {
        addToast("Permission Denied", "AUDIT_FINDINGS_MANAGE permission required to submit feedback.", "ERROR");
        return;
      }
      setSavingFeedbackId(exc.id);
      try {
        const res = await submitExceptionFeedbackAction({ exceptionId: exc.id, feedback });
        if (!res.success) {
          addToast("Feedback Failed", res.error || "Could not save exception feedback.", "ERROR");
          return;
        }
        const nowIso = new Date().toISOString();
        setExceptions((prev) =>
          prev.map((item) =>
            item.id === exc.id ? { ...item, auditorFeedback: feedback, feedbackAt: nowIso } : item
          )
        );
        setSelectedTransaction((prev) =>
          prev && prev.id === exc.id ? { ...prev, auditorFeedback: feedback, feedbackAt: nowIso } : prev
        );
        addToast("Feedback saved", `Marked ${exc.recordKey} as ${feedback.replace(/_/g, " ").toLowerCase()}.`, "SUCCESS");
        void loadPhase3Analytics();
      } catch (err) {
        addToast("Feedback Failed", err instanceof Error ? err.message : "Could not save feedback.", "ERROR");
      } finally {
        setSavingFeedbackId(null);
      }
    },
    [canManageFindings, addToast, loadPhase3Analytics]
  );

  const handlePromoteCluster = useCallback(
    async (cluster: AuditClusterRcaItem) => {
      if (!canManageFindings) {
        addToast("Permission Denied", "AUDIT_FINDINGS_MANAGE permission required to promote cluster.", "ERROR");
        return;
      }
      setPromotingClusterId(cluster.id);
      try {
        const res = await promoteClusterToFindingAction(cluster.id);
        if (!res.success) {
          addToast("Promotion Failed", res.error || "Could not promote cluster to finding.", "ERROR");
          return;
        }
        addToast("Cluster finding created", `${res.findingCode || "Finding"} raised for ${cluster.exceptionCount} exceptions.`, "SUCCESS");
        void loadPhase3Analytics();
        void refreshAuditData();
      } finally {
        setPromotingClusterId(null);
      }
    },
    [canManageFindings, addToast, loadPhase3Analytics, refreshAuditData]
  );

  const handleSelectRule = useCallback(
    async (rule: AuditLiveRuleSummary) => {
      setSelectedRule(rule);
      setLoadingExceptions(true);
      setExceptionsError(null);
      try {
        const res = await getAuditRuleExceptionsAction(rule.ruleKey);
        if (!res.ok) {
          setExceptions([]);
          setExceptionsError(res.error || "Could not load exceptions for this rule.");
        } else {
          setExceptions(res.exceptions);
          setExceptionsAsOf(res.dataAsOf);
        }
      } catch (err) {
        setExceptions([]);
        setExceptionsError(err instanceof Error ? err.message : "Could not load exceptions.");
      } finally {
        setLoadingExceptions(false);
        setTimeout(() => {
          exceptionsPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }, 60);
      }
    },
    []
  );

  const handleRefreshAll = useCallback(async () => {
    await refreshLiveSummary();
    if (selectedRule) {
      await handleSelectRule(selectedRule);
    }
  }, [refreshLiveSummary, selectedRule, handleSelectRule]);

  const handleRaiseFinding = useCallback(
    async (exc: AuditRuleExceptionDetail) => {
      if (!canManageFindings) {
        addToast("Permission Denied", "AUDIT_FINDINGS_MANAGE permission is required to raise findings.", "ERROR");
        return;
      }
      setRaisingExceptionId(exc.id);
      try {
        const res = await raiseFindingFromExceptionAction(exc.id);
        if (!res.success || !res.findingId) {
          addToast("Raise Finding Failed", res.error || "Could not create finding from exception.", "ERROR");
          return;
        }
        const updatedFields = {
          findingId: res.findingId,
          findingCode: res.findingCode || res.findingId,
          auditorDecision: "CONFIRMED" as const,
        };
        setExceptions((prev) => prev.map((item) => (item.id === exc.id ? { ...item, ...updatedFields } : item)));
        setSelectedTransaction((prev) => (prev && prev.id === exc.id ? { ...prev, ...updatedFields } : prev));
        addToast(
          "Finding raised",
          `${res.findingCode || "Finding"} linked to transaction ${exc.recordKey}.`,
          "SUCCESS"
        );
        void refreshAuditData();
      } catch (err) {
        addToast("Raise Finding Failed", err instanceof Error ? err.message : "Failed to raise finding.", "ERROR");
      } finally {
        setRaisingExceptionId(null);
      }
    },
    [canManageFindings, addToast, refreshAuditData]
  );

  const { in4Rules, sfdcRules } = useMemo(() => {
    const all = liveSummary?.rules || [];
    return {
      in4Rules: all.filter((r) => r.source === "IN4" || r.source === "IN4+SFDC"),
      sfdcRules: all.filter((r) => r.source === "SFDC"),
    };
  }, [liveSummary]);

  const dataAsOfLabel = liveSummary?.dataAsOf
    ? `${formatTenantDate(liveSummary.dataAsOf, { withTime: true })} · IN4 may lag up to 2 hours`
    : "Awaiting first hourly run · IN4 may lag up to 2 hours";

  const transactionExtraEntries = useMemo(() => {
    if (!selectedTransaction?.record) return [];
    return Object.entries(selectedTransaction.record).filter(
      ([, v]) => v !== null && v !== undefined && String(v).trim() !== ""
    );
  }, [selectedTransaction]);

  const renderRuleGroup = (title: string, subtitle: string, rules: AuditLiveRuleSummary[]) => (
    <div className="cal-card" style={{ padding: 0, overflow: "hidden" }}>
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 sm:px-5"
        style={{
          background: "var(--bg-surface-elevated)",
          borderBottom: "1px solid var(--border-subtle, var(--border-color, rgba(148,163,184,0.2)))",
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: "0.9375rem", fontWeight: 700 }}>
            {title} ({rules.length})
          </h3>
          <p style={{ margin: "2px 0 0", fontSize: "0.75rem", color: "var(--text-muted)" }}>{subtitle}</p>
        </div>
        <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
          Click any rule to open its transactions
        </span>
      </div>

      {rules.length === 0 ? (
        <div className="p-6 text-center" style={{ fontSize: "0.875rem", color: "var(--text-muted)" }}>
          No rules configured in this group yet.
        </div>
      ) : (
        <>
          {/* Desktop table (lg+ so 820px tablet with sidebar uses card layout cleanly) */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="cal-table" style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th>Rule</th>
                  <th>Last run</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Open exceptions</th>
                  <th style={{ textAlign: "right" }}>Exposure</th>
                  <th style={{ textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => {
                  const isActive = selectedRule?.ruleKey === rule.ruleKey;
                  return (
                    <tr
                      key={rule.ruleKey}
                      onClick={() => void handleSelectRule(rule)}
                      style={{
                        cursor: "pointer",
                        background: isActive ? "color-mix(in srgb, var(--accent-teal, #0f766e) 8%, transparent)" : undefined,
                      }}
                    >
                      <td>
                        <div style={{ fontWeight: 600, fontSize: "0.875rem" }}>{rule.title}</div>
                        <div
                          style={{
                            fontFamily: "monospace",
                            fontSize: "0.75rem",
                            color: "var(--text-muted)",
                            marginTop: 2,
                          }}
                        >
                          {rule.ruleKey} · {RiskLabel({ risk: rule.riskRating })}
                          {rule.source === "IN4+SFDC" ? " · Cross-source" : ""}
                        </div>
                      </td>
                      <td style={{ fontSize: "0.8125rem", color: "var(--text-secondary)", whiteSpace: "nowrap" }}>
                        {rule.lastRunAt ? formatTenantDate(rule.lastRunAt, { withTime: true }) : "Not run yet"}
                      </td>
                      <td>
                        <StatusPill status={rule.runStatus} />
                      </td>
                      <td className="tabular-nums" style={{ textAlign: "right", fontWeight: rule.openExceptionsCount > 0 ? 700 : 500 }}>
                        {rule.openExceptionsCount}
                      </td>
                      <td className="tabular-nums" style={{ textAlign: "right", fontWeight: rule.exposureInr > 0 ? 700 : 500 }}>
                        {formatAuditExposureInr(rule.exposureInr)}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleSelectRule(rule);
                          }}
                          className="btn btn-ghost btn-sm"
                        >
                          {rule.openExceptionsCount > 0 ? "View exceptions" : "Inspect"}
                          <ChevronRight size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile & portrait tablet card list (< 1024px) */}
          <div className="lg:hidden divide-y" style={{ borderColor: "var(--border-subtle, rgba(148,163,184,0.2))" }}>
            {rules.map((rule) => {
              const isActive = selectedRule?.ruleKey === rule.ruleKey;
              return (
                <div
                  key={rule.ruleKey}
                  role="button"
                  tabIndex={0}
                  onClick={() => void handleSelectRule(rule)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      void handleSelectRule(rule);
                    }
                  }}
                  className="p-4 flex flex-col gap-2.5 cursor-pointer"
                  style={{
                    background: isActive ? "color-mix(in srgb, var(--accent-teal, #0f766e) 8%, transparent)" : undefined,
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StatusPill status={rule.runStatus} />
                    <span className="tabular-nums font-bold" style={{ fontSize: "0.9375rem" }}>
                      {formatAuditExposureInr(rule.exposureInr)}
                    </span>
                  </div>
                  <div style={{ fontWeight: 600, fontSize: "0.9375rem", lineHeight: 1.35 }}>{rule.title}</div>
                  <div className="flex flex-wrap items-center justify-between gap-2" style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                    <span style={{ fontFamily: "monospace" }}>{rule.ruleKey}</span>
                    <span className="tabular-nums">{rule.openExceptionsCount} open</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                      {rule.lastRunAt ? formatTenantDate(rule.lastRunAt, { withTime: true }) : "Not run yet"}
                    </span>
                    <span
                      className="inline-flex items-center gap-1 font-semibold"
                      style={{ fontSize: "0.8125rem", color: "var(--accent-gold, #0f766e)" }}
                    >
                      {rule.openExceptionsCount > 0 ? "View exceptions" : "Inspect"}
                      <ChevronRight size={14} />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-5 pb-16 lg:pb-6">
      {/* Header & Source Freshness */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 style={{ fontSize: "1.5rem", fontWeight: 700, margin: 0 }}>Live tracking</h2>
          <p style={{ fontSize: "0.875rem", color: "var(--text-secondary)", margin: "4px 0 0" }}>
            Always-on hourly controls across IN4 and Salesforce
            {liveSummary?.scopeFiltered ? " · Scoped to your permitted projects" : ""}.
          </p>
          <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", margin: "4px 0 0" }}>
            Data as of {dataAsOfLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className={`badge ${liveSummary?.in4Ready ? "badge-pass" : "badge-gold"}`}>
            {liveSummary?.in4Ready ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
            <span>
              IN4{" "}
              {liveSummary?.in4Ready
                ? liveSummary.in4RefreshedAt
                  ? `ready · ${formatTenantDate(liveSummary.in4RefreshedAt, { withTime: true })}`
                  : "ready"
                : liveSummary?.engineReachable
                  ? "not ready"
                  : "offline"}
            </span>
          </span>
          <span className={`badge ${liveSummary?.sfdcReady ? "badge-pass" : "badge-gold"}`}>
            {liveSummary?.sfdcReady ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
            <span>
              Salesforce{" "}
              {liveSummary?.sfdcReady
                ? liveSummary.sfdcRefreshedAt
                  ? `ready · ${formatTenantDate(liveSummary.sfdcRefreshedAt, { withTime: true })}`
                  : "ready"
                : liveSummary?.engineReachable
                  ? "not ready"
                  : "offline"}
            </span>
          </span>
          <button
            type="button"
            onClick={() => setIsCopilotOpen(true)}
            className="btn btn-secondary min-h-11 sm:min-h-9"
          >
            <Sparkles size={14} />
            <span>Ask Audit Lens</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void handleRefreshAll();
              void loadPhase3Analytics();
            }}
            disabled={liveSummaryLoading}
            className="btn btn-primary min-h-11 sm:min-h-9"
          >
            <RefreshCw size={14} className={liveSummaryLoading ? "animate-spin" : ""} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Mode Switcher: Live Rules vs Dataset Explorer & Chain Lookup */}
      <div className="flex flex-wrap items-center gap-2 border-b pb-3" style={{ borderColor: "var(--cal-border)" }}>
        <button
          type="button"
          onClick={() => setViewMode("RULES")}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors min-h-10 ${
            viewMode === "RULES"
              ? "bg-theme-btn-primary text-theme-btn-primary-text border-transparent"
              : "border-border hover:bg-sunken"
          }`}
        >
          Automated checks &amp; AI triage ({liveSummary?.totalRulesCount ?? 33})
        </button>
        <button
          type="button"
          onClick={() => setViewMode("EXPLORER")}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors min-h-10 ${
            viewMode === "EXPLORER"
              ? "bg-theme-btn-primary text-theme-btn-primary-text border-transparent"
              : "border-border hover:bg-sunken"
          }`}
        >
          Dataset explorer &amp; document chain lookup
        </button>
      </div>

      {viewMode === "EXPLORER" ? (
        <AuditDatasetExplorer />
      ) : (
        <>

      {liveSummaryError && (
        <div
          className="cal-card flex flex-wrap items-center justify-between gap-2"
          style={{
            borderColor: "var(--status-fail, #dc2626)",
            background: "color-mix(in srgb, var(--status-fail, #dc2626) 8%, transparent)",
          }}
        >
          <span style={{ fontSize: "0.875rem", color: "var(--status-fail, #dc2626)" }}>{liveSummaryError}</span>
          <button type="button" onClick={() => void handleRefreshAll()} className="btn btn-secondary btn-sm">
            Retry
          </button>
        </div>
      )}

      {/* 4 KPI Tiles (2 cols mobile, 4 cols desktop) — click to drill into cached datasets */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => openDatasetView({ dataset: "expense_bills", preset: "paid_no_clear" })}
          className="cal-card text-left cursor-pointer hover:bg-sunken transition-colors"
          style={{ padding: "14px 16px" }}
        >
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 500 }}>Open exceptions</div>
          <div
            className="tabular-nums"
            style={{
              fontSize: "1.5rem",
              fontWeight: 700,
              marginTop: 4,
              color: (liveSummary?.totalOpenExceptions ?? 0) > 0 ? "var(--status-fail, #b91c1c)" : "var(--status-pass, #15803d)",
            }}
          >
            {liveSummaryLoading && !liveSummary ? "—" : liveSummary?.totalOpenExceptions ?? 0}
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>
            {liveSummary?.scopeFiltered ? "In your permitted projects · Click to drill" : "Across all controls · Click to drill"}
          </div>
        </button>

        <button
          type="button"
          onClick={() => openDatasetView({ dataset: "payments", preset: "high_value_pay" })}
          className="cal-card text-left cursor-pointer hover:bg-sunken transition-colors"
          style={{ padding: "14px 16px" }}
        >
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 500 }}>Exposure</div>
          <div className="tabular-nums" style={{ fontSize: "1.5rem", fontWeight: 700, marginTop: 4 }}>
            {liveSummaryLoading && !liveSummary
              ? "—"
              : formatAuditExposureInr(liveSummary?.totalExposureInr ?? 0)}
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>
            Open exception value · Explore payments
          </div>
        </button>

        <button
          type="button"
          onClick={() => openDatasetView({ dataset: "expense_bills", preset: "unpaid_60d" })}
          className="cal-card text-left cursor-pointer hover:bg-sunken transition-colors"
          style={{ padding: "14px 16px" }}
        >
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 500 }}>High-risk rules</div>
          <div
            className="tabular-nums"
            style={{
              fontSize: "1.5rem",
              fontWeight: 700,
              marginTop: 4,
              color: (liveSummary?.highRiskRulesCount ?? 0) > 0 ? "var(--status-warn, #b45309)" : "var(--text-primary)",
            }}
          >
            {liveSummaryLoading && !liveSummary ? "—" : liveSummary?.highRiskRulesCount ?? 0}
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>
            {liveSummary?.highRiskExceptionsCount ?? 0} high-risk · Overdue bills
          </div>
        </button>

        <button
          type="button"
          onClick={() => openDatasetView({ dataset: "in4_sfdc_mismatches" })}
          className="cal-card text-left cursor-pointer hover:bg-sunken transition-colors"
          style={{ padding: "14px 16px" }}
        >
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 500 }}>Rules checked</div>
          <div className="tabular-nums" style={{ fontSize: "1.5rem", fontWeight: 700, marginTop: 4 }}>
            {liveSummaryLoading && !liveSummary
              ? "—"
              : `${liveSummary?.rulesExecutedCount ?? 0} / ${liveSummary?.totalRulesCount ?? 30}`}
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>
            {liveSummary?.rulesClearCount ?? 0} clear · IN4 vs SFDC mismatches
          </div>
        </button>
      </div>

      {/* Grouped Rule Tables / Mobile Cards */}
      {liveSummaryLoading && !liveSummary ? (
        <div className="cal-card p-8 flex items-center justify-center gap-2" style={{ color: "var(--text-muted)" }}>
          <Loader2 size={18} className="animate-spin" />
          <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading live checks…" /></div>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {renderRuleGroup(
            "IN4 controls",
            "Payables, DoA, SoD, engineering RA bills, RERA escrow, bank payments, and IN4 vs SFDC checks",
            in4Rules
          )}
          {renderRuleGroup(
            "Salesforce controls",
            "Bookings, cancellations, collections, channel partners, and agreement registration",
            sfdcRules
          )}
        </div>
      )}

      {/* Selected Rule Exception List */}
      {selectedRule && (
        <div
          ref={exceptionsPanelRef}
          className="cal-card"
          style={{
            padding: 0,
            overflow: "hidden",
            borderColor: "var(--accent-teal, #0f766e)",
            borderWidth: 2,
          }}
        >
          <div
            className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5 sm:px-5"
            style={{
              background: "var(--bg-surface-elevated)",
              borderBottom: "1px solid var(--border-subtle, rgba(148,163,184,0.2))",
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700 }}>
                Exceptions · {selectedRule.title}
              </h3>
              <p style={{ margin: "3px 0 0", fontSize: "0.75rem", color: "var(--text-muted)" }}>
                {selectedRule.ruleKey} · Click any transaction row to inspect full details
                {exceptionsAsOf ? ` · Data as of ${formatTenantDate(exceptionsAsOf, { withTime: true })}` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedRule(null)}
              className="btn btn-ghost btn-sm min-h-10 sm:min-h-8"
            >
              <X size={14} />
              <span>Close</span>
            </button>
          </div>

          {loadingExceptions ? (
            <div className="p-8 flex items-center justify-center gap-2" style={{ color: "var(--text-muted)" }}>
              <Loader2 size={18} className="animate-spin" />
              <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading rule exceptions…" /></div>
            </div>
          ) : exceptionsError ? (
            <div className="p-5 flex flex-wrap items-center justify-between gap-2" style={{ color: "var(--status-fail, #b91c1c)" }}>
              <span style={{ fontSize: "0.875rem" }}>{exceptionsError}</span>
              <button
                type="button"
                onClick={() => void handleSelectRule(selectedRule)}
                className="btn btn-secondary btn-sm"
              >
                Retry
              </button>
            </div>
          ) : exceptions.length === 0 ? (
            <div className="p-8 text-center flex flex-col items-center gap-2">
              <ShieldCheck size={28} style={{ color: "var(--status-pass, #15803d)", opacity: 0.8 }} />
              <div style={{ fontSize: "0.875rem", fontWeight: 600 }}>No open exceptions for this rule</div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", maxWidth: 420 }}>
                {selectedRule.runStatus === "PENDING"
                  ? "This hourly check has not run yet. Once the automated cron executes against IN4 and Salesforce, flagged transactions in your projects will appear here."
                  : "All transactions checked in your permitted projects passed this control."}
              </div>
            </div>
          ) : (
            <>
              {/* Desktop exception table (lg+) */}
              <div className="hidden lg:block overflow-x-auto">
                <table className="cal-table" style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th>Transaction / AI triage</th>
                      <th>Party &amp; project</th>
                      <th>Date</th>
                      <th style={{ textAlign: "right" }}>Exposure</th>
                      <th>Auditor feedback</th>
                      <th style={{ textAlign: "right" }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exceptions.map((exc) => {
                      const isRaising = raisingExceptionId === exc.id;
                      const isSavingFb = savingFeedbackId === exc.id;
                      return (
                        <tr
                          key={exc.id}
                          onClick={() => setSelectedTransaction(exc)}
                          style={{ cursor: "pointer" }}
                        >
                          <td style={{ maxWidth: 340 }}>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span style={{ fontFamily: "monospace", fontWeight: 700, fontSize: "0.8125rem", color: "var(--accent-gold, #0f766e)" }}>
                                {exc.recordKey}
                              </span>
                              <RiskScorePill score={exc.aiRiskScore} />
                              <FpLikelihoodPill fp={exc.aiFpLikelihood} />
                            </div>
                            <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)", marginTop: 3 }}>
                              {exc.aiLikelyCause || exc.aiReason || "Click row to open transaction details"}
                            </div>
                          </td>
                          <td style={{ fontSize: "0.8125rem" }}>
                            <div className="font-medium">{exc.partyName || "—"}</div>
                            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{exc.project || exc.company || "—"}</div>
                          </td>
                          <td style={{ fontSize: "0.8125rem", whiteSpace: "nowrap" }}>
                            {exc.txnDate ? formatTenantDate(exc.txnDate) : "—"}
                          </td>
                          <td className="tabular-nums" style={{ textAlign: "right", fontWeight: 700 }}>
                            {formatAuditExposureInr(exc.amountInr)}
                          </td>
                          <td onClick={(e) => e.stopPropagation()}>
                            {canManageFindings ? (
                              <div className="flex flex-wrap gap-1">
                                {FEEDBACK_OPTIONS.map((opt) => {
                                  const active = exc.auditorFeedback === opt.key;
                                  return (
                                    <button
                                      key={opt.key}
                                      type="button"
                                      disabled={isSavingFb}
                                      onClick={() => void handleFeedback(exc, opt.key)}
                                      className={`btn btn-sm ${active ? "btn-primary" : "btn-ghost"}`}
                                      style={{ fontSize: "0.7rem", padding: "3px 8px" }}
                                    >
                                      {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            ) : (
                              <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                                {exc.auditorFeedback ? exc.auditorFeedback.replace(/_/g, " ") : "Unreviewed"}
                              </span>
                            )}
                          </td>
                          <td
                            style={{ textAlign: "right", whiteSpace: "nowrap" }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {exc.findingId ? (
                              <button
                                type="button"
                                onClick={() => setActiveTab("FINDINGS_MANAGER")}
                                className="badge badge-pass cursor-pointer"
                              >
                                <CheckCircle2 size={12} />
                                <span>{exc.findingCode || "Finding raised"}</span>
                                <ExternalLink size={11} />
                              </button>
                            ) : canManageFindings ? (
                              <button
                                type="button"
                                disabled={isRaising}
                                onClick={() => void handleRaiseFinding(exc)}
                                className="btn btn-primary btn-sm"
                              >
                                {isRaising ? <Loader2 size={13} className="animate-spin" /> : <FileWarning size={13} />}
                                <span>{isRaising ? "Raising…" : "Raise finding"}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setSelectedTransaction(exc)}
                                className="btn btn-ghost btn-sm"
                              >
                                View
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile & portrait tablet exception card list (< 1024px) */}
              <div className="lg:hidden divide-y" style={{ borderColor: "var(--border-subtle, rgba(148,163,184,0.2))" }}>
                {exceptions.map((exc) => {
                  const isRaising = raisingExceptionId === exc.id;
                  const isSavingFb = savingFeedbackId === exc.id;
                  return (
                    <div
                      key={exc.id}
                      onClick={() => setSelectedTransaction(exc)}
                      className="p-4 flex flex-col gap-2.5 cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span style={{ fontFamily: "monospace", fontWeight: 700, fontSize: "0.875rem", color: "var(--accent-gold, #0f766e)" }}>
                          {exc.recordKey}
                        </span>
                        <span className="tabular-nums font-bold" style={{ fontSize: "0.9375rem" }}>
                          {formatAuditExposureInr(exc.amountInr)}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <RiskScorePill score={exc.aiRiskScore} />
                        <FpLikelihoodPill fp={exc.aiFpLikelihood} />
                      </div>
                      <div style={{ fontSize: "0.875rem" }}>
                        {exc.partyName || "—"} · {exc.project || exc.company || "—"}
                      </div>
                      {(exc.aiLikelyCause || exc.aiReason) && (
                        <div
                          className="p-2.5 rounded-lg"
                          style={{ background: "var(--bg-surface-elevated)", fontSize: "0.75rem", color: "var(--text-secondary)" }}
                        >
                          {exc.aiLikelyCause || exc.aiReason}
                        </div>
                      )}
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                        {exc.txnDate ? formatTenantDate(exc.txnDate) : "No transaction date"} · Tap card for full details &amp; AI draft
                      </div>
                      <div className="pt-1 flex flex-col gap-2" onClick={(e) => e.stopPropagation()}>
                        {canManageFindings && (
                          <div className="grid grid-cols-3 gap-1.5">
                            {FEEDBACK_OPTIONS.map((opt) => {
                              const active = exc.auditorFeedback === opt.key;
                              return (
                                <button
                                  key={opt.key}
                                  type="button"
                                  disabled={isSavingFb}
                                  onClick={() => void handleFeedback(exc, opt.key)}
                                  className={`btn btn-sm min-h-10 ${active ? "btn-primary" : "btn-secondary"}`}
                                  style={{ fontSize: "0.725rem" }}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        {exc.findingId ? (
                          <button
                            type="button"
                            onClick={() => setActiveTab("FINDINGS_MANAGER")}
                            className="btn btn-secondary btn-sm w-full min-h-11"
                          >
                            <CheckCircle2 size={14} />
                            <span>View finding {exc.findingCode || ""}</span>
                          </button>
                        ) : canManageFindings ? (
                          <button
                            type="button"
                            disabled={isRaising}
                            onClick={() => void handleRaiseFinding(exc)}
                            className="btn btn-primary btn-sm w-full min-h-11"
                          >
                            {isRaising ? <Loader2 size={14} className="animate-spin" /> : <FileWarning size={14} />}
                            <span>{isRaising ? "Raising finding…" : "Raise finding"}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setSelectedTransaction(exc)}
                            className="btn btn-secondary btn-sm w-full min-h-11"
                          >
                            <span>Open transaction details</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Phase 3 Analytics: Cluster RCA (5+) & Weekly False-Positive Report */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="cal-card" style={{ padding: 0, overflow: "hidden" }}>
          <div
            className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 sm:px-5"
            style={{
              background: "var(--bg-surface-elevated)",
              borderBottom: "1px solid var(--border-subtle, rgba(148,163,184,0.2))",
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: "0.9375rem", fontWeight: 700 }}>
                Cluster root-cause drafts (5+ related exceptions)
              </h3>
              <p style={{ margin: "2px 0 0", fontSize: "0.75rem", color: "var(--text-muted)" }}>
                Systemic root cause and corrective recommendation auto-drafted per rule &amp; project or party
              </p>
            </div>
            <span className="badge badge-gold">{clusters.length} cluster{clusters.length === 1 ? "" : "s"}</span>
          </div>

          {clusters.length === 0 ? (
            <div className="p-6 text-center" style={{ fontSize: "0.8125rem", color: "var(--text-muted)" }}>
              No clusters of 5 or more related open exceptions detected yet.
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: "var(--border-subtle, rgba(148,163,184,0.2))" }}>
              {clusters.map((cluster) => (
                <div key={cluster.id} className="p-4 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div style={{ fontWeight: 700, fontSize: "0.875rem" }}>{cluster.ruleTitle}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                        {cluster.groupLabel} · {cluster.exceptionCount} exceptions · {formatAuditExposureInr(cluster.totalExposureInr)}
                      </div>
                    </div>
                    {cluster.findingId ? (
                      <button
                        type="button"
                        onClick={() => setActiveTab("FINDINGS_MANAGER")}
                        className="badge badge-pass cursor-pointer"
                      >
                        Promoted
                      </button>
                    ) : canManageFindings ? (
                      <button
                        type="button"
                        disabled={promotingClusterId === cluster.id}
                        onClick={() => void handlePromoteCluster(cluster)}
                        className="btn btn-primary btn-sm min-h-9"
                      >
                        {promotingClusterId === cluster.id ? "Promoting…" : "Promote to finding"}
                      </button>
                    ) : null}
                  </div>
                  <div
                    className="p-2.5 rounded-lg"
                    style={{ background: "var(--bg-surface-elevated)", fontSize: "0.8rem" }}
                  >
                    <div><strong>Draft root cause:</strong> {cluster.rootCause}</div>
                    <div style={{ color: "var(--text-secondary)", marginTop: 4 }}>
                      <strong>Recommendation:</strong> {cluster.recommendation}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="cal-card" style={{ padding: 0, overflow: "hidden" }}>
          <div
            className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 sm:px-5"
            style={{
              background: "var(--bg-surface-elevated)",
              borderBottom: "1px solid var(--border-subtle, rgba(148,163,184,0.2))",
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: "0.9375rem", fontWeight: 700 }}>
                Weekly false-positive report (7 days)
              </h3>
              <p style={{ margin: "2px 0 0", fontSize: "0.75rem", color: "var(--text-muted)" }}>
                Tracks auditor Valid, False positive, and Needs data reviews per rule
              </p>
            </div>
            <span className={`badge ${fpTotals.overallFpRatePct > 25 ? "badge-high" : "badge-pass"} tabular-nums`}>
              Overall FP: {fpTotals.overallFpRatePct}% ({fpTotals.totalReviewed} reviewed)
            </span>
          </div>

          {fpRows.length === 0 ? (
            <div className="p-6 text-center" style={{ fontSize: "0.8125rem", color: "var(--text-muted)" }}>
              No auditor feedback recorded in the past 7 days yet. Open any flagged rule and mark exceptions as Valid, False positive, or Needs data.
            </div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="cal-table" style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th>Rule</th>
                      <th style={{ textAlign: "right" }}>Valid</th>
                      <th style={{ textAlign: "right" }}>False pos.</th>
                      <th style={{ textAlign: "right" }}>Needs data</th>
                      <th style={{ textAlign: "right" }}>FP rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fpRows.map((row) => (
                      <tr key={row.ruleKey}>
                        <td>
                          <div style={{ fontWeight: 600, fontSize: "0.8125rem" }}>{row.ruleTitle}</div>
                          <div style={{ fontFamily: "monospace", fontSize: "0.7rem", color: "var(--text-muted)" }}>{row.ruleKey}</div>
                        </td>
                        <td className="tabular-nums" style={{ textAlign: "right" }}>{row.validCount}</td>
                        <td className="tabular-nums" style={{ textAlign: "right" }}>{row.falsePositiveCount}</td>
                        <td className="tabular-nums" style={{ textAlign: "right" }}>{row.needsDataCount}</td>
                        <td className="tabular-nums" style={{ textAlign: "right", fontWeight: 700 }}>{row.falsePositiveRatePct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="md:hidden divide-y" style={{ borderColor: "var(--border-subtle, rgba(148,163,184,0.2))" }}>
                {fpRows.map((row) => (
                  <div key={row.ruleKey} className="p-3.5 flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <strong style={{ fontSize: "0.875rem" }}>{row.ruleTitle}</strong>
                      <span className="badge badge-gold tabular-nums">{row.falsePositiveRatePct}% FP</span>
                    </div>
                    <div className="tabular-nums" style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                      {row.validCount} Valid · {row.falsePositiveCount} False pos. · {row.needsDataCount} Needs data
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
        </>
      )}

      {/* Responsive Transaction Detail Modal / Mobile Bottom Sheet */}
      <Dialog
        open={Boolean(selectedTransaction)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedTransaction(null);
            setDrillError(null);
          }
        }}
      >
        <DialogContent className="max-w-2xl">
          {selectedTransaction && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className="badge badge-critical">{selectedTransaction.ruleKey}</span>
                  {selectedTransaction.findingId && (
                    <span className="badge badge-pass">
                      Finding · {selectedTransaction.findingCode || selectedTransaction.findingId}
                    </span>
                  )}
                </div>
                <DialogTitle>Transaction {selectedTransaction.recordKey}</DialogTitle>
                <DialogDescription>
                  {selectedTransaction.partyName || "Party not specified"} ·{" "}
                  {selectedTransaction.project || selectedTransaction.company || "Project not specified"} · Data as of{" "}
                  {exceptionsAsOf
                    ? formatTenantDate(exceptionsAsOf, { withTime: true })
                    : dataAsOfLabel}
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 my-2">
                <div className="p-3 rounded-lg border" style={{ background: "var(--bg-surface-elevated)", borderColor: "var(--border-subtle, rgba(148,163,184,0.2))" }}>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Exposure amount</div>
                  <div className="tabular-nums font-bold mt-0.5" style={{ fontSize: "1rem", color: "var(--status-fail, #b91c1c)" }}>
                    {formatAuditExposureInr(selectedTransaction.amountInr)} ({formatExactInr(selectedTransaction.amountInr)})
                  </div>
                </div>
                <div className="p-3 rounded-lg border" style={{ background: "var(--bg-surface-elevated)", borderColor: "var(--border-subtle, rgba(148,163,184,0.2))" }}>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Transaction date</div>
                  <div className="font-semibold mt-0.5" style={{ fontSize: "0.875rem" }}>
                    {selectedTransaction.txnDate ? formatTenantDate(selectedTransaction.txnDate) : "—"}
                  </div>
                </div>
                <div className="p-3 rounded-lg border" style={{ background: "var(--bg-surface-elevated)", borderColor: "var(--border-subtle, rgba(148,163,184,0.2))" }}>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Project &amp; company</div>
                  <div className="font-semibold mt-0.5 break-words" style={{ fontSize: "0.875rem" }}>
                    {[selectedTransaction.project, selectedTransaction.company].filter(Boolean).join(" · ") || "—"}
                  </div>
                </div>
                <div className="p-3 rounded-lg border" style={{ background: "var(--bg-surface-elevated)", borderColor: "var(--border-subtle, rgba(148,163,184,0.2))" }}>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Party</div>
                  <div className="font-semibold mt-0.5 break-words" style={{ fontSize: "0.875rem" }}>
                    {selectedTransaction.partyName || "—"}
                  </div>
                </div>
              </div>

              {(selectedTransaction.aiLikelyCause || selectedTransaction.aiReason || selectedTransaction.aiDraftFinding) && (
                <div className="flex flex-col gap-2.5 my-2">
                  <div
                    className="p-3 rounded-lg border flex items-start gap-2"
                    style={{
                      background: "color-mix(in srgb, var(--accent-gold, #b45309) 8%, transparent)",
                      borderColor: "color-mix(in srgb, var(--accent-gold, #b45309) 30%, transparent)",
                      fontSize: "0.8125rem",
                    }}
                  >
                    <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <div className="flex flex-wrap items-center gap-2 font-semibold">
                        <span>AI likely cause</span>
                        <RiskScorePill score={selectedTransaction.aiRiskScore} />
                        <FpLikelihoodPill fp={selectedTransaction.aiFpLikelihood} />
                      </div>
                      <div style={{ color: "var(--text-secondary)", marginTop: 4 }}>
                        {selectedTransaction.aiLikelyCause || selectedTransaction.aiReason}
                      </div>
                    </div>
                  </div>

                  {selectedTransaction.aiDraftFinding && (
                    <div
                      className="p-3 rounded-lg border"
                      style={{
                        background: "var(--bg-surface-elevated)",
                        borderColor: "var(--border-subtle, rgba(148,163,184,0.2))",
                        fontSize: "0.8125rem",
                      }}
                    >
                      <div className="font-semibold mb-1">AI draft finding preview</div>
                      <div style={{ fontWeight: 600 }}>{selectedTransaction.aiDraftFinding.title}</div>
                      <div style={{ color: "var(--text-secondary)", marginTop: 4 }}>
                        <strong>Criteria:</strong> {selectedTransaction.aiDraftFinding.criteria}
                      </div>
                      <div style={{ color: "var(--text-secondary)", marginTop: 3 }}>
                        <strong>Recommended CAPA:</strong> {selectedTransaction.aiDraftFinding.corrective_action}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {canManageFindings && (
                <div className="flex flex-wrap items-center justify-between gap-2 py-2 border-y" style={{ borderColor: "var(--border-subtle, rgba(148,163,184,0.2))" }}>
                  <span style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--text-muted)" }}>
                    Auditor triage feedback
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {FEEDBACK_OPTIONS.map((opt) => {
                      const active = selectedTransaction.auditorFeedback === opt.key;
                      return (
                        <AppButton
                          key={opt.key}
                          type="button"
                          variant={active ? "primary" : "secondary"}
                          size="sm"
                          disabled={savingFeedbackId === selectedTransaction.id}
                          onClick={() => void handleFeedback(selectedTransaction, opt.key)}
                          className="min-h-9"
                        >
                          {opt.label}
                        </AppButton>
                      );
                    })}
                  </div>
                </div>
              )}

              {transactionExtraEntries.length > 0 && (
                <div>
                  <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--text-muted)", marginBottom: 8 }}>
                    Source transaction fields
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {transactionExtraEntries.map(([key, val]) => (
                      <div
                        key={key}
                        className="p-2.5 rounded-lg border"
                        style={{
                          background: "var(--bg-surface-elevated)",
                          borderColor: "var(--border-subtle, rgba(148,163,184,0.2))",
                        }}
                      >
                        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                          {formatRecordKeyLabel(key)}
                        </div>
                        <div className="font-medium mt-0.5 break-words" style={{ fontSize: "0.8125rem" }}>
                          {formatRecordValue(val)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {drillError && (
                <div
                  role="alert"
                  className="p-2.5 rounded-lg border text-xs flex items-start gap-2"
                  style={{
                    background: "var(--status-warning-bg, rgba(245,158,11,0.08))",
                    borderColor: "var(--status-warning, #d97706)",
                    color: "var(--text-primary)",
                  }}
                >
                  <AlertTriangle
                    size={14}
                    className="shrink-0 mt-0.5"
                    style={{ color: "var(--status-warning, #d97706)" }}
                  />
                  <span>{drillError}</span>
                </div>
              )}

              <DialogFooter className="pt-3 border-t" style={{ borderColor: "var(--border-subtle, rgba(148,163,184,0.2))" }}>
                <DeepDrillButton
                  exc={selectedTransaction}
                  onClose={() => {
                    setSelectedTransaction(null);
                    setDrillError(null);
                  }}
                  onDrillError={setDrillError}
                />
                <AppButton
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    setSelectedTransaction(null);
                    setDrillError(null);
                  }}
                  className="min-h-11 sm:min-h-9"
                >
                  Close
                </AppButton>
                {selectedTransaction.findingId ? (
                  <AppButton
                    type="button"
                    variant="primary"
                    size="md"
                    leftIcon={<ExternalLink size={14} />}
                    onClick={() => {
                      setSelectedTransaction(null);
                      setDrillError(null);
                      setActiveTab("FINDINGS_MANAGER");
                    }}
                    className="min-h-11 sm:min-h-9"
                  >
                    Open in Findings &amp; CAPA
                  </AppButton>
                ) : (
                  canManageFindings && (
                    <AppButton
                      type="button"
                      variant="primary"
                      size="md"
                      isLoading={raisingExceptionId === selectedTransaction.id}
                      leftIcon={raisingExceptionId !== selectedTransaction.id ? <FileWarning size={14} /> : undefined}
                      onClick={() => void handleRaiseFinding(selectedTransaction)}
                      className="min-h-11 sm:min-h-9"
                    >
                      {raisingExceptionId === selectedTransaction.id
                        ? "Raising finding…"
                        : "Raise finding from transaction"}
                    </AppButton>
                  )
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
