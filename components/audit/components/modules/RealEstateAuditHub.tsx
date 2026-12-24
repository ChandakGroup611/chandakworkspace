import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import {
  ContractorRABill,
  MaterialReconciliation,
  LandTitleAndJdaAudit,
  SalesIntegrityAudit,
  HandoverCamAudit
} from '../../types';
import { RiskBadge } from '../common/Badge';
import { ReraComplianceHub } from './ReraComplianceHub';
import { CostToCompleteAuditView } from './realestate/CostToCompleteAuditView';
import { RealEstateTaxAuditView } from './realestate/RealEstateTaxAuditView';
import { LaborCampHseAuditView } from './realestate/LaborCampHseAuditView';
import { CustomerMilestonesAuditView } from './realestate/CustomerMilestonesAuditView';
import { CommercialLeasingAuditView } from './realestate/CommercialLeasingAuditView';
import { Form3SimulatorModal } from './realestate/Form3SimulatorModal';
import { exportContractorBillsToCSV, resolveAuditDepartmentId } from '../../utils/exportUtils';
import { useAuditSearchParamSync, useAuditUrlSubTab } from '../../hooks/useAuditSearchParamSync';
import { AuditLiveSummaryBanner } from '../common/AuditLiveSummaryBanner';

const REAL_ESTATE_SUB_TABS = [
  'RA_BILLS',
  'MATERIAL_RECON',
  'COST_TO_COMPLETE',
  'LAND_JDA',
  'SALES_INTEGRITY',
  'TAX_TDR_COMPLIANCE',
  'LABOR_HSE_AUDIT',
  'CUSTOMER_DEMANDS',
  'COMMERCIAL_LEASING',
  'HANDOVER_CAM',
  'RERA_ESCROW',
] as const;
import {
  HardHat,
  Building,
  Scale,
  Percent,
  KeyRound,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Receipt,
  Coins,
  TrendingDown,
  Hammer,
  AlertOctagon,
  SlidersHorizontal,
  Info,
  Calculator,
  Flame,
  Store,
  FileText,
  Users,
  Download,
  Sigma
} from 'lucide-react';

