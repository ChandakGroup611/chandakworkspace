import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { ControlItem, ControlType, ControlNature, RiskRating, AuditControlTest } from '../../types';
import { RiskBadge } from '../common/Badge';
import { resolveAuditDepartmentId } from '../../utils/exportUtils';
import {
  fetchAuditRuleCatalogAction,
  suggestControlAutomationAction,
  createControlTestAction,
  approveControlTestAction,
  togglePauseControlTestAction,
  runControlTestNowAction,
} from '@/lib/actions/audit-auto';
import type { AuditRuleDescriptor } from '@/lib/audit/engine';
import {
  Layers,
  Search,
  Plus,
  ShieldCheck,
  CheckCircle,
  FileCheck2,
  BookOpen,
  ArrowRight,
  Filter,
  ChevronDown,
  ChevronRight,
  Download,
  AlertTriangle,
  Flame,
  FileSpreadsheet,
  ToggleLeft,
  ToggleRight,
  Sparkles,
  Info
} from 'lucide-react';

export const ProcessControlLibrary: React.FC = () => {
  const {
    controls,
    departments,
    sops,
    controlTests,
    setControlTests,
    testRuns,
    hasAuditPermission,
    addControl,
    updateControl,
    addToast,
  } = useAudit();
  const canPlanManage = hasAuditPermission('AUDIT_PLAN_MANAGE');
  const canFieldwork = hasAuditPermission('AUDIT_FIELDWORK');
  const [selectedControl, setSelectedControl] = useState<ControlItem | null>(null);
  const [ruleCatalog, setRuleCatalog] = useState<AuditRuleDescriptor[]>([]);
  const [autoRuleKey, setAutoRuleKey] = useState<string>('PAY_NO_BANK_CLEARANCE');
  const [autoFreq, setAutoFreq] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY' | 'QUARTERLY'>('DAILY');
  const [autoLookback, setAutoLookback] = useState<string>('FY_TO_DATE');
  const [autoSopClauseId, setAutoSopClauseId] = useState<string>('');
  const [autoToleranceCount, setAutoToleranceCount] = useState<number>(0);
  const [autoMaterialityInr, setAutoMaterialityInr] = useState<number>(0);
  const [autoItOnly, setAutoItOnly] = useState<boolean>(true);
  const [autoToleranceInr, setAutoToleranceInr] = useState<number>(1);
  const [autoAiSuggested, setAutoAiSuggested] = useState<boolean>(false);
  const [autoBusy, setAutoBusy] = useState<boolean>(false);
  const [runningTestId, setRunningTestId] = useState<string | null>(null);

  const openControlInspector = async (ctrl: ControlItem) => {
    setSelectedControl(ctrl);
    if (ruleCatalog.length === 0) {
      const res = await fetchAuditRuleCatalogAction();
      if (res.ok) {
        setRuleCatalog(res.items);
        if (res.items[0]) setAutoRuleKey(res.items[0].rule_key);
      }
    }
  };
  const [viewMode, setViewMode] = useState<'TREE' | 'TABLE' | 'SOD_MATRIX'>('TREE');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [searchFilter, setSearchFilter] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);

  // Tree expansion state (deptId -> expanded boolean)
  const [expandedDepts, setExpandedDepts] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(departments.map(d => [d.id, true]))
  );

  // Local state for interactive control effectiveness mutations
  const [controlEffectivenessMap, setControlEffectivenessMap] = useState<Record<string, string>>({});

  // New Control Form state
  const [newTitle, setNewTitle] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newDeptId, setNewDeptId] = useState(() => resolveAuditDepartmentId(departments, 'sales', 'crm'));
  const [newProcessName, setNewProcessName] = useState('Procurement & Vendor Selection');
  const [newType, setNewType] = useState<ControlType>('PREVENTIVE');
  const [newNature, setNewNature] = useState<ControlNature>('AUTOMATED');
  const [newObjective, setNewObjective] = useState('');
  const [newTestProc, setNewTestProc] = useState('');
  const [newOwner, setNewOwner] = useState('');
  const [newInherentRisk, setNewInherentRisk] = useState<RiskRating>('HIGH');
  const [newResidualRisk, setNewResidualRisk] = useState<RiskRating>('MEDIUM');

  const toggleDeptExpansion = (deptId: string) => {
    setExpandedDepts(prev => ({
      ...prev,
      [deptId]: !prev[deptId]
    }));
  };

  const handleToggleEffectiveness = (ctrlId: string, current: string) => {
    const next = current === 'EFFECTIVE' ? 'PARTIALLY_EFFECTIVE' :
                 current === 'PARTIALLY_EFFECTIVE' ? 'INEFFECTIVE' : 'EFFECTIVE';
    setControlEffectivenessMap(prev => ({
      ...prev,
      [ctrlId]: next
    }));
    updateControl(ctrlId, { historicalEffectiveness: next as any });
    addToast('Status Updated', `Control ${ctrlId} effectiveness updated to ${next.replace(/_/g, ' ')}`, 'INFO');
  };

  const filteredControls = controls.filter(c => {
    const matchesDept = deptFilter === 'ALL' || c.departmentId === deptFilter;
    const matchesSearch = c.title.toLowerCase().includes(searchFilter.toLowerCase()) ||
                          c.code.toLowerCase().includes(searchFilter.toLowerCase()) ||
                          c.subProcessName.toLowerCase().includes(searchFilter.toLowerCase());
    return matchesDept && matchesSearch;
  });

  const handleAddControl = (e: React.FormEvent) => {
    e.preventDefault();
    addControl({
      code: newCode || `CTL-${Date.now().toString().slice(-4)}`,
      title: newTitle,
      departmentId: newDeptId,
      processId: `PROC-${Date.now().toString().slice(-4)}`,
      subProcessName: newProcessName,
      objective: newObjective,
      description: newObjective,
      type: newType,
      nature: newNature,
      frequency: 'PER_TRANSACTION',
      isKeyControl: true,
      controlOwner: newOwner || 'Process Owner',
      requiredEvidenceText: 'System transaction logs, signed authorization slips, 3-way match validation.',
      linkedSopClauseIds: [],
      inherentRisk: newInherentRisk,
      residualRisk: newResidualRisk,
      testProcedure: newTestProc || 'Perform substantive sample testing against approved limits and dual authentication.',
      historicalEffectiveness: 'EFFECTIVE'
    });
    setShowAddModal(false);
    setNewTitle('');
    setNewCode('');
    setNewObjective('');
  };

  const handleExportRCM = () => {
    const headers = ['Control Code', 'Title', 'Department', 'Sub-Process', 'Type', 'Nature', 'Frequency', 'Key Control', 'Owner', 'Inherent Risk', 'Residual Risk', 'Historical Effectiveness'];
    const rows = controls.map(c => [
      `"${c.code}"`,
      `"${c.title.replace(/"/g, '""')}"`,
      `"${c.departmentId}"`,
      `"${c.subProcessName.replace(/"/g, '""')}"`,
      `"${c.type}"`,
      `"${c.nature}"`,
      `"${c.frequency}"`,
      `"${c.isKeyControl ? 'YES' : 'NO'}"`,
      `"${c.controlOwner}"`,
      `"${c.inherentRisk}"`,
      `"${c.residualRisk}"`,
      `"${controlEffectivenessMap[c.id] || c.historicalEffectiveness}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Chandak_RCM_Matrix_${new Date().toISOString().substring(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    addToast('RCM Exported', `Exported Risk & Control Matrix (${controls.length} controls) to CSV format`, 'SUCCESS');
    setShowExportModal(false);
  };

  // Real-estate specific Segregation of Duties (SoD) Conflict Pairs
  const sodConflictRules = [
    {
      id: 'SOD-01',
      title: 'Procurement PO Creation vs Invoice & Payment Approval',
      department: 'Procurement & Finance',
      roleA: 'Procurement Executive (PO Maker)',
      roleB: 'Accounts Lead (Payment Checker)',
      conflictSeverity: 'CRITICAL',
      status: 'PREVENTED_BY_SYSTEM',
      description: 'The officer creating the purchase order or work order must never have SAP/ERP rights to certify vendor measurement sheets or authorize NEFT/RTGS payments.'
    },
    {
      id: 'SOD-02',
      title: 'Flat Price Discount Approval vs Allotment Booking',
      department: 'Sales & CRM',
      roleA: 'Sales Relationship Manager',
      roleB: 'CRM Head / Managing Director',
      conflictSeverity: 'CRITICAL',
      status: 'ENFORCED_WITH_DOA',
      description: 'Sales managers closing unit bookings cannot enter custom discounts or modify rate-per-sq-ft without automated CRM hard-stop requiring MD digital sign-off.'
    },
    {
      id: 'SOD-03',
      title: 'Site Weighbridge Gross Weight Entry vs Material Inward Note (GRN)',
      department: 'Site Execution & Stores',
      roleA: 'Weighbridge Security Clerk',
      roleB: 'Storekeeper / Civil Engineer',
      conflictSeverity: 'HIGH',
      status: 'PREVENTED_BY_SYSTEM',
      description: 'Automated digital weighbridge load cells must pipe tare and gross weight directly to cloud ERP to eliminate manual security log tampering.'
    },
    {
      id: 'SOD-04',
      title: 'Vendor Master Onboarding vs Bank Account Detail Updation',
      department: 'Accounts & Treasury',
      roleA: 'Vendor Onboarding Desk',
      roleB: 'Chief Financial Officer',
      conflictSeverity: 'CRITICAL',
      status: 'DUAL_CONTROL_MANDATORY',
      description: 'Modification of vendor bank account IFSC and account number requires dual independent verification with cancelled cheque and phone call confirmation.'
    }
  ];

  return (
    <div>
      {/* Header Banner */}
      <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-4 mb-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="badge badge-gold">
              <Layers size={12} /> Hierarchical Risk & Control Architecture (RCM)
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Entity → 11 Departments → Core Processes → Inherent Risks → Preventive & Detective Controls
            </span>
          </div>
          <h2 style={{ fontSize: '1.75rem', margin: 0, fontWeight: 700, letterSpacing: '-0.02em' }}>
            Process & Control Library (RCM)
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: 4 }}>
            Comprehensive enterprise repository of internal controls mapped to real estate development operations and SOP benchmarks
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button type="button" className="btn btn-secondary min-h-11 sm:min-h-0" onClick={() => setShowExportModal(true)}>
            <Download size={16} /> Export RCM Matrix
          </button>
          <button type="button" className="btn btn-primary min-h-11 sm:min-h-0" onClick={() => setShowAddModal(true)}>
            <Plus size={16} /> Register New Control
          </button>
        </div>
      </div>

      {/* View Switcher & Global Filters */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 20,
        gap: 16,
        flexWrap: 'wrap'
      }}>
        <div className="flex flex-wrap gap-2">
          <button
            className={`filter-pill ${viewMode === 'TREE' ? 'active' : ''}`}
            onClick={() => setViewMode('TREE')}
          >
            <Layers size={14} style={{ display: 'inline', marginRight: 6 }} />
            Hierarchical Tree Explorer
          </button>
          <button
            className={`filter-pill ${viewMode === 'TABLE' ? 'active' : ''}`}
            onClick={() => setViewMode('TABLE')}
          >
            <FileSpreadsheet size={14} style={{ display: 'inline', marginRight: 6 }} />
            RCM Master Grid ({filteredControls.length})
          </button>
          <button
            className={`filter-pill ${viewMode === 'SOD_MATRIX' ? 'active' : ''}`}
            onClick={() => setViewMode('SOD_MATRIX')}
          >
            <ShieldCheck size={14} style={{ display: 'inline', marginRight: 6 }} />
            Segregation of Duties (SoD) Matrix
          </button>
        </div>

        {viewMode !== 'SOD_MATRIX' && (
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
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
                placeholder="Search controls, codes, sub-processes..."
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

            <select
              value={deptFilter}
              onChange={e => setDeptFilter(e.target.value)}
              className="form-select"
              style={{ minWidth: 200 }}
            >
              <option value="ALL">All Departments ({controls.length} controls)</option>
              {departments.map(d => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* VIEW MODE 1: HIERARCHICAL TREE EXPLORER */}
      {viewMode === 'TREE' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {departments
            .filter(d => deptFilter === 'ALL' || d.id === deptFilter)
            .map(dept => {
              const deptControls = controls.filter(c => c.departmentId === dept.id);
              const isExpanded = !!expandedDepts[dept.id];
              const keyControlsCount = deptControls.filter(c => c.isKeyControl).length;

              return (
                <div
                  key={dept.id}
                  className="cal-card"
                  style={{
                    padding: 0,
                    overflow: 'hidden',
                    border: isExpanded ? '1px solid var(--border-medium)' : '1px solid var(--border-subtle)'
                  }}
                >
                  {/* Department Node Header */}
                  <div
                    onClick={() => toggleDeptExpansion(dept.id)}
                    style={{
                      padding: '16px 20px',
                      background: isExpanded ? 'var(--bg-surface-elevated)' : 'var(--bg-surface)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      cursor: 'pointer',
                      borderBottom: isExpanded ? '1px solid var(--border-subtle)' : 'none',
                      transition: 'background var(--transition-fast)'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      {isExpanded ? (
                        <ChevronDown size={18} color="var(--accent-gold)" />
                      ) : (
                        <ChevronRight size={18} color="var(--text-muted)" />
                      )}
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-gold)' }}>
                            {dept.code}
                          </span>
                          <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                            {dept.name}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                          Department Head: <strong>{dept.headName}</strong> • {dept.description}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span className="badge badge-gold" style={{ fontSize: '0.7rem' }}>
                        {keyControlsCount} Key Controls
                      </span>
                      <span style={{
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        padding: '4px 10px',
                        borderRadius: 12,
                        background: 'var(--bg-surface-overlay)',
                        color: 'var(--text-primary)'
                      }}>
                        {deptControls.length} Total Controls
                      </span>
                    </div>
                  </div>

                  {/* Expanded Tree Children: Controls */}
                  {isExpanded && (
                    <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 12, background: 'color-mix(in srgb, var(--bg-app) 40%, transparent)' }}>
                      {deptControls.length === 0 ? (
                        <div style={{ padding: 16, color: 'var(--text-muted)', fontSize: '0.8rem', textAlign: 'center' }}>
                          No controls configured for this department yet. Click "Register New Control" above to add one.
                        </div>
                      ) : (
                        deptControls.map(ctrl => {
                          const effectiveStatus = controlEffectivenessMap[ctrl.id] || ctrl.historicalEffectiveness;
                          return (
                            <div
                              key={ctrl.id}
                              style={{
                                padding: '14px 16px',
                                background: 'var(--bg-surface-elevated)',
                                border: '1px solid var(--border-subtle)',
                                borderRadius: 'var(--radius-sm)',
                                display: 'grid',
                                gridTemplateColumns: '120px 1.5fr 140px 120px 160px 100px',
                                gap: 16,
                                alignItems: 'center'
                              }}
                            >
                              {/* Column 1: Control Code & Star */}
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-gold)' }}>
                                    {ctrl.code}
                                  </span>
                                  {ctrl.isKeyControl && (
                                    <span style={{ color: 'var(--accent-gold)', fontSize: '0.8rem' }} title="Key Internal Control">★</span>
                                  )}
                                </div>
                                <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)', marginTop: 2 }}>
                                  {ctrl.nature}
                                </div>
                              </div>

                              {/* Column 2: Title & Objective */}
                              <div>
                                <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-primary)' }}>
                                  {ctrl.title}
                                </div>
                                <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {ctrl.objective}
                                </div>
                              </div>

                              {/* Column 3: Inherent & Residual Risk */}
                              <div>
                                <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)', marginBottom: 2 }}>Inherent / Residual</div>
                                <div style={{ display: 'flex', gap: 4 }}>
                                  <RiskBadge rating={ctrl.inherentRisk} />
                                  <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>→</span>
                                  <RiskBadge rating={ctrl.residualRisk} />
                                </div>
                              </div>

                              {/* Column 4: Type & Frequency */}
                              <div>
                                <div style={{ fontSize: '0.75rem', fontWeight: 600 }}>{ctrl.type}</div>
                                <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>{ctrl.frequency.replace(/_/g, ' ')}</div>
                              </div>

                              {/* Column 5: Historical Effectiveness (Interactive Toggle) */}
                              <div>
                                <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)', marginBottom: 2 }}>Operating Status</div>
                                <button
                                  onClick={() => handleToggleEffectiveness(ctrl.id, effectiveStatus)}
                                  className="btn btn-ghost btn-sm"
                                  style={{
                                    padding: '2px 8px',
                                    borderRadius: 10,
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    background: effectiveStatus === 'EFFECTIVE' ? 'var(--status-pass-subtle)' :
                                               effectiveStatus === 'PARTIALLY_EFFECTIVE' ? 'color-mix(in srgb, var(--risk-medium) 15%, transparent)' : 'color-mix(in srgb, var(--risk-critical) 15%, transparent)',
                                    color: effectiveStatus === 'EFFECTIVE' ? 'var(--status-pass)' :
                                           effectiveStatus === 'PARTIALLY_EFFECTIVE' ? 'var(--risk-medium)' : 'var(--risk-critical)',
                                    border: '1px solid currentColor'
                                  }}
                                  title="Click to cycle status: Effective → Partially Effective → Ineffective"
                                >
                                  {effectiveStatus.replace(/_/g, ' ')} ↻
                                </button>
                              </div>

                              {/* Column 6: Action */}
                              <div style={{ textAlign: 'right' }}>
                                <button
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => void openControlInspector(ctrl)}
                                >
                                  Inspect
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      )}

      {/* VIEW MODE 2: RCM MASTER GRID */}
      {viewMode === 'TABLE' && (
        <div className="cal-card">
          <div className="cal-table-wrapper">
            <table className="cal-table">
              <thead>
                <tr>
                  <th>Control ID</th>
                  <th>Control Title & Sub-Process</th>
                  <th>Department</th>
                  <th>Type & Nature</th>
                  <th>Frequency</th>
                  <th>Key?</th>
                  <th>Inherent / Residual</th>
                  <th>Control Owner</th>
                  <th>Historical Effectiveness</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredControls.map(ctrl => {
                  const dept = departments.find(d => d.id === ctrl.departmentId);
                  const effectiveStatus = controlEffectivenessMap[ctrl.id] || ctrl.historicalEffectiveness;
                  return (
                    <tr key={ctrl.id}>
                      <td>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-gold)' }}>
                          {ctrl.code}
                        </span>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{ctrl.title}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          {ctrl.subProcessName}
                        </div>
                      </td>
                      <td style={{ fontSize: '0.8rem' }}>{dept?.code}</td>
                      <td>
                        <div style={{ fontSize: '0.75rem', fontWeight: 600 }}>{ctrl.type}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{ctrl.nature}</div>
                      </td>
                      <td style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        {ctrl.frequency.replace(/_/g, ' ')}
                      </td>
                      <td>
                        {ctrl.isKeyControl ? (
                          <span style={{
                            padding: '2px 6px',
                            borderRadius: 4,
                            background: 'color-mix(in srgb, var(--accent-gold) 15%, transparent)',
                            color: 'var(--accent-gold)',
                            fontWeight: 700,
                            fontSize: '0.675rem'
                          }}>
                            ★ KEY
                          </span>
                        ) : (
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Std</span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                          <RiskBadge rating={ctrl.inherentRisk} />
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>→</span>
                          <RiskBadge rating={ctrl.residualRisk} />
                        </div>
                      </td>
                      <td style={{ fontSize: '0.775rem' }}>{ctrl.controlOwner}</td>
                      <td>
                        <span
                          onClick={() => handleToggleEffectiveness(ctrl.id, effectiveStatus)}
                          style={{
                            padding: '2px 8px',
                            borderRadius: 10,
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            background: effectiveStatus === 'EFFECTIVE' ? 'var(--status-pass-subtle)' :
                                       effectiveStatus === 'PARTIALLY_EFFECTIVE' ? 'color-mix(in srgb, var(--risk-medium) 15%, transparent)' : 'color-mix(in srgb, var(--risk-critical) 15%, transparent)',
                            color: effectiveStatus === 'EFFECTIVE' ? 'var(--status-pass)' :
                                   effectiveStatus === 'PARTIALLY_EFFECTIVE' ? 'var(--risk-medium)' : 'var(--risk-critical)',
                            cursor: 'pointer'
                          }}
                          title="Click to cycle status"
                        >
                          {effectiveStatus.replace(/_/g, ' ')} ↻
                        </span>
                      </td>
                      <td>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => setSelectedControl(ctrl)}
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW MODE 3: SEGREGATION OF DUTIES (SOD) CONFLICT MATRIX */}
      {viewMode === 'SOD_MATRIX' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="cal-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--accent-gold)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <ShieldCheck size={20} /> Segregation of Duties (SoD) & Toxic Combinations Policy
                </h3>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Enforces strict maker-checker segregation across critical real-estate operational flows
                </p>
              </div>
              <span className="badge badge-critical">Zero Dual-Role Overlap</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {sodConflictRules.map(rule => (
                <div
                  key={rule.id}
                  style={{
                    padding: '16px 18px',
                    background: 'var(--bg-surface-elevated)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    borderLeft: '4px solid var(--risk-critical)'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-gold)' }}>
                        {rule.id}
                      </span>
                      <span style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                        {rule.title}
                      </span>
                    </div>
                    <span className="badge badge-pass">
                      {rule.status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: 12 }}>
                    {rule.description}
                  </p>

                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr auto 1fr',
                    gap: 12,
                    alignItems: 'center',
                    background: 'var(--bg-surface)',
                    padding: 12,
                    borderRadius: 4
                  }}>
                    <div style={{ textAlign: 'center', padding: '8px 12px', background: 'color-mix(in srgb, var(--risk-critical) 8%, transparent)', borderRadius: 4, border: '1px solid color-mix(in srgb, var(--risk-critical) 20%, transparent)' }}>
                      <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>Maker Persona (Role A)</div>
                      <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--risk-critical)', marginTop: 2 }}>{rule.roleA}</div>
                    </div>

                    <div style={{ color: 'var(--accent-gold)', fontWeight: 700, fontSize: '0.9rem' }}>
                      ⚡ MUST NOT BE HELD BY SAME USER ⚡
                    </div>

                    <div style={{ textAlign: 'center', padding: '8px 12px', background: 'color-mix(in srgb, var(--status-pass) 8%, transparent)', borderRadius: 4, border: '1px solid color-mix(in srgb, var(--status-pass) 20%, transparent)' }}>
                      <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)' }}>Checker Persona (Role B)</div>
                      <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--status-pass)', marginTop: 2 }}>{rule.roleB}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Control Details Modal */}
      {selectedControl && (
        <div className="modal-backdrop" onClick={() => setSelectedControl(null)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--accent-gold)', fontWeight: 700 }}>
                    {selectedControl.code}
                  </span>
                  <RiskBadge rating={selectedControl.residualRisk} />
                  {selectedControl.isKeyControl && (
                    <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>★ KEY CONTROL</span>
                  )}
                </div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>{selectedControl.title}</h3>
              </div>
              <button className="btn btn-ghost" onClick={() => setSelectedControl(null)}>✕</button>
            </div>

            <div style={{ padding: '20px 24px', overflowY: 'auto' }}>
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-gold)', textTransform: 'uppercase' }}>
                  Control Objective:
                </div>
                <div style={{ fontSize: '0.85rem', marginTop: 4, lineHeight: 1.5 }}>
                  {selectedControl.objective}
                </div>
              </div>

              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-teal)', textTransform: 'uppercase' }}>
                  Technical Mechanism & Automation Architecture:
                </div>
                <div style={{ fontSize: '0.85rem', marginTop: 4, lineHeight: 1.5 }}>
                  {selectedControl.description}
                </div>
              </div>

              <div style={{ background: 'var(--bg-surface-elevated)', padding: 14, borderRadius: 'var(--radius-sm)', marginBottom: 16 }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                  Mandatory Substantive Test Procedure:
                </div>
                <div style={{ fontSize: '0.825rem', marginTop: 4, color: 'var(--text-primary)' }}>
                  {selectedControl.testProcedure}
                </div>
              </div>

              <div style={{ background: 'var(--bg-surface-elevated)', padding: 14, borderRadius: 'var(--radius-sm)', marginBottom: 16 }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                  Required Evidential Documentation:
                </div>
                <div style={{ fontSize: '0.825rem', marginTop: 4, color: 'var(--text-secondary)' }}>
                  {selectedControl.requiredEvidenceText}
                </div>
              </div>

              {/* Automated Continuous Testing Section */}
              <div style={{ borderTop: '1px solid var(--border-medium)', paddingTop: 16 }}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <strong style={{ fontSize: '0.9rem' }}>Automated Control Tests (IN4 / Salesforce)</strong>
                  {canPlanManage && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={autoBusy}
                      onClick={async () => {
                        setAutoBusy(true);
                        try {
                          const res = await suggestControlAutomationAction(selectedControl.id);
                          if (res.success && res.suggestion) {
                            setAutoRuleKey(res.suggestion.rule_key);
                            setAutoFreq(res.suggestion.frequency);
                            setAutoAiSuggested(true);
                            addToast('AI Rule Suggested', res.suggestion.rationale, 'INFO');
                          } else {
                            addToast('Suggestion Failed', res.error || 'Could not suggest rule.', 'ERROR');
                          }
                        } finally {
                          setAutoBusy(false);
                        }
                      }}
                    >
                      <Sparkles size={13} /> AI Suggest Rule
                    </button>
                  )}
                </div>

                {/* Configured tests on this control */}
                {controlTests.filter((t) => t.controlId === selectedControl.id).map((test) => {
                  const latestRun = testRuns.find((r) => r.testId === test.id);
                  return (
                    <div
                      key={test.id}
                      style={{
                        padding: 12,
                        marginBottom: 10,
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-surface-elevated)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="badge badge-gold" style={{ marginRight: 8 }}>{test.source}</span>
                          <strong style={{ fontSize: '0.82rem' }}>{test.ruleKey}</strong>
                          <span style={{ marginLeft: 8, fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            {test.frequency} · {test.lookback} · Status: <strong>{test.status}</strong>
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {test.status === 'DRAFT' && canPlanManage && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={async () => {
                                const r = await approveControlTestAction(test.id);
                                if (!r.success) {
                                  addToast('Approve Failed', r.error || 'Could not approve test.', 'ERROR');
                                  return;
                                }
                                setControlTests((prev) =>
                                  prev.map((x) => (x.id === test.id ? { ...x, status: 'APPROVED' } : x))
                                );
                                addToast('Test Approved', `${test.ruleKey} approved for scheduled execution.`, 'SUCCESS');
                              }}
                            >
                              Approve Test
                            </button>
                          )}
                          {test.status !== 'DRAFT' && canPlanManage && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={async () => {
                                const pause = test.status === 'APPROVED';
                                const r = await togglePauseControlTestAction(test.id, pause);
                                if (r.success && r.status) {
                                  setControlTests((prev) =>
                                    prev.map((x) => (x.id === test.id ? { ...x, status: r.status as AuditControlTest['status'] } : x))
                                  );
                                }
                              }}
                            >
                              {test.status === 'APPROVED' ? 'Pause' : 'Resume'}
                            </button>
                          )}
                          {test.status === 'APPROVED' && canFieldwork && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={runningTestId === test.id}
                              onClick={async () => {
                                setRunningTestId(test.id);
                                try {
                                  const r = await runControlTestNowAction(test.id);
                                  if (!r.ok) {
                                    addToast('Run Failed', r.error || 'Rule execution failed.', 'ERROR');
                                    return;
                                  }
                                  addToast(
                                    'Automated Run Complete',
                                    `${r.exceptionCount} of ${r.populationCount} failed (₹${(r.exceptionAmountInr || 0).toLocaleString('en-IN')}). Cleared: ${r.clearedCount || 0}.`,
                                    r.exceptionCount ? 'WARNING' : 'SUCCESS'
                                  );
                                } finally {
                                  setRunningTestId(null);
                                }
                              }}
                            >
                              {runningTestId === test.id ? 'Running...' : 'Run Now'}
                            </button>
                          )}
                        </div>
                      </div>
                      {latestRun && (
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: 6 }}>
                          Last Run ({latestRun.status}): {latestRun.exceptionCount}/{latestRun.populationCount} failed · ₹
                          {latestRun.exceptionAmountInr.toLocaleString('en-IN')} · {latestRun.startedAt.slice(0, 16).replace('T', ' ')}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Add Automated Rule Form */}
                {canPlanManage && (
                  <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', border: '1px dashed var(--border-medium)' }}>
                    <div style={{ fontSize: '0.78rem', fontWeight: 600, marginBottom: 8 }}>Automate This Control</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                      <div>
                        <label className="form-label">Deterministic Rule</label>
                        <select className="form-select" value={autoRuleKey} onChange={(e) => setAutoRuleKey(e.target.value)}>
                          {ruleCatalog.map((r) => (
                            <option key={r.rule_key} value={r.rule_key}>
                              [{r.source}] {r.title}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="form-label">Linked SOP Clause (Parameters)</label>
                        <select className="form-select" value={autoSopClauseId} onChange={(e) => setAutoSopClauseId(e.target.value)}>
                          <option value="">None (use test params)</option>
                          {sops.flatMap((s) =>
                            s.clauses.map((cl) => (
                              <option key={cl.id} value={cl.id}>
                                {s.code} · {cl.clauseNumber} ({s.version})
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                      <div>
                        <label className="form-label">Schedule Frequency</label>
                        <select className="form-select" value={autoFreq} onChange={(e) => setAutoFreq(e.target.value as any)}>
                          <option value="DAILY">Daily</option>
                          <option value="WEEKLY">Weekly</option>
                          <option value="MONTHLY">Monthly</option>
                          <option value="QUARTERLY">Quarterly</option>
                        </select>
                      </div>
                      <div>
                        <label className="form-label">Period Lookback</label>
                        <select className="form-select" value={autoLookback} onChange={(e) => setAutoLookback(e.target.value)}>
                          <option value="FY_TO_DATE">FY to Date</option>
                          <option value="PREVIOUS_MONTH">Previous Month</option>
                          <option value="LAST_30_DAYS">Last 30 Days</option>
                          <option value="LAST_90_DAYS">Last 90 Days</option>
                        </select>
                      </div>
                      <div>
                        <label className="form-label">Materiality Threshold (INR)</label>
                        <input
                          type="number"
                          className="form-input"
                          value={autoMaterialityInr}
                          onChange={(e) => setAutoMaterialityInr(Number(e.target.value || 0))}
                        />
                      </div>
                      <div>
                        <label className="form-label">Exception Tolerance Count</label>
                        <input
                          type="number"
                          className="form-input"
                          value={autoToleranceCount}
                          onChange={(e) => setAutoToleranceCount(Number(e.target.value || 0))}
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-xs">
                        <input type="checkbox" checked={autoItOnly} onChange={(e) => setAutoItOnly(e.target.checked)} />
                        Restrict to IT Expense Types (for baseline validation)
                      </label>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={autoBusy}
                        onClick={async () => {
                          setAutoBusy(true);
                          try {
                            const meta = ruleCatalog.find((r) => r.rule_key === autoRuleKey);
                            const r = await createControlTestAction({
                              controlId: selectedControl.id,
                              ruleKey: autoRuleKey,
                              source: meta?.source || 'IN4',
                              params: { it_only: autoItOnly, tolerance_inr: autoToleranceInr },
                              frequency: autoFreq,
                              lookback: autoLookback,
                              sopClauseId: autoSopClauseId || undefined,
                              toleranceCount: autoToleranceCount,
                              materialityInr: autoMaterialityInr,
                              aiSuggested: autoAiSuggested,
                            });
                            if (!r.success || !r.data) {
                              addToast('Save Failed', r.error || 'Could not create automated test.', 'ERROR');
                              return;
                            }
                            setControlTests((prev) => [
                              {
                                id: r.data.id,
                                controlId: r.data.control_id,
                                departmentId: r.data.department_id,
                                ruleKey: r.data.rule_key,
                                params: r.data.params || {},
                                source: r.data.source,
                                frequency: r.data.frequency,
                                lookback: r.data.lookback,
                                status: 'DRAFT',
                                version: r.data.version,
                                sopClauseId: r.data.sop_clause_id || undefined,
                                sopVersion: r.data.sop_version || undefined,
                                toleranceCount: r.data.tolerance_count || 0,
                                materialityInr: Number(r.data.materiality_inr || 0),
                                aiSuggested: Boolean(r.data.ai_suggested),
                              },
                              ...prev,
                            ]);
                            addToast('Draft Test Created', 'Review parameters and click Approve Test to activate schedule.', 'SUCCESS');
                          } finally {
                            setAutoBusy(false);
                          }
                        }}
                      >
                        Save Draft Automated Test
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div style={{
              padding: '14px 24px',
              borderTop: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 10
            }}>
              <button className="btn btn-secondary" onClick={() => setSelectedControl(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Register New Control Modal */}
      {showAddModal && (
        <div className="modal-backdrop" onClick={() => setShowAddModal(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Register New Internal Control</h3>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Add a preventive or detective control to the enterprise Risk & Control Matrix
                </p>
              </div>
              <button className="btn btn-ghost" onClick={() => setShowAddModal(false)}>✕</button>
            </div>

            <form onSubmit={handleAddControl} style={{ padding: '20px 24px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 16 }}>
                <div className="form-group">
                  <label className="form-label">Control ID</label>
                  <input
                    type="text"
                    placeholder="CTL-AUTO-XXXX"
                    value={newCode}
                    onChange={e => setNewCode(e.target.value)}
                    className="form-input"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Control Title</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Weighbridge Digital Calibration & Material Reconciliation"
                    value={newTitle}
                    onChange={e => setNewTitle(e.target.value)}
                    className="form-input"
                  />
                </div>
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
                  <label className="form-label">Sub-Process Name</label>
                  <input
                    type="text"
                    value={newProcessName}
                    onChange={e => setNewProcessName(e.target.value)}
                    className="form-input"
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div className="form-group">
                  <label className="form-label">Control Type</label>
                  <select
                    value={newType}
                    onChange={e => setNewType(e.target.value as ControlType)}
                    className="form-select"
                  >
                    <option value="PREVENTIVE">PREVENTIVE</option>
                    <option value="DETECTIVE">DETECTIVE</option>
                    <option value="CORRECTIVE">CORRECTIVE</option>
                    <option value="DIRECTIVE">DIRECTIVE</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Control Nature</label>
                  <select
                    value={newNature}
                    onChange={e => setNewNature(e.target.value as ControlNature)}
                    className="form-select"
                  >
                    <option value="AUTOMATED">AUTOMATED</option>
                    <option value="SEMI_AUTOMATED">SEMI_AUTOMATED</option>
                    <option value="MANUAL">MANUAL</option>
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Control Objective & Mitigation Scope</label>
                <textarea
                  rows={3}
                  required
                  placeholder="State the financial or operational risk this control eliminates..."
                  value={newObjective}
                  onChange={e => setNewObjective(e.target.value)}
                  className="form-textarea"
                />
              </div>

              <div className="form-group">
                <label className="form-label">Auditor Substantive Test Procedure</label>
                <textarea
                  rows={2}
                  placeholder="Instructions for the internal auditor to sample and verify..."
                  value={newTestProc}
                  onChange={e => setNewTestProc(e.target.value)}
                  className="form-textarea"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowAddModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save & Register Control
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Export RCM Modal */}
      {showExportModal && (
        <div className="modal-backdrop" onClick={() => setShowExportModal(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Export Enterprise RCM Matrix</h3>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Download complete Risk & Control Matrix for Board Audit Committee
                </p>
              </div>
              <button className="btn btn-ghost" onClick={() => setShowExportModal(false)}>✕</button>
            </div>

            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Export format includes all 25 active internal controls, Inherent/Residual risk ratings, linked SOP clauses, and testing procedures.
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', cursor: 'pointer' }}>
                  <input type="checkbox" defaultChecked style={{ accentColor: 'var(--accent-gold)' }} />
                  Include All 11 Operating Departments
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', cursor: 'pointer' }}>
                  <input type="checkbox" defaultChecked style={{ accentColor: 'var(--accent-gold)' }} />
                  Include SOP Clause Cross-References
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', cursor: 'pointer' }}>
                  <input type="checkbox" defaultChecked style={{ accentColor: 'var(--accent-gold)' }} />
                  Include Historical Testing Effectiveness
                </label>
              </div>

              <div style={{
                marginTop: 10,
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 10
              }}>
                <button className="btn btn-secondary" onClick={() => setShowExportModal(false)}>
                  Cancel
                </button>
                <button className="btn btn-primary" onClick={handleExportRCM}>
                  <Download size={14} /> Download Enterprise RCM (CSV)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
