import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { RiskBadge } from '../common/Badge';
import { ReraComplianceHub } from './ReraComplianceHub';
import {
  Globe2,
  Filter,
  Calculator,
  Sliders,
  Info,
  Building,
  CheckCircle,
  AlertTriangle,
  ArrowRight,
  ShieldCheck,
  HardHat
} from 'lucide-react';

export const AuditUniverse: React.FC = () => {
  const { departments, projects, setActiveTab, setSelectedDepartmentId, setSelectedProjectId } = useAudit();
  const [selectedEntity, setSelectedEntity] = useState<'DEPARTMENTS' | 'PROJECTS' | 'RERA_HUB'>('DEPARTMENTS');
  const [inspectDeptId, setInspectDeptId] = useState<string | null>(null);

  const activeDept = departments.find(d => d.id === inspectDeptId);

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <h2 style={{ fontSize: '1.75rem', marginBottom: 4 }}>Audit Universe & Risk Scoring Engine</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
            Multi-dimensional risk assessment across Chandak departments, real estate projects, and statutory legal entities
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            className={`btn ${selectedEntity === 'DEPARTMENTS' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSelectedEntity('DEPARTMENTS')}
          >
            Operating Departments ({departments.length})
          </button>
          <button
            className={`btn ${selectedEntity === 'PROJECTS' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSelectedEntity('PROJECTS')}
          >
            Real Estate Developments ({projects.length})
          </button>
          <button
            className={`btn ${selectedEntity === 'RERA_HUB' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSelectedEntity('RERA_HUB')}
          >
            <ShieldCheck size={16} />
            <span>RERA & Escrow</span>
          </button>
          <button
            className="btn btn-secondary"
            onClick={() => setActiveTab('REAL_ESTATE_HUB')}
            style={{ display: 'flex', alignItems: 'center', gap: 6, borderColor: 'var(--accent-gold)' }}
          >
            <HardHat size={16} color="var(--accent-gold)" />
            <span>Real Estate Audit Hub</span>
          </button>
        </div>
      </div>

      {/* Risk Calculation Legend Box */}
      <div style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-medium)',
        borderRadius: 'var(--radius-md)',
        padding: '16px 20px',
        marginBottom: 24,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 16
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Calculator size={20} color="var(--accent-gold)" />
          <div>
            <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>Dynamic Risk Scoring Methodology: Inherent Risk × Control Ineffectiveness = Residual Risk</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              Factors: Financial volume, RERA regulatory penalties, fraud susceptibility, DoA reliance, past audit findings.
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Universe Risk Distribution:</span>
          <RiskBadge rating="CRITICAL" />
          <RiskBadge rating="HIGH" />
          <RiskBadge rating="MEDIUM" />
          <RiskBadge rating="LOW" />
        </div>
      </div>

      {/* Main Table View */}
      {selectedEntity === 'DEPARTMENTS' ? (
        <div className="cal-table-wrapper">
          <table className="cal-table">
            <thead>
              <tr>
                <th>Department & Process Scope</th>
                <th>Process Owner</th>
                <th>Inherent Risk Factor</th>
                <th>Control Maturity Rating</th>
                <th>Residual Risk Rating</th>
                <th>Key Controls</th>
                <th>Historical Findings</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {departments.map(dept => (
                <tr key={dept.id}>
                  <td>
                    <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{dept.name}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      Code: {dept.code} • {dept.processesCount} Sub-Processes
                    </div>
                  </td>
                  <td>
                    <div style={{ fontSize: '0.825rem', fontWeight: 500 }}>{dept.headName}</div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{dept.headEmail}</div>
                  </td>
                  <td>
                    <RiskBadge rating={dept.inherentRisk} />
                  </td>
                  <td>
                    <span style={{
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      color: dept.residualRisk === 'LOW' ? 'var(--status-pass)' :
                             dept.residualRisk === 'MEDIUM' ? 'var(--risk-medium)' : 'var(--risk-critical)'
                    }}>
                      {dept.residualRisk === 'LOW' ? 'STRONG (85%)' :
                       dept.residualRisk === 'MEDIUM' ? 'MODERATE (68%)' : 'NEEDS UPGRADE (48%)'}
                    </span>
                  </td>
                  <td>
                    <RiskBadge rating={dept.residualRisk} />
                  </td>
                  <td>
                    <span style={{ fontWeight: 700 }}>{dept.totalControls}</span> Controls
                  </td>
                  <td>
                    {dept.openFindingsCount > 0 ? (
                      <span style={{ color: 'var(--risk-critical)', fontWeight: 700 }}>
                        {dept.openFindingsCount} Open
                      </span>
                    ) : (
                      <span style={{ color: 'var(--status-pass)', fontWeight: 600 }}>Zero</span>
                    )}
                  </td>
                  <td>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => setInspectDeptId(dept.id)}
                    >
                      <Info size={14} /> Calculate
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : selectedEntity === 'RERA_HUB' ? (
        <ReraComplianceHub />
      ) : (
        /* Real Estate Projects Grid */
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: 20 }}>
          {projects.map(proj => (
            <div key={proj.id} className="cal-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                <div>
                  <h3 style={{ fontSize: '1.05rem', margin: '0 0 4px 0' }}>{proj.name}</h3>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {proj.entityName} • {proj.location}
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                  <RiskBadge rating={proj.riskRating} />
                  {proj.reraAccountStatus === 'COMPLIANT' && (
                    <span className="badge badge-pass" style={{ fontSize: '0.625rem' }}>RERA 70% OK</span>
                  )}
                  {proj.reraAccountStatus === 'NEEDS_RECONCILIATION' && (
                    <span className="badge badge-critical" style={{ fontSize: '0.625rem' }}>Escrow Shortfall</span>
                  )}
                </div>
              </div>

              <div style={{
                background: 'var(--bg-surface-elevated)',
                borderRadius: 'var(--radius-sm)',
                padding: '12px 14px',
                marginBottom: 16,
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 10,
                fontSize: '0.775rem'
              }}>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Project Value:</span>
                  <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--accent-gold)' }}>
                    ₹{proj.projectValueCr} Crores
                  </div>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Current Status:</span>
                  <div style={{ fontWeight: 600 }}>{proj.status}</div>
                </div>
                <div style={{ gridColumn: 'span 2' }}>
                  <span style={{ color: 'var(--text-muted)' }}>MahaRERA Registration:</span>
                  <div style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-teal)', fontSize: '0.75rem' }}>
                    {proj.reraNumber}
                  </div>
                </div>
                {proj.escrowDepositPercent !== undefined && (
                  <div style={{ gridColumn: 'span 2', paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem' }}>
                      <span style={{ color: 'var(--text-muted)' }}>Escrow Deposit Rate:</span>
                      <strong style={{ color: proj.escrowDepositPercent >= 70 ? 'var(--status-pass)' : 'var(--risk-critical)' }}>
                        {proj.escrowDepositPercent}% (Mandate: 70%)
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn btn-secondary btn-sm"
                  style={{ flex: 1 }}
                  onClick={() => {
                    setSelectedProjectId(proj.id);
                    setActiveTab('REAL_ESTATE_HUB');
                  }}
                >
                  Inspect Audit Scope <ArrowRight size={14} />
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSelectedEntity('RERA_HUB')}
                  title="Open RERA & Escrow Governance Hub"
                >
                  <ShieldCheck size={16} color="var(--accent-gold)" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Risk Calculation Breakdown Modal */}
      {activeDept && (
        <div className="modal-backdrop" onClick={() => setInspectDeptId(null)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Risk Score Model: {activeDept.name}</h3>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Audit Universe Parameter Weightings & Explainable Calculation
                </p>
              </div>
              <button className="btn btn-ghost" onClick={() => setInspectDeptId(null)}>✕</button>
            </div>

            <div style={{ padding: '20px 24px', overflowY: 'auto' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 20 }}>
                <div style={{ background: 'var(--bg-surface-elevated)', padding: 16, borderRadius: 'var(--radius-sm)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Calculated Inherent Risk</div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 700, margin: '4px 0' }}>Score: 84 / 100</div>
                  <RiskBadge rating={activeDept.inherentRisk} />
                </div>
                <div style={{ background: 'var(--bg-surface-elevated)', padding: 16, borderRadius: 'var(--radius-sm)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Evaluated Residual Risk</div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 700, margin: '4px 0' }}>Score: 68 / 100</div>
                  <RiskBadge rating={activeDept.residualRisk} />
                </div>
              </div>

              <div style={{ fontSize: '0.825rem', fontWeight: 600, marginBottom: 8 }}>Scoring Factor Weights:</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.775rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: 'var(--bg-surface-elevated)', borderRadius: 4 }}>
                  <span>Financial Materiality & Transaction Volume (Weight: 25%)</span>
                  <strong>High (85/100)</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: 'var(--bg-surface-elevated)', borderRadius: 4 }}>
                  <span>Regulatory Impact (MahaRERA & GST Exposure) (Weight: 20%)</span>
                  <strong>Critical (95/100)</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: 'var(--bg-surface-elevated)', borderRadius: 4 }}>
                  <span>Manual Delegation of Authority Overrides (Weight: 20%)</span>
                  <strong>High (80/100)</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: 'var(--bg-surface-elevated)', borderRadius: 4 }}>
                  <span>Control Effectiveness Rating from Prior Audits (Weight: 20%)</span>
                  <strong>Medium (60/100)</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: 'var(--bg-surface-elevated)', borderRadius: 4 }}>
                  <span>Time Elapsed Since Previous Comprehensive Fieldwork (Weight: 15%)</span>
                  <strong>Moderate (50/100)</strong>
                </div>
              </div>

              <div className="ai-citation-box" style={{ marginTop: 20 }}>
                <div style={{ fontWeight: 600, fontSize: '0.8rem', color: 'var(--accent-teal)' }}>
                  Audit Committee Governance Note:
                </div>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-primary)', margin: '4px 0 0 0' }}>
                  Departments rated CRITICAL or HIGH residual risk require mandatory bi-annual or quarterly engagement cycles. Manual overrides of risk rating require CAE justification.
                </p>
              </div>
            </div>

            <div style={{
              padding: '14px 24px',
              borderTop: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 10
            }}>
              <button className="btn btn-secondary" onClick={() => setInspectDeptId(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
