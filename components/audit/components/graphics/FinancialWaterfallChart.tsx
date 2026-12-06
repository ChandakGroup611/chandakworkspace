import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import {
  TrendingDown,
  TrendingUp,
  ShieldCheck,
  Coins,
  ArrowRight,
  AlertTriangle,
  Receipt,
  FileCheck2,
  SlidersHorizontal,
  Info
} from 'lucide-react';

interface WaterfallStep {
  id: string;
  name: string;
  type: 'BASE' | 'LEAKAGE' | 'RECOVERY' | 'NET';
  amountLakhs: number;
  deltaLakhs: number;
  color: string;
  category: string;
  notes: string;
  department: string;
}

export const FinancialWaterfallChart: React.FC = () => {
  const { contractorBills, findings, anomalies, setActiveTab } = useAudit();
  const [hoveredStep, setHoveredStep] = useState<WaterfallStep | null>(null);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('ALL');

  const totalBillsINR = contractorBills.reduce((s, b) => s + (b.grossAmountINR || 0), 0);
  const totalDebits = contractorBills.reduce((s, b) => s + (b.debitNoteIssuedINR || 0), 0);
  const baseSpendLakhs = totalBillsINR > 0 ? totalBillsINR / 100000 : 0;
  
  const rawSteps: WaterfallStep[] = [];
  if (baseSpendLakhs > 0) {
    rawSteps.push({
      id: 'GROSS_SPEND',
      name: 'Audited Gross Spend',
      type: 'BASE',
      amountLakhs: baseSpendLakhs,
      deltaLakhs: baseSpendLakhs,
      color: 'var(--status-info)',
      category: 'BASE_POPULATION',
      notes: 'Total audited population spend across active engagements.',
      department: 'Enterprise Scope'
    });
  }
  
  findings.forEach(f => {
    if (f.financialExposureINR && f.financialExposureINR > 0) {
      rawSteps.push({
        id: f.id,
        name: f.title,
        type: 'LEAKAGE',
        amountLakhs: Math.max(0, baseSpendLakhs - (f.financialExposureINR / 100000)),
        deltaLakhs: -(f.financialExposureINR / 100000),
        color: f.riskRating === 'CRITICAL' ? 'var(--risk-critical)' : 'var(--risk-critical)',
        category: f.departmentId,
        notes: f.condition || f.title,
        department: f.departmentId
      });
    }
  });

  if (totalDebits > 0) {
    rawSteps.push({
      id: 'AUDIT_RECOVERY',
      name: 'Audit Debit Recoveries',
      type: 'RECOVERY',
      amountLakhs: totalDebits / 100000,
      deltaLakhs: totalDebits / 100000,
      color: 'var(--status-pass)',
      category: 'AUDIT_RECOVERY',
      notes: 'Debit notes executed against contractor bills.',
      department: 'Internal Audit'
    });
  }

  const totalIdentifiedLeakage = Math.abs(
    rawSteps
      .filter(s => s.type === 'LEAKAGE')
      .reduce((sum, s) => sum + s.deltaLakhs, 0)
  );

  const totalRecoveredAndProtected = rawSteps
    .filter(s => s.type === 'RECOVERY')
    .reduce((sum, s) => sum + s.deltaLakhs, 0);

  const recoveryEfficiency = Math.round((totalRecoveredAndProtected / totalIdentifiedLeakage) * 100);

  // SVG Chart Geometry
  const chartHeight = 260;
  const chartWidth = 780;
  const paddingLeft = 40;
  const paddingRight = 30;
  const paddingTop = 30;
  const paddingBottom = 60;

  const usableWidth = chartWidth - paddingLeft - paddingRight;
  const usableHeight = chartHeight - paddingTop - paddingBottom;
  const colWidth = usableWidth / rawSteps.length;
  const barWidth = colWidth * 0.68;

  // Scale: Baseline from 4650 to 4900 Lakhs
  const minVal = 4680;
  const maxVal = 4900;
  const getY = (val: number) => {
    const ratio = (val - minVal) / (maxVal - minVal);
    return paddingTop + usableHeight - ratio * usableHeight;
  };

  return (
    <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
              <Coins size={12} /> Value Protection Waterfall
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              Gross Spend ➔ Leakage Discovery ➔ Audit Recovery ➔ Protected Liquidity
            </span>
          </div>
          <h3 style={{ fontSize: '1.25rem', margin: 0 }}>Financial Audit Leakage & Recovery Waterfall</h3>
          <p style={{ fontSize: '0.775rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
            Interactive quantification of detected overbillings, tariff overrides, duplicate AP, and verified audit recoveries
          </p>
        </div>

        {/* High-Impact Stat Badges */}
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <div style={{
            background: 'color-mix(in srgb, var(--risk-critical) 12%, transparent)',
            border: '1px solid color-mix(in srgb, var(--risk-critical) 30%, transparent)',
            borderRadius: 'var(--radius-sm)',
            padding: '6px 12px',
            textAlign: 'right'
          }}>
            <div style={{ fontSize: '0.675rem', color: 'var(--risk-critical)', fontWeight: 600 }}>Identified Leakage</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--risk-critical)' }}>
              ₹{totalIdentifiedLeakage.toFixed(2)} L
            </div>
          </div>

          <div style={{
            background: 'color-mix(in srgb, var(--status-pass) 12%, transparent)',
            border: '1px solid color-mix(in srgb, var(--status-pass) 30%, transparent)',
            borderRadius: 'var(--radius-sm)',
            padding: '6px 12px',
            textAlign: 'right'
          }}>
            <div style={{ fontSize: '0.675rem', color: 'var(--status-pass)', fontWeight: 600 }}>Secured Recoveries</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--status-pass)' }}>
              ₹{totalRecoveredAndProtected.toFixed(2)} L
            </div>
          </div>

          <div style={{
            background: 'color-mix(in srgb, var(--accent-gold) 12%, transparent)',
            border: '1px solid var(--accent-gold)',
            borderRadius: 'var(--radius-sm)',
            padding: '6px 12px',
            textAlign: 'right'
          }}>
            <div style={{ fontSize: '0.675rem', color: 'var(--accent-gold)', fontWeight: 600 }}>Recovery Efficiency</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--accent-gold)' }}>
              {recoveryEfficiency}%
            </div>
          </div>
        </div>
      </div>

      {/* SVG Interactive Waterfall Visualizer */}
      <div style={{ position: 'relative', width: '100%', overflowX: 'auto' }}>
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          style={{ width: '100%', minWidth: 680, height: 'auto', overflow: 'visible' }}
        >
          <defs>
            {/* Subtle Grid Lines */}
            <linearGradient id="barGlow" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent-gold)" stopOpacity="0.8" />
              <stop offset="100%" stopColor="var(--accent-gold)" stopOpacity="0.3" />
            </linearGradient>
          </defs>

          {/* Horizontal Grid lines */}
          {[4700, 4750, 4800, 4850, 4900].map(val => {
            const y = getY(val);
            return (
              <g key={val}>
                <line
                  x1={paddingLeft}
                  y1={y}
                  x2={chartWidth - paddingRight}
                  y2={y}
                  stroke="color-mix(in srgb, var(--text-primary) 7%, transparent)"
                  strokeDasharray="4 4"
                />
                <text
                  x={paddingLeft - 8}
                  y={y + 3}
                  fill="var(--text-muted)"
                  fontSize="8"
                  fontFamily="var(--font-mono)"
                  textAnchor="end"
                >
                  ₹{val}L
                </text>
              </g>
            );
          })}

          {/* Waterfall Columns */}
          {rawSteps.map((step, idx) => {
            const x = paddingLeft + idx * colWidth + (colWidth - barWidth) / 2;
            
            let yTop = 0;
            let yBottom = 0;

            if (step.type === 'BASE' || step.type === 'NET') {
              yTop = getY(step.amountLakhs);
              yBottom = getY(minVal);
            } else if (step.type === 'LEAKAGE') {
              const prevVal = rawSteps[idx - 1].amountLakhs;
              yTop = getY(prevVal);
              yBottom = getY(step.amountLakhs);
            } else if (step.type === 'RECOVERY') {
              const prevVal = rawSteps[idx - 1].amountLakhs;
              yTop = getY(step.amountLakhs);
              yBottom = getY(prevVal);
            }

            const barHeight = Math.max(4, Math.abs(yBottom - yTop));
            const rectY = Math.min(yTop, yBottom);
            const isHovered = hoveredStep?.id === step.id;

            return (
              <g
                key={step.id}
                onMouseEnter={() => setHoveredStep(step)}
                onMouseLeave={() => setHoveredStep(null)}
                style={{ cursor: 'pointer', transition: 'all 0.2s ease' }}
              >
                {/* Connecting Dotted Bridge to Next Bar */}
                {idx < rawSteps.length - 1 && (
                  <line
                    x1={x + barWidth}
                    y1={getY(step.amountLakhs)}
                    x2={x + colWidth + (colWidth - barWidth) / 2}
                    y2={getY(step.amountLakhs)}
                    stroke="color-mix(in srgb, var(--text-primary) 20%, transparent)"
                    strokeDasharray="2 2"
                  />
                )}

                {/* Column Rectangle */}
                <rect
                  x={x}
                  y={rectY}
                  width={barWidth}
                  height={barHeight}
                  rx={4}
                  fill={step.color}
                  opacity={isHovered ? 1 : 0.85}
                  stroke={isHovered ? 'var(--text-on-accent)' : 'color-mix(in srgb, var(--text-primary) 15%, transparent)'}
                  strokeWidth={isHovered ? 2 : 1}
                />

                {/* Value Label above/inside bar */}
                <text
                  x={x + barWidth / 2}
                  y={rectY - 6}
                  fill={step.type === 'LEAKAGE' ? 'var(--risk-critical)' : step.type === 'RECOVERY' ? 'var(--status-pass)' : 'var(--text-primary)'}
                  fontSize="8.5"
                  fontFamily="var(--font-mono)"
                  fontWeight="700"
                  textAnchor="middle"
                >
                  {step.type === 'LEAKAGE' ? `-₹${Math.abs(step.deltaLakhs).toFixed(1)}L` :
                   step.type === 'RECOVERY' ? `+₹${step.deltaLakhs.toFixed(1)}L` :
                   `₹${(step.amountLakhs).toFixed(0)}L`}
                </text>

                {/* Bottom X-Axis Label */}
                <text
                  x={x + barWidth / 2}
                  y={chartHeight - paddingBottom + 16}
                  fill={isHovered ? 'var(--accent-gold)' : 'var(--text-secondary)'}
                  fontSize="7.5"
                  fontWeight={isHovered ? '700' : '500'}
                  textAnchor="middle"
                  transform={`rotate(-25, ${x + barWidth / 2}, ${chartHeight - paddingBottom + 16})`}
                >
                  {step.name.length > 16 ? step.name.slice(0, 14) + '…' : step.name}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Interactive Drilldown Card for Hovered Step */}
      <div style={{
        background: hoveredStep ? 'color-mix(in srgb, var(--accent-gold) 8%, transparent)' : 'color-mix(in srgb, var(--text-primary) 2%, transparent)',
        border: hoveredStep ? '1px solid var(--accent-gold)' : '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-sm)',
        padding: '12px 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        transition: 'all var(--transition-fast)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{
            width: 32,
            height: 32,
            borderRadius: 8,
            background: hoveredStep ? hoveredStep.color : 'var(--bg-surface-elevated)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--brand-navy-dark)'
          }}>
            {hoveredStep?.type === 'LEAKAGE' ? <TrendingDown size={18} color="var(--text-on-accent)" /> :
             hoveredStep?.type === 'RECOVERY' ? <ShieldCheck size={18} color="var(--text-on-accent)" /> :
             <Coins size={18} color={hoveredStep ? 'var(--brand-navy-dark)' : 'var(--accent-gold)'} />}
          </div>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {hoveredStep ? hoveredStep.name : 'Hover over any waterfall column for senior CA audit breakdown'}
              </span>
              {hoveredStep && (
                <span className="badge" style={{
                  background: hoveredStep.type === 'LEAKAGE' ? 'var(--risk-critical-subtle)' : 'var(--status-pass-subtle)',
                  color: hoveredStep.type === 'LEAKAGE' ? 'var(--risk-critical)' : 'var(--status-pass)',
                  fontSize: '0.65rem'
                }}>
                  {hoveredStep.department}
                </span>
              )}
            </div>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
              {hoveredStep ? hoveredStep.notes : 'Visualizes net cash protection generated through pre-payment disallowances, joint measurement clawbacks, and credit notes.'}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => setActiveTab('FINDINGS_MANAGER')}
            style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 4 }}
          >
            <span>View Related Findings</span>
            <ArrowRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
};
