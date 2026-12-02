import React, { useState } from 'react';
import { useAudit } from '../../../context/AuditContext';
import { LaborCampAndHseAudit } from '../../../types';
import { resolveAuditDepartmentId } from '../../../utils/exportUtils';
import {
  Users,
  HardHat,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  AlertOctagon,
  Coins,
  ShieldCheck,
  Flame,
  FileCheck
} from 'lucide-react';

export const LaborCampHseAuditView: React.FC = () => {
  const {
    laborAudits,
    projects,
    departments,
    selectedProjectId,
    issueGhostWorkerDebitNote,
    updateLaborAudit,
    createFinding,
    setActiveTab,
    addToast
  } = useAudit();

  const [selectedLaborForDebit, setSelectedLaborForDebit] = useState<LaborCampAndHseAudit | null>(null);
  const [debitAmount, setDebitAmount] = useState<number>(0);
  const [debitReason, setDebitReason] = useState<string>('');

  const filteredLabor = laborAudits.filter(l =>
    selectedProjectId === 'ALL' || l.projectId === selectedProjectId
  );

  // Macro KPIs
  const totalBilledHeadcount = filteredLabor.reduce((acc, l) => acc + l.dailyAverageBilledHeadcount, 0);
  const totalBiometricHeadcount = filteredLabor.reduce((acc, l) => acc + l.biometricTurnstileHeadcount, 0);
  const totalGhostWorkerVariance = filteredLabor.reduce((acc, l) => acc + (l.ghostLaborVarianceCount > 0 ? l.ghostLaborVarianceCount : 0), 0);
  const totalGhostExposureLakhs = filteredLabor.reduce((acc, l) => acc + l.ghostLaborWageExposureINR, 0) / 100000;
  const lapsedInsuranceCount = filteredLabor.filter(l => !l.carInsuranceValid || !l.workmenCompensationValid).length;

  const handleOpenDebitModal = (labor: LaborCampAndHseAudit) => {
    setSelectedLaborForDebit(labor);
    setDebitAmount(labor.ghostLaborWageExposureINR);
    setDebitReason(`Recovery for ${labor.ghostLaborVarianceCount} ghost workers daily billed on ${labor.auditMonth} muster roll vs turnstile biometric logs`);
  };

  const handleExecuteDebit = () => {
    if (!selectedLaborForDebit || debitAmount <= 0) {
      addToast('Invalid Input', 'Please enter a valid debit amount', 'ERROR');
      return;
    }
    issueGhostWorkerDebitNote(selectedLaborForDebit.id, debitAmount, debitReason);
    setSelectedLaborForDebit(null);
  };

  const handleEscalateToFinding = (labor: LaborCampAndHseAudit) => {
    const proj = projects.find(p => p.id === labor.projectId);
    createFinding({
      title: `Sub-Contractor Ghost Worker Leakage & Lapsed CAR/WC Insurance: ${labor.contractorName} at ${proj?.name || 'Project'}`,
      departmentId: resolveAuditDepartmentId(departments, 'finance', 'account', 'hr'),
      projectId: labor.projectId,
      riskRating: !labor.carInsuranceValid ? 'CRITICAL' : 'HIGH',
      criteria: 'Workmen Compensation Act 1923, Building & Other Construction Workers (BOCW) Act 1996, and Chandak General Conditions of Contract (GCC) Clause 12: Contractors are strictly remunerated solely for workers physically present on site as evidenced by electronic turnstile biometric punch records. Continuous Contractor All Risk (CAR) and Workmen Compensation (WC) insurance policies are mandatory conditions precedent to carrying out site activities.',
      condition: `Muster roll audit for ${labor.auditMonth} at ${proj?.name} revealed a daily average billed headcount of ${labor.dailyAverageBilledHeadcount} workers against verified biometric gate punches of ${labor.biometricTurnstileHeadcount} workers (Daily ghost worker variance of ${labor.ghostLaborVarianceCount} workers, totaling ₹${(labor.ghostLaborWageExposureINR / 100000).toFixed(2)} Lakhs in unauthorized wage disbursements). Furthermore, ${!labor.carInsuranceValid ? 'Contractor All Risk (CAR) insurance lapsed on ' + labor.carPolicyExpiryDate : 'Safety non-conformances observed with missing personal fall arrest gear'}.`,
      cause: 'Site Project Quantity Surveyor and Time Office failed to reconcile monthly muster sheets with electronic biometric turnstile server records prior to certifying contractor RA bills.',
      consequence: `Direct cash leakage of ₹${(labor.ghostLaborWageExposureINR / 100000).toFixed(2)} Lakhs per month and catastrophic statutory exposure under Workmen Compensation Act in the event of an un-insured site accident or fatality.`,
      correctiveAction: 'Immediately execute Recovery Debit Note of full ghost worker exposure against current running bill; issue site work-stoppage order until renewed CAR and WC policies are endorsed to Chandak Group.',
      financialExposureINR: labor.ghostLaborWageExposureINR,
      actionOwnerName: 'Chief Project Officer (CPO) & Head of HSE'
    });
    setActiveTab('FINDINGS_MANAGER');
    addToast('HSE Finding Created', 'Labor & Insurance breach escalated to 5-Part Finding', 'SUCCESS');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Banner / Macro KPIs */}
      <div style={{
        background: 'linear-gradient(135deg, var(--bg-surface) 0%, rgba(244, 63, 94, 0.05) 100%)',
        border: '1px solid var(--border-medium)',
        borderRadius: 'var(--radius-md)',
        padding: '20px'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span className="badge badge-red" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <HardHat size={12} /> Site Operations & Labor Audit
              </span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Turnstile Biometric Cross-Match • Ghost Worker Recovery • CAR & WC Policy Health
              </span>
            </div>
            <h3 style={{ margin: 0, fontSize: '1.25rem' }}>Sub-Contractor Labor Camp, Ghost Worker & HSE Audit</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: 4, maxWidth: 800 }}>
              Physical turnstile biometric verification vs contractor certified muster rolls to prevent fictitious labor wage inflation, coupled with real-time audit of Contractor All Risk (CAR) and Workmen Compensation insurance validity.
            </p>
          </div>
        </div>

        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 14,
          marginTop: 18,
          paddingTop: 16,
          borderTop: '1px solid var(--border-subtle)'
        }}>
          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Users size={14} color="var(--accent-gold)" /> Daily Billed Headcount
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--text-primary)' }}>
              {totalBilledHeadcount} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Workers/Day</span>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={14} color="#10B981" /> Biometric Turnstile Verified
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: '#10B981' }}>
              {totalBiometricHeadcount} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Workers/Day</span>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={14} color="#FB7185" /> Ghost Worker Discrepancy
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: '#FB7185' }}>
              {totalGhostWorkerVariance} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Ghost Workers</span>
            </div>
            <div style={{ fontSize: '0.7rem', color: '#FB7185', marginTop: 2 }}>
              ₹{totalGhostExposureLakhs.toFixed(2)} Lakhs/mo cash leakage
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <ShieldAlert size={14} color="#F59E0B" /> Insurance Health Alerts
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: lapsedInsuranceCount > 0 ? '#FB7185' : '#10B981' }}>
              {lapsedInsuranceCount} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Lapsed Policies</span>
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              CAR & Workmen Comp status
            </div>
          </div>
        </div>
      </div>

      {/* Labor Audit Table */}
      <div className="cal-table-wrapper">
        <table className="cal-table">
          <thead>
            <tr>
              <th>Contractor & Work Order</th>
              <th>Project & Audit Month</th>
              <th>Billed vs Biometric</th>
              <th>Ghost Worker Variance</th>
              <th>Monthly Wage Exposure</th>
              <th>CAR & WC Insurance</th>
              <th>Safety Violations</th>
              <th>Audit Conclusion</th>
              <th>Senior Auditor Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredLabor.map(labor => {
              const proj = projects.find(p => p.id === labor.projectId);
              const hasGhostWorkers = labor.ghostLaborVarianceCount > 5;
              const isInsuranceLapsed = !labor.carInsuranceValid || !labor.workmenCompensationValid;

              return (
                <tr key={labor.id} style={{
                  backgroundColor: isInsuranceLapsed ? 'rgba(239, 68, 68, 0.06)' : undefined
                }}>
                  <td>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.85rem' }}>
                      {labor.contractorName}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      WO: {labor.workOrderRef}
                    </div>
                  </td>

                  <td>
                    <div style={{ fontSize: '0.825rem', fontWeight: 600 }}>{proj?.name}</div>
                    <div style={{ fontSize: '0.725rem', color: 'var(--accent-gold)' }}>
                      {labor.auditMonth}
                    </div>
                  </td>

                  <td>
                    <div style={{ fontSize: '0.8rem' }}>
                      <div>Billed: <strong>{labor.dailyAverageBilledHeadcount}</strong></div>
                      <div style={{ color: '#10B981' }}>Biometric: <strong>{labor.biometricTurnstileHeadcount}</strong></div>
                    </div>
                  </td>

                  <td>
                    <div style={{
                      fontWeight: 700,
                      fontSize: '0.9rem',
                      color: hasGhostWorkers ? '#FB7185' : '#10B981'
                    }}>
                      {labor.ghostLaborVarianceCount > 0 ? `+${labor.ghostLaborVarianceCount} Ghost` : 'Matched'}
                    </div>
                  </td>

                  <td>
                    <div style={{
                      fontWeight: 700,
                      fontSize: '0.875rem',
                      color: labor.ghostLaborWageExposureINR > 0 ? '#FB7185' : 'var(--text-secondary)'
                    }}>
                      ₹{(labor.ghostLaborWageExposureINR / 100000).toFixed(2)} L
                    </div>
                  </td>

                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: '0.725rem' }}>
                      <span style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        color: labor.carInsuranceValid ? '#10B981' : '#FB7185',
                        fontWeight: 600
                      }}>
                        {labor.carInsuranceValid ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
                        CAR: {labor.carInsuranceValid ? `Valid (${labor.carPolicyExpiryDate})` : 'EXPIRED!'}
                      </span>
                      <span style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        color: labor.workmenCompensationValid ? '#10B981' : '#FB7185'
                      }}>
                        WC: {labor.workmenCompensationValid ? 'Active' : 'LAPSED!'}
                      </span>
                    </div>
                  </td>

                  <td>
                    <div style={{ fontSize: '0.75rem' }}>
                      <div style={{ color: labor.safetyViolationsCount > 0 ? '#FB7185' : '#10B981', fontWeight: 600 }}>
                        {labor.safetyViolationsCount} Violations
                      </div>
                      {labor.uncollectedSafetyFinesINR > 0 && (
                        <div style={{ fontSize: '0.7rem', color: '#F59E0B' }}>
                          Fines: ₹{(labor.uncollectedSafetyFinesINR / 1000).toFixed(0)}k
                        </div>
                      )}
                    </div>
                  </td>

                  <td>
                    <span className={`badge ${labor.auditConclusion === 'WORK_STOPPAGE_HSE'
                        ? 'badge-red'
                        : labor.auditConclusion === 'GHOST_WORKER_DEBIT_ISSUED'
                          ? 'badge-yellow'
                          : 'badge-green'
                      }`} style={{ fontSize: '0.7rem' }}>
                      {labor.auditConclusion.replace(/_/g, ' ')}
                    </span>
                  </td>

                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {hasGhostWorkers && (
                        <button
                          className="btn btn-secondary"
                          style={{ padding: '4px 8px', fontSize: '0.7rem', color: '#F59E0B' }}
                          onClick={() => handleOpenDebitModal(labor)}
                        >
                          <Coins size={12} /> Debit Note
                        </button>
                      )}
                      <button
                        className="btn btn-primary"
                        style={{ padding: '4px 8px', fontSize: '0.7rem' }}
                        onClick={() => handleEscalateToFinding(labor)}
                      >
                        <AlertOctagon size={12} /> Finding
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Ghost Worker Debit Note Modal */}
      {selectedLaborForDebit && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000
        }}>
          <div style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-medium)',
            borderRadius: 'var(--radius-md)',
            width: 520,
            maxWidth: '90vw',
            padding: '24px',
            boxShadow: 'var(--shadow-lg)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <Coins size={22} color="var(--accent-gold)" />
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Execute Ghost Labor Debit Note</h3>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Contractor: {selectedLaborForDebit.contractorName} • WO: {selectedLaborForDebit.workOrderRef}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Recovery Debit Amount (INR):
                </label>
                <input
                  type="number"
                  value={debitAmount}
                  onChange={e => setDebitAmount(Number(e.target.value))}
                  style={{
                    width: '100%',
                    background: 'var(--bg-surface-elevated)',
                    border: '1px solid var(--border-medium)',
                    color: 'var(--text-primary)',
                    padding: '8px 12px',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '0.9rem',
                    fontWeight: 600
                  }}
                />
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
                  Equivalent: ₹{(debitAmount / 100000).toFixed(2)} Lakhs (Calculated for {selectedLaborForDebit.ghostLaborVarianceCount} workers/day)
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Debit Note Justification & Biometric Evidence Reference:
                </label>
                <textarea
                  value={debitReason}
                  onChange={e => setDebitReason(e.target.value)}
                  rows={3}
                  style={{
                    width: '100%',
                    background: 'var(--bg-surface-elevated)',
                    border: '1px solid var(--border-medium)',
                    color: 'var(--text-primary)',
                    padding: '8px 12px',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '0.8rem',
                    resize: 'none'
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <button
                  className="btn btn-secondary"
                  onClick={() => setSelectedLaborForDebit(null)}
                >
                  Cancel
                </button>
                <button
                  className="btn btn-primary"
                  onClick={handleExecuteDebit}
                >
                  Confirm & Deduct from RA Bill
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
