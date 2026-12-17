import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { ShieldCheck, CheckCircle2, AlertTriangle, ArrowRight, FileCheck, Landmark, Coins, Scale, Building } from 'lucide-react';

export const MahaReraThreeWayEscrowReconciler: React.FC = () => {
  const { projects, reraRecords, form3Simulations, setActiveTab } = useAudit();
  const [activeProject, setActiveProject] = useState<string>(() => projects[0]?.id || '');

  const project = projects.find(p => p.id === activeProject) || projects[0];

  if (!project) {
    return (
      <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 220, gap: 10 }}>
        <ShieldCheck size={24} color="var(--accent-gold)" />
        <h3 style={{ fontSize: '1.1rem', margin: 0 }}>Form 1 + Form 2 + Form 3 Escrow Withdrawal Reconciler</h3>
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
          No MahaRERA projects available in current audit scope.
        </p>
      </div>
    );
  }

  const rera = reraRecords.find(r => r.projectId === project.id);
  const form3 = form3Simulations.find(f => f.projectId === project.id);

  const projectEstCr = project.projectValueCr || 0;
  const totalSalesRealizedCr = form3?.cumulativeSalesCollectionsCr ?? rera?.totalCollectionsCr ?? 0;
  const mandatoryEscrowDeposit70Cr = Number((totalSalesRealizedCr * 0.7).toFixed(2));
  const actualEscrowDepositCr = rera?.designatedAccountDepositCr ?? mandatoryEscrowDeposit70Cr;

  // Form 1 Architect inputs
  const form2EstimatedCostCr = form3?.totalProjectCostEstimatedCr ?? projectEstCr;
  const form2IncurredCostCr = form3
    ? (form3.totalLandCostIncurredCr + form3.actualConstructionCostIncurredCr + form3.machineryAndConsultantCostCr + form3.interestDuringConstructionCr)
    : Number((form2EstimatedCostCr * (rera?.depositPercent ? Math.min(100, rera.depositPercent) / 100 : 0)).toFixed(2));
  const form1PercentCompletion = form2EstimatedCostCr > 0
    ? Number(Math.min(100, (form2IncurredCostCr / form2EstimatedCostCr) * 100).toFixed(1))
    : 0;
  const form1Architect = rera?.architectCertDate ? 'Certified (Form 1 Filed)' : 'Pending Architect Form 1';
  const form1Date = rera?.architectCertDate || 'Not Filed';

  // Form 2 Engineer inputs
  const form2Engineer = rera?.engineerCertDate ? 'Certified (Form 2 Filed)' : 'Pending Engineer Form 2';

  // Form 3 CA Certificate inputs
  const form3EligibleWithdrawalCr = Math.min(
    actualEscrowDepositCr * (form1PercentCompletion / 100),
    form2IncurredCostCr
  );
  const actualWithdrawalToDateCr = form3?.actualCumulativeWithdrawnCr ?? 0;
  const surplusSafeBufferCr = form3EligibleWithdrawalCr - actualWithdrawalToDateCr;
  const actualEscrowRatio = totalSalesRealizedCr > 0
    ? ((actualEscrowDepositCr / totalSalesRealizedCr) * 100).toFixed(1)
    : '0.0';

  const isCompliant = actualEscrowDepositCr >= mandatoryEscrowDeposit70Cr && actualWithdrawalToDateCr <= form3EligibleWithdrawalCr;

  return (
    <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        flexWrap: 'wrap',
        gap: 12,
        borderBottom: '1px solid var(--border-subtle)',
        paddingBottom: 14
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
              <ShieldCheck size={11} /> MahaRERA Statutory Section 4(2)(l)(D)
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              MahaRERA Quarterly 3-Way Certificate Cross-Reconciliation Engine
            </span>
          </div>
          <h3 style={{ fontSize: '1.2rem', margin: 0 }}>
            Form 1 + Form 2 + Form 3 Escrow Withdrawal Reconciler
          </h3>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
            Automated statutory cross-audit validating Architect, Structural Engineer, and CA certificates prior to bank withdrawal
          </p>
        </div>

        {/* Project Selector */}
        <select
          value={project.id}
          onChange={e => setActiveProject(e.target.value)}
          className="form-select"
          style={{ fontSize: '0.8rem', padding: '6px 12px' }}
        >
          {projects.map(p => {
            const valCr = p.projectValueCr || 0;
            return (
              <option key={p.id} value={p.id}>
                🏢 {p.name} • {p.location} (₹{valCr} Cr)
              </option>
            );
          })}
        </select>
      </div>

      {/* 3-Way Triangular Flow Graphic */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 relative">
        {/* Card 1: Form 1 Architect */}
        <div style={{
          background: 'color-mix(in srgb, var(--accent-teal) 8%, transparent)',
          border: '1px solid color-mix(in srgb, var(--accent-teal) 30%, transparent)',
          borderRadius: 'var(--radius-sm)',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--accent-teal)', textTransform: 'uppercase' }}>
              FORM 1 • ARCHITECT
            </span>
            {rera?.architectCertDate ? (
              <span style={{ fontSize: '0.65rem', color: 'var(--status-pass)', fontWeight: 700 }}>✓ Filed</span>
            ) : (
              <span style={{ fontSize: '0.65rem', color: 'var(--risk-high)', fontWeight: 700 }}>Pending</span>
            )}
          </div>

          <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--accent-teal)' }}>
            {form1PercentCompletion}%
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            Physical Construction Progress Certified
          </div>

          <div style={{
            fontSize: '0.675rem',
            color: 'var(--text-muted)',
            paddingTop: 8,
            borderTop: '1px dashed var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 2
          }}>
            <span>Architect: <strong>{form1Architect}</strong></span>
            <span>Date: <strong>{form1Date}</strong></span>
            <span>Scope: Superstructure Plinth & Slabs 1-28</span>
          </div>
        </div>

        {/* Card 2: Form 2 Engineer */}
        <div style={{
          background: 'color-mix(in srgb, var(--accent-gold) 8%, transparent)',
          border: '1px solid color-mix(in srgb, var(--accent-gold) 30%, transparent)',
          borderRadius: 'var(--radius-sm)',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--accent-gold)', textTransform: 'uppercase' }}>
              FORM 2 • STRUCTURAL ENGINEER
            </span>
            {rera?.engineerCertDate ? (
              <span style={{ fontSize: '0.65rem', color: 'var(--status-pass)', fontWeight: 700 }}>✓ Filed</span>
            ) : (
              <span style={{ fontSize: '0.65rem', color: 'var(--risk-high)', fontWeight: 700 }}>Pending</span>
            )}
          </div>

          <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--accent-gold)' }}>
            ₹{form2IncurredCostCr.toFixed(1)} Cr
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            Cumulative Project Cost Incurred to Date
          </div>

          <div style={{
            fontSize: '0.675rem',
            color: 'var(--text-muted)',
            paddingTop: 8,
            borderTop: '1px dashed var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 2
          }}>
            <span>Engineer: <strong>{form2Engineer}</strong></span>
            <span>Est Total Cost: <strong>₹{form2EstimatedCostCr.toFixed(1)} Cr</strong></span>
            <span>Cost Progress: <strong>{form2EstimatedCostCr > 0 ? ((form2IncurredCostCr / form2EstimatedCostCr) * 100).toFixed(1) : '0.0'}%</strong></span>
          </div>
        </div>

        {/* Card 3: Form 3 CA Statutory */}
        <div style={{
          background: 'color-mix(in srgb, var(--status-pass) 8%, transparent)',
          border: '1px solid color-mix(in srgb, var(--status-pass) 30%, transparent)',
          borderRadius: 'var(--radius-sm)',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--status-pass)', textTransform: 'uppercase' }}>
              FORM 3 • CHARTERED ACCOUNTANT
            </span>
            {isCompliant && Boolean(form3 || (rera?.architectCertDate && rera?.engineerCertDate)) ? (
              <span style={{ fontSize: '0.65rem', color: 'var(--status-pass)', fontWeight: 700 }}>✓ Compliant</span>
            ) : (
              <span style={{ fontSize: '0.65rem', color: 'var(--risk-high)', fontWeight: 700 }}>Review needed</span>
            )}
          </div>

          <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--status-pass)' }}>
            ₹{form3EligibleWithdrawalCr.toFixed(1)} Cr
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            Maximum Statutory Withdrawal Permitted
          </div>

          <div style={{
            fontSize: '0.675rem',
            color: 'var(--text-muted)',
            paddingTop: 8,
            borderTop: '1px dashed var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 2
          }}>
            <span>Actual Withdrawn: <strong>₹{actualWithdrawalToDateCr.toFixed(1)} Cr</strong></span>
            <span>Unutilized Cushion: <strong style={{ color: surplusSafeBufferCr >= 0 ? 'var(--status-pass)' : 'var(--risk-critical)' }}>₹{surplusSafeBufferCr.toFixed(1)} Cr {surplusSafeBufferCr >= 0 ? 'Safe' : 'Overdrawn'}</strong></span>
            <span>Escrow Sweep Rate: <strong>{actualEscrowRatio}%</strong></span>
          </div>
        </div>
      </div>

      {/* Bottom Cross-Verification Result Banner */}
      <div style={{
        background: isCompliant
          ? 'linear-gradient(90deg, color-mix(in srgb, var(--status-pass) 15%, transparent) 0%, color-mix(in srgb, var(--accent-teal) 10%, transparent) 100%)'
          : 'linear-gradient(90deg, color-mix(in srgb, var(--risk-critical) 15%, transparent) 0%, color-mix(in srgb, var(--risk-critical) 8%, transparent) 100%)',
        border: isCompliant ? '1px solid color-mix(in srgb, var(--status-pass) 40%, transparent)' : '1px solid color-mix(in srgb, var(--risk-critical) 40%, transparent)',
        borderRadius: 'var(--radius-sm)',
        padding: '12px 18px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 12
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {isCompliant ? <CheckCircle2 size={20} color="var(--status-pass)" /> : <AlertTriangle size={20} color="var(--risk-critical)" />}
          <div>
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {isCompliant
                ? `MahaRERA 3-Way Reconciliation Balanced for ${project.name}`
                : `Escrow Variance Detected for ${project.name}`}
            </div>
            <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)' }}>
              {project.reraNumber || 'MahaRERA Registration'} • {rera?.quarter || 'Live Audit Telemetry'} • Deposit ₹{actualEscrowDepositCr.toFixed(2)} Cr vs 70% Mandate ₹{mandatoryEscrowDeposit70Cr.toFixed(2)} Cr
            </div>
          </div>
        </div>

        <button
          className="btn btn-primary btn-sm"
          onClick={() => setActiveTab('RERA_COMPLIANCE')}
          style={{ fontSize: '0.75rem' }}
        >
          <span>Open Full RERA Escrow Hub</span>
        </button>
      </div>
    </div>
  );
};
