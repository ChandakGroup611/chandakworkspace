import React, { useEffect, useMemo, useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { RiskBadge, StatusBadge } from '../common/Badge';
import {
  formatAuditExposureInr,
  type AuditClusterRcaItem,
  type AuditWeeklyFpRuleStat,
} from '@/lib/audit/live-summary';
import {
  getAuditClusterRcaAction,
  getWeeklyFalsePositiveReportAction,
} from '@/lib/actions/audit-auto';
import {
  FileText,
  Lock,
  Printer,
  ShieldCheck,
  Eye,
  Download,
  GitCompare,
  Presentation,
  FileCheck,
  RefreshCw,
  Clock,
  Activity,
  Sparkles,
} from 'lucide-react';

function formatAuditDateLabel(value: string | null | undefined): string {
  if (!value) {
    return new Date().toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatDataAsOfLabel(value: string | null | undefined): string {
  if (!value) return 'Not yet synced';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const ANOMALY_RULE_KEYS = new Set([
  'OUTLIER_VENDOR_PAYMENT',
  'NEW_VENDOR_LARGE_FIRST_PAY',
  'WEEKEND_HOLIDAY_POSTING',
]);

export const ReportStudio: React.FC = () => {
  const {
    reportData,
    updateReportData,
    lockFinalReport,
    findings,
    correctiveActions,
    auditLogs,
    auditCommitteeKams,
    liveSummary,
    liveSummaryLoading,
    refreshLiveSummary,
    departments,
    currentUser,
    hasAuditPermission,
    addToast,
  } = useAudit();

  const [reportViewMode, setReportViewMode] = useState<'BOARD_DECK' | 'FORMAL_DOC' | 'VERSION_DIFF'>('FORMAL_DOC');
  const [archivedReportUrl, setArchivedReportUrl] = useState<string | null>(null);
  const [clusters, setClusters] = useState<AuditClusterRcaItem[]>([]);
  const [fpStats, setFpStats] = useState<AuditWeeklyFpRuleStat[]>([]);
  const [weeklyFpRatePct, setWeeklyFpRatePct] = useState<number>(0);
  const [weeklyReviewedCount, setWeeklyReviewedCount] = useState<number>(0);
  const [insightsLoading, setInsightsLoading] = useState<boolean>(true);

  const canSignFinalReport = hasAuditPermission('AUDIT_REPORT_APPROVE');
  const canArchiveReport = hasAuditPermission('AUDIT_EVIDENCE_UPLOAD');
  const canEditDraftReport = hasAuditPermission('AUDIT_PLAN_MANAGE');

  useEffect(() => {
    let active = true;
    setInsightsLoading(true);
    Promise.all([getAuditClusterRcaAction(), getWeeklyFalsePositiveReportAction()])
      .then(([clusterRes, fpRes]) => {
        if (!active) return;
        if (clusterRes?.ok) {
          setClusters(clusterRes.clusters || []);
        }
        if (fpRes?.ok) {
          setFpStats(fpRes.rows || []);
          setWeeklyFpRatePct(fpRes.overallFpRatePct || 0);
          setWeeklyReviewedCount(fpRes.totalReviewed || 0);
        }
      })
      .catch(() => {
        // Live summary from context still renders if optional AI insights fail
      })
      .finally(() => {
        if (active) setInsightsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const deptNameById = useMemo(
    () => new Map(departments.map((d) => [d.id, d.name])),
    [departments]
  );

  const criticalCountLive = findings.filter((f) => f.riskRating === 'CRITICAL').length;
  const highCountLive = findings.filter((f) => f.riskRating === 'HIGH').length;
  const mediumCountLive = findings.filter((f) => f.riskRating === 'MEDIUM').length;
  const lowCountLive = findings.filter((f) => f.riskRating === 'LOW').length;

  const totalFindingsExposureInr = useMemo(
    () => findings.reduce((acc, f) => acc + Number(f.financialExposureINR || 0), 0),
    [findings]
  );

  const topAutomatedRules = useMemo(() => {
    const list = liveSummary?.rules || [];
    return [...list]
      .filter((r) => r.openExceptionsCount > 0 || r.runStatus === 'FAILED')
      .sort(
        (a, b) =>
          b.exposureInr - a.exposureInr ||
          b.openExceptionsCount - a.openExceptionsCount
      )
      .slice(0, 6);
  }, [liveSummary]);

  const statisticalAnomalies = useMemo(() => {
    const list = liveSummary?.rules || [];
    return list.filter((r) => ANOMALY_RULE_KEYS.has(r.ruleKey));
  }, [liveSummary]);

  const totalLiveExposureInr = liveSummary?.totalExposureInr ?? totalFindingsExposureInr;
  const combinedOpenExceptions = liveSummary?.totalOpenExceptions ?? 0;
  const verifiedOrClosedCapa = correctiveActions.filter(
    (c) => c.status === 'CLOSED' || c.status === 'RISK_ACCEPTED'
  ).length;
  const capaCompletionPct =
    correctiveActions.length > 0
      ? Math.round((verifiedOrClosedCapa / correctiveActions.length) * 100)
      : 0;

  const liveOpinion = useMemo(() => {
    if (reportData.overallOpinion && reportData.id) {
      return reportData.overallOpinion;
    }
    if (criticalCountLive > 0 || (liveSummary?.highRiskExceptionsCount || 0) >= 10) {
      return 'UNSATISFACTORY';
    }
    if (highCountLive > 0 || combinedOpenExceptions > 0) {
      return 'NEEDS_IMPROVEMENT';
    }
    return 'SATISFACTORY';
  }, [
    reportData.overallOpinion,
    reportData.id,
    criticalCountLive,
    liveSummary?.highRiskExceptionsCount,
    highCountLive,
    combinedOpenExceptions,
  ]);

  const recentAuditTransitions = useMemo(() => {
    return [...auditLogs]
      .filter((l) => ['FINDING', 'CAPA', 'REPORT', 'CONTROL'].includes(l.resourceType))
      .slice(0, 6);
  }, [auditLogs]);

  const issuedDateFormatted = formatAuditDateLabel(reportData.issuedDate);
  const dataAsOfText = formatDataAsOfLabel(liveSummary?.dataAsOf);

  const handleRefreshPack = async () => {
    await refreshLiveSummary();
    try {
      const [clusterRes, fpRes] = await Promise.all([
        getAuditClusterRcaAction(),
        getWeeklyFalsePositiveReportAction(),
      ]);
      if (clusterRes?.ok) setClusters(clusterRes.clusters || []);
      if (fpRes?.ok) {
        setFpStats(fpRes.rows || []);
        setWeeklyFpRatePct(fpRes.overallFpRatePct || 0);
        setWeeklyReviewedCount(fpRes.totalReviewed || 0);
      }
      addToast('Committee pack refreshed', 'Synced latest automated runs, findings, and AI insights.', 'SUCCESS');
    } catch {
      addToast('Partial refresh', 'Automated run metrics updated.', 'INFO');
    }
  };

  const handlePrint = () => {
    addToast('Print ready', 'Generating print preview layout...', 'INFO');
    setTimeout(() => {
      window.print();
    }, 300);
  };

  const handleDownloadBoardDossier = () => {
    const topRuleLines =
      topAutomatedRules.length > 0
        ? topAutomatedRules
            .map(
              (r, idx) =>
                `  ${idx + 1}. ${r.title} (${r.ruleKey} · ${r.source}): ${r.openExceptionsCount} open exception(s), exposure ${formatAuditExposureInr(r.exposureInr)}`
            )
            .join('\n')
        : '  No open automated exceptions recorded.';

    const anomalyLines =
      statisticalAnomalies.length > 0
        ? statisticalAnomalies
            .map(
              (r) =>
                `  - ${r.title} (${r.ruleKey}): ${r.openExceptionsCount} exception(s), exposure ${formatAuditExposureInr(r.exposureInr)} [${r.runStatus}]`
            )
            .join('\n')
        : '  No statistical anomaly runs recorded yet.';

    const clusterLines =
      clusters.length > 0
        ? clusters
            .slice(0, 5)
            .map(
              (c, idx) =>
                `  ${idx + 1}. ${c.groupLabel} (${c.ruleTitle}): ${c.exceptionCount} exceptions, ${formatAuditExposureInr(c.totalExposureInr)}\n     Root cause: ${c.rootCause}\n     Recommendation: ${c.recommendation}`
            )
            .join('\n')
        : '  No systemic clusters (>= 5 related exceptions) active.';

    const findingLines =
      findings.length > 0
        ? findings
            .map(
              (f, i) => `
[${i + 1}] ${f.findingCode}: ${f.title}
    Risk rating: ${f.riskRating} | Department: ${deptNameById.get(f.departmentId) || f.departmentId || 'Corporate'}
    Exposure: ${formatAuditExposureInr(f.financialExposureINR || 0)}
    Condition: ${f.condition}
    Criteria / SOP ref: ${f.criteria}
    Root cause: ${f.cause}
    Business consequence: ${f.consequence}
    Agreed action: ${f.correctiveAction}
    Action owner: ${f.actionOwnerName} | Target closure: ${formatAuditDateLabel(f.targetClosureDate)}`
            )
            .join('\n')
        : '  No formal findings recorded for this cycle.';

    const dossierContent = `========================================================================
CHANDAK GROUP — AUDIT COMMITTEE EXECUTIVE DOSSIER (LIVE PACK)
========================================================================
Report number: ${reportData.reportNumber}
Status: ${reportData.isLockedFinal ? 'IMMUTABLE / SIGNED' : 'DRAFT FOR COMMITTEE REVIEW'}
Version: ${reportData.version}
Date issued: ${issuedDateFormatted}
Data as of: ${dataAsOfText} (IN4 standby refreshed up to every 2 hours)
Signatory: ${reportData.signedByHead || currentUser.name || 'Chief Audit Executive'}

EXECUTIVE SUMMARY:
------------------------------------------------------------------------
${reportData.executiveSummary || 'Live continuous assurance summary generated from verified engine runs and formal audit observations.'}

LIVE GOVERNANCE SCORECARD:
------------------------------------------------------------------------
- Overall internal control opinion: ${liveOpinion.replace(/_/g, ' ')}
- Findings severity breakdown: ${criticalCountLive} Critical · ${highCountLive} High · ${mediumCountLive} Medium · ${lowCountLive} Low
- Automated rules executed: ${liveSummary?.rulesExecutedCount || 0} / ${liveSummary?.totalRulesCount || 33} (${combinedOpenExceptions} open exception(s))
- Live automated exception exposure: ${formatAuditExposureInr(totalLiveExposureInr)}
- Findings exposure total: ${formatAuditExposureInr(totalFindingsExposureInr)}
- CAPA closure progress: ${verifiedOrClosedCapa} / ${correctiveActions.length} closed or audit-verified (${capaCompletionPct}%)
- Weekly exception quality signal: ${weeklyFpRatePct}% false-positive rate (${weeklyReviewedCount} reviewed in last 7 days)

TOP AUTOMATED CONTROL EXCEPTIONS:
------------------------------------------------------------------------
${topRuleLines}

STATISTICAL ANOMALY CHECKS (PHASE 4):
------------------------------------------------------------------------
${anomalyLines}

AI SYSTEMIC CLUSTER ROOT CAUSES (>= 5 EXCEPTIONS):
------------------------------------------------------------------------
${clusterLines}

DETAILED AUDIT OBSERVATIONS & FINDINGS:
------------------------------------------------------------------------
${findingLines}

========================================================================
CONFIDENTIAL — STRICTLY FOR CHANDAK GROUP AUDIT COMMITTEE ONLY
========================================================================`;

    const blob = new Blob([dossierContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Chandak_Board_Dossier_${reportData.reportNumber.replace(/[^\w.-]/g, '_')}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    if (!canArchiveReport) {
      addToast('Dossier downloaded', `Executive Board Dossier for ${reportData.reportNumber} downloaded.`, 'SUCCESS');
      return;
    }
    const archiveName = `Chandak_Board_Dossier_${reportData.reportNumber.replace(/[^\w.-]/g, '_')}.txt`;
    const fd = new FormData();
    fd.append('file', new File([blob], archiveName, { type: 'text/plain' }));
    fd.append('bucket', 'audit-reports');
    void fetch('/api/audit/upload', { method: 'POST', body: fd })
      .then((r) => r.json())
      .then((json) => {
        const resolvedUrl = json?.viewUrl || json?.fileUrl;
        if (json?.success && resolvedUrl) {
          setArchivedReportUrl(resolvedUrl);
          addToast('Dossier downloaded & archived', 'Executive Board Dossier archived to Supabase Storage.', 'SUCCESS');
        } else {
          addToast('Dossier downloaded', `Downloaded locally (archive skipped: ${json?.error || 'upload error'}).`, 'WARNING');
        }
      })
      .catch(() => {
        addToast('Dossier downloaded', 'Downloaded locally (archive upload failed).', 'WARNING');
      });
  };

  return (
    <div className="space-y-5">
      {/* Page header */}
      <div className="flex flex-wrap justify-between items-start gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="badge badge-gold">
              <ShieldCheck size={12} /> Live Audit Committee Pack
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <Clock size={12} /> Data as of {dataAsOfText}
            </span>
            {liveSummary?.scopeFiltered && (
              <span className="badge badge-info">Scoped to your permitted projects</span>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] m-0">
            Executive Audit Report Studio
          </h2>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1 mb-0">
            Live Board pack generated from verified IN4/SFDC runs, formal findings, CAPA progress, and AI root-cause clusters
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            className="btn btn-secondary min-h-11 sm:min-h-0"
            onClick={handleRefreshPack}
            disabled={liveSummaryLoading}
          >
            <RefreshCw size={15} className={liveSummaryLoading ? 'animate-spin' : ''} />
            <span>Refresh live pack</span>
          </button>
          <button className="btn btn-secondary min-h-11 sm:min-h-0" onClick={handleDownloadBoardDossier}>
            <Download size={15} /> Board Dossier (.txt)
          </button>
          {archivedReportUrl && (
            <>
              <a
                href={archivedReportUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary min-h-11 sm:min-h-0"
              >
                <Eye size={15} /> View archived
              </a>
              <a
                href={`${archivedReportUrl}&download=${encodeURIComponent(`Chandak_Board_Dossier_${reportData.reportNumber.replace(/[^\w.-]/g, '_')}.txt`)}`}
                className="btn btn-secondary min-h-11 sm:min-h-0"
              >
                <Download size={15} /> Download archived
              </a>
            </>
          )}
          <button className="btn btn-secondary min-h-11 sm:min-h-0" onClick={handlePrint}>
            <Printer size={15} /> Print / Export PDF
          </button>
          {!reportData.isLockedFinal && !reportData.id && canEditDraftReport && (
            <button
              className="btn btn-secondary min-h-11 sm:min-h-0"
              onClick={() => {
                updateReportData({ title: reportData.title || 'Internal Audit Assurance Report' });
                addToast('Draft report saved', 'Audit report draft saved.', 'SUCCESS');
              }}
            >
              <FileCheck size={15} /> Save draft
            </button>
          )}
          {!reportData.isLockedFinal && canSignFinalReport && (
            <button
              className="btn btn-primary min-h-11 sm:min-h-0"
              onClick={lockFinalReport}
              disabled={!canSignFinalReport}
              title="Sign and issue final immutable report"
            >
              <Lock size={15} />
              <span>Sign & issue final report</span>
            </button>
          )}
        </div>
      </div>

      {/* Status banner & view switcher */}
      <div
        className="rounded-lg p-4 flex flex-wrap justify-between items-center gap-4 border"
        style={{
          background: reportData.isLockedFinal
            ? 'color-mix(in srgb, var(--status-pass) 12%, transparent)'
            : 'color-mix(in srgb, var(--accent-gold) 10%, transparent)',
          borderColor: reportData.isLockedFinal ? 'var(--status-pass)' : 'var(--accent-gold)',
        }}
      >
        <div className="flex items-center gap-3 min-w-0">
          {reportData.isLockedFinal ? (
            <ShieldCheck size={22} color="var(--status-pass)" className="shrink-0" />
          ) : (
            <Lock size={22} color="var(--accent-gold)" className="shrink-0" />
          )}
          <div className="min-w-0">
            <div className="font-bold text-sm text-[var(--text-primary)]">
              {reportData.isLockedFinal
                ? 'Formally issued final report (immutable)'
                : 'Draft committee pack under review'}
            </div>
            <div className="text-xs text-[var(--text-secondary)] break-words">
              Report ID: <strong>{reportData.reportNumber}</strong> · Version:{' '}
              <strong>{reportData.version}</strong> · Classification:{' '}
              <strong>{reportData.classification}</strong>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            className={`btn btn-sm min-h-11 sm:min-h-0 ${reportViewMode === 'FORMAL_DOC' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setReportViewMode('FORMAL_DOC')}
          >
            <FileText size={14} /> Formal report
          </button>
          <button
            className={`btn btn-sm min-h-11 sm:min-h-0 ${reportViewMode === 'BOARD_DECK' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setReportViewMode('BOARD_DECK')}
          >
            <Presentation size={14} /> Board 1-pager
          </button>
          <button
            className={`btn btn-sm min-h-11 sm:min-h-0 ${reportViewMode === 'VERSION_DIFF' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setReportViewMode('VERSION_DIFF')}
          >
            <GitCompare size={14} /> Audit trail & diff
          </button>
        </div>
      </div>

      {/* Mode 1: Board Executive 1-Pager (Live KPIs) */}
      {reportViewMode === 'BOARD_DECK' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="cal-card">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-gold)] mb-1">
              1. Executive control opinion
            </div>
            <div
              className="text-xl font-extrabold my-2"
              style={{
                color:
                  liveOpinion === 'SATISFACTORY'
                    ? 'var(--status-pass)'
                    : liveOpinion === 'NEEDS_IMPROVEMENT'
                    ? 'var(--risk-medium)'
                    : 'var(--risk-critical)',
              }}
            >
              {liveOpinion.replace(/_/g, ' ')}
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed m-0">
              {liveSummary?.rulesExecutedCount || 0} of {liveSummary?.totalRulesCount || 33} automated rules active with{' '}
              <strong>{combinedOpenExceptions}</strong> open exception(s) and{' '}
              <strong>{criticalCountLive + highCountLive}</strong> Critical/High findings.
            </p>
          </div>

          <div className="cal-card">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--risk-critical)] mb-1">
              2. Live financial exposure
            </div>
            <div className="text-xl font-extrabold my-2 text-[var(--risk-critical)] tabular-nums">
              {formatAuditExposureInr(totalLiveExposureInr)}
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed m-0">
              {topAutomatedRules.length > 0
                ? `Highest driver: ${topAutomatedRules[0].title} (${formatAuditExposureInr(topAutomatedRules[0].exposureInr)} across ${topAutomatedRules[0].openExceptionsCount} record(s)).`
                : 'No open exception exposure detected across executed engine checks.'}
            </p>
          </div>

          <div className="cal-card">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--status-pass)] mb-1">
              3. CAPA closure & quality
            </div>
            <div className="text-xl font-extrabold my-2 text-[var(--status-pass)] tabular-nums">
              {capaCompletionPct}% Verified
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed m-0">
              {verifiedOrClosedCapa} of {correctiveActions.length} corrective action(s) verified/closed ·{' '}
              Weekly exception FP rate: <strong>{weeklyFpRatePct}%</strong> ({weeklyReviewedCount} reviewed).
            </p>
          </div>
        </div>
      )}

      {/* Mode 2: Version Diff & Live Governance Trail */}
      {reportViewMode === 'VERSION_DIFF' && (
        <div className="cal-card border border-[var(--accent-gold)]">
          <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
            <h3 className="text-base font-bold m-0 flex items-center gap-2 text-[var(--text-primary)]">
              <GitCompare size={17} color="var(--accent-gold)" />
              Recent governance & report state transitions ({recentAuditTransitions.length})
            </h3>
            <span className="badge badge-pass">SHA-256 audit trail</span>
          </div>

          {recentAuditTransitions.length === 0 ? (
            <div className="p-4 rounded-md bg-[var(--bg-surface-elevated)] text-xs text-[var(--text-secondary)]">
              No report, finding, or CAPA transitions recorded yet. Updates to findings, CAPAs, automated runs, or report sign-offs will appear here chronologically.
            </div>
          ) : (
            <div className="flex flex-col gap-2.5 text-xs">
              {recentAuditTransitions.map((log) => (
                <div
                  key={log.id}
                  className="p-3 rounded bg-[var(--bg-surface-elevated)] border-l-4 border-[var(--accent-gold)]"
                >
                  <div className="flex flex-wrap justify-between gap-2 mb-1">
                    <strong className="text-[var(--text-primary)]">
                      {log.action} · {log.resourceType}
                    </strong>
                    <span className="text-[var(--text-muted)] font-mono">
                      {formatDataAsOfLabel(log.timestamp)} · {log.actorName}
                    </span>
                  </div>
                  <div className="text-[var(--text-secondary)]">{log.resourceTitle}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Formal Audit Committee Report Sheet */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-medium)] rounded-xl shadow-lg p-5 sm:p-8 lg:p-12 max-w-[980px] mx-auto text-[var(--text-primary)]">
        {/* Document header */}
        <div className="border-b-2 border-[var(--accent-cyan)] pb-5 mb-6 flex flex-wrap justify-between items-center gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div
              className="px-3 py-1.5 rounded flex items-center shrink-0 border"
              style={{
                background: 'var(--text-on-accent)',
                borderColor: 'color-mix(in srgb, var(--accent-teal) 30%, transparent)',
              }}
            >
              <img
                src="/Chandak_Group_Official_Logo.png"
                alt="Chandak Audit Lens"
                className="h-9 sm:h-10 w-auto object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="text-base sm:text-xl font-extrabold tracking-wide text-[var(--text-primary)]">
                CHANDAK GROUP
              </div>
              <div className="text-[11px] text-[var(--text-muted)] uppercase tracking-wider">
                Internal Audit Directorate · Audit Committee Pack
              </div>
              <div className="text-xs text-[var(--text-muted)] mt-0.5">
                Data as of {dataAsOfText}
              </div>
            </div>
          </div>

          <div className="text-left sm:text-right">
            <span
              className="text-[11px] font-bold px-2.5 py-1 rounded inline-block tracking-wider"
              style={{
                background: 'var(--risk-critical-subtle)',
                color: 'var(--risk-critical)',
                border: '1px solid var(--risk-critical-border)',
              }}
            >
              {reportData.classification}
            </span>
            <div className="text-xs text-[var(--text-muted)] mt-2">
              Issued date: <strong className="font-mono">{issuedDateFormatted}</strong>
            </div>
          </div>
        </div>

        {/* Title & Overall Opinion */}
        <div className="mb-7">
          <span className="text-xs font-bold uppercase text-[var(--accent-gold)]">
            Audit Committee Executive Report
          </span>
          <h1 className="text-xl sm:text-2xl font-bold mt-1.5 mb-3 leading-snug">
            {reportData.title || 'Internal Audit & Continuous Assurance Pack'}
          </h1>
          <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1.5 bg-[var(--bg-surface-elevated)] rounded text-xs">
            <span>Overall audit opinion:</span>
            <strong
              style={{
                color:
                  liveOpinion === 'SATISFACTORY'
                    ? 'var(--status-pass)'
                    : liveOpinion === 'NEEDS_IMPROVEMENT'
                    ? 'var(--risk-medium)'
                    : 'var(--risk-critical)',
              }}
            >
              {liveOpinion.replace(/_/g, ' ')}
            </strong>
          </div>
        </div>

        {/* Section 1: Executive Summary */}
        <div className="mb-7">
          <h3 className="text-base font-bold border-b border-[var(--border-subtle)] pb-1.5 mb-3">
            1. Executive summary & live control posture
          </h3>
          <p className="text-sm leading-relaxed text-[var(--text-primary)] mb-3">
            {reportData.executiveSummary ||
              `Across ${liveSummary?.rulesExecutedCount || 0} executed continuous assurance rules, ${combinedOpenExceptions} open exception(s) totalling ${formatAuditExposureInr(totalLiveExposureInr)} are tracked alongside ${findings.length} formal audit finding(s) and ${correctiveActions.length} corrective action(s).`}
          </p>
          {reportData.positiveObservations.length > 0 && (
            <ul className="pl-5 text-xs sm:text-sm space-y-1 text-[var(--text-secondary)]">
              {reportData.positiveObservations.map((obs, idx) => (
                <li key={idx}>{obs}</li>
              ))}
            </ul>
          )}
        </div>

        {/* Section 2: Automated Engine & Statistical Anomaly Highlights */}
        <div className="mb-7">
          <h3 className="text-base font-bold border-b border-[var(--border-subtle)] pb-1.5 mb-3 flex items-center gap-2">
            <Activity size={16} color="var(--accent-gold)" />
            2. Live automated controls & statistical anomalies
          </h3>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <div className="p-3 bg-[var(--bg-surface-elevated)] rounded-md text-center">
              <div className="text-[11px] text-[var(--text-muted)]">Open exceptions</div>
              <div className="text-xl font-bold text-[var(--risk-critical)] tabular-nums">
                {combinedOpenExceptions}
              </div>
            </div>
            <div className="p-3 bg-[var(--bg-surface-elevated)] rounded-md text-center">
              <div className="text-[11px] text-[var(--text-muted)]">Live exposure</div>
              <div className="text-xl font-bold text-[var(--risk-high)] tabular-nums">
                {formatAuditExposureInr(totalLiveExposureInr)}
              </div>
            </div>
            <div className="p-3 bg-[var(--bg-surface-elevated)] rounded-md text-center">
              <div className="text-[11px] text-[var(--text-muted)]">Rules executed</div>
              <div className="text-xl font-bold text-[var(--text-primary)] tabular-nums">
                {liveSummary?.rulesExecutedCount || 0} / {liveSummary?.totalRulesCount || 33}
              </div>
            </div>
            <div className="p-3 bg-[var(--bg-surface-elevated)] rounded-md text-center">
              <div className="text-[11px] text-[var(--text-muted)]">Weekly FP rate</div>
              <div className="text-xl font-bold text-[var(--accent-gold)] tabular-nums">
                {weeklyFpRatePct}%
              </div>
            </div>
          </div>

          {topAutomatedRules.length === 0 ? (
            <div className="p-3.5 rounded bg-[var(--bg-surface-elevated)] text-xs text-[var(--text-secondary)]">
              No failing automated controls or failed runs in current scope. Run checks from Automation Health to populate live control metrics.
            </div>
          ) : (
            <div className="cal-table-wrapper overflow-x-auto mb-4">
              <table className="cal-table">
                <thead>
                  <tr>
                    <th>Rule / Control</th>
                    <th>Source</th>
                    <th>Risk</th>
                    <th>Open exceptions</th>
                    <th>Exposure</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {topAutomatedRules.map((rule) => (
                    <tr key={rule.ruleKey}>
                      <td>
                        <div className="font-semibold text-xs">{rule.title}</div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)]">{rule.ruleKey}</div>
                      </td>
                      <td className="text-xs">{rule.source}</td>
                      <td>
                        <RiskBadge rating={rule.riskRating} />
                      </td>
                      <td className="font-mono text-xs tabular-nums">{rule.openExceptionsCount}</td>
                      <td className="font-semibold text-xs tabular-nums">
                        {formatAuditExposureInr(rule.exposureInr)}
                      </td>
                      <td>
                        <StatusBadge status={rule.runStatus} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Phase 4 Statistical Anomalies Strip */}
          {statisticalAnomalies.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {statisticalAnomalies.map((item) => (
                <div
                  key={item.ruleKey}
                  className="p-3 rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                      {item.ruleKey}
                    </span>
                    <StatusBadge status={item.runStatus} />
                  </div>
                  <div className="text-xs font-semibold text-[var(--text-primary)] mb-1">
                    {item.title}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                    {item.openExceptionsCount} exception(s) · {formatAuditExposureInr(item.exposureInr)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Section 3: AI Root-Cause Clusters & Weekly Exception Quality */}
        <div className="mb-7">
          <h3 className="text-base font-bold border-b border-[var(--border-subtle)] pb-1.5 mb-3 flex items-center gap-2">
            <Sparkles size={16} color="var(--accent-gold)" />
            3. AI systemic root causes (&gt;= 5 related exceptions) & signal quality
          </h3>

          {insightsLoading ? (
            <div className="p-3 rounded bg-[var(--bg-surface-elevated)] text-xs text-[var(--text-muted)]">
              Loading AI cluster root causes and weekly signal metrics...
            </div>
          ) : clusters.length === 0 ? (
            <div className="p-3 rounded bg-[var(--bg-surface-elevated)] text-xs text-[var(--text-secondary)]">
              No exception clusters (&gt;= 5 related items) detected in current scope.
            </div>
          ) : (
            <div className="space-y-2.5 mb-3">
              {clusters.slice(0, 4).map((cluster) => (
                <div
                  key={cluster.id}
                  className="p-3 rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      {cluster.groupLabel} · {cluster.ruleTitle}
                    </span>
                    <span className="text-xs font-semibold text-[var(--risk-high)] tabular-nums">
                      {cluster.exceptionCount} exceptions · {formatAuditExposureInr(cluster.totalExposureInr)}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] mb-1">
                    <strong>Root cause:</strong> {cluster.rootCause}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    <strong>Recommendation:</strong> {cluster.recommendation}
                  </div>
                </div>
              ))}
            </div>
          )}

          {fpStats.length > 0 && (
            <div className="text-xs text-[var(--text-secondary)]">
              Weekly auditor feedback ({weeklyReviewedCount} reviewed in 7 days): top FP rule{' '}
              <strong>{fpStats[0].ruleTitle}</strong> at {fpStats[0].falsePositiveRatePct}% false positive.
            </div>
          )}
        </div>

        {/* Section 4: Findings Matrix */}
        <div className="mb-7">
          <h3 className="text-base font-bold border-b border-[var(--border-subtle)] pb-1.5 mb-3">
            4. Formal audit observations & CAPA status
          </h3>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <div className="p-3 bg-[var(--bg-surface-elevated)] rounded-md text-center">
              <div className="text-[11px] text-[var(--text-muted)]">Critical</div>
              <div className="text-xl font-bold text-[var(--risk-critical)] tabular-nums">{criticalCountLive}</div>
            </div>
            <div className="p-3 bg-[var(--bg-surface-elevated)] rounded-md text-center">
              <div className="text-[11px] text-[var(--text-muted)]">High</div>
              <div className="text-xl font-bold text-[var(--risk-high)] tabular-nums">{highCountLive}</div>
            </div>
            <div className="p-3 bg-[var(--bg-surface-elevated)] rounded-md text-center">
              <div className="text-[11px] text-[var(--text-muted)]">Medium</div>
              <div className="text-xl font-bold text-[var(--risk-medium)] tabular-nums">{mediumCountLive}</div>
            </div>
            <div className="p-3 bg-[var(--bg-surface-elevated)] rounded-md text-center">
              <div className="text-[11px] text-[var(--text-muted)]">Low</div>
              <div className="text-xl font-bold text-[var(--status-pass)] tabular-nums">{lowCountLive}</div>
            </div>
          </div>

          {findings.length === 0 ? (
            <div className="p-4 rounded bg-[var(--bg-surface-elevated)] text-xs text-[var(--text-secondary)]">
              No formal findings raised yet in this audit scope. Use Live tracking or Exception Review to promote verified exceptions into findings.
            </div>
          ) : (
            <div className="cal-table-wrapper overflow-x-auto">
              <table className="cal-table">
                <thead>
                  <tr>
                    <th>Finding ref</th>
                    <th>Observation title</th>
                    <th>Risk</th>
                    <th>Exposure</th>
                    <th>Owner & target date</th>
                  </tr>
                </thead>
                <tbody>
                  {findings.slice(0, 8).map((f) => (
                    <tr key={f.id}>
                      <td className="font-mono text-xs">{f.findingCode}</td>
                      <td>
                        <div className="font-semibold text-xs">{f.title}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {f.correctiveAction ? f.correctiveAction.slice(0, 85) : 'Action pending management response'}
                        </div>
                      </td>
                      <td>
                        <RiskBadge rating={f.riskRating} />
                      </td>
                      <td className="text-xs font-semibold tabular-nums">
                        {formatAuditExposureInr(f.financialExposureINR || 0)}
                      </td>
                      <td className="text-xs">
                        {f.actionOwnerName || 'Unassigned'} ({formatAuditDateLabel(f.targetClosureDate)})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Section 5: Audit Committee Key Audit Matters (if recorded) */}
        {auditCommitteeKams.length > 0 && (
          <div className="mb-7">
            <h3 className="text-base font-bold border-b border-[var(--border-subtle)] pb-1.5 mb-3">
              5. Audit committee key audit matters
            </h3>
            <div className="space-y-2">
              {auditCommitteeKams.slice(0, 4).map((kam) => (
                <div key={kam.id} className="p-3 rounded bg-[var(--bg-surface-elevated)] text-xs">
                  <div className="font-bold text-[var(--text-primary)]">
                    {kam.title} · <span className="text-[var(--accent-gold)]">{kam.status}</span>
                  </div>
                  <div className="text-[var(--text-secondary)] mt-0.5">{kam.description}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Signatures */}
        <div className="mt-10 pt-5 border-t-2 border-[var(--border-medium)] grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div>
            <div className="text-xs text-[var(--text-muted)]">Prepared & compiled by</div>
            <div className="font-bold mt-3 text-sm">{currentUser.name || 'Internal Audit Team'}</div>
            <div className="text-xs text-[var(--text-secondary)]">
              {currentUser.title || 'Chandak Audit Lens'}
            </div>
          </div>

          <div className="text-left sm:text-right">
            <div className="text-xs text-[var(--text-muted)]">Authorized signatory</div>
            <div className="font-bold mt-3 text-sm text-[var(--accent-gold)]">
              {reportData.signedByHead || currentUser.name || 'Chief Audit Executive'}
            </div>
            <div className="text-xs text-[var(--text-secondary)]">
              Chief Audit Executive — Chandak Group
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
