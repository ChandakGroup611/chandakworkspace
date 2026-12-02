import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { CorrectiveAction, ActionStatus } from '../../types';
import { RiskBadge, StatusBadge } from '../common/Badge';
import {
  ListTodo,
  Search,
  Download
} from 'lucide-react';

export const CorrectiveActions: React.FC = () => {
  const { correctiveActions, updateActionProgress, verifyActionClosure, currentUser, addToast } = useAudit();
  const [selectedAction, setSelectedAction] = useState<CorrectiveAction | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchFilter, setSearchFilter] = useState<string>('');
  const [progressInput, setProgressInput] = useState<number>(0);
  const [newStatus, setNewStatus] = useState<ActionStatus>('IN_PROGRESS');
  const [validationConclusion, setValidationConclusion] = useState('');

  const isAuditTeam = ['HEAD_AUDIT', 'AUDIT_MGR', 'LEAD_AUDITOR', 'SUPER_ADMIN'].includes(currentUser.role);

  const filteredActions = correctiveActions.filter(a => {
    const matchesStatus = statusFilter === 'ALL' || a.status === statusFilter;
    const matchesSearch =
      a.actionCode.toLowerCase().includes(searchFilter.toLowerCase()) ||
      a.description.toLowerCase().includes(searchFilter.toLowerCase()) ||
      a.assignedOwner.toLowerCase().includes(searchFilter.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  const handleExportActionsCSV = () => {
    const headers = ['Action Code', 'Description', 'Finding Title', 'Assigned Owner', 'Auditor Reviewer', 'Priority', 'Target Date', 'Progress %', 'Status', 'Escalation Level'];
    const rows = filteredActions.map(a => [
      `"${a.actionCode}"`,
      `"${a.description.replace(/"/g, '""')}"`,
      `"${a.findingTitle.replace(/"/g, '""')}"`,
      `"${a.assignedOwner}"`,
      `"${a.auditorReviewer}"`,
      a.priority,
      a.targetDate,
      `${a.progressPercent}%`,
      a.status,
      a.escalationLevel
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Chandak_CAPA_Remediation_Tracker_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    addToast('CAPA Register Exported', `${filteredActions.length} remedial actions exported to CSV format`);
  };

  const handleOpenActionModal = (act: CorrectiveAction) => {
    setSelectedAction(act);
    setProgressInput(act.progressPercent);
    setNewStatus(act.status);
    setValidationConclusion(act.validationConclusion || '');
  };

  const handleUpdateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedAction) {
      if (newStatus === 'CLOSED' && isAuditTeam) {
        verifyActionClosure(selectedAction.id, validationConclusion || 'Verified remediation implemented and control gap resolved.');
      } else {
        updateActionProgress(selectedAction.id, progressInput, newStatus);
      }
      setSelectedAction(null);
    }
  };

  const openCount = correctiveActions.filter(a => a.status === 'OPEN' || a.status === 'IN_PROGRESS').length;
  const overdueCount = correctiveActions.filter(a => a.status === 'OVERDUE').length;
  const closedCount = correctiveActions.filter(a => a.status === 'CLOSED').length;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold">
              <ListTodo size={12} /> Closed-Loop Remediation Architecture
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Independent Validation Testing • Escalation Tiers
            </span>
          </div>
          <h2 style={{ fontSize: '1.75rem', margin: 0 }}>Corrective Action Tracking & Escalations</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: 4 }}>
            Monitor management commitments to closure, track aging, and enforce auditor validation testing
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <button
            className="btn btn-secondary"
            onClick={handleExportActionsCSV}
            title="Download CSV Remediation Tracker"
          >
            <Download size={15} />
            <span>Export CAPA Register (CSV)</span>
          </button>
        </div>
      </div>

      {/* KPI Metric Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginBottom: 24 }}>
        <div className="metric-box">
          <span className="metric-title">Active In-Progress</span>
          <div className="metric-value" style={{ color: 'var(--accent-gold)' }}>{openCount}</div>
          <div className="metric-sub">Remediation milestones being executed</div>
        </div>
        <div className="metric-box">
          <span className="metric-title">Overdue Escalations</span>
          <div className="metric-value" style={{ color: 'var(--risk-critical)' }}>{overdueCount}</div>
          <div className="metric-sub">Escalated to Dept Head / Audit Committee</div>
        </div>
        <div className="metric-box">
          <span className="metric-title">Verified Closed</span>
          <div className="metric-value" style={{ color: 'var(--status-pass)' }}>{closedCount}</div>
          <div className="metric-sub">Auditor re-tested & verified effective</div>
        </div>
        <div className="metric-box">
          <span className="metric-title">Closure Velocity</span>
          <div className="metric-value" style={{ color: 'var(--accent-teal)' }}>
            {Math.round((closedCount / correctiveActions.length) * 100)}%
          </div>
          <div className="metric-sub">Total remedial portfolio resolved</div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', gap: 8 }}>
          {['ALL', 'IN_PROGRESS', 'OVERDUE', 'PENDING_VALIDATION', 'CLOSED'].map(st => (
            <button
              key={st}
              className={`filter-pill ${statusFilter === st ? 'active' : ''}`}
              onClick={() => setStatusFilter(st)}
            >
              {st.replace(/_/g, ' ')} ({st === 'ALL' ? correctiveActions.length : correctiveActions.filter(a => a.status === st).length})
            </button>
          ))}
        </div>

        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          background: 'var(--bg-surface-elevated)',
          border: '1px solid var(--border-medium)',
          borderRadius: 'var(--radius-sm)',
          padding: '6px 12px',
          width: 280
        }}>
          <Search size={15} color="var(--text-muted)" />
          <input
            type="text"
            placeholder="Search action code or owner..."
            value={searchFilter}
            onChange={e => setSearchFilter(e.target.value)}
            style={{
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: 'var(--text-primary)',
              fontSize: '0.825rem',
              width: '100%'
            }}
          />
        </div>
      </div>

      {/* Actions Table */}
      <div className="cal-card">
        <div className="cal-table-wrapper">
          <table className="cal-table">
            <thead>
              <tr>
                <th>Action Code</th>
                <th>Remediation Commitment & Finding</th>
                <th>Assigned Owner</th>
                <th>Auditor Reviewer</th>
                <th>Priority</th>
                <th>Target Date</th>
                <th>Progress %</th>
                <th>Status</th>
                <th>Escalation</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredActions.map(act => (
                <tr key={act.id}>
                  <td>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--accent-gold)' }}>
                      {act.actionCode}
                    </span>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600, fontSize: '0.825rem' }}>{act.description}</div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      Finding: {act.findingTitle}
                    </div>
                  </td>
                  <td>
                    <div style={{ fontSize: '0.8rem', fontWeight: 500 }}>{act.assignedOwner}</div>
                    <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>{act.assignedOwnerEmail}</div>
                  </td>
                  <td style={{ fontSize: '0.775rem' }}>{act.auditorReviewer}</td>
                  <td>
                    <RiskBadge rating={act.priority} />
                  </td>
                  <td style={{ fontSize: '0.8rem', fontWeight: act.status === 'OVERDUE' ? 700 : 500, color: act.status === 'OVERDUE' ? 'var(--risk-critical)' : 'inherit' }}>
                    {act.targetDate}
                  </td>
                  <td style={{ width: 120 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ flex: 1, height: 6, background: 'rgba(255, 255, 255, 0.08)', borderRadius: 3, overflow: 'hidden' }}>
                        <div style={{
                          width: `${act.progressPercent}%`,
                          height: '100%',
                          background: act.status === 'CLOSED' ? 'var(--status-pass)' : 'var(--accent-gold)'
                        }} />
                      </div>
                      <span style={{ fontSize: '0.725rem', fontFamily: 'var(--font-mono)' }}>{act.progressPercent}%</span>
                    </div>
                  </td>
                  <td>
                    <StatusBadge status={act.status} />
                  </td>
                  <td>
                    {act.escalationLevel !== 'NONE' ? (
                      <span style={{
                        padding: '2px 6px',
                        borderRadius: 4,
                        fontSize: '0.675rem',
                        fontWeight: 700,
                        background: 'var(--risk-critical-subtle)',
                        color: '#FB7185'
                      }}>
                        {act.escalationLevel.replace(/_/g, ' ')}
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.725rem' }}>Normal</span>
                    )}
                  </td>
                  <td>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleOpenActionModal(act)}
                    >
                      Update
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Action Update Modal */}
      {selectedAction && (
        <div className="modal-backdrop" onClick={() => setSelectedAction(null)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>{selectedAction.actionCode}</h3>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Owner: {selectedAction.assignedOwner} • Reviewer: {selectedAction.auditorReviewer}
                </p>
              </div>
              <button className="btn btn-ghost" onClick={() => setSelectedAction(null)}>✕</button>
            </div>

            <form onSubmit={handleUpdateSubmit} style={{ padding: '20px 24px' }}>
              <div style={{ background: 'var(--bg-surface-elevated)', padding: 14, borderRadius: 'var(--radius-sm)', marginBottom: 16 }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Agreed Corrective Action:</div>
                <div style={{ fontSize: '0.85rem', fontWeight: 600, marginTop: 2 }}>{selectedAction.description}</div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div className="form-group">
                  <label className="form-label">Remediation Status</label>
                  <select
                    value={newStatus}
                    onChange={e => setNewStatus(e.target.value as ActionStatus)}
                    className="form-select"
                  >
                    <option value="IN_PROGRESS">In Progress</option>
                    <option value="EVIDENCE_SUBMITTED">Evidence Submitted by Dept</option>
                    <option value="PENDING_VALIDATION">Pending Auditor Validation</option>
                    {isAuditTeam && <option value="CLOSED">CLOSED (Auditor Verified Effective)</option>}
                    <option value="OVERDUE">Overdue</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Progress Percentage ({progressInput}%)</label>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={progressInput}
                    onChange={e => setProgressInput(Number(e.target.value))}
                    style={{ marginTop: 10, width: '100%', accentColor: 'var(--accent-gold)' }}
                  />
                </div>
              </div>

              {/* Validation Testing notes for Audit Team */}
              {isAuditTeam && (
                <div className="form-group">
                  <label className="form-label">Auditor Validation Testing & Conclusion</label>
                  <textarea
                    rows={2}
                    placeholder="Document sample re-testing performed to confirm control remediation..."
                    value={validationConclusion}
                    onChange={e => setValidationConclusion(e.target.value)}
                    className="form-textarea"
                  />
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setSelectedAction(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save Action Progress
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
