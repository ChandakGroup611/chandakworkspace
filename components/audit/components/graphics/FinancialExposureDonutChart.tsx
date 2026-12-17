import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { PieChart, TrendingDown, ArrowUpRight, CheckCircle2, ShieldCheck, DollarSign } from 'lucide-react';

interface ExposureSegment {
  id: string;
  category: string;
  amountLakhs: number;
  color: string;
  department: string;
  recoveryStatus: 'RECOVERED' | 'HELD_IN_BILL' | 'DEBIT_NOTE_SERVED' | 'UNDER_QUERY';
  remedyAction: string;
}

export const FinancialExposureDonutChart: React.FC = () => {
  const { setActiveTab, openDatasetView, liveSummary, findings, departments, contractorBills } = useAudit();
  const [activeSegmentIndex, setActiveSegmentIndex] = useState<number | null>(null);

  const openSegmentDataset = (seg: ExposureSegment) => {
    const k = `${seg.id} ${seg.department}`.toUpperCase();
    if (k.includes('SFDC') || k.includes('BOOKING') || k.includes('VARIANCE')) {
      openDatasetView({ dataset: 'in4_sfdc_mismatches' });
    } else if (k.includes('PAY') || k.includes('OUTLIER') || k.includes('HOLIDAY')) {
      openDatasetView({ dataset: 'payments' });
    } else if (k.includes('RA_') || k.includes('CERT')) {
      openDatasetView({ dataset: 'ra_certificates' });
    } else {
      openDatasetView({ dataset: 'expense_bills' });
    }
  };

  const deptMap = new Map(departments.map((d) => [d.id, d.name]));
  const palette = [
    'var(--risk-critical)',
    'var(--risk-medium)',
    'var(--accent-cyan)',
    'var(--accent-teal)',
    'var(--brand-navy)',
    'var(--status-pass)',
  ];

  // Build segments dynamically from live automated rule exposure first, falling back to formal findings
  const liveRulesWithExposure = (liveSummary?.rules || [])
    .filter((r) => r.exposureInr > 0)
    .sort((a, b) => b.exposureInr - a.exposureInr)
    .slice(0, 6);

  const segments: ExposureSegment[] = liveRulesWithExposure.length > 0
    ? liveRulesWithExposure.map((r, idx) => ({
        id: r.ruleKey,
        category: r.title,
        amountLakhs: Number((r.exposureInr / 100000).toFixed(2)),
        color: palette[idx % palette.length],
        department: r.source,
        recoveryStatus: r.openExceptionsCount > 0 ? 'UNDER_QUERY' : 'RECOVERED',
        remedyAction: `${r.openExceptionsCount} open exception(s) detected by continuous check ${r.ruleKey}.`
      }))
    : findings
        .filter((f) => Number(f.financialExposureINR || 0) > 0)
        .sort((a, b) => Number(b.financialExposureINR || 0) - Number(a.financialExposureINR || 0))
        .slice(0, 6)
        .map((f, idx) => ({
          id: f.id,
          category: f.title,
          amountLakhs: Number((Number(f.financialExposureINR || 0) / 100000).toFixed(2)),
          color: palette[idx % palette.length],
          department: deptMap.get(f.departmentId) || 'Audit Scope',
          recoveryStatus: f.findingStatus === 'FINALIZED' ? 'RECOVERED' : 'UNDER_QUERY',
          remedyAction: f.correctiveAction || f.condition || f.title,
        }));

  const totalExposureLakhs = segments.reduce((sum, s) => sum + s.amountLakhs, 0);
  const totalDebitsInr = contractorBills.reduce((s, b) => s + Number(b.debitNoteIssuedINR || 0), 0);
  const closedFindingsInr = findings
    .filter((f) => f.findingStatus === 'FINALIZED' || f.findingStatus === 'AGREED')
    .reduce((s, f) => s + Number(f.financialExposureINR || 0), 0);
  const totalRecoveredLakhs = (totalDebitsInr + closedFindingsInr) / 100000;
  const recoveryPct = totalExposureLakhs > 0 ? ((totalRecoveredLakhs / totalExposureLakhs) * 100).toFixed(1) : '0.0';

  // Calculate SVG arc paths for donut
  const size = 260;
  const strokeWidth = 32;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  let cumulativePercent = 0;

  const activeSegment = activeSegmentIndex !== null ? segments[activeSegmentIndex] : null;

  return (
    <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
              Financial Quantification
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              Total Quantified Audit Exposure
            </span>
          </div>
          <h3 style={{ fontSize: '1.15rem', margin: 0 }}>Cost Center Leakage Breakdown</h3>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
            Direct financial risks identified and tracked across real estate operations
          </p>
        </div>

        <button
          className="btn btn-secondary btn-sm"
          onClick={() => setActiveTab('REAL_ESTATE_HUB')}
          style={{ fontSize: '0.75rem' }}
        >
          <span>Real Estate Hub</span>
          <ArrowUpRight size={13} />
        </button>
      </div>

      {/* Donut Chart + Center Stats */}
      {segments.length === 0 ? (
        <div style={{ padding: 24, borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface-elevated)', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '10px 0' }}>
          No quantified financial exposure recorded in active audit scope yet. Run automated rules or log finding exposures to populate breakdown.
        </div>
      ) : (
      <div style={{
        display: 'grid',
        gridTemplateColumns: '260px 1fr',
        gap: 20,
        alignItems: 'center',
        margin: '10px 0'
      }}>
        {/* SVG Donut */}
        <div style={{ position: 'relative', width: size, height: size, margin: '0 auto' }}>
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            <defs>
              <filter id="segmentGlow" x="-20%" y="-20%" width="140%" height="140%">
                <feDropShadow dx="0" dy="0" stdDeviation="4" floodOpacity="0.5" />
              </filter>
            </defs>

            {/* Background track circle */}
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="var(--chart-grid-stroke)"
              strokeWidth={strokeWidth}
            />

            {/* Segment Arcs */}
            {segments.map((seg, idx) => {
              const percent = seg.amountLakhs / totalExposureLakhs;
              const strokeDasharray = `${circumference * percent} ${circumference * (1 - percent)}`;
              const strokeDashoffset = -circumference * cumulativePercent;
              cumulativePercent += percent;

              const isHovered = activeSegmentIndex === idx;

              return (
                <circle
                  key={seg.id}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={isHovered ? strokeWidth + 6 : strokeWidth}
                  strokeDasharray={strokeDasharray}
                  strokeDashoffset={strokeDashoffset}
                  strokeLinecap="butt"
                  transform={`rotate(-90 ${size / 2} ${size / 2})`}
                  style={{
                    cursor: 'pointer',
                    transition: 'stroke-width 0.2s ease, opacity 0.2s ease',
                    opacity: activeSegmentIndex === null || isHovered ? 1 : 0.45
                  }}
                  onMouseEnter={() => setActiveSegmentIndex(idx)}
                  onMouseLeave={() => setActiveSegmentIndex(null)}
                />
              );
            })}
          </svg>

          {/* Interactive Center Readout */}
          <div style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            pointerEvents: 'none',
            padding: 24
          }}>
            <span style={{
              fontSize: '0.7rem',
              color: activeSegment ? activeSegment.color : 'var(--text-muted)',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.04em'
            }}>
              {activeSegment ? activeSegment.category.slice(0, 20) + '...' : 'Total Exposure'}
            </span>
            <span style={{
              fontSize: '1.75rem',
              fontWeight: 800,
              fontFamily: 'var(--font-heading)',
              color: 'var(--text-primary)',
              lineHeight: 1.1,
              marginTop: 2
            }}>
              ₹{activeSegment ? activeSegment.amountLakhs.toFixed(2) : totalExposureLakhs.toFixed(2)} L
            </span>
            <span style={{
              fontSize: '0.675rem',
              color: activeSegment ? 'var(--text-primary)' : 'var(--status-pass)',
              fontWeight: 600,
              marginTop: 2
            }}>
              {activeSegment
                ? `${Math.round((activeSegment.amountLakhs / totalExposureLakhs) * 100)}% of portfolio leakage`
                : `₹${totalRecoveredLakhs.toFixed(2)} L Recovered / Held`}
            </span>
          </div>
        </div>

        {/* Category Legend & Recovery Badges */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {segments.map((seg, idx) => {
            const isHovered = activeSegmentIndex === idx;
            const pct = Math.round((seg.amountLakhs / totalExposureLakhs) * 100);

            return (
              <div
                key={seg.id}
                onMouseEnter={() => setActiveSegmentIndex(idx)}
                onMouseLeave={() => setActiveSegmentIndex(null)}
                onClick={() => openSegmentDataset(seg)}
                title="Click to inspect underlying cached dataset records"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '7px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: isHovered ? 'color-mix(in srgb, var(--text-primary) 8%, transparent)' : 'color-mix(in srgb, var(--text-primary) 2%, transparent)',
                  border: isHovered ? `1px solid ${seg.color}` : '1px solid transparent',
                  cursor: 'pointer',
                  transition: 'all var(--transition-fast)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{
                    width: 10,
                    height: 10,
                    borderRadius: 3,
                    background: seg.color,
                    flexShrink: 0
                  }} />
                  <div>
                    <div style={{ fontSize: '0.775rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {seg.category}
                    </div>
                    <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>
                      {seg.department} • <span style={{ color: seg.color, fontWeight: 600 }}>{seg.recoveryStatus.replace(/_/g, ' ')}</span>
                    </div>
                  </div>
                </div>

                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '0.85rem', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                    ₹{seg.amountLakhs.toFixed(2)} L
                  </div>
                  <div style={{ fontSize: '0.675rem', color: 'var(--text-secondary)' }}>
                    {pct}%
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      )}

      {/* Bottom Recovery Banner */}
      <div style={{
        marginTop: 'auto',
        padding: '12px 16px',
        background: 'linear-gradient(90deg, color-mix(in srgb, var(--status-pass) 12%, transparent) 0%, color-mix(in srgb, var(--accent-teal) 8%, transparent) 100%)',
        border: '1px solid color-mix(in srgb, var(--status-pass) 30%, transparent)',
        borderRadius: 'var(--radius-sm)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <CheckCircle2 size={16} color="var(--status-pass)" />
          <span style={{ fontSize: '0.775rem', color: 'var(--text-secondary)' }}>
            Total Audit Protection Value (Secured / Recovered to Date):
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <strong style={{ color: 'var(--status-pass)', fontSize: '0.95rem', fontFamily: 'var(--font-heading)' }}>
            ₹{totalRecoveredLakhs.toFixed(2)} Lakhs ({recoveryPct}% Recovery Rate)
          </strong>
        </div>
      </div>
    </div>
  );
};
