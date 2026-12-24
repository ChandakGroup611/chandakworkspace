import React, { useState } from 'react';
import { useAudit } from '../../../context/AuditContext';
import { RealEstateTaxAudit } from '../../../types';
import { resolveAuditDepartmentId } from '../../../utils/exportUtils';
import {
  FileText,
  AlertTriangle,
  CheckCircle2,
  AlertOctagon,
  Percent,
  Receipt,
  Scale,
  ShieldCheck,
  Coins
} from 'lucide-react';

export const RealEstateTaxAuditView: React.FC = () => {
  const {
    realEstateTaxes,
    projects,
    departments,
    selectedProjectId,
    updateRealEstateTax,
    createFinding,
    hasAuditPermission,
    setActiveTab,
    addToast
  } = useAudit();

  const canManageFindings = hasAuditPermission('AUDIT_FINDINGS_MANAGE');

  const [selectedTaxForModal, setSelectedTaxForModal] = useState<RealEstateTaxAudit | null>(null);

  const filteredTaxes = realEstateTaxes.filter(t =>
    selectedProjectId === 'ALL' || t.projectId === selectedProjectId
  );

  // Macro KPIs
  const totalTaxLiabilityCr = filteredTaxes.reduce((acc, t) => acc + t.statutoryLiabilityINR, 0) / 10000000;
  const totalTaxDepositedCr = filteredTaxes.reduce((acc, t) => acc + t.actualDepositedOrDeductedINR, 0) / 10000000;
  const totalShortfallLakhs = filteredTaxes.reduce((acc, t) => acc + t.varianceShortfallINR, 0) / 100000;
  const totalPenalInterestLakhs = filteredTaxes.reduce((acc, t) => acc + t.penalInterestExposureINR, 0) / 100000;
  const highRiskTaxItemsCount = filteredTaxes.filter(t => t.auditStatus === 'DEMAND_NOTICE_RISK' || t.auditStatus === 'SHORTFALL_IDENTIFIED').length;

  const handleEscalateToFinding = async (tax: RealEstateTaxAudit) => {
    const proj = projects.find(p => p.id === tax.projectId);
    const ok = await createFinding({
      title: `Statutory Real Estate Withholding & Tax Deficit: ${tax.taxCategory.replace(/_/g, ' ')} at ${proj?.name || 'Project'}`,
      departmentId: resolveAuditDepartmentId(departments, 'finance', 'account', 'tax'),
      projectId: tax.projectId,
      riskRating: tax.auditStatus === 'DEMAND_NOTICE_RISK' ? 'CRITICAL' : 'HIGH',
      criteria: 'Income Tax Act 1961 Section 194-IA / 194-IC & Central Goods and Services Tax Act 2017 Notification 4/2019-CT(R) and Rule 42/43: Real estate developers must ensure 100% reconciliation of buyer TDS challans (Form 16B) with 26AS, timely reverse charge GST deposit on Development Rights (TDR) prior to OC, and mandatory proportionate ITC reversal for residential units.',
      condition: `Tax audit for ${tax.taxPeriod} identified a statutory liability of ₹${(tax.statutoryLiabilityINR / 100000).toFixed(2)} Lakhs against actual reconciled deposit of ₹${(tax.actualDepositedOrDeductedINR / 100000).toFixed(2)} Lakhs (Shortfall: ₹${(tax.varianceShortfallINR / 100000).toFixed(2)} Lakhs). Accumulated penal interest exposure stands at ₹${(tax.penalInterestExposureINR / 100000).toFixed(2)} Lakhs under Section 201(1A) / Section 50.`,
      cause: 'Accounts & Taxation team lacked real-time API integration with Income Tax TRACES portal and relied on manual spreadsheets to cross-match buyer TDS credits.',
      consequence: `Risk of immediate Departmental summon, bank account attachment, and disallowance of statutory business deductions with additional 100% penalty under Section 271C.`,
      correctiveAction: tax.seniorAuditorRecommendation,
      financialExposureINR: tax.varianceShortfallINR + tax.penalInterestExposureINR,
      actionOwnerName: 'Chief Financial Officer (CFO) & Head of Taxation'
    });
    if (ok) setActiveTab('FINDINGS_MANAGER');
  };

  const getTaxCategoryLabel = (cat: RealEstateTaxAudit['taxCategory']) => {
    switch (cat) {
      case 'GST_RULE_42_43_ITC_REVERSAL':
        return 'GST Rule 42/43 ITC Reversal (OC Receipt)';
      case 'TDS_SEC_194_IA_PROPERTY':
        return 'TDS Sec 194-IA (1% on Property > ₹50L)';
      case 'TDS_SEC_194_IC_JDA':
        return 'TDS Sec 194-IC (10% on JDA Consideration)';
      case 'JDA_TDR_GST_RCM':
        return 'JDA TDR / FSI GST RCM (Notification 4/2019)';
      case 'BOCW_1_PERCENT_CESS':
        return 'BOCW Act 1996 (1% Construction Cess)';
      default:
        return cat;
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Banner / Macro KPIs */}
      <div style={{
        background: 'linear-gradient(135deg, var(--bg-surface) 0%, color-mix(in srgb, var(--risk-medium) 5%, transparent) 100%)',
        border: '1px solid var(--border-medium)',
        borderRadius: 'var(--radius-md)',
        padding: '20px'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span className="badge badge-gold" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <Receipt size={12} /> Senior Finance Taxation Surveillance
              </span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                GST Rule 42/43 • Sec 194-IA Form 16B Matching • JDA TDR Reverse Charge • BOCW Cess
              </span>
            </div>
            <h3 style={{ margin: 0, fontSize: '1.25rem' }}>Real Estate Statutory Taxation & Withholding Audit</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: 4, maxWidth: 800 }}>
              End-to-end statutory tax audit across developer GST ITC apportionment, buyer 194-IA TDS compliance, Joint Development Agreement (JDA) development rights reverse charge, and labor welfare cess.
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
              <Receipt size={14} color="var(--accent-gold)" /> Total Statutory Liability
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--text-primary)' }}>
              ₹{totalTaxLiabilityCr.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Cr</span>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <ShieldCheck size={14} color="var(--status-pass)" /> Reconciled & Deposited
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--status-pass)' }}>
              ₹{totalTaxDepositedCr.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Cr</span>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={14} color="var(--risk-critical)" /> Tax Shortfall Identified
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--risk-critical)' }}>
              ₹{totalShortfallLakhs.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>L</span>
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--risk-critical)', marginTop: 2 }}>
              {highRiskTaxItemsCount} heads requiring remediation
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Coins size={14} color="var(--risk-medium)" /> Penal Interest Exposure
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--risk-medium)' }}>
              ₹{totalPenalInterestLakhs.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>L</span>
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Under Sec 201(1A) & GST Sec 50
            </div>
          </div>
        </div>
      </div>

      {/* Tax Audit Table */}
      <div className="cal-table-wrapper">
        <table className="cal-table">
          <thead>
            <tr>
              <th>Tax Provision & Period</th>
              <th>Project & Applicable Value</th>
              <th>Statutory Rate</th>
              <th>Liability (INR)</th>
              <th>Deposited / Matched</th>
              <th>Shortfall & Penal Interest</th>
              <th>Audit Status</th>
              <th>Senior Auditor Recommendation</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredTaxes.map(tax => {
              const proj = projects.find(p => p.id === tax.projectId);
              const isShortfall = tax.varianceShortfallINR > 0;

              return (
                <tr key={tax.id} style={{
                  backgroundColor: tax.auditStatus === 'DEMAND_NOTICE_RISK' ? 'color-mix(in srgb, var(--risk-critical) 4%, transparent)' : undefined
                }}>
                  <td>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.85rem' }}>
                      {getTaxCategoryLabel(tax.taxCategory)}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      Period: {tax.taxPeriod}
                    </div>
                    {tax.form16BOrChallanRef && (
                      <div style={{ fontSize: '0.7rem', color: 'var(--accent-gold)' }}>
                        Challan Ref: {tax.form16BOrChallanRef}
                      </div>
                    )}
                  </td>

                  <td>
                    <div style={{ fontSize: '0.825rem', fontWeight: 600 }}>{proj?.name}</div>
                    <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
                      Base: ₹{(tax.applicableGrossValueINR / 10000000).toFixed(2)} Cr
                    </div>
                  </td>

                  <td>
                    <span className="badge badge-blue" style={{ fontSize: '0.725rem' }}>
                      {tax.statutoryRatePercent}%
                    </span>
                  </td>

                  <td>
                    <div style={{ fontWeight: 700, fontSize: '0.875rem', color: 'var(--text-primary)' }}>
                      ₹{(tax.statutoryLiabilityINR / 100000).toFixed(2)} L
                    </div>
                  </td>

                  <td>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--status-pass)' }}>
                      ₹{(tax.actualDepositedOrDeductedINR / 100000).toFixed(2)} L
                    </div>
                  </td>

                  <td>
                    {isShortfall ? (
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--risk-critical)' }}>
                          Short: ₹{(tax.varianceShortfallINR / 100000).toFixed(2)} L
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--risk-medium)' }}>
                          Interest: ₹{(tax.penalInterestExposureINR / 100000).toFixed(2)} L
                        </div>
                      </div>
                    ) : (
                      <span style={{ color: 'var(--status-pass)', fontSize: '0.75rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                        <CheckCircle2 size={13} /> Reconciled
                      </span>
                    )}
                  </td>

                  <td>
                    <span className={`badge ${tax.auditStatus === 'DEMAND_NOTICE_RISK'
                        ? 'badge-red'
                        : tax.auditStatus === 'SHORTFALL_IDENTIFIED'
                          ? 'badge-yellow'
                          : 'badge-green'
                      }`} style={{ fontSize: '0.7rem' }}>
                      {tax.auditStatus.replace(/_/g, ' ')}
                    </span>
                  </td>

                  <td>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', maxWidth: 280, lineHeight: 1.4 }}>
                      {tax.seniorAuditorRecommendation}
                    </div>
                  </td>

                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="btn btn-secondary"
                        style={{ padding: '4px 8px', fontSize: '0.7rem' }}
                        onClick={() => setSelectedTaxForModal(tax)}
                      >
                        Notes
                      </button>
                      {isShortfall && canManageFindings && (
                        <button
                          className="btn btn-primary"
                          style={{ padding: '4px 8px', fontSize: '0.7rem' }}
                          onClick={() => handleEscalateToFinding(tax)}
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

      {/* Tax Deep Dive Modal */}
      {selectedTaxForModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'color-mix(in srgb, var(--bg-app) 75%, transparent)',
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
            width: 600,
            maxWidth: '92vw',
            padding: '24px',
            boxShadow: 'var(--shadow-lg)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <div>
                <span className="badge badge-gold" style={{ marginBottom: 4, display: 'inline-block' }}>
                  Statutory Tax Working Paper
                </span>
                <h3 style={{ margin: 0, fontSize: '1.2rem' }}>{getTaxCategoryLabel(selectedTaxForModal.taxCategory)}</h3>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Period: {selectedTaxForModal.taxPeriod} • Ref: {selectedTaxForModal.id}
                </div>
              </div>
              <button
                className="btn btn-secondary"
                style={{ padding: '4px 8px' }}
                onClick={() => setSelectedTaxForModal(null)}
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
                  Senior Auditor Statutory Assessment:
                </div>
                <p style={{ margin: 0, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                  {selectedTaxForModal.detailedSubNotes}
                </p>
              </div>

              <div style={{
                background: 'color-mix(in srgb, var(--risk-critical) 6%, transparent)',
                border: '1px solid color-mix(in srgb, var(--risk-critical) 25%, transparent)',
                padding: '12px',
                borderRadius: 'var(--radius-sm)'
              }}>
                <div style={{ fontWeight: 600, color: 'var(--risk-critical)', marginBottom: 4 }}>
                  Auditor Directive & Mitigation:
                </div>
                <p style={{ margin: 0, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                  {selectedTaxForModal.seniorAuditorRecommendation}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
