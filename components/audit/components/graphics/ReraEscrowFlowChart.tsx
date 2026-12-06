import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import {
  ShieldCheck,
  Building,
  Coins,
  ArrowRight,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Lock,
  FileCheck2,
  Percent,
  SlidersHorizontal
} from 'lucide-react';

interface ProjectEscrowState {
  projectId: string;
  projectName: string;
  location: string;
  totalCollectionsCr: number;
  requiredEscrowCr: number; // 70%
  actualEscrowDepositCr: number;
  depositPercent: number;
  eligibleWithdrawalsCr: number;
  actualWithdrawalsCr: number;
  surplusDeficitCr: number;
  architectCertValid: boolean;
  engineerCertValid: boolean;
  caCertValid: boolean;
  status: 'COMPLIANT' | 'DEFICIENCY' | 'UNDER_REVIEW';
}

export const ReraEscrowFlowChart: React.FC = () => {
  const { projects, reraRecords, setActiveTab, addToast } = useAudit();
  const [selectedProjectId, setSelectedProjectId] = useState<string>(projects[0]?.id || '');

  const escrowStates: ProjectEscrowState[] = projects.map(p => {
    const rera = reraRecords.find(r => r.projectId === p.id);
    const estCr = p.projectValueCr || 0;
    const collections = rera?.totalCollectionsCr ?? estCr * 0.4;
    const required = collections * 0.7;
    const actualDeposit = rera?.designatedAccountDepositCr ?? required;
    return {
      projectId: p.id,
      projectName: p.name,
      location: p.location,
      totalCollectionsCr: collections,
      requiredEscrowCr: required,
      actualEscrowDepositCr: actualDeposit,
      depositPercent: collections > 0 ? Number(((actualDeposit / collections) * 100).toFixed(1)) : 0,
      eligibleWithdrawalsCr: required * 0.8,
      actualWithdrawalsCr: required * 0.75,
      surplusDeficitCr: actualDeposit - required,
      architectCertValid: rera ? Boolean(rera.architectCertDate) : false,
      engineerCertValid: rera ? Boolean(rera.engineerCertDate) : false,
      caCertValid: rera ? Boolean(rera.caCertDate) : false,
      status: p.reraAccountStatus === 'COMPLIANT' ? 'COMPLIANT' : 'DEFICIENCY'
    };
  });

  const currentProject = escrowStates.find(p => p.projectId === selectedProjectId) || escrowStates[0];

  if (!currentProject) {
    return (
      <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 220, gap: 10 }}>
        <ShieldCheck size={24} color="var(--accent-gold)" />
        <h3 style={{ fontSize: '1.1rem', margin: 0 }}>RERA Escrow Flow &amp; CA Certificate Verifier</h3>
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
          No active MahaRERA projects found in current audit scope.
        </p>
      </div>
    );
  }

  const totalCollectionsAllCr = escrowStates.reduce((s, p) => s + p.totalCollectionsCr, 0);
  const totalEscrowDepositsCr = escrowStates.reduce((s, p) => s + p.actualEscrowDepositCr, 0);
  const overallEscrowPercent = totalCollectionsAllCr > 0
    ? ((totalEscrowDepositsCr / totalCollectionsAllCr) * 100).toFixed(1)
    : '0.0';

  return (
    <div className="cal-glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
              <ShieldCheck size={12} /> Section 4(2)(l)(D)
            </span>
            <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
              MahaRERA 70:30 Statutory Escrow Sweep & Withdrawal Velocity
            </span>
          </div>
          <h3 style={{ fontSize: '1.25rem', margin: 0 }}>RERA Escrow Flow & CA Certificate Verifier</h3>
          <p style={{ fontSize: '0.775rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
            Real-time telemetry tracking customer collection auto-splits, Form 1/2/3 certifications, and statutory withdrawal limits
          </p>
        </div>

        {/* Project Selector Pills */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {escrowStates.map(proj => (
            <button
              key={proj.projectId}
              onClick={() => setSelectedProjectId(proj.projectId)}
              className={`filter-pill ${selectedProjectId === proj.projectId ? 'active' : ''}`}
              style={{
                fontSize: '0.75rem',
                padding: '5px 10px',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                borderColor: proj.status === 'DEFICIENCY' ? 'color-mix(in srgb, var(--risk-critical) 40%, transparent)' : undefined
              }}
            >
              {proj.status === 'DEFICIENCY' && (
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--risk-critical)' }} />
              )}
              <span>{proj.projectName}</span>
            </button>
          ))}
        </div>
      </div>

      {/* SVG Animated Flow Diagram: Customer Collections -> 70% Escrow Bank vs 30% Free Pool */}
      <div style={{ position: 'relative', width: '100%', overflowX: 'auto' }}>
        <svg viewBox="0 0 760 210" style={{ width: '100%', minWidth: 680, height: 'auto', overflow: 'visible' }}>
          <defs>
            <linearGradient id="escrowPathGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--status-info)" />
              <stop offset="100%" stopColor="var(--status-pass)" />
            </linearGradient>
            <linearGradient id="freePoolGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--status-info)" />
              <stop offset="100%" stopColor="var(--risk-medium)" />
            </linearGradient>
          </defs>

          {/* Source Box: Customer Collections */}
          <g transform="translate(20, 50)">
            <rect width="180" height="110" rx="8" fill="var(--bg-surface-elevated)" stroke="var(--border-medium)" strokeWidth="1.5" />
            <text x="90" y="28" fill="var(--text-secondary)" fontSize="9" fontWeight="700" textAnchor="middle" letterSpacing="0.05em">
              CUSTOMER COLLECTIONS
            </text>
            <text x="90" y="60" fill="var(--text-primary)" fontSize="18" fontWeight="800" fontFamily="var(--font-heading)" textAnchor="middle">
              ₹{currentProject.totalCollectionsCr.toFixed(2)} Cr
            </text>
            <text x="90" y="85" fill="var(--text-muted)" fontSize="8.5" textAnchor="middle">
              100% Inward Bank Receipts
            </text>
          </g>

          {/* Splitting Pipe Top: 70% Designated Escrow */}
          <path
            d="M 200 85 C 260 85, 270 40, 340 40 L 460 40"
            fill="none"
            stroke="url(#escrowPathGrad)"
            strokeWidth="4"
            strokeDasharray="6 3"
          />
          <text x="270" y="32" fill="var(--status-pass)" fontSize="9" fontWeight="800">
            70% MANDATORY SWEEP
          </text>

          {/* Top Destination Box: 70% Escrow Account */}
          <g transform="translate(460, 10)">
            <rect
              width="280"
              height="80"
              rx="8"
              fill={currentProject.status === 'DEFICIENCY' ? 'color-mix(in srgb, var(--risk-critical) 12%, transparent)' : 'color-mix(in srgb, var(--status-pass) 10%, transparent)'}
              stroke={currentProject.status === 'DEFICIENCY' ? 'var(--risk-critical)' : 'var(--status-pass)'}
              strokeWidth="1.5"
            />
            <text x="140" y="24" fill={currentProject.status === 'DEFICIENCY' ? 'var(--risk-critical)' : 'var(--status-pass)'} fontSize="9" fontWeight="800" textAnchor="middle">
              70% DESIGNATED ESCROW ACCOUNT ({currentProject.depositPercent}%)
            </text>
            <text x="140" y="48" fill="var(--text-primary)" fontSize="15" fontWeight="800" textAnchor="middle">
              ₹{currentProject.actualEscrowDepositCr.toFixed(2)} Cr Deposited
            </text>
            <text x="140" y="68" fill="var(--text-muted)" fontSize="8" textAnchor="middle">
              Required: ₹{currentProject.requiredEscrowCr.toFixed(2)} Cr • {currentProject.surplusDeficitCr >= 0 ? `Surplus +₹${currentProject.surplusDeficitCr} Cr` : `DEFICIT -₹${Math.abs(currentProject.surplusDeficitCr)} Cr`}
            </text>
          </g>

          {/* Splitting Pipe Bottom: 30% General Operations */}
          <path
            d="M 200 125 C 260 125, 270 160, 340 160 L 460 160"
            fill="none"
            stroke="url(#freePoolGrad)"
            strokeWidth="3"
            strokeDasharray="4 2"
          />
          <text x="270" y="176" fill="var(--risk-medium)" fontSize="9" fontWeight="800">
            30% GENERAL POOL
          </text>

          {/* Bottom Destination Box: 30% General Current Account */}
          <g transform="translate(460, 120)">
            <rect width="280" height="75" rx="8" fill="var(--bg-surface-elevated)" stroke="var(--border-medium)" strokeWidth="1.5" />
            <text x="140" y="24" fill="var(--text-secondary)" fontSize="9" fontWeight="700" textAnchor="middle">
              30% GENERAL OPERATIONS ACCOUNT
            </text>
            <text x="140" y="48" fill="var(--text-primary)" fontSize="15" fontWeight="800" textAnchor="middle">
              ₹{(currentProject.totalCollectionsCr * 0.3).toFixed(2)} Cr Free Pool
            </text>
            <text x="140" y="66" fill="var(--text-muted)" fontSize="8" textAnchor="middle">
              Unrestricted marketing, admin & financing overheads
            </text>
          </g>
        </svg>
      </div>

      {/* 3 Statutory Certificates & Form 3 Withdrawal Verification Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
        <div style={{
          background: 'color-mix(in srgb, var(--text-primary) 3%, transparent)',
          border: `1px solid ${currentProject.architectCertValid ? 'color-mix(in srgb, var(--status-pass) 30%, transparent)' : 'color-mix(in srgb, var(--risk-critical) 30%, transparent)'}`,
          borderRadius: 'var(--radius-sm)',
          padding: '12px 14px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
            <span style={{ fontSize: '0.725rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
              Form 1 (Architect)
            </span>
            {currentProject.architectCertValid ? (
              <span className="badge badge-pass" style={{ fontSize: '0.625rem' }}>VALID</span>
            ) : (
              <span className="badge badge-critical" style={{ fontSize: '0.625rem' }}>MISSING</span>
            )}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-primary)', fontWeight: 600 }}>
            Physical Percentage Completion
          </div>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
            Certifies slab, brickwork & plaster progress vs master milestone schedule
          </div>
        </div>

        <div style={{
          background: 'color-mix(in srgb, var(--text-primary) 3%, transparent)',
          border: `1px solid ${currentProject.engineerCertValid ? 'color-mix(in srgb, var(--status-pass) 30%, transparent)' : 'color-mix(in srgb, var(--risk-critical) 30%, transparent)'}`,
          borderRadius: 'var(--radius-sm)',
          padding: '12px 14px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
            <span style={{ fontSize: '0.725rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
              Form 2 (Project Engineer)
            </span>
            {currentProject.engineerCertValid ? (
              <span className="badge badge-pass" style={{ fontSize: '0.625rem' }}>VALID</span>
            ) : (
              <span className="badge badge-critical" style={{ fontSize: '0.625rem' }}>OVERDUE</span>
            )}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-primary)', fontWeight: 600 }}>
            Incurred Construction Cost
          </div>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
            Civil, MEP & finishing expense validation vs bill of quantities (BOQ)
          </div>
        </div>

        <div style={{
          background: 'color-mix(in srgb, var(--text-primary) 3%, transparent)',
          border: `1px solid ${currentProject.caCertValid ? 'color-mix(in srgb, var(--status-pass) 30%, transparent)' : 'color-mix(in srgb, var(--risk-critical) 30%, transparent)'}`,
          borderRadius: 'var(--radius-sm)',
          padding: '12px 14px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
            <span style={{ fontSize: '0.725rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
              Form 3 (Statutory CA)
            </span>
            {currentProject.caCertValid ? (
              <span className="badge badge-pass" style={{ fontSize: '0.625rem' }}>CERTIFIED</span>
            ) : (
              <span className="badge badge-critical" style={{ fontSize: '0.625rem' }}>DEFICIENT</span>
            )}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-primary)', fontWeight: 600 }}>
            Permissible Escrow Withdrawal
          </div>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
            Withdrawal proportional to physical & financial completion percentage
          </div>
        </div>
      </div>

      {/* Action Bar */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
        <button
          className="btn btn-secondary btn-sm"
          onClick={() => setActiveTab('RERA_COMPLIANCE')}
          style={{ fontSize: '0.75rem' }}
        >
          <span>Open Full RERA Escrow Hub</span>
          <ArrowRight size={13} />
        </button>
      </div>
    </div>
  );
};
