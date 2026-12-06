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
  const { setActiveTab } = useAudit();
  const [activeSegmentIndex, setActiveSegmentIndex] = useState<number | null>(null);

  const segments: ExposureSegment[] = [
    {
      id: 'SALES_DISCOUNTS',
      category: 'Sales Tariff & Pricing Overrides',
      amountLakhs: 48.65,
      color: 'var(--risk-critical)', // Exception Red
      department: 'Sales & CRM',
      recoveryStatus: 'UNDER_QUERY',
      remedyAction: 'ERP hard-stop implemented on 28-Sep-2026; CFO token required.'
    },
    {
      id: 'CONTRACTOR_JMR',
      category: 'Contractor RA Bill JMR Overclaims',
      amountLakhs: 24.80,
      color: 'var(--risk-medium)', // Review Amber
      department: 'Civil Contracts',
      recoveryStatus: 'HELD_IN_BILL',
      remedyAction: 'Audit Debit Note #DN-CIV-018 deducted from Sept retention fund.'
    },
    {
      id: 'AP_DUPLICATES',
      category: 'Duplicate Vendor Invoices (AP)',
      amountLakhs: 18.50,
      color: 'var(--accent-cyan)', // Lens Cyan
      department: 'Accounts Payable',
      recoveryStatus: 'RECOVERED',
      remedyAction: '₹18.50 L credit note received from Krystal Facade Systems.'
    },
    {
      id: 'BROKERAGE_LEAK',
      category: 'Channel Partner Brokerage Leakage',
      amountLakhs: 18.40,
      color: 'var(--accent-teal)', // Audit Teal
      department: 'Sales Operations',
      recoveryStatus: 'HELD_IN_BILL',
      remedyAction: 'Disputed brokerage held pending MahaRERA certificate & buyer KYC.'
    },
    {
      id: 'STEEL_SCRAP',
      category: 'BBS Steel Material Scrap Wastage',
      amountLakhs: 14.30,
      color: 'var(--brand-navy)', // Brand Navy Accent
      department: 'Store Logistics',
      recoveryStatus: 'DEBIT_NOTE_SERVED',
      remedyAction: 'Recovery notice served to steel contractor for 6.4% scrap.'
    },
    {
      id: 'GHOST_LABOR',
      category: 'Turnstile Ghost Labor Wages',
      amountLakhs: 4.20,
      color: 'var(--status-pass)', // Verified Green
      department: 'HR & Site Admin',
      recoveryStatus: 'DEBIT_NOTE_SERVED',
      remedyAction: 'Debit note of ₹4.20 L issued against manpower contractor.'
    }
  ];

  const totalExposureLakhs = segments.reduce((sum, s) => sum + s.amountLakhs, 0);
  const totalRecoveredLakhs = 18.50 + 24.80; // Recovered or held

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
            ₹43.30 Lakhs (33.6% Recovery Rate)
          </strong>
        </div>
      </div>
    </div>
  );
};
