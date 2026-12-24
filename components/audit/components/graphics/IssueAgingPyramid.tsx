import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import {
  Clock,
  AlertTriangle,
  AlertOctagon,
  CheckCircle2,
  Calendar,
  ArrowRight,
  TrendingDown,
  Layers,
  Sparkles,
  ChevronRight
} from 'lucide-react';

interface AgingTier {
  id: string;
  label: string;
  daysRange: string;
  count: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  exposureINR: number;
  color: string;
  status: 'CURRENT' | 'ATTENTION' | 'CRITICAL_AGING' | 'BOARD_ESCALATION';
  slaBreachSummary: string;
  actionItems: string[];
}

export const IssueAgingPyramid: React.FC = () => {
  const { findings, correctiveActions, setActiveTab } = useAudit();
  const [selectedTierId, setSelectedTierId] = useState<string>('TIER_0_30');

  const openFindings = findings.filter(f => f.findingStatus !== 'FINALIZED');

  const tiers: AgingTier[] = [
    {
      id: 'TIER_0_30',
      label: 'Fresh Discoveries (< 30 Days)',
      daysRange: '0 - 30 Days',
      count: openFindings.length,
      criticalCount: openFindings.filter(f => f.riskRating === 'CRITICAL').length,
      highCount: openFindings.filter(f => f.riskRating === 'HIGH').length,
      mediumCount: openFindings.filter(f => f.riskRating === 'MEDIUM').length,
      exposureINR: openFindings.reduce((sum, f) => sum + (f.financialExposureINR || 0), 0),
      color: 'var(--status-pass)',
      status: 'CURRENT',
      slaBreachSummary: 'Within standard 30-day initial management response window.',
      actionItems: openFindings.map(f => `${f.id}: ${f.title}`)
    },
    {
      id: 'TIER_31_60',
      label: 'Open Fieldwork Issues (31 - 60 Days)',
      daysRange: '31 - 60 Days',
      count: 0,
      criticalCount: 0,
      highCount: 0,
      mediumCount: 0,
      exposureINR: 0,
      color: 'var(--risk-medium)',
      status: 'ATTENTION',
      slaBreachSummary: 'Management draft response received; awaiting evidence validation.',
      actionItems: []
    },
    {
      id: 'TIER_61_90',
      label: 'Remediation Lag (61 - 90 Days)',
      daysRange: '61 - 90 Days',
      count: 0,
      criticalCount: 0,
      highCount: 0,
      mediumCount: 0,
      exposureINR: 0,
      color: 'var(--risk-high)',
      status: 'CRITICAL_AGING',
      slaBreachSummary: 'Target implementation date passed; escalation served.',
      actionItems: []
    },
    {
      id: 'TIER_90_PLUS',
      label: 'Severe Overdue (> 90 Days Escalated)',
      daysRange: '> 90 Days (Overdue)',
      count: 0,
      criticalCount: 0,
      highCount: 0,
      mediumCount: 0,
      exposureINR: 0,
      color: 'var(--risk-critical)',
      status: 'BOARD_ESCALATION',
      slaBreachSummary: 'Overdue > 90 days. Mandatory submission to Board Audit Committee.',
      actionItems: []
    }
  ];

  const selectedTier = tiers.find(t => t.id === selectedTierId) || tiers[0];
  const totalOpenFindings = tiers.reduce((s, t) => s + t.count, 0);
  const totalExposureINR = tiers.reduce((s, t) => s + t.exposureINR, 0);
  const totalOverdueCount = tiers[2].count + tiers[3].count;

  return (
    <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
              <Clock size={12} /> Resolution Velocity
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              Audit Findings Aging & Remediation Bottleneck Funnel
            </span>
          </div>
          <h3 style={{ fontSize: '1.25rem', margin: 0 }}>Audit Issue Aging Pyramid & Escalation Funnel</h3>
          <p style={{ fontSize: '0.775rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
            Tracks open internal audit observations by aging buckets, statutory SLA breaches, and Board-level escalations
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <div style={{
            background: 'color-mix(in srgb, var(--risk-critical) 12%, transparent)',
            border: '1px solid color-mix(in srgb, var(--risk-critical) 30%, transparent)',
            borderRadius: 'var(--radius-sm)',
            padding: '6px 12px',
            textAlign: 'right'
          }}>
            <div style={{ fontSize: '0.675rem', color: 'var(--risk-critical)', fontWeight: 600 }}>Overdue &gt; 60 Days</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--risk-critical)' }}>
              {totalOverdueCount} Findings (₹{(tiers[2].exposureINR + tiers[3].exposureINR) / 100000} L)
            </div>
          </div>
        </div>
      </div>

      {/* 2-Column Grid: Graphic Pyramid SVG + Interactive Tier Inspector */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1fr', gap: 20, alignItems: 'center' }}>
        {/* SVG Graphic Funnel / Pyramid */}
        <div style={{ position: 'relative', display: 'flex', justifyContent: 'center', padding: '10px 0' }}>
          <svg viewBox="0 0 360 260" style={{ width: '100%', maxWidth: 380, overflow: 'visible' }}>
            <defs>
              <filter id="tierGlow" x="-20%" y="-20%" width="140%" height="140%">
                <feDropShadow dx="0" dy="0" stdDeviation="4" floodColor="var(--accent-gold)" floodOpacity="0.4" />
              </filter>
            </defs>

            {/* Inverted Funnel / Tier Layers */}
            {[
              // Tier 4: >90 Days (Apex / Top critical layer)
              {
                id: 'TIER_90_PLUS',
                path: 'M 100 20 L 260 20 L 245 70 L 115 70 Z',
                label: '> 90 Days',
                color: 'var(--risk-critical)',
                tier: tiers[3]
              },
              // Tier 3: 61-90 Days
              {
                id: 'TIER_61_90',
                path: 'M 115 76 L 245 76 L 230 126 L 130 126 Z',
                label: '61 - 90 Days',
                color: 'var(--risk-high)',
                tier: tiers[2]
              },
              // Tier 2: 31-60 Days
              {
                id: 'TIER_31_60',
                path: 'M 130 132 L 230 132 L 210 182 L 150 182 Z',
                label: '31 - 60 Days',
                color: 'var(--risk-medium)',
                tier: tiers[1]
              },
              // Tier 1: 0-30 Days (Base)
              {
                id: 'TIER_0_30',
                path: 'M 150 188 L 210 188 L 195 238 L 165 238 Z',
                label: '< 30 Days',
                color: 'var(--status-pass)',
                tier: tiers[0]
              }
            ].map(layer => {
              const isSelected = selectedTierId === layer.id;
              return (
                <g
                  key={layer.id}
                  onClick={() => setSelectedTierId(layer.id)}
                  style={{ cursor: 'pointer', transition: 'all 0.2s ease' }}
                >
                  <path
                    d={layer.path}
                    fill={layer.color}
                    opacity={isSelected ? 1 : 0.75}
                    stroke={isSelected ? 'var(--text-on-accent)' : 'color-mix(in srgb, var(--text-primary) 20%, transparent)'}
                    strokeWidth={isSelected ? 2.5 : 1}
                    filter={isSelected ? 'url(#tierGlow)' : 'none'}
                  />

                  {/* Centered Tier Text */}
                  <text
                    x="180"
                    y={layer.id === 'TIER_90_PLUS' ? 42 : layer.id === 'TIER_61_90' ? 98 : layer.id === 'TIER_31_60' ? 154 : 210}
                    fill="var(--text-on-accent)"
                    fontSize="10"
                    fontFamily="var(--font-heading)"
                    fontWeight="800"
                    textAnchor="middle"
                  >
                    {layer.label} • {layer.tier.count} Findings
                  </text>

                  <text
                    x="180"
                    y={layer.id === 'TIER_90_PLUS' ? 56 : layer.id === 'TIER_61_90' ? 112 : layer.id === 'TIER_31_60' ? 168 : 224}
                    fill="color-mix(in srgb, var(--text-on-accent) 85%, transparent)"
                    fontSize="8"
                    fontFamily="var(--font-mono)"
                    fontWeight="600"
                    textAnchor="middle"
                  >
                    ₹{(layer.tier.exposureINR / 100000).toFixed(1)} Lakhs
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Selected Tier Detail Panel */}
        <div style={{
          background: 'var(--bg-surface-elevated)',
          border: '1px solid var(--border-medium)',
          borderRadius: 'var(--radius-md)',
          padding: '16px 18px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 10, height: 10, borderRadius: '50%', background: selectedTier.color }} />
              <h4 style={{ fontSize: '0.95rem', margin: 0, color: 'var(--text-primary)' }}>
                {selectedTier.label}
              </h4>
            </div>
            <span className="badge" style={{
              background: selectedTier.status === 'BOARD_ESCALATION' ? 'var(--risk-critical-subtle)' : 'var(--bg-surface-elevated)',
              color: selectedTier.status === 'BOARD_ESCALATION' ? 'var(--risk-critical)' : 'var(--accent-gold)',
              fontSize: '0.65rem'
            }}>
              {selectedTier.status.replace(/_/g, ' ')}
            </span>
          </div>

          <div style={{ fontSize: '0.775rem', color: 'var(--text-secondary)' }}>
            {selectedTier.slaBreachSummary}
          </div>

          {/* Severity & Exposure Strip */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            <div style={{ background: 'var(--bg-surface-elevated)', padding: '6px 8px', borderRadius: 4, textAlign: 'center' }}>
              <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>Critical Risk</div>
              <div style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--risk-critical)' }}>{selectedTier.criticalCount}</div>
            </div>
            <div style={{ background: 'var(--bg-surface-elevated)', padding: '6px 8px', borderRadius: 4, textAlign: 'center' }}>
              <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>High Risk</div>
              <div style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--risk-high)' }}>{selectedTier.highCount}</div>
            </div>
            <div style={{ background: 'var(--bg-surface-elevated)', padding: '6px 8px', borderRadius: 4, textAlign: 'center' }}>
              <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>Exposure</div>
              <div style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--accent-gold)' }}>₹{(selectedTier.exposureINR / 100000).toFixed(1)}L</div>
            </div>
          </div>

          {/* Action Items List */}
          <div>
            <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 6 }}>
              Key Observations In This Tier:
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {selectedTier.actionItems.map((item, i) => (
                <div key={i} style={{
                  fontSize: '0.75rem',
                  color: 'var(--text-primary)',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 6,
                  background: 'color-mix(in srgb, var(--bg-app) 20%, transparent)',
                  padding: '6px 8px',
                  borderRadius: 4
                }}>
                  <ChevronRight size={13} color="var(--accent-gold)" style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>

          <button
            className="btn btn-primary btn-sm"
            onClick={() => setActiveTab('CORRECTIVE_ACTIONS')}
            style={{ width: '100%', marginTop: 4, fontSize: '0.75rem' }}
          >
            <span>Launch Remediation Tracker</span>
            <ArrowRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
};
