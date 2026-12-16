import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import {
  Calendar,
  Users,
  Clock,
  ShieldCheck,
  CheckCircle2,
  X,
  Plus,
  AlertTriangle,
  Building,
  Briefcase
} from 'lucide-react';
import { RBAPScheduleItem } from '../../types';

interface RbapCapacityPlannerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const RbapCapacityPlannerModal: React.FC<RbapCapacityPlannerModalProps> = ({ isOpen, onClose }) => {
  const { rbapSchedules, updateRbapSchedule, departments, projects, addToast } = useAudit();
  const [quarterFilter, setQuarterFilter] = useState<'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4'>('ALL');
  const [selectedAudit, setSelectedAudit] = useState<RBAPScheduleItem | null>(null);

  if (!isOpen) return null;

  const totalBudgetedMandays = rbapSchedules.reduce((acc, s) => acc + s.budgetedMandays, 0);
  const totalActualMandays = rbapSchedules.reduce((acc, s) => acc + s.actualMandaysUtilized, 0);
  const totalAuditorCapacity = 1440; // 6 auditors * 240 workable mandays/year

  const filteredSchedules = rbapSchedules.filter(s => {
    return quarterFilter === 'ALL' || s.plannedQuarter === quarterFilter;
  });

  const handleApproveCommittee = (id: string) => {
    updateRbapSchedule(id, { committeeApproved: true });
    addToast('Charter Approved', 'Audit engagement formally ratified by Audit Committee.', 'SUCCESS');
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card" style={{ width: '100%', maxWidth: 1040, maxHeight: '92dvh' }}>
        {/* Header */}
        <div style={{
          padding: '20px 24px',
          borderBottom: '1px solid var(--border-medium)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'linear-gradient(135deg, color-mix(in srgb, var(--accent-gold) 8%, transparent) 0%, color-mix(in srgb, var(--bg-app) 95%, transparent) 100%)'
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span className="badge badge-gold" style={{ fontSize: '0.675rem' }}>
                IIA Standard 2010 Aligned
              </span>
              <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
                Audit Committee Charter & Resource Allocation
              </span>
            </div>
            <h2 style={{ fontSize: '1.25rem', margin: 0 }}>
              Risk-Based Annual Audit Plan (RBAP) & Manday Modeler
            </h2>
          </div>

          <button type="button" aria-label="Close RBAP capacity planner modal" className="btn btn-ghost" onClick={onClose} style={{ padding: 6, borderRadius: '50%' }}>
            <X size={20} />
          </button>
        </div>

        {/* Top KPI Metrics Strip */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, 1fr)',
          gap: 12,
          padding: '16px 24px',
          background: 'var(--card-inline-subtle)',
          borderBottom: '1px solid var(--border-subtle)'
        }}>
          <div style={{ padding: '10px 14px', background: 'var(--bg-surface-elevated)', borderRadius: 'var(--radius-sm)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Annual Plan Engagements</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {rbapSchedules.length}
            </div>
            <div style={{ fontSize: '0.675rem', color: 'var(--accent-teal)' }}>8 Committee Ratified</div>
          </div>

          <div style={{ padding: '10px 14px', background: 'var(--bg-surface-elevated)', borderRadius: 'var(--radius-sm)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Budgeted Mandays</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--accent-gold)' }}>
              {totalBudgetedMandays} <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>/ 1,440 Pool</span>
            </div>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-secondary)' }}>
              {Math.round((totalBudgetedMandays / totalAuditorCapacity) * 100)}% capacity allocated
            </div>
          </div>

          <div style={{ padding: '10px 14px', background: 'var(--bg-surface-elevated)', borderRadius: 'var(--radius-sm)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Mandays Burned YTD</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--accent-teal)' }}>
              {totalActualMandays} Days
            </div>
            <div style={{ fontSize: '0.675rem', color: 'var(--status-pass)' }}>On-Track for Q2 Schedule</div>
          </div>

          <div style={{ padding: '10px 14px', background: 'var(--bg-surface-elevated)', borderRadius: 'var(--radius-sm)' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Exposure Under Scope</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--risk-critical)' }}>
              ₹{(rbapSchedules.reduce((acc, s) => acc + (s.financialExposureINR || 0), 0) / 10000000).toFixed(2)} Cr
            </div>
            <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>High-Value Risk Coverage</div>
          </div>
        </div>

        {/* Filter Bar */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '12px 24px',
          borderBottom: '1px solid var(--border-subtle)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: '0.775rem', color: 'var(--text-secondary)' }}>Filter by Quarter:</span>
            {(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map(q => (
              <button
                key={q}
                onClick={() => setQuarterFilter(q)}
                style={{
                  padding: '4px 10px',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '0.725rem',
                  fontWeight: 600,
                  background: quarterFilter === q ? 'var(--accent-gold)' : 'var(--bg-surface-elevated)',
                  color: quarterFilter === q ? 'var(--brand-navy-dark)' : 'var(--text-secondary)',
                  border: '1px solid var(--border-subtle)',
                  cursor: 'pointer'
                }}
              >
                {q}
              </button>
            ))}
          </div>

          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Showing {filteredSchedules.length} audits scheduled
          </div>
        </div>

        {/* Main Schedule Table */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 24px' }}>
          <div className="cal-table-wrapper">
            <table className="cal-table">
              <thead>
                <tr>
                  <th>Audit Title & Scope Rationale</th>
                  <th>Dept & Project</th>
                  <th>Quarter</th>
                  <th>Risk Tier</th>
                  <th>Lead Auditor</th>
                  <th>Mandays (Bud/Act)</th>
                  <th>Status</th>
                  <th>Committee Ratification</th>
                </tr>
              </thead>
              <tbody>
                {filteredSchedules.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>
                      No annual audit schedule entries recorded yet. Schedule an engagement from Annual Audit Plan to track mandays here.
                    </td>
                  </tr>
                ) : filteredSchedules.map(item => (
                  <tr key={item.id} style={{ cursor: 'pointer' }} onClick={() => setSelectedAudit(item)}>
                    <td>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{item.auditTitle}</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2, maxWidth: 320 }}>
                        {item.charterRationale}
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 500, fontSize: '0.8rem' }}>{item.departmentName}</div>
                      {item.projectName && (
                        <div style={{ fontSize: '0.7rem', color: 'var(--accent-teal)' }}>
                          Site: {item.projectName}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className="badge badge-gold" style={{ fontSize: '0.675rem' }}>
                        {item.plannedQuarter}
                      </span>
                    </td>
                    <td>
                      <span style={{
                        padding: '2px 8px',
                        borderRadius: 10,
                        fontSize: '0.675rem',
                        fontWeight: 700,
                        background: item.riskTier === 'TIER_1_CRITICAL' ? 'var(--risk-critical-subtle)' : 'var(--risk-high-subtle)',
                        color: item.riskTier === 'TIER_1_CRITICAL' ? 'var(--risk-critical)' : 'var(--risk-high)'
                      }}>
                        {item.riskTier.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td>
                      <div style={{ fontSize: '0.8rem', fontWeight: 500 }}>{item.leadAuditor}</div>
                      {item.coAuditor && (
                        <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>{item.coAuditor}</div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontWeight: 700, fontFamily: 'var(--font-mono)' }}>{item.budgetedMandays}d</span>
                        <span style={{ color: 'var(--text-muted)' }}>/</span>
                        <span style={{ color: 'var(--accent-teal)', fontFamily: 'var(--font-mono)' }}>{item.actualMandaysUtilized}d</span>
                      </div>
                    </td>
                    <td>
                      <span style={{ fontSize: '0.725rem', color: 'var(--text-secondary)' }}>
                        {item.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td>
                      {item.committeeApproved ? (
                        <span style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--status-pass)', fontSize: '0.75rem', fontWeight: 600 }}>
                          <CheckCircle2 size={14} /> Approved
                        </span>
                      ) : (
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleApproveCommittee(item.id);
                          }}
                          style={{ fontSize: '0.7rem', padding: '3px 8px' }}
                        >
                          Approve
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div style={{
          padding: '14px 24px',
          borderTop: '1px solid var(--border-medium)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'var(--bg-surface-elevated)'
        }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Annual Audit Plan complies with ICAI SIA 220 (Risk Assessment & Internal Audit Planning)
          </div>
          <button className="btn btn-secondary" onClick={onClose}>
            Close Plan Modeler
          </button>
        </div>
      </div>
    </div>
  );
};
