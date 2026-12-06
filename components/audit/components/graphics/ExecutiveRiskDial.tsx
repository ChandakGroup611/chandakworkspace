import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { ShieldAlert, TrendingUp, AlertTriangle, CheckCircle, Info } from 'lucide-react';

interface ExecutiveRiskDialProps {
  onDrilldown?: (pillar: string) => void;
}

export const ExecutiveRiskDial: React.FC<ExecutiveRiskDialProps> = ({ onDrilldown }) => {
  const { findings, anomalies, correctiveActions, contractorBills, costToCompletes } = useAudit();
  const [selectedPillar, setSelectedPillar] = useState<string | null>(null);

  // Compute dynamic composite risk score (0-100)
  const criticalCount = findings.filter(f => f.riskRating === 'CRITICAL').length;
  const highCount = findings.filter(f => f.riskRating === 'HIGH').length;
  const overdueCount = correctiveActions.filter(a => a.status === 'OVERDUE').length;
  const anomalyCount = anomalies.filter(a => a.status === 'UNDER_AUDIT_INVESTIGATION').length;

  // Composite algorithm: base 40 + weighted components capped at 96
  const computedScore = Math.min(
    96,
    Math.round(35 + criticalCount * 8 + highCount * 4 + overdueCount * 5 + anomalyCount * 3)
  );

  // Convert score (0 - 100) to degrees (-90deg to +90deg)
  const needleAngle = -90 + (computedScore / 100) * 180;

  const pillars = [
    {
      id: 'FINANCIAL',
      title: 'Financial Exposure & Leakage',
      score: 74,
      trend: '+6.2%',
      color: 'var(--risk-critical)',
      status: 'HIGH ALERT',
      detail: '₹89.75 L total exposure identified across sales discounts & duplicate AP.'
    },
    {
      id: 'RERA',
      title: 'MahaRERA & Escrow Compliance',
      score: 82,
      trend: 'Compliant',
      color: 'var(--status-pass)',
      status: 'CONTROLLED',
      detail: 'Sec 4(2)(l)(D) 70% bank sweep 100% active; Form 3 audit in progress.'
    },
    {
      id: 'RACM',
      title: 'Operational Internal Controls',
      score: 58,
      trend: '-3.1%',
      color: 'var(--risk-medium)',
      status: 'MODERATE',
      detail: '4 of 42 tested key controls showed operating deficiencies during fieldwork.'
    },
    {
      id: 'CAPEX',
      title: 'EPC & Cost-To-Complete Risk',
      score: 69,
      trend: '+8.4%',
      color: 'var(--risk-high)',
      status: 'ATTENTION',
      detail: '₹4.32 Cr projected CTC variance across 34 Park Estate & Nostalgia.'
    }
  ];

  return (
    <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
              ICAI & IIA Standards
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              Real-Time Composite Index
            </span>
          </div>
          <h3 style={{ fontSize: '1.15rem', margin: 0 }}>Enterprise Audit & Risk Dial</h3>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
            Multi-factor weighted governance barometer across 11 Chandak departments
          </p>
        </div>

        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 12px',
          background: 'color-mix(in srgb, var(--risk-critical) 12%, transparent)',
          border: '1px solid color-mix(in srgb, var(--risk-critical) 30%, transparent)',
          borderRadius: 'var(--radius-full)'
        }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--risk-critical)' }} className="pulse-glow-critical" />
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--risk-critical)' }}>
            Moderate-High Risk ({computedScore}/100)
          </span>
        </div>
      </div>

      {/* Main SVG Gauge Graphic */}
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        padding: '10px 0 0'
      }}>
        <svg viewBox="0 0 320 180" style={{ width: '100%', maxWidth: 330, overflow: 'visible' }}>
          <defs>
            {/* Gauge Gradient */}
            <linearGradient id="gaugeArcGradient" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--status-pass)" />
              <stop offset="35%" stopColor="var(--accent-teal)" />
              <stop offset="55%" stopColor="var(--risk-medium)" />
              <stop offset="75%" stopColor="var(--risk-high)" />
              <stop offset="100%" stopColor="var(--risk-critical)" />
            </linearGradient>

            {/* Needle Glow */}
            <filter id="needleGlow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="0" stdDeviation="3" floodColor="var(--accent-cyan)" floodOpacity="0.8" />
            </filter>
            <filter id="centerGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feDropShadow dx="0" dy="0" stdDeviation="6" floodColor="var(--accent-cyan)" floodOpacity="0.6" />
            </filter>
          </defs>

          {/* Background Track Arc */}
          <path
            d="M 30 160 A 130 130 0 0 1 290 160"
            fill="none"
            stroke="color-mix(in srgb, var(--accent-cyan) 10%, transparent)"
            strokeWidth="20"
            strokeLinecap="round"
          />

          {/* Colored Meter Track Arc */}
          <path
            d="M 30 160 A 130 130 0 0 1 290 160"
            fill="none"
            stroke="url(#gaugeArcGradient)"
            strokeWidth="20"
            strokeLinecap="round"
            strokeDasharray="408"
            strokeDashoffset="0"
          />

          {/* Scale Tick Marks */}
          {[0, 25, 50, 75, 100].map((tick, i) => {
            const angle = -180 + (tick / 100) * 180;
            const rad = (angle * Math.PI) / 180;
            const r1 = 145;
            const r2 = 153;
            const cx = 160;
            const cy = 160;
            const x1 = cx + r1 * Math.cos(rad);
            const y1 = cy + r1 * Math.sin(rad);
            const x2 = cx + r2 * Math.cos(rad);
            const y2 = cy + r2 * Math.sin(rad);

            const tx = cx + 165 * Math.cos(rad);
            const ty = cy + 165 * Math.sin(rad) + 4;

            return (
              <g key={tick}>
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--chart-grid-stroke)" strokeWidth="2" />
                <text
                  x={tx}
                  y={ty}
                  fill="var(--text-muted)"
                  fontSize="9"
                  fontFamily="var(--font-mono)"
                  fontWeight="600"
                  textAnchor="middle"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* High-Precision Needle with Smooth Transition */}
          <g
            transform={`translate(160, 160) rotate(${needleAngle})`}
            style={{
              transition: 'transform 1.2s cubic-bezier(0.34, 1.56, 0.64, 1)'
            }}
          >
            {/* Needle Body */}
            <polygon
              points="0,-128 4,-12 4,14 -4,14 -4,-12"
              fill="var(--accent-cyan)"
              filter="url(#needleGlow)"
            />
            {/* Needle Tip Red Accent */}
            <circle cx="0" cy="-125" r="3" fill="var(--risk-critical)" />
            {/* Center Pivot Hub */}
            <circle cx="0" cy="0" r="14" fill="var(--brand-navy)" stroke="var(--accent-cyan)" strokeWidth="3" filter="url(#centerGlow)" />
            <circle cx="0" cy="0" r="6" fill="var(--accent-cyan)" />
          </g>

          {/* Zone Labels */}
          <text x="50" y="148" fill="var(--status-pass)" fontSize="9" fontWeight="700">OPTIMAL</text>
          <text x="140" y="80" fill="var(--risk-medium)" fontSize="9" fontWeight="700">ELEVATED</text>
          <text x="240" y="148" fill="var(--risk-critical)" fontSize="9" fontWeight="700">CRITICAL</text>
        </svg>

        {/* Center Score Readout */}
        <div style={{
          textAlign: 'center',
          marginTop: -20,
          marginBottom: 16
        }}>
          <div style={{
            fontSize: '2.5rem',
            fontWeight: 800,
            fontFamily: 'var(--font-heading)',
            lineHeight: 1,
            color: 'var(--text-primary)',
            letterSpacing: '-0.03em'
          }}>
            {computedScore}
            <span style={{ fontSize: '1.1rem', color: 'var(--text-muted)', fontWeight: 500 }}>/100</span>
          </div>
          <div style={{
            fontSize: '0.725rem',
            color: 'var(--accent-gold)',
            fontWeight: 600,
            marginTop: 4,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4
          }}>
            <TrendingUp size={13} /> +3.8% risk index velocity vs Q1 audit cycle
          </div>
        </div>
      </div>

      {/* 4 Interactive Risk Sub-Pillars */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(2, 1fr)',
        gap: 10,
        marginTop: 'auto'
      }}>
        {pillars.map(pillar => {
          const isSelected = selectedPillar === pillar.id;
          return (
            <div
              key={pillar.id}
              onClick={() => {
                setSelectedPillar(isSelected ? null : pillar.id);
                if (onDrilldown) onDrilldown(pillar.id);
              }}
              style={{
                background: isSelected ? 'color-mix(in srgb, var(--accent-gold) 12%, transparent)' : 'color-mix(in srgb, var(--text-primary) 3%, transparent)',
                border: isSelected ? '1px solid var(--accent-gold)' : '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                padding: '10px 12px',
                cursor: 'pointer',
                transition: 'all var(--transition-fast)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <span style={{ fontSize: '0.725rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {pillar.title}
                </span>
                <span style={{
                  fontSize: '0.675rem',
                  fontWeight: 700,
                  color: pillar.color
                }}>
                  {pillar.score}/100
                </span>
              </div>

              {/* Progress mini bar */}
              <div style={{ width: '100%', height: 4, background: 'color-mix(in srgb, var(--text-primary) 6%, transparent)', borderRadius: 2, overflow: 'hidden', marginBottom: 6 }}>
                <div
                  style={{
                    width: `${pillar.score}%`,
                    height: '100%',
                    background: pillar.color,
                    borderRadius: 2
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.65rem', color: 'var(--text-muted)' }}>
                <span>Status: <strong style={{ color: pillar.color }}>{pillar.status}</strong></span>
                <span>{pillar.trend}</span>
              </div>

              {isSelected && (
                <div style={{
                  marginTop: 6,
                  paddingTop: 6,
                  borderTop: '1px dashed var(--border-subtle)',
                  fontSize: '0.65rem',
                  color: 'var(--accent-gold)'
                }}>
                  {pillar.detail}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
