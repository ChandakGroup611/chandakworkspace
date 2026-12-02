import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { ReraComplianceRecord } from '../../types';
import { MahaReraThreeWayEscrowReconciler } from '../graphics/MahaReraThreeWayEscrowReconciler';
import { exportReraEscrowToCSV, resolveAuditDepartmentId } from '../../utils/exportUtils';
import {
  ShieldCheck,
  AlertTriangle,
  FileCheck2,
  Building,
  CheckCircle2,
  Clock,
  ExternalLink,
  Plus,
  Coins,
  ArrowRight,
  Sparkles,
  Download,
  Filter,
  Sigma,
  Calculator
} from 'lucide-react';

export const ReraComplianceHub: React.FC = () => {
  const {
    reraRecords,
    projects,
    departments,
    updateReraRecord,
    createFinding,
    setActiveTab,
    addToast,
    openFormulaInspector
  } = useAudit();

  const [selectedRecord, setSelectedRecord] = useState<ReraComplianceRecord | null>(reraRecords[0] || null);
  const [filterStatus, setFilterStatus] = useState<string>('ALL');

  const filteredRecords = reraRecords.filter(r => {
    if (filterStatus === 'ALL') return true;
    return r.status === filterStatus;
  });

  const compliantCount = reraRecords.filter(r => r.status === 'FULLY_COMPLIANT').length;
  const deficiencyCount = reraRecords.filter(r => r.status === 'DEFICIENCY_FLAGGED').length;
  const totalCollectionsAllProjects = reraRecords.reduce((acc, r) => acc + r.totalCollectionsCr, 0);
  const totalEscrowDeposits = reraRecords.reduce((acc, r) => acc + r.designatedAccountDepositCr, 0);

  const handleEscalateToFinding = (record: ReraComplianceRecord) => {
    const project = projects.find(p => p.id === record.projectId);
    createFinding({
      title: `RERA Section 4(2)(l)(D) Non-Compliance: Escrow Deficiency in ${project?.name || 'Project'}`,
      departmentId: resolveAuditDepartmentId(departments, 'finance', 'treasury', 'account'),
      projectId: record.projectId,
      riskRating: 'CRITICAL',
      criteria: 'RERA Section 4(2)(l)(D) and MahaRERA Circular No. 3/2017: 70% of all customer collections must be deposited into the designated scheduled bank account for land & construction costs.',
      condition: `During Q3 FY2026-27 testing, only ₹${record.designatedAccountDepositCr} Cr (${record.depositPercent}%) of total collections ₹${record.totalCollectionsCr} Cr was deposited. Shortfall of ₹${(record.totalCollectionsCr * 0.7 - record.designatedAccountDepositCr).toFixed(2)} Cr identified. Form 3 (CA Certificate) is currently pending.`,
      cause: 'Treasury desk routed booking token receipts into general operations current account due to misconfigured payment gateway merchant IDs.',
      consequence: 'Severe regulatory exposure under MahaRERA Section 60 & 61 with penalties up to 5% of estimated project cost and freezing of project accounts.',
      correctiveAction: 'Immediate restitution of shortfall amount into designated Escrow Account within 48 hours; re-alignment of payment gateway auto-split rules; obtain Form 3 from statutory CA.',
      financialExposureINR: Math.round((record.totalCollectionsCr * 0.7 - record.designatedAccountDepositCr) * 10000000),
      actionOwnerName: 'Amit Shah (Head of Treasury)'
    });
    setActiveTab('FINDINGS_MANAGER');
    addToast('RERA Deficiency Escalated', 'Audit Finding registered under 5-Part architecture with Critical severity');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* Header Banner */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        background: 'var(--bg-surface)',
        padding: '24px',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--border-medium)'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold">
              <ShieldCheck size={12} /> MahaRERA Statutory Governance
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Section 4(2)(l)(D) 70:30 Designated Escrow Account Surveillance
            </span>
          </div>
          <h2 style={{ fontSize: '1.65rem', margin: 0 }}>RERA Regulatory Compliance & Escrow Hub</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: 4 }}>
            Independent audit verification of customer collection routing, Form 1/2/3 certifications, and architect milestone certificates.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <button
            className="btn btn-secondary"
            onClick={() => openFormulaInspector('RERA_FORM3')}
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            title="Inspect 70:30 Escrow proportion and Form 3 withdrawal formulas"
          >
            <Sigma size={15} color="var(--accent-cyan)" />
            <span>Formula Proof</span>
          </button>

          <button
            className="btn btn-secondary"
            onClick={() => {
              exportReraEscrowToCSV(filteredRecords);
              addToast('Escrow Register Exported', `Exported ${filteredRecords.length} MahaRERA quarterly filing records.`, 'SUCCESS');
            }}
            title="Download MahaRERA 70:30 Escrow Register in CSV"
          >
            <Download size={15} />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* 3-Way Statutory Escrow Reconciler Graphic */}
      <MahaReraThreeWayEscrowReconciler />

      {/* KPI Metric Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
        <div className="metric-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="metric-title">Customer Collections</span>
            <Coins size={18} color="var(--accent-gold)" />
          </div>
          <div className="metric-value">₹{totalCollectionsAllProjects.toFixed(1)} Cr</div>
          <div className="metric-sub">Total Q3 collections across audited projects</div>
        </div>

        <div className="metric-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="metric-title">Escrow Deposited (70%)</span>
            <ShieldCheck size={18} color="var(--status-pass)" />
          </div>
          <div className="metric-value" style={{ color: 'var(--status-pass)' }}>
            ₹{totalEscrowDeposits.toFixed(1)} Cr
          </div>
          <div className="metric-sub">Dedicated to land cost & construction</div>
        </div>

        <div className="metric-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="metric-title">Compliant Projects</span>
            <CheckCircle2 size={18} color="var(--status-pass)" />
          </div>
          <div className="metric-value" style={{ color: 'var(--status-pass)' }}>{compliantCount}</div>
          <div className="metric-sub">Form 1, 2 & 3 fully certified</div>
        </div>

        <div className="metric-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="metric-title">Deficiencies Flagged</span>
            <AlertTriangle size={18} color="var(--risk-critical)" />
          </div>
          <div className="metric-value" style={{ color: deficiencyCount > 0 ? 'var(--risk-critical)' : 'var(--status-pass)' }}>
            {deficiencyCount}
          </div>
          <div className="metric-sub">{deficiencyCount > 0 ? 'Escrow shortfall detected' : 'Zero deviations'}</div>
        </div>
      </div>

      {/* Main Grid: Projects List & Deep-Dive Inspection Panel */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 20 }}>
        {/* Left: Projects RERA Table */}
        <div className="cal-card">
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 16
          }}>
            <h3 style={{ fontSize: '1.05rem', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Building size={18} color="var(--accent-gold)" />
              <span>Real Estate Development Projects RERA Register</span>
            </h3>

            <div style={{ display: 'flex', gap: 6 }}>
              {['ALL', 'FULLY_COMPLIANT', 'DEFICIENCY_FLAGGED'].map(status => (
                <button
                  key={status}
                  onClick={() => setFilterStatus(status)}
                  className={`filter-pill ${filterStatus === status ? 'active' : ''}`}
                  style={{ fontSize: '0.725rem' }}
                >
                  {status.replace(/_/g, ' ')}
                </button>
              ))}
            </div>
          </div>

          <div className="cal-table-wrapper">
            <table className="cal-table">
              <thead>
                <tr>
                  <th>Project Name</th>
                  <th>RERA No.</th>
                  <th>Q3 Collections</th>
                  <th>Escrow %</th>
                  <th>Compliance Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredRecords.map(rec => {
                  const proj = projects.find(p => p.id === rec.projectId);
                  const isSelected = selectedRecord?.id === rec.id;
                  return (
                    <tr
                      key={rec.id}
                      onClick={() => setSelectedRecord(rec)}
                      style={{
                        cursor: 'pointer',
                        background: isSelected ? 'rgba(212, 175, 55, 0.08)' : undefined
                      }}
                    >
                      <td style={{ fontWeight: 600 }}>{proj?.name || rec.projectId}</td>
                      <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {proj?.reraNumber || '—'}
                      </td>
                      <td>₹{rec.totalCollectionsCr} Cr</td>
                      <td>
                        <span style={{
                          fontWeight: 700,
                          color: rec.depositPercent >= 70 ? 'var(--status-pass)' : 'var(--risk-critical)'
                        }}>
                          {rec.depositPercent}%
                        </span>
                      </td>
                      <td>
                        {rec.status === 'FULLY_COMPLIANT' && (
                          <span className="badge badge-pass">Fully Compliant</span>
                        )}
                        {rec.status === 'DEFICIENCY_FLAGGED' && (
                          <span className="badge badge-critical">Deficiency Flagged</span>
                        )}
                        {rec.status === 'UNDER_AUDIT' && (
                          <span className="badge badge-gold">Under Fieldwork</span>
                        )}
                      </td>
                      <td>
                        <button
                          className="btn btn-ghost btn-sm"
                          style={{ color: 'var(--accent-gold)' }}
                        >
                          Inspect <ArrowRight size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Inspection & Certification Card */}
        {selectedRecord && (
          <div className="cal-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {(() => {
              const proj = projects.find(p => p.id === selectedRecord.projectId);
              return (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <span className="badge badge-gold" style={{ marginBottom: 6 }}>
                        {selectedRecord.quarter}
                      </span>
                      <h3 style={{ fontSize: '1.2rem', margin: 0 }}>
                        {proj?.name}
                      </h3>
                      <p style={{ fontSize: '0.775rem', color: 'var(--text-muted)', margin: 0, marginTop: 2 }}>
                        MahaRERA Registration: {proj?.reraNumber} • {proj?.location}
                      </p>
                    </div>

                    {selectedRecord.status === 'DEFICIENCY_FLAGGED' && (
                      <span className="badge badge-critical">Shortfall Flagged</span>
                    )}
                    {selectedRecord.status === 'FULLY_COMPLIANT' && (
                      <span className="badge badge-pass">Certified Compliant</span>
                    )}
                  </div>

                  {/* Escrow Progress Bar */}
                  <div style={{
                    background: 'var(--bg-surface-elevated)',
                    padding: '16px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-subtle)'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: 6 }}>
                      <span style={{ color: 'var(--text-secondary)' }}>Designated Escrow Account Balance:</span>
                      <strong style={{ color: 'var(--text-primary)' }}>₹{selectedRecord.designatedAccountDepositCr} Cr</strong>
                    </div>
                    <div style={{
                      height: 10,
                      background: 'rgba(255, 255, 255, 0.1)',
                      borderRadius: 5,
                      overflow: 'hidden',
                      position: 'relative'
                    }}>
                      <div
                        style={{
                          height: '100%',
                          width: `${Math.min(100, selectedRecord.depositPercent)}%`,
                          background: selectedRecord.depositPercent >= 70 ? 'var(--status-pass)' : 'var(--risk-critical)',
                          borderRadius: 5,
                          transition: 'width 0.4s ease'
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.725rem', marginTop: 6, color: 'var(--text-muted)' }}>
                      <span>Target: &ge; 70.0% of receipts</span>
                      <span style={{
                        color: selectedRecord.depositPercent >= 70 ? 'var(--status-pass)' : 'var(--risk-critical)',
                        fontWeight: 700
                      }}>
                        Actual: {selectedRecord.depositPercent}%
                      </span>
                    </div>
                  </div>

                  {/* Tri-Party Certification Audit Verification (Form 1, 2, 3) */}
                  <div>
                    <h4 style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 10 }}>
                      MahaRERA Tri-Party Certificates
                    </h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 14px',
                        background: 'var(--bg-surface-elevated)',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-subtle)'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <CheckCircle2 size={16} color="var(--status-pass)" />
                          <div>
                            <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>Form 1: Architect Certificate</div>
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Certifies percentage of construction work completed</div>
                          </div>
                        </div>
                        <span style={{ fontSize: '0.75rem', fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
                          {selectedRecord.architectCertDate}
                        </span>
                      </div>

                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 14px',
                        background: 'var(--bg-surface-elevated)',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-subtle)'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <CheckCircle2 size={16} color="var(--status-pass)" />
                          <div>
                            <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>Form 2: Structural Engineer Certificate</div>
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Certifies structural safety & estimated cost incurred</div>
                          </div>
                        </div>
                        <span style={{ fontSize: '0.75rem', fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
                          {selectedRecord.engineerCertDate}
                        </span>
                      </div>

                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 14px',
                        background: 'var(--bg-surface-elevated)',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-subtle)'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          {selectedRecord.caCertDate === 'PENDING' ? (
                            <AlertTriangle size={16} color="var(--risk-critical)" />
                          ) : (
                            <CheckCircle2 size={16} color="var(--status-pass)" />
                          )}
                          <div>
                            <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>Form 3: Statutory CA Certificate</div>
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Certifies 70% escrow withdrawals vs actual incurred costs</div>
                          </div>
                        </div>
                        <span style={{
                          fontSize: '0.75rem',
                          fontFamily: 'var(--font-mono)',
                          color: selectedRecord.caCertDate === 'PENDING' ? 'var(--risk-critical)' : 'var(--text-secondary)',
                          fontWeight: selectedRecord.caCertDate === 'PENDING' ? 700 : 400
                        }}>
                          {selectedRecord.caCertDate}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Audit Observations */}
                  <div style={{
                    padding: '12px 14px',
                    background: selectedRecord.status === 'DEFICIENCY_FLAGGED' ? 'rgba(225, 29, 72, 0.08)' : 'rgba(16, 185, 129, 0.08)',
                    borderRadius: 'var(--radius-sm)',
                    border: `1px solid ${selectedRecord.status === 'DEFICIENCY_FLAGGED' ? 'rgba(225, 29, 72, 0.3)' : 'rgba(16, 185, 129, 0.3)'}`
                  }}>
                    <div style={{ fontSize: '0.75rem', fontWeight: 700, color: selectedRecord.status === 'DEFICIENCY_FLAGGED' ? '#FB7185' : '#34D399', marginBottom: 4 }}>
                      Audit Review Notes:
                    </div>
                    <p style={{ fontSize: '0.775rem', color: 'var(--text-primary)', margin: 0 }}>
                      {selectedRecord.remarks}
                    </p>
                  </div>

                  {/* Escalation Action Button */}
                  {selectedRecord.status === 'DEFICIENCY_FLAGGED' && (
                    <button
                      className="btn btn-danger"
                      onClick={() => handleEscalateToFinding(selectedRecord)}
                      style={{ marginTop: 8 }}
                    >
                      <AlertTriangle size={16} />
                      <span>Escalate to 5-Part Audit Finding</span>
                    </button>
                  )}
                </>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
};
