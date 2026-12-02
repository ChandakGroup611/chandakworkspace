import React, { useState } from 'react';
import { useAudit } from '../../../context/AuditContext';
import { CostToCompleteAudit } from '../../../types';
import { resolveAuditDepartmentId } from '../../../utils/exportUtils';
import { RiskBadge } from '../../common/Badge';
import {
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  DollarSign,
  AlertOctagon,
  Flame,
  Clock,
  ArrowUpRight,
  ShieldAlert,
  Coins
} from 'lucide-react';

export const CostToCompleteAuditView: React.FC = () => {
  const {
    costToCompletes,
    projects,
    departments,
    selectedProjectId,
    updateCostToComplete,
    createFinding,
    setActiveTab,
    addToast
  } = useAudit();

  const [selectedAuditForDetail, setSelectedAuditForDetail] = useState<CostToCompleteAudit | null>(null);

  // Filter based on selected project
  const filteredAudits = costToCompletes.filter(c => 
    selectedProjectId === 'ALL' || c.projectId === selectedProjectId
  );

  // Macro KPIs
  const totalSanctionedBudgetCr = filteredAudits.reduce((acc, c) => acc + c.sanctionedBudgetINR, 0) / 10000000;
  const totalEstimateAtCompletionCr = filteredAudits.reduce((acc, c) => acc + c.estimateAtCompletionINR, 0) / 10000000;
  const totalVarianceOverrunCr = filteredAudits.reduce((acc, c) => acc + (c.varianceAtCompletionINR < 0 ? Math.abs(c.varianceAtCompletionINR) : 0), 0) / 10000000;
  const totalUnapprovedVariationsLakhs = filteredAudits.reduce((acc, c) => acc + c.unapprovedVariationClaimsINR, 0) / 100000;
  const totalPendingEscalationsLakhs = filteredAudits.reduce((acc, c) => acc + c.escalationClaimsPendingINR, 0) / 100000;

  const handleEscalateToFinding = (audit: CostToCompleteAudit) => {
    const proj = projects.find(p => p.id === audit.projectId);
    createFinding({
      title: `Critical Budget Overrun & Unapproved Variations: ${audit.packageCategory} at ${proj?.name || 'Project'}`,
      departmentId: resolveAuditDepartmentId(departments, 'finance', 'account', 'acc'),
      projectId: audit.projectId,
      riskRating: audit.riskRating,
      criteria: 'ICAI Technical Guide on Internal Audit of Construction Enterprises & Chandak Standard Works Contract Clause 18 (Variations) & Clause 22 (Price Firmness): No budget augmentation or scope variation order may be executed without prior written sanction from the Project Steering Committee / Managing Director. Firm price contracts explicitly preclude wholesale price indexation escalations.',
      condition: `During quarterly Cost-to-Complete review for ${audit.packageCategory}, actual estimate at completion (EAC) stands at ₹${(audit.estimateAtCompletionINR / 10000000).toFixed(2)} Cr against sanctioned budget of ₹${(audit.sanctionedBudgetINR / 10000000).toFixed(2)} Cr (Net Overrun of ₹${(Math.abs(audit.varianceAtCompletionINR) / 10000000).toFixed(2)} Cr; CPI: ${audit.costPerformanceIndex}). Contingency reserve is ${(audit.contingencyConsumedINR / audit.contingencyAllocatedINR * 100).toFixed(1)}% depleted. Contractor has lodged unapproved variation claims of ₹${(audit.unapprovedVariationClaimsINR / 100000).toFixed(2)} Lakhs and price escalation claims of ₹${(audit.escalationClaimsPendingINR / 100000).toFixed(2)} Lakhs without contractual entitlement.`,
      cause: 'Project execution team executed structural design revisions and authorized contractor verbal site instructions without executing formal Variation Orders (VO) approved by Corporate Finance and Contracts Head.',
      consequence: `Severe project IRR compression and unbudgeted cash requirement of ₹${(Math.abs(audit.varianceAtCompletionINR) / 10000000).toFixed(2)} Cr, exposing the company to contractor liens and construction schedule slippage of ${audit.scheduleDelayMonths} months.`,
      correctiveAction: 'Issue immediate freeze on further unapproved variation billings; disallow ₹2.40 Cr price escalation claim per firm-price contract terms; mandate formal re-baseline audit review before Audit Committee.',
      financialExposureINR: Math.abs(audit.varianceAtCompletionINR) + audit.unapprovedVariationClaimsINR,
      actionOwnerName: 'Chief Project Officer (CPO) & Head of Contracts'
    });
    setActiveTab('FINDINGS_MANAGER');
    addToast('Audit Finding Created', 'Cost-to-Complete overrun escalated to 5-Part Finding', 'SUCCESS');
  };

  const handleUpdateStatus = (id: string, action: CostToCompleteAudit['seniorAuditorAction']) => {
    updateCostToComplete(id, { seniorAuditorAction: action });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Banner / Macro KPIs */}
      <div style={{
        background: 'linear-gradient(135deg, var(--bg-surface) 0%, rgba(239, 68, 68, 0.05) 100%)',
        border: '1px solid var(--border-medium)',
        borderRadius: 'var(--radius-md)',
        padding: '20px'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span className="badge badge-red" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <Flame size={12} /> Senior Finance CTC Surveillance
              </span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Earned Value Analysis • EAC vs Sanctioned Budget • Contingency Depletion
              </span>
            </div>
            <h3 style={{ margin: 0, fontSize: '1.25rem' }}>Project Cost-to-Complete (CTC) & Contingency Audit</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: 4, maxWidth: 800 }}>
              Surveillance of package-level Estimate at Completion (EAC), Cost Performance Index (CPI), contractor variation claims, and contingency draw-down to protect project developer IRR and prevent cashflow shortfalls.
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
              <DollarSign size={14} color="var(--accent-gold)" /> Sanctioned Project Budget
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--text-primary)' }}>
              ₹{totalSanctionedBudgetCr.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Cr</span>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <TrendingUp size={14} color="#38BDF8" /> Estimate at Completion (EAC)
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: '#38BDF8' }}>
              ₹{totalEstimateAtCompletionCr.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Cr</span>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={14} color="#FB7185" /> Projected Budget Overrun (VAC)
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: '#FB7185' }}>
              ₹{totalVarianceOverrunCr.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Cr</span>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertOctagon size={14} color="#F59E0B" /> Unapproved Variations Claimed
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: '#F59E0B' }}>
              ₹{totalUnapprovedVariationsLakhs.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Lakhs</span>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <ShieldAlert size={14} color="#A78BFA" /> Disputed Price Escalation
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: '#A78BFA' }}>
              ₹{totalPendingEscalationsLakhs.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Lakhs</span>
            </div>
          </div>
        </div>
      </div>

      {/* CTC Package Table */}
      <div className="cal-table-wrapper">
        <table className="cal-table">
          <thead>
            <tr>
              <th>Package & Contractor</th>
              <th>Sanctioned vs Revised Budget</th>
              <th>Actual Incurred (Cr)</th>
              <th>Estimate to Complete (ETC)</th>
              <th>EAC & Overrun (VAC)</th>
              <th>CPI & Contingency Health</th>
              <th>Unapproved Claims</th>
              <th>Audit Status & Action</th>
              <th>Senior Auditor Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredAudits.map(audit => {
              const proj = projects.find(p => p.id === audit.projectId);
              const isOverrun = audit.varianceAtCompletionINR < 0;
              const contingencyPercent = Math.round((audit.contingencyConsumedINR / audit.contingencyAllocatedINR) * 100);

              return (
                <tr key={audit.id} style={{
                  backgroundColor: audit.riskRating === 'CRITICAL' ? 'rgba(239, 68, 68, 0.04)' : undefined
                }}>
                  <td>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.85rem' }}>
                      {audit.packageCategory}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      {audit.contractorName}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--accent-gold)' }}>
                      {proj?.name} • Code: {audit.id}
                    </div>
                  </td>

                  <td>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                      ₹{(audit.sanctionedBudgetINR / 10000000).toFixed(2)} Cr
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      Rev: ₹{(audit.revisedBudgetINR / 10000000).toFixed(2)} Cr
                    </div>
                  </td>

                  <td>
                    <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      ₹{(audit.actualIncurredINR / 10000000).toFixed(2)} Cr
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      Committed: ₹{(audit.committedPoWoINR / 10000000).toFixed(2)} Cr
                    </div>
                  </td>

                  <td>
                    <div style={{ fontSize: '0.825rem', fontWeight: 600, color: 'var(--accent-teal)' }}>
                      ₹{(audit.estimateToCompleteINR / 10000000).toFixed(2)} Cr
                    </div>
                    <div style={{ fontSize: '0.7rem', color: audit.scheduleDelayMonths > 0 ? '#FB7185' : 'var(--text-muted)' }}>
                      {audit.scheduleDelayMonths > 0 ? `+${audit.scheduleDelayMonths}m delay` : 'On schedule'}
                    </div>
                  </td>

                  <td>
                    <div style={{ fontSize: '0.875rem', fontWeight: 700, color: isOverrun ? '#FB7185' : '#10B981' }}>
                      ₹{(audit.estimateAtCompletionINR / 10000000).toFixed(2)} Cr
                    </div>
                    <div style={{
                      fontSize: '0.725rem',
                      fontWeight: 600,
                      color: isOverrun ? '#FB7185' : '#10B981'
                    }}>
                      {isOverrun
                        ? `Overrun: ₹${(Math.abs(audit.varianceAtCompletionINR) / 10000000).toFixed(2)} Cr`
                        : `Savings: ₹${(audit.varianceAtCompletionINR / 10000000).toFixed(2)} Cr`
                      }
                    </div>
                  </td>

                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.75rem' }}>
                        <span style={{ color: 'var(--text-muted)' }}>CPI:</span>
                        <span style={{
                          fontWeight: 700,
                          color: audit.costPerformanceIndex >= 1.0 ? '#10B981' : audit.costPerformanceIndex >= 0.9 ? '#F59E0B' : '#FB7185'
                        }}>
                          {audit.costPerformanceIndex.toFixed(2)}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.7rem', color: contingencyPercent > 80 ? '#FB7185' : 'var(--text-secondary)' }}>
                        Contingency: {contingencyPercent}% spent (₹{(audit.contingencyConsumedINR / 10000000).toFixed(1)}/₹{(audit.contingencyAllocatedINR / 10000000).toFixed(1)} Cr)
                      </div>
                    </div>
                  </td>

                  <td>
                    <div style={{ fontSize: '0.75rem', lineHeight: 1.4 }}>
                      {audit.unapprovedVariationClaimsINR > 0 && (
                        <div style={{ color: '#FB7185', fontWeight: 500 }}>
                          VO Claims: ₹{(audit.unapprovedVariationClaimsINR / 100000).toFixed(1)}L
                        </div>
                      )}
                      {audit.escalationClaimsPendingINR > 0 && (
                        <div style={{ color: '#A78BFA', fontWeight: 500 }}>
                          WPI Escalation: ₹{(audit.escalationClaimsPendingINR / 100000).toFixed(1)}L
                        </div>
                      )}
                      {audit.unapprovedVariationClaimsINR === 0 && audit.escalationClaimsPendingINR === 0 && (
                        <span style={{ color: 'var(--text-muted)' }}>None</span>
                      )}
                    </div>
                  </td>

                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <RiskBadge rating={audit.riskRating} />
                      <span className={`badge ${
                        audit.seniorAuditorAction === 'BUDGET_FREEZE_RECOMMENDED'
                          ? 'badge-red'
                          : audit.seniorAuditorAction === 'VARIATION_AUDIT_ORDERED'
                          ? 'badge-yellow'
                          : 'badge-green'
                      }`} style={{ fontSize: '0.675rem' }}>
                        {audit.seniorAuditorAction.replace(/_/g, ' ')}
                      </span>
                    </div>
                  </td>

                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        className="btn btn-secondary"
                        style={{ padding: '4px 8px', fontSize: '0.7rem' }}
                        onClick={() => setSelectedAuditForDetail(audit)}
                      >
                        Auditor Notes
                      </button>
                      {audit.riskRating === 'CRITICAL' || audit.riskRating === 'HIGH' ? (
                        <button
                          className="btn btn-primary"
                          style={{ padding: '4px 8px', fontSize: '0.7rem' }}
                          onClick={() => handleEscalateToFinding(audit)}
                        >
                          <AlertOctagon size={12} /> Finding
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Auditor Detail Modal */}
      {selectedAuditForDetail && (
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
            width: 620,
            maxWidth: '92vw',
            padding: '24px',
            boxShadow: 'var(--shadow-lg)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <div>
                <span className="badge badge-gold" style={{ marginBottom: 4, display: 'inline-block' }}>
                  Cost-to-Complete Deep Dive Audit
                </span>
                <h3 style={{ margin: 0, fontSize: '1.2rem' }}>{selectedAuditForDetail.packageCategory}</h3>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Contractor: {selectedAuditForDetail.contractorName}
                </div>
              </div>
              <button
                className="btn btn-secondary"
                style={{ padding: '4px 8px' }}
                onClick={() => setSelectedAuditForDetail(null)}
              >
                ✕
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: '0.825rem' }}>
              <div style={{
                background: 'var(--bg-surface-elevated)',
                padding: '12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)'
              }}>
                <div style={{ fontWeight: 600, color: 'var(--accent-gold)', marginBottom: 4 }}>
                  Senior Auditor Commentary & Findings:
                </div>
                <p style={{ margin: 0, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                  {selectedAuditForDetail.auditObservations}
                </p>
              </div>

              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, 1fr)',
                gap: 12
              }}>
                <div style={{ background: 'var(--bg-surface-elevated)', padding: '10px', borderRadius: 'var(--radius-sm)' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Cost Performance Index (CPI)</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 700, color: selectedAuditForDetail.costPerformanceIndex < 1.0 ? '#FB7185' : '#10B981' }}>
                    {selectedAuditForDetail.costPerformanceIndex.toFixed(2)}
                  </div>
                  <div style={{ fontSize: '0.675rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    EV / AC Ratio (Under 1.0 = cost burn rate exceeding physical progress)
                  </div>
                </div>

                <div style={{ background: 'var(--bg-surface-elevated)', padding: '10px', borderRadius: 'var(--radius-sm)' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Contingency Budget Drawn</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 700, color: '#F59E0B' }}>
                    ₹{(selectedAuditForDetail.contingencyConsumedINR / 10000000).toFixed(2)} / ₹{(selectedAuditForDetail.contingencyAllocatedINR / 10000000).toFixed(2)} Cr
                  </div>
                  <div style={{ fontSize: '0.675rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    {((selectedAuditForDetail.contingencyConsumedINR / selectedAuditForDetail.contingencyAllocatedINR) * 100).toFixed(1)}% drawn down
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label style={{ fontSize: '0.75rem', fontWeight: 600 }}>Senior Audit Directive:</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className={`btn ${selectedAuditForDetail.seniorAuditorAction === 'BUDGET_FREEZE_RECOMMENDED' ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ flex: 1, fontSize: '0.75rem' }}
                    onClick={() => {
                      handleUpdateStatus(selectedAuditForDetail.id, 'BUDGET_FREEZE_RECOMMENDED');
                      setSelectedAuditForDetail(prev => prev ? { ...prev, seniorAuditorAction: 'BUDGET_FREEZE_RECOMMENDED' } : null);
                    }}
                  >
                    Recommend Budget Freeze
                  </button>
                  <button
                    className={`btn ${selectedAuditForDetail.seniorAuditorAction === 'VARIATION_AUDIT_ORDERED' ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ flex: 1, fontSize: '0.75rem' }}
                    onClick={() => {
                      handleUpdateStatus(selectedAuditForDetail.id, 'VARIATION_AUDIT_ORDERED');
                      setSelectedAuditForDetail(prev => prev ? { ...prev, seniorAuditorAction: 'VARIATION_AUDIT_ORDERED' } : null);
                    }}
                  >
                    Order Variation Audit
                  </button>
                  <button
                    className={`btn ${selectedAuditForDetail.seniorAuditorAction === 'ON_TRACK' ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ flex: 1, fontSize: '0.75rem' }}
                    onClick={() => {
                      handleUpdateStatus(selectedAuditForDetail.id, 'ON_TRACK');
                      setSelectedAuditForDetail(prev => prev ? { ...prev, seniorAuditorAction: 'ON_TRACK' } : null);
                    }}
                  >
                    Clear On Track
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
