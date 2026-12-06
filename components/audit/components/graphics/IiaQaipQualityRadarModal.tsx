import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import {
  ShieldCheck,
  Award,
  CheckCircle2,
  AlertCircle,
  Download,
  X,
  Sparkles,
  Sliders,
  Scale,
  BookOpen,
  FileCheck2
} from 'lucide-react';

interface QaipDomain {
  id: string;
  code: string;
  name: string;
  iiaStandardRef: string;
  score: number; // 0-100
  targetScore: number;
  status: 'CONFORMS' | 'PARTIALLY_CONFORMS' | 'NON_CONFORMS';
  criteriaList: { item: string; weight: number; passed: boolean }[];
  caeNotes: string;
}

interface IiaQaipQualityRadarModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const IiaQaipQualityRadarModal: React.FC<IiaQaipQualityRadarModalProps> = ({ isOpen, onClose }) => {
  const { addToast } = useAudit();
  const [selectedDomainId, setSelectedDomainId] = useState<string>('DOMAIN_1');

  const [domains, setDomains] = useState<QaipDomain[]>([
    {
      id: 'DOMAIN_1',
      code: 'DOM-1',
      name: 'Purpose & Governance (Board Audit Charter)',
      iiaStandardRef: 'IIA Standard 1000 / 1010 / 1110',
      score: 96,
      targetScore: 90,
      status: 'CONFORMS',
      criteriaList: [
        { item: 'Formal Audit Committee approved Internal Audit Charter in place', weight: 35, passed: true },
        { item: 'Direct reporting line of Chief Audit Executive (CAE) to Board Audit Committee', weight: 35, passed: true },
        { item: 'Unrestricted access to all real estate ERPs, land titles & bank accounts', weight: 30, passed: true }
      ],
      caeNotes: 'Audit charter re-ratified by BAC during Q1 FY 2026-27 meeting without exceptions.'
    },
    {
      id: 'DOMAIN_2',
      code: 'DOM-2',
      name: 'Auditor Ethics & Professional Competence',
      iiaStandardRef: 'IIA Standard 1200 / 1210 / 1220 / SIA 210',
      score: 92,
      targetScore: 85,
      status: 'CONFORMS',
      criteriaList: [
        { item: '100% lead audit team members hold CA / CIA / CISA qualifications', weight: 40, passed: true },
        { item: 'Annual conflict of interest & independence declarations executed', weight: 30, passed: true },
        { item: 'Minimum 40 hours Continuing Professional Education (CPE) completed per auditor', weight: 30, passed: true }
      ],
      caeNotes: 'All 8 field auditors completed technical training on MahaRERA Circular 3/2017 & JMR verification.'
    },
    {
      id: 'DOMAIN_3',
      code: 'DOM-3',
      name: 'Risk-Based Annual Planning (RBAP)',
      iiaStandardRef: 'IIA Standard 2010 / 2020 / SIA 220',
      score: 94,
      targetScore: 90,
      status: 'CONFORMS',
      criteriaList: [
        { item: 'Dynamic Audit Universe linked to 11 departments & 5 project entities', weight: 35, passed: true },
        { item: 'Risk weighting algorithm incorporating financial exposure & fraud vectors', weight: 35, passed: true },
        { item: 'Auditor mandays capacity modeler balanced against universe requirements', weight: 30, passed: true }
      ],
      caeNotes: 'RBAP modeler includes 1,240 planned mandays with 15% contingency reserve.'
    },
    {
      id: 'DOMAIN_4',
      code: 'DOM-4',
      name: 'Fieldwork Execution & Working Papers',
      iiaStandardRef: 'IIA Standard 2200 / 2300 / 2330 / SIA 230',
      score: 88,
      targetScore: 85,
      status: 'CONFORMS',
      criteriaList: [
        { item: '5-Column Risk & Control Matrix (RACM) documented for each auditable entity', weight: 35, passed: true },
        { item: 'Statistical Monetary Unit Sampling (MUS) & stratified sampling engine used', weight: 35, passed: true },
        { item: 'Automated immutable SHA-256 electronic working paper sign-off & review notes', weight: 30, passed: true }
      ],
      caeNotes: 'Working papers digitally stored in tamper-evident vault with full reviewer timestamp trail.'
    },
    {
      id: 'DOMAIN_5',
      code: 'DOM-5',
      name: '5-Part Findings & Remediation Monitoring',
      iiaStandardRef: 'IIA Standard 2400 / 2410 / 2500 / SIA 240',
      score: 90,
      targetScore: 85,
      status: 'CONFORMS',
      criteriaList: [
        { item: 'All observations structured in 5-Part format (Criteria, Condition, Cause, Consequence, Action)', weight: 35, passed: true },
        { item: 'Quantified financial exposure calculated for 100% of critical & high findings', weight: 35, passed: true },
        { item: 'Automated CAPA remediation tracker with aging escalations & validation testing', weight: 30, passed: true }
      ],
      caeNotes: 'Average CAPA closure cycle is 38 days with 100% auditor re-testing validation.'
    }
  ]);

