import React, { useState } from 'react';
import { Calendar, TrendingUp, CheckCircle, AlertTriangle, Layers } from 'lucide-react';

interface MonthlyData {
  month: string;
  plannedAudits: number;
  completedAudits: number;
  findingsRaised: number;
  findingsRemediated: number;
  mandaysUtilized: number;
}

export const AuditVelocityChart: React.FC = () => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [metricFilter, setMetricFilter] = useState<'ALL' | 'AUDITS' | 'FINDINGS'>('ALL');

  const data: MonthlyData[] = [
    { month: 'Apr', plannedAudits: 1, completedAudits: 1, findingsRaised: 3, findingsRemediated: 1, mandaysUtilized: 26 },
    { month: 'May', plannedAudits: 2, completedAudits: 2, findingsRaised: 4, findingsRemediated: 3, mandaysUtilized: 38 },
    { month: 'Jun', plannedAudits: 1, completedAudits: 1, findingsRaised: 2, findingsRemediated: 4, mandaysUtilized: 22 },
    { month: 'Jul', plannedAudits: 2, completedAudits: 2, findingsRaised: 5, findingsRemediated: 4, mandaysUtilized: 44 },
    { month: 'Aug', plannedAudits: 2, completedAudits: 2, findingsRaised: 3, findingsRemediated: 4, mandaysUtilized: 40 },
    { month: 'Sep', plannedAudits: 2, completedAudits: 1, findingsRaised: 6, findingsRemediated: 3, mandaysUtilized: 35 },
    { month: 'Oct', plannedAudits: 2, completedAudits: 0, findingsRaised: 0, findingsRemediated: 0, mandaysUtilized: 0 },
    { month: 'Nov', plannedAudits: 1, completedAudits: 0, findingsRaised: 0, findingsRemediated: 0, mandaysUtilized: 0 },
    { month: 'Dec', plannedAudits: 2, completedAudits: 0, findingsRaised: 0, findingsRemediated: 0, mandaysUtilized: 0 },
    { month: 'Jan', plannedAudits: 2, completedAudits: 0, findingsRaised: 0, findingsRemediated: 0, mandaysUtilized: 0 },
    { month: 'Feb', plannedAudits: 1, completedAudits: 0, findingsRaised: 0, findingsRemediated: 0, mandaysUtilized: 0 },
    { month: 'Mar', plannedAudits: 1, completedAudits: 0, findingsRaised: 0, findingsRemediated: 0, mandaysUtilized: 0 },
  ];

  // SVG dimensions
  const svgWidth = 620;
  const svgHeight = 220;
  const paddingLeft = 40;
  const paddingRight = 20;
  const paddingTop = 25;
  const paddingBottom = 35;

  const chartWidth = svgWidth - paddingLeft - paddingRight;
  const chartHeight = svgHeight - paddingTop - paddingBottom;

  const maxVal = 7;
  const stepX = chartWidth / (data.length - 1);

  // Points for Findings Raised line
  const raisedPoints = data.map((d, i) => {
    const x = paddingLeft + i * stepX;
    const y = paddingTop + chartHeight - (d.findingsRaised / maxVal) * chartHeight;
    return `${x},${y}`;
  }).join(' ');

  // Points for Findings Remediated line
  const remediatedPoints = data.map((d, i) => {
    const x = paddingLeft + i * stepX;
    const y = paddingTop + chartHeight - (d.findingsRemediated / maxVal) * chartHeight;
    return `${x},${y}`;
  }).join(' ');

  const hoveredData = hoveredIndex !== null ? data[hoveredIndex] : null;

  return (
    <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
              Execution Velocity
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              FY 2026-27 Monthly Cadence
            </span>
          </div>
          <h3 style={{ fontSize: '1.15rem', margin: 0 }}>Planned vs Completed & Finding Burn-Down</h3>
        </div>

        {/* View Toggle */}
        <div style={{ display: 'flex', gap: 4, background: 'color-mix(in srgb, var(--text-primary) 5%, transparent)', padding: 3, borderRadius: 'var(--radius-sm)' }}>
          <button
            onClick={() => setMetricFilter('ALL')}
            style={{
              padding: '4px 10px',
              fontSize: '0.7rem',
              fontWeight: 600,
              background: metricFilter === 'ALL' ? 'var(--accent-gold)' : 'transparent',
              color: metricFilter === 'ALL' ? 'var(--brand-navy-dark)' : 'var(--text-secondary)',
              border: 'none',
              borderRadius: 4,
              cursor: 'pointer'
            }}
          >
            All
          </button>
          <button
            onClick={() => setMetricFilter('AUDITS')}
            style={{
              padding: '4px 10px',
              fontSize: '0.7rem',
              fontWeight: 600,
              background: metricFilter === 'AUDITS' ? 'var(--accent-gold)' : 'transparent',
              color: metricFilter === 'AUDITS' ? 'var(--brand-navy-dark)' : 'var(--text-secondary)',
              border: 'none',
              borderRadius: 4,
              cursor: 'pointer'
            }}
          >
            Audits
          </button>
          <button
            onClick={() => setMetricFilter('FINDINGS')}
            style={{
              padding: '4px 10px',
              fontSize: '0.7rem',
              fontWeight: 600,
              background: metricFilter === 'FINDINGS' ? 'var(--accent-gold)' : 'transparent',
              color: metricFilter === 'FINDINGS' ? 'var(--brand-navy-dark)' : 'var(--text-secondary)',
              border: 'none',
              borderRadius: 4,
              cursor: 'pointer'
            }}
          >
            Findings
          </button>
        </div>
      </div>

      {/* Interactive SVG Chart */}
      <div style={{ position: 'relative', width: '100%', overflow: 'hidden' }}>
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          style={{ width: '100%', height: 'auto', overflow: 'visible' }}
          onMouseLeave={() => setHoveredIndex(null)}
        >
          <defs>
            {/* Gradients */}
            <linearGradient id="barPlannedGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="color-mix(in srgb, var(--accent-gold) 45%, transparent)" />
              <stop offset="100%" stopColor="color-mix(in srgb, var(--accent-gold) 10%, transparent)" />
            </linearGradient>
            <linearGradient id="barCompletedGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="var(--accent-gold)" />
              <stop offset="100%" stopColor="var(--risk-medium-text)" />
            </linearGradient>
          </defs>

          {/* Grid lines */}
          {[0, 2, 4, 6].map(tick => {
            const y = paddingTop + chartHeight - (tick / maxVal) * chartHeight;
            return (
              <g key={tick}>
                <line
                  x1={paddingLeft}
                  y1={y}
                  x2={svgWidth - paddingRight}
                  y2={y}
                  stroke="color-mix(in srgb, var(--text-primary) 6%, transparent)"
                  strokeDasharray="4 4"
                />
                <text
                  x={paddingLeft - 10}
                  y={y + 4}
                  fill="var(--text-muted)"
                  fontSize="9"
                  fontFamily="var(--font-mono)"
                  textAnchor="end"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Monthly Bars (Planned vs Completed) */}
          {metricFilter !== 'FINDINGS' && data.map((d, i) => {
            const x = paddingLeft + i * stepX;
            const barW = 12;

            const plannedH = (d.plannedAudits / maxVal) * chartHeight;
            const completedH = (d.completedAudits / maxVal) * chartHeight;

            const plannedY = paddingTop + chartHeight - plannedH;
            const completedY = paddingTop + chartHeight - completedH;

            return (
              <g key={d.month}>
                {/* Planned bar */}
                <rect
                  x={x - barW - 1}
                  y={plannedY}
                  width={barW}
                  height={plannedH}
                  fill="url(#barPlannedGrad)"
                  rx="2"
                />
                {/* Completed bar */}
                <rect
                  x={x + 1}
                  y={completedY}
                  width={barW}
                  height={completedH}
                  fill="url(#barCompletedGrad)"
                  rx="2"
                />
              </g>
            );
          })}

          {/* Lines for Findings */}
          {metricFilter !== 'AUDITS' && (
            <>
              {/* Findings Raised (Coral) */}
              <polyline
                fill="none"
                stroke="var(--risk-critical)"
                strokeWidth="2.5"
                points={raisedPoints}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* Findings Remediated (Emerald) */}
              <polyline
                fill="none"
                stroke="var(--status-pass)"
                strokeWidth="2.5"
                points={remediatedPoints}
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Data points */}
              {data.slice(0, 6).map((d, i) => {
                const x = paddingLeft + i * stepX;
                const yRaised = paddingTop + chartHeight - (d.findingsRaised / maxVal) * chartHeight;
                const yRem = paddingTop + chartHeight - (d.findingsRemediated / maxVal) * chartHeight;

                return (
                  <g key={i}>
                    <circle cx={x} cy={yRaised} r="4" fill="var(--bg-surface)" stroke="var(--risk-critical)" strokeWidth="2" />
                    <circle cx={x} cy={yRem} r="4" fill="var(--bg-surface)" stroke="var(--status-pass)" strokeWidth="2" />
                  </g>
                );
              })}
            </>
          )}

          {/* X Axis Month Labels & Hover Areas */}
          {data.map((d, i) => {
            const x = paddingLeft + i * stepX;
            const isHovered = hoveredIndex === i;

            return (
              <g
                key={d.month}
                onMouseEnter={() => setHoveredIndex(i)}
                style={{ cursor: 'pointer' }}
              >
                {/* Transparent hover capture rect */}
                <rect
                  x={x - stepX / 2}
                  y={paddingTop}
                  width={stepX}
                  height={chartHeight + 30}
                  fill={isHovered ? 'color-mix(in srgb, var(--text-primary) 5%, transparent)' : 'transparent'}
                />

                {isHovered && (
                  <line
                    x1={x}
                    y1={paddingTop}
                    x2={x}
                    y2={paddingTop + chartHeight}
                    stroke="var(--accent-gold)"
                    strokeWidth="1.5"
                    strokeDasharray="2 2"
                  />
                )}

                <text
                  x={x}
                  y={paddingTop + chartHeight + 20}
                  fill={isHovered ? 'var(--accent-gold)' : 'var(--text-muted)'}
                  fontSize="10"
                  fontFamily="var(--font-mono)"
                  fontWeight={isHovered ? '700' : '500'}
                  textAnchor="middle"
                >
                  {d.month}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Hover Tooltip */}
        {hoveredData && (
          <div
            className="chart-tooltip"
            style={{
              left: `${((paddingLeft + (hoveredIndex ?? 0) * stepX) / svgWidth) * 100}%`,
              top: 50
            }}
          >
            <div style={{ fontWeight: 700, color: 'var(--accent-gold)', marginBottom: 4 }}>
              {hoveredData.month} 2026 Audit Telemetry
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <span style={{ color: 'var(--text-muted)' }}>Planned / Completed:</span>
                <strong>{hoveredData.plannedAudits} / {hoveredData.completedAudits} audits</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <span style={{ color: 'var(--risk-critical)' }}>Findings Raised:</span>
                <strong style={{ color: 'var(--risk-critical)' }}>+{hoveredData.findingsRaised}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <span style={{ color: 'var(--status-pass)' }}>Findings Resolved:</span>
                <strong style={{ color: 'var(--status-pass)' }}>{hoveredData.findingsRemediated}</strong>
              </div>
              {hoveredData.mandaysUtilized > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginTop: 2, paddingTop: 2, borderTop: '1px dashed var(--border-subtle)' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Auditor Mandays:</span>
                  <strong>{hoveredData.mandaysUtilized} days</strong>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Legend */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 24,
        marginTop: 'auto',
        paddingTop: 10,
        borderTop: '1px solid color-mix(in srgb, var(--text-primary) 5%, transparent)',
        fontSize: '0.725rem'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 12, height: 8, background: 'color-mix(in srgb, var(--accent-gold) 45%, transparent)', borderRadius: 2 }} />
          <span style={{ color: 'var(--text-secondary)' }}>Planned Audits</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 12, height: 8, background: 'var(--accent-gold)', borderRadius: 2 }} />
          <span style={{ color: 'var(--text-secondary)' }}>Completed Audits</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 12, height: 3, background: 'var(--risk-critical)' }} />
          <span style={{ color: 'var(--text-secondary)' }}>Findings Identified</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 12, height: 3, background: 'var(--status-pass)' }} />
          <span style={{ color: 'var(--text-secondary)' }}>Remediated Actions</span>
        </div>
      </div>
    </div>
  );
};
