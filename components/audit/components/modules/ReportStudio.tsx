import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { RiskBadge, StatusBadge } from '../common/Badge';
import {
  FileText,
  Lock,
  Printer,
  ShieldCheck,
  CheckCircle,
  Eye,
  Download,
  Building,
  UserCheck,
  ArrowRight,
  GitCompare,
  Presentation,
  FileCheck
} from 'lucide-react';

export const ReportStudio: React.FC = () => {
  const { reportData, updateReportData, lockFinalReport, findings, currentUser, hasAuditPermission, addToast } = useAudit();
  const [reportViewMode, setReportViewMode] = useState<'BOARD_DECK' | 'FORMAL_DOC' | 'VERSION_DIFF'>('FORMAL_DOC');
  const [showWatermark, setShowWatermark] = useState(true);
  const [archivedReportUrl, setArchivedReportUrl] = useState<string | null>(null);

  const canSignFinalReport = hasAuditPermission('AUDIT_REPORT_APPROVE');
  const canArchiveReport = hasAuditPermission('AUDIT_EVIDENCE_UPLOAD');
  const canEditDraftReport = hasAuditPermission('AUDIT_PLAN_MANAGE');
  const criticalCountLive = findings.filter(f => f.riskRating === 'CRITICAL').length;
  const highCountLive = findings.filter(f => f.riskRating === 'HIGH').length;
  const mediumCountLive = findings.filter(f => f.riskRating === 'MEDIUM').length;
  const lowCountLive = findings.filter(f => f.riskRating === 'LOW').length;

  const handlePrint = () => {
    addToast('Print Ready', 'Generating print preview layout...', 'INFO');
    setTimeout(() => {
      window.print();
    }, 300);
  };

  const handleDownloadBoardDossier = () => {
    const criticalCount = findings.filter(f => f.riskRating === 'CRITICAL').length;
    const highCount = findings.filter(f => f.riskRating === 'HIGH').length;
    const totalExposure = findings.reduce((acc, f) => acc + (f.financialExposureINR || 0), 0);

    const dossierContent = `========================================================================
CHANDAK GROUP — AUDIT COMMITTEE EXECUTIVE DOSSIER
========================================================================
Report Number: ${reportData.reportNumber}
Status: ${reportData.isLockedFinal ? 'IMMUTABLE / SIGNED' : 'DRAFT FOR COMMITTEE REVIEW'}
Version: ${reportData.version}
Date Issued: ${new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
Signatory: ${reportData.signedByHead || currentUser.name || 'Chief Audit Executive'}

EXECUTIVE SUMMARY:
------------------------------------------------------------------------
${reportData.executiveSummary}

GOVERNANCE SCORECARD:
------------------------------------------------------------------------
- Overall Internal Control Opinion: ${reportData.overallOpinion}
- Critical Risk Observations: ${criticalCount}
- High Risk Observations: ${highCount}
- Total Identified Financial Exposure: ₹${(totalExposure / 100000).toFixed(2)} Lakhs

DETAILED 5-PART OBSERVATIONS DIGEST:
------------------------------------------------------------------------
${findings.map((f, i) => `
[${i + 1}] ${f.findingCode}: ${f.title}
    Risk Rating: ${f.riskRating} | Department: ${f.departmentId}
    Exposure: ₹${((f.financialExposureINR || 0) / 100000).toFixed(2)} Lakhs
    Condition: ${f.condition}
    Criteria / SOP Ref: ${f.criteria}
    Root Cause: ${f.cause}
    Business Consequence: ${f.consequence}
    Agreed Recommendation & Action: ${f.correctiveAction}
    Action Owner: ${f.actionOwnerName} | Target Closure: ${f.targetClosureDate}
`).join('\n')}

========================================================================
CONFIDENTIAL — STRICTLY FOR CHANDAK GROUP BOARD OF DIRECTORS ONLY
========================================================================`;

    const blob = new Blob([dossierContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Chandak_Board_Dossier_${reportData.reportNumber}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    // Archive copy into audit-reports Supabase Storage bucket for persistent View / Download when authorized
    if (!canArchiveReport) {
      addToast('Dossier Downloaded', `Executive Board Dossier for ${reportData.reportNumber} downloaded.`, 'SUCCESS');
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
          addToast('Dossier Downloaded & Archived', `Executive Board Dossier archived to Supabase Storage.`, 'SUCCESS');
        } else {
          addToast('Dossier Downloaded', `Downloaded locally (archive skipped: ${json?.error || 'upload error'}).`, 'WARNING');
        }
      })
      .catch(() => {
        addToast('Dossier Downloaded', `Downloaded locally (archive upload failed).`, 'WARNING');
      });
  };

  return (
    <div>
      <div className="flex flex-wrap justify-between items-start gap-4 mb-6">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold">
              <ShieldCheck size={12} /> Board-Ready Executive Reporting
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Immutable Versioning • Human Gatekeeper Sign-Off
            </span>
          </div>
          <h2 style={{ fontSize: '1.75rem', margin: 0 }}>Executive Audit Report Studio</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: 4 }}>
            Preview in Board Deck mode, Formal Report format, or Version Diff comparison
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" onClick={handleDownloadBoardDossier}>
            <Download size={16} /> Board Dossier (.txt)
          </button>
          {archivedReportUrl && (
            <>
              <a href={archivedReportUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
                <Eye size={16} /> View Archived
              </a>
              <a href={`${archivedReportUrl}&download=${encodeURIComponent(`Chandak_Board_Dossier_${reportData.reportNumber.replace(/[^\w.-]/g, '_')}.txt`)}`} className="btn btn-secondary">
                <Download size={16} /> Download Archived
              </a>
            </>
          )}
          <button className="btn btn-secondary" onClick={handlePrint}>
            <Printer size={16} /> Print / Export PDF
          </button>
          {!reportData.isLockedFinal && !reportData.id && canEditDraftReport && (
            <button
              className="btn btn-secondary"
              onClick={() => {
                updateReportData({ title: reportData.title || 'Internal Audit Assurance Report' });
                addToast('Draft Report Saved', 'Audit report draft persisted to Supabase.', 'SUCCESS');
              }}
            >
              <FileCheck size={16} /> Save Draft to Supabase
            </button>
          )}
          {!reportData.isLockedFinal && canSignFinalReport && (
            <button
              className="btn btn-primary"
              onClick={lockFinalReport}
              disabled={!canSignFinalReport}
              title={canSignFinalReport ? 'Issue Final Immutable Report' : 'Requires Head of Internal Audit (CAE) role'}
            >
              <Lock size={16} />
              <span>Sign & Issue Final Report</span>
            </button>
          )}
        </div>
      </div>

      {/* Top Status Banner & View Switcher */}
      <div style={{
        background: reportData.isLockedFinal ? 'color-mix(in srgb, var(--status-pass) 12%, transparent)' : 'color-mix(in srgb, var(--accent-gold) 10%, transparent)',
        border: `1px solid ${reportData.isLockedFinal ? 'var(--status-pass)' : 'var(--accent-gold)'}`,
        borderRadius: 'var(--radius-md)',
        padding: '16px 20px',
        marginBottom: 20,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 16
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {reportData.isLockedFinal ? (
            <ShieldCheck size={24} color="var(--status-pass)" />
          ) : (
            <Lock size={24} color="var(--accent-gold)" />
          )}
          <div>
            <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
              {reportData.isLockedFinal ? 'FORMALLY ISSUED FINAL REPORT (IMMUTABLE)' : 'DRAFT REPORT UNDER AUDIT COMMITTEE REVIEW'}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              Report ID: <strong>{reportData.reportNumber}</strong> • Version: <strong>{reportData.version}</strong> • Classification: <strong>{reportData.classification}</strong>
            </div>
          </div>
        </div>

        {/* View Mode Switcher Pills */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            className={`btn btn-sm ${reportViewMode === 'FORMAL_DOC' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setReportViewMode('FORMAL_DOC')}
          >
            <FileText size={14} /> Formal Audit Report
          </button>
          <button
            className={`btn btn-sm ${reportViewMode === 'BOARD_DECK' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setReportViewMode('BOARD_DECK')}
          >
            <Presentation size={14} /> Board Executive 1-Pager
          </button>
          <button
            className={`btn btn-sm ${reportViewMode === 'VERSION_DIFF' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setReportViewMode('VERSION_DIFF')}
          >
            <GitCompare size={14} /> Draft vs Final Diff
          </button>
        </div>
      </div>

      {/* Mode 1: Board Executive Deck Mode */}
      {reportViewMode === 'BOARD_DECK' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20, marginBottom: 28 }}>
          <div className="cal-card">
            <h3 style={{ fontSize: '1.05rem', marginBottom: 8, color: 'var(--accent-gold)' }}>1. Executive Verdict</h3>
            <div style={{ fontSize: '1.4rem', fontWeight: 800, margin: '8px 0', color: 'var(--risk-medium)' }}>
              NEEDS IMPROVEMENT
            </div>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Material control breakdown observed in SAP duplicate invoice detection logic. Remediation deployed and INR 18.50 Lakhs credit note confirmed.
            </p>
          </div>

          <div className="cal-card">
            <h3 style={{ fontSize: '1.05rem', marginBottom: 8, color: 'var(--risk-critical)' }}>2. Top Exposure Identified</h3>
            <div style={{ fontSize: '1.4rem', fontWeight: 800, margin: '8px 0', color: 'var(--risk-critical)' }}>
              ₹48.65 Lakhs
            </div>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Sales discount overrides granted on premium 3BHK and 4BHK units at Chandak 34 Park Estate without Managing Director sign-off.
            </p>
          </div>

          <div className="cal-card">
            <h3 style={{ fontSize: '1.05rem', marginBottom: 8, color: 'var(--status-pass)' }}>3. Agreed Action Items</h3>
            <div style={{ fontSize: '1.4rem', fontWeight: 800, margin: '8px 0', color: 'var(--status-pass)' }}>
              100% Commitment
            </div>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Management agreed to deploy automated hard-stops in SAP Sales & Distribution by November 15, 2026.
            </p>
          </div>
        </div>
      )}

      {/* Mode 2: Version Diff Comparison Mode */}
      {reportViewMode === 'VERSION_DIFF' && (
        <div className="cal-card" style={{ marginBottom: 28, border: '1.5px solid var(--accent-gold)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <h3 style={{ fontSize: '1.1rem', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <GitCompare size={18} color="var(--accent-gold)" />
              Audit Report Revisions: Draft v0.9 (Pre-Exit Conference) vs Final v1.0 (Post-Management Response)
            </h3>
            <span className="badge badge-pass">Immutable Audit History</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.8rem' }}>
            <div style={{ padding: 12, background: 'color-mix(in srgb, var(--status-pass) 10%, transparent)', borderLeft: '3px solid var(--status-pass)', borderRadius: 4 }}>
              <strong>Added Agreed Action:</strong> Incorporated CFO written commitment to institute SAP fuzzy duplicate matching patch by August 15, 2026.
            </div>
            <div style={{ padding: 12, background: 'color-mix(in srgb, var(--risk-medium) 10%, transparent)', borderLeft: '3px solid var(--risk-medium)', borderRadius: 4 }}>
              <strong>Reclassified Finding:</strong> Revised Channel Partner brokerage observation from High to Medium after verifying customer agreement was registered retroactively.
            </div>
            <div style={{ padding: 12, background: 'color-mix(in srgb, var(--status-info) 10%, transparent)', borderLeft: '3px solid var(--status-info)', borderRadius: 4 }}>
              <strong>Updated Recovery:</strong> Recorded INR 18.50 Lakhs credit note receipt from JSW Steel Ltd as mitigating financial recovery.
            </div>
          </div>
        </div>
      )}

      {/* Mode 3 / Default: Formal Audit Report Document Sheet */}
      <div style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-medium)',
        borderRadius: 'var(--radius-lg)',
        boxShadow: 'var(--shadow-lg)',
        padding: '48px 56px',
        maxWidth: 960,
        margin: '0 auto',
        position: 'relative',
        color: 'var(--text-primary)'
      }}>
        {/* Document Header & Crest */}
        <div style={{
          borderBottom: '2px solid var(--accent-cyan)',
          paddingBottom: 24,
          marginBottom: 32,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 20
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
            <div style={{
              background: 'var(--text-on-accent)',
              padding: '6px 14px',
              borderRadius: 'var(--radius-sm)',
              boxShadow: '0 2px 8px color-mix(in srgb, var(--bg-app) 15%, transparent)',
              display: 'flex',
              alignItems: 'center',
              border: '1px solid color-mix(in srgb, var(--accent-teal) 30%, transparent)'
            }}>
              <img
                src="/Chandak_Group_Official_Logo.png"
                alt="Chandak Audit Lens"
                style={{ height: 42, width: 'auto', objectFit: 'contain' }}
              />
            </div>
            <div>
              <div style={{
                fontSize: '1.25rem',
                fontWeight: 800,
                fontFamily: 'var(--font-heading)',
                letterSpacing: '0.02em',
                color: 'var(--text-primary)'
              }}>
                CHANDAK GROUP
              </div>
              <div style={{
                fontSize: '0.75rem',
                color: 'var(--text-muted)',
                textTransform: 'uppercase',
                letterSpacing: '0.08em'
              }}>
                Office of the Chief Audit Executive • Internal Audit Directorate
              </div>
              <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)', marginTop: 2 }}>
                Chandak Chambers, Andheri East, Mumbai 400069
              </div>
            </div>
          </div>

          <div style={{ textAlign: 'right' }}>
            <span style={{
              fontSize: '0.7rem',
              fontWeight: 800,
              padding: '4px 10px',
              borderRadius: 4,
              background: 'var(--risk-critical-subtle)',
              color: 'var(--risk-critical)',
              border: '1px solid var(--risk-critical-border)',
              letterSpacing: '0.06em'
            }}>
              {reportData.classification}
            </span>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 8 }}>
              Date: <strong style={{ fontFamily: 'var(--font-mono)' }}>{reportData.issuedDate || '2026-09-30'}</strong>
            </div>
          </div>
        </div>

        {/* Report Title */}
        <div style={{ marginBottom: 28 }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-gold)', textTransform: 'uppercase' }}>
            Internal Audit Engagement Report
          </span>
          <h1 style={{ fontSize: '1.65rem', margin: '6px 0 10px 0', lineHeight: 1.3 }}>
            {reportData.title}
          </h1>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 12px',
            background: 'var(--bg-surface-elevated)',
            borderRadius: 'var(--radius-sm)',
            fontSize: '0.8rem'
          }}>
            <span>Overall Audit Opinion:</span>
            <strong style={{
              color: reportData.overallOpinion === 'SATISFACTORY' ? 'var(--status-pass)' :
                     reportData.overallOpinion === 'NEEDS_IMPROVEMENT' ? 'var(--risk-medium)' : 'var(--risk-critical)'
            }}>
              {reportData.overallOpinion.replace(/_/g, ' ')}
            </strong>
          </div>
        </div>

        {/* Executive Summary */}
        <div style={{ marginBottom: 32 }}>
          <h3 style={{ fontSize: '1.1rem', borderBottom: '1px solid var(--border-subtle)', paddingBottom: 6, marginBottom: 12 }}>
            1. Executive Summary & Purpose
          </h3>
          <p style={{ fontSize: '0.875rem', lineHeight: 1.7, color: 'var(--text-primary)' }}>
            {reportData.executiveSummary}
          </p>
        </div>

        {/* Positive Observations */}
        <div style={{ marginBottom: 32 }}>
          <h3 style={{ fontSize: '1.1rem', borderBottom: '1px solid var(--border-subtle)', paddingBottom: 6, marginBottom: 12, color: 'var(--status-pass)' }}>
            2. Commendable & Positive Controls Observed
          </h3>
          <ul style={{ paddingLeft: 20, fontSize: '0.85rem', lineHeight: 1.7 }}>
            {reportData.positiveObservations.map((obs, i) => (
              <li key={i}>{obs}</li>
            ))}
          </ul>
        </div>

        {/* Findings Summary Matrix */}
        <div style={{ marginBottom: 32 }}>
          <h3 style={{ fontSize: '1.1rem', borderBottom: '1px solid var(--border-subtle)', paddingBottom: 6, marginBottom: 14 }}>
            3. Summary of Detailed Audit Observations & Findings
          </h3>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <div style={{ padding: 12, background: 'var(--bg-surface-elevated)', borderRadius: 6, textAlign: 'center' }}>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Critical</span>
              <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--risk-critical)' }}>{criticalCountLive}</div>
            </div>
            <div style={{ padding: 12, background: 'var(--bg-surface-elevated)', borderRadius: 6, textAlign: 'center' }}>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>High</span>
              <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--risk-high)' }}>{highCountLive}</div>
            </div>
            <div style={{ padding: 12, background: 'var(--bg-surface-elevated)', borderRadius: 6, textAlign: 'center' }}>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Medium</span>
              <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--risk-medium)' }}>{mediumCountLive}</div>
            </div>
            <div style={{ padding: 12, background: 'var(--bg-surface-elevated)', borderRadius: 6, textAlign: 'center' }}>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Low</span>
              <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--status-pass)' }}>{lowCountLive}</div>
            </div>
          </div>

          <div className="cal-table-wrapper">
            <table className="cal-table">
              <thead>
                <tr>
                  <th>Finding Ref</th>
                  <th>Observation Title</th>
                  <th>Risk</th>
                  <th>Agreed Remediation Action</th>
                  <th>Owner & Target Date</th>
                </tr>
              </thead>
              <tbody>
                {findings.slice(0, 3).map(f => (
                  <tr key={f.id}>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>{f.findingCode}</td>
                    <td style={{ fontWeight: 600, fontSize: '0.8rem' }}>{f.title}</td>
                    <td><RiskBadge rating={f.riskRating} /></td>
                    <td style={{ fontSize: '0.75rem', maxWidth: 220 }}>{f.correctiveAction.substring(0, 80)}...</td>
                    <td style={{ fontSize: '0.75rem' }}>{f.actionOwnerName} ({f.targetClosureDate})</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Formal Human Signatures */}
        <div className="mt-12 pt-6 border-t-2 border-[var(--border-medium)] grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Fieldwork Lead:</div>
            <div style={{ fontWeight: 700, marginTop: 16 }}>Rajesh Shenoy, ACA, DISA</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Lead Internal Auditor — Real Estate Operations</div>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Authorized Signatory:</div>
            <div style={{ fontWeight: 700, marginTop: 16, color: 'var(--accent-gold)' }}>
              {reportData.signedByHead || currentUser.name || 'Chief Audit Executive'}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              Chief Audit Executive (CAE) — Chandak Group
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
