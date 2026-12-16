import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { RiskBadge, StatusBadge } from '../common/Badge';
import {
  Calendar as CalendarIcon,
  Plus,
  Sparkles,
  Users,
  CheckCircle2,
  Clock,
  Briefcase,
  AlertCircle,
  BarChart2,
  ShieldAlert,
  ArrowRight,
  Download,
  Sliders,
  Layers,
  FolderKanban
} from 'lucide-react';
import { RbapCapacityPlannerModal } from '../graphics/RbapCapacityPlannerModal';
import { AuditorResourceBurnGantt } from '../graphics/AuditorResourceBurnGantt';
import { downloadCSV, resolveAuditDepartmentId } from '../../utils/exportUtils';
import { AuditLiveSummaryBanner } from '../common/AuditLiveSummaryBanner';

export const AuditPlan: React.FC = () => {
  const { engagements, departments, allUsers, createEngagement, setActiveTab, setSelectedEngagementId, hasAuditPermission, addToast } = useAudit();
  const canManageEngagements = hasAuditPermission('AUDIT_ENGAGEMENTS_MANAGE');
  const [selectedQuarter, setSelectedQuarter] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'CALENDAR' | 'GANTT'>('CALENDAR');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showInvestigationModal, setShowInvestigationModal] = useState(false);
  const [isRbapModalOpen, setIsRbapModalOpen] = useState(false);

  // New Engagement Form State
  const [newTitle, setNewTitle] = useState('');
  const [newDeptId, setNewDeptId] = useState(() => resolveAuditDepartmentId(departments, 'sales', 'crm'));
  const [newQuarter, setNewQuarter] = useState<'Q1' | 'Q2' | 'Q3' | 'Q4'>('Q3');
  const [newMateriality, setNewMateriality] = useState(0.25);
  const [newLeadAuditor, setNewLeadAuditor] = useState(() => allUsers[0]?.name || 'Audit Lead');

  // Ad-hoc investigation state
  const [invTitle, setInvTitle] = useState('');
  const [invDept, setInvDept] = useState(() => resolveAuditDepartmentId(departments, 'sales', 'crm'));
  const [invJustification, setInvJustification] = useState('');

  const quarters = ['Q1', 'Q2', 'Q3', 'Q4'];

  const filteredEngagements = selectedQuarter === 'ALL'
    ? engagements
    : engagements.filter(e => e.quarter === selectedQuarter);

  const handleExportAuditPlanCSV = () => {
    const exportData = filteredEngagements.map(e => ({
      'Engagement Code': e.engagementCode,
      'Audit Title': e.title,
      'Quarter': e.quarter,
      'Current Stage': e.currentStage,
      'Progress %': `${e.stageProgressPercent}%`,
      'Lead Auditor': e.leadAuditor,
      'Materiality (Cr)': `₹${e.materialityThresholdCr} Cr`,
      'Risk Rating': e.overallRiskRating
    }));
    downloadCSV('Chandak_Annual_Audit_Plan', exportData);
    addToast('Audit Plan Exported', `${filteredEngagements.length} engagements exported to CSV format`);
  };

  const handleCreateEngagement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageEngagements) {
      addToast('Permission Denied', 'AUDIT_ENGAGEMENTS_MANAGE permission required.', 'ERROR');
      return;
    }
    createEngagement({
      title: newTitle,
      departmentId: newDeptId,
      quarter: newQuarter,
      materialityThresholdCr: Number(newMateriality),
      leadAuditor: newLeadAuditor,
      overallRiskRating: 'HIGH'
    });
    setShowCreateModal(false);
    setNewTitle('');
  };

  const handleTriggerInvestigation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageEngagements) {
      addToast('Permission Denied', 'AUDIT_ENGAGEMENTS_MANAGE permission required.', 'ERROR');
      return;
    }
    createEngagement({
      title: `[SPECIAL INVESTIGATION] ${invTitle}`,
      departmentId: invDept,
      quarter: 'AD_HOC',
      materialityThresholdCr: 0.10,
      leadAuditor: allUsers[0]?.name || 'Audit Lead',
      overallRiskRating: 'CRITICAL',
      objectives: [`Investigate whistleblower trigger: ${invJustification}`],
      scope: ['100% population substantive audit of related transactions']
    });
    setShowInvestigationModal(false);
    setInvTitle('');
    setInvJustification('');
  };

  return (
    <div>
      <div className="flex flex-wrap justify-between items-start gap-4 mb-6">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
            <span className="badge badge-gold">
              <CalendarIcon size={12} /> Board-Approved Master Calendar
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Quarterly Allocation • Resource Capacity Planning
            </span>
          </div>
          <h2 style={{ fontSize: '1.75rem', margin: 0 }}>Annual Audit Plan & Scheduling Master</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: 4 }}>
            FY 2026-27 Audit Master Schedule, Auditor Team Workload, and Ad-Hoc Special Investigations
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className="btn btn-secondary"
            onClick={() => setIsRbapModalOpen(true)}
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <FolderKanban size={15} color="var(--accent-gold)" />
            <span>RBAP Manday Modeler</span>
          </button>
          {canManageEngagements && (
            <>
              <button className="btn btn-danger btn-sm" onClick={() => setShowInvestigationModal(true)}>
                <ShieldAlert size={14} /> Trigger Special Investigation
              </button>
              <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>
                <Plus size={16} /> Schedule Engagement
              </button>
            </>
          )}
        </div>
      </div>

      <AuditLiveSummaryBanner title="Live control exceptions for risk-based planning" />

      {/* Auditor Capacity Strip */}
      <div className="cal-card" style={{ marginBottom: 24 }}>
        <div className="flex flex-wrap justify-between items-center gap-2 mb-3.5">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={18} color="var(--accent-gold)" />
            <h3 style={{ fontSize: '1rem', margin: 0 }}>Audit Staff Capacity & Utilization Tracker (FY 2026-27)</h3>
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Optimal Team Load Benchmark: 80%</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div style={{ background: 'var(--bg-surface-elevated)', padding: 12, borderRadius: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: 4 }}>
              <strong>Rajesh Shenoy (Lead Auditor)</strong>
              <span style={{ color: 'var(--risk-high)', fontWeight: 700 }}>88% Allocated</span>
            </div>
            <div style={{ width: '100%', height: 6, background: 'color-mix(in srgb, var(--foreground) 8%, transparent)', borderRadius: 3, overflow: 'hidden' }}>
              <div style={{ width: '88%', height: '100%', background: 'var(--risk-high)' }} />
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 4 }}>
              Leading: Sales Booking Audit & GFC Drawings Review
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: 12, borderRadius: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: 4 }}>
              <strong>Ananya Deshmukh (Auditor)</strong>
              <span style={{ color: 'var(--risk-critical)', fontWeight: 700 }}>94% Allocated</span>
            </div>
            <div style={{ width: '100%', height: 6, background: 'color-mix(in srgb, var(--foreground) 8%, transparent)', borderRadius: 3, overflow: 'hidden' }}>
              <div style={{ width: '94%', height: '100%', background: 'var(--risk-critical)' }} />
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 4 }}>
              Testing: Accounts Payable & Site Labor Biometrics
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface-elevated)', padding: 12, borderRadius: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: 4 }}>
              <strong>Pooja Iyer (Audit Manager)</strong>
              <span style={{ color: 'var(--status-pass)', fontWeight: 700 }}>72% Allocated</span>
            </div>
            <div style={{ width: '100%', height: 6, background: 'color-mix(in srgb, var(--foreground) 8%, transparent)', borderRadius: 3, overflow: 'hidden' }}>
              <div style={{ width: '72%', height: '100%', background: 'var(--status-pass)' }} />
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 4 }}>
              Reviewing: 4 Active Working Paper Batches
            </div>
          </div>
        </div>
      </div>

      {/* View Mode Toggle and Filter by Quarter */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            className={`btn btn-sm ${viewMode === 'CALENDAR' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setViewMode('CALENDAR')}
          >
            <CalendarIcon size={14} /> Master Calendar
          </button>
          <button
            className={`btn btn-sm ${viewMode === 'GANTT' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setViewMode('GANTT')}
          >
            <Layers size={14} /> Gantt Critical Path
          </button>
        </div>

        <div className="flex flex-wrap gap-2 items-center">
          <button
            className={`filter-pill ${selectedQuarter === 'ALL' ? 'active' : ''}`}
            onClick={() => setSelectedQuarter('ALL')}
          >
            All Schedules ({engagements.length})
          </button>
          {quarters.map(q => (
            <button
              key={q}
              className={`filter-pill ${selectedQuarter === q ? 'active' : ''}`}
              onClick={() => setSelectedQuarter(q)}
            >
              {q} ({engagements.filter(e => e.quarter === q).length})
            </button>
          ))}
          <button
            className="btn btn-secondary btn-sm"
            onClick={handleExportAuditPlanCSV}
            title="Download CSV Master Plan"
          >
            <Download size={14} /> Export Plan (CSV)
          </button>
        </div>
      </div>

      {/* Mode 1: Gantt Critical Path Visualizer */}
      {viewMode === 'GANTT' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20, marginBottom: 28 }}>
          <AuditorResourceBurnGantt />
          <div className="cal-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <h3 style={{ fontSize: '1.05rem', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Layers size={18} color="var(--accent-gold)" />
              <span>FY 2026-27 Audit Fieldwork Gantt Critical Path</span>
            </h3>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Click any track to inspect live working papers
            </span>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <div style={{ minWidth: 840 }}>
              {/* Gantt Header Timeline Columns */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: '280px repeat(4, 1fr)',
                background: 'var(--bg-surface-elevated)',
                borderBottom: '1px solid var(--border-medium)',
                padding: '10px 14px',
                borderRadius: 'var(--radius-sm)',
                fontWeight: 700,
                fontSize: '0.75rem',
                color: 'var(--text-secondary)'
              }}>
                <div>ENGAGEMENT & AUDITOR</div>
                <div style={{ textAlign: 'center' }}>Q1 (APR - JUN)</div>
                <div style={{ textAlign: 'center' }}>Q2 (JUL - SEP)</div>
                <div style={{ textAlign: 'center', color: 'var(--accent-gold)' }}>Q3 (OCT - DEC) • CURRENT</div>
                <div style={{ textAlign: 'center' }}>Q4 (JAN - MAR)</div>
              </div>

              {/* Gantt Engagement Rows */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
                {filteredEngagements.map(eng => {
                  const dept = departments.find(d => d.id === eng.departmentId);
                  const qIndex = quarters.indexOf(eng.quarter as any);
                  const isCurrentQuarter = eng.quarter === 'Q3';

                  return (
                    <div
                      key={eng.id}
                      onClick={() => {
                        setSelectedEngagementId(eng.id);
                        setActiveTab('ENGAGEMENTS');
                      }}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '280px repeat(4, 1fr)',
                        alignItems: 'center',
                        padding: '10px 14px',
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-sm)',
                        cursor: 'pointer',
                        transition: 'border-color var(--transition-fast)'
                      }}
                      onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--accent-gold)'}
                      onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border-subtle)'}
                    >
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.825rem', color: 'var(--text-primary)' }}>
                          {eng.title}
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          {dept?.code} • {eng.leadAuditor} • ₹{eng.materialityThresholdCr} Cr
                        </div>
                      </div>

                      {[0, 1, 2, 3].map(idx => {
                        const isEngQuarter = qIndex === idx || (eng.quarter === 'AD_HOC' && idx === 2);
                        return (
                          <div key={idx} style={{ padding: '0 8px', position: 'relative' }}>
                            {isEngQuarter ? (
                              <div
                                style={{
                                  background: isCurrentQuarter
                                    ? 'linear-gradient(90deg, var(--accent-gold), var(--warning))'
                                    : 'linear-gradient(90deg, var(--accent-teal), var(--accent-teal))',
                                  color: isCurrentQuarter ? 'var(--background)' : 'var(--foreground)',
                                  borderRadius: 6,
                                  padding: '6px 10px',
                                  fontSize: '0.7rem',
                                  fontWeight: 700,
                                  boxShadow: isCurrentQuarter ? 'var(--shadow-gold)' : 'none',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center'
                                }}
                              >
                                <span>{eng.currentStage.replace(/_/g, ' ')}</span>
                                <span>{eng.stageProgressPercent}%</span>
                              </div>
                            ) : (
                              <div style={{ height: 1, borderTop: '1px dashed color-mix(in srgb, var(--text-primary) 8%, transparent)' }} />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* Mode 2: Quarters Visual Grid */}
      {viewMode === 'CALENDAR' && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: 16,
          marginBottom: 28
        }}>
          {quarters.map(quarter => {
            const quarterEngagements = engagements.filter(e => e.quarter === quarter);
            return (
              <div
                key={quarter}
                style={{
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-medium)',
                  borderRadius: 'var(--radius-md)',
                  padding: '16px 18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12
                }}
              >
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  borderBottom: '1px solid var(--border-subtle)',
                  paddingBottom: 8
                }}>
                  <span style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--accent-gold)' }}>
                    {quarter} FY 2026-27
                  </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {quarterEngagements.length} Audits Planned
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {quarterEngagements.map(eng => {
                    const dept = departments.find(d => d.id === eng.departmentId);
                    return (
                      <div
                        key={eng.id}
                        onClick={() => {
                          setSelectedEngagementId(eng.id);
                          setActiveTab('ENGAGEMENTS');
                        }}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--bg-surface-elevated)',
                          border: '1px solid var(--border-subtle)',
                          cursor: 'pointer'
                        }}
                      >
                        <div style={{ fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
                          {eng.title}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.725rem' }}>
                          <span style={{ color: 'var(--text-muted)' }}>{dept?.code} • {eng.leadAuditor}</span>
                          <StatusBadge status={eng.currentStage} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Audit Engagements Detailed Table */}
      <div className="cal-card">
        <div className="cal-table-wrapper">
          <table className="cal-table">
            <thead>
              <tr>
                <th>Engagement Title</th>
                <th>Department</th>
                <th>Period</th>
                <th>Risk Rating</th>
                <th>Current Stage</th>
                <th>Lead Auditor</th>
                <th>Materiality (INR)</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredEngagements.map(eng => {
                const dept = departments.find(d => d.id === eng.departmentId);
                return (
                  <tr key={eng.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{eng.title}</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                        Code: {eng.engagementCode}
                      </div>
                    </td>
                    <td>{dept?.name}</td>
                    <td>
                      <span style={{ fontWeight: 600, color: 'var(--accent-gold)' }}>{eng.quarter}</span> ({eng.financialYear})
                    </td>
                    <td>
                      <RiskBadge rating={eng.overallRiskRating} />
                    </td>
                    <td>
                      <StatusBadge status={eng.currentStage} />
                    </td>
                    <td>{eng.leadAuditor}</td>
                    <td>
                      <span style={{ fontFamily: 'var(--font-mono)' }}>₹{eng.materialityThresholdCr} Cr</span>
                    </td>
                    <td>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setSelectedEngagementId(eng.id);
                          setActiveTab('ENGAGEMENTS');
                        }}
                      >
                        Open Workspace
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Special Investigation Modal */}
      {showInvestigationModal && (
        <div className="modal-backdrop" onClick={() => setShowInvestigationModal(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <span className="badge badge-critical" style={{ fontSize: '0.65rem' }}>FORENSIC TRIGGER</span>
                <h3 style={{ margin: '4px 0 0 0', fontSize: '1.15rem' }}>Initiate Ad-Hoc Special Investigation</h3>
              </div>
              <button className="btn btn-ghost" onClick={() => setShowInvestigationModal(false)}>✕</button>
            </div>

            <form onSubmit={handleTriggerInvestigation} style={{ padding: '20px 24px' }}>
              <div className="form-group">
                <label className="form-label">Investigation Scope Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Forensic Review of Vendor Master Changes & Unauthorized Bank Beneficiaries"
                  value={invTitle}
                  onChange={e => setInvTitle(e.target.value)}
                  className="form-input"
                />
              </div>

              <div className="form-group">
                <label className="form-label">Target Department</label>
                <select
                  value={invDept}
                  onChange={e => setInvDept(e.target.value)}
                  className="form-select"
                >
                  {departments.map(d => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Whistleblower / Audit Trigger Justification</label>
                <textarea
                  rows={3}
                  required
                  placeholder="State the regulatory tip-off, continuous monitoring anomaly, or executive mandate..."
                  value={invJustification}
                  onChange={e => setInvJustification(e.target.value)}
                  className="form-textarea"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowInvestigationModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-danger">
                  Authorize Emergency Investigation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Engagement Modal */}
      {showCreateModal && (
        <div className="modal-backdrop" onClick={() => setShowCreateModal(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Schedule New Internal Audit Engagement</h3>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Initialize audit scope, team assignment, and quarterly period
                </p>
              </div>
              <button className="btn btn-ghost" onClick={() => setShowCreateModal(false)}>✕</button>
            </div>

            <form onSubmit={handleCreateEngagement} style={{ padding: '20px 24px' }}>
              <div className="form-group">
                <label className="form-label">Engagement Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. CRM Lead Allocation, Cancellations & Booking Handover Audit"
                  value={newTitle}
                  onChange={e => setNewTitle(e.target.value)}
                  className="form-input"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div className="form-group">
                  <label className="form-label">Auditable Department</label>
                  <select
                    value={newDeptId}
                    onChange={e => setNewDeptId(e.target.value)}
                    className="form-select"
                  >
                    {departments.map(d => (
                      <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Audit Period / Quarter</label>
                  <select
                    value={newQuarter}
                    onChange={e => setNewQuarter(e.target.value as any)}
                    className="form-select"
                  >
                    <option value="Q1">Q1 FY26 (Apr - Jun)</option>
                    <option value="Q2">Q2 FY26 (Jul - Sep)</option>
                    <option value="Q3">Q3 FY26 (Oct - Dec)</option>
                    <option value="Q4">Q4 FY26 (Jan - Mar)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div className="form-group">
                  <label className="form-label">Lead Auditor Assigned</label>
                  <input
                    type="text"
                    required
                    value={newLeadAuditor}
                    onChange={e => setNewLeadAuditor(e.target.value)}
                    className="form-input"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Materiality Threshold (INR Crores)</label>
                  <input
                    type="number"
                    step="0.05"
                    required
                    value={newMateriality}
                    onChange={e => setNewMateriality(Number(e.target.value))}
                    className="form-input"
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowCreateModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Confirm & Schedule Audit
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RBAP Manday Capacity Modeler Modal */}
      <RbapCapacityPlannerModal
        isOpen={isRbapModalOpen}
        onClose={() => setIsRbapModalOpen(false)}
      />
    </div>
  );
};
