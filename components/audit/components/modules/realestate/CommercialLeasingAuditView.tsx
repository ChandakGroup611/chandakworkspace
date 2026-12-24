import React from 'react';
import { useAudit } from '../../../context/AuditContext';
import { CommercialLeaseCamAudit } from '../../../types';
import { resolveAuditDepartmentId } from '../../../utils/exportUtils';
import {
  Building2,
  Store,
  DollarSign,
  AlertTriangle,
  CheckCircle2,
  AlertOctagon,
  Percent,
  Receipt,
  Scale
} from 'lucide-react';

export const CommercialLeasingAuditView: React.FC = () => {
  const {
    commercialLeases,
    departments,
    createFinding,
    hasAuditPermission,
    setActiveTab,
    addToast
  } = useAudit();

  const canManageFindings = hasAuditPermission('AUDIT_FINDINGS_MANAGE');

  // Macro KPIs
  const totalLeasedAreaSqFt = commercialLeases.reduce((acc, cl) => acc + cl.leasedCarpetSqFt, 0);
  const totalUnderReportedSalesLakhs = commercialLeases.reduce((acc, cl) => acc + cl.salesUnderReportingVarianceINR, 0) / 100000;
  const totalRecoverableTurnoverRentLakhs = commercialLeases.reduce((acc, cl) => acc + cl.additionalRevShareRecoverableINR, 0) / 100000;

  const handleEscalateToFinding = async (lease: CommercialLeaseCamAudit) => {
    const ok = await createFinding({
      title: `Retail Tenant Turnover Under-Reporting & Revenue Share Deficit: ${lease.tenantName} (${lease.assetName})`,
      departmentId: resolveAuditDepartmentId(departments, 'sales', 'leasing', 'crm'),
      riskRating: 'HIGH',
      criteria: 'Chandak Commercial Lease Agreement Clause 7.2 (Revenue Share Audit & POS API Integration): Tenants operating under revenue-share or hybrid MG models are obligated to furnish true, certified monthly gross sales returns reconciled with GSTR-1 filings. Landlord reserves absolute right to inspect POS terminals and audit GSTR-1 portal records.',
      condition: `Substantive audit of GSTR-1 and POS cash register settlement batches for ${lease.tenantName} at ${lease.assetName} established actual monthly gross sales of ₹${(lease.auditedTenantPosSalesINR / 100000).toFixed(2)} Lakhs, against reported tenant turnover of ₹${(lease.tenantReportedMonthlySalesINR / 100000).toFixed(2)} Lakhs (Under-reporting variance of ₹${(lease.salesUnderReportingVarianceINR / 100000).toFixed(2)} Lakhs). Unbilled additional turnover rent of ₹${(lease.additionalRevShareRecoverableINR / 100000).toFixed(2)} Lakhs is outstanding for recovery.`,
      cause: 'Commercial leasing operations team accepted tenant self-certified email declarations without conducting quarterly cross-verification against tenant official GSTR-1 sales returns.',
      consequence: `Direct revenue leakage of ₹${(lease.additionalRevShareRecoverableINR / 100000).toFixed(2)} Lakhs per month and breakdown of internal controls over anchor tenant revenue share agreements.`,
      correctiveAction: 'Issue immediate Supplementary Turnover Demand Note for unbilled revenue share with 18% penal interest; institute mandatory direct POS/ERP electronic integration for all retail tenants.',
      financialExposureINR: lease.additionalRevShareRecoverableINR * 12, // Annualized
      actionOwnerName: 'Head of Commercial Leasing & Retail Asset Operations'
    });
    if (ok) setActiveTab('FINDINGS_MANAGER');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Banner / Macro KPIs */}
      <div style={{
        background: 'linear-gradient(135deg, var(--bg-surface) 0%, color-mix(in srgb, var(--accent-cyan) 5%, transparent) 100%)',
        border: '1px solid var(--border-medium)',
        borderRadius: 'var(--radius-md)',
        padding: '20px'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span className="badge badge-blue" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <Store size={12} /> Commercial & Retail Asset Audit
              </span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Anchor Revenue Share (% Sales POS Audit) • CAM True-Up Reconciliation
              </span>
            </div>
            <h3 style={{ margin: 0, fontSize: '1.25rem' }}>Commercial Leasing Revenue Share & CAM True-Up Audit</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: 4, maxWidth: 800 }}>
              Independent audit of retail tenant POS cash registers and GSTR-1 returns against declared turnover to capture percentage turnover rent leakages, along with common area maintenance (CAM) cost pool true-up reconciliations.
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
              <Building2 size={14} color="var(--accent-gold)" /> Commercial Area Audited
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--text-primary)' }}>
              {totalLeasedAreaSqFt.toLocaleString()} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Sq.Ft</span>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={14} color="var(--risk-critical)" /> Under-Reported Sales
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--risk-critical)' }}>
              ₹{totalUnderReportedSalesLakhs.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Lakhs</span>
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              POS vs tenant declared returns
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Percent size={14} color="var(--status-pass)" /> Recoverable Turnover Rent
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--status-pass)' }}>
              ₹{totalRecoverableTurnoverRentLakhs.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Lakhs/mo</span>
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Additional revenue share due
            </div>
          </div>
        </div>
      </div>

      {/* Commercial Lease Table */}
      <div className="cal-table-wrapper">
        <table className="cal-table">
          <thead>
            <tr>
              <th>Commercial Asset & Unit</th>
              <th>Tenant & Carpet Area</th>
              <th>Lease Structure & MG Rent</th>
              <th>Tenant Declared Sales</th>
              <th>Audited POS / GSTR-1 Sales</th>
              <th>Turnover Rent Recoverable</th>
              <th>CAM True-Up Status</th>
              <th>Senior Auditor Actions</th>
            </tr>
          </thead>
          <tbody>
            {commercialLeases.map(lease => {
              const isUnderReported = lease.salesUnderReportingVarianceINR > 50000;

              return (
                <tr key={lease.id} style={{
                  backgroundColor: isUnderReported ? 'color-mix(in srgb, var(--risk-critical) 4%, transparent)' : undefined
                }}>
                  <td>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.85rem' }}>
                      {lease.assetName}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--accent-gold)' }}>
                      Unit: {lease.unitCode} • Ref: {lease.id}
                    </div>
                  </td>

                  <td>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{lease.tenantName}</div>
                    <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
                      {lease.leasedCarpetSqFt.toLocaleString()} sq.ft carpet
                    </div>
                  </td>

                  <td>
                    <div style={{ fontSize: '0.8rem' }}>
                      <span className="badge badge-purple" style={{ fontSize: '0.675rem' }}>
                        {lease.leaseStructure.replace(/_/g, ' ')}
                      </span>
                      <div style={{ marginTop: 2 }}>MG: ₹{(lease.monthlyMgRentINR / 100000).toFixed(2)}L • {lease.revSharePercent}%</div>
                    </div>
                  </td>

                  <td>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                      ₹{(lease.tenantReportedMonthlySalesINR / 100000).toFixed(2)} L
                    </div>
                  </td>

                  <td>
                    <div style={{ fontWeight: 700, fontSize: '0.85rem', color: isUnderReported ? 'var(--risk-critical)' : 'var(--status-pass)' }}>
                      ₹{(lease.auditedTenantPosSalesINR / 100000).toFixed(2)} L
                    </div>
                    {isUnderReported && (
                      <div style={{ fontSize: '0.7rem', color: 'var(--risk-critical)' }}>
                        Diff: -₹{(lease.salesUnderReportingVarianceINR / 100000).toFixed(2)} L
                      </div>
                    )}
                  </td>

                  <td>
                    <div style={{
                      fontWeight: 700,
                      fontSize: '0.85rem',
                      color: lease.additionalRevShareRecoverableINR > 0 ? 'var(--status-pass)' : 'var(--text-muted)'
                    }}>
                      ₹{(lease.additionalRevShareRecoverableINR / 1000).toFixed(1)}k /mo
                    </div>
                  </td>

                  <td>
                    <div style={{ fontSize: '0.75rem' }}>
                      <span className={`badge ${
                        lease.camTrueUpStatus === 'CREDIT_DUE_TO_TENANT'
                          ? 'badge-blue'
                          : lease.camTrueUpStatus === 'DEBIT_RECOVERABLE'
                          ? 'badge-yellow'
                          : 'badge-green'
                      }`} style={{ fontSize: '0.675rem' }}>
                        {lease.camTrueUpStatus.replace(/_/g, ' ')}
                      </span>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
                        Adv: ₹{lease.camAdvanceCollectedPerSqFt} vs Act: ₹{lease.actualAuditedCamCostPerSqFt}/sqft
                      </div>
                    </div>
                  </td>

                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {isUnderReported && canManageFindings && (
                        <button
                          className="btn btn-primary"
                          style={{ padding: '4px 8px', fontSize: '0.7rem' }}
                          onClick={() => handleEscalateToFinding(lease)}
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
