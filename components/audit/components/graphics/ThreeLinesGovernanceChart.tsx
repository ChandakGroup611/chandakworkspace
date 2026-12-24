import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import {
  ShieldCheck,
  ShieldAlert,
  Shield,
  Layers,
  CheckCircle2,
  AlertTriangle,
  Flame,
  HardHat,
  Scale,
  Sparkles,
  ArrowRight
} from 'lucide-react';

interface DefenseLine {
  id: string;
  line: string;
  name: string;
  subTitle: string;
  effectiveness: number; // 0-100%
  color: string;
  borderColor: string;
  bgColor: string;
  controlsCount: number;
  testedCount: number;
  deficienciesCount: number;
  primaryUnits: string[];
  keyControlsTested: string[];
  matureRating: 'OPTIMIZED' | 'MATURE' | 'DEVELOPING' | 'VULNERABLE';
}

export const ThreeLinesGovernanceChart: React.FC = () => {
  const { setActiveTab, controls, findings } = useAudit();
  const [selectedLineId, setSelectedLineId] = useState<string>('LINE_3');

  const lines: DefenseLine[] = [
    {
      id: 'LINE_1',
      line: '1st Line of Defense',
      name: 'Site Operations & Commercial Execution',
      subTitle: 'First-line preventative controls: JMR joint billing, turnstile muster, BBS scrap log',
      effectiveness: controls.length > 0 ? 75 : 0,
      color: 'var(--risk-medium)',
      borderColor: 'color-mix(in srgb, var(--risk-medium) 40%, transparent)',
      bgColor: 'color-mix(in srgb, var(--risk-medium) 8%, transparent)',
      controlsCount: controls.length,
      testedCount: controls.length,
      deficienciesCount: findings.length,
      matureRating: 'DEVELOPING',
      primaryUnits: [
        'Civil Project Site Teams',
        'Procurement & Contracts Desk',
        'Billing Engineers & QS',
        'Sales Booking Desks'
      ],
      keyControlsTested: controls.slice(0, 2).map(c => `${c.code}: ${c.title}`)
    },
    {
      id: 'LINE_2',
      line: '2nd Line of Defense',
      name: 'Risk, QA/QC & Regulatory Compliance',
      subTitle: 'Oversight & policy compliance: MahaRERA 70% escrow, GST ITC reconciliation, HSE & QA cube tests',
      effectiveness: controls.length > 0 ? 85 : 0,
      color: 'var(--risk-low)',
      borderColor: 'color-mix(in srgb, var(--accent-cyan) 40%, transparent)',
      bgColor: 'color-mix(in srgb, var(--accent-cyan) 8%, transparent)',
      controlsCount: controls.length,
      testedCount: controls.length,
      deficienciesCount: findings.filter(f => f.riskRating === 'CRITICAL').length,
      matureRating: 'MATURE',
      primaryUnits: [
        'Finance & Treasury (RERA Escrow)',
        'Central QA/QC Lab & Safety Cells',
        'Legal & Land Title Due Diligence',
        'Direct & Indirect Tax Cell'
      ],
      keyControlsTested: controls.slice(0, 2).map(c => `${c.code}: ${c.title}`)
    },
    {
      id: 'LINE_3',
      line: '3rd Line of Defense',
      name: 'Independent Internal Audit & Board (BAC)',
      subTitle: 'Independent assurance: Continuous AI telemetry, RACM substantive testing, fraud prevention',
      effectiveness: 95,
      color: 'var(--status-pass)',
      borderColor: 'color-mix(in srgb, var(--status-pass) 40%, transparent)',
      bgColor: 'color-mix(in srgb, var(--status-pass) 8%, transparent)',
      controlsCount: controls.length,
      testedCount: controls.length,
      deficienciesCount: 0,
      matureRating: 'OPTIMIZED',
      primaryUnits: [
        'Chief Audit Executive (CAE)',
        'Senior Chartered Accountant Practice',
        'Board Audit Committee (BAC)',
        'Continuous AI Surveillance Engine'
      ],
      keyControlsTested: controls.slice(0, 2).map(c => `${c.code}: ${c.title}`)
    }
  ];

  const selectedLine = lines.find(l => l.id === selectedLineId) || lines[2];

  return (
    <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
              <Layers size={12} /> IIA Governance Model
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              Institute of Internal Auditors (IIA) Three Lines of Defense Topology
            </span>
          </div>
          <h3 style={{ fontSize: '1.25rem', margin: 0 }}>Three Lines of Defense Control Architecture</h3>
          <p style={{ fontSize: '0.775rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
            Comprehensive governance maturity map evaluating front-line operations, risk oversight, and independent audit assurance
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Composite Control Health:</span>
          <span style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--status-pass)' }}>83.3%</span>
        </div>
      </div>

      {/* 3 Horizontal Defense Pillars Graphic */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
        {lines.map(line => {
          const isSelected = selectedLineId === line.id;
          return (
            <div
              key={line.id}
              onClick={() => setSelectedLineId(line.id)}
              style={{
                background: isSelected ? line.bgColor : 'color-mix(in srgb, var(--text-primary) 2%, transparent)',
                border: isSelected ? `2px solid ${line.color}` : `1px solid var(--border-subtle)`,
                borderRadius: 'var(--radius-md)',
                padding: '16px',
                cursor: 'pointer',
                transition: 'all var(--transition-fast)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                position: 'relative',
                overflow: 'hidden'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{
                  fontSize: '0.675rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: line.color
                }}>
                  {line.line}
                </span>
                <span className="badge" style={{
                  background: line.matureRating === 'OPTIMIZED' ? 'var(--status-pass-subtle)' : line.matureRating === 'MATURE' ? 'var(--status-info-subtle)' : 'var(--risk-medium-subtle)',
                  color: line.matureRating === 'OPTIMIZED' ? 'var(--status-pass)' : line.matureRating === 'MATURE' ? 'var(--accent-cyan)' : 'var(--risk-medium)',
                  fontSize: '0.625rem'
                }}>
                  {line.matureRating}
                </span>
              </div>

              <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.2 }}>
                {line.name}
              </div>

              {/* Progress ring / bar */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.725rem', marginBottom: 4 }}>
                  <span style={{ color: 'var(--text-muted)' }}>Operating Effectiveness</span>
                  <strong style={{ color: line.color }}>{line.effectiveness}%</strong>
                </div>
                <div style={{ width: '100%', height: 6, background: 'color-mix(in srgb, var(--text-primary) 8%, transparent)', borderRadius: 3, overflow: 'hidden' }}>
                  <div style={{ width: `${line.effectiveness}%`, height: '100%', background: line.color, borderRadius: 3 }} />
                </div>
              </div>

              {/* Stats Footer */}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.675rem', color: 'var(--text-muted)', borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
                <span>{line.controlsCount} Key Controls</span>
                <span style={{ color: line.deficienciesCount > 0 ? 'var(--risk-critical)' : 'var(--status-pass)' }}>
                  {line.deficienciesCount} Deficiencies
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected Line In-Depth Control Walkthrough Card */}
      <div style={{
        background: 'color-mix(in srgb, var(--text-primary) 3%, transparent)',
        border: '1px solid var(--border-medium)',
        borderRadius: 'var(--radius-md)',
        padding: '16px 20px',
        display: 'flex',
        flexDirection: 'column',
        gap: 12
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{
              width: 36,
              height: 36,
              borderRadius: 8,
              background: selectedLine.bgColor,
              border: `1px solid ${selectedLine.color}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              <ShieldCheck size={20} color={selectedLine.color} />
            </div>
            <div>
              <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {selectedLine.line}: {selectedLine.name}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                {selectedLine.subTitle}
              </div>
            </div>
          </div>

          <button
            className="btn btn-secondary btn-sm"
            onClick={() => setActiveTab('PROCESS_CONTROL_LIBRARY')}
            style={{ fontSize: '0.75rem' }}
          >
            <span>Open Process & Control Library</span>
            <ArrowRight size={13} />
          </button>
        </div>

        {/* 2-Column Units & Tested Controls */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: 16, marginTop: 4 }}>
          <div>
            <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 6 }}>
              Covered Operating Units:
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {selectedLine.primaryUnits.map((u, i) => (
                <span key={i} style={{
                  fontSize: '0.725rem',
                  padding: '3px 8px',
                  borderRadius: 'var(--radius-full)',
                  background: 'var(--bg-surface-elevated)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-secondary)'
                }}>
                  {u}
                </span>
              ))}
            </div>
          </div>

          <div>
            <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 6 }}>
              Sample Key Controls Tested in Q3:
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {selectedLine.keyControlsTested.map((k, i) => (
                <div key={i} style={{
                  fontSize: '0.725rem',
                  color: 'var(--text-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6
                }}>
                  <CheckCircle2 size={13} color={selectedLine.color} style={{ flexShrink: 0 }} />
                  <span>{k}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
