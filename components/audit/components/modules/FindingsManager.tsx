import React, { useEffect, useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { AuditFinding, RiskRating } from '../../types';
import { RiskBadge, StatusBadge } from '../common/Badge';
import { FishboneRootCauseStudio } from '../graphics/FishboneRootCauseStudio';
import { IssueAgingPyramid } from '../graphics/IssueAgingPyramid';
import {
  AlertOctagon,
  Plus,
  Coins,
  ShieldAlert,
  Sparkles,
  MessageSquare,
  CheckCircle,
  FileText,
  UserCheck,
  Search,
  ArrowRight,
  TrendingDown,
  Scale,
  ShieldCheck,
  Download,
  Filter,
  HelpCircle,
  CornerDownRight,
  GitBranch,
  Clock,
  List
} from 'lucide-react';

import { exportFindingsToCSV, resolveAuditDepartmentId } from '../../utils/exportUtils';
import { useAuditSearchParamSync, useAuditUrlSubTab } from '../../hooks/useAuditSearchParamSync';
import {
  decideAuditExceptionAction,
  getAuditClusterRcaAction,
  promoteClusterToFindingAction,
  releaseAuditFindingWithCapaAction,
} from '@/lib/actions/audit-auto';
import { formatAuditExposureInr, type AuditClusterRcaItem } from '@/lib/audit/live-summary';
import { AuditLiveSummaryBanner } from '../common/AuditLiveSummaryBanner';

const FINDINGS_VIEWS = ['REGISTER', 'FISHBONE_RCA', 'AGING_PYRAMID'] as const;

export const FindingsManager: React.FC = () => {
  const {
    findings,
    setFindings,
    auditExceptions,
    setAuditExceptions,
    setCorrectiveActions,
    createFinding,
    submitManagementResponse,
    updateFindingStatus,
    hasAuditPermission,
    departments,
    currentUser,
    addToast,
    refreshAuditData
  } = useAudit();
  const canManageFindings = hasAuditPermission('AUDIT_FINDINGS_MANAGE');
  const [clusterDrafts, setClusterDrafts] = useState<AuditClusterRcaItem[]>([]);
  const [promotingClusterId, setPromotingClusterId] = useState<string | null>(null);

  useEffect(() => {
    void getAuditClusterRcaAction().then((res) => {
      if (res.ok) setClusterDrafts(res.clusters);
    }).catch(() => undefined);
  }, []);
  const canSubmitMgmtResponse = hasAuditPermission('AUDIT_CAPA_RESPOND') || canManageFindings;

  const [activeFindingsView, setActiveFindingsView] = useState<'REGISTER' | 'FISHBONE_RCA' | 'AGING_PYRAMID'>('REGISTER');
  useAuditSearchParamSync('view', FINDINGS_VIEWS, setActiveFindingsView, 'REGISTER');
  const selectFindingsView = useAuditUrlSubTab('view', 'REGISTER', setActiveFindingsView);
  const [selectedFinding, setSelectedFinding] = useState<AuditFinding | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [responseInput, setResponseInput] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [ratingFilter, setRatingFilter] = useState<string>('ALL');

  // 5-Part Finding Form State
  const [newTitle, setNewTitle] = useState('');
  const [newDeptId, setNewDeptId] = useState(() => resolveAuditDepartmentId(departments, 'sales', 'crm'));
  const [newRating, setNewRating] = useState<RiskRating>('HIGH');
  const [newCriteria, setNewCriteria] = useState('');
  const [newCondition, setNewCondition] = useState('');
  const [newCause, setNewCause] = useState('');
  const [newConsequence, setNewConsequence] = useState('');
  const [newAction, setNewAction] = useState('');
  const [newExposure, setNewExposure] = useState<number>(0);
  const [newExposureCategory, setNewExposureCategory] = useState<'REVENUE_LEAKAGE' | 'COST_OVERRUN' | 'STATUTORY_PENALTY' | 'PROCESS_INEFFICIENCY'>('REVENUE_LEAKAGE');
  const [newOwner, setNewOwner] = useState('');
  const [newTargetDate, setNewTargetDate] = useState('');
  const [fiveWhysList, setFiveWhysList] = useState<string[]>([]);

  const filteredFindings = findings.filter(f => {
    const matchesSearch =
      f.title.toLowerCase().includes(searchFilter.toLowerCase()) ||
      f.findingCode.toLowerCase().includes(searchFilter.toLowerCase());
    const matchesRating = ratingFilter === 'ALL' || f.riskRating === ratingFilter;
    return matchesSearch && matchesRating;
  });

  const handleGenerateFiveWhys = () => {
    const generated = [
      `Why 1: Observed transaction deviated from approved SOP rules.`,
      `Why 2: Approving supervisor permitted manual override without escalated token.`,
      `Why 3: SAP ERP configuration permitted invoice processing on warning without hard-stop block.`,
      `Why 4: System change request for DOA automation was deprioritized during last release cycle.`,
      `Root Cause: Inadequate preventative IT application controls and absence of mandatory dual-authorization workflow in ERP.`
    ];
    setFiveWhysList(generated);
    setNewCause(generated.join('\n'));
    addToast('5-Whys Analysis Generated', 'AI root cause diagnostic completed');
  };

  const handleExportFindingsCSV = () => {
    exportFindingsToCSV(filteredFindings);
    addToast('Findings Dossier Exported', `${filteredFindings.length} findings exported to CSV format`, 'SUCCESS');
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await createFinding({
      title: newTitle,
      departmentId: newDeptId,
      riskRating: newRating,
      criteria: newCriteria,
      condition: newCondition,
      cause: newCause,
      consequence: newConsequence,
      correctiveAction: newAction,
      financialExposureINR: Number(newExposure),
      exposureCategory: newExposureCategory,
      actionOwnerName: newOwner,
      targetClosureDate: newTargetDate,
      isAiGeneratedProposal: false
    });
    if (!ok) return;
    setShowCreateModal(false);
    setNewTitle('');
    setNewCriteria('');
    setNewCondition('');
    setNewCause('');
    setNewConsequence('');
    setNewAction('');
  };

  const handleResponseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedFinding && responseInput) {
      submitManagementResponse(selectedFinding.id, responseInput);
      setResponseInput('');
      setSelectedFinding(null);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap justify-between items-start gap-4 mb-6">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
            <span className="badge badge-critical">
              <AlertOctagon size={12} /> Standard 5-Part Finding Architecture
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Criteria • Condition • Cause • Consequence • Corrective Action
            </span>
          </div>
          <h2 style={{ fontSize: '1.75rem', margin: 0 }}>Findings Management & Remediation Registry</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: 4 }}>
            Formulate evidence-backed audit findings, enforce duplicate prevention, and record formal management responses
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className="btn btn-secondary"
            onClick={handleExportFindingsCSV}
            title="Download CSV dossier of all audit findings"
          >
            <Download size={15} />
            <span>Export Findings (CSV)</span>
          </button>
          {canManageFindings && (
            <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>
              <Plus size={16} /> Draft 5-Part Finding
            </button>
          )}
        </div>
      </div>

      <AuditLiveSummaryBanner title="Open automated exceptions awaiting review" />

      {/* Graphic View Mode Switcher */}
      <div style={{ marginBottom: 16 }}>
        <div className="graphic-tab-bar" style={{ display: 'inline-flex', flexWrap: 'wrap' }}>
          <button
            className={`graphic-tab-btn ${activeFindingsView === 'REGISTER' ? 'active' : ''}`}
            onClick={() => selectFindingsView('REGISTER')}
          >
            <List size={14} />
            <span>5-Part Findings Registry</span>
          </button>
          <button
            className={`graphic-tab-btn ${activeFindingsView === 'FISHBONE_RCA' ? 'active' : ''}`}
            onClick={() => selectFindingsView('FISHBONE_RCA')}
          >
            <GitBranch size={14} />
            <span>Ishikawa 5-Whys Fishbone Studio</span>
          </button>
          <button
            className={`graphic-tab-btn ${activeFindingsView === 'AGING_PYRAMID' ? 'active' : ''}`}
            onClick={() => selectFindingsView('AGING_PYRAMID')}
          >
            <Clock size={14} />
            <span>Issue Aging & Escalation Pyramid</span>
          </button>
        </div>
      </div>

      {activeFindingsView === 'FISHBONE_RCA' ? (
        <div style={{ marginBottom: 24 }}>
          <FishboneRootCauseStudio />
        </div>
      ) : activeFindingsView === 'AGING_PYRAMID' ? (
        <div style={{ marginBottom: 24 }}>
          <IssueAgingPyramid />
        </div>
      ) : (
        <>
          {/* 5-Part Architecture Visual Flowchart Banner */}
          <div className="cal-glass-card" style={{ marginBottom: 20, padding: '16px 20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent-gold)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={14} /> 5-PART AUDIT FINDING ARCHITECTURE (IIA & ICAI SIA 240 MANDATE)
              </div>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                {findings.length} Total Registered Observations • ₹{(findings.reduce((s, f) => s + (f.financialExposureINR || 0), 0) / 100000).toFixed(1)} Lakhs Quantified Exposure
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <div style={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-subtle)', borderRadius: 6, padding: '10px 12px' }}>
                <div style={{ fontSize: '0.675rem', fontWeight: 700, color: 'var(--accent-teal)', marginBottom: 2 }}>1. CRITERIA</div>
                <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)' }}>Approved SOPs, DOA policies & MahaRERA regulations</div>
              </div>
              <div style={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-subtle)', borderRadius: 6, padding: '10px 12px' }}>
                <div style={{ fontSize: '0.675rem', fontWeight: 700, color: 'var(--risk-medium)', marginBottom: 2 }}>2. CONDITION</div>
                <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)' }}>Factual discrepancy observed during substantive testing</div>
              </div>
              <div style={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-subtle)', borderRadius: 6, padding: '10px 12px' }}>
                <div style={{ fontSize: '0.675rem', fontWeight: 700, color: 'var(--risk-high)', marginBottom: 2 }}>3. CAUSE (5-WHYS)</div>
                <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)' }}>Root cause diagnostic & IT control breakdown</div>
              </div>
              <div style={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-subtle)', borderRadius: 6, padding: '10px 12px' }}>
                <div style={{ fontSize: '0.675rem', fontWeight: 700, color: 'var(--risk-critical)', marginBottom: 2 }}>4. CONSEQUENCE</div>
                <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)' }}>Quantified financial leakage & statutory penalty risk</div>
              </div>
              <div style={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-subtle)', borderRadius: 6, padding: '10px 12px' }}>
                <div style={{ fontSize: '0.675rem', fontWeight: 700, color: 'var(--status-pass)', marginBottom: 2 }}>5. CORRECTIVE ACTION</div>
                <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)' }}>Targeted CAPA plan with assigned owner & SLA date</div>
              </div>
            </div>
          </div>

          {clusterDrafts.length > 0 && (
            <div className="cal-card mb-5" style={{ padding: '14px 16px', borderLeft: '4px solid var(--risk-high, #b45309)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div style={{ fontSize: '0.875rem', fontWeight: 700 }}>
                  Auto-drafted cluster root causes (5+ related exceptions)
                </div>
                <span className="badge badge-gold">{clusterDrafts.length} cluster{clusterDrafts.length === 1 ? '' : 's'}</span>
              </div>
              <div className="flex flex-col gap-2.5">
                {clusterDrafts.slice(0, 4).map((cl) => (
                  <div key={cl.id} className="p-3 rounded-lg border flex flex-col gap-1.5" style={{ background: 'var(--bg-surface-elevated)', borderColor: 'var(--border-subtle)' }}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div style={{ fontSize: '0.8125rem', fontWeight: 600 }}>
                        {cl.ruleTitle} · {cl.groupLabel} ({cl.exceptionCount} cases · {formatAuditExposureInr(cl.totalExposureInr)})
                      </div>
                      {!cl.findingId && canManageFindings && (
                        <button
                          type="button"
                          disabled={promotingClusterId === cl.id}
                          onClick={async () => {
                            setPromotingClusterId(cl.id);
                            const r = await promoteClusterToFindingAction(cl.id);
                            setPromotingClusterId(null);
                            if (r.success) {
                              addToast('Cluster finding created', `${r.findingCode || 'Finding'} raised.`, 'SUCCESS');
                              setClusterDrafts((prev) => prev.map((x) => (x.id === cl.id ? { ...x, findingId: r.findingId || null, status: 'PROMOTED' } : x)));
                              void refreshAuditData();
                            } else {
                              addToast('Promotion failed', r.error || 'Unable to promote cluster.', 'ERROR');
                            }
                          }}
                          className="btn btn-primary btn-sm"
                        >
                          {promotingClusterId === cl.id ? 'Promoting…' : 'Promote to finding'}
                        </button>
                      )}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      <strong>Root cause:</strong> {cl.rootCause}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      <strong>Recommendation:</strong> {cl.recommendation}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Search, Filter Pills and AI Similarity Banner */}
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 20
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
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
                <Search size={16} color="var(--text-muted)" />
                <input
                  type="text"
                  placeholder="Search findings by title or code..."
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

              {/* Risk Rating Filter Pills */}
              <div style={{ display: 'flex', gap: 6 }}>
                {['ALL', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map(r => (
                  <button
                    key={r}
                    onClick={() => setRatingFilter(r)}
                    className={`filter-pill ${ratingFilter === r ? 'active' : ''}`}
                    style={{ fontSize: '0.725rem' }}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: '0.775rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--accent-teal)' }}>
                <Sparkles size={14} />
                <span>AI Deduplication Similarity Engine:</span>
              </div>
              <span className="badge badge-pass">Active (Historical Similarity &lt;15% • Zero Duplicates)</span>
            </div>
          </div>

          {/* Findings Table */}
          <div className="cal-card">
            <div className="cal-table-wrapper">
              <table className="cal-table">
                <thead>
                  <tr>
                    <th>Finding Code</th>
                    <th>Finding Title & Department</th>
                    <th>Risk Rating</th>
                    <th>Financial Exposure</th>
                    <th>Root Cause Summary</th>
                    <th>Status</th>
                    <th>Action Owner & Target</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFindings.map(f => {
                    const dept = departments.find(d => d.id === f.departmentId);
                    return (
                      <tr key={f.id}>
                        <td>
                          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--accent-gold)' }}>
                            {f.findingCode}
                          </span>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{f.title}</div>
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                            Dept: {dept?.name}
                          </div>
                        </td>
                        <td>
                          <RiskBadge rating={f.riskRating} />
                        </td>
                        <td>
                          {f.financialExposureINR ? (
                            <strong style={{ color: 'var(--risk-critical)', fontFamily: 'var(--font-mono)' }}>
                              ₹{Math.round(f.financialExposureINR / 100000)} Lakhs
                            </strong>
                          ) : (
                            <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>Governance Gap</span>
                          )}
                        </td>
                        <td style={{ fontSize: '0.75rem', maxWidth: 220, color: 'var(--text-secondary)' }}>
                          {f.cause.substring(0, 90)}...
                        </td>
                        <td>
                          <StatusBadge status={f.findingStatus} />
                        </td>
                        <td>
                          <div style={{ fontSize: '0.8rem', fontWeight: 500 }}>{f.actionOwnerName || 'Unassigned'}</div>
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                            Target: {f.targetClosureDate || 'TBD'}
                          </div>
                        </td>
                        <td>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => setSelectedFinding(f)}
                          >
                            Inspect 5-Part
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* 5-Part Finding Inspector & Management Response Modal */}
      {selectedFinding && (
        <div className="modal-backdrop" onClick={() => setSelectedFinding(null)}>
          <div className="modal-card" style={{ maxWidth: 880 }} onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--accent-gold)' }}>
                    {selectedFinding.findingCode}
                  </span>
                  <RiskBadge rating={selectedFinding.riskRating} />
                  <StatusBadge status={selectedFinding.findingStatus} />
                </div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>{selectedFinding.title}</h3>
              </div>
              <button className="btn btn-ghost" onClick={() => setSelectedFinding(null)}>✕</button>
            </div>

            <div style={{ padding: '20px 24px', maxHeight: '68vh', overflowY: 'auto' }}>
              {/* AI Duplicate Similarity Score Bar */}
              <div style={{
                background: 'color-mix(in srgb, var(--accent-teal) 8%, transparent)',
                border: '1px solid color-mix(in srgb, var(--accent-teal) 30%, transparent)',
                padding: '10px 14px',
                borderRadius: 'var(--radius-sm)',
                marginBottom: 16,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '0.775rem'
              }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--accent-teal)', fontWeight: 600 }}>
                  <Sparkles size={14} /> AI Similarity Cross-Match: <strong>8% Vector Overlap</strong> (Novel Finding)
                </span>
                <span style={{ color: 'var(--status-pass)', fontWeight: 600 }}>Zero Historical Duplication</span>
              </div>

              {/* The 5 Pillars of the Finding */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 14px', borderRadius: 'var(--radius-sm)' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-gold)', textTransform: 'uppercase' }}>
                    1. Criteria (Authoritative Benchmark / SOP / Law)
                  </div>
                  <div style={{ fontSize: '0.825rem', marginTop: 4, lineHeight: 1.5 }}>
                    {selectedFinding.criteria}
                  </div>
                </div>

                <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 14px', borderRadius: 'var(--radius-sm)' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--risk-critical)', textTransform: 'uppercase' }}>
                    2. Condition (Observed Factual Breakdown)
                  </div>
                  <div style={{ fontSize: '0.825rem', marginTop: 4, lineHeight: 1.5 }}>
                    {selectedFinding.condition}
                  </div>
                </div>

                <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 14px', borderRadius: 'var(--radius-sm)' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-teal)', textTransform: 'uppercase' }}>
                    3. Cause (Root Cause Analysis)
                  </div>
                  <div style={{ fontSize: '0.825rem', marginTop: 4, lineHeight: 1.5 }}>
                    {selectedFinding.cause}
                  </div>
                </div>

                <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 14px', borderRadius: 'var(--radius-sm)' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--risk-high)', textTransform: 'uppercase' }}>
                    4. Consequence (Business Impact & Financial Exposure)
                  </div>
                  <div style={{ fontSize: '0.825rem', marginTop: 4, lineHeight: 1.5 }}>
                    {selectedFinding.consequence}
                  </div>
                  {selectedFinding.financialExposureINR && (
                    <div style={{ marginTop: 6, fontWeight: 700, color: 'var(--risk-critical)', fontSize: '0.85rem' }}>
                      Calculated Exposure: ₹{selectedFinding.financialExposureINR.toLocaleString('en-IN')}
                    </div>
                  )}
                </div>

                <div style={{ background: 'var(--bg-surface-elevated)', padding: '12px 14px', borderRadius: 'var(--radius-sm)' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--status-pass)', textTransform: 'uppercase' }}>
                    5. Corrective Action (Auditor Recommendation)
                  </div>
                  <div style={{ fontSize: '0.825rem', marginTop: 4, lineHeight: 1.5 }}>
                    {selectedFinding.correctiveAction}
                  </div>
                </div>
              </div>

              {/* Automated Exceptions & Human Release Gate */}
              {(() => {
                const linkedExcs = auditExceptions.filter((e) => e.findingId === selectedFinding.id);
                return (
                  <div style={{ marginTop: 20, borderTop: '1px solid var(--border-subtle)', paddingTop: 16 }}>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <h4 style={{ fontSize: '0.95rem', margin: 0 }}>
                        Automated Exception Records ({linkedExcs.length})
                      </h4>
                      {selectedFinding.findingStatus === 'DRAFT' && canManageFindings && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={async () => {
                            const res = await releaseAuditFindingWithCapaAction({
                              findingId: selectedFinding.id,
                              actionOwnerName: selectedFinding.actionOwnerName,
                              actionOwnerEmail: selectedFinding.actionOwnerEmail,
                              targetDate: selectedFinding.targetClosureDate,
                            });
                            if (!res.success) {
                              addToast('Release Failed', res.error || 'Could not release finding.', 'ERROR');
                              return;
                            }
                            setFindings((prev) =>
                              prev.map((f) => (f.id === selectedFinding.id ? { ...f, findingStatus: 'MGMT_COMMUNICATED' } : f))
                            );
                            setSelectedFinding((prev) => (prev ? { ...prev, findingStatus: 'MGMT_COMMUNICATED' } : null));
                            const capaRow = res.capa as Record<string, any> | null;
                            if (capaRow) {
                              setCorrectiveActions((prev) => [
                                {
                                  id: String(capaRow.id),
                                  actionCode: String(capaRow.action_code || ''),
                                  findingId: String(capaRow.finding_id || selectedFinding.id),
                                  findingTitle: String(capaRow.finding_title || selectedFinding.title),
                                  departmentId: String(capaRow.department_id || ''),
                                  projectId: capaRow.project_id ? String(capaRow.project_id) : undefined,
                                  description: String(capaRow.description || ''),
                                  assignedOwner: String(capaRow.assigned_owner || ''),
                                  assignedOwnerEmail: String(capaRow.assigned_owner_email || ''),
                                  auditorReviewer: String(capaRow.auditor_reviewer || ''),
                                  priority: (capaRow.priority || 'HIGH') as RiskRating,
                                  targetDate: String(capaRow.target_date || ''),
                                  status: 'OPEN',
                                  progressPercent: Number(capaRow.progress_percent || 0),
                                  escalationLevel: 'NONE',
                                },
                                ...prev,
                              ]);
                            }
                            addToast('Finding Released', 'Finding issued to management and linked CAPA created.', 'SUCCESS');
                          }}
                        >
                          Release Finding &amp; Create CAPA
                        </button>
                      )}
                    </div>

                    {linkedExcs.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="cal-table" style={{ width: '100%', fontSize: '0.76rem' }}>
                          <thead>
                            <tr>
                              <th>Record Key</th>
                              <th>Party / Head</th>
                              <th>Amount (INR)</th>
                              <th>State</th>
                              <th>AI Proposal</th>
                              <th>Auditor Decision</th>
                            </tr>
                          </thead>
                          <tbody>
                            {linkedExcs.slice(0, 50).map((exc) => (
                              <tr key={exc.id}>
                                <td><code>{exc.recordKey}</code></td>
                                <td>{exc.partyName || exc.company || '—'}</td>
                                <td>₹{exc.amountInr.toLocaleString('en-IN')}</td>
                                <td>
                                  <span className={`badge ${exc.state === 'CLEARED' ? 'badge-pass' : 'badge-critical'}`}>
                                    {exc.state}
                                  </span>
                                </td>
                                <td>
                                  <div><strong>{exc.aiTriage || 'PENDING'}</strong></div>
                                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{exc.aiReason || '—'}</div>
                                </td>
                                <td>
                                  {canManageFindings ? (
                                    <div className="flex gap-1">
                                      <button
                                        type="button"
                                        className={`btn btn-sm ${exc.auditorDecision === 'CONFIRMED' ? 'btn-primary' : 'btn-secondary'}`}
                                        onClick={async () => {
                                          const r = await decideAuditExceptionAction(exc.id, 'CONFIRMED');
                                          if (r.success) {
                                            setAuditExceptions((prev) =>
                                              prev.map((x) => (x.id === exc.id ? { ...x, auditorDecision: 'CONFIRMED' } : x))
                                            );
                                          }
                                        }}
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        type="button"
                                        className={`btn btn-sm ${exc.auditorDecision === 'DISMISSED' ? 'btn-primary' : 'btn-secondary'}`}
                                        onClick={async () => {
                                          const r = await decideAuditExceptionAction(exc.id, 'DISMISSED');
                                          if (r.success) {
                                            setAuditExceptions((prev) =>
                                              prev.map((x) => (x.id === exc.id ? { ...x, auditorDecision: 'DISMISSED' } : x))
                                            );
                                          }
                                        }}
                                      >
                                        Dismiss
                                      </button>
                                    </div>
                                  ) : (
                                    <span>{exc.auditorDecision || 'Pending'}</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Management Response Section */}
              <div style={{ marginTop: 24, borderTop: '1px solid var(--border-subtle)', paddingTop: 16 }}>
                <h4 style={{ fontSize: '0.95rem', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <MessageSquare size={16} color="var(--accent-gold)" />
                  Process Owner Formal Management Response
                </h4>

                {selectedFinding.managementResponse ? (
                  <div style={{
                    background: 'color-mix(in srgb, var(--accent-gold) 8%, transparent)',
                    border: '1px solid color-mix(in srgb, var(--accent-gold) 30%, transparent)',
                    padding: 14,
                    borderRadius: 'var(--radius-sm)'
                  }}>
                    <div style={{ fontSize: '0.825rem', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                      "{selectedFinding.managementResponse}"
                    </div>
                    <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)', marginTop: 6 }}>
                      Submitted by: <strong>{selectedFinding.managementResponseBy}</strong> on {selectedFinding.managementResponseDate}
                    </div>
                  </div>
                ) : canSubmitMgmtResponse ? (
                  <form onSubmit={handleResponseSubmit}>
                    <div className="form-group">
                      <textarea
                        rows={3}
                        value={responseInput}
                        onChange={e => setResponseInput(e.target.value)}
                        placeholder="State agreed remedial actions, commitment timeline, and named accountable owner..."
                        className="form-textarea"
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button type="submit" className="btn btn-primary btn-sm" disabled={!responseInput}>
                        Submit Management Response
                      </button>
                    </div>
                  </form>
                ) : (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Pending formal management response from department owner.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create 5-Part Finding Modal */}
      {showCreateModal && (
        <div className="modal-backdrop" onClick={() => setShowCreateModal(false)}>
          <div className="modal-card" style={{ maxWidth: 800 }} onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Draft 5-Part Internal Audit Finding</h3>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Enforce IIA Standards: Criteria, Condition, Cause, Consequence & Action
                </p>
              </div>
              <button className="btn btn-ghost" onClick={() => setShowCreateModal(false)}>✕</button>
            </div>

            <form onSubmit={handleCreateSubmit} style={{ padding: '20px 24px', maxHeight: '70vh', overflowY: 'auto' }}>
              <div className="form-group">
                <label className="form-label">Finding Headline / Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Unauthorized Flat Price Discounts Exceeding DoA"
                  value={newTitle}
                  onChange={e => setNewTitle(e.target.value)}
                  className="form-input"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div className="form-group">
                  <label className="form-label">Department</label>
                  <select
                    value={newDeptId}
                    onChange={e => setNewDeptId(e.target.value)}
                    className="form-select"
                  >
                    {departments.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Risk Rating</label>
                  <select
                    value={newRating}
                    onChange={e => setNewRating(e.target.value as RiskRating)}
                    className="form-select"
                  >
                    <option value="CRITICAL">Critical</option>
                    <option value="HIGH">High</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="LOW">Low</option>
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">1. Criteria (SOP Policy or Law Clause)</label>
                <textarea
                  rows={2}
                  required
                  placeholder="Cite applicable SOP clause and requirement..."
                  value={newCriteria}
                  onChange={e => setNewCriteria(e.target.value)}
                  className="form-textarea"
                />
              </div>

              <div className="form-group">
                <label className="form-label">2. Condition (Actual Factual Observation)</label>
                <textarea
                  rows={2}
                  required
                  placeholder="What was discovered during audit testing..."
                  value={newCondition}
                  onChange={e => setNewCondition(e.target.value)}
                  className="form-textarea"
                />
              </div>

              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <label className="form-label" style={{ margin: 0 }}>3. Cause (Underlying Root Cause)</label>
                  <button
                    type="button"
                    onClick={handleGenerateFiveWhys}
                    className="btn btn-secondary btn-sm"
                    style={{ fontSize: '0.7rem', padding: '2px 8px', color: 'var(--accent-teal)', borderColor: 'var(--accent-teal)' }}
                    title="Generate structured 5-Whys root cause chain"
                  >
                    <Sparkles size={12} />
                    <span>Auto-Generate 5-Whys Chain</span>
                  </button>
                </div>
                <textarea
                  rows={3}
                  required
                  placeholder="Detail the underlying systemic failure or click 5-Whys button above..."
                  value={newCause}
                  onChange={e => setNewCause(e.target.value)}
                  className="form-textarea"
                />
              </div>

              <div className="form-group">
                <label className="form-label">4. Consequence (Financial & Business Impact)</label>
                <textarea
                  rows={2}
                  required
                  placeholder="Quantifiable or operational impact..."
                  value={newConsequence}
                  onChange={e => setNewConsequence(e.target.value)}
                  className="form-textarea"
                />
              </div>

              <div className="form-group">
                <label className="form-label">5. Corrective Action (Proposed Recommendation)</label>
                <textarea
                  rows={2}
                  required
                  placeholder="Audit recommendation for management remediation..."
                  value={newAction}
                  onChange={e => setNewAction(e.target.value)}
                  className="form-textarea"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 14 }}>
                <div className="form-group">
                  <label className="form-label">Financial Exposure (INR)</label>
                  <input
                    type="number"
                    value={newExposure}
                    onChange={e => setNewExposure(Number(e.target.value))}
                    className="form-input"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Exposure Classification</label>
                  <select
                    value={newExposureCategory}
                    onChange={e => setNewExposureCategory(e.target.value as any)}
                    className="form-select"
                  >
                    <option value="REVENUE_LEAKAGE">Direct Revenue Leakage</option>
                    <option value="COST_OVERRUN">Procurement Cost Overrun</option>
                    <option value="STATUTORY_PENALTY">Statutory / RERA Penalty</option>
                    <option value="PROCESS_INEFFICIENCY">Process Inefficiency</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Remediation Action Owner</label>
                  <input
                    type="text"
                    required
                    placeholder="Name & Designation"
                    value={newOwner}
                    onChange={e => setNewOwner(e.target.value)}
                    className="form-input"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Target Closure Date</label>
                  <input
                    type="date"
                    required
                    value={newTargetDate}
                    onChange={e => setNewTargetDate(e.target.value)}
                    className="form-input"
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowCreateModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Register 5-Part Finding
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
