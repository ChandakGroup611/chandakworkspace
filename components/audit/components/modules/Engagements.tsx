import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { EngagementStage } from '../../types';
import { RiskBadge, StatusBadge } from '../common/Badge';
import {
  Briefcase,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  FileCheck2,
  FolderLock,
  AlertOctagon,
  Sparkles,
  ArrowRight,
  UserCheck,
  Building2,
  Coins,
  ShieldCheck,
  CheckSquare,
  FolderTree,
  FileText,
  Users
} from 'lucide-react';

const ALL_STAGES: { stage: EngagementStage; label: string; number: number; gates: string[] }[] = [
  { stage: 'PROPOSED', label: '1. Proposed', number: 1, gates: ['Audit universe risk score verified', 'Annual plan alignment confirmed'] },
  { stage: 'RISK_ASSESSMENT', label: '2. Risk Assessment', number: 2, gates: ['Inherent & residual risk factors evaluated', 'Historical findings analyzed'] },
  { stage: 'PLANNING', label: '3. Planning', number: 3, gates: ['Resource allocation & auditor availability', 'Materiality benchmark established'] },
  { stage: 'SCOPE_APPROVAL', label: '4. Scope Approval', number: 4, gates: ['Audit objectives approved by CAE', 'Scope exclusions documented & justified'] },
  { stage: 'FIELDWORK', label: '5. Fieldwork', number: 5, gates: ['Opening meeting held with Process Owners', 'Walkthrough testing commenced'] },
  { stage: 'EVIDENCE_COLLECTION', label: '6. Evidence Collection', number: 6, gates: ['Evidence requests issued with due dates', 'Custody hashes verified'] },
  { stage: 'TESTING', label: '7. Testing', number: 7, gates: ['Sample population extracted', 'Substantive 2-way/3-way test papers signed off'] },
  { stage: 'DRAFT_FINDINGS', label: '8. Draft Findings', number: 8, gates: ['5-part finding formulation complete', 'AI deduplication scan cleared'] },
  { stage: 'INTERNAL_REVIEW', label: '9. Quality Review', number: 9, gates: ['Audit Manager independent quality check', 'Working paper cross-referencing'] },
  { stage: 'MANAGEMENT_DISCUSSION', label: '10. Mgmt Discussion', number: 10, gates: ['Exit conference held with CSO & CFO', 'Fact verification completed'] },
  { stage: 'MANAGEMENT_RESPONSE', label: '11. Mgmt Response', number: 11, gates: ['Formal written responses received', 'Named action owners & target dates'] },
  { stage: 'DRAFT_REPORT_APPROVAL', label: '12. Draft Approval', number: 12, gates: ['Draft report reviewed by Legal & CAE', 'Distribution list finalized'] },
  { stage: 'FINAL_REPORT_ISSUED', label: '13. Final Report Issued', number: 13, gates: ['Digital signature by Chief Audit Executive', 'Immutable vault archiving'] },
  { stage: 'ACTION_MONITORING', label: '14. Action Monitoring', number: 14, gates: ['Remediation tracking active', 'Aging & escalation alerts configured'] },
  { stage: 'CLOSED', label: '15. Closure', number: 15, gates: ['Validation re-testing confirmed effective', 'Audit Committee sign-off on closure'] },
];

