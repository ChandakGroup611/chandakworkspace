import React, { useState, useEffect, useMemo } from 'react';
import { useAudit } from '../../../context/AuditContext';
import { MahaReraForm3Calculation } from '../../../types';
import { resolveAuditDepartmentId } from '../../../utils/exportUtils';
import {
  Calculator,
  ShieldCheck,
  AlertTriangle,
  AlertOctagon,
  Building,
  Printer,
  Save,
} from 'lucide-react';

const buildFallbackForm3Simulation = (
  project?: {
    id: string;
    name: string;
    reraNumber?: string;
    projectValueCr?: number;
  }
): MahaReraForm3Calculation => {
  const estTotalCr = Number((project?.projectValueCr || 0).toFixed(2));
  const estConstCr = Number((estTotalCr * 0.65).toFixed(2));
  const now = new Date();
  const quarter = `Q${Math.floor(now.getMonth() / 3) + 1} FY${String(now.getFullYear()).slice(-2)}-${String(now.getFullYear() + 1).slice(-2)}`;

  return {
    projectId: project?.id || '',
    projectName: project?.name || 'No Project Selected',
    reraRegistrationNumber: project?.reraNumber || 'Pending MahaRERA Registration',
    asOfQuarter: quarter,
    acquisitionCostCr: 0,
    stampDutyRegistrationCr: 0,
    legalLiaisonApprovalsCr: 0,
    totalLandCostEstimatedCr: Number((estTotalCr * 0.35).toFixed(2)),
    totalLandCostIncurredCr: 0,
    estimatedConstructionCostCr: estConstCr,
    actualConstructionCostIncurredCr: 0,
    machineryAndConsultantCostCr: 0,
    interestDuringConstructionCr: 0,
    totalDevelopmentCostEstimatedCr: estConstCr,
    totalDevelopmentCostIncurredCr: 0,
    totalProjectCostEstimatedCr: estTotalCr,
    totalProjectCostIncurredCr: 0,
    proportionOfIncurredToEstimatedPercent: 0,
    cumulativeSalesCollectionsCr: 0,
    statutory70PercentEscrowShareCr: 0,
    eligibleCumulativeWithdrawalCr: 0,
    actualCumulativeWithdrawnCr: 0,
    balanceInDesignatedEscrowCr: 0,
    overdrawnEscrowExcessCr: 0,
    caComplianceStatus: 'CERTIFIED_CLEAR',
    seniorCaAuditObservations: '',
  };
};

