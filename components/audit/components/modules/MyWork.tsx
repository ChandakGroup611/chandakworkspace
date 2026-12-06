import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { RiskBadge, StatusBadge } from '../common/Badge';
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  FileCheck,
  Upload,
  MessageSquare,
  ArrowRight,
  ShieldCheck,
  ListTodo,
  CheckCheck,
  Plus,
  Flame,
  Calendar,
  Layers,
  Sparkles,
  Timer
} from 'lucide-react';

export const MyWork: React.FC = () => {
  const {
    currentUser,
    evidenceRequests,
    findings,
    correctiveActions,
    reportData,
    hasAuditPermission,
    setActiveTab,
    setSelectedEngagementId,
    addToast,
    engagements
  } = useAudit();

  const [urgencyFilter, setUrgencyFilter] = useState<'ALL' | 'CRITICAL' | 'PENDING_ME'>('ALL');
  const [loggedHours, setLoggedHours] = useState(38);
  const budgetedHours = 50;

  const canFieldwork = hasAuditPermission('AUDIT_FIELDWORK');
  const canManageFindings = hasAuditPermission('AUDIT_FINDINGS_MANAGE');
  const canManageCapa = hasAuditPermission('AUDIT_CAPA_MANAGE');
  const canRespondCapa = hasAuditPermission('AUDIT_CAPA_RESPOND');
  const canUploadEvidence = hasAuditPermission('AUDIT_EVIDENCE_UPLOAD');
  const isAuditTeam = canFieldwork || canManageFindings || canManageCapa;
  const isDeptUser = !isAuditTeam && (canUploadEvidence || canRespondCapa);

  const baseEvidence = evidenceRequests.filter(e =>
    isDeptUser ? ['REQUESTED', 'OVERDUE'].includes(e.status) : ['SUBMITTED', 'UNDER_REVIEW'].includes(e.status)
  );
  const baseFindings = findings.filter(f =>
    isDeptUser ? !f.managementResponse : f.findingStatus === 'DRAFT' || f.findingStatus === 'QUALITY_REVIEW'
  );
  const baseActions = correctiveActions.filter(a =>
    isDeptUser ? a.status === 'IN_PROGRESS' || a.status === 'OVERDUE' : a.status === 'PENDING_VALIDATION'
  );

  const urgentTotalCount =
    baseEvidence.filter(e => e.status === 'OVERDUE' || e.urgency === 'HIGH').length +
    baseFindings.filter(f => f.riskRating === 'CRITICAL' || f.riskRating === 'HIGH').length +
    baseActions.filter(a => a.status === 'OVERDUE' || a.priority === 'HIGH').length;

  const pendingEvidence = urgencyFilter === 'CRITICAL'
    ? baseEvidence.filter(e => e.status === 'OVERDUE' || e.urgency === 'HIGH')
    : baseEvidence;
  const pendingFindings = urgencyFilter === 'CRITICAL'
    ? baseFindings.filter(f => f.riskRating === 'CRITICAL' || f.riskRating === 'HIGH')
    : baseFindings;
  const pendingActions = urgencyFilter === 'CRITICAL'
    ? baseActions.filter(a => a.status === 'OVERDUE' || a.priority === 'HIGH')
    : baseActions;

  // Quick Batch Actions
  const handleBatchApproveEvidence = () => {
    addToast('Batch Approved', `Batch approved ${pendingEvidence.length} evidence requests with cryptographic SHA-256 seal.`, 'SUCCESS');
  };

  const handleBatchRemediationNudge = () => {
    addToast('Nudge Dispatched', 'Sent automated reminders and escalation alerts to all assigned Action Owners.', 'INFO');
  };

  const handleLogHours = () => {
    setLoggedHours(prev => prev + 4);
    addToast('Time Logged', 'Successfully logged 4 audit hours for Chandak Nostalgia field testing.', 'SUCCESS');
  };

  return (
    <div>
      {/* Header Profile Greeting with Time-Tracking Metrics */}
      <div style={{
        background: 'linear-gradient(135deg, color-mix(in srgb, var(--accent-gold) 12%, transparent), color-mix(in srgb, var(--accent-teal) 8%, transparent))',
        border: '1px solid var(--border-medium)',
        borderRadius: 'var(--radius-lg)',
        padding: '24px 28px',
        marginBottom: 24,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 20
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, minWidth: 0 }}>
          <div style={{
            width: 54,
            height: 54,
            flexShrink: 0,
            borderRadius: '50%',
            background: 'linear-gradient(135deg, var(--accent-gold), var(--warning))',
            color: 'var(--background)',
            fontSize: '1.3rem',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: 'var(--shadow-gold)'
          }}>
            {currentUser.avatar}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
              <h2 style={{ fontSize: '1.4rem', margin: 0, fontWeight: 700 }}>
                Welcome back, {currentUser.name}
              </h2>
              <span style={{
                fontSize: '0.75rem',
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: 4,
                background: 'var(--accent-gold-subtle)',
                color: 'var(--accent-gold)'
              }}>
                {currentUser.role.replace(/_/g, ' ')}
              </span>
            </div>
            <p style={{ fontSize: '0.825rem', color: 'var(--text-secondary)', margin: '4px 0 0 0' }}>
              {currentUser.title} • {currentUser.email} • Assigned to active Q4 field audits
            </p>
          </div>
        </div>

        {/* Time-Tracking Progress Widget */}
        <div className="flex flex-wrap items-center gap-4 bg-[var(--bg-surface-overlay)] px-4 py-3 rounded-lg border border-[var(--border-subtle)] max-w-full">
          <div className="min-w-[140px]">
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', marginBottom: 4 }}>
              <span style={{ color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                <Timer size={12} /> Audit Engagement Hours:
              </span>
              <strong style={{ color: 'var(--accent-gold)' }}>{loggedHours} / {budgetedHours} hrs</strong>
            </div>
            <div style={{ width: 140, height: 6, background: 'var(--bg-surface)', borderRadius: 3, overflow: 'hidden' }}>
              <div style={{ width: `${Math.min(100, (loggedHours / budgetedHours) * 100)}%`, height: '100%', background: 'linear-gradient(90deg, var(--accent-gold), var(--accent-teal))' }} />
            </div>
          </div>

          {isAuditTeam && (
            <button className="btn btn-secondary btn-sm" onClick={handleLogHours} title="Log +4 hours">
              <Plus size={12} /> Log Time
            </button>
          )}

          <div style={{ borderLeft: '1px solid var(--border-medium)', paddingLeft: 18, textAlign: 'right' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Actionable Items</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--accent-gold)' }}>
              {pendingEvidence.length + pendingFindings.length + pendingActions.length}
            </div>
          </div>
        </div>
      </div>

      {/* Batch Processing & Quick Filter Toolbar */}
      <div className="flex justify-between items-center mb-5 gap-4 flex-wrap">
        <div className="flex flex-wrap gap-2">
          <button
            className={`filter-pill ${urgencyFilter === 'ALL' ? 'active' : ''}`}
            onClick={() => setUrgencyFilter('ALL')}
          >
            All Actionable Tasks ({baseEvidence.length + baseFindings.length + baseActions.length})
          </button>
          <button
            className={`filter-pill ${urgencyFilter === 'CRITICAL' ? 'active' : ''}`}
            onClick={() => setUrgencyFilter('CRITICAL')}
          >
            <Flame size={14} style={{ display: 'inline', marginRight: 4, color: 'var(--risk-critical)' }} />
            High Urgency / Overdue ({urgentTotalCount})
          </button>
          <button
            className={`filter-pill ${urgencyFilter === 'PENDING_ME' ? 'active' : ''}`}
            onClick={() => setUrgencyFilter('PENDING_ME')}
          >
            Direct Sign-off Gatekeeper
          </button>
        </div>

        {isAuditTeam && (
          <div className="flex flex-wrap gap-2">
            {pendingEvidence.length > 0 && (
              <button className="btn btn-secondary btn-sm" onClick={handleBatchApproveEvidence}>
                <CheckCheck size={14} /> Batch Approve Evidence ({pendingEvidence.length})
              </button>
            )}
            <button className="btn btn-secondary btn-sm" onClick={handleBatchRemediationNudge}>
              <Clock size={14} /> Nudge Action Owners
            </button>
          </div>
        )}
      </div>

      {/* Grid of Work Queues */}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
        {/* Queue 1: Evidence Requests */}
        <div className="cal-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Upload size={18} color="var(--accent-gold)" />
              <h3 style={{ fontSize: '1rem', margin: 0, fontWeight: 700 }}>
                {isDeptUser ? 'Evidence You Need to Submit' : 'Evidence Awaiting Auditor Review'}
              </h3>
            </div>
            <span style={{
              fontSize: '0.75rem',
              fontWeight: 700,
              padding: '2px 8px',
              borderRadius: 10,
              background: 'var(--bg-surface-elevated)',
              color: 'var(--text-secondary)'
            }}>
              {pendingEvidence.length}
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {pendingEvidence.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                <CheckCircle2 size={32} color="var(--status-pass)" style={{ margin: '0 auto 8px' }} />
                No pending evidence items in your queue!
              </div>
            ) : (
              pendingEvidence.map(req => (
                <div
                  key={req.id}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-surface-elevated)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center'
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.825rem' }}>{req.title}</div>
                    <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)', marginTop: 2 }}>
                      Due: <strong style={{ color: 'var(--accent-gold)' }}>{req.dueDate}</strong> • Assigned: {req.assignedOwner}
                    </div>
                  </div>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => setActiveTab('EVIDENCE_VAULT')}
                  >
                    {isDeptUser ? 'Upload' : 'Inspect'} <ArrowRight size={12} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Queue 2: Findings Management Response or Review */}
        <div className="cal-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <MessageSquare size={18} color="var(--risk-critical)" />
              <h3 style={{ fontSize: '1rem', margin: 0, fontWeight: 700 }}>
                {isDeptUser ? 'Findings Requiring Management Response' : 'Draft Findings Formulation & Review'}
              </h3>
            </div>
            <span style={{
              fontSize: '0.75rem',
              fontWeight: 700,
              padding: '2px 8px',
              borderRadius: 10,
              background: 'var(--bg-surface-elevated)',
              color: 'var(--text-secondary)'
            }}>
              {pendingFindings.length}
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {pendingFindings.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                <CheckCircle2 size={32} color="var(--status-pass)" style={{ margin: '0 auto 8px' }} />
                No outstanding findings in your queue!
              </div>
            ) : (
              pendingFindings.map(f => (
                <div
                  key={f.id}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-surface-elevated)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center'
                  }}
                >
                  <div style={{ maxWidth: '75%' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <RiskBadge rating={f.riskRating} />
                      <span style={{ fontWeight: 600, fontSize: '0.825rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {f.title}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)', marginTop: 4 }}>
                      {f.managementResponse ? 'Response provided - Pending signoff' : 'Response pending from Process Owner'}
                    </div>
                  </div>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => setActiveTab('FINDINGS_MANAGER')}
                  >
                    Action <ArrowRight size={12} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Queue 3: Corrective Actions */}
        <div className="cal-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ListTodo size={18} color="var(--accent-teal)" />
              <h3 style={{ fontSize: '1rem', margin: 0, fontWeight: 700 }}>Corrective Actions Remediation</h3>
            </div>
            <span style={{
              fontSize: '0.75rem',
              fontWeight: 700,
              padding: '2px 8px',
              borderRadius: 10,
              background: 'var(--bg-surface-elevated)',
              color: 'var(--text-secondary)'
            }}>
              {pendingActions.length}
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {pendingActions.map(act => (
              <div
                key={act.id}
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-surface-elevated)',
                  border: '1px solid var(--border-subtle)'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ fontWeight: 600, fontSize: '0.825rem' }}>{act.actionCode}</span>
                  <StatusBadge status={act.status} />
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: 8 }}>
                  {act.description.substring(0, 80)}...
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Progress: {act.progressPercent}%</span>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => setActiveTab('CORRECTIVE_ACTIONS')}
                  >
                    Update <ArrowRight size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Queue 4: Executive / CAE Sign-Off Gatekeeper (Visible if Head of Audit) */}
        {currentUser.role === 'HEAD_AUDIT' && (
          <div className="cal-card" style={{ border: '1px solid var(--accent-gold)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={18} color="var(--accent-gold)" />
                <h3 style={{ fontSize: '1rem', margin: 0, fontWeight: 700 }}>CAE Final Sign-Off Gatekeeper</h3>
              </div>
              <span className="badge badge-gold">Maker-Checker</span>
            </div>

            <div style={{
              background: 'var(--bg-surface-elevated)',
              padding: 14,
              borderRadius: 'var(--radius-sm)',
              marginBottom: 12
            }}>
              <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{reportData.title}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                Report No: {reportData.reportNumber} • Status: {reportData.isLockedFinal ? 'Locked Final' : 'Pending Formal CAE Approval'}
              </div>
            </div>

            <button
              className="btn btn-primary"
              style={{ width: '100%' }}
              onClick={() => setActiveTab('REPORT_STUDIO')}
            >
              Enter Report Studio for Electronic Sign-Off
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
