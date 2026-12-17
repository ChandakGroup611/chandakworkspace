import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { SampleTransactionItem } from '../../types';
import { RiskBadge, StatusBadge } from '../common/Badge';
import {
  FileCheck2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  FolderLock,
  Sparkles,
  UserCheck,
  Edit3,
  Search,
  ArrowRight,
  GitCompare,
  FileSpreadsheet,
  Layers,
  Scale,
  ShieldCheck,
  CheckSquare,
  Download,
  Filter,
  Plus
} from 'lucide-react';
import { RacmExplorerModal } from '../graphics/RacmExplorerModal';
import { downloadCSV, resolveAuditDepartmentId } from '../../utils/exportUtils';

export const TestingWorkspace: React.FC = () => {
  const { sampleTransactions, contractorBills, departments, updateTestResult, bulkUpdateTestResults, createFinding, currentUser, hasAuditPermission, setActiveTab, addToast } = useAudit();
  const sampleMatchBill = contractorBills[0] || null;
  const canFieldwork = hasAuditPermission('AUDIT_FIELDWORK');
  const canManageFindings = hasAuditPermission('AUDIT_FINDINGS_MANAGE');
  const [selectedItem, setSelectedItem] = useState<SampleTransactionItem | null>(null);
  const [testStatus, setTestStatus] = useState<'PASS' | 'FAIL_EXCEPTION' | 'INSUFFICIENT_EVIDENCE'>('PASS');
  const [exceptionNotes, setExceptionNotes] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showThreeWayMatcher, setShowThreeWayMatcher] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [tolerancePercent, setTolerancePercent] = useState<number>(0.5);
  const [isRacmOpen, setIsRacmOpen] = useState(false);

  const filteredItems = sampleTransactions.filter(item => {
    const matchesSearch =
      item.referenceNumber.toLowerCase().includes(searchFilter.toLowerCase()) ||
      item.partyName.toLowerCase().includes(searchFilter.toLowerCase());
    const matchesStatus = statusFilter === 'ALL' || item.testStatus === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const handleOpenTestModal = (item: SampleTransactionItem) => {
    setSelectedItem(item);
    setTestStatus(item.testStatus === 'NOT_APPLICABLE' ? 'PASS' : item.testStatus);
    setExceptionNotes(item.exceptionNotes || '');
  };

  const handlePromoteToFinding = async (item: SampleTransactionItem) => {
    const ok = await createFinding({
      title: `Testing Exception: ${item.partyName} (${item.referenceNumber})`,
      departmentId: resolveAuditDepartmentId(departments, 'sales', 'crm'),
      riskRating: 'HIGH',
      criteria: item.expectedResult || 'Compliance with approved SOP benchmark criteria and delegation of authority matrix.',
      condition: `Substantive sample test on ${item.transactionDate} for ${item.partyName} (Ref: ${item.referenceNumber}) failed. Observation: ${item.actualResult || exceptionNotes || 'Control exception noted during verification.'}`,
      cause: 'Lack of automated SAP ERP validation check prior to transaction processing; manual approval bypass.',
      consequence: `Financial exposure of ₹${item.amountINR.toLocaleString('en-IN')}; potential unauthorized commitment or payment leakage.`,
      correctiveAction: 'Issue formal audit query to department head; configure mandatory ERP validation control; recover unauthorized excess disbursement.',
      financialExposureINR: item.amountINR,
      actionOwnerName: 'Process Owner'
    });
    if (!ok) return;
    setSelectedItem(null);
    setActiveTab('FINDINGS_MANAGER');
  };

  const handleExportCSV = () => {
    const exportData = filteredItems.map(item => ({
      'Reference Number': item.referenceNumber,
      'Date': item.transactionDate,
      'Party Name': item.partyName,
      'Amount (INR)': item.amountINR,
      'Test Procedure': item.testProcedurePerformed,
      'Actual Result': item.actualResult,
      'Test Status': item.testStatus,
      'Tested By': item.testedBy,
      'Tested At': item.testedAt
    }));
    downloadCSV('Chandak_Audit_Working_Papers', exportData);
    addToast('Working Papers Exported', `${filteredItems.length} sample records exported to CSV format`);
  };

  const handleSaveResult = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedItem) {
      updateTestResult(selectedItem.id, testStatus, exceptionNotes);
      setSelectedItem(null);
    }
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredItems.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredItems.map(i => i.id));
    }
  };

  const toggleSelectItem = (id: string) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const handleBulkAction = (status: 'PASS' | 'FAIL_EXCEPTION' | 'INSUFFICIENT_EVIDENCE') => {
    if (selectedIds.length === 0) return;
    bulkUpdateTestResults(selectedIds, status);
    setSelectedIds([]);
  };

  const passCount = sampleTransactions.filter(s => s.testStatus === 'PASS').length;
  const failCount = sampleTransactions.filter(s => s.testStatus === 'FAIL_EXCEPTION').length;
  const pendingCount = sampleTransactions.filter(s => s.testStatus === 'INSUFFICIENT_EVIDENCE').length;

  return (
    <div>
      <div className="flex flex-wrap justify-between items-start gap-4 mb-6">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
            <span className="badge badge-gold">
              <FileCheck2 size={12} /> Substantive Testing & 3-Way Match Verification
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Two-Way & Three-Way Document Reconciliation Suite
            </span>
          </div>
          <h2 style={{ fontSize: '1.75rem', margin: 0 }}>Audit Testing & Working Papers Workspace</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: 4 }}>
            Test sampled transactions against approved SOP criteria, record exceptions, and execute electronic sign-offs
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            className="btn btn-secondary"
            onClick={() => setIsRacmOpen(true)}
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <Layers size={15} color="var(--accent-teal)" />
            <span>RACM Matrix Explorer</span>
          </button>
          <button
            className="btn btn-secondary"
            onClick={handleExportCSV}
            title="Download CSV spreadsheet of tested sample items"
          >
            <Download size={15} />
            <span>Export Working Papers (CSV)</span>
          </button>
          <button
            className={`btn ${showThreeWayMatcher ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setShowThreeWayMatcher(!showThreeWayMatcher)}
          >
            <Scale size={16} />
            <span>{showThreeWayMatcher ? 'Hide 3-Way Matcher' : 'Interactive 3-Way Matcher'}</span>
          </button>
        </div>
      </div>

      {/* KPI Metric Strip with Ambient Visual Progress Gauges */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="graphic-kpi-card">
          <div className="ambient-glow" style={{ background: 'var(--accent-teal)' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="metric-title">Sample Population Tested</span>
            <FileCheck2 size={18} color="var(--accent-teal)" />
          </div>
          <div className="metric-value" style={{ margin: '8px 0 4px', color: 'var(--accent-teal)' }}>
            {sampleTransactions.length}
          </div>
          <div className="metric-sub">Across Chandak active engagements</div>
        </div>

        <div className="graphic-kpi-card">
          <div className="ambient-glow" style={{ background: 'var(--status-pass)' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="metric-title">Controls Passed</span>
            <CheckCircle2 size={18} color="var(--status-pass)" />
          </div>
          <div className="metric-value" style={{ color: 'var(--status-pass)', margin: '8px 0 4px' }}>
            {passCount} <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>({sampleTransactions.length > 0 ? Math.round((passCount / sampleTransactions.length) * 100) : 0}%)</span>
          </div>
          <div style={{ width: '100%', height: 4, background: 'color-mix(in srgb, var(--text-primary) 8%, transparent)', borderRadius: 2, overflow: 'hidden', marginTop: 4 }}>
            <div style={{ width: `${sampleTransactions.length > 0 ? (passCount / sampleTransactions.length) * 100 : 0}%`, height: '100%', background: 'var(--status-pass)' }} />
          </div>
        </div>

        <div className="graphic-kpi-card">
          <div className="ambient-glow" style={{ background: 'var(--risk-critical)' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="metric-title">Exceptions Flagged</span>
            <AlertTriangle size={18} color="var(--risk-critical)" />
          </div>
          <div className="metric-value" style={{ color: 'var(--risk-critical)', margin: '8px 0 4px' }}>
            {failCount}
          </div>
          <div className="metric-sub" style={{ color: 'var(--risk-critical)' }}>
            Potential finding formulation ready
          </div>
        </div>

        <div className="graphic-kpi-card">
          <div className="ambient-glow" style={{ background: 'var(--status-pending)' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="metric-title">Awaiting Evidence</span>
            <FolderLock size={18} color="var(--status-pending)" />
          </div>
          <div className="metric-value" style={{ color: 'var(--status-pending)', margin: '8px 0 4px' }}>
            {pendingCount}
          </div>
          <div className="metric-sub">Pushed to Evidence Vault queue</div>
        </div>
      </div>

      {/* Interactive 3-Way Match Visualizer */}
      {showThreeWayMatcher && (
        <div className="cal-card" style={{ marginBottom: 24, border: '1.5px solid var(--accent-gold)' }}>
          <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Scale size={20} color="var(--accent-gold)" />
              <div>
                <h3 style={{ fontSize: '1.1rem', margin: 0 }}>Interactive 3-Way Matching Engine: Material Invoicing</h3>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: 0 }}>
                  Cross-Verification: Purchase Order vs Weighbridge Measurement Slip vs Vendor Tax Invoice
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Tolerance Threshold:</span>
              {[0.25, 0.5, 1.0, 2.0].map(tol => (
                <button
                  key={tol}
                  onClick={() => setTolerancePercent(tol)}
                  className={`filter-pill ${tolerancePercent === tol ? 'active' : ''}`}
                  style={{ fontSize: '0.7rem', padding: '3px 8px' }}
                >
                  ±{tol}%
                </button>
              ))}
            </div>
          </div>

          {!sampleMatchBill ? (
            <div style={{ padding: 16, borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface-elevated)', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              No contractor RA bills recorded in current scope for live 3-way matching. Record or sync a bill in Real Estate Hub or Live tracking.
            </div>
          ) : (
            (() => {
              const billed = Number(sampleMatchBill.grossAmountINR || 0);
              const debit = Number(sampleMatchBill.debitNoteIssuedINR || 0);
              const variancePct = billed > 0 ? Number(((debit / billed) * 100).toFixed(2)) : 0;
              const withinTol = variancePct <= tolerancePercent;
              return (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                    <div style={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-sm)', padding: 14 }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-gold)', marginBottom: 6 }}>
                        1. WORK ORDER / CONTRACT
                      </div>
                      <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>{sampleMatchBill.workOrderRef || sampleMatchBill.billNumber}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 4 }}>
                        Contractor: <strong>{sampleMatchBill.contractorName}</strong>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        Package: {sampleMatchBill.packageCategory}
                      </div>
                    </div>

                    <div style={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-sm)', padding: 14 }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-teal)', marginBottom: 6 }}>
                        2. SITE JMR / VERIFICATION
                      </div>
                      <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>JMR: {sampleMatchBill.jmrVerification?.isVerified ? 'Verified' : 'Unverified'}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 4 }}>
                        Observed Variance: <strong>{variancePct}%</strong>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: withinTol ? 'var(--status-pass)' : 'var(--risk-critical)', fontWeight: 600 }}>
                        Status: {withinTol ? `Within ±${tolerancePercent}% Allowable Tolerance` : `Exceeds ±${tolerancePercent}% Allowable Tolerance`}
                      </div>
                    </div>

                    <div style={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-sm)', padding: 14 }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--risk-critical)', marginBottom: 6 }}>
                        3. CERTIFIED RA BILL
                      </div>
                      <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>{sampleMatchBill.billNumber}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 4 }}>
                        Gross Amount: <strong>₹{billed.toLocaleString('en-IN')}</strong>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        Debit Hold: ₹{debit.toLocaleString('en-IN')}
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex flex-wrap justify-between items-center gap-2 text-[0.775rem] rounded-[var(--radius-sm)]"
                    style={{
                      padding: '10px 14px',
                      background: withinTol ? 'color-mix(in srgb, var(--status-pass) 10%, transparent)' : 'color-mix(in srgb, var(--risk-critical) 8%, transparent)',
                      border: withinTol ? '1px solid color-mix(in srgb, var(--status-pass) 30%, transparent)' : '1px solid color-mix(in srgb, var(--risk-critical) 30%, transparent)',
                    }}
                  >
                    <span style={{ color: withinTol ? 'var(--status-pass)' : 'var(--risk-critical)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      {withinTol ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                      3-Way Match Determination:{' '}
                      <strong>
                        {withinTol ? 'WITHIN TOLERANCE' : `VARIANCE EXCEEDS ±${tolerancePercent}% TOLERANCE`}
                      </strong>
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      Net Variance: {variancePct}% • Conclusion: {sampleMatchBill.auditConclusion}
                    </span>
                  </div>
                </>
              );
            })()
          )}
        </div>
      )}

      {/* Filter and Bulk Action Card */}
      <div className="cal-card">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-3 w-full">
            <div className="flex items-center gap-2.5 bg-[var(--bg-surface-elevated)] border border-[var(--border-medium)] rounded-[var(--radius-sm)] px-3 py-1.5 w-full sm:w-[280px]">
              <Search size={16} color="var(--text-muted)" />
              <input
                type="text"
                placeholder="Search reference # or party..."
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

            {/* Quick Status Filter Pills */}
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'ALL', label: 'All Samples' },
                { id: 'PASS', label: 'Passed' },
                { id: 'FAIL_EXCEPTION', label: 'Exceptions' },
                { id: 'INSUFFICIENT_EVIDENCE', label: 'Missing Evidence' }
              ].map(f => (
                <button
                  key={f.id}
                  onClick={() => setStatusFilter(f.id)}
                  className={`filter-pill ${statusFilter === f.id ? 'active' : ''}`}
                  style={{ fontSize: '0.725rem' }}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {selectedIds.length > 0 && canFieldwork && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--accent-gold)', fontWeight: 600 }}>
                  {selectedIds.length} Selected:
                </span>
                <button
                  className="btn btn-secondary btn-sm"
                  style={{ color: 'var(--status-pass)' }}
                  onClick={() => handleBulkAction('PASS')}
                >
                  <CheckCircle2 size={12} /> Bulk Pass
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  style={{ color: 'var(--risk-critical)' }}
                  onClick={() => handleBulkAction('FAIL_EXCEPTION')}
                >
                  <XCircle size={12} /> Bulk Exception
                </button>
              </div>
            )}
          </div>

          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Showing <strong>{filteredItems.length}</strong> working paper line items
          </div>
        </div>

        <div className="cal-table-wrapper">
          <table className="cal-table">
            <thead>
              <tr>
                <th style={{ width: 36 }}>
                  <input
                    type="checkbox"
                    checked={selectedIds.length === filteredItems.length && filteredItems.length > 0}
                    onChange={toggleSelectAll}
                    style={{ cursor: 'pointer' }}
                  />
                </th>
                <th>Reference #</th>
                <th>Transaction Date</th>
                <th>Party / Counterparty</th>
                <th>Amount (INR)</th>
                <th>Procedure Performed</th>
                <th>Actual Result / Observation</th>
                <th>Status</th>
                <th>Tested By</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map(item => (
                <tr key={item.id}>
                  <td>
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(item.id)}
                      onChange={() => toggleSelectItem(item.id)}
                      style={{ cursor: 'pointer' }}
                    />
                  </td>
                  <td>
                    <div style={{ fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                      {item.referenceNumber}
                    </div>
                  </td>
                  <td style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {item.transactionDate}
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{item.partyName}</div>
                  </td>
                  <td>
                    <strong style={{ fontFamily: 'var(--font-mono)' }}>
                      ₹{item.amountINR.toLocaleString('en-IN')}
                    </strong>
                  </td>
                  <td style={{ fontSize: '0.75rem', maxWidth: 220 }}>
                    {item.testProcedurePerformed}
                  </td>
                  <td style={{ fontSize: '0.75rem', maxWidth: 240, color: item.testStatus === 'FAIL_EXCEPTION' ? 'var(--risk-critical)' : 'var(--text-secondary)' }}>
                    {item.actualResult}
                  </td>
                  <td>
                    <span
                      style={{
                        padding: '3px 8px',
                        borderRadius: 10,
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        background: item.testStatus === 'PASS' ? 'var(--status-pass-subtle)' :
                                   item.testStatus === 'FAIL_EXCEPTION' ? 'var(--status-fail-subtle)' : 'color-mix(in srgb, var(--risk-medium) 15%, transparent)',
                        color: item.testStatus === 'PASS' ? 'var(--status-pass)' :
                               item.testStatus === 'FAIL_EXCEPTION' ? 'var(--risk-critical)' : 'var(--risk-medium)'
                      }}
                    >
                      {item.testStatus.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
                    {item.testedBy}
                  </td>
                  <td>
                    {canFieldwork ? (
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleOpenTestModal(item)}
                      >
                        <Edit3 size={13} /> Test
                      </button>
                    ) : (
                      <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>Read-only</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Test Execution & Electronic Seal Modal */}
      {selectedItem && (
        <div className="modal-backdrop" onClick={() => setSelectedItem(null)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>
                  Execute Test: {selectedItem.referenceNumber}
                </h3>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  {selectedItem.partyName} • Amount: ₹{selectedItem.amountINR.toLocaleString('en-IN')}
                </p>
              </div>
              <button className="btn btn-ghost" onClick={() => setSelectedItem(null)}>✕</button>
            </div>

            <form onSubmit={handleSaveResult} style={{ padding: '20px 24px' }}>
              <div style={{ background: 'var(--bg-surface-elevated)', padding: 14, borderRadius: 'var(--radius-sm)', marginBottom: 16 }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Audit Test Procedure:</div>
                <div style={{ fontSize: '0.825rem', fontWeight: 600, marginTop: 2 }}>{selectedItem.testProcedurePerformed}</div>

                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 8 }}>Expected Benchmark Result (Per SOP):</div>
                <div style={{ fontSize: '0.825rem', color: 'var(--accent-teal)', marginTop: 2 }}>{selectedItem.expectedResult}</div>
              </div>

              <div className="form-group">
                <label className="form-label">Audit Conclusion & Testing Determination</label>
                <select
                  value={testStatus}
                  onChange={e => setTestStatus(e.target.value as any)}
                  className="form-select"
                >
                  <option value="PASS">PASS — Verified Full Compliance with SOP</option>
                  <option value="FAIL_EXCEPTION">FAIL / EXCEPTION — Control Breakdown or Policy Violation</option>
                  <option value="INSUFFICIENT_EVIDENCE">INSUFFICIENT EVIDENCE — Document Missing or Incomplete</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Exception & Deviation Notes (Observations)</label>
                <textarea
                  rows={3}
                  value={exceptionNotes}
                  onChange={e => setExceptionNotes(e.target.value)}
                  placeholder="Detail the exact variance, affected delegation of authority, and supporting evidence..."
                  className="form-textarea"
                />
              </div>

              {/* Cryptographic Auditor Electronic Seal */}
              <div style={{
                background: 'linear-gradient(135deg, color-mix(in srgb, var(--accent-gold) 10%, transparent), color-mix(in srgb, var(--accent-teal) 8%, transparent))',
                border: '1px solid var(--accent-gold)',
                padding: '12px 16px',
                borderRadius: 'var(--radius-sm)',
                marginBottom: 20,
                display: 'flex',
                alignItems: 'center',
                gap: 12
              }}>
                <ShieldCheck size={22} color="var(--accent-gold)" />
                <div style={{ fontSize: '0.75rem' }}>
                  <div style={{ fontWeight: 700, color: 'var(--accent-gold)' }}>
                    ELECTRONIC AUDITOR WORKING PAPER SEAL
                  </div>
                  <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                    Digitally signed by: <strong>{currentUser.name}</strong> ({currentUser.role}) • Timestamp: {new Date().toISOString().replace('T', ' ').substr(0, 16)} UTC
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap justify-between items-center gap-3">
                <div>
                  {testStatus === 'FAIL_EXCEPTION' && canManageFindings && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => handlePromoteToFinding(selectedItem)}
                      title="Promote this failed sample directly to a registered 5-Part Audit Finding"
                    >
                      <AlertTriangle size={14} />
                      <span>Promote Exception to 5-Part Finding</span>
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setSelectedItem(null)}>
                    Cancel
                  </button>
                  {canFieldwork && (
                    <button type="submit" className="btn btn-primary">
                      Save Working Paper & Apply Seal
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RACM Matrix Walkthrough Modal */}
      <RacmExplorerModal
        isOpen={isRacmOpen}
        onClose={() => setIsRacmOpen(false)}
      />
    </div>
  );
};
