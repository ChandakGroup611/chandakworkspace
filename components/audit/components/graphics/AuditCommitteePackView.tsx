import React from 'react';
import { useAudit } from '../../context/AuditContext';
import {
  FileText,
  Printer,
  ShieldCheck,
  AlertOctagon,
  TrendingDown,
  CheckCircle2,
  Calendar,
  Building,
  UserCheck,
  ExternalLink,
  Award
} from 'lucide-react';
import { RiskBadge } from '../common/Badge';

export const AuditCommitteePackView: React.FC = () => {
  const { auditCommitteeKams, rootCauseItems, findings, correctiveActions } = useAudit();

  const totalKamExposure = auditCommitteeKams.reduce((sum, k) => sum + k.financialExposureINR, 0);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* Action / Print Header */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        background: 'linear-gradient(135deg, color-mix(in srgb, var(--accent-gold) 12%, transparent) 0%, color-mix(in srgb, var(--bg-app) 95%, transparent) 100%)',
        border: '1px solid var(--border-medium)',
        borderRadius: 'var(--radius-md)',
        padding: '18px 24px'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.675rem' }}>
              <Award size={12} /> Board Audit Committee (BAC)
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              Quarterly Governance Dossier • FY 2026-27 Q2
            </span>
          </div>
          <h2 style={{ fontSize: '1.35rem', margin: 0 }}>
            Executive Audit Committee Briefing & Key Audit Matters (KAM)
          </h2>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '4px 0 0 0' }}>
            Board-level synthesis of significant internal control deficiencies, financial exposure, and management action plans
          </p>
        </div>

        <button
          className="btn btn-primary"
          onClick={handlePrint}
          style={{ display: 'flex', alignItems: 'center', gap: 8 }}
        >
          <Printer size={16} />
          <span>Print / Export Board Pack</span>
        </button>
      </div>

      {/* Top Graphic Executive Metric Cards */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
        gap: 16
      }}>
        <div className="cal-glass-card">
          <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
            Key Audit Matters (KAM)
          </div>
          <div style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--accent-gold)', marginTop: 4 }}>
            {auditCommitteeKams.length} <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 500 }}>Critical Matters</span>
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 2 }}>
            Requires BAC review & directive
          </div>
        </div>

        <div className="cal-glass-card">
          <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
            Total Quantified Exposure
          </div>
          <div style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--risk-critical)', marginTop: 4 }}>
            ₹{(totalKamExposure / 100000).toFixed(2)} L
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--status-pass)', marginTop: 2 }}>
            ₹43.30 L secured / debit note served
          </div>
        </div>

        <div className="cal-glass-card">
          <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
            Repeat Findings Flagged
          </div>
          <div style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--risk-medium)', marginTop: 4 }}>
            {rootCauseItems.filter(r => r.isRepeatFinding).length} <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 500 }}>Systemic</span>
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--risk-high)', marginTop: 2 }}>
            Recurred from FY 2025-26 cycle
          </div>
        </div>

        <div className="cal-glass-card">
          <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
            Internal Control Maturity
          </div>
          <div style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--accent-teal)', marginTop: 4 }}>
            84.2%
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 2 }}>
            IFC Design & Operating Adequacy
          </div>
        </div>
      </div>

      {/* Key Audit Matters (KAMs) List */}
      <div className="cal-glass-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div>
            <h3 style={{ fontSize: '1.1rem', margin: 0 }}>
              Significant Deficiencies & Key Audit Matters (KAMs)
            </h3>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
              Matters of greatest significance in the internal audit of the financial statements and operations
            </p>
          </div>
          <span className="badge badge-gold" style={{ fontSize: '0.7rem' }}>
            Companies Act Sec 177 / 134(5)
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {auditCommitteeKams.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
              No Key Audit Matters recorded yet. Escalate critical findings or live automated exceptions to populate the committee dossier.
            </div>
          ) : auditCommitteeKams.map(kam => (
            <div
              key={kam.id}
              style={{
                background: 'color-mix(in srgb, var(--text-primary) 2%, transparent)',
                border: '1px solid var(--border-subtle)',
                borderLeft: `4px solid ${kam.severity === 'CRITICAL' ? 'var(--risk-critical)' : 'var(--risk-high)'}`,
                borderRadius: 'var(--radius-sm)',
                padding: '16px 20px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-gold)', fontFamily: 'var(--font-mono)' }}>
                      KAM #{kam.itemNumber}
                    </span>
                    <span className="badge badge-secondary" style={{ fontSize: '0.675rem' }}>
                      {kam.category.replace(/_/g, ' ')}
                    </span>
                    {kam.bacEscalationRequired && (
                      <span className="badge badge-critical" style={{ fontSize: '0.65rem' }}>
                        BAC Escalation
                      </span>
                    )}
                  </div>
                  <h4 style={{ margin: '4px 0 0 0', fontSize: '1.05rem', color: 'var(--text-primary)' }}>
                    {kam.title}
                  </h4>
                </div>

                <div style={{ textAlign: 'right' }}>
                  <RiskBadge rating={kam.severity} />
                  <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--risk-critical)', marginTop: 4, fontFamily: 'var(--font-mono)' }}>
                    ₹{(kam.financialExposureINR / 100000).toFixed(2)} Lakhs
                  </div>
                </div>
              </div>

              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5, margin: '6px 0 12px 0' }}>
                {kam.description}
              </p>

              {/* Procedures Performed */}
              <div style={{
                background: 'var(--bg-surface-elevated)',
                padding: '10px 14px',
                borderRadius: 'var(--radius-sm)',
                marginBottom: 10,
                fontSize: '0.75rem'
              }}>
                <div style={{ fontWeight: 600, color: 'var(--accent-teal)', marginBottom: 4 }}>
                  Auditor Procedures Performed:
                </div>
                <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 3, color: 'var(--text-secondary)' }}>
                  {kam.auditProceduresPerformed.map((proc, idx) => (
                    <li key={idx}>{proc}</li>
                  ))}
                </ul>
              </div>

              {/* Auditor Conclusion & Management Commitment */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 12,
                fontSize: '0.75rem',
                paddingTop: 8,
                borderTop: '1px dashed var(--border-subtle)'
              }}>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Auditor Conclusion: </span>
                  <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{kam.auditorConclusion}</span>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Management Commitment ({kam.targetRemediationQuarter}): </span>
                  <span style={{ color: 'var(--accent-gold)', fontWeight: 500 }}>{kam.managementCommitment}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Root Cause Analysis (5-Whys) & Repeat Finding Classification */}
      <div className="cal-glass-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div>
            <h3 style={{ fontSize: '1.1rem', margin: 0 }}>
              Root Cause Analysis (5-Whys) & Systemic Defect Taxonomy
            </h3>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
              Distinguishing isolated execution errors from chronic organizational control failures
            </p>
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            IIA Practice Guide: Root Cause Analysis
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 16 }}>
          {rootCauseItems.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem', gridColumn: '1 / -1' }}>
              No root-cause analyses recorded yet. Add a 5-Whys analysis inside Findings Management to include chronic trends here.
            </div>
          ) : rootCauseItems.map(rca => (
            <div
              key={rca.id}
              style={{
                background: 'color-mix(in srgb, var(--text-primary) 2%, transparent)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                padding: '16px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--accent-gold)', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                    {rca.findingCode} • {rca.departmentName}
                  </div>
                  <h4 style={{ margin: '2px 0 0 0', fontSize: '0.925rem' }}>{rca.findingTitle}</h4>
                </div>
                {rca.isRepeatFinding ? (
                  <span className="badge badge-critical" style={{ fontSize: '0.65rem' }}>
                    Repeat Finding ({rca.priorAuditAppearanceYear})
                  </span>
                ) : (
                  <span className="badge badge-low" style={{ fontSize: '0.65rem' }}>
                    New Finding
                  </span>
                )}
              </div>

              {/* 5-Whys Stepper */}
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                margin: '10px 0',
                padding: '10px 12px',
                background: 'var(--bg-surface-elevated)',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.725rem'
              }}>
                <div style={{ color: 'var(--text-muted)' }}>1. {rca.why1}</div>
                <div style={{ color: 'var(--text-muted)' }}>2. {rca.why2}</div>
                <div style={{ color: 'var(--text-muted)' }}>3. {rca.why3}</div>
                <div style={{ color: 'var(--text-muted)' }}>4. {rca.why4}</div>
                <div style={{ color: 'var(--risk-critical)', fontWeight: 600 }}>5. {rca.why5}</div>
              </div>

              <div style={{ fontSize: '0.725rem', color: 'var(--status-pass)', marginTop: 6 }}>
                <strong>Permanent Solution:</strong> {rca.preventiveSolution}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
