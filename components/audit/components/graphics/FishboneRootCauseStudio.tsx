import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { Sparkles, AlertTriangle, ArrowRight, CheckCircle2, ChevronRight, HelpCircle, Layers } from 'lucide-react';

interface FishboneBranch {
  category: 'PEOPLE' | 'PROCESS' | 'POLICY' | 'PLATFORM_ERP' | 'SITE_PLANT' | 'MEASUREMENT';
  label: string;
  color: string;
  causes: string[];
}

export const FishboneRootCauseStudio: React.FC = () => {
  const { findings, setActiveTab } = useAudit();
  const [selectedFindingId, setSelectedFindingId] = useState<string>('FND-001');
  const [activeBranch, setActiveBranch] = useState<string | null>('PROCESS');
  const [fiveWhysStep, setFiveWhysStep] = useState<number>(3);

  const branches: FishboneBranch[] = [
    {
      category: 'PEOPLE',
      label: 'Manpower & Competency',
      color: 'var(--risk-critical)',
      causes: [
        'Lack of junior billing engineer training on revised JMR SOP rev 4',
        'High site engineer turnover during project ramp-up phase',
        'Turnstile biometric supervisor unauthorized manual attendance punches'
      ]
    },
    {
      category: 'PROCESS',
      label: 'Operating Process & Handshake',
      color: 'var(--risk-medium)',
      causes: [
        'No three-way match before RA Bill finance pass-through',
        'Sales pricing subvention discounts entered post customer agreement',
        'Goods Receipt Note (GRN) issued prior to laboratory core cube testing'
      ]
    },
    {
      category: 'POLICY',
      label: 'Delegation of Authority (DoA)',
      color: 'var(--accent-gold)',
      causes: [
        'VP Sales verbal approval overriding written DoA limit of ₹5 Lakhs',
        'Petty cash site emergency spend limit without monthly imprest reconciliation',
        'Procurement single-source vendor justification missing for contracts > ₹25L'
      ]
    },
    {
      category: 'PLATFORM_ERP',
      label: 'SAP ERP & System Controls',
      color: 'var(--risk-low)',
      causes: [
        'SAP S/4HANA duplicate invoice check disabled for alphanumeric suffix vendors',
        'No automated hard-stop when customer payment is overdue > 60 days',
        'Auto-sweep to MahaRERA 70% escrow account failed due to API webhook timeout'
      ]
    },
    {
      category: 'SITE_PLANT',
      label: 'Site Operations & Equipment',
      color: 'var(--status-pass)',
      causes: [
        'RMC batching plant load cell uncalibrated for 90 days (1.8% aggregate drift)',
        'Steel rebar yard scrap storage mixed with prime Fe-550D rebar bundles',
        'Tower crane inspection logbook signed without third-party load test certificate'
      ]
    },
    {
      category: 'MEASUREMENT',
      label: 'Metrics, QA & Testing',
      color: 'var(--chart-6)',
      causes: [
        'Joint Measurement Record (JMR) signed on visual estimate rather than laser measurement',
        'BBS reconciliation completed only at final bill rather than monthly running bills',
        'Form 1 & Form 2 progress certificates not reconciled with ERP physical milestone progress'
      ]
    }
  ];

  const fiveWhysData = [
    { step: 1, question: 'Why was the RA Bill overbilled by ₹24.80 Lakhs?', answer: 'Contractor claimed shuttering quantities for uncasted floor beams.' },
    { step: 2, question: 'Why did the site engineer certify the uncasted beam quantity?', answer: 'Engineer relied on theoretical CAD schedule instead of physical site JMR.' },
    { step: 3, question: 'Why was physical JMR not verified prior to bill certification?', answer: 'Project milestone deadline pressure led to premature signing.' },
    { step: 4, question: 'Why did internal controls not catch this in the finance review?', answer: 'Accounts Payable did not mandate attached surveyor laser reports.' },
    { step: 5, question: 'What is the root cause?', answer: 'Lack of automated 3-way gatekeeper in ERP linking JMR surveyor logs to Bill clearing.' }
  ];

  const activeBranchData = branches.find(b => b.category === activeBranch) || branches[1];

  return (
    <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        flexWrap: 'wrap',
        gap: 12,
        borderBottom: '1px solid var(--border-subtle)',
        paddingBottom: 14
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
              <Layers size={11} /> Root Cause Analysis (RCA) Studio
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              Ishikawa Cause-and-Effect & 5-Whys Diagnostic Method
            </span>
          </div>
          <h3 style={{ fontSize: '1.2rem', margin: 0 }}>
            Audit Finding Root-Cause Fishbone Diagram
          </h3>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
            Systemic root-cause diagnosis across Manpower, Method, Machinery, Material, Policy, and ERP systems
          </p>
        </div>

        {/* Finding Selector */}
        <select
          value={selectedFindingId}
          onChange={e => setSelectedFindingId(e.target.value)}
          className="form-select"
          style={{ fontSize: '0.8rem', padding: '6px 12px' }}
        >
          <option value="FND-001">🚨 FND-001: Sales Discount & Subvention Overrides (₹48.65 L)</option>
          <option value="FND-002">⚠️ FND-002: Contractor RA Bill JMR Discrepancies (₹24.80 L)</option>
          <option value="FND-003">⚠️ FND-003: Duplicate Vendor Invoices in AP (₹18.50 L)</option>
          <option value="FND-004">⚠️ FND-004: BBS Steel Scrap Exceeding Threshold (₹14.30 L)</option>
        </select>
      </div>

      {/* Interactive SVG Fishbone Diagram */}
      <div style={{
        background: 'color-mix(in srgb, var(--bg-app) 75%, transparent)',
        borderRadius: 'var(--radius-sm)',
        border: '1px solid var(--border-subtle)',
        padding: '16px',
        position: 'relative'
      }}>
        <svg viewBox="0 0 860 300" style={{ width: '100%', height: 'auto', display: 'block' }}>
          <defs>
            <filter id="boneGlow" x="-10%" y="-10%" width="120%" height="120%">
              <feDropShadow dx="0" dy="0" stdDeviation="4" floodColor="var(--accent-gold)" floodOpacity="0.5" />
            </filter>
          </defs>

          {/* Central Spine */}
          <line x1="40" y1="150" x2="700" y2="150" stroke="var(--accent-gold)" strokeWidth="4" />
          <polygon points="700,150 680,140 680,160" fill="var(--accent-gold)" />

          {/* Fish Head (The Audit Finding Effect) */}
          <g transform="translate(710, 100)" style={{ cursor: 'pointer' }} onClick={() => setActiveTab('FINDINGS_MANAGER')}>
            <rect width="140" height="100" rx="8" fill="color-mix(in srgb, var(--risk-critical) 25%, transparent)" stroke="var(--risk-critical)" strokeWidth="2" filter="url(#boneGlow)" />
            <text x="70" y="32" fill="var(--risk-critical)" fontSize="10" fontWeight="800" textAnchor="middle" fontFamily="var(--font-heading)">
              AUDIT DEFICIENCY
            </text>
            <text x="70" y="52" fill="var(--text-on-accent)" fontSize="11" fontWeight="700" textAnchor="middle" fontFamily="var(--font-sans)">
              {selectedFindingId === 'FND-001' ? 'Sales Pricing Leak' : 'RA Bill JMR Overclaim'}
            </text>
            <text x="70" y="72" fill="var(--accent-gold)" fontSize="13" fontWeight="800" textAnchor="middle" fontFamily="var(--font-mono)">
              {selectedFindingId === 'FND-001' ? '₹48.65 Lakhs' : '₹24.80 Lakhs'}
            </text>
            <text x="70" y="88" fill="var(--text-muted)" fontSize="8" textAnchor="middle">
              Click to view action plan
            </text>
          </g>

          {/* Top 3 Ribs: People, Process, Policy */}
          {/* People Rib */}
          <g style={{ cursor: 'pointer' }} onClick={() => setActiveBranch('PEOPLE')}>
            <line x1="160" y1="40" x2="260" y2="150" stroke="var(--risk-critical)" strokeWidth={activeBranch === 'PEOPLE' ? 3.5 : 2} />
            <rect x="90" y="20" width="120" height="26" rx="4" fill={activeBranch === 'PEOPLE' ? 'color-mix(in srgb, var(--risk-critical) 40%, transparent)' : 'color-mix(in srgb, var(--risk-critical) 15%, transparent)'} stroke="var(--risk-critical)" strokeWidth="1" />
            <text x="150" y="37" fill="var(--risk-critical)" fontSize="10" fontWeight="700" textAnchor="middle">1. PEOPLE / SKILLS</text>
          </g>

          {/* Process Rib */}
          <g style={{ cursor: 'pointer' }} onClick={() => setActiveBranch('PROCESS')}>
            <line x1="360" y1="40" x2="460" y2="150" stroke="var(--risk-medium)" strokeWidth={activeBranch === 'PROCESS' ? 3.5 : 2} />
            <rect x="290" y="20" width="120" height="26" rx="4" fill={activeBranch === 'PROCESS' ? 'color-mix(in srgb, var(--risk-medium) 40%, transparent)' : 'color-mix(in srgb, var(--risk-medium) 15%, transparent)'} stroke="var(--risk-medium)" strokeWidth="1" />
            <text x="350" y="37" fill="var(--risk-medium)" fontSize="10" fontWeight="700" textAnchor="middle">2. OPERATING PROCESS</text>
          </g>

          {/* Policy Rib */}
          <g style={{ cursor: 'pointer' }} onClick={() => setActiveBranch('POLICY')}>
            <line x1="560" y1="40" x2="630" y2="150" stroke="var(--accent-gold)" strokeWidth={activeBranch === 'POLICY' ? 3.5 : 2} />
            <rect x="490" y="20" width="120" height="26" rx="4" fill={activeBranch === 'POLICY' ? 'color-mix(in srgb, var(--accent-gold) 40%, transparent)' : 'color-mix(in srgb, var(--accent-gold) 15%, transparent)'} stroke="var(--accent-gold)" strokeWidth="1" />
            <text x="550" y="37" fill="var(--accent-gold)" fontSize="10" fontWeight="700" textAnchor="middle">3. POLICY & DOA</text>
          </g>

          {/* Bottom 3 Ribs: Platform ERP, Site Plant, Measurement */}
          {/* Platform ERP Rib */}
          <g style={{ cursor: 'pointer' }} onClick={() => setActiveBranch('PLATFORM_ERP')}>
            <line x1="160" y1="260" x2="260" y2="150" stroke="var(--risk-low)" strokeWidth={activeBranch === 'PLATFORM_ERP' ? 3.5 : 2} />
            <rect x="90" y="250" width="120" height="26" rx="4" fill={activeBranch === 'PLATFORM_ERP' ? 'color-mix(in srgb, var(--accent-cyan) 40%, transparent)' : 'color-mix(in srgb, var(--accent-cyan) 15%, transparent)'} stroke="var(--risk-low)" strokeWidth="1" />
            <text x="150" y="267" fill="var(--risk-low)" fontSize="10" fontWeight="700" textAnchor="middle">4. SAP ERP PLATFORM</text>
          </g>

          {/* Site Plant Rib */}
          <g style={{ cursor: 'pointer' }} onClick={() => setActiveBranch('SITE_PLANT')}>
            <line x1="360" y1="260" x2="460" y2="150" stroke="var(--status-pass)" strokeWidth={activeBranch === 'SITE_PLANT' ? 3.5 : 2} />
            <rect x="290" y="250" width="120" height="26" rx="4" fill={activeBranch === 'SITE_PLANT' ? 'color-mix(in srgb, var(--status-pass) 40%, transparent)' : 'color-mix(in srgb, var(--status-pass) 15%, transparent)'} stroke="var(--status-pass)" strokeWidth="1" />
            <text x="350" y="267" fill="var(--status-pass)" fontSize="10" fontWeight="700" textAnchor="middle">5. SITE PLANT & QA</text>
          </g>

          {/* Measurement Rib */}
          <g style={{ cursor: 'pointer' }} onClick={() => setActiveBranch('MEASUREMENT')}>
            <line x1="560" y1="260" x2="630" y2="150" stroke="var(--chart-6)" strokeWidth={activeBranch === 'MEASUREMENT' ? 3.5 : 2} />
            <rect x="490" y="250" width="120" height="26" rx="4" fill={activeBranch === 'MEASUREMENT' ? 'color-mix(in srgb, var(--chart-6) 40%, transparent)' : 'color-mix(in srgb, var(--chart-6) 15%, transparent)'} stroke="var(--chart-6)" strokeWidth="1" />
            <text x="550" y="267" fill="var(--chart-6)" fontSize="10" fontWeight="700" textAnchor="middle">6. MEASUREMENT / NDT</text>
          </g>
        </svg>
      </div>

      {/* 5-Whys Deep-Dive Interactive Drilldown */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1.2fr',
        gap: 16,
        alignItems: 'stretch'
      }}>
        {/* Selected Branch Causes */}
        <div style={{
          background: 'color-mix(in srgb, var(--bg-app) 70%, transparent)',
          padding: '16px',
          borderRadius: 'var(--radius-sm)',
          border: `1px solid ${activeBranchData.color}`,
          display: 'flex',
          flexDirection: 'column',
          gap: 10
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: activeBranchData.color }} />
            <h4 style={{ fontSize: '0.95rem', margin: 0, color: 'var(--text-primary)' }}>
              {activeBranchData.label} Contributing Factors
            </h4>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
            {activeBranchData.causes.map((cause, idx) => (
              <div
                key={idx}
                style={{
                  padding: '8px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'color-mix(in srgb, var(--text-primary) 3%, transparent)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: '0.775rem',
                  color: 'var(--text-primary)',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 8
                }}
              >
                <span style={{ color: activeBranchData.color, fontWeight: 700 }}>•</span>
                <span>{cause}</span>
              </div>
            ))}
          </div>
        </div>

        {/* 5-Whys Progressive Step Cascade */}
        <div style={{
          background: 'color-mix(in srgb, var(--bg-app) 70%, transparent)',
          padding: '16px',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-medium)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--accent-gold)' }}>
              5-Whys Root-Cause Logic Cascade
            </span>
            <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
              Step {fiveWhysStep} of 5
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {fiveWhysData.slice(0, fiveWhysStep).map((item, idx) => (
              <div
                key={item.step}
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: idx === fiveWhysStep - 1 ? 'color-mix(in srgb, var(--accent-gold) 10%, transparent)' : 'color-mix(in srgb, var(--text-primary) 2%, transparent)',
                  borderLeft: idx === fiveWhysStep - 1 ? '3px solid var(--accent-gold)' : '3px solid var(--border-subtle)',
                  fontSize: '0.75rem'
                }}
              >
                <div style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>
                  Why #{item.step}: {item.question}
                </div>
                <div style={{ color: 'var(--text-primary)', marginTop: 2, fontWeight: idx === 4 ? 700 : 400 }}>
                  ↳ <em>{item.answer}</em>
                </div>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 'auto', paddingTop: 8 }}>
            {fiveWhysStep < 5 ? (
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setFiveWhysStep(s => Math.min(5, s + 1))}
                style={{ fontSize: '0.725rem' }}
              >
                <span>Drill to Next Why ({fiveWhysStep + 1}/5)</span>
                <ChevronRight size={13} />
              </button>
            ) : (
              <span style={{ fontSize: '0.725rem', color: 'var(--status-pass)', fontWeight: 700 }}>
                ✓ Ultimate Root Cause Identified & Escalated to CAPA
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
