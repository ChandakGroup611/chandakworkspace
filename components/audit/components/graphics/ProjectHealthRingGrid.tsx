import React from 'react';
import { useAudit } from '../../context/AuditContext';
import { Building, ShieldCheck, AlertTriangle, ArrowRight, ExternalLink } from 'lucide-react';
import { RiskBadge } from '../common/Badge';

interface ProjectMetric {
  id: string;
  name: string;
  location: string;
  projectValueCr: number;
  reraNumber: string;
  riskRating: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  constructionProgress: number; // 0-100
  ctcBurnPercent: number;        // 0-100
  reraEscrowCompliance: number;  // 0-100
  auditIssuesCount: number;
  debitNotesINR: number;
}

export const ProjectHealthRingGrid: React.FC = () => {
  const {
    projects,
    selectedProjectId,
    setSelectedProjectId,
    setActiveTab,
    contractorBills,
    costToCompletes
  } = useAudit();

  const projectMetrics: ProjectMetric[] = projects.map(p => {
    const bills = contractorBills.filter(b => b.projectId === p.id);
    const totalDebits = bills.reduce((sum, b) => sum + (b.debitNoteIssuedINR || 0), 0);
    const ctc = costToCompletes.find(c => c.projectId === p.id);
    return {
      id: p.id,
      name: p.name,
      location: p.location,
      projectValueCr: p.projectValueCr,
      reraNumber: p.reraNumber,
      riskRating: p.riskRating,
      constructionProgress: p.status === 'HANDOVER' ? 100 : p.status === 'OCCUPANCY' ? 90 : 50,
      ctcBurnPercent: ctc && ctc.sanctionedBudgetINR > 0 ? Math.round((ctc.actualIncurredINR / ctc.sanctionedBudgetINR) * 100) : 0,
      reraEscrowCompliance: p.reraAccountStatus === 'COMPLIANT' ? 100 : p.reraAccountStatus === 'NEEDS_RECONCILIATION' ? 85 : 60,
      auditIssuesCount: bills.filter(b => b.auditConclusion !== 'VERIFIED_CLEAR').length,
      debitNotesINR: totalDebits
    };
  });

  const renderConcentricRings = (
    construction: number,
    ctcBurn: number,
    escrow: number
  ) => {
    const size = 110;
    const center = size / 2;
    const strokeWidth = 7;

    // Ring 1 (Outer - Construction)
    const r1 = 44;
    const c1 = 2 * Math.PI * r1;
    const offset1 = c1 - (construction / 100) * c1;

    // Ring 2 (Middle - CTC Burn)
    const r2 = 33;
    const c2 = 2 * Math.PI * r2;
    const offset2 = c2 - (ctcBurn / 100) * c2;

    // Ring 3 (Inner - Escrow)
    const r3 = 22;
    const c3 = 2 * Math.PI * r3;
    const offset3 = c3 - (escrow / 100) * c3;

    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* Background Tracks */}
        <circle cx={center} cy={center} r={r1} fill="none" stroke="color-mix(in srgb, var(--text-primary) 5%, transparent)" strokeWidth={strokeWidth} />
        <circle cx={center} cy={center} r={r2} fill="none" stroke="color-mix(in srgb, var(--text-primary) 5%, transparent)" strokeWidth={strokeWidth} />
        <circle cx={center} cy={center} r={r3} fill="none" stroke="color-mix(in srgb, var(--text-primary) 5%, transparent)" strokeWidth={strokeWidth} />

        {/* Outer Ring: Construction (Gold) */}
        <circle
          cx={center}
          cy={center}
          r={r1}
          fill="none"
          stroke="var(--accent-gold)"
          strokeWidth={strokeWidth}
          strokeDasharray={c1}
          strokeDashoffset={offset1}
          strokeLinecap="round"
          transform={`rotate(-90 ${center} ${center})`}
        />

        {/* Middle Ring: CTC Burn (Rose/Amber) */}
        <circle
          cx={center}
          cy={center}
          r={r2}
          fill="none"
          stroke={ctcBurn > 85 ? 'var(--risk-critical)' : 'var(--risk-medium)'}
          strokeWidth={strokeWidth}
          strokeDasharray={c2}
          strokeDashoffset={offset2}
          strokeLinecap="round"
          transform={`rotate(-90 ${center} ${center})`}
        />

        {/* Inner Ring: RERA Escrow (Emerald) */}
        <circle
          cx={center}
          cy={center}
          r={r3}
          fill="none"
          stroke="var(--status-pass)"
          strokeWidth={strokeWidth}
          strokeDasharray={c3}
          strokeDashoffset={offset3}
          strokeLinecap="round"
          transform={`rotate(-90 ${center} ${center})`}
        />

        {/* Center Icon */}
        <foreignObject x={center - 9} y={center - 9} width="18" height="18">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
            <Building size={14} color="var(--accent-gold)" />
          </div>
        </foreignObject>
      </svg>
    );
  };

  return (
    <div className="cal-glass-card" style={{ marginBottom: 28 }}>
      {/* Header */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 18,
        flexWrap: 'wrap',
        gap: 12
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
              Real Estate Portfolio
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              Concentric Triple-Ring Health Surveillance
            </span>
          </div>
          <h3 style={{ fontSize: '1.15rem', margin: 0 }}>
            Project Developments Governance Matrix
          </h3>
        </div>

        {/* Concentric Ring Guide Legend */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          background: 'color-mix(in srgb, var(--text-primary) 3%, transparent)',
          padding: '6px 14px',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-subtle)',
          fontSize: '0.725rem'
        }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent-gold)' }} />
            Outer: Physical Progress
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--risk-critical)' }} />
            Middle: CTC Budget Burn
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--status-pass)' }} />
            Inner: 70% Escrow Sweep
          </span>
        </div>
      </div>

      {/* Grid of Project Cards */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
        gap: 16
      }}>
        {projectMetrics.map(proj => {
          const isSelected = selectedProjectId === proj.id;
          return (
            <div
              key={proj.id}
              onClick={() => setSelectedProjectId(isSelected ? 'ALL' : proj.id)}
              style={{
                background: isSelected
                  ? 'linear-gradient(135deg, color-mix(in srgb, var(--accent-gold) 15%, transparent) 0%, color-mix(in srgb, var(--bg-app) 95%, transparent) 100%)'
                  : 'color-mix(in srgb, var(--text-primary) 2%, transparent)',
                border: isSelected ? '1.5px solid var(--accent-gold)' : '1px solid color-mix(in srgb, var(--text-primary) 8%, transparent)',
                borderRadius: 'var(--radius-sm)',
                padding: '16px',
                cursor: 'pointer',
                transition: 'all var(--transition-fast)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                position: 'relative',
                overflow: 'hidden'
              }}
              onMouseEnter={e => {
                if (!isSelected) {
                  e.currentTarget.style.borderColor = 'color-mix(in srgb, var(--accent-gold) 40%, transparent)';
                  e.currentTarget.style.transform = 'translateY(-2px)';
                }
              }}
              onMouseLeave={e => {
                if (!isSelected) {
                  e.currentTarget.style.borderColor = 'color-mix(in srgb, var(--text-primary) 8%, transparent)';
                  e.currentTarget.style.transform = 'translateY(0)';
                }
              }}
            >
              {/* Top Row: Info + Risk Badge */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                <div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {proj.name}
                  </div>
                  <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
                    {proj.location} • ₹{proj.projectValueCr} Cr
                  </div>
                  <div style={{ fontSize: '0.675rem', color: 'var(--accent-teal)', marginTop: 2 }}>
                    RERA: {proj.reraNumber}
                  </div>
                </div>
                <RiskBadge rating={proj.riskRating} />
              </div>

              {/* Middle Row: Triple Ring SVG + Stats */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '8px 0' }}>
                {renderConcentricRings(
                  proj.constructionProgress,
                  proj.ctcBurnPercent,
                  proj.reraEscrowCompliance
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, paddingLeft: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.725rem' }}>
                    <span style={{ color: 'var(--accent-gold)' }}>Construction:</span>
                    <strong>{proj.constructionProgress}%</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.725rem' }}>
                    <span style={{ color: proj.ctcBurnPercent > 85 ? 'var(--risk-critical)' : 'var(--risk-medium)' }}>CTC Burn:</span>
                    <strong style={{ color: proj.ctcBurnPercent > 85 ? 'var(--risk-critical)' : 'inherit' }}>
                      {proj.ctcBurnPercent}%
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.725rem' }}>
                    <span style={{ color: 'var(--status-pass)' }}>RERA Escrow:</span>
                    <strong style={{ color: 'var(--status-pass)' }}>{proj.reraEscrowCompliance}%</strong>
                  </div>
                </div>
              </div>

              {/* Bottom Row: Debit Notes & Actions */}
              <div style={{
                marginTop: 10,
                paddingTop: 10,
                borderTop: '1px solid color-mix(in srgb, var(--text-primary) 6%, transparent)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '0.7rem'
              }}>
                <div>
                  {proj.debitNotesINR > 0 ? (
                    <span style={{ color: 'var(--risk-medium)', fontWeight: 600 }}>
                      ₹{(proj.debitNotesINR / 100000).toFixed(2)} L Debit Notes
                    </span>
                  ) : (
                    <span style={{ color: 'var(--status-pass)', fontWeight: 600 }}>No Debit Discrepancy</span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--accent-gold)', fontWeight: 600 }}>
                  <span>{isSelected ? 'Selected' : 'Filter by Site'}</span>
                  <ArrowRight size={11} />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
