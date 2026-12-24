import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { AuditFinding, AuditEngagement, CorrectiveAction, EngagementStage } from '../../types';
import { RiskBadge, StatusBadge } from './Badge';
import {
  X,
  Search,
  Download,
  ArrowUpRight,
  Layers
} from 'lucide-react';

export interface DrilldownFilter {
  title: string;
  subtitle: string;
  type: 'FINDINGS' | 'ENGAGEMENTS' | 'ACTIONS' | 'EXPOSURE' | 'RERA';
  departmentId?: string;
  riskRating?: string;
  stage?: EngagementStage;
  status?: string;
  projectId?: string;
  findingIds?: string[];
}

interface ExecutiveDrilldownModalProps {
  filter: DrilldownFilter | null;
  onClose: () => void;
}

export const ExecutiveDrilldownModal: React.FC<ExecutiveDrilldownModalProps> = ({ filter, onClose }) => {
  const {
    findings,
    engagements,
    correctiveActions,
    departments,
    projects,
    setActiveTab,
    setSelectedEngagementId,
    addToast
  } = useAudit();

  const [searchTerm, setSearchTerm] = useState('');

  if (!filter) return null;

  // Filter Findings
  const matchingFindings: AuditFinding[] = findings.filter(f => {
    if (filter.findingIds && filter.findingIds.length > 0) {
      if (!filter.findingIds.includes(f.id) && !filter.findingIds.includes(f.findingCode)) return false;
    }
    if (filter.departmentId && filter.departmentId !== 'ALL' && f.departmentId !== filter.departmentId) return false;
    if (filter.riskRating && filter.riskRating !== 'ALL' && f.riskRating !== filter.riskRating) return false;
    if (filter.status && filter.status !== 'ALL' && f.findingStatus !== filter.status) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      return (
        f.title.toLowerCase().includes(q) ||
        f.findingCode.toLowerCase().includes(q) ||
        f.criteria.toLowerCase().includes(q) ||
        (f.condition && f.condition.toLowerCase().includes(q))
      );
    }
    return true;
  });

  // Filter Engagements
  const matchingEngagements: AuditEngagement[] = engagements.filter(e => {
    if (filter.departmentId && filter.departmentId !== 'ALL' && e.departmentId !== filter.departmentId) return false;
    if (filter.stage && e.currentStage !== filter.stage) return false;
    if (filter.riskRating && filter.riskRating !== 'ALL' && e.overallRiskRating !== filter.riskRating) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      return e.title.toLowerCase().includes(q) || e.engagementCode.toLowerCase().includes(q);
    }
    return true;
  });

  // Filter Actions
  const matchingActions: CorrectiveAction[] = correctiveActions.filter(a => {
    if (filter.status && filter.status !== 'ALL' && a.status !== filter.status) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      return a.findingTitle.toLowerCase().includes(q) || a.assignedOwner.toLowerCase().includes(q) || a.description.toLowerCase().includes(q);
    }
    return true;
  });

  const getDepartmentName = (deptId?: string) => {
    const d = departments.find(item => item.id === deptId);
    return d ? d.name : deptId || 'Cross-Functional';
  };

  const handleExportCSV = () => {
    if (filter.type === 'FINDINGS' || filter.type === 'EXPOSURE') {
      const headers = ['Finding Code', 'Title', 'Risk Rating', 'Department', 'Exposure (INR)', 'Condition', 'Status', 'Owner'];
      const rows = matchingFindings.map(f => [
        `"${f.findingCode}"`,
        `"${f.title.replace(/"/g, '""')}"`,
        f.riskRating,
        `"${getDepartmentName(f.departmentId)}"`,
        f.financialExposureINR || 0,
        `"${(f.condition || '').replace(/"/g, '""')}"`,
        f.findingStatus,
        `"${f.actionOwnerName || ''}"`
      ]);
      const csv = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
      const uri = encodeURI(csv);
      const link = document.createElement('a');
      link.setAttribute('href', uri);
      link.setAttribute('download', `Drilldown_Findings_${Date.now()}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      addToast('Drilldown Exported', `${matchingFindings.length} findings exported to CSV`, 'SUCCESS');
    }
  };

  return (
    <div className="drilldown-modal-backdrop" onClick={onClose}>
      <div className="drilldown-modal-panel" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div style={{
          padding: '18px 24px',
          borderBottom: '1px solid var(--border-medium)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'var(--bg-surface-elevated)'
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
              <span className="badge badge-gold" style={{ fontSize: '0.675rem' }}>
                <Layers size={11} /> Executive Drilldown
              </span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Direct Records Inspection
              </span>
            </div>
            <h3 style={{ fontSize: '1.25rem', margin: 0, fontWeight: 700 }}>
              {filter.title}
            </h3>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '2px 0 0' }}>
              {filter.subtitle}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              className="btn btn-secondary btn-sm"
              onClick={handleExportCSV}
              style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            >
              <Download size={14} />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              aria-label="Close drilldown modal"
              onClick={onClose}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                padding: 6,
                borderRadius: 'var(--radius-sm)'
              }}
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Search Toolbar */}
        <div style={{
          padding: '12px 24px',
          background: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16
        }}>
          <div style={{ position: 'relative', flex: 1, maxWidth: 400 }}>
            <Search size={15} color="var(--text-muted)" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }} />
            <input
              type="text"
              placeholder="Search records by keyword, code, or description..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="form-input"
              style={{ paddingLeft: 34, height: 36, fontSize: '0.825rem' }}
            />
          </div>

          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            {filter.type === 'ENGAGEMENTS' ? `${matchingEngagements.length} Engagements` :
             filter.type === 'ACTIONS' ? `${matchingActions.length} Actions` :
             `${matchingFindings.length} Findings Matching`}
          </div>
        </div>

        {/* Scrollable Records Container */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {filter.type === 'ENGAGEMENTS' ? (
            matchingEngagements.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-muted)' }}>
                No engagements found matching the selected filter criteria.
              </div>
            ) : (
              matchingEngagements.map(eng => (
                <div
                  key={eng.id}
                  style={{
                    background: 'var(--bg-surface-elevated)',
                    border: '1px solid var(--border-medium)',
                    borderRadius: 'var(--radius-md)',
                    padding: '16px 18px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 16
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--accent-gold)', fontWeight: 700 }}>
                        {eng.engagementCode}
                      </span>
                      <StatusBadge status={eng.currentStage} />
                      <RiskBadge rating={eng.overallRiskRating} />
                    </div>
                    <h4 style={{ fontSize: '0.95rem', margin: 0 }}>{eng.title}</h4>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 4, display: 'flex', gap: 12 }}>
                      <span>Dept: {getDepartmentName(eng.departmentId)}</span>
                      <span>•</span>
                      <span>Lead: {eng.leadAuditor}</span>
                      <span>•</span>
                      <span>Target: {eng.plannedEndDate}</span>
                    </div>
                  </div>

                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setSelectedEngagementId(eng.id);
                      setActiveTab('TESTING_WORKSPACE');
                      onClose();
                    }}
                    style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                  >
                    <span>Open Workspace</span>
                    <ArrowUpRight size={13} />
                  </button>
                </div>
              ))
            )
          ) : filter.type === 'ACTIONS' ? (
            matchingActions.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-muted)' }}>
                No corrective actions found matching the criteria.
              </div>
            ) : (
              matchingActions.map(action => (
                <div
                  key={action.id}
                  style={{
                    background: 'var(--bg-surface-elevated)',
                    border: '1px solid var(--border-medium)',
                    borderRadius: 'var(--radius-md)',
                    padding: '16px 18px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 16
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--accent-gold)', fontWeight: 700 }}>
                        {action.actionCode}
                      </span>
                      <StatusBadge status={action.status} />
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        Target: {action.targetDate}
                      </span>
                    </div>
                    <h4 style={{ fontSize: '0.95rem', margin: 0 }}>{action.findingTitle}</h4>
                    <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '4px 0 0' }}>
                      {action.description}
                    </p>
                    <div style={{ fontSize: '0.75rem', color: 'var(--accent-gold)', marginTop: 4 }}>
                      Owner: {action.assignedOwner} ({action.assignedOwnerEmail})
                    </div>
                  </div>

                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setActiveTab('CORRECTIVE_ACTIONS');
                      onClose();
                    }}
                  >
                    Manage Action
                  </button>
                </div>
              ))
            )
          ) : (
            matchingFindings.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-muted)' }}>
                No findings found matching the criteria.
              </div>
            ) : (
              matchingFindings.map(finding => (
                <div
                  key={finding.id}
                  style={{
                    background: 'var(--bg-surface-elevated)',
                    border: '1px solid var(--border-medium)',
                    borderRadius: 'var(--radius-md)',
                    padding: '16px 18px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--accent-gold)', fontWeight: 700 }}>
                          {finding.findingCode}
                        </span>
                        <RiskBadge rating={finding.riskRating} />
                        <StatusBadge status={finding.findingStatus} />
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          Dept: {getDepartmentName(finding.departmentId)}
                        </span>
                      </div>
                      <h4 style={{ fontSize: '1rem', margin: 0, fontWeight: 600 }}>{finding.title}</h4>
                    </div>

                    {finding.financialExposureINR ? (
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Financial Exposure</div>
                        <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--accent-gold)' }}>
                          ₹{(finding.financialExposureINR / 100000).toFixed(2)} Lakhs
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {/* 5-Part Summary Grid */}
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                    gap: 8,
                    background: 'color-mix(in srgb, var(--bg-app) 25%, transparent)',
                    padding: 12,
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '0.775rem'
                  }}>
                    <div>
                      <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>1. Criteria: </span>
                      <span style={{ color: 'var(--text-secondary)' }}>{finding.criteria}</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--risk-critical)', fontWeight: 600 }}>2. Condition: </span>
                      <span style={{ color: 'var(--text-secondary)' }}>{finding.condition}</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--risk-high)', fontWeight: 600 }}>3. Cause: </span>
                      <span style={{ color: 'var(--text-secondary)' }}>{finding.cause}</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--risk-medium)', fontWeight: 600 }}>4. Consequence: </span>
                      <span style={{ color: 'var(--text-secondary)' }}>{finding.consequence}</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Remediation: </span>
                      {finding.correctiveAction}
                    </div>

                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setActiveTab('FINDINGS_MANAGER');
                        onClose();
                      }}
                      style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 4 }}
                    >
                      <span>Full Finding Dossier</span>
                      <ArrowUpRight size={13} />
                    </button>
                  </div>
                </div>
              ))
            )
          )}
        </div>

        {/* Footer */}
        <div style={{
          padding: '14px 24px',
          borderTop: '1px solid var(--border-medium)',
          background: 'var(--bg-surface-elevated)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: '0.8rem',
          color: 'var(--text-muted)'
        }}>
          <div>Chandak Internal Audit Governance Framework • Real Estate Practice</div>
          <button className="btn btn-primary btn-sm" onClick={onClose}>
            Close Drilldown
          </button>
        </div>
      </div>
    </div>
  );
};
