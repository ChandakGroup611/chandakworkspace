import React from 'react';
import { useAudit } from '../../../context/AuditContext';
import { CustomerMilestoneDemandAudit } from '../../../types';
import { resolveAuditDepartmentId } from '../../../utils/exportUtils';
import {
  CalendarCheck,
  AlertTriangle,
  CheckCircle2,
  AlertOctagon,
  Percent,
  TrendingDown,
  Building,
  ShieldAlert,
  Coins
} from 'lucide-react';

export const CustomerMilestonesAuditView: React.FC = () => {
  const {
    milestoneDemands,
    projects,
    departments,
    selectedProjectId,
    createFinding,
    hasAuditPermission,
    setActiveTab,
    addToast
  } = useAudit();

  const canManageFindings = hasAuditPermission('AUDIT_FINDINGS_MANAGE');

  const filteredDemands = milestoneDemands.filter(m => 
    selectedProjectId === 'ALL' || m.projectId === selectedProjectId
  );

  // Macro KPIs
  const totalDemandedCr = filteredDemands.reduce((acc, m) => acc + m.totalDemandedAmountINR, 0) / 10000000;
  const totalEscrow70Cr = filteredDemands.reduce((acc, m) => acc + m.escrow70PercentAllocatedINR, 0) / 10000000;
  const prematureCount = filteredDemands.filter(m => m.isPrematureDemand).length;
  const totalWaivedInterestLakhs = filteredDemands.reduce((acc, m) => acc + m.delayedInterestWaivedINR, 0) / 100000;
  const totalEmdLeakageLakhs = filteredDemands.reduce((acc, m) => acc + m.emdRefundedWithoutForfeitureINR, 0) / 100000;

  const handleEscalateToFinding = async (demand: CustomerMilestoneDemandAudit) => {
    const proj = projects.find(p => p.id === demand.projectId);
    const ok = await createFinding({
      title: `MahaRERA Section 13 Premature Milestone Demand Notice: ${demand.milestoneName} at ${proj?.name || 'Project'}`,
      departmentId: resolveAuditDepartmentId(departments, 'sales', 'crm'),
      projectId: demand.projectId,
      riskRating: 'CRITICAL',
      criteria: 'Real Estate (Regulation and Development) Act 2016 Section 13 & MahaRERA Circular 33/2021: Developers are strictly barred from demanding stage-wise milestone payments prior to receiving written, signed certification from the registered project Architect confirming actual completion of the structural milestone.',
      condition: `Demand notices totaling ₹${(demand.totalDemandedAmountINR / 10000000).toFixed(2)} Cr were generated and issued to 48 allottees on ${demand.demandNoticeIssueDate}, whereas the Project Architect (Form 1) structural certificate was only executed on ${demand.architectMilestoneCertDate} (${demand.architectCertRef}) — representing an unauthorized premature billing of 10 days. Additionally, delayed payment interest of ₹${(demand.delayedInterestWaivedINR / 100000).toFixed(2)} Lakhs was waived without CSO delegation sign-off, and customer cancellation refunds leaked ₹${(demand.emdRefundedWithoutForfeitureINR / 100000).toFixed(2)} Lakhs in un-forfeited EMD.`,
      cause: 'Sales CRM automation system triggered demand batches automatically based on tentative construction schedule rather than waiting for physical Architect certificate upload.',
      consequence: `Risk of MahaRERA suo-motu penal investigation with penalties up to 5% of project cost under Section 61, allottee litigation with mandatory interest refunds, and immediate reputational damage.`,
      correctiveAction: 'Institute mandatory system workflow hard-stop in SAP/CRM: Prevent demand notice generation unless digital Architect Certificate (Form 1) is cryptographically signed and attached; recover unapproved interest waivers; re-credit forfeited EMD to revenue.',
      financialExposureINR: demand.delayedInterestWaivedINR + demand.emdRefundedWithoutForfeitureINR,
      actionOwnerName: 'Chief Sales Officer (CSO) & CRM Head'
    });
    if (ok) setActiveTab('FINDINGS_MANAGER');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Banner / Macro KPIs */}
      <div style={{
        background: 'linear-gradient(135deg, var(--bg-surface) 0%, color-mix(in srgb, var(--accent-gold) 5%, transparent) 100%)',
        border: '1px solid var(--border-medium)',
        borderRadius: 'var(--radius-md)',
        padding: '20px'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span className="badge badge-gold" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <CalendarCheck size={12} /> Commercial Cashflow Governance
              </span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                MahaRERA Sec 13 Milestone Compliance • 70% Escrow Split • Delayed Interest & EMD Forfeiture
              </span>
            </div>
            <h3 style={{ margin: 0, fontSize: '1.25rem' }}>Customer Milestone Billing, Interest & Forfeiture Audit</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: 4, maxWidth: 800 }}>
              Rigorous verification of customer demand note triggers against physical Architect slab casting certificates to prevent premature billing liabilities under MahaRERA, alongside delayed payment interest waiver and cancellation forfeiture audits.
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
              <Building size={14} color="var(--accent-gold)" /> Milestone Demands Under Audit
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--text-primary)' }}>
              ₹{totalDemandedCr.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Cr</span>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Coins size={14} color="var(--status-pass)" /> Statutory 70% Escrow Split
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--status-pass)' }}>
              ₹{totalEscrow70Cr.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Cr</span>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={14} color="var(--risk-critical)" /> Premature Billing Violations
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: prematureCount > 0 ? 'var(--risk-critical)' : 'var(--status-pass)' }}>
              {prematureCount} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Milestones</span>
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--risk-critical)', marginTop: 2 }}>
              Demanded before Architect cert
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <TrendingDown size={14} color="var(--risk-medium)" /> Unauthorized Interest Waived
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--risk-medium)' }}>
              ₹{totalWaivedInterestLakhs.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>L</span>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Percent size={14} color="var(--chart-6)" /> Un-forfeited EMD Leakage
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--chart-6)' }}>
              ₹{totalEmdLeakageLakhs.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>L</span>
            </div>
          </div>
        </div>
      </div>

      {/* Milestone Demands Table */}
      <div className="cal-table-wrapper">
        <table className="cal-table">
          <thead>
            <tr>
              <th>Project & Milestone</th>
              <th>Demand Date vs Architect Cert</th>
              <th>Demanded Amount</th>
              <th>70% Escrow Allocated</th>
              <th>Delayed Interest Billed / Waived</th>
              <th>Cancellation EMD Forfeiture</th>
              <th>Audit Compliance Status</th>
              <th>Senior Auditor Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredDemands.map(demand => {
              const proj = projects.find(p => p.id === demand.projectId);

              return (
                <tr key={demand.id} style={{
                  backgroundColor: demand.isPrematureDemand ? 'color-mix(in srgb, var(--risk-critical) 5%, transparent)' : undefined
                }}>
                  <td>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.85rem' }}>
                      {demand.milestoneName}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--accent-gold)' }}>
                      {proj?.name} • Ref: {demand.id}
                    </div>
                  </td>

                  <td>
                    <div style={{ fontSize: '0.8rem' }}>
                      <div>Demanded: <strong>{demand.demandNoticeIssueDate}</strong></div>
                      <div>Arch Cert: <strong>{demand.architectMilestoneCertDate}</strong></div>
                      {demand.isPrematureDemand ? (
                        <span style={{ color: 'var(--risk-critical)', fontWeight: 700, fontSize: '0.7rem', display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                          <AlertTriangle size={12} /> PREMATURE (10 Days Prior!)
                        </span>
                      ) : (
                        <span style={{ color: 'var(--status-pass)', fontSize: '0.7rem', display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                          <CheckCircle2 size={12} /> Post Architect Cert
                        </span>
                      )}
                    </div>
                  </td>

                  <td>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                      ₹{(demand.totalDemandedAmountINR / 10000000).toFixed(2)} Cr
                    </div>
                  </td>

                  <td>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--status-pass)' }}>
                      ₹{(demand.escrow70PercentAllocatedINR / 10000000).toFixed(2)} Cr
                    </div>
                  </td>

                  <td>
                    <div style={{ fontSize: '0.75rem' }}>
                      <div>Billed: ₹{(demand.delayedInterestBilledINR / 100000).toFixed(1)}L</div>
                      {demand.delayedInterestWaivedINR > 0 && (
                        <div style={{ color: demand.unauthorizedWaiverFlag ? 'var(--risk-critical)' : 'var(--text-muted)', fontWeight: 600 }}>
                          Waived: ₹{(demand.delayedInterestWaivedINR / 100000).toFixed(1)}L {demand.unauthorizedWaiverFlag ? '(Unapproved!)' : ''}
                        </div>
                      )}
                    </div>
                  </td>

                  <td>
                    <div style={{ fontSize: '0.75rem' }}>
                      {demand.cancellationCount > 0 ? (
                        <div>
                          <div>{demand.cancellationCount} Cancellations</div>
                          {demand.emdRefundedWithoutForfeitureINR > 0 ? (
                            <div style={{ color: 'var(--risk-critical)', fontWeight: 600 }}>
                              Leakage: ₹{(demand.emdRefundedWithoutForfeitureINR / 100000).toFixed(1)}L
                            </div>
                          ) : (
                            <div style={{ color: 'var(--status-pass)' }}>10% EMD Forfeited</div>
                          )}
                        </div>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>No cancellations</span>
                      )}
                    </div>
                  </td>

                  <td>
                    <span className={`badge ${
                      demand.auditRiskStatus === 'MAHARERA_VIOLATION_FLAGGED'
                        ? 'badge-red'
                        : demand.auditRiskStatus === 'INTEREST_LEAKAGE_DETECTED'
                        ? 'badge-yellow'
                        : 'badge-green'
                    }`} style={{ fontSize: '0.7rem' }}>
                      {demand.auditRiskStatus.replace(/_/g, ' ')}
                    </span>
                  </td>

                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {demand.isPrematureDemand && canManageFindings && (
                        <button
                          className="btn btn-primary"
                          style={{ padding: '4px 8px', fontSize: '0.7rem' }}
                          onClick={() => handleEscalateToFinding(demand)}
                        >
                          <AlertOctagon size={12} /> Finding
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
