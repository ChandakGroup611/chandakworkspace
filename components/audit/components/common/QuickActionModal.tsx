import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import {
  X,
  AlertOctagon,
  FileSpreadsheet,
  Sparkles,
  Calculator,
  FolderLock,
  ShieldCheck,
  Building2,
  CheckCircle2,
  ArrowRight
} from 'lucide-react';
import { RiskRating } from '../../types';
import { resolveAuditDepartmentId } from '../../utils/exportUtils';

interface QuickActionModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ActionType = 'FINDING' | 'DEBIT_NOTE' | 'AI_SCAN' | 'SAMPLE' | 'EVIDENCE_REQUEST' | 'RERA_VERIFY';

export const QuickActionModal: React.FC<QuickActionModalProps> = ({ isOpen, onClose }) => {
  const {
    projects,
    departments,
    createFinding,
    issueBillDebitNote,
    contractorBills,
    createEvidenceRequest,
    addToast,
    setActiveTab,
    setIsCopilotOpen
  } = useAudit();

  const [selectedAction, setSelectedAction] = useState<ActionType>('FINDING');

  // Finding Form State
  const [findingTitle, setFindingTitle] = useState('');
  const [findingCondition, setFindingCondition] = useState('');
  const [findingSeverity, setFindingSeverity] = useState<RiskRating>('HIGH');
  const [findingProjectId, setFindingProjectId] = useState(projects[0]?.id || '');
  const [findingDeptId, setFindingDeptId] = useState(() => resolveAuditDepartmentId(departments, 'qs', 'billing', 'contract', 'civil'));
  const [findingFinancialRisk, setFindingFinancialRisk] = useState('4500000');

  // Debit Note State
  const [selectedBillId, setSelectedBillId] = useState(contractorBills[0]?.id || '');
  const [debitAmount, setDebitAmount] = useState('850000');
  const [debitReason, setDebitReason] = useState('Unapproved lead distance variation & unverified steel batch test');

  // Evidence Request State
  const [evidenceTitle, setEvidenceTitle] = useState('');
  const [evidenceDept, setEvidenceDept] = useState('Billing & Quantity Surveying');
  const [evidenceDueDate, setEvidenceDueDate] = useState('2026-10-25');

  if (!isOpen) return null;

  const handleCreateFinding = (e: React.FormEvent) => {
    e.preventDefault();
    if (!findingTitle.trim() || !findingCondition.trim()) {
      addToast('Validation Error', 'Please provide finding title and condition details.', 'WARNING');
      return;
    }

    createFinding({
      title: findingTitle,
      condition: findingCondition,
      criteria: 'Standard Chandak SOP & CPWD Real Estate Technical Specifications Clause 4.2',
      cause: 'Absence of automated three-way matching before ERP certificate approval',
      consequence: `Financial exposure of ₹${(Number(findingFinancialRisk) / 100000).toFixed(2)} Lakhs & statutory non-compliance risk.`,
      correctiveAction: 'Implement automated barrier gate-pass reconciliation and reverse unauthorized billing.',
      riskRating: findingSeverity,
      departmentId: findingDeptId,
      projectId: findingProjectId,
      findingStatus: 'DRAFT',
      affectedPopulationText: 'All Tower B RA bills and measurement sheets',
      sampleExceptionsCount: 1,
      isAiGeneratedProposal: false,
      aiSimilarityChecked: true
    });

    addToast('Finding Logged', `Audit finding "${findingTitle}" created successfully.`, 'SUCCESS');
    setActiveTab('FINDINGS_MANAGER');
    onClose();
  };

  const handleIssueDebitNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBillId || Number(debitAmount) <= 0) {
      addToast('Invalid Input', 'Please select a contractor bill and valid recovery amount.', 'WARNING');
      return;
    }

    issueBillDebitNote(selectedBillId, Number(debitAmount), debitReason);
    addToast('Recovery Note Issued', `₹${(Number(debitAmount) / 100000).toFixed(2)} Lakhs debit note issued on bill ${selectedBillId}.`, 'SUCCESS');
    setActiveTab('REAL_ESTATE_HUB');
    onClose();
  };

  const handleCreateEvidenceRequest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!evidenceTitle.trim()) {
      addToast('Invalid Input', 'Please enter evidence request details.', 'WARNING');
      return;
    }

    createEvidenceRequest({
      title: evidenceTitle,
      departmentId: resolveAuditDepartmentId(departments, evidenceDept, 'qs', 'billing', 'contract'),
      description: `Immediate audit evidence request for internal audit compliance verification.`,
      dueDate: evidenceDueDate,
      status: 'REQUESTED'
    });

    addToast('RFI Dispatched', `Evidence request "${evidenceTitle}" sent to ${evidenceDept}.`, 'SUCCESS');
    setActiveTab('EVIDENCE_VAULT');
    onClose();
  };

  const handleTriggerAIScan = () => {
    onClose();
    setIsCopilotOpen(true);
    addToast('AI Audit Scan Started', 'AI Lens Copilot is scanning active project bills and escrow balances.', 'INFO');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        onClick={e => e.stopPropagation()}
        style={{ width: 780, maxWidth: '95vw', maxHeight: '90vh' }}
      >
        {/* Header */}
        <div style={{
          padding: '20px 24px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'var(--bg-surface-elevated)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{
              width: 38,
              height: 38,
              borderRadius: 'var(--radius-sm)',
              background: 'linear-gradient(135deg, var(--brand-cyan), var(--brand-teal))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: 'var(--shadow-cyan)'
            }}>
              <Sparkles size={20} color="var(--brand-navy-dark)" />
            </div>
            <div>
              <h3 style={{ fontSize: '1.1rem', margin: 0, fontWeight: 700 }}>
                Enterprise Quick Actions
              </h3>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0, marginTop: 2 }}>
                Instantly execute critical audit tasks, log findings, or issue contractor recovery notes.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close quick actions modal"
            onClick={onClose}
            className="btn btn-ghost"
            style={{ padding: 6, borderRadius: '50%' }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Action Type Tabs */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, 1fr)',
          gap: 8,
          padding: '14px 24px',
          background: 'var(--bg-surface-subtle)',
          borderBottom: '1px solid var(--border-subtle)'
        }}>
          <button
            onClick={() => setSelectedAction('FINDING')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              padding: '9px 12px',
              borderRadius: 'var(--radius-sm)',
              border: selectedAction === 'FINDING' ? '1px solid var(--accent-cyan)' : '1px solid var(--border-subtle)',
              background: selectedAction === 'FINDING' ? 'var(--accent-cyan-subtle)' : 'var(--bg-surface)',
              color: selectedAction === 'FINDING' ? 'var(--accent-cyan)' : 'var(--text-secondary)',
              fontWeight: 600,
              fontSize: '0.785rem',
              cursor: 'pointer',
              transition: 'all var(--transition-fast)'
            }}
          >
            <AlertOctagon size={15} />
            <span>Log Finding</span>
          </button>

          <button
            onClick={() => setSelectedAction('DEBIT_NOTE')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              padding: '9px 12px',
              borderRadius: 'var(--radius-sm)',
              border: selectedAction === 'DEBIT_NOTE' ? '1px solid var(--accent-cyan)' : '1px solid var(--border-subtle)',
              background: selectedAction === 'DEBIT_NOTE' ? 'var(--accent-cyan-subtle)' : 'var(--bg-surface)',
              color: selectedAction === 'DEBIT_NOTE' ? 'var(--accent-cyan)' : 'var(--text-secondary)',
              fontWeight: 600,
              fontSize: '0.785rem',
              cursor: 'pointer',
              transition: 'all var(--transition-fast)'
            }}
          >
            <FileSpreadsheet size={15} />
            <span>Debit Note</span>
          </button>

          <button
            onClick={() => setSelectedAction('EVIDENCE_REQUEST')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              padding: '9px 12px',
              borderRadius: 'var(--radius-sm)',
              border: selectedAction === 'EVIDENCE_REQUEST' ? '1px solid var(--accent-cyan)' : '1px solid var(--border-subtle)',
              background: selectedAction === 'EVIDENCE_REQUEST' ? 'var(--accent-cyan-subtle)' : 'var(--bg-surface)',
              color: selectedAction === 'EVIDENCE_REQUEST' ? 'var(--accent-cyan)' : 'var(--text-secondary)',
              fontWeight: 600,
              fontSize: '0.785rem',
              cursor: 'pointer',
              transition: 'all var(--transition-fast)'
            }}
          >
            <FolderLock size={15} />
            <span>Request RFI</span>
          </button>

          <button
            onClick={() => setSelectedAction('AI_SCAN')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              padding: '9px 12px',
              borderRadius: 'var(--radius-sm)',
              border: selectedAction === 'AI_SCAN' ? '1px solid var(--accent-cyan)' : '1px solid var(--border-subtle)',
              background: selectedAction === 'AI_SCAN' ? 'var(--accent-cyan-subtle)' : 'var(--bg-surface)',
              color: selectedAction === 'AI_SCAN' ? 'var(--accent-cyan)' : 'var(--text-secondary)',
              fontWeight: 600,
              fontSize: '0.785rem',
              cursor: 'pointer',
              transition: 'all var(--transition-fast)'
            }}
          >
            <Sparkles size={15} />
            <span>AI Audit Scan</span>
          </button>
        </div>

        {/* Action Body */}
        <div style={{ padding: '20px 24px', overflowY: 'auto', flex: 1 }}>
          {selectedAction === 'FINDING' && (
            <form onSubmit={handleCreateFinding} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Finding Title / Issue *</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Unverified Reinforcement Steel Wastage in Tower B"
                    value={findingTitle}
                    onChange={e => setFindingTitle(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Risk Severity *</label>
                  <select
                    className="form-select"
                    value={findingSeverity}
                    onChange={e => setFindingSeverity(e.target.value as RiskRating)}
                  >
                    <option value="CRITICAL">🔴 Critical Risk (Executive)</option>
                    <option value="HIGH">🟠 High Risk</option>
                    <option value="MEDIUM">🟡 Medium Risk</option>
                    <option value="LOW">🔵 Low Risk</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Real Estate Project *</label>
                  <select
                    className="form-select"
                    value={findingProjectId}
                    onChange={e => setFindingProjectId(e.target.value)}
                  >
                    {projects.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Audited Department *</label>
                  <select
                    className="form-select"
                    value={findingDeptId}
                    onChange={e => setFindingDeptId(e.target.value)}
                  >
                    {departments.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Financial Exposure (₹)</label>
                  <input
                    type="number"
                    className="form-input"
                    value={findingFinancialRisk}
                    onChange={e => setFindingFinancialRisk(e.target.value)}
                    placeholder="e.g. 4500000"
                  />
                </div>
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Condition (Audit Observation & Factual Evidence) *</label>
                <textarea
                  className="form-textarea"
                  rows={3}
                  placeholder="Describe the discrepancy, unverified test records, or deviation from approved standard BOQ specifications..."
                  value={findingCondition}
                  onChange={e => setFindingCondition(e.target.value)}
                  required
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  <CheckCircle2 size={16} />
                  <span>Log 5-Part Finding</span>
                </button>
              </div>
            </form>
          )}

          {selectedAction === 'DEBIT_NOTE' && (
            <form onSubmit={handleIssueDebitNote} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Select Target Contractor RA Bill *</label>
                <select
                  className="form-select"
                  value={selectedBillId}
                  onChange={e => setSelectedBillId(e.target.value)}
                >
                  {contractorBills.map(b => (
                    <option key={b.id} value={b.id}>
                      {b.billNumber} • {b.contractorName} • {b.packageCategory.replace(/_/g, ' ')} (Gross: ₹{(b.grossAmountINR / 100000).toFixed(2)}L)
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Recovery Debit Note Amount (₹) *</label>
                <input
                  type="number"
                  className="form-input"
                  value={debitAmount}
                  onChange={e => setDebitAmount(e.target.value)}
                  placeholder="e.g. 850000"
                  required
                />
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Recovery Technical Audit Justification *</label>
                <textarea
                  className="form-textarea"
                  rows={3}
                  value={debitReason}
                  onChange={e => setDebitReason(e.target.value)}
                  placeholder="Detail measurement deviation, unverified lead distance, or cube compressive test non-conformance..."
                  required
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" style={{ background: 'var(--brand-red)', color: 'var(--text-on-accent)' }}>
                  <FileSpreadsheet size={16} />
                  <span>Issue Statutory Debit Note</span>
                </button>
              </div>
            </form>
          )}

          {selectedAction === 'EVIDENCE_REQUEST' && (
            <form onSubmit={handleCreateEvidenceRequest} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Evidence Item / RFI Document Title *</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. NABL Certified Steel Mill Test Certificates (Batch #849)"
                  value={evidenceTitle}
                  onChange={e => setEvidenceTitle(e.target.value)}
                  required
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Target Department *</label>
                  <select
                    className="form-select"
                    value={evidenceDept}
                    onChange={e => setEvidenceDept(e.target.value)}
                  >
                    <option value="Billing & Quantity Surveying">Billing & Quantity Surveying</option>
                    <option value="Quality Assurance & Quality Control (QA/QC)">Quality Assurance (QA/QC)</option>
                    <option value="Project Engineering & Site Ops">Project Engineering & Site Ops</option>
                    <option value="Finance & MahaRERA Compliance">Finance & MahaRERA Compliance</option>
                    <option value="Contracts & Procurement">Contracts & Procurement</option>
                  </select>
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Submission Due Date *</label>
                  <input
                    type="date"
                    className="form-input"
                    value={evidenceDueDate}
                    onChange={e => setEvidenceDueDate(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  <FolderLock size={16} />
                  <span>Dispatch RFI Request</span>
                </button>
              </div>
            </form>
          )}

          {selectedAction === 'AI_SCAN' && (
            <div style={{ textAlign: 'center', padding: '24px 16px' }}>
              <div style={{
                width: 60,
                height: 60,
                borderRadius: '50%',
                background: 'var(--accent-teal-subtle)',
                border: '1px solid var(--accent-teal-border)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 16
              }}>
                <Sparkles size={32} color="var(--accent-teal)" />
              </div>
              <h4 style={{ fontSize: '1.15rem', marginBottom: 8 }}>
                Run Intelligent Real Estate Audit Scan
              </h4>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', maxWidth: 500, margin: '0 auto 20px' }}>
                Chandak AI Lens will autonomously inspect recent RA Contractor Bills, MahaRERA Form 3 withdrawal ratios, and steel wastage variances across all active developments.
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 12 }}>
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleTriggerAIScan}
                >
                  <Sparkles size={16} />
                  <span>Launch Copilot AI Audit Scan</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
