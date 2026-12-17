import React, { useState, useEffect } from 'react';
import { useAudit } from '../../context/AuditContext';
import { formatAuditExposureInr } from '@/lib/audit/live-summary';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Sparkles,
  ShieldCheck,
  AlertOctagon,
  Coins,
  TrendingUp,
  Award,
  Building,
  CheckCircle2,
  FileSpreadsheet
} from 'lucide-react';
import { ExecutiveRiskDial } from './ExecutiveRiskDial';
import { FinancialWaterfallChart } from './FinancialWaterfallChart';
import { ProjectHealthRingGrid } from './ProjectHealthRingGrid';
import { ReraEscrowFlowChart } from './ReraEscrowFlowChart';
import { DepartmentRiskRadar } from './DepartmentRiskRadar';

interface AuditCommitteePresentationDeckModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AuditCommitteePresentationDeckModal: React.FC<AuditCommitteePresentationDeckModalProps> = ({
  isOpen,
  onClose
}) => {
  const { findings, correctiveActions, projects, departments, liveSummary, reraRecords, contractorBills } = useAudit();
  const [currentSlideIndex, setCurrentSlideIndex] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const totalFindingsExposureInr = findings.reduce((s, f) => s + Number(f.financialExposureINR || 0), 0);
  const totalExposureInr = liveSummary?.totalExposureInr ?? totalFindingsExposureInr;
  const totalRecoveredInr =
    contractorBills.reduce((s, b) => s + Number(b.debitNoteIssuedINR || 0), 0) +
    findings.filter((f) => f.findingStatus === 'FINALIZED' || f.findingStatus === 'AGREED').reduce((s, f) => s + Number(f.financialExposureINR || 0), 0);
  const recoveryPct = totalExposureInr > 0 ? Math.round((totalRecoveredInr / totalExposureInr) * 100) : 0;
  const reraCompliancePct = reraRecords.length > 0
    ? Math.round((reraRecords.filter((r) => r.status === 'FULLY_COMPLIANT').length / reraRecords.length) * 100)
    : 100;
  const critHighCount = findings.filter((f) => f.riskRating === 'CRITICAL' || f.riskRating === 'HIGH').length;

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'Space') {
        e.preventDefault();
        setCurrentSlideIndex(i => Math.min(5, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurrentSlideIndex(i => Math.max(0, i - 1));
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const slides = [
    {
      id: 'SLIDE_1_EXECUTIVE_SUMMARY',
      tag: 'SLIDE 1 / 6 • EXECUTIVE OPINION',
      title: 'Quarterly Internal Audit & Assurance Report',
      subtitle: 'Q2 FY 2026-27 Board Audit Committee (BAC) Dossier',
      render: () => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Executive Audit Opinion Banner */}
          <div style={{
            padding: '24px 28px',
            borderRadius: 'var(--radius-md)',
            background: 'linear-gradient(135deg, color-mix(in srgb, var(--brand-navy) 70%, transparent) 0%, color-mix(in srgb, var(--accent-teal) 20%, transparent) 100%)',
            border: '1.5px solid var(--accent-cyan)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <Award size={20} color="var(--accent-cyan)" />
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Head of Internal Audit Assurance Statement
              </span>
            </div>
            <h3 style={{ fontSize: '1.5rem', margin: '0 0 8px', color: 'var(--text-primary)' }}>
              Overall Internal Control Environment:{' '}
              <span style={{ color: critHighCount > 0 ? 'var(--risk-medium)' : 'var(--status-pass)' }}>
                {critHighCount > 0 ? '"NEEDS IMPROVEMENT"' : '"SATISFACTORY"'}
              </span>
            </h3>
            <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: 1.6, margin: 0 }}>
              Live board assurance across {departments.length} department(s), {projects.length} project(s), and{' '}
              {liveSummary?.rulesExecutedCount || 0} executed automated rule(s) showing {formatAuditExposureInr(totalExposureInr)} exposure and{' '}
              {formatAuditExposureInr(totalRecoveredInr)} recovered/held.
            </p>
          </div>

          {/* 4 Big Numbers */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
            <div className="metric-box" style={{ background: 'color-mix(in srgb, var(--text-primary) 3%, transparent)' }}>
              <span className="metric-title">Critical &amp; High Findings</span>
              <div className="metric-value" style={{ color: 'var(--risk-critical)' }}>
                {critHighCount}
              </div>
              <span className="metric-sub">{correctiveActions.length} CAPA item(s) tracked</span>
            </div>

            <div className="metric-box" style={{ background: 'color-mix(in srgb, var(--text-primary) 3%, transparent)' }}>
              <span className="metric-title">Quantified Exposure</span>
              <div className="metric-value" style={{ color: 'var(--accent-gold)' }}>
                {formatAuditExposureInr(totalExposureInr)}
              </div>
              <span className="metric-sub">{liveSummary?.totalOpenExceptions || 0} live open exception(s)</span>
            </div>

            <div className="metric-box" style={{ background: 'color-mix(in srgb, var(--text-primary) 3%, transparent)' }}>
              <span className="metric-title">Audit Recovery Secured</span>
              <div className="metric-value" style={{ color: 'var(--status-pass)' }}>
                {formatAuditExposureInr(totalRecoveredInr)}
              </div>
              <span className="metric-sub">{recoveryPct}% recovery realized</span>
            </div>

            <div className="metric-box" style={{ background: 'color-mix(in srgb, var(--text-primary) 3%, transparent)' }}>
              <span className="metric-title">MahaRERA 70% Escrow</span>
              <div className="metric-value" style={{ color: 'var(--status-pass)' }}>
                {reraRecords.length > 0 ? `${reraCompliancePct}%` : '—'}
              </div>
              <span className="metric-sub">{reraRecords.length} project record(s) monitored</span>
            </div>
          </div>
        </div>
      )
    },
    {
      id: 'SLIDE_2_RISK_DIAL',
      tag: 'SLIDE 2 / 6 • GOVERNANCE BAROMETER',
      title: 'Enterprise Risk Dial & Departmental Heatmap',
      subtitle: 'Multi-factor weighted composite scoring across operational pillars',
      render: () => (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
          <ExecutiveRiskDial />
          <DepartmentRiskRadar />
        </div>
      )
    },
    {
      id: 'SLIDE_3_FINANCIAL_WATERFALL',
      tag: 'SLIDE 3 / 6 • FINANCIAL GOVERNANCE',
      title: 'Cost Center Leakage & Audit Recovery Waterfall',
      subtitle: 'Reconciliation of direct financial leakage, debit notes, and net exposures',
      render: () => (
        <FinancialWaterfallChart />
      )
    },
    {
      id: 'SLIDE_4_PROJECT_SITES',
      tag: 'SLIDE 4 / 6 • REAL ESTATE SITE AUDIT',
      title: 'Multi-Site Real Estate Construction Governance',
      subtitle: 'Physical progress, cost-to-complete variances, and contractor billing health',
      render: () => (
        <ProjectHealthRingGrid />
      )
    },
    {
      id: 'SLIDE_5_RERA_ESCROW',
      tag: 'SLIDE 5 / 6 • STATUTORY COMPLIANCE',
      title: 'MahaRERA 70:30 Escrow Fund Architecture',
      subtitle: 'Statutory 3-way reconciliation across Form 1, Form 2, and Form 3 certificates',
      render: () => (
        <ReraEscrowFlowChart />
      )
    },
    {
      id: 'SLIDE_6_CRITICAL_ACTIONS',
      tag: 'SLIDE 6 / 6 • CORRECTIVE ACTION PLAN',
      title: 'Audit Committee Escalations & Key Management Deadlines',
      subtitle: 'Root-cause remediation roadmap for senior leadership review',
      render: () => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {findings.filter(f => f.riskRating === 'CRITICAL' || f.riskRating === 'HIGH').slice(0, 4).map((f, idx) => (
            <div
              key={f.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 18px',
                borderRadius: 'var(--radius-sm)',
                background: 'color-mix(in srgb, var(--text-primary) 3%, transparent)',
                borderLeft: `4px solid ${f.riskRating === 'CRITICAL' ? 'var(--risk-critical)' : 'var(--risk-high)'}`,
                borderTop: '1px solid var(--border-subtle)',
                borderRight: '1px solid var(--border-subtle)',
                borderBottom: '1px solid var(--border-subtle)'
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{
                    fontSize: '0.675rem',
                    fontWeight: 700,
                    padding: '2px 6px',
                    borderRadius: 3,
                    background: f.riskRating === 'CRITICAL' ? 'var(--risk-critical-subtle)' : 'var(--risk-high-subtle)',
                    color: f.riskRating === 'CRITICAL' ? 'var(--risk-critical)' : 'var(--risk-high)'
                  }}>
                    {f.riskRating}
                  </span>
                  <strong style={{ fontSize: '0.9rem', color: 'var(--text-primary)' }}>{f.title}</strong>
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                  Root Cause: <span style={{ color: 'var(--accent-gold)' }}>{f.cause ? f.cause.substring(0, 60) + '...' : (f.exposureCategory?.replace(/_/g, ' ') || 'Process Control Deficiency')}</span> • Quantified: ₹{((f.financialExposureINR || 0) / 100000).toFixed(2)} Lakhs
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--status-pass)', fontWeight: 600 }}>
                  Remediation Target: {f.targetClosureDate || 'Pending Date'}
                </span>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                  Owner: {f.actionOwnerName || 'Unassigned'}
                </div>
              </div>
            </div>
          ))}
        </div>
      )
    }
  ];

  const currentSlide = slides[currentSlideIndex];

  return (
    <div className="modal-backdrop" style={{ padding: isFullscreen ? 0 : 20 }}>
      <div
        className="modal-card"
        style={{
          width: isFullscreen ? '100vw' : '1100px',
          height: isFullscreen ? '100vh' : '88vh',
          maxHeight: isFullscreen ? '100vh' : '90vh',
          maxWidth: isFullscreen ? '100vw' : '95vw',
          borderRadius: isFullscreen ? 0 : 'var(--radius-lg)',
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--bg-surface)',
          border: isFullscreen ? 'none' : '1px solid color-mix(in srgb, var(--accent-gold) 40%, transparent)',
          boxShadow: '0 25px 60px color-mix(in srgb, var(--bg-app) 80%, transparent)'
        }}
      >
        {/* Presentation Header */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '16px 28px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'color-mix(in srgb, var(--brand-navy) 95%, transparent)',
          backdropFilter: 'blur(16px)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{
              width: 38,
              height: 38,
              borderRadius: 8,
              background: 'var(--text-on-accent)',
              padding: 2,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 2px 8px color-mix(in srgb, var(--bg-app) 30%, transparent)',
              border: '1px solid color-mix(in srgb, var(--accent-cyan) 40%, transparent)'
            }}>
              <img
                src="/brand/chandak-audit-lens-icon.png"
                alt="Chandak Audit Lens"
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            </div>
            <div>
              <div style={{ fontSize: '0.7rem', color: 'var(--accent-cyan)', fontWeight: 700, letterSpacing: '0.06em' }}>
                CHANDAK GROUP • {currentSlide.tag}
              </div>
              <h2 style={{ fontSize: '1.25rem', margin: 0, color: 'var(--text-on-accent)', letterSpacing: '-0.02em' }}>
                {currentSlide.title}
              </h2>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              className="btn btn-ghost"
              onClick={() => setIsFullscreen(!isFullscreen)}
              title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen Projection'}
            >
              {isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
            <button
              className="btn btn-ghost"
              onClick={onClose}
              title="Close Board Deck"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Slide Body */}
        <div style={{
          flex: 1,
          overflowY: 'auto',
          padding: '28px 36px',
          display: 'flex',
          flexDirection: 'column'
        }}>
          {currentSlide.render()}
        </div>

        {/* Presentation Footer Navigation */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '14px 28px',
          borderTop: '1px solid var(--border-subtle)',
          background: 'color-mix(in srgb, var(--bg-app) 95%, transparent)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {slides.map((s, idx) => (
              <button
                key={s.id}
                onClick={() => setCurrentSlideIndex(idx)}
                style={{
                  width: idx === currentSlideIndex ? 32 : 12,
                  height: 6,
                  borderRadius: 3,
                  background: idx === currentSlideIndex ? 'var(--accent-gold)' : 'color-mix(in srgb, var(--text-primary) 20%, transparent)',
                  border: 'none',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease'
                }}
                title={`Slide ${idx + 1}: ${s.title}`}
              />
            ))}
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setCurrentSlideIndex(i => Math.max(0, i - 1))}
              disabled={currentSlideIndex === 0}
              style={{ opacity: currentSlideIndex === 0 ? 0.4 : 1 }}
            >
              <ChevronLeft size={16} />
              <span>Previous Slide</span>
            </button>

            <button
              className="btn btn-primary btn-sm"
              onClick={() => setCurrentSlideIndex(i => Math.min(slides.length - 1, i + 1))}
              disabled={currentSlideIndex === slides.length - 1}
              style={{ opacity: currentSlideIndex === slides.length - 1 ? 0.4 : 1 }}
            >
              <span>Next Slide</span>
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