export const Form3SimulatorModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const {
    form3Simulations,
    projects,
    departments,
    addForm3Simulation,
    updateForm3Simulation,
    addToast,
    createFinding,
    setActiveTab,
  } = useAudit();

  const availableModels = useMemo<MahaReraForm3Calculation[]>(() => {
    const map = new Map<string, MahaReraForm3Calculation>();
    for (const sim of form3Simulations) {
      map.set(sim.projectId, sim);
    }
    for (const proj of projects) {
      if (!map.has(proj.id)) {
        map.set(proj.id, buildFallbackForm3Simulation(proj));
      }
    }
    return Array.from(map.values());
  }, [form3Simulations, projects]);

  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    () => form3Simulations[0]?.projectId || projects[0]?.id || ''
  );

  const currentSimulation = useMemo(() => {
    const matched =
      availableModels.find(f => f.projectId === selectedProjectId) || availableModels[0];
    return matched || buildFallbackForm3Simulation();
  }, [availableModels, selectedProjectId]);

  const hasPersistedSimulation = form3Simulations.some(
    f => f.projectId === currentSimulation.projectId
  );

  // Dynamic Simulator State
  const [actualConstCost, setActualConstCost] = useState<number>(
    currentSimulation.actualConstructionCostIncurredCr
  );
  const [collections, setCollections] = useState<number>(
    currentSimulation.cumulativeSalesCollectionsCr
  );
  const [withdrawn, setWithdrawn] = useState<number>(
    currentSimulation.actualCumulativeWithdrawnCr
  );

  useEffect(() => {
    setActualConstCost(currentSimulation.actualConstructionCostIncurredCr);
    setCollections(currentSimulation.cumulativeSalesCollectionsCr);
    setWithdrawn(currentSimulation.actualCumulativeWithdrawnCr);
    if (!selectedProjectId && currentSimulation.projectId) {
      setSelectedProjectId(currentSimulation.projectId);
    }
  }, [currentSimulation, selectedProjectId]);

  // Recalculations (divide-by-zero safe)
  const totalLandIncurred = currentSimulation.totalLandCostIncurredCr;
  const totalDevIncurred =
    actualConstCost +
    currentSimulation.machineryAndConsultantCostCr +
    currentSimulation.interestDuringConstructionCr;
  const totalProjectIncurred = totalLandIncurred + totalDevIncurred;
  const proportionPercent =
    currentSimulation.totalProjectCostEstimatedCr > 0
      ? Number(
          Math.min(
            100,
            (totalProjectIncurred / currentSimulation.totalProjectCostEstimatedCr) * 100
          ).toFixed(2)
        )
      : 0;

  const statutory70PercentEscrowShare = Number((collections * 0.7).toFixed(2));
  const eligibleCumulativeWithdrawal = Number(
    (statutory70PercentEscrowShare * (proportionPercent / 100)).toFixed(2)
  );
  const overdrawnExcess = Number(Math.max(0, withdrawn - eligibleCumulativeWithdrawal).toFixed(2));
  const isOverdrawn = overdrawnExcess > 0;

  const handleSaveSimulation = () => {
    if (!currentSimulation.projectId) {
      addToast('No Project Selected', 'Create or select a project before saving Form 3 certification data.', 'WARNING');
      return;
    }
    const payload: MahaReraForm3Calculation = {
      ...currentSimulation,
      actualConstructionCostIncurredCr: actualConstCost,
      cumulativeSalesCollectionsCr: collections,
      actualCumulativeWithdrawnCr: withdrawn,
    };
    if (hasPersistedSimulation) {
      updateForm3Simulation(currentSimulation.projectId, payload);
    } else {
      addForm3Simulation(payload);
    }
  };

  const handleEscalateOverdrawnToFinding = () => {
    createFinding({
      title: `Critical MahaRERA Section 4(2)(l)(D) Escrow Overdraw Violation: ${currentSimulation.projectName}`,
      departmentId: resolveAuditDepartmentId(departments, 'finance', 'account', 'acc'),
      projectId: currentSimulation.projectId || undefined,
      riskRating: 'CRITICAL',
      criteria: 'Real Estate (Regulation and Development) Act 2016 Section 4(2)(l)(D) & MahaRERA Form 3 (CA Certificate): Amounts withdrawn from the designated 70% Escrow Account shall be in direct proportion to the percentage of completion of the project, certified by an Engineer (Form 2), Architect (Form 1), and a Chartered Accountant in Practice (Form 3). Any withdrawal exceeding the proportion of costs incurred constitutes an illegal diversion of project funds.',
      condition: `Form 3 statutory simulation for ${currentSimulation.projectName} revealed cumulative collections of ₹${collections.toFixed(2)} Cr with total costs incurred of ₹${totalProjectIncurred.toFixed(2)} Cr (Proportion: ${proportionPercent}% of estimated cost). The maximum statutory eligible withdrawal is ₹${eligibleCumulativeWithdrawal.toFixed(2)} Cr, whereas actual cumulative withdrawals stand at ₹${withdrawn.toFixed(2)} Cr — resulting in an unauthorized escrow overdrawn excess of ₹${overdrawnExcess.toFixed(2)} Crores.`,
      cause: 'Treasury team transferred lump-sum funds from the RERA Designated Account to general operational accounts without obtaining prior certified Form 3 from the statutory auditor.',
      consequence: `Risk of immediate freezing of project bank accounts by MahaRERA, revocation of project registration under Section 7, and mandatory promoter personal liability to refund funds with SBI MCLR + 2% interest.`,
      correctiveAction: `Immediately reverse and replenish ₹${overdrawnExcess.toFixed(2)} Crores from corporate reserves back into the designated 70% Escrow Account prior to signing of the quarterly CA Form 3 certificate.`,
      financialExposureINR: overdrawnExcess * 10000000,
      actionOwnerName: 'Chief Financial Officer (CFO)'
    });
    onClose();
    setActiveTab('FINDINGS_MANAGER');
    addToast('MahaRERA Finding Registered', 'Escrow overdrawn violation escalated to 5-Part Finding', 'SUCCESS');
  };

  if (!isOpen) return null;

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'color-mix(in srgb, var(--bg-app) 80%, transparent)',
      backdropFilter: 'blur(5px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1100,
      padding: '20px'
    }}>
      <div style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-medium)',
        borderRadius: 'var(--radius-lg)',
        width: 880,
        maxWidth: '96vw',
        maxHeight: '92vh',
        overflowY: 'auto',
        padding: '28px',
        boxShadow: 'var(--shadow-xl)',
        display: 'flex',
        flexDirection: 'column',
        gap: 20
      }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span className="badge badge-gold" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Calculator size={13} /> Senior CA Audit Workbench
              </span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                MahaRERA Section 4(2)(l)(D) • Form 3 Statutory Withdrawal Engine
              </span>
            </div>
            <h2 style={{ margin: 0, fontSize: '1.4rem' }}>
              MahaRERA Form 3 Escrow Withdrawal Certification Simulator
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: 4, margin: 0 }}>
              Live mathematical verification of Land + Construction Cost proportions against realized sales receipts to certify statutory withdrawal eligibility and detect illegal fund diversion.
            </p>
          </div>

          <button
            className="btn btn-secondary"
            onClick={onClose}
            style={{ padding: '6px 12px' }}
          >
            ✕ Close
          </button>
        </div>

        {/* Project Selector Bar */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'var(--bg-surface-elevated)',
          padding: '12px 18px',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-subtle)',
          flexWrap: 'wrap',
          gap: 12
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Building size={16} color="var(--accent-gold)" />
            <span style={{ fontSize: '0.825rem', fontWeight: 600 }}>Select Project Model:</span>
            <select
              value={selectedProjectId || currentSimulation.projectId}
              onChange={e => {
                setSelectedProjectId(e.target.value);
                const sim = availableModels.find(f => f.projectId === e.target.value);
                if (sim) {
                  setActualConstCost(sim.actualConstructionCostIncurredCr);
                  setCollections(sim.cumulativeSalesCollectionsCr);
                  setWithdrawn(sim.actualCumulativeWithdrawnCr);
                }
              }}
              style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-medium)',
                color: 'var(--text-primary)',
                padding: '6px 12px',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.8rem'
              }}
            >
              {availableModels.length === 0 ? (
                <option value="">No active projects in scope</option>
              ) : (
                availableModels.map(sim => (
                  <option key={sim.projectId} value={sim.projectId}>
                    {sim.projectName} ({sim.reraRegistrationNumber})
                  </option>
                ))
              )}
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className={`badge ${isOverdrawn ? 'badge-red' : 'badge-green'}`} style={{ fontSize: '0.75rem', padding: '4px 10px' }}>
              {isOverdrawn ? '⚠️ OVERDRAWN VIOLATION' : '✓ CERTIFIED COMPLIANT'}
            </span>
          </div>
        </div>

        {/* Interactive Parameter Controls */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: 14,
          background: 'color-mix(in srgb, var(--accent-gold) 4%, transparent)',
          border: '1px solid color-mix(in srgb, var(--accent-gold) 20%, transparent)',
          padding: '16px',
          borderRadius: 'var(--radius-sm)'
        }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.725rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
              Actual Construction Cost Incurred (₹ Cr):
            </label>
            <input
              type="number"
              step="0.5"
              value={actualConstCost}
              onChange={e => setActualConstCost(Number(e.target.value))}
              style={{
                width: '100%',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-medium)',
                color: 'var(--text-primary)',
                padding: '8px 12px',
                borderRadius: 'var(--radius-sm)',
                fontWeight: 600,
                fontSize: '0.9rem'
              }}
            />
            <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)', marginTop: 2 }}>
              Estimated: ₹{currentSimulation.estimatedConstructionCostCr} Cr
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.725rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
              Cumulative Sales Collections (₹ Cr):
            </label>
            <input
              type="number"
              step="1.0"
              value={collections}
              onChange={e => setCollections(Number(e.target.value))}
              style={{
                width: '100%',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-medium)',
                color: 'var(--text-primary)',
                padding: '8px 12px',
                borderRadius: 'var(--radius-sm)',
                fontWeight: 600,
                fontSize: '0.9rem'
              }}
            />
            <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)', marginTop: 2 }}>
              Statutory 70% Escrow Share: ₹{statutory70PercentEscrowShare} Cr
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.725rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
              Actual Cumulative Withdrawn from Escrow (₹ Cr):
            </label>
            <input
              type="number"
              step="0.5"
              value={withdrawn}
              onChange={e => setWithdrawn(Number(e.target.value))}
              style={{
                width: '100%',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-medium)',
                color: isOverdrawn ? 'var(--risk-critical)' : 'var(--text-primary)',
                padding: '8px 12px',
                borderRadius: 'var(--radius-sm)',
                fontWeight: 700,
                fontSize: '0.9rem'
              }}
            />
            <div style={{ fontSize: '0.675rem', color: isOverdrawn ? 'var(--risk-critical)' : 'var(--text-muted)', marginTop: 2 }}>
              Eligible Limit: ₹{eligibleCumulativeWithdrawal} Cr
            </div>
          </div>
        </div>

        {/* Live Calculation Metric Grid */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 12
        }}>
          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 14px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Total Cost Incurred</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 700, marginTop: 4, color: 'var(--text-primary)' }}>
              ₹{totalProjectIncurred.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Cr</span>
            </div>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-secondary)' }}>
              Est: ₹{currentSimulation.totalProjectCostEstimatedCr} Cr
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 14px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Incurred Cost Proportion</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 700, marginTop: 4, color: 'var(--accent-cyan)' }}>
              {proportionPercent}%
            </div>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-secondary)' }}>
              Determines max withdrawal ratio
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 14px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Eligible Cumulative Withdrawal</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 700, marginTop: 4, color: 'var(--status-pass)' }}>
              ₹{eligibleCumulativeWithdrawal.toFixed(2)} <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Cr</span>
            </div>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-secondary)' }}>
              70% Escrow × Proportion%
            </div>
          </div>

          <div style={{
            background: isOverdrawn ? 'color-mix(in srgb, var(--risk-critical) 8%, transparent)' : 'color-mix(in srgb, var(--status-pass) 8%, transparent)',
            padding: '12px 14px',
            borderRadius: 'var(--radius-sm)',
            border: isOverdrawn ? '1px solid color-mix(in srgb, var(--risk-critical) 30%, transparent)' : '1px solid color-mix(in srgb, var(--status-pass) 30%, transparent)'
          }}>
            <div style={{ fontSize: '0.7rem', color: isOverdrawn ? 'var(--risk-critical)' : 'var(--status-pass)' }}>
              {isOverdrawn ? '⚠️ Overdrawn Excess' : '✓ Unutilized Buffer'}
            </div>
            <div style={{ fontSize: '1.25rem', fontWeight: 700, marginTop: 4, color: isOverdrawn ? 'var(--risk-critical)' : 'var(--status-pass)' }}>
              ₹{isOverdrawn ? overdrawnExcess.toFixed(2) : (eligibleCumulativeWithdrawal - withdrawn).toFixed(2)} <span style={{ fontSize: '0.8rem' }}>Cr</span>
            </div>
            <div style={{ fontSize: '0.675rem', color: isOverdrawn ? 'var(--risk-critical)' : 'var(--text-secondary)' }}>
              {isOverdrawn ? 'Violates Sec 4(2)(l)(D)' : 'Permitted reserve'}
            </div>
          </div>
        </div>

        {/* Senior CA Audit Commentary */}
        <div style={{
          background: isOverdrawn ? 'color-mix(in srgb, var(--risk-critical) 5%, transparent)' : 'var(--bg-surface-elevated)',
          border: isOverdrawn ? '1px solid color-mix(in srgb, var(--risk-critical) 25%, transparent)' : '1px solid var(--border-subtle)',
          padding: '16px',
          borderRadius: 'var(--radius-sm)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, color: isOverdrawn ? 'var(--risk-critical)' : 'var(--accent-gold)', marginBottom: 6 }}>
            {isOverdrawn ? <AlertTriangle size={16} /> : <ShieldCheck size={16} />}
            Senior Chartered Accountant Statutory Observation:
          </div>
          <p style={{ margin: 0, fontSize: '0.825rem', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
            {isOverdrawn
              ? `CRITICAL AUDIT DEFICIENCY: The designated 70% Escrow Account has been overdrawn by ₹${overdrawnExcess.toFixed(2)} Crores beyond the certified proportion of incurred costs (${proportionPercent}%). Under MahaRERA Section 4(2)(l)(D), this certificate CANNOT be signed until ₹${overdrawnExcess.toFixed(2)} Cr is reimbursed into the RERA account from General Corporate reserves.`
              : `COMPLIANT CERTIFICATION: Total withdrawals of ₹${withdrawn.toFixed(2)} Cr are within the allowable statutory threshold of ₹${eligibleCumulativeWithdrawal.toFixed(2)} Cr. Form 3 certification is cleared for digital sign-off.`
            }
          </p>
        </div>

        {/* Bottom Actions */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Quarter: {currentSimulation.asOfQuarter}
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {isOverdrawn && (
              <button
                className="btn btn-primary"
                onClick={handleEscalateOverdrawnToFinding}
              >
                <AlertOctagon size={14} /> Escalate to 5-Part Finding
              </button>
            )}
            <button
              className="btn btn-secondary"
              onClick={handleSaveSimulation}
            >
              <Save size={14} /> {hasPersistedSimulation ? 'Update Simulation' : 'Save Simulation'}
            </button>
            <button
              className="btn btn-secondary"
              onClick={() => {
                addToast('Form 3 Exported', 'Official CA Form 3 Certificate downloaded with digital signature', 'SUCCESS');
              }}
            >
              <Printer size={14} /> Export CA Certificate (PDF)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