export const RealEstateAuditHub: React.FC = () => {
  const {
    contractorBills,
    issueBillDebitNote,
    materialReconciliations,
    landJdaAudits,
    salesAudits,
    handoverAudits,
    costToCompletes,
    realEstateTaxes,
    laborAudits,
    milestoneDemands,
    commercialLeases,
    projects,
    departments,
    selectedProjectId,
    createFinding,
    hasAuditPermission,
    setActiveTab,
    addToast,
    openFormulaInspector
  } = useAudit();

  const canRealEstate = hasAuditPermission('AUDIT_REAL_ESTATE');
  const canManageFindings = hasAuditPermission('AUDIT_FINDINGS_MANAGE');

  const [activeSubTab, setActiveSubTab] = useState<
    | 'RA_BILLS'
    | 'MATERIAL_RECON'
    | 'COST_TO_COMPLETE'
    | 'LAND_JDA'
    | 'SALES_INTEGRITY'
    | 'TAX_TDR_COMPLIANCE'
    | 'LABOR_HSE_AUDIT'
    | 'CUSTOMER_DEMANDS'
    | 'COMMERCIAL_LEASING'
    | 'HANDOVER_CAM'
    | 'RERA_ESCROW'
  >('RA_BILLS');

  useAuditSearchParamSync('tab', REAL_ESTATE_SUB_TABS, setActiveSubTab, 'RA_BILLS');
  const selectSubTab = useAuditUrlSubTab('tab', 'RA_BILLS', setActiveSubTab);

  const [isForm3SimulatorOpen, setIsForm3SimulatorOpen] = useState(false);

  // Filter states
  const [billPackageFilter, setBillPackageFilter] = useState<string>('ALL');
  const [selectedBillForModal, setSelectedBillForModal] = useState<ContractorRABill | null>(null);
  const [debitAmountInput, setDebitAmountInput] = useState<number>(0);
  const [debitReasonInput, setDebitReasonInput] = useState<string>('');
  const [showDebitModal, setShowDebitModal] = useState<boolean>(false);

  // Filtered datasets based on selected project
  const filteredBills = contractorBills.filter(b => {
    const matchesProject = selectedProjectId === 'ALL' || b.projectId === selectedProjectId;
    const matchesPackage = billPackageFilter === 'ALL' || b.packageCategory === billPackageFilter;
    return matchesProject && matchesPackage;
  });

  const filteredRecon = materialReconciliations.filter(m => {
    return selectedProjectId === 'ALL' || m.projectId === selectedProjectId;
  });

  const filteredLand = landJdaAudits;
  const filteredSales = salesAudits.filter(s => {
    return selectedProjectId === 'ALL' || s.projectId === selectedProjectId;
  });

  const filteredHandover = handoverAudits.filter(h => {
    return selectedProjectId === 'ALL' || h.projectId === selectedProjectId;
  });

  // KPI Calculations
  const totalBilledGrossCr = contractorBills.reduce((acc, b) => acc + b.grossAmountINR, 0) / 10000000;
  const totalDebitNotesINR = contractorBills.reduce((acc, b) => acc + (b.debitNoteIssuedINR || 0), 0);
  const totalMaterialVarianceExposure = materialReconciliations.reduce((acc, m) => acc + m.financialExposureINR, 0);
  const flaggedSalesOverrides = salesAudits.filter(s => s.doaCompliance === 'UNAUTHORIZED_OVERRIDE').length;
  const heldBillsCount = contractorBills.filter(b => b.auditConclusion === 'HELD_RECOVERY_DEBIT_NOTE' || b.auditConclusion === 'UNDER_AUDIT_QUERY').length;
  const totalCtcOverrunCr = costToCompletes.reduce((acc, c) => acc + (c.varianceAtCompletionINR < 0 ? Math.abs(c.varianceAtCompletionINR) : 0), 0) / 10000000;
  const totalGhostWorkers = laborAudits.reduce((acc, l) => acc + (l.ghostLaborVarianceCount > 0 ? l.ghostLaborVarianceCount : 0), 0);
  const totalTaxShortfallLakhs = realEstateTaxes.reduce((acc, t) => acc + t.varianceShortfallINR, 0) / 100000;

  const handleEscalateBillToFinding = async (bill: ContractorRABill) => {
    const proj = projects.find(p => p.id === bill.projectId);
    const ok = await createFinding({
      title: `Contractor RA Bill Discrepancy & JMR Overbilling: ${bill.contractorName} (${bill.billNumber})`,
      departmentId: resolveAuditDepartmentId(departments, 'finance', 'account', 'qs', 'civil'),
      projectId: bill.projectId,
      riskRating: 'HIGH',
      criteria: 'ICAI Technical Guide on Internal Audit of Construction Enterprises & Chandak Standard Works Contract Clause 14: Contractor RA bills must strictly match joint physical laser measurement records (JMR), approved BOQ line-item rates, and mandatory statutory remittances (PF/ESIC electronic challans).',
      condition: `During verification of Bill #${bill.billNumber} for ${proj?.name || 'Project'}, JMR review revealed overbilling of ${bill.jmrVerification.discrepancyAreaSqM} sq.m plastering (${bill.jmrVerification.remarks}). Additionally, ${bill.rateBoqVerification.deviationItemsCount} unapproved extra items totaling ₹${(bill.rateBoqVerification.unapprovedExtraAmountINR / 100000).toFixed(2)} Lakhs were claimed without prior Variation Order sign-off.`,
      cause: 'Project execution site engineers failed to carry out joint pre-billing measurements with contractor surveyor prior to submitting certified bill to Central Accounts Payable.',
      consequence: `Direct cash leakage and premature disbursement without contractual entitlement. Risk of contractor insolvency prior to recovery of excess billings (Financial exposure: ₹${((bill.rateBoqVerification.unapprovedExtraAmountINR + (bill.jmrVerification.discrepancyAreaSqM * 3000)) / 100000).toFixed(2)} Lakhs).`,
      correctiveAction: 'Immediate issuance and ledger debit of Recovery Debit Note; withhold balance payments pending physical re-measurement; initiate disciplinary notice to Site Quantity Surveyor.',
      financialExposureINR: bill.rateBoqVerification.unapprovedExtraAmountINR + (bill.jmrVerification.discrepancyAreaSqM * 3000),
      actionOwnerName: 'VP — Contracts & Quantity Surveying'
    });
    if (ok) setActiveTab('FINDINGS_MANAGER');
  };

  const handleEscalateMaterialToFinding = async (recon: MaterialReconciliation) => {
    const proj = projects.find(p => p.id === recon.projectId);
    const ok = await createFinding({
      title: `Excessive Material Wastage & Scrap Leakage: ${recon.materialType} at ${proj?.name || 'Project'}`,
      departmentId: resolveAuditDepartmentId(departments, 'finance', 'account', 'proc', 'civil'),
      projectId: recon.projectId,
      riskRating: 'HIGH',
      criteria: `IS 1786 / IS 456 & Chandak SOP-PROC-04: Allowable structural consumption variance must not exceed ${recon.allowableTolerancePercent}% of theoretical Bar Bending Schedule (BBS) / Mix Design. Any excess consumption beyond tolerance is contractually recoverable from the civil contractor.`,
      condition: `Actual consumption of ${recon.materialType} on ${recon.structuralElement} was ${recon.actualConsumption} ${recon.unitOfMeasure} against theoretical design requirement of ${recon.theoreticalDesignQty} ${recon.unitOfMeasure} (Variance: +${recon.variancePercent}% vs allowable ${recon.allowableTolerancePercent}%). Excess wastage of ${recon.excessWastageQty} ${recon.unitOfMeasure} resulted in financial exposure of ₹${(recon.financialExposureINR / 100000).toFixed(2)} Lakhs with un-reconciled site scrap generation.`,
      cause: 'Inefficient cutting and bending practices at site workshop, lack of bar optimization software, and absence of weighbridge scrap disposal vouchers.',
      consequence: `Unbudgeted cost overrun on structural package of ₹${(recon.financialExposureINR / 100000).toFixed(2)} Lakhs and suspected illicit scrap leakage from site storage yards.`,
      correctiveAction: `Execute debit note of ₹${(recon.financialExposureINR / 100000).toFixed(2)} Lakhs against contractor running account bill; mandate off-site automated rebar cut & bend; institute daily scrap tally reconciliation.`,
      financialExposureINR: recon.financialExposureINR,
      actionOwnerName: 'Chief Project Officer (CPO)'
    });
    if (ok) setActiveTab('FINDINGS_MANAGER');
  };

  const handleExecuteDebitNote = () => {
    if (!selectedBillForModal || debitAmountInput <= 0) {
      addToast('Invalid Input', 'Please enter a valid debit note amount', 'ERROR');
      return;
    }
    issueBillDebitNote(selectedBillForModal.id, debitAmountInput, debitReasonInput || 'Audit recovery for JMR discrepancy and material excess');
    setShowDebitModal(false);
    setSelectedBillForModal(null);
    setDebitAmountInput(0);
    setDebitReasonInput('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* Header Banner */}
      <div style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-medium)',
        borderRadius: 'var(--radius-md)',
        padding: '24px',
        position: 'relative',
        overflow: 'hidden'
      }}>
        <div style={{
          position: 'absolute',
          right: -30,
          top: -30,
          width: 180,
          height: 180,
          background: 'radial-gradient(circle, color-mix(in srgb, var(--accent-gold) 12%, transparent) 0%, transparent 70%)',
          borderRadius: '50%',
          pointerEvents: 'none'
        }} />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <span className="badge badge-gold" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <HardHat size={13} /> Real Estate Senior Audit Practice
              </span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                ICAI Real Estate Standards • RERA Sec 4(2)(l)(D) • MahaRERA Circulars • SOP Governance
              </span>
            </div>
            <h2 style={{ fontSize: '1.75rem', margin: 0, letterSpacing: '-0.02em' }}>
              Real Estate Specialized Internal Audit Hub
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: 4, maxWidth: 840 }}>
              End-to-end technical, operational, and commercial audit surveillance across EPC contractor RA bills, Bar Bending Schedule (BBS) material yield reconciliations, land title due diligence, sales discount matrices, and society CAM escrow separation.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button
              className="btn btn-secondary"
              onClick={() => openFormulaInspector(activeSubTab === 'MATERIAL_RECON' ? 'STEEL_BBS_YIELD' : 'RA_BILL_NET')}
              style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem' }}
              title="Inspect step-by-step mathematical proof & deduction algorithms"
            >
              <Sigma size={15} color="var(--accent-cyan)" />
              <span>Formula Proof</span>
            </button>

            <button
              className="btn btn-secondary"
              onClick={() => {
                exportContractorBillsToCSV(filteredBills);
                addToast('RA Bills Exported', `Exported ${filteredBills.length} contractor billing records to CSV.`, 'SUCCESS');
              }}
              style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem' }}
              title="Download full RA bill audit schedule in CSV"
            >
              <Download size={15} />
              <span>Export CSV</span>
            </button>

            <button
              className="btn btn-primary"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontWeight: 700
              }}
              onClick={() => setIsForm3SimulatorOpen(true)}
            >
              <Calculator size={16} />
              <span>MahaRERA Form 3 Simulator</span>
            </button>

            <div style={{
              background: 'var(--bg-surface-elevated)',
              padding: '6px 12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-subtle)',
              textAlign: 'right'
            }}>
              <div style={{ fontSize: '0.625rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Audited Scope</div>
              <div style={{ fontWeight: 700, color: 'var(--accent-cyan)', fontSize: '0.8rem' }}>
                {selectedProjectId === 'ALL' ? '🏢 All Developments' : `📍 ${projects.find(p => p.id === selectedProjectId)?.name}`}
              </div>
            </div>
          </div>
        </div>

        {/* Real Estate Audit Macro Metrics Bar */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 14,
          marginTop: 24,
          paddingTop: 20,
          borderTop: '1px solid var(--border-subtle)'
        }}>
          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Receipt size={14} color="var(--accent-gold)" /> RA Bills Under Audit
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--text-primary)' }}>
              ₹{totalBilledGrossCr.toFixed(2)} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)' }}>Cr</span>
            </div>
            <div style={{ fontSize: '0.675rem', color: heldBillsCount > 0 ? 'var(--risk-critical)' : 'var(--text-secondary)', marginTop: 2 }}>
              {heldBillsCount} bills held for audit recovery
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <TrendingDown size={14} color="var(--risk-medium)" /> Audit Debit Notes
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--risk-medium)' }}>
              ₹{(totalDebitNotesINR / 100000).toFixed(2)} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)' }}>L</span>
            </div>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Adjusted directly from gross payables
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Flame size={14} color="var(--risk-critical)" /> CTC Budget Overruns
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--risk-critical)' }}>
              ₹{totalCtcOverrunCr.toFixed(2)} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)' }}>Cr</span>
            </div>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              EAC variance across packages
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Users size={14} color="var(--risk-critical)" /> Ghost Workers Flagged
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--risk-critical)' }}>
              {totalGhostWorkers} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)' }}>Workers</span>
            </div>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Biometric turnstile vs billed variance
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <FileText size={14} color="var(--chart-6)" /> Tax Shortfall Deficit
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: 'var(--chart-6)' }}>
              ₹{totalTaxShortfallLakhs.toFixed(2)} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)' }}>L</span>
            </div>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Rule 42/43 & Sec 194-IA TDS
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Percent size={14} color="var(--accent-cyan)" /> Sales Pricing Overrides
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 4, color: flaggedSalesOverrides > 0 ? 'var(--risk-critical)' : 'var(--status-pass)' }}>
              {flaggedSalesOverrides} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)' }}>Exceptions</span>
            </div>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Discounts beyond DoA authority
            </div>
          </div>
        </div>
      </div>

      <AuditLiveSummaryBanner
        title="Live engineering, RERA & Salesforce checks"
        ruleFilter={(r) =>
          r.ruleKey.startsWith('CTC_') ||
          r.ruleKey.startsWith('LEASE_') ||
          r.ruleKey.startsWith('SF_') ||
          r.ruleKey.startsWith('RERA_')
        }
      />

      {/* Navigation Sub-Tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--border-medium)', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>
        <button
          className={`btn ${activeSubTab === 'RA_BILLS' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => selectSubTab('RA_BILLS')}
          style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', fontSize: '0.8rem' }}
        >
          <Receipt size={14} />
          <span>RA Bills & JMR ({contractorBills.length})</span>
        </button>

        <button
          className={`btn ${activeSubTab === 'MATERIAL_RECON' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => selectSubTab('MATERIAL_RECON')}
          style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', fontSize: '0.8rem' }}
        >
          <Scale size={14} />
          <span>Material & BBS Yield ({materialReconciliations.length})</span>
        </button>

        <button
          className={`btn ${activeSubTab === 'COST_TO_COMPLETE' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => selectSubTab('COST_TO_COMPLETE')}
          style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', fontSize: '0.8rem' }}
        >
          <Flame size={14} color="var(--risk-critical)" />
          <span>Cost-to-Complete & EAC ({costToCompletes.length})</span>
        </button>

        <button
          className={`btn ${activeSubTab === 'LAND_JDA' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => selectSubTab('LAND_JDA')}
          style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', fontSize: '0.8rem' }}
        >
          <Building size={14} />
          <span>Land Title & JDA ({landJdaAudits.length})</span>
        </button>

        <button
          className={`btn ${activeSubTab === 'SALES_INTEGRITY' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => selectSubTab('SALES_INTEGRITY')}
          style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', fontSize: '0.8rem' }}
        >
          <Percent size={14} />
          <span>Sales & Brokerage ({salesAudits.length})</span>
        </button>

        <button
          className={`btn ${activeSubTab === 'TAX_TDR_COMPLIANCE' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => selectSubTab('TAX_TDR_COMPLIANCE')}
          style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', fontSize: '0.8rem' }}
        >
          <FileText size={14} />
          <span>Tax & 194-IA TDS ({realEstateTaxes.length})</span>
        </button>

        <button
          className={`btn ${activeSubTab === 'LABOR_HSE_AUDIT' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => selectSubTab('LABOR_HSE_AUDIT')}
          style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', fontSize: '0.8rem' }}
        >
          <Users size={14} />
          <span>Labor & Biometrics ({laborAudits.length})</span>
        </button>

        <button
          className={`btn ${activeSubTab === 'CUSTOMER_DEMANDS' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => selectSubTab('CUSTOMER_DEMANDS')}
          style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', fontSize: '0.8rem' }}
        >
          <Coins size={14} />
          <span>Milestone Demands ({milestoneDemands.length})</span>
        </button>

        <button
          className={`btn ${activeSubTab === 'COMMERCIAL_LEASING' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => selectSubTab('COMMERCIAL_LEASING')}
          style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', fontSize: '0.8rem' }}
        >
          <Store size={14} />
          <span>Retail Leasing & CAM ({commercialLeases.length})</span>
        </button>

        <button
          className={`btn ${activeSubTab === 'HANDOVER_CAM' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => selectSubTab('HANDOVER_CAM')}
          style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', fontSize: '0.8rem' }}
        >
          <KeyRound size={14} />
          <span>Handover & CAM ({handoverAudits.length})</span>
        </button>

        <button
          className={`btn ${activeSubTab === 'RERA_ESCROW' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => selectSubTab('RERA_ESCROW')}
          style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', fontSize: '0.8rem' }}
        >
          <ShieldCheck size={14} />
          <span>RERA Escrow Ledger</span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* SUB-TAB 1: CONTRACTOR RA BILLS & MEASUREMENT AUDIT                        */}
      {/* ========================================================================= */}
      {activeSubTab === 'RA_BILLS' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Filter Bar */}
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'var(--bg-surface)',
            padding: '14px 20px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-medium)',
            flexWrap: 'wrap',
            gap: 12
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <SlidersHorizontal size={16} color="var(--accent-gold)" />
              <span style={{ fontSize: '0.825rem', fontWeight: 600 }}>Filter Package:</span>
              <select
                value={billPackageFilter}
                onChange={e => setBillPackageFilter(e.target.value)}
                style={{
                  background: 'var(--bg-surface-elevated)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-primary)',
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '0.8rem'
                }}
              >
                <option value="ALL">All Contractor Packages ({contractorBills.length})</option>
                <option value="CIVIL_STRUCTURE">Civil & Structural Works</option>
                <option value="MEP">MEP, Electrical & PHE</option>
                <option value="FINISHING">Flooring & Finishing</option>
                <option value="FACADE_ALUMINUM">Façade & Aluminum Glazing</option>
              </select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              <span>Showing {filteredBills.length} contractor bills under audit</span>
            </div>
          </div>

          {/* RA Bills Table */}
          <div className="cal-table-wrapper">
            <table className="cal-table">
              <thead>
                <tr>
                  <th>Bill Details & Contractor</th>
                  <th>Project & Package</th>
                  <th>Gross Billed (INR)</th>
                  <th>Contractual Deductions</th>
                  <th>Net Payable (INR)</th>
                  <th>JMR & BOQ Check</th>
                  <th>Statutory & QA Compliance</th>
                  <th>Audit Conclusion</th>
                  <th>Senior Auditor Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredBills.map(bill => {
                  const proj = projects.find(p => p.id === bill.projectId);
                  const totalDeductions = bill.advanceDeductionINR + bill.retentionDeductionINR + bill.statutoryTdsGstINR + bill.labourCessINR + (bill.debitNoteIssuedINR || 0);

                  return (
                    <tr key={bill.id} style={{
                      backgroundColor: bill.auditConclusion === 'HELD_RECOVERY_DEBIT_NOTE' ? 'color-mix(in srgb, var(--risk-critical) 5%, transparent)' : undefined
                    }}>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.875rem' }}>
                          {bill.billNumber}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          {bill.contractorName}
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                          WO: {bill.workOrderRef} • {bill.billDate}
                        </div>
                      </td>

                      <td>
                        <div style={{ fontWeight: 500, fontSize: '0.825rem' }}>{proj?.name || bill.projectId}</div>
                        <span className="badge badge-blue" style={{ fontSize: '0.675rem', marginTop: 4 }}>
                          {bill.packageCategory.replace('_', ' ')}
                        </span>
                      </td>

                      <td>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                          ₹{(bill.grossAmountINR / 100000).toFixed(2)} L
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          Cumul: ₹{(bill.previousBilledINR / 10000000).toFixed(2)} Cr
                        </div>
                      </td>

                      <td>
                        <div style={{ fontSize: '0.75rem', lineHeight: 1.4 }}>
                          <div>Adv Recovery: ₹{(bill.advanceDeductionINR / 100000).toFixed(2)} L</div>
                          <div>Retention 5%: ₹{(bill.retentionDeductionINR / 100000).toFixed(2)} L</div>
                          <div>TDS/GST 4%: ₹{(bill.statutoryTdsGstINR / 100000).toFixed(2)} L</div>
                          <div>Labour Cess 1%: ₹{(bill.labourCessINR / 100000).toFixed(2)} L</div>
                          {bill.debitNoteIssuedINR ? (
                            <div style={{ color: 'var(--risk-critical)', fontWeight: 600 }}>
                              Debit Note: -₹{(bill.debitNoteIssuedINR / 100000).toFixed(2)} L ({bill.debitNoteRef})
                            </div>
                          ) : null}
                        </div>
                      </td>

                      <td>
                        <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--accent-gold)' }}>
                          ₹{((bill.grossAmountINR - totalDeductions) / 100000).toFixed(2)} L
                        </div>
                      </td>

                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <span style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: '0.725rem',
                            color: bill.jmrVerification.isVerified ? 'var(--status-pass)' : 'var(--risk-critical)',
                            fontWeight: 600
                          }}>
                            {bill.jmrVerification.isVerified ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                            {bill.jmrVerification.isVerified ? 'JMR Verified' : `JMR Var: ${bill.jmrVerification.discrepancyAreaSqM} sqm`}
                          </span>

                          <span style={{
                            fontSize: '0.7rem',
                            color: bill.rateBoqVerification.isBoqMatched ? 'var(--text-muted)' : 'var(--risk-critical)'
                          }}>
                            {bill.rateBoqVerification.isBoqMatched
                              ? 'BOQ Rates Matched'
                              : `${bill.rateBoqVerification.deviationItemsCount} Unapproved Extras (₹${(bill.rateBoqVerification.unapprovedExtraAmountINR / 100000).toFixed(1)}L)`
                            }
                          </span>
                        </div>
                      </td>

                      <td>
                        <div style={{ fontSize: '0.725rem', display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <div style={{ color: bill.statutoryCompliance.pfChallanVerified ? 'var(--status-pass)' : 'var(--risk-critical)' }}>
                            {bill.statutoryCompliance.pfChallanVerified ? '✓ PF/ESIC Remitted' : '✗ PF/ESIC Missing'}
                          </div>
                          <div style={{ color: bill.qualityClearance.cubeTestReportPass ? 'var(--status-pass)' : 'var(--risk-critical)' }}>
                            {bill.qualityClearance.cubeTestReportPass ? '✓ Cube Test Cleared' : '✗ QA Cube Failed'}
                          </div>
                        </div>
                      </td>

                      <td>
                        <span style={{
                          padding: '3px 8px',
                          borderRadius: 4,
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          background:
                            bill.auditConclusion === 'VERIFIED_CLEAR' ? 'var(--risk-low-subtle)' :
                              bill.auditConclusion === 'HELD_RECOVERY_DEBIT_NOTE' ? 'var(--risk-critical-subtle)' : 'var(--risk-high-subtle)',
                          color:
                            bill.auditConclusion === 'VERIFIED_CLEAR' ? 'var(--status-pass)' :
                              bill.auditConclusion === 'HELD_RECOVERY_DEBIT_NOTE' ? 'var(--risk-critical)' : 'var(--risk-medium)'
                        }}>
                          {bill.auditConclusion.replace(/_/g, ' ')}
                        </span>
                      </td>

                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {canRealEstate && (
                            <button
                              className="btn btn-secondary"
                              style={{ padding: '4px 8px', fontSize: '0.725rem', width: '100%', justifyContent: 'center' }}
                              onClick={() => {
                                setSelectedBillForModal(bill);
                                setDebitAmountInput(bill.rateBoqVerification.unapprovedExtraAmountINR || 500000);
                                setDebitReasonInput(`JMR discrepancy of ${bill.jmrVerification.discrepancyAreaSqM} sqm and unapproved extra items`);
                                setShowDebitModal(true);
                              }}
                            >
                              <Coins size={12} color="var(--accent-gold)" />
                              <span>Issue Debit Note</span>
                            </button>
                          )}

                          {canManageFindings && (
                            <button
                              className="btn btn-secondary"
                              style={{ padding: '4px 8px', fontSize: '0.725rem', width: '100%', justifyContent: 'center', color: 'var(--risk-critical)' }}
                              onClick={() => handleEscalateBillToFinding(bill)}
                            >
                              <AlertOctagon size={12} />
                              <span>Escalate Finding</span>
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

          {/* Audit Notes Legend */}
          <div style={{
            background: 'var(--bg-surface-elevated)',
            padding: '16px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-subtle)',
            fontSize: '0.775rem',
            color: 'var(--text-secondary)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--accent-gold)', fontWeight: 600, marginBottom: 4 }}>
              <Info size={15} /> Senior Real Estate Audit Methodology — Contractor RA Bill Protocol:
            </div>
            <div>
              1. <strong>3-Way Matching</strong>: Measurement Book (MB) physical entries must be cross-verified against Good For Construction (GFC) drawings and Work Order BOQ unit rates.
              2. <strong>Statutory Withholdings</strong>: Mobilization advance must be recovered pro-rata (usually 10-15%), Retention money (5%) held for Defect Liability Period (DLP), 1% BOCW Labour Cess deducted and remitted to Government Board.
              3. <strong>Labour Laws</strong>: Contractor must furnish electronic ECR challans for PF and ESIC along with bank transfer proof of wage payments before bill clearance.
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 2: THEORETICAL VS ACTUAL MATERIAL RECONCILIATION                   */}
      {/* ========================================================================= */}
      {activeSubTab === 'MATERIAL_RECON' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="cal-table-wrapper">
            <table className="cal-table">
              <thead>
                <tr>
                  <th>Material & Scope</th>
                  <th>Project & Structural Element</th>
                  <th>Theoretical Design Qty (BBS)</th>
                  <th>Actual Consumption</th>
                  <th>Variance % & Allowable Tolerance</th>
                  <th>Excess Wastage</th>
                  <th>Financial Exposure (INR)</th>
                  <th>Audit Recovery Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRecon.map(recon => {
                  const proj = projects.find(p => p.id === recon.projectId);
                  const isExcess = recon.variancePercent > recon.allowableTolerancePercent;

                  return (
                    <tr key={recon.id} style={{
                      backgroundColor: isExcess ? 'color-mix(in srgb, var(--risk-critical) 5%, transparent)' : undefined
                    }}>
                      <td>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                          {recon.materialType.replace(/_/g, ' ')}
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          Unit: {recon.unitOfMeasure}
                        </div>
                      </td>

                      <td>
                        <div style={{ fontWeight: 500, fontSize: '0.825rem' }}>{proj?.name}</div>
                        <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)' }}>
                          {recon.structuralElement}
                        </div>
                      </td>

                      <td>
                        <div style={{ fontWeight: 600, fontFamily: 'var(--font-mono)' }}>
                          {recon.theoreticalDesignQty.toLocaleString()} {recon.unitOfMeasure}
                        </div>
                        <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>
                          Per Bar Bending Schedule
                        </div>
                      </td>

                      <td>
                        <div style={{ fontWeight: 600, fontFamily: 'var(--font-mono)', color: isExcess ? 'var(--risk-critical)' : 'var(--text-primary)' }}>
                          {recon.actualConsumption.toLocaleString()} {recon.unitOfMeasure}
                        </div>
                        <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>
                          Per Site GRN / Issue slips
                        </div>
                      </td>

                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{
                            fontWeight: 700,
                            color: isExcess ? 'var(--risk-critical)' : 'var(--status-pass)'
                          }}>
                            {recon.variancePercent > 0 ? `+${recon.variancePercent}%` : `${recon.variancePercent}%`}
                          </span>
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                            (Tol: {recon.allowableTolerancePercent}%)
                          </span>
                        </div>
                        {isExcess && (
                          <div style={{ fontSize: '0.675rem', color: 'var(--risk-critical)', fontWeight: 600 }}>
                            Over-tolerance by +{(recon.variancePercent - recon.allowableTolerancePercent).toFixed(2)}%
                          </div>
                        )}
                      </td>

                      <td>
                        <div style={{ fontWeight: 600, color: isExcess ? 'var(--risk-critical)' : 'var(--text-muted)' }}>
                          {recon.excessWastageQty > 0 ? `${recon.excessWastageQty} ${recon.unitOfMeasure}` : 'Nil'}
                        </div>
                        {recon.scrapRealizedQty > 0 && (
                          <div style={{ fontSize: '0.675rem', color: 'var(--status-pass)' }}>
                            Scrap auction: {recon.scrapRealizedQty} MT (₹{(recon.scrapRealizedINR / 100000).toFixed(1)}L)
                          </div>
                        )}
                      </td>

                      <td>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem', color: isExcess ? 'var(--risk-critical)' : 'var(--status-pass)' }}>
                          ₹{(recon.financialExposureINR / 100000).toFixed(2)} Lakhs
                        </div>
                      </td>

                      <td>
                        <span style={{
                          padding: '3px 8px',
                          borderRadius: 4,
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          background:
                            recon.auditStatus === 'PASS_WITHIN_TOLERANCE' ? 'var(--risk-low-subtle)' :
                              recon.auditStatus === 'DEBIT_NOTE_EXECUTED' ? 'color-mix(in srgb, var(--status-pass) 15%, transparent)' : 'var(--risk-critical-subtle)',
                          color:
                            recon.auditStatus === 'PASS_WITHIN_TOLERANCE' ? 'var(--status-pass)' :
                              recon.auditStatus === 'DEBIT_NOTE_EXECUTED' ? 'var(--status-pass)' : 'var(--risk-critical)'
                        }}>
                          {recon.auditStatus.replace(/_/g, ' ')}
                        </span>
                        {recon.recoveryDebitNoteRef && (
                          <div style={{ fontSize: '0.675rem', color: 'var(--accent-gold)', marginTop: 2, fontFamily: 'var(--font-mono)' }}>
                            {recon.recoveryDebitNoteRef}
                          </div>
                        )}
                      </td>

                      <td>
                        {isExcess ? (
                          <button
                            className="btn btn-secondary"
                            style={{ padding: '4px 8px', fontSize: '0.725rem', color: 'var(--risk-critical)' }}
                            onClick={() => handleEscalateMaterialToFinding(recon)}
                          >
                            <AlertOctagon size={12} />
                            <span>Escalate Finding</span>
                          </button>
                        ) : (
                          <span style={{ fontSize: '0.75rem', color: 'var(--status-pass)', display: 'flex', alignItems: 'center', gap: 4 }}>
                            <CheckCircle2 size={13} /> Verified
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Theoretical Material Methodology Card */}
          <div style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-medium)',
            padding: '18px 22px',
            borderRadius: 'var(--radius-sm)'
          }}>
            <h4 style={{ margin: '0 0 8px', fontSize: '0.9rem', color: 'var(--accent-gold)' }}>
              Standard Real Estate Material Yield Formulas & Tolerance Thresholds
            </h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, fontSize: '0.775rem' }}>
              <div>
                <strong>TMT Rebar Steel (IS 1786 / IS 456)</strong>
                <p style={{ color: 'var(--text-secondary)', margin: '4px 0 0' }}>
                  Theoretical weight = (D² / 162) × Length in meters. Max permissible site cutting wastage tolerance is <strong>2.5%</strong>. All off-cut scrap &gt; 1m must be accounted and auctioned through centralized tender.
                </p>
              </div>
              <div>
                <strong>Ready Mix Concrete M30 / M40</strong>
                <p style={{ color: 'var(--text-secondary)', margin: '4px 0 0' }}>
                  Tolerance margin is <strong>2.0%</strong> accounting for formwork minor bulges and pump line transit washouts. Concrete cube test 7-day and 28-day strength must be certified by NABL lab.
                </p>
              </div>
              <div>
                <strong>Vitrified Tiles & Marbles</strong>
                <p style={{ color: 'var(--text-secondary)', margin: '4px 0 0' }}>
                  Allowable cutting & skirting wastage is <strong>3.5% to 4.0%</strong> for vitrified tiles and 5.0% for natural Italian marble slabs. Breakage due to improper site handling is strictly debited to contractor.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 3: LAND TITLE, JDA & LIAISON AUDIT                                 */}
      {/* ========================================================================= */}
      {activeSubTab === 'LAND_JDA' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="cal-table-wrapper">
            <table className="cal-table">
              <thead>
                <tr>
                  <th>Parcel Code & Location</th>
                  <th>Survey / CTS Details</th>
                  <th>Deal Structure & Area</th>
                  <th>Total Consideration</th>
                  <th>30-Yr Title Search & 7/12</th>
                  <th>Landowner Share Reconciliation</th>
                  <th>Municipal Approvals Tracker</th>
                  <th>Risk Rating</th>
                  <th>Senior Auditor Observation</th>
                </tr>
              </thead>
              <tbody>
                {filteredLand.map(land => (
                  <tr key={land.id}>
                    <td>
                      <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{land.parcelCode}</div>
                      <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)' }}>{land.location}</div>
                    </td>

                    <td>
                      <div style={{ fontSize: '0.75rem', fontFamily: 'var(--font-mono)' }}>{land.surveyNumber}</div>
                      <span className="badge badge-gold" style={{ fontSize: '0.65rem', marginTop: 4 }}>
                        {land.mutationExtractStatus.replace(/_/g, ' ')}
                      </span>
                    </td>

                    <td>
                      <div style={{ fontWeight: 600, fontSize: '0.825rem' }}>{land.dealStructure.replace(/_/g, ' ')}</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{land.landAreaAcres} Acres</div>
                    </td>

                    <td>
                      <div style={{ fontWeight: 700, fontSize: '0.875rem' }}>₹{land.totalConsiderationCr} Cr</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Paid: ₹{land.paidToDateCr} Cr</div>
                    </td>

                    <td>
                      <div style={{ fontSize: '0.725rem' }}>
                        <div style={{ color: land.titleClearCertificateIssued ? 'var(--status-pass)' : 'var(--risk-critical)', fontWeight: 600 }}>
                          {land.titleClearCertificateIssued ? `✓ ${land.titleSearchPeriodYears}-Yr Title Clear` : '✗ Title Encumbered'}
                        </div>
                        <div style={{ color: 'var(--text-muted)', fontSize: '0.675rem' }}>{land.titleSearchAdvocate}</div>
                        {land.publicNoticeObjectionsCount > 0 && (
                          <div style={{ color: 'var(--risk-medium)', fontSize: '0.675rem' }}>
                            {land.publicNoticeObjectionsCount} Notice Objections
                          </div>
                        )}
                      </div>
                    </td>

                    <td>
                      <div style={{ fontSize: '0.725rem' }}>
                        <div>Entitlement: {land.landownerShareUnitsCount} Units</div>
                        <span style={{
                          color: land.landownerAllotmentReconciled ? 'var(--status-pass)' : 'var(--risk-critical)',
                          fontWeight: 600
                        }}>
                          {land.landownerAllotmentReconciled ? '✓ Allotment Reconciled' : '✗ Entitlement Mismatch'}
                        </span>
                      </div>
                    </td>

                    <td>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.65rem', padding: '2px 5px', borderRadius: 3, background: land.approvalsTracker.iodApproved ? 'color-mix(in srgb, var(--status-pass) 20%, transparent)' : 'color-mix(in srgb, var(--text-primary) 5%, transparent)', color: land.approvalsTracker.iodApproved ? 'var(--status-pass)' : 'var(--text-muted)' }}>IOD</span>
                        <span style={{ fontSize: '0.65rem', padding: '2px 5px', borderRadius: 3, background: land.approvalsTracker.ccPlinthApproved ? 'color-mix(in srgb, var(--status-pass) 20%, transparent)' : 'color-mix(in srgb, var(--text-primary) 5%, transparent)', color: land.approvalsTracker.ccPlinthApproved ? 'var(--status-pass)' : 'var(--text-muted)' }}>Plinth CC</span>
                        <span style={{ fontSize: '0.65rem', padding: '2px 5px', borderRadius: 3, background: land.approvalsTracker.ccFullHeightApproved ? 'color-mix(in srgb, var(--status-pass) 20%, transparent)' : 'color-mix(in srgb, var(--risk-critical) 20%, transparent)', color: land.approvalsTracker.ccFullHeightApproved ? 'var(--status-pass)' : 'var(--risk-critical)' }}>Full CC</span>
                        <span style={{ fontSize: '0.65rem', padding: '2px 5px', borderRadius: 3, background: land.approvalsTracker.cfoNocActive ? 'color-mix(in srgb, var(--status-pass) 20%, transparent)' : 'color-mix(in srgb, var(--text-primary) 5%, transparent)', color: land.approvalsTracker.cfoNocActive ? 'var(--status-pass)' : 'var(--text-muted)' }}>Fire NOC</span>
                        <span style={{ fontSize: '0.65rem', padding: '2px 5px', borderRadius: 3, background: land.approvalsTracker.ocReceived ? 'color-mix(in srgb, var(--status-pass) 20%, transparent)' : 'color-mix(in srgb, var(--text-primary) 5%, transparent)', color: land.approvalsTracker.ocReceived ? 'var(--status-pass)' : 'var(--text-muted)' }}>OC</span>
                      </div>
                    </td>

                    <td>
                      <RiskBadge rating={land.seniorAuditorRiskLevel} />
                    </td>

                    <td style={{ maxWidth: 260 }}>
                      <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                        {land.auditObservation}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 4: SALES INTEGRITY, BROKERAGE & FORFEITURES                       */}
      {/* ========================================================================= */}
      {activeSubTab === 'SALES_INTEGRITY' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="cal-table-wrapper">
            <table className="cal-table">
              <thead>
                <tr>
                  <th>Booking Ref & Unit</th>
                  <th>Project & Carpet Area</th>
                  <th>Agreement Value</th>
                  <th>Card vs Negotiated Rate</th>
                  <th>Discount & DoA Compliance</th>
                  <th>Channel Partner (Broker)</th>
                  <th>Delayed Interest (DPI)</th>
                  <th>Cancellation & EMD Status</th>
                  <th>Senior Auditor Remarks</th>
                </tr>
              </thead>
              <tbody>
                {filteredSales.map(sale => {
                  const proj = projects.find(p => p.id === sale.projectId);
                  const isDoaBreach = sale.doaCompliance === 'UNAUTHORIZED_OVERRIDE';

                  return (
                    <tr key={sale.id} style={{
                      backgroundColor: isDoaBreach || sale.cancellationStatus === 'CANCELLED_UNAUTHORIZED_FULL_REFUND' ? 'color-mix(in srgb, var(--risk-critical) 5%, transparent)' : undefined
                    }}>
                      <td>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{sale.bookingRef}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--accent-gold)' }}>{sale.unitNumber}</div>
                      </td>

                      <td>
                        <div style={{ fontWeight: 500, fontSize: '0.825rem' }}>{proj?.name}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{sale.carpetAreaSqFt} sq.ft</div>
                      </td>

                      <td>
                        <div style={{ fontWeight: 700, fontSize: '0.875rem' }}>
                          ₹{(sale.agreementValueINR / 100000).toFixed(2)} Lakhs
                        </div>
                      </td>

                      <td>
                        <div style={{ fontSize: '0.75rem' }}>
                          <div>Card: ₹{sale.cardRatePerSqFt.toLocaleString()}/sqft</div>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                            Actual: ₹{sale.negotiatedRatePerSqFt.toLocaleString()}/sqft
                          </div>
                        </div>
                      </td>

                      <td>
                        <div style={{ fontSize: '0.75rem' }}>
                          <div style={{ color: sale.discountPerSqFt > 0 ? 'var(--risk-critical)' : 'var(--text-muted)' }}>
                            Disc: ₹{sale.discountPerSqFt}/sqft (₹{(sale.totalDiscountGivenINR / 100000).toFixed(1)}L)
                          </div>
                          <span style={{
                            fontSize: '0.675rem',
                            fontWeight: 700,
                            padding: '1px 5px',
                            borderRadius: 3,
                            background: isDoaBreach ? 'var(--risk-critical-subtle)' : 'var(--risk-low-subtle)',
                            color: isDoaBreach ? 'var(--risk-critical)' : 'var(--status-pass)'
                          }}>
                            {sale.doaCompliance.replace(/_/g, ' ')}
                          </span>
                        </div>
                      </td>

                      <td>
                        <div style={{ fontSize: '0.725rem' }}>
                          <div style={{ fontWeight: 500 }}>{sale.channelPartnerName}</div>
                          <div style={{ color: 'var(--text-muted)', fontSize: '0.675rem', fontFamily: 'var(--font-mono)' }}>
                            {sale.channelPartnerReraId}
                          </div>
                          {sale.cpCommissionBilledINR > 0 && (
                            <div style={{ color: 'var(--accent-gold)', fontWeight: 600 }}>
                              Comm ({sale.cpCommissionPercent}%): ₹{(sale.cpCommissionBilledINR / 100000).toFixed(2)}L
                            </div>
                          )}
                        </div>
                      </td>

                      <td>
                        <div style={{ fontSize: '0.725rem' }}>
                          <div>Levied: ₹{sale.delayInterestLeviedINR.toLocaleString()}</div>
                          {sale.delayInterestWaivedINR > 0 && (
                            <div style={{ color: 'var(--risk-critical)', fontWeight: 600 }}>
                              Waived: ₹{sale.delayInterestWaivedINR.toLocaleString()} ({sale.waiverApprovalRef})
                            </div>
                          )}
                        </div>
                      </td>

                      <td>
                        <span style={{
                          fontSize: '0.675rem',
                          fontWeight: 700,
                          padding: '2px 6px',
                          borderRadius: 4,
                          background:
                            sale.cancellationStatus === 'ACTIVE_BOOKING' ? 'var(--risk-low-subtle)' :
                              sale.cancellationStatus === 'CANCELLED_EMD_FORFEITED' ? 'color-mix(in srgb, var(--accent-cyan) 15%, transparent)' : 'var(--risk-critical-subtle)',
                          color:
                            sale.cancellationStatus === 'ACTIVE_BOOKING' ? 'var(--status-pass)' :
                              sale.cancellationStatus === 'CANCELLED_EMD_FORFEITED' ? 'var(--accent-cyan)' : 'var(--risk-critical)'
                        }}>
                          {sale.cancellationStatus.replace(/_/g, ' ')}
                        </span>
                      </td>

                      <td style={{ maxWidth: 280 }}>
                        <div style={{ fontSize: '0.725rem', color: isDoaBreach ? 'var(--risk-critical)' : 'var(--text-secondary)', lineHeight: 1.35 }}>
                          {sale.auditRemarks}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 5: HANDOVER, SNAGGING & CAM ESCROW                                 */}
      {/* ========================================================================= */}
      {activeSubTab === 'HANDOVER_CAM' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="cal-table-wrapper">
            <table className="cal-table">
              <thead>
                <tr>
                  <th>Unit Number & Project</th>
                  <th>Allottee Buyer</th>
                  <th>Possession Date</th>
                  <th>Snagging Clearance</th>
                  <th>Advance CAM Collected</th>
                  <th>Sinking Fund Collected</th>
                  <th>CAM Escrow Account Segregation</th>
                  <th>Society Handover Status</th>
                  <th>Audit Notes</th>
                </tr>
              </thead>
              <tbody>
                {filteredHandover.map(h => {
                  const proj = projects.find(p => p.id === h.projectId);
                  return (
                    <tr key={h.id} style={{
                      backgroundColor: !h.camEscrowSeparationCompliant ? 'color-mix(in srgb, var(--risk-critical) 5%, transparent)' : undefined
                    }}>
                      <td>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{h.unitNumber}</div>
                        <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)' }}>{proj?.name}</div>
                      </td>

                      <td>
                        <div style={{ fontWeight: 500, fontSize: '0.825rem' }}>{h.buyerName}</div>
                      </td>

                      <td>
                        <div style={{ fontSize: '0.75rem', fontFamily: 'var(--font-mono)' }}>{h.possessionDate}</div>
                      </td>

                      <td>
                        <div style={{ fontSize: '0.75rem' }}>
                          <span style={{ color: h.deSnaggingSignedOff ? 'var(--status-pass)' : 'var(--risk-critical)', fontWeight: 600 }}>
                            {h.deSnaggingSignedOff ? '✓ De-snagged & Signed Off' : `✗ ${h.snaggingItemsCount} Snags Pending`}
                          </span>
                        </div>
                      </td>

                      <td>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                          ₹{h.advanceCamCollectedINR.toLocaleString()}
                        </div>
                      </td>

                      <td>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                          ₹{h.sinkingFundCollectedINR.toLocaleString()}
                        </div>
                      </td>

                      <td>
                        <span style={{
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          padding: '2px 6px',
                          borderRadius: 4,
                          background: h.camEscrowSeparationCompliant ? 'var(--risk-low-subtle)' : 'var(--risk-critical-subtle)',
                          color: h.camEscrowSeparationCompliant ? 'var(--status-pass)' : 'var(--risk-critical)'
                        }}>
                          {h.camEscrowSeparationCompliant ? '✓ Designated CAM Escrow' : '✗ Co-mingled in Operations'}
                        </span>
                      </td>

                      <td>
                        <span className="badge badge-blue" style={{ fontSize: '0.675rem' }}>
                          {h.societyHandoverStatus.replace(/_/g, ' ')}
                        </span>
                      </td>

                      <td style={{ maxWidth: 280 }}>
                        <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)' }}>{h.notes}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB: COST-TO-COMPLETE & BUDGET OVERRUN GOVERNANCE                    */}
      {/* ========================================================================= */}
      {activeSubTab === 'COST_TO_COMPLETE' && (
        <CostToCompleteAuditView />
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB: STATUTORY TAXATION & WITHHOLDING COMPLIANCE                     */}
      {/* ========================================================================= */}
      {activeSubTab === 'TAX_TDR_COMPLIANCE' && (
        <RealEstateTaxAuditView />
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB: SUB-CONTRACTOR LABOR, GHOST WORKER & HSE AUDIT                  */}
      {/* ========================================================================= */}
      {activeSubTab === 'LABOR_HSE_AUDIT' && (
        <LaborCampHseAuditView />
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB: CUSTOMER MILESTONE DEMAND & FORFEITURE AUDIT                    */}
      {/* ========================================================================= */}
      {activeSubTab === 'CUSTOMER_DEMANDS' && (
        <CustomerMilestonesAuditView />
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB: COMMERCIAL LEASING & CAM TRUE-UP AUDIT                          */}
      {/* ========================================================================= */}
      {activeSubTab === 'COMMERCIAL_LEASING' && (
        <CommercialLeasingAuditView />
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 6: MAHARERA ESCROW SURVEILLANCE                                   */}
      {/* ========================================================================= */}
      {activeSubTab === 'RERA_ESCROW' && (
        <ReraComplianceHub />
      )}

      {/* Interactive MahaRERA Form 3 CA Simulator Modal */}
      <Form3SimulatorModal
        isOpen={isForm3SimulatorOpen}
        onClose={() => setIsForm3SimulatorOpen(false)}
      />

      {/* Audit Debit Note Execution Modal */}
      {showDebitModal && selectedBillForModal && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ width: 540, maxWidth: '92vw', padding: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <Coins size={22} color="var(--accent-gold)" />
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Execute Audit Recovery Debit Note</h3>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Contractor: {selectedBillForModal.contractorName} • Bill: {selectedBillForModal.billNumber}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Debit Note Recovery Amount (INR):
                </label>
                <input
                  type="number"
                  value={debitAmountInput}
                  onChange={e => setDebitAmountInput(Number(e.target.value))}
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
                  Equivalent: ₹{(debitAmountInput / 100000).toFixed(2)} Lakhs
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Senior Auditor Justification & Contractual Basis:
                </label>
                <textarea
                  value={debitReasonInput}
                  onChange={e => setDebitReasonInput(e.target.value)}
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

              <div style={{
                background: 'color-mix(in srgb, var(--accent-gold) 8%, transparent)',
                border: '1px solid color-mix(in srgb, var(--accent-gold) 25%, transparent)',
                padding: '10px 14px',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.725rem',
                color: 'var(--text-secondary)'
              }}>
                This debit note will be cryptographically logged to the immutable audit trail and directly deducted from the gross payable on Bill #{selectedBillForModal.billNumber}.
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 10 }}>
                <button
                  className="btn btn-secondary"
                  onClick={() => setShowDebitModal(false)}
                >
                  Cancel
                </button>
                <button
                  className="btn btn-primary"
                  onClick={handleExecuteDebitNote}
                >
                  Confirm & Execute Debit Note
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