export const Engagements: React.FC = () => {
  const {
    engagements,
    selectedEngagementId,
    setSelectedEngagementId,
    advanceEngagementStage,
    departments,
    projects,
    evidenceRequests,
    findings,
    currentUser,
    setActiveTab,
    addToast
  } = useAudit();

  const [showGateModal, setShowGateModal] = useState(false);
  const [checkedGates, setCheckedGates] = useState<Record<string, boolean>>({});

  const currentEngagement = engagements.find(e => e.id === selectedEngagementId) || engagements[0];
  const currentDept = departments.find(d => d.id === currentEngagement?.departmentId);
  const currentProject = projects.find(p => p.id === currentEngagement?.projectId);

  const engagementEvidence = evidenceRequests.filter(e => e.engagementId === currentEngagement?.id);
  const engagementFindings = findings.filter(f => f.engagementId === currentEngagement?.id);

  const currentStageIndex = ALL_STAGES.findIndex(s => s.stage === currentEngagement?.currentStage);
  const nextStageInfo = ALL_STAGES[currentStageIndex + 1];

  const handleOpenGateModal = () => {
    if (!nextStageInfo) return;
    setCheckedGates({});
    setShowGateModal(true);
  };

  const handleConfirmStageAdvance = () => {
    if (nextStageInfo) {
      advanceEngagementStage(currentEngagement.id, nextStageInfo.stage);
      setShowGateModal(false);
    }
  };

  const allGatesChecked = nextStageInfo?.gates.every(g => checkedGates[g]);

  return (
    <div>
      {/* Top Selector Strip */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 20,
        background: 'var(--bg-surface)',
        padding: '12px 18px',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--border-subtle)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Briefcase size={20} color="var(--accent-gold)" />
          <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Active Engagement Workspace:</span>
          <select
            value={selectedEngagementId}
            onChange={e => setSelectedEngagementId(e.target.value)}
            className="form-select"
            style={{ minWidth: 380, fontWeight: 600 }}
          >
            {engagements.map(e => (
              <option key={e.id} value={e.id}>
                {e.engagementCode}: {e.title} ({e.currentStage})
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-secondary btn-sm" onClick={() => setActiveTab('AI_PLANNER')}>
            <Sparkles size={14} color="var(--accent-teal)" /> AI Scope Generator
          </button>
          <button className="btn btn-secondary btn-sm" onClick={() => setActiveTab('REPORT_STUDIO')}>
            Report Studio
          </button>
        </div>
      </div>

      {currentEngagement && (
        <>
          {/* Engagement Overview Hero Card */}
          <div className="cal-card" style={{ marginBottom: 24 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--accent-gold)' }}>
                    {currentEngagement.engagementCode}
                  </span>
                  <RiskBadge rating={currentEngagement.overallRiskRating} />
                  <StatusBadge status={currentEngagement.currentStage} />
                </div>
                <h2 style={{ fontSize: '1.4rem', margin: 0 }}>{currentEngagement.title}</h2>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                  Department: <strong>{currentDept?.name}</strong> • Real Estate Development: <strong>{currentProject?.name || 'Enterprise Multi-Project'}</strong> • Period: <strong>{currentEngagement.quarter} {currentEngagement.financialYear}</strong>
                </div>
              </div>

              {/* Next Stage Advancement Gate */}
              <div style={{ textAlign: 'right' }}>
                <button
                  className="btn btn-primary"
                  onClick={handleOpenGateModal}
                  disabled={currentStageIndex === ALL_STAGES.length - 1}
                >
                  <ShieldCheck size={16} />
                  <span>Advance Stage Gatekeeper</span>
                  <ChevronRight size={16} />
                </button>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 4 }}>
                  Next Stage: <strong>{nextStageInfo?.label || 'Completed & Archived'}</strong>
                </div>
              </div>
            </div>

            {/* 15-Stage Interactive Pipeline Ribbon */}
            <div style={{ marginTop: 24, marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
                <span>15-Stage Audit Governance Pipeline</span>
                <span style={{ color: 'var(--accent-gold)' }}>Stage {currentStageIndex + 1} of 15 ({currentEngagement.stageProgressPercent}% Progress)</span>
              </div>
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(15, 1fr)',
                gap: 4,
                background: 'var(--bg-surface-elevated)',
                padding: 6,
                borderRadius: 'var(--radius-sm)'
              }}>
                {ALL_STAGES.map((s, idx) => {
                  const isCompleted = idx < currentStageIndex;
                  const isCurrent = idx === currentStageIndex;
                  return (
                    <div
                      key={s.stage}
                      title={s.label}
                      style={{
                        height: 28,
                        borderRadius: 4,
                        background: isCompleted ? 'var(--status-pass)' :
                                   isCurrent ? 'linear-gradient(135deg, var(--accent-gold), #B8860B)' : 'rgba(255, 255, 255, 0.05)',
                        color: isCompleted || isCurrent ? '#080D1A' : 'var(--text-muted)',
                        fontSize: '0.65rem',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'default',
                        boxShadow: isCurrent ? '0 0 10px rgba(212, 175, 55, 0.4)' : 'none'
                      }}
                    >
                      {s.number}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Key Parameters Row */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: 16,
              marginTop: 20,
              paddingTop: 16,
              borderTop: '1px solid var(--border-subtle)',
              fontSize: '0.775rem'
            }}>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>Lead Auditor:</span>
                <div style={{ fontWeight: 600, marginTop: 2 }}>{currentEngagement.leadAuditor}</div>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>Audit Manager:</span>
                <div style={{ fontWeight: 600, marginTop: 2 }}>{currentEngagement.auditManager}</div>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>CAE Sign-Off Gate:</span>
                <div style={{ fontWeight: 600, marginTop: 2 }}>{currentEngagement.headApprover}</div>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>Materiality Threshold:</span>
                <div style={{ fontWeight: 700, color: 'var(--accent-gold)', marginTop: 2 }}>
                  ₹{currentEngagement.materialityThresholdCr} Crores
                </div>
              </div>
            </div>
          </div>

          {/* Scope, RACI & Working Papers Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 24, marginBottom: 28 }}>
            {/* Left: Audit Objectives & Approved Scope */}
            <div className="cal-card">
              <h3 style={{ fontSize: '1.05rem', marginBottom: 12 }}>Audit Objectives & Formal Scope</h3>

              <div style={{ marginBottom: 16 }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-gold)', textTransform: 'uppercase' }}>
                  Approved Objectives:
                </span>
                <ul style={{ paddingLeft: 18, marginTop: 6, fontSize: '0.825rem', color: 'var(--text-primary)', lineHeight: 1.6 }}>
                  {currentEngagement.objectives.map((obj, i) => (
                    <li key={i}>{obj}</li>
                  ))}
                </ul>
              </div>

              <div style={{ marginBottom: 16 }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-teal)', textTransform: 'uppercase' }}>
                  In-Scope Transaction Areas:
                </span>
                <ul style={{ paddingLeft: 18, marginTop: 6, fontSize: '0.825rem', color: 'var(--text-primary)', lineHeight: 1.6 }}>
                  {currentEngagement.scope.map((scp, i) => (
                    <li key={i}>{scp}</li>
                  ))}
                </ul>
              </div>

              {currentEngagement.scopeExclusions.length > 0 && (
                <div>
                  <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--risk-critical)', textTransform: 'uppercase' }}>
                    Documented Scope Exclusions:
                  </span>
                  <ul style={{ paddingLeft: 18, marginTop: 6, fontSize: '0.825rem', color: 'var(--text-muted)', lineHeight: 1.6 }}>
                    {currentEngagement.scopeExclusions.map((ex, i) => (
                      <li key={i}>{ex}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* AI Scoping Rationale Banner */}
              {currentEngagement.aiSuggestedScope && (
                <div className="ai-citation-box" style={{ marginTop: 20 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--accent-teal)', fontWeight: 600, fontSize: '0.8rem' }}>
                    <Sparkles size={16} /> Explainable AI Scoping Citation
                  </div>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-primary)', margin: '6px 0 0 0', lineHeight: 1.4 }}>
                    {currentEngagement.aiScopingRationale}
                  </p>
                  {currentEngagement.aiCitations && (
                    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {currentEngagement.aiCitations.map((cit, idx) => (
                        <div key={idx} style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
                          • Citing <strong>{cit.sopCode} {cit.clauseNumber}</strong> (Confidence: {cit.confidence}%)
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right: RACI & Working Papers Folder Tree */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              {/* RACI Matrix Card */}
              <div className="cal-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Users size={18} color="var(--accent-gold)" />
                    <h3 style={{ fontSize: '1rem', margin: 0 }}>Engagement RACI Governance Matrix</h3>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.775rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: 'var(--bg-surface-elevated)', borderRadius: 4 }}>
                    <span style={{ fontWeight: 600 }}>Responsible (R) - Fieldwork Testing:</span>
                    <span>{currentEngagement.leadAuditor}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: 'var(--bg-surface-elevated)', borderRadius: 4 }}>
                    <span style={{ fontWeight: 600 }}>Accountable (A) - Final Report Sign-Off:</span>
                    <strong style={{ color: 'var(--accent-gold)' }}>{currentEngagement.headApprover} (CAE)</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: 'var(--bg-surface-elevated)', borderRadius: 4 }}>
                    <span style={{ fontWeight: 600 }}>Consulted (C) - Process Control Owner:</span>
                    <span>{currentDept?.headName}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: 'var(--bg-surface-elevated)', borderRadius: 4 }}>
                    <span style={{ fontWeight: 600 }}>Informed (I) - Governance Review:</span>
                    <span>Audit Committee / Managing Director</span>
                  </div>
                </div>
              </div>

              {/* Working Papers Explorer */}
              <div className="cal-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <FolderTree size={18} color="var(--accent-teal)" />
                    <h3 style={{ fontSize: '1rem', margin: 0 }}>Working Papers File Tree</h3>
                  </div>
                  <button className="btn btn-ghost btn-sm" onClick={() => setActiveTab('TESTING_WORKSPACE')}>
                    Open Suite <ArrowRight size={14} />
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.75rem' }}>
                  <div style={{ padding: '6px 10px', background: 'var(--bg-surface-elevated)', borderRadius: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <FileText size={14} color="var(--accent-gold)" />
                    <span>WP-01: Sales Pricing Tariff vs Final Agreement Index (Sample Size: 45)</span>
                  </div>
                  <div style={{ padding: '6px 10px', background: 'var(--bg-surface-elevated)', borderRadius: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <FileText size={14} color="var(--accent-gold)" />
                    <span>WP-02: Channel Partner Brokerage Invoices vs RERA Validations</span>
                  </div>
                  <div style={{ padding: '6px 10px', background: 'var(--bg-surface-elevated)', borderRadius: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <FileText size={14} color="var(--accent-gold)" />
                    <span>WP-03: Inventory Auto-Unblock 7-Day Token Forfeiture Reconciliation</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Stage Gatekeeper Verification Modal */}
      {showGateModal && nextStageInfo && (
        <div className="modal-backdrop" onClick={() => setShowGateModal(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>
                  STAGE GATE VERIFICATION
                </span>
                <h3 style={{ margin: '4px 0 0 0', fontSize: '1.15rem' }}>
                  Advance to {nextStageInfo.label}
                </h3>
              </div>
              <button className="btn btn-ghost" onClick={() => setShowGateModal(false)}>✕</button>
            </div>

            <div style={{ padding: '20px 24px' }}>
              <div style={{ fontSize: '0.825rem', color: 'var(--text-secondary)', marginBottom: 16 }}>
                In accordance with Chandak Audit Standards, verify the mandatory prerequisites before transitioning from <strong>{currentEngagement?.currentStage}</strong> to <strong>{nextStageInfo.stage}</strong>:
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 20 }}>
                {nextStageInfo.gates.map((gate, idx) => (
                  <label
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '12px 14px',
                      background: 'var(--bg-surface-elevated)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-sm)',
                      cursor: 'pointer'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={!!checkedGates[gate]}
                      onChange={e => setCheckedGates(prev => ({ ...prev, [gate]: e.target.checked }))}
                      style={{ cursor: 'pointer', width: 16, height: 16, accentColor: 'var(--accent-gold)' }}
                    />
                    <span style={{ fontSize: '0.825rem', fontWeight: 500, color: 'var(--text-primary)' }}>
                      {gate}
                    </span>
                  </label>
                ))}
              </div>

              <div style={{
                background: 'rgba(212, 175, 55, 0.08)',
                padding: '10px 14px',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.725rem',
                color: 'var(--text-secondary)',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                marginBottom: 20
              }}>
                <UserCheck size={16} color="var(--accent-gold)" />
                <span>Gate verification will be logged by actor: <strong>{currentUser.name}</strong> ({currentUser.role})</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button className="btn btn-secondary" onClick={() => setShowGateModal(false)}>
                  Cancel
                </button>
                <button
                  className="btn btn-primary"
                  disabled={!allGatesChecked}
                  onClick={handleConfirmStageAdvance}
                >
                  Confirm Gate & Advance Stage
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