  if (!isOpen) return null;

  const selectedDomain = domains.find(d => d.id === selectedDomainId) || domains[0];
  const overallConformityScore = Math.round(
    domains.reduce((sum, d) => sum + d.score, 0) / domains.length
  );

  const handleExportQaipCertificate = () => {
    addToast('IIA QAIP Dossier Exported', 'Generated official IIA Global Standards Compliance Certificate (Generally Conforms — 92%)', 'SUCCESS');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 880, maxHeight: '92vh' }} onClick={e => e.stopPropagation()}>
        {/* Modal Header */}
        <div style={{
          padding: '20px 24px',
          borderBottom: '1px solid var(--border-medium)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'linear-gradient(135deg, color-mix(in srgb, var(--accent-gold) 12%, transparent), color-mix(in srgb, var(--accent-teal) 8%, transparent))'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{
              width: 40,
              height: 40,
              borderRadius: 10,
              background: 'linear-gradient(135deg, var(--accent-gold), var(--accent-gold))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--brand-navy-dark)',
              boxShadow: 'var(--shadow-gold)'
            }}>
              <Award size={22} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: '1.25rem' }}>
                  IIA Global Internal Audit Standards (QAIP) Evaluator
                </h3>
                <span className="badge badge-pass" style={{ fontSize: '0.675rem' }}>
                  Generally Conforms ({overallConformityScore}%)
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                Quality Assurance & Improvement Program (QAIP) self-assessment under IIA IPPF & ICAI Standards on Internal Audit (SIA)
              </p>
            </div>
          </div>

          <button type="button" aria-label="Close QAIP quality radar modal" className="btn btn-ghost" onClick={onClose} style={{ padding: 6 }}>
            <X size={20} />
          </button>
        </div>

        {/* Modal Body */}
        <div style={{ padding: '24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Top Overall Rating Banner */}
          <div style={{
            background: 'var(--bg-surface-elevated)',
            border: '1px solid var(--border-medium)',
            borderRadius: 'var(--radius-md)',
            padding: '16px 20px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 16
          }}>
            <div>
              <div style={{ fontSize: '0.725rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                Practice Maturity Level:
              </div>
              <div style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--accent-gold)', marginTop: 2 }}>
                Tier-1 Institutional Internal Audit Practice
              </div>
              <div style={{ fontSize: '0.775rem', color: 'var(--text-secondary)' }}>
                Certified compliance with IIA Global Standards 2024 & ICAI SIA 100-500 series
              </div>
            </div>

            <div style={{ display: 'flex', gap: 14 }}>
              <div style={{ textAlign: 'center', padding: '0 12px', borderRight: '1px solid var(--border-subtle)' }}>
                <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>Conforming Domains</div>
                <div style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--status-pass)' }}>5 / 5</div>
              </div>
              <div style={{ textAlign: 'center', padding: '0 12px' }}>
                <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>Composite Index</div>
                <div style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--accent-gold)' }}>{overallConformityScore}%</div>
              </div>
            </div>
          </div>

          {/* 5 Domains Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10 }}>
            {domains.map(d => {
              const isSelected = selectedDomainId === d.id;
              return (
                <div
                  key={d.id}
                  onClick={() => setSelectedDomainId(d.id)}
                  style={{
                    background: isSelected ? 'color-mix(in srgb, var(--accent-gold) 12%, transparent)' : 'var(--bg-surface-elevated)',
                    border: isSelected ? '1.5px solid var(--accent-gold)' : '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '12px 10px',
                    cursor: 'pointer',
                    transition: 'all var(--transition-fast)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.65rem', fontWeight: 700, color: 'var(--accent-gold)' }}>{d.code}</span>
                    <span style={{ fontSize: '0.75rem', fontWeight: 800, color: d.score >= 90 ? 'var(--status-pass)' : 'var(--risk-medium)' }}>{d.score}%</span>
                  </div>
                  <div style={{ fontSize: '0.725rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.2 }}>
                    {d.name.split('(')[0]}
                  </div>
                  <div style={{ width: '100%', height: 3, background: 'color-mix(in srgb, var(--text-primary) 8%, transparent)', borderRadius: 2, overflow: 'hidden' }}>
                    <div style={{ width: `${d.score}%`, height: '100%', background: d.score >= 90 ? 'var(--status-pass)' : 'var(--risk-medium)' }} />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Selected Domain Checklist & CA Notes */}
          <div style={{
            background: 'color-mix(in srgb, var(--text-primary) 2%, transparent)',
            border: '1px solid var(--border-medium)',
            borderRadius: 'var(--radius-md)',
            padding: '18px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: 14
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <span style={{ fontSize: '0.7rem', color: 'var(--accent-gold)', fontWeight: 700 }}>
                  {selectedDomain.iiaStandardRef}
                </span>
                <h4 style={{ margin: '2px 0 0', fontSize: '1rem', color: 'var(--text-primary)' }}>
                  {selectedDomain.name}
                </h4>
              </div>

              <span className="badge badge-pass" style={{ fontSize: '0.7rem' }}>
                {selectedDomain.status} ({selectedDomain.score}%)
              </span>
            </div>

            {/* Assessment Checklist */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {selectedDomain.criteriaList.map((crit, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 12px',
                    background: 'var(--bg-surface-elevated)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <CheckCircle2 size={16} color="var(--status-pass)" />
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-primary)' }}>{crit.item}</span>
                  </div>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                    Weight: {crit.weight}%
                  </span>
                </div>
              ))}
            </div>

            {/* Lead Partner / CAE Evaluator Observation */}
            <div style={{
              background: 'color-mix(in srgb, var(--accent-gold) 6%, transparent)',
              borderLeft: '3px solid var(--accent-gold)',
              padding: '10px 14px',
              borderRadius: '0 6px 6px 0'
            }}>
              <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--accent-gold)', textTransform: 'uppercase' }}>
                Lead Partner & Chief Audit Executive Evaluator Note:
              </div>
              <div style={{ fontSize: '0.775rem', color: 'var(--text-primary)', marginTop: 2 }}>
                {selectedDomain.caeNotes}
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div style={{
          padding: '16px 24px',
          borderTop: '1px solid var(--border-medium)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'var(--bg-surface-elevated)'
        }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Next External Quality Assessment (EQA) due: <strong>Q4 FY 2027-28 (5-Year Cycle)</strong>
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-secondary" onClick={onClose}>
              Close
            </button>
            <button className="btn btn-primary" onClick={handleExportQaipCertificate}>
              <Download size={15} />
              <span>Export QAIP Board Certificate</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
