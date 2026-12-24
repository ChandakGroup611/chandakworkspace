import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { ReraComplianceRecord } from '../../types';
import { MahaReraThreeWayEscrowReconciler } from '../graphics/MahaReraThreeWayEscrowReconciler';
import { exportReraEscrowToCSV, resolveAuditDepartmentId } from '../../utils/exportUtils';
import { seedAuditReraAccountsAction, confirmAuditReraAccountAction } from '@/lib/actions/audit-auto';
import { AuditLiveSummaryBanner } from '../common/AuditLiveSummaryBanner';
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
  Calculator,
  Database,
  Loader2
} from 'lucide-react';

export const ReraComplianceHub: React.FC = () => {
  const {
    reraRecords,
    reraAccounts,
    setReraAccounts,
    projects,
    departments,
    updateReraRecord,
    createFinding,
    setActiveTab,
    hasAuditPermission,
    addToast,
    openFormulaInspector
  } = useAudit();

  const canManageRera = hasAuditPermission('AUDIT_REAL_ESTATE');
  const canManageFindings = hasAuditPermission('AUDIT_FINDINGS_MANAGE');

  const [selectedRecord, setSelectedRecord] = useState<ReraComplianceRecord | null>(reraRecords[0] || null);
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [seedingAccounts, setSeedingAccounts] = useState(false);
  const [confirmingAccountId, setConfirmingAccountId] = useState<string | null>(null);
  const [acctProjectEdits, setAcctProjectEdits] = useState<Record<string, string>>({});
  const [acctRoleEdits, setAcctRoleEdits] = useState<Record<string, 'TRANSACTION' | 'SEPARATE'>>({});

  const handleSeedReraAccounts = async () => {
    setSeedingAccounts(true);
    try {
      const res = await seedAuditReraAccountsAction();
      if (!res.success) {
        addToast('RERA Account Seed Failed', res.error || 'Could not query IN4 RERA accounts.', 'ERROR');
      } else {
        if (Array.isArray(res.accounts)) setReraAccounts(res.accounts);
        addToast('RERA Accounts Synced', `${res.count || 0} candidate accounts checked from IN4.`, 'SUCCESS');
      }
    } finally {
      setSeedingAccounts(false);
    }
  };

  const handleConfirmReraAccount = async (acctId: string, defaultProjectName: string, defaultRole: 'TRANSACTION' | 'SEPARATE', allowedTypes: number[]) => {
    setConfirmingAccountId(acctId);
    try {
      const chosenProject = (acctProjectEdits[acctId] ?? defaultProjectName ?? '').trim();
      const matchedProj = projects.find((p) => p.name.toLowerCase() === chosenProject.toLowerCase());
      const res = await confirmAuditReraAccountAction({
        id: acctId,
        projectId: matchedProj?.id,
        projectName: chosenProject,
        accountRole: acctRoleEdits[acctId] ?? defaultRole,
        allowedVendorTypes: allowedTypes,
      });
      if (!res.success) {
        addToast('Confirmation Failed', res.error || 'Could not confirm RERA account.', 'ERROR');
      } else if (res.account) {
        setReraAccounts((prev) => prev.map((a) => (a.id === acctId ? res.account! : a)));
        addToast('RERA Account Confirmed', 'Automated RERA rules P1-P3 will enforce this mapping.', 'SUCCESS');
      }
    } finally {
      setConfirmingAccountId(null);
    }
  };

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

      <AuditLiveSummaryBanner
        title="Live MahaRERA escrow & diversion checks"
        ruleFilter={(r) => r.ruleKey.startsWith('RERA_')}
      />

      {/* 3-Way Statutory Escrow Reconciler Graphic */}
      <MahaReraThreeWayEscrowReconciler />

      {/* KPI Metric Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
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
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Left: Projects RERA Table */}
        <div className="cal-card">
          <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
            <h3 style={{ fontSize: '1.05rem', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Building size={18} color="var(--accent-gold)" />
              <span>Real Estate Development Projects RERA Register</span>
            </h3>

            <div className="flex flex-wrap gap-1.5">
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
                        background: isSelected ? 'color-mix(in srgb, var(--accent-gold) 8%, transparent)' : undefined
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
                      background: 'color-mix(in srgb, var(--text-primary) 10%, transparent)',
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
                    background: selectedRecord.status === 'DEFICIENCY_FLAGGED' ? 'color-mix(in srgb, var(--risk-critical) 8%, transparent)' : 'color-mix(in srgb, var(--status-pass) 8%, transparent)',
                    borderRadius: 'var(--radius-sm)',
                    border: `1px solid ${selectedRecord.status === 'DEFICIENCY_FLAGGED' ? 'color-mix(in srgb, var(--risk-critical) 30%, transparent)' : 'color-mix(in srgb, var(--status-pass) 30%, transparent)'}`
                  }}>
                    <div style={{ fontSize: '0.75rem', fontWeight: 700, color: selectedRecord.status === 'DEFICIENCY_FLAGGED' ? 'var(--risk-critical)' : 'var(--status-pass)', marginBottom: 4 }}>
                      Audit Review Notes:
                    </div>
                    <p style={{ fontSize: '0.775rem', color: 'var(--text-primary)', margin: 0 }}>
                      {selectedRecord.remarks}
                    </p>
                  </div>

                  {/* Escalation Action Button */}
                  {selectedRecord.status === 'DEFICIENCY_FLAGGED' && canManageFindings && (
                    <button
                      type="button"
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

      {/* Finance RERA Designated Bank Account Registry */}
      <div className="cal-card">
        <div className="flex flex-wrap items-center justify-between gap-2" style={{ marginBottom: 14 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Database size={17} color="var(--accent-gold)" />
              <h3 style={{ margin: 0, fontSize: '1.05rem' }}>Designated RERA Bank Account Registry (IN4)</h3>
            </div>
            <p style={{ margin: '4px 0 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Confirm project &amp; 70% Transaction vs 30% Separate roles for automated rules RERA_PAYEE_NOT_ALLOWED and RERA_OTHER_PROJECT.
            </p>
          </div>
          {canManageRera && (
            <button
              type="button"
              className="btn btn-primary btn-sm min-h-11 sm:min-h-0"
              disabled={seedingAccounts}
              onClick={handleSeedReraAccounts}
            >
              {seedingAccounts ? <Loader2 size={14} className="spin" /> : <Database size={14} />}
              <span>{seedingAccounts ? 'Scanning IN4...' : 'Seed RERA Accounts from IN4'}</span>
            </button>
          )}
        </div>

        {reraAccounts.length === 0 ? (
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
            No RERA bank accounts seeded yet. Click Seed RERA Accounts from IN4 to load accounts from Finance_Part_Payment_Details.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="cal-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>IN4 Bank ID</th>
                  <th>Bank Account Label</th>
                  <th>Account Role</th>
                  <th>Assigned Project</th>
                  <th>Finance Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {reraAccounts.map((acct) => (
                  <tr key={acct.id}>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>{acct.bankAccountId}</td>
                    <td style={{ fontSize: '0.78rem' }}>{acct.bankAccountName}</td>
                    <td>
                      <select
                        value={acctRoleEdits[acct.id] ?? acct.accountRole}
                        onChange={(e) =>
                          setAcctRoleEdits((prev) => ({
                            ...prev,
                            [acct.id]: e.target.value as 'TRANSACTION' | 'SEPARATE',
                          }))
                        }
                        className="form-select"
                      >
                        <option value="TRANSACTION">70% TRANSACTION</option>
                        <option value="SEPARATE">30% SEPARATE</option>
                      </select>
                    </td>
                    <td>
                      <input
                        type="text"
                        placeholder="e.g. Sarvam"
                        value={acctProjectEdits[acct.id] ?? acct.projectName ?? ''}
                        onChange={(e) =>
                          setAcctProjectEdits((prev) => ({ ...prev, [acct.id]: e.target.value }))
                        }
                        className="form-input"
                      />
                    </td>
                    <td style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                      {acct.confirmedAt ? (
                        <span style={{ color: 'var(--status-pass)' }}>Confirmed</span>
                      ) : (
                        <span style={{ color: 'var(--risk-high)' }}>Pending Confirmation</span>
                      )}
                    </td>
                    <td>
                      {canManageRera ? (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm min-h-11 sm:min-h-0"
                          disabled={confirmingAccountId === acct.id}
                          onClick={() =>
                            handleConfirmReraAccount(
                              acct.id,
                              acct.projectName || '',
                              acct.accountRole,
                              acct.allowedVendorTypes
                            )
                          }
                        >
                          {confirmingAccountId === acct.id ? 'Saving...' : 'Confirm Mapping'}
                        </button>
                      ) : (
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Read-only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
