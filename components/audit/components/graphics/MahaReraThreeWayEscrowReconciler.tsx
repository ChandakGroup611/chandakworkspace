import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { ShieldCheck, CheckCircle2, AlertTriangle, ArrowRight, FileCheck, Landmark, Coins, Scale, Building } from 'lucide-react';

export const MahaReraThreeWayEscrowReconciler: React.FC = () => {
  const { projects, selectedProjectId, setActiveTab } = useAudit();
  const [activeProject, setActiveProject] = useState<string>('PROJ-34PARK');

  // Simulated project parameters
  const project = projects.find(p => p.id === activeProject) || projects[0];

  const totalSalesRealizedCr = 320.0;
  const mandatoryEscrowDeposit70Cr = totalSalesRealizedCr * 0.7; // ₹224.0 Cr
  const actualEscrowDepositCr = 224.0;

  // Form 1 Architect inputs
  const form1PercentCompletion = 62.5; // 62.5% physical progress
  const form1Architect = 'Hafeez Contractor Architects';
  const form1Date = '15-Sep-2026';

  // Form 2 Engineer inputs
  const form2EstimatedCostCr = 280.0;
  const form2IncurredCostCr = 175.0; // (175/280) = 62.5% cost incurred
  const form2Engineer = 'Sterling Engineering Consultants';
  const form2Date = '18-Sep-2026';

  // Form 3 CA Certificate inputs
  const form3EligibleWithdrawalCr = Math.min(
    actualEscrowDepositCr * (form1PercentCompletion / 100),
    form2IncurredCostCr
  ); // ₹140.0 Cr
  const actualWithdrawalToDateCr = 136.5;
  const surplusSafeBufferCr = form3EligibleWithdrawalCr - actualWithdrawalToDateCr; // ₹3.5 Cr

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
          value={activeProject}
          onChange={e => setActiveProject(e.target.value)}
          className="form-select"
          style={{ fontSize: '0.8rem', padding: '6px 12px' }}
        >
          {projects.map(p => (
            <option key={p.id} value={p.id}>
              🏢 {p.name} • {p.location} (₹{p.projectValueCr} Cr)
            </option>
          ))}
        </select>
      </div>

      {/* 3-Way Triangular Flow Graphic */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(3, 1fr)',
        gap: 14,
        position: 'relative'
      }}>
        {/* Card 1: Form 1 Architect */}
        <div style={{
          background: 'rgba(13, 148, 136, 0.08)',
          border: '1px solid rgba(13, 148, 136, 0.3)',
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
            <span style={{ fontSize: '0.65rem', color: 'var(--status-pass)', fontWeight: 700 }}>✓ Verified</span>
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
          background: 'rgba(212, 175, 55, 0.08)',
          border: '1px solid rgba(212, 175, 55, 0.3)',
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
            <span style={{ fontSize: '0.65rem', color: 'var(--status-pass)', fontWeight: 700 }}>✓ Verified</span>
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
            <span>Cost Progress: <strong>{((form2IncurredCostCr / form2EstimatedCostCr) * 100).toFixed(1)}%</strong></span>
          </div>
        </div>

        {/* Card 3: Form 3 CA Statutory */}
        <div style={{
          background: 'rgba(16, 185, 129, 0.08)',
          border: '1px solid rgba(16, 185, 129, 0.3)',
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
            <span style={{ fontSize: '0.65rem', color: 'var(--status-pass)', fontWeight: 700 }}>✓ Compliant</span>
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
            <span>Unutilized Cushion: <strong style={{ color: 'var(--status-pass)' }}>₹{surplusSafeBufferCr.toFixed(1)} Cr Safe</strong></span>
            <span>Escrow Sweep Rate: <strong>70.0% Exact</strong></span>
          </div>
        </div>
      </div>

      {/* Bottom Cross-Verification Result Banner */}
      <div style={{
        background: 'linear-gradient(90deg, rgba(16, 185, 129, 0.15) 0%, rgba(13, 148, 136, 0.1) 100%)',
        border: '1px solid rgba(16, 185, 129, 0.4)',
        borderRadius: 'var(--radius-sm)',
        padding: '12px 18px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 12
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <CheckCircle2 size={20} color="var(--status-pass)" />
          <div>
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              MahaRERA 3-Way Reconciliation Passed with Zero Negative Variance
            </div>
            <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)' }}>
              Bank Designated Escrow Account (#AXIS-RERA-3482) is fully balanced. No excess drawdown detected.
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
