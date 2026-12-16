import React, { useState, useMemo } from 'react';
import { useAudit } from '../../../context/AuditContext';
import { DepartmentAuditScopeItem, RiskRating, SamplingMethod } from '../../../types';
import { RiskBadge } from '../../common/Badge';
import {
  Sparkles,
  AlertTriangle,
  ShieldCheck,
  CheckCircle2,
  Edit3,
  Search,
  Plus,
  Printer,
  Download,
  CheckCheck,
  Layers,
  Lock,
  UserCheck,
  ArrowRight
} from 'lucide-react';

export const UniversalScopeAuditEngine: React.FC = () => {
  const {
    scopeItems,
    departments,
    addScopeItem,
    updateScopeItem,
    draftReport,
    updateDraftReport,
    finalizeAuditReport,
    createFinding,
    updateReportData,
    currentUser,
    hasAuditPermission,
    addToast
  } = useAudit();

  const canManagePlan = hasAuditPermission('AUDIT_PLAN_MANAGE');
  const canApproveReport = hasAuditPermission('AUDIT_REPORT_APPROVE');

  // Workflow Stages
  const [activeStage, setActiveStage] = useState<'AREAS_SCOPE' | 'CHECKLIST_SAMPLING' | 'FIELDWORK_GAPS' | 'DRAFT_REVIEW' | 'FINAL_REPORT'>('AREAS_SCOPE');

  // Scope Settings
  const [auditTitle, setAuditTitle] = useState('Integrated Internal Audit Scope');
  const [financialYear, setFinancialYear] = useState('FY 2026-27');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterRisk, setFilterRisk] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [selectedDeptFilter, setSelectedDeptFilter] = useState('ALL');

  // Selected Scope Areas (IDs)
  const allAvailableDepts = useMemo(() => {
    const map = new Map<string, string>();
    scopeItems.forEach(item => {
      if (!map.has(item.departmentId)) {
        map.set(item.departmentId, item.departmentName);
      }
    });
    if (map.size === 0) {
      departments.forEach(d => map.set(d.id, d.name));
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [scopeItems, departments]);

  const [activeScopeDeptIds, setActiveScopeDeptIds] = useState<string[]>(allAvailableDepts.map(d => d.id));

  // Custom Checkpoint Modal
  const [showAddCheckpointModal, setShowAddCheckpointModal] = useState(false);
  const [newCheckpointDeptId, setNewCheckpointDeptId] = useState(() => allAvailableDepts[0]?.id || '');
  const [newCheckpointTitle, setNewCheckpointTitle] = useState('');
  const [newCheckpointCategory, setNewCheckpointCategory] = useState('Commercial Governance');
  const [newCheckpointObjective, setNewCheckpointObjective] = useState('');
  const [newCheckpointSop, setNewCheckpointSop] = useState('SOP-GEN-2026');
  const [newCheckpointRisk, setNewCheckpointRisk] = useState<RiskRating>('HIGH');
  const [newCheckpointMethod, setNewCheckpointMethod] = useState<SamplingMethod>('ATTRIBUTE');
  const [newCheckpointPop, setNewCheckpointPop] = useState<number>(50);
  const [newCheckpointSample, setNewCheckpointSample] = useState<number>(15);
  const [newCheckpointProcedure, setNewCheckpointProcedure] = useState('');

  // Fieldwork Modal State
  const [activeItemForTesting, setActiveItemForTesting] = useState<DepartmentAuditScopeItem | null>(null);
  const [testFormTestedCount, setTestFormTestedCount] = useState<number>(0);
  const [testFormExceptionsCount, setTestFormExceptionsCount] = useState<number>(0);
  const [testFormVouchers, setTestFormVouchers] = useState<string>('');
  const [testFormGapTitle, setTestFormGapTitle] = useState<string>('');
  const [testFormCondition, setTestFormCondition] = useState<string>('');
  const [testFormExposureINR, setTestFormExposureINR] = useState<number>(0);
  const [testFormCause, setTestFormCause] = useState<string>('');
  const [testFormAction, setTestFormAction] = useState<string>('');
  const [testFormOwner, setTestFormOwner] = useState<string>('');
  const [testFormTargetDate, setTestFormTargetDate] = useState<string>('');
  const [testFormAuditorNotes, setTestFormAuditorNotes] = useState<string>('');
  const [testFormMgmtResponse, setTestFormMgmtResponse] = useState<string>('');

  // Draft Review & Finalization State
  const [reviewComment, setReviewComment] = useState(draftReport?.leadAuditorComments || '');
  const [selectedExecutiveOpinion, setSelectedExecutiveOpinion] = useState<'SATISFACTORY' | 'NEEDS_IMPROVEMENT' | 'UNSATISFACTORY'>(draftReport?.overallOpinion || 'SATISFACTORY');
  const [isSignOffModalOpen, setIsSignOffModalOpen] = useState(false);
  const [signOffName, setSignOffName] = useState(currentUser.name || 'Senior Internal Auditor');

  // Format Currency
  const formatINR = (val: number | undefined) => {
    if (!val || val === 0) return '₹0';
    if (val >= 10000000) return `₹${(val / 10000000).toFixed(2)} Cr`;
    if (val >= 100000) return `₹${(val / 100000).toFixed(2)} Lakhs`;
    return `₹${val.toLocaleString('en-IN')}`;
  };

  // Toggle Scope Area
  const toggleScopeDept = (deptId: string) => {
    setActiveScopeDeptIds(prev =>
      prev.includes(deptId) ? prev.filter(id => id !== deptId) : [...prev, deptId]
    );
  };

  // Active items within the chosen scope areas
  const scopedItems = useMemo(() => {
    return scopeItems.filter(item => activeScopeDeptIds.includes(item.departmentId));
  }, [scopeItems, activeScopeDeptIds]);

  // Filtered items for display
  const filteredItems = useMemo(() => {
    return scopedItems.filter(item => {
      if (selectedDeptFilter !== 'ALL' && item.departmentId !== selectedDeptFilter) return false;
      if (filterRisk !== 'ALL' && item.riskLevel !== filterRisk) return false;
      if (filterStatus !== 'ALL' && item.auditStatus !== filterStatus) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = item.checkpointTitle.toLowerCase().includes(q);
        const matchDept = item.departmentName.toLowerCase().includes(q);
        const matchSop = item.sopReference.toLowerCase().includes(q);
        const matchGap = item.identifiedGapTitle?.toLowerCase().includes(q);
        if (!matchTitle && !matchDept && !matchSop && !matchGap) return false;
      }
      return true;
    });
  }, [scopedItems, selectedDeptFilter, filterRisk, filterStatus, searchQuery]);

  // Statistics
  const stats = useMemo(() => {
    const total = scopedItems.length;
    const tested = scopedItems.filter(i => i.auditStatus !== 'PENDING_TESTING').length;
    const gaps = scopedItems.filter(i => i.auditStatus === 'GAP_IDENTIFIED');
    const totalExposure = gaps.reduce((acc, curr) => acc + (curr.financialExposureINR || 0), 0);
    const criticalGaps = gaps.filter(i => i.riskLevel === 'CRITICAL').length;
    const highGaps = gaps.filter(i => i.riskLevel === 'HIGH').length;
    const coveragePercent = total > 0 ? Math.round((tested / total) * 100) : 0;
    return {
      total,
      tested,
      gapsCount: gaps.length,
      totalExposure,
      criticalGaps,
      highGaps,
      coveragePercent
    };
  }, [scopedItems]);

  // Open Fieldwork Form
  const handleOpenTestingModal = (item: DepartmentAuditScopeItem) => {
    setActiveItemForTesting(item);
    setTestFormTestedCount(item.recordsTestedCount || item.recommendedSampleSize);
    setTestFormExceptionsCount(item.exceptionsFoundCount || 0);
    setTestFormVouchers((item.sampleReferenceVouchers || []).join(', '));
    setTestFormGapTitle(item.identifiedGapTitle || '');
    setTestFormCondition(item.conditionDescription || '');
    setTestFormExposureINR(item.financialExposureINR || 0);
    setTestFormCause(item.rootCause5Whys?.[item.rootCause5Whys.length - 1] || '');
    setTestFormAction(item.suggestedCorrectiveAction || '');
    setTestFormOwner(item.remediationPlan?.actionOwner || '');
    setTestFormTargetDate(item.remediationPlan?.targetDate || '2026-11-30');
    setTestFormAuditorNotes(item.auditorNotes || '');
    setTestFormMgmtResponse(item.managementResponse || '');
  };

  // Save Fieldwork Result & Highlight Gap
  const handleSaveFieldwork = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItemForTesting) return;

    const isGap = testFormExceptionsCount > 0;
    const voucherList = testFormVouchers.split(',').map(s => s.trim()).filter(Boolean);

    const default5Whys = isGap ? [
      `Deviation noted: ${testFormExceptionsCount} non-compliances in ${testFormTestedCount} tested samples`,
      `Operational control failed to prevent or flag the non-conformance at inception`,
      `Supervisory sign-off was provided without independent cross-verification`,
      `Process owner relied on manual email confirmation instead of system-enforced gatekeeper rule`,
      `Root Cause: ${testFormCause || 'Absence of automated ERP validation rule & inadequate maker-checker segregation'}`
    ] : undefined;

    updateScopeItem(activeItemForTesting.id, {
      recordsTestedCount: testFormTestedCount,
      exceptionsFoundCount: testFormExceptionsCount,
      sampleReferenceVouchers: voucherList,
      auditStatus: isGap ? 'GAP_IDENTIFIED' : 'COMPLIANT',
      identifiedGapTitle: isGap ? (testFormGapTitle || `Deviation in ${activeItemForTesting.checkpointTitle}`) : undefined,
      conditionDescription: isGap ? (testFormCondition || `${testFormExceptionsCount} deviations detected against ${activeItemForTesting.sopReference}`) : undefined,
      financialExposureINR: isGap ? testFormExposureINR : 0,
      rootCause5Whys: isGap ? default5Whys : undefined,
      suggestedCorrectiveAction: isGap ? (testFormAction || 'Institute automated system control and enforce SOP mandate.') : undefined,
      remediationPlan: isGap ? {
        actionOwner: testFormOwner || 'Head of Department',
        actionOwnerEmail: 'hod@chandakgroup.com',
        targetDate: testFormTargetDate || '2026-11-30',
        priority: activeItemForTesting.riskLevel,
        milestones: [
          'Issue formal deviation memo to auditee team',
          'Configure mandatory validation check in ERP',
          'Submit closure verification certificate to Internal Audit'
        ]
      } : undefined,
      auditorNotes: testFormAuditorNotes,
      managementResponse: isGap ? (testFormMgmtResponse || 'Management concurs with the observation and committed to remedial implementation.') : 'Verified and found fully compliant.',
      managementStatus: isGap ? 'AGREED' : undefined,
      auditorSignOffDate: new Date().toISOString().slice(0, 10)
    });

    setActiveItemForTesting(null);
  };

  // Add Custom Checkpoint
  const handleAddCustomCheckpointSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const deptObj = allAvailableDepts.find(d => d.id === newCheckpointDeptId);
    addScopeItem({
      departmentId: newCheckpointDeptId,
      departmentName: deptObj?.name || 'Operations',
      itemNumber: scopedItems.length + 1,
      category: newCheckpointCategory,
      checkpointTitle: newCheckpointTitle,
      auditObjective: newCheckpointObjective,
      sopReference: newCheckpointSop,
      riskLevel: newCheckpointRisk,
      samplingMethodology: newCheckpointMethod,
      populationSize: Number(newCheckpointPop),
      recommendedSampleSize: Number(newCheckpointSample),
      testProcedure: newCheckpointProcedure,
      recordsTestedCount: 0,
      exceptionsFoundCount: 0,
      auditStatus: 'PENDING_TESTING',
      sampleReferenceVouchers: []
    });
    setShowAddCheckpointModal(false);
    setNewCheckpointTitle('');
    setNewCheckpointObjective('');
    setNewCheckpointProcedure('');
  };

  // Compile Draft Report
  const handleCompileDraftReport = () => {
    const gaps = scopedItems.filter(i => i.auditStatus === 'GAP_IDENTIFIED');
    const totalExposure = gaps.reduce((acc, curr) => acc + (curr.financialExposureINR || 0), 0);
    const testedCount = scopedItems.filter(i => i.auditStatus !== 'PENDING_TESTING').length;

    const deptSummaries = allAvailableDepts
      .filter(d => activeScopeDeptIds.includes(d.id))
      .map(d => {
        const itemsInDept = scopedItems.filter(i => i.departmentId === d.id);
        const testedInDept = itemsInDept.filter(i => i.auditStatus !== 'PENDING_TESTING').length;
        const gapsInDept = itemsInDept.filter(i => i.auditStatus === 'GAP_IDENTIFIED');
        const exposureInDept = gapsInDept.reduce((acc, g) => acc + (g.financialExposureINR || 0), 0);
        return {
          departmentId: d.id,
          departmentName: d.name,
          testedCount: testedInDept,
          gapsCount: gapsInDept.length,
          exposureINR: exposureInDept,
          status: (gapsInDept.length > 0 ? 'HIGH_RISK_GAPS' : 'CLEARED') as 'HIGH_RISK_GAPS' | 'CLEARED'
        };
      });

    const newOpinion = gaps.length > 10 ? 'UNSATISFACTORY' : gaps.length > 5 ? 'NEEDS_IMPROVEMENT' : 'SATISFACTORY';

    updateDraftReport({
      title: `${auditTitle} (${financialYear})`,
      status: 'DRAFT_UNDER_REVIEW',
      overallOpinion: newOpinion,
      totalCheckpointsAudited: testedCount,
      gapsIdentifiedCount: gaps.length,
      totalFinancialExposureINR: totalExposure,
      departmentSummaries: deptSummaries,
      generatedAt: new Date().toLocaleString('en-IN')
    });

    setActiveStage('DRAFT_REVIEW');
    addToast('Draft Report Compiled', `Compiled ${testedCount} tested checkpoints into draft audit report`, 'SUCCESS');
  };

  // Lead Auditor Review
  const handleLeadAuditorReview = () => {
    updateDraftReport({
      status: 'REVIEWED_PENDING_APPROVAL',
      overallOpinion: selectedExecutiveOpinion,
      reviewedByLead: `${currentUser.name} (${currentUser.title})`,
      reviewedDate: new Date().toISOString().slice(0, 10),
      leadAuditorComments: reviewComment
    });
    addToast('Draft Report Reviewed', 'Lead Auditor review recorded. Report is ready for final sign-off.', 'SUCCESS');
  };

  // Final Sign-Off & System Integration
  const handleExecuteFinalSignOff = () => {
    if (!canApproveReport) {
      addToast('Permission Denied', 'AUDIT_REPORT_APPROVE permission required to sign off.', 'ERROR');
      return;
    }
    finalizeAuditReport(signOffName);

    // Sync findings into system's findings list so FindingsManager & ReportStudio see them!
    const gaps = scopedItems.filter(i => i.auditStatus === 'GAP_IDENTIFIED' && i.identifiedGapTitle);
    gaps.forEach(gap => {
      createFinding({
        title: gap.identifiedGapTitle || gap.checkpointTitle,
        departmentId: gap.departmentId,
        riskRating: gap.riskLevel,
        criteria: gap.sopReference,
        condition: gap.conditionDescription || 'Observed deviation during substantive audit testing.',
        cause: gap.rootCause5Whys?.[gap.rootCause5Whys.length - 1] || 'Internal control bypass.',
        consequence: `Financial exposure of ${formatINR(gap.financialExposureINR)}; latent operational or regulatory risk.`,
        correctiveAction: gap.suggestedCorrectiveAction || 'Implement remediation plan.',
        financialExposureINR: gap.financialExposureINR || 0,
        actionOwnerName: gap.remediationPlan?.actionOwner || 'Head of Department',
        actionOwnerEmail: gap.remediationPlan?.actionOwnerEmail || 'hod@chandakgroup.com',
        targetClosureDate: gap.remediationPlan?.targetDate || '2026-11-30',
        findingStatus: 'FINALIZED'
      });
    });

    // Update global report data
    updateReportData({
      title: `${auditTitle} (${financialYear})`,
      overallOpinion: selectedExecutiveOpinion,
      isLockedFinal: true,
      signedByHead: signOffName,
      issuedDate: new Date().toISOString().slice(0, 10)
    });

    setIsSignOffModalOpen(false);
    setActiveStage('FINAL_REPORT');
    addToast('Final Report Released', 'Final audit report locked, sealed, and synced into Findings & CAPA trackers', 'SUCCESS');
  };

  // Export Dossier
  const handleDownloadDossier = () => {
    const gaps = scopedItems.filter(i => i.auditStatus === 'GAP_IDENTIFIED');
    const dossierText = `================================================================================
CHANDAK GROUP — ${auditTitle.toUpperCase()} (${financialYear})
================================================================================
Report Number: ${draftReport?.reportNumber || 'CAL/IAD/DRAFT'}
Status: ${draftReport?.status || 'NOT_COMPILED'}
Financial Year: ${financialYear}
Lead Auditor Reviewer: ${draftReport?.reviewedByLead || 'Not reviewed yet'}
Final Signatory: ${draftReport?.finalSignedBy || 'Pending sign-off'}
Cryptographic Seal: ${draftReport?.sha256Seal || 'PENDING'}
Date: ${draftReport?.finalSignedDate || new Date().toISOString().slice(0, 10)}

1. EXECUTIVE AUDIT OPINION
--------------------------------------------------------------------------------
Overall Opinion: ${draftReport?.overallOpinion || 'PENDING'}
Total Checkpoints Audited: ${stats.tested}
Total Identified Gaps: ${stats.gapsCount}
Total Quantified Financial Risk: ${formatINR(stats.totalExposure)}

2. SCOPE AREAS COVERAGE & CHECKLIST SUMMARY
--------------------------------------------------------------------------------
${allAvailableDepts
  .filter(d => activeScopeDeptIds.includes(d.id))
  .map(d => {
    const inDept = scopedItems.filter(i => i.departmentId === d.id);
    const gapsInDept = inDept.filter(i => i.auditStatus === 'GAP_IDENTIFIED');
    return `* ${d.name}: ${inDept.length} Checkpoints Tested | ${gapsInDept.length} Gaps Flagged`;
  })
  .join('\n')}

3. DETAILED 5-PART OBSERVATIONS & CORRECTIVE ACTION PLANS
--------------------------------------------------------------------------------
${gaps.map((g, idx) => `
[Observation #${idx + 1}] ${g.identifiedGapTitle}
- Area: ${g.departmentName}
- Criteria / SOP: ${g.sopReference}
- Risk Level: ${g.riskLevel}
- Condition: ${g.conditionDescription}
- Financial Exposure: ${formatINR(g.financialExposureINR)}
- Root Cause: ${g.rootCause5Whys?.[g.rootCause5Whys.length - 1] || 'Process exception'}
- Corrective Action: ${g.suggestedCorrectiveAction}
- Action Owner: ${g.remediationPlan?.actionOwner} (${g.remediationPlan?.actionOwnerEmail})
- Target Date: ${g.remediationPlan?.targetDate}
- Management Response: ${g.managementResponse}
--------------------------------------------------------------------------------
`).join('\n')}

================================================================================
CONFIDENTIAL — STRICTLY FOR BOARD AUDIT COMMITTEE ONLY
================================================================================`;

    const blob = new Blob([dossierText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CHANDAK_AUDIT_REPORT_${draftReport?.reportNumber || 'DRAFT'}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    addToast('Dossier Exported', 'Board dossier downloaded successfully', 'SUCCESS');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Dynamic 5-Stage Stepper Bar */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        gap: 12,
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-medium)',
        borderRadius: 'var(--radius-md)',
        padding: '12px'
      }}>
        <button
          onClick={() => setActiveStage('AREAS_SCOPE')}
          style={{
            padding: '12px 14px',
            borderRadius: 'var(--radius-sm)',
            border: activeStage === 'AREAS_SCOPE' ? '1px solid var(--accent-gold)' : '1px solid var(--border-subtle)',
            background: activeStage === 'AREAS_SCOPE' ? 'color-mix(in srgb, var(--accent-gold) 12%, transparent)' : 'var(--bg-canvas)',
            color: activeStage === 'AREAS_SCOPE' ? 'var(--accent-gold)' : 'var(--text-secondary)',
            textAlign: 'left',
            cursor: 'pointer'
          }}
        >
          <div style={{ fontSize: '0.65rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Step 1</div>
          <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)', marginTop: 2 }}>Scope Areas Selection</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{activeScopeDeptIds.length} Areas Selected</div>
        </button>

        <button
          onClick={() => setActiveStage('CHECKLIST_SAMPLING')}
          style={{
            padding: '12px 14px',
            borderRadius: 'var(--radius-sm)',
            border: activeStage === 'CHECKLIST_SAMPLING' ? '1px solid var(--accent-gold)' : '1px solid var(--border-subtle)',
            background: activeStage === 'CHECKLIST_SAMPLING' ? 'color-mix(in srgb, var(--accent-gold) 12%, transparent)' : 'var(--bg-canvas)',
            color: activeStage === 'CHECKLIST_SAMPLING' ? 'var(--accent-gold)' : 'var(--text-secondary)',
            textAlign: 'left',
            cursor: 'pointer'
          }}
        >
          <div style={{ fontSize: '0.65rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Step 2</div>
          <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)', marginTop: 2 }}>Checklists & Sample Sizes</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{scopedItems.length} Checkpoints Suggested</div>
        </button>

        <button
          onClick={() => setActiveStage('FIELDWORK_GAPS')}
          style={{
            padding: '12px 14px',
            borderRadius: 'var(--radius-sm)',
            border: activeStage === 'FIELDWORK_GAPS' ? '1px solid var(--risk-critical)' : '1px solid var(--border-subtle)',
            background: activeStage === 'FIELDWORK_GAPS' ? 'color-mix(in srgb, var(--risk-critical) 12%, transparent)' : 'var(--bg-canvas)',
            color: activeStage === 'FIELDWORK_GAPS' ? 'var(--risk-critical)' : 'var(--text-secondary)',
            textAlign: 'left',
            cursor: 'pointer'
          }}
        >
          <div style={{ fontSize: '0.65rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Step 3</div>
          <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)', marginTop: 2 }}>Fieldwork & Gap Engine</div>
          <div style={{ fontSize: '0.75rem', color: stats.gapsCount > 0 ? 'var(--risk-critical)' : 'var(--text-muted)' }}>
            {stats.gapsCount} Gaps ({formatINR(stats.totalExposure)})
          </div>
        </button>

        <button
          onClick={() => setActiveStage('DRAFT_REVIEW')}
          style={{
            padding: '12px 14px',
            borderRadius: 'var(--radius-sm)',
            border: activeStage === 'DRAFT_REVIEW' ? '1px solid #3b82f6' : '1px solid var(--border-subtle)',
            background: activeStage === 'DRAFT_REVIEW' ? 'color-mix(in srgb, var(--status-info) 12%, transparent)' : 'var(--bg-canvas)',
            color: activeStage === 'DRAFT_REVIEW' ? 'var(--status-info)' : 'var(--text-secondary)',
            textAlign: 'left',
            cursor: 'pointer'
          }}
        >
          <div style={{ fontSize: '0.65rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Step 4</div>
          <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)', marginTop: 2 }}>Draft Report & Review</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Lead Auditor Challenge</div>
        </button>

        <button
          onClick={() => setActiveStage('FINAL_REPORT')}
          style={{
            padding: '12px 14px',
            borderRadius: 'var(--radius-sm)',
            border: activeStage === 'FINAL_REPORT' ? '1px solid var(--status-pass)' : '1px solid var(--border-subtle)',
            background: activeStage === 'FINAL_REPORT' ? 'color-mix(in srgb, var(--status-pass) 12%, transparent)' : 'var(--bg-canvas)',
            color: activeStage === 'FINAL_REPORT' ? 'var(--status-pass)' : 'var(--text-secondary)',
            textAlign: 'left',
            cursor: 'pointer'
          }}
        >
          <div style={{ fontSize: '0.65rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Step 5</div>
          <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)', marginTop: 2 }}>Final Report & Release</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {draftReport?.status === 'FINAL_LOCKED'
              ? 'Sealed & Locked'
              : draftReport
                ? 'Pending Sign-Off'
                : 'Not compiled yet'}
          </div>
        </button>
      </div>

      {/* KPI Header Bar */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
        gap: 12
      }}>
        <div className="cal-card" style={{ padding: 14 }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Selected Scope Areas</div>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: 4 }}>
            {activeScopeDeptIds.length} <span style={{ fontSize: '0.8rem', fontWeight: 400, color: 'var(--text-muted)' }}>of {allAvailableDepts.length}</span>
          </div>
        </div>

        <div className="cal-card" style={{ padding: 14 }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Checkpoints in Scope</div>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: 4 }}>
            {stats.total}
          </div>
        </div>

        <div className="cal-card" style={{ padding: 14 }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Substantive Tested</div>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--status-pass)', marginTop: 4 }}>
            {stats.tested} <span style={{ fontSize: '0.8rem', fontWeight: 400 }}>({stats.coveragePercent}%)</span>
          </div>
        </div>

        <div className="cal-card" style={{ padding: 14 }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Highlighted Gaps</div>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--risk-critical)', marginTop: 4 }}>
            {stats.gapsCount} <span style={{ fontSize: '0.8rem', fontWeight: 400 }}>({stats.criticalGaps} Crit)</span>
          </div>
        </div>

        <div className="cal-card" style={{ padding: 14 }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Total Financial Exposure</div>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--accent-gold)', marginTop: 4 }}>
            {formatINR(stats.totalExposure)}
          </div>
        </div>

        <div className="cal-card" style={{ padding: 14 }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Report Opinion</div>
          <div style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: 6 }}>
            {draftReport?.overallOpinion || 'Not compiled'}
          </div>
        </div>
      </div>

      {/* ======================================================================= */}
      {/* STEP 1: DEFINE / SELECT SCOPE AREAS                                     */}
      {/* ======================================================================= */}
      {activeStage === 'AREAS_SCOPE' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="cal-card">
            <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
              <div>
                <h3 style={{ margin: 0, fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Layers size={18} color="var(--accent-gold)" /> Define Audit Scope Areas
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  Select multiple areas for your audit engagement. The system will dynamically suggest the checkpoints, test procedures, and statistical sample sizes.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  className="btn btn-secondary"
                  onClick={() => setActiveScopeDeptIds(allAvailableDepts.map(d => d.id))}
                  style={{ fontSize: '0.75rem' }}
                >
                  Select All 12 Areas (Preset Example)
                </button>
                <button
                  className="btn btn-secondary"
                  onClick={() => setActiveScopeDeptIds(allAvailableDepts.slice(0, 4).map(d => d.id))}
                  style={{ fontSize: '0.75rem' }}
                >
                  Core Areas ({Math.min(4, allAvailableDepts.length)})
                </button>
                <button
                  className="btn btn-secondary"
                  onClick={() => setActiveScopeDeptIds([])}
                  style={{ fontSize: '0.75rem' }}
                >
                  Clear Selection
                </button>
              </div>
            </div>

            {/* Scope Parameters */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginBottom: 20 }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Audit Title / Engagement Mandate</label>
                <input
                  type="text"
                  value={auditTitle}
                  onChange={e => setAuditTitle(e.target.value)}
                  className="form-input"
                  placeholder="e.g. FY 2026-27 Comprehensive Audit"
                />
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Financial Year / Audit Period</label>
                <input
                  type="text"
                  value={financialYear}
                  onChange={e => setFinancialYear(e.target.value)}
                  className="form-input"
                  placeholder="e.g. FY 2026-27"
                />
              </div>
            </div>

            {/* Department / Scope Area Toggle Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
              {allAvailableDepts.map(dept => {
                const isSelected = activeScopeDeptIds.includes(dept.id);
                const countInDept = scopeItems.filter(i => i.departmentId === dept.id).length;
                return (
                  <div
                    key={dept.id}
                    onClick={() => toggleScopeDept(dept.id)}
                    style={{
                      padding: 14,
                      borderRadius: 'var(--radius-sm)',
                      border: isSelected ? '1px solid var(--accent-gold)' : '1px solid var(--border-subtle)',
                      background: isSelected ? 'color-mix(in srgb, var(--accent-gold) 8%, transparent)' : 'var(--bg-canvas)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '0.875rem', fontWeight: 600, color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                        {dept.name}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 2 }}>
                        {countInDept} Suggested Checkpoints
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => {}} // handled by div click
                      style={{ cursor: 'pointer' }}
                    />
                  </div>
                );
              })}
            </div>

            {/* Bottom Proceed Button */}
            <div style={{ marginTop: 24, display: 'flex', justifyContent: 'flex-end' }}>
              <button
                className="btn btn-primary"
                onClick={() => setActiveStage('CHECKLIST_SAMPLING')}
                disabled={activeScopeDeptIds.length === 0}
                style={{ display: 'flex', alignItems: 'center', gap: 8 }}
              >
                <span>Generate Checklists & Sample Sizes ({scopedItems.length})</span>
                <ArrowRight size={16} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* STEP 2: SUGGESTED CHECKLISTS & STATISTICAL SAMPLE SIZES                */}
      {/* ======================================================================= */}
      {activeStage === 'CHECKLIST_SAMPLING' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Controls Bar */}
          <div className="cal-card" style={{ padding: 14, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>AREA:</span>
              <select
                value={selectedDeptFilter}
                onChange={e => setSelectedDeptFilter(e.target.value)}
                className="form-select"
                style={{ width: 'auto', padding: '6px 12px', fontSize: '0.8rem' }}
              >
                <option value="ALL">All Selected Areas ({activeScopeDeptIds.length})</option>
                {allAvailableDepts.filter(d => activeScopeDeptIds.includes(d.id)).map(d => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>

              <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>RISK:</span>
              <select
                value={filterRisk}
                onChange={e => setFilterRisk(e.target.value)}
                className="form-select"
                style={{ width: 'auto', padding: '6px 12px', fontSize: '0.8rem' }}
              >
                <option value="ALL">All Risks</option>
                <option value="CRITICAL">Critical</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </select>

              <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>STATUS:</span>
              <select
                value={filterStatus}
                onChange={e => setFilterStatus(e.target.value)}
                className="form-select"
                style={{ width: 'auto', padding: '6px 12px', fontSize: '0.8rem' }}
              >
                <option value="ALL">All Statuses</option>
                <option value="COMPLIANT">Compliant</option>
                <option value="GAP_IDENTIFIED">Gap Identified</option>
                <option value="PENDING_TESTING">Pending Testing</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Filter checklist..."
                  className="form-input"
                  style={{ paddingLeft: 30, fontSize: '0.8rem', width: 180 }}
                />
              </div>

              <button
                className="btn btn-secondary"
                onClick={() => setShowAddCheckpointModal(true)}
                style={{ fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: 6 }}
              >
                <Plus size={14} /> Add Checkpoint
              </button>

              <button
                className="btn btn-primary"
                onClick={() => setActiveStage('FIELDWORK_GAPS')}
                style={{ fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: 6 }}
              >
                <span>Enter Fieldwork Details</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>

          {/* Checklist Table */}
          <div className="cal-card cal-table-wrapper" style={{ padding: 0 }}>
            <table className="cal-table">
              <thead>
                <tr>
                  <th style={{ width: 45 }}>#</th>
                  <th>Area & Category</th>
                  <th>Checkpoint & Audit Objective</th>
                  <th>SOP / Benchmark</th>
                  <th>Risk Rating</th>
                  <th>Suggested Sample Size</th>
                  <th style={{ textAlign: 'right' }}>Fieldwork Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map(item => (
                  <tr key={item.id}>
                    <td style={{ fontWeight: 700, color: 'var(--text-muted)' }}>{item.itemNumber}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{item.departmentName}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--accent-gold)' }}>{item.category}</div>
                    </td>
                    <td style={{ maxWidth: 380 }}>
                      <div style={{ fontWeight: 600 }}>{item.checkpointTitle}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                        {item.auditObjective}
                      </div>
                      <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)', marginTop: 2, fontStyle: 'italic' }}>
                        Test: {item.testProcedure}
                      </div>
                    </td>
                    <td>
                      <span className="badge" style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border-medium)', fontFamily: 'monospace' }}>
                        {item.sopReference}
                      </span>
                    </td>
                    <td>
                      <RiskBadge rating={item.riskLevel} />
                    </td>
                    <td>
                      <div style={{ fontFamily: 'monospace', fontWeight: 700, color: 'var(--accent-gold)' }}>
                        {item.recommendedSampleSize} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>/ {item.populationSize} Pop.</span>
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                        {item.samplingMethodology.replace(/_/g, ' ')}
                      </div>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        className="btn btn-secondary"
                        onClick={() => handleOpenTestingModal(item)}
                        style={{ fontSize: '0.75rem', padding: '6px 12px' }}
                      >
                        <Edit3 size={13} style={{ marginRight: 4 }} />
                        {item.auditStatus === 'PENDING_TESTING' ? 'Input Details' : 'Update Test'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* STEP 3: FIELDWORK & DYNAMIC GAP / ISSUE ENGINE                          */}
      {/* ======================================================================= */}
      {activeStage === 'FIELDWORK_GAPS' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="cal-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertTriangle size={18} color="var(--risk-critical)" /> Substantive Fieldwork & Gap Highlighter
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Fieldwork details entered are dynamically evaluated: exceptions trigger 5-Part Findings, 5-Whys root cause, quantified INR risk, and remediation plans.
              </p>
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                className="btn btn-primary"
                onClick={handleCompileDraftReport}
                style={{ display: 'flex', alignItems: 'center', gap: 8 }}
              >
                <Sparkles size={15} />
                <span>Compile Draft Report</span>
              </button>
            </div>
          </div>

          {/* Gaps List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {scopedItems.filter(i => i.auditStatus === 'GAP_IDENTIFIED').map((gap, idx) => (
              <div
                key={gap.id}
                className="cal-card"
                style={{
                  borderLeft: '4px solid var(--risk-critical)',
                  background: 'var(--bg-surface)'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      <span className="badge" style={{ background: 'color-mix(in srgb, var(--risk-critical) 15%, transparent)', color: 'var(--risk-critical)', border: '1px solid color-mix(in srgb, var(--risk-critical) 30%, transparent)', fontWeight: 700 }}>
                        GAP #{idx + 1}
                      </span>
                      <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {gap.departmentName}
                      </span>
                      <RiskBadge rating={gap.riskLevel} />
                    </div>
                    <h4 style={{ margin: 0, fontSize: '1rem', color: 'var(--text-primary)' }}>
                      {gap.identifiedGapTitle || gap.checkpointTitle}
                    </h4>
                    <p style={{ margin: '4px 0 0', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      Criteria: {gap.sopReference} • Tested: {gap.recordsTestedCount} | Exceptions: {gap.exceptionsFoundCount}
                    </p>
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Financial Exposure</div>
                    <div style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--risk-critical)', fontFamily: 'monospace' }}>
                      {formatINR(gap.financialExposureINR)}
                    </div>
                    <button
                      className="btn btn-secondary"
                      onClick={() => handleOpenTestingModal(gap)}
                      style={{ fontSize: '0.75rem', padding: '4px 8px', marginTop: 6 }}
                    >
                      <Edit3 size={12} style={{ marginRight: 4 }} /> Edit Details
                    </button>
                  </div>
                </div>

                {/* 5-Part Observation Breakdown */}
                <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border-subtle)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12, fontSize: '0.8rem' }}>
                  <div style={{ background: 'var(--bg-canvas)', padding: 10, borderRadius: 'var(--radius-sm)' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-gold)' }}>
                      Condition Observed (Factual Deviation)
                    </div>
                    <div style={{ color: 'var(--text-primary)', marginTop: 4 }}>{gap.conditionDescription}</div>
                  </div>

                  <div style={{ background: 'var(--bg-canvas)', padding: 10, borderRadius: 'var(--radius-sm)' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--risk-critical)' }}>
                      Root Cause (5-Whys Diagnostic)
                    </div>
                    <div style={{ color: 'var(--text-primary)', marginTop: 4 }}>
                      {gap.rootCause5Whys?.[gap.rootCause5Whys.length - 1] || 'Internal control override.'}
                    </div>
                  </div>

                  <div style={{ background: 'var(--bg-canvas)', padding: 10, borderRadius: 'var(--radius-sm)' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--status-pass)' }}>
                      Suggested Corrective Action & Plan
                    </div>
                    <div style={{ color: 'var(--text-primary)', marginTop: 4 }}>{gap.suggestedCorrectiveAction}</div>
                    {gap.remediationPlan && (
                      <div style={{ marginTop: 6, fontSize: '0.725rem', color: 'var(--text-muted)' }}>
                        Owner: <strong>{gap.remediationPlan.actionOwner}</strong> | Target: <strong>{gap.remediationPlan.targetDate}</strong>
                      </div>
                    )}
                  </div>

                  <div style={{ background: 'var(--bg-canvas)', padding: 10, borderRadius: 'var(--radius-sm)' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--status-info)' }}>
                      Management Response & Status
                    </div>
                    <div style={{ color: 'var(--text-primary)', marginTop: 4, fontStyle: 'italic' }}>
                      "{gap.managementResponse || 'Concurred. Remedial plan initiated.'}"
                    </div>
                  </div>
                </div>
              </div>
            ))}

            {scopedItems.filter(i => i.auditStatus === 'GAP_IDENTIFIED').length === 0 && (
              <div className="cal-card" style={{ textAlign: 'center', padding: 36 }}>
                <CheckCircle2 size={36} color="var(--status-pass)" style={{ margin: '0 auto 12px' }} />
                <h4 style={{ margin: 0 }}>Zero Control Gaps Highlighted</h4>
                <p style={{ margin: '6px 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  All tested checkpoints are currently compliant. Input exceptions into Step 2 or 3 to test additional records.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* STEP 4: DRAFT AUDIT REPORT & SENIOR AUDITOR REVIEW                      */}
      {/* ======================================================================= */}
      {activeStage === 'DRAFT_REVIEW' && !draftReport && (
        <div className="cal-card p-8 text-center flex flex-col items-center gap-3">
          <Sparkles size={28} style={{ color: 'var(--accent-gold)' }} />
          <div style={{ fontSize: '0.95rem', fontWeight: 700 }}>No FY draft report compiled yet</div>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', maxWidth: 460, margin: 0 }}>
            Record your substantive audit checkpoints under Fieldwork &amp; Gaps, then compile the draft report.
          </p>
          <button className="btn btn-primary" onClick={handleCompileDraftReport}>
            Compile Draft Report
          </button>
        </div>
      )}

      {activeStage === 'DRAFT_REVIEW' && draftReport && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="cal-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <span className="badge badge-gold">{draftReport.reportNumber}</span>
                <span className="badge" style={{ background: 'color-mix(in srgb, var(--status-info) 15%, transparent)', color: 'var(--status-info)' }}>
                  Working Draft Review Mode
                </span>
              </div>
              <h3 style={{ margin: 0, fontSize: '1.25rem' }}>{draftReport.title}</h3>
              <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Compiled from {stats.tested} substantive tests • {stats.gapsCount} Gaps Identified • {formatINR(stats.totalExposure)} Total Risk
              </p>
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn btn-secondary" onClick={handleDownloadDossier}>
                <Download size={14} style={{ marginRight: 6 }} /> Export Text Dossier
              </button>
              <button
                className="btn btn-primary"
                onClick={() => setIsSignOffModalOpen(true)}
                style={{ background: 'var(--status-pass)', borderColor: 'var(--status-pass)' }}
              >
                <CheckCheck size={14} style={{ marginRight: 6 }} /> Final Sign-Off & Lock
              </button>
            </div>
          </div>

          {/* Senior Auditor Challenge Box */}
          <div className="cal-card" style={{ border: '1px solid color-mix(in srgb, var(--status-info) 30%, transparent)', background: 'color-mix(in srgb, var(--status-info) 5%, transparent)' }}>
            <h4 style={{ margin: '0 0 12px', fontSize: '0.95rem', color: 'var(--status-info)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <UserCheck size={16} /> Senior Auditor Review & Executive Opinion
            </h4>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Audit Assurance Opinion</label>
                <select
                  value={selectedExecutiveOpinion}
                  onChange={e => setSelectedExecutiveOpinion(e.target.value as any)}
                  className="form-select"
                >
                  <option value="SATISFACTORY">SATISFACTORY (Adequate Controls)</option>
                  <option value="NEEDS_IMPROVEMENT">NEEDS IMPROVEMENT (Material Control Exceptions)</option>
                  <option value="UNSATISFACTORY">UNSATISFACTORY (Pervasive Control Breakdown)</option>
                </select>
              </div>

              <div className="form-group" style={{ margin: 0, gridColumn: 'span 2' }}>
                <label className="form-label">Lead Auditor Review Commentary / Board Caveats</label>
                <input
                  type="text"
                  value={reviewComment}
                  onChange={e => setReviewComment(e.target.value)}
                  className="form-input"
                  placeholder="Enter substantive review challenge, scope limitations, or committee observations..."
                />
              </div>
            </div>

            <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={handleLeadAuditorReview} style={{ fontSize: '0.8rem' }}>
                <CheckCircle2 size={14} style={{ marginRight: 6 }} /> Save Auditor Review
              </button>
            </div>
          </div>

          {/* Area Summary Breakdown Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            {draftReport.departmentSummaries.map((ds, idx) => (
              <div key={idx} className="cal-card" style={{ padding: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{ds.departmentName}</div>
                  <span
                    className="badge"
                    style={{
                      background: ds.gapsCount > 0 ? 'color-mix(in srgb, var(--risk-critical) 15%, transparent)' : 'color-mix(in srgb, var(--status-pass) 15%, transparent)',
                      color: ds.gapsCount > 0 ? 'var(--risk-critical)' : 'var(--status-pass)',
                      fontSize: '0.65rem'
                    }}
                  >
                    {ds.gapsCount > 0 ? `${ds.gapsCount} Gaps` : 'Clean'}
                  </span>
                </div>
                <div style={{ marginTop: 8, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Tested: <strong>{ds.testedCount}</strong> • Exposure: <strong style={{ color: 'var(--risk-critical)' }}>{formatINR(ds.exposureINR)}</strong>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* STEP 5: FINAL REPORT & BOARD DOSSIER RELEASE                            */}
      {/* ======================================================================= */}
      {activeStage === 'FINAL_REPORT' && !draftReport && (
        <div className="cal-card p-8 text-center flex flex-col items-center gap-3">
          <Lock size={28} style={{ color: 'var(--text-muted)' }} />
          <div style={{ fontSize: '0.95rem', fontWeight: 700 }}>No final audit report issued yet</div>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', maxWidth: 460, margin: 0 }}>
            Compile a draft report and complete senior auditor review before issuing the final signed report.
          </p>
          <button className="btn btn-secondary" onClick={() => setActiveStage('FIELDWORK_GAPS')}>
            Go to Fieldwork &amp; Gaps
          </button>
        </div>
      )}

      {activeStage === 'FINAL_REPORT' && draftReport && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="cal-card" style={{ border: '1px solid color-mix(in srgb, var(--status-pass) 40%, transparent)', background: 'color-mix(in srgb, var(--status-pass) 6%, transparent)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                  <span className="badge" style={{ background: 'var(--status-pass)', color: 'var(--text-on-accent)', fontWeight: 700 }}>
                    <ShieldCheck size={12} style={{ marginRight: 4 }} /> OFFICIAL AUDIT REPORT (LOCKED)
                  </span>
                  <span style={{ fontSize: '0.75rem', fontFamily: 'monospace', color: 'var(--text-muted)' }}>
                    {draftReport.reportNumber}
                  </span>
                </div>
                <h3 style={{ margin: 0, fontSize: '1.4rem' }}>{draftReport.title}</h3>
                <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  Signed off by: <strong style={{ color: 'var(--accent-gold)' }}>{draftReport.finalSignedBy || 'Chief Audit Executive'}</strong> on {draftReport.finalSignedDate || 'Today'}
                </p>
                {draftReport.sha256Seal && (
                  <div style={{ marginTop: 8, fontSize: '0.725rem', fontFamily: 'monospace', color: 'var(--status-pass)' }}>
                    <Lock size={12} style={{ display: 'inline', marginRight: 4 }} />
                    Seal: {draftReport.sha256Seal}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: 10 }}>
                <button className="btn btn-secondary" onClick={() => window.print()}>
                  <Printer size={14} style={{ marginRight: 6 }} /> Print Report
                </button>
                <button className="btn btn-primary" onClick={handleDownloadDossier}>
                  <Download size={14} style={{ marginRight: 6 }} /> Export Board Dossier
                </button>
              </div>
            </div>
          </div>

          {/* Formal Audit Assurance Certificate Style Preview */}
          <div className="cal-card" style={{ padding: 32 }}>
            <div style={{ textAlign: 'center', paddingBottom: 24, borderBottom: '1px solid var(--border-medium)' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--accent-gold)' }}>
                Chandak Group • Directorate of Internal Audit & Risk Advisory
              </div>
              <h2 style={{ margin: '8px 0 4px', fontSize: '1.6rem', fontFamily: 'serif' }}>
                INDEPENDENT INTERNAL AUDIT ASSURANCE REPORT
              </h2>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                To the Chairman and Members of the Audit Committee of the Board of Directors
              </div>
            </div>

            <div style={{ margin: '20px 0', padding: 16, background: 'var(--bg-canvas)', borderRadius: 'var(--radius-sm)', textAlign: 'center' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Consolidated Internal Control Opinion</div>
              <div style={{ fontSize: '1.3rem', fontWeight: 700, color: 'var(--accent-gold)', marginTop: 4 }}>
                {draftReport.overallOpinion}
              </div>
              <p style={{ margin: '6px auto 0', maxWidth: 600, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Based on our testing of {stats.tested} checkpoints across {activeScopeDeptIds.length} scope areas, controls are operational with {stats.gapsCount} identified exceptions undergoing time-bound corrective action.
              </p>
            </div>

            {/* Findings Digest */}
            <h4 style={{ margin: '20px 0 10px', fontSize: '0.95rem' }}>Observations & Remediation Summary</h4>
            <div className="cal-table-wrapper">
              <table className="cal-table">
              <thead>
                <tr>
                  <th style={{ width: 40 }}>#</th>
                  <th>Area</th>
                  <th>Observation / Issue</th>
                  <th>Risk</th>
                  <th>Financial Exposure</th>
                  <th>Action Owner & Target</th>
                </tr>
              </thead>
              <tbody>
                {scopedItems.filter(i => i.auditStatus === 'GAP_IDENTIFIED').map((gap, gIdx) => (
                  <tr key={gap.id}>
                    <td style={{ fontWeight: 700 }}>{gIdx + 1}</td>
                    <td>{gap.departmentName}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{gap.identifiedGapTitle}</div>
                      <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>{gap.suggestedCorrectiveAction}</div>
                    </td>
                    <td><RiskBadge rating={gap.riskLevel} /></td>
                    <td style={{ fontFamily: 'monospace', fontWeight: 700, color: 'var(--risk-critical)' }}>
                      {formatINR(gap.financialExposureINR)}
                    </td>
                    <td>
                      <div>{gap.remediationPlan?.actionOwner}</div>
                      <div style={{ fontSize: '0.725rem', color: 'var(--accent-gold)' }}>{gap.remediationPlan?.targetDate}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* MODAL: INPUT FIELDWORK & GAP EVALUATION                                 */}
      {/* ======================================================================= */}
      {activeItemForTesting && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'color-mix(in srgb, var(--bg-app) 75%, transparent)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 100,
          padding: 20
        }}>
          <div className="cal-card" style={{ maxWidth: 700, width: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div>
                <span className="badge badge-gold">Item #{activeItemForTesting.itemNumber} • {activeItemForTesting.departmentName}</span>
                <h3 style={{ margin: '4px 0 0', fontSize: '1.1rem' }}>
                  Fieldwork Testing: {activeItemForTesting.checkpointTitle}
                </h3>
              </div>
              <button className="btn btn-secondary" onClick={() => setActiveItemForTesting(null)} style={{ padding: '4px 8px' }}>
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveFieldwork} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Context */}
              <div style={{ background: 'var(--bg-canvas)', padding: 12, borderRadius: 'var(--radius-sm)', fontSize: '0.8rem' }}>
                <div><strong>SOP Reference:</strong> {activeItemForTesting.sopReference} | <strong>Recommended Sample:</strong> {activeItemForTesting.recommendedSampleSize} / {activeItemForTesting.populationSize}</div>
                <div style={{ marginTop: 4 }}><strong>Audit Objective:</strong> {activeItemForTesting.auditObjective}</div>
              </div>

              {/* Records Tested & Exceptions */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Records / Vouchers Tested Count</label>
                  <input
                    type="number"
                    min={1}
                    value={testFormTestedCount}
                    onChange={e => setTestFormTestedCount(parseInt(e.target.value) || 0)}
                    className="form-input"
                    required
                  />
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Exceptions / Deviations Found</label>
                  <input
                    type="number"
                    min={0}
                    value={testFormExceptionsCount}
                    onChange={e => setTestFormExceptionsCount(parseInt(e.target.value) || 0)}
                    className="form-input"
                    style={{ borderColor: testFormExceptionsCount > 0 ? 'var(--risk-critical)' : undefined }}
                    required
                  />
                  <div style={{ fontSize: '0.725rem', color: testFormExceptionsCount > 0 ? 'var(--risk-critical)' : 'var(--status-pass)', marginTop: 2 }}>
                    {testFormExceptionsCount > 0 ? '⚠️ Gap will be highlighted with 5-Part Issue Formulation' : '✓ Compliant pass'}
                  </div>
                </div>
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Sample Vouchers / Reference Numbers (comma separated)</label>
                <input
                  type="text"
                  value={testFormVouchers}
                  onChange={e => setTestFormVouchers(e.target.value)}
                  placeholder="e.g. VOUCH-01, PO-9921, RMC-CH-2026"
                  className="form-input"
                />
              </div>

              {/* Gap Highlights (if exceptions > 0) */}
              {testFormExceptionsCount > 0 && (
                <div style={{ background: 'color-mix(in srgb, var(--risk-critical) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--risk-critical) 30%, transparent)', padding: 14, borderRadius: 'var(--radius-sm)', display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--risk-critical)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <AlertTriangle size={15} /> GAP IDENTIFIED — 5-PART ISSUE & CORRECTIVE ACTION
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label">Identified Gap / Finding Title</label>
                      <input
                        type="text"
                        value={testFormGapTitle}
                        onChange={e => setTestFormGapTitle(e.target.value)}
                        placeholder="e.g. Unauthorized Flat Price Concession"
                        className="form-input"
                        required
                      />
                    </div>

                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label">Quantified Financial Exposure (INR)</label>
                      <input
                        type="number"
                        min={0}
                        value={testFormExposureINR}
                        onChange={e => setTestFormExposureINR(parseFloat(e.target.value) || 0)}
                        className="form-input"
                      />
                      <div style={{ fontSize: '0.725rem', color: 'var(--accent-gold)', marginTop: 2 }}>{formatINR(testFormExposureINR)}</div>
                    </div>
                  </div>

                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label">Condition Description (Observed Fact)</label>
                    <textarea
                      rows={2}
                      value={testFormCondition}
                      onChange={e => setTestFormCondition(e.target.value)}
                      placeholder="Describe what occurred, who approved, and sample records impacted..."
                      className="form-input"
                      required
                    />
                  </div>

                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label">Root Cause (5-Whys Final Diagnosis)</label>
                    <input
                      type="text"
                      value={testFormCause}
                      onChange={e => setTestFormCause(e.target.value)}
                      placeholder="Why did this happen? (e.g. Absence of automated hard stop in ERP)"
                      className="form-input"
                    />
                  </div>

                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label">Suggested Corrective Action & Plan</label>
                    <textarea
                      rows={2}
                      value={testFormAction}
                      onChange={e => setTestFormAction(e.target.value)}
                      placeholder="Remediation steps to be taken..."
                      className="form-input"
                      required
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label">Action Owner</label>
                      <input
                        type="text"
                        value={testFormOwner}
                        onChange={e => setTestFormOwner(e.target.value)}
                        placeholder="e.g. Head of Procurement"
                        className="form-input"
                        required
                      />
                    </div>

                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label">Target Completion Date</label>
                      <input
                        type="date"
                        value={testFormTargetDate}
                        onChange={e => setTestFormTargetDate(e.target.value)}
                        className="form-input"
                        required
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Senior Auditor Notes & Verification Remarks</label>
                <textarea
                  rows={2}
                  value={testFormAuditorNotes}
                  onChange={e => setTestFormAuditorNotes(e.target.value)}
                  placeholder="Additional cross-referencing notes..."
                  className="form-input"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setActiveItemForTesting(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save Fieldwork & Evaluate Gap
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* MODAL: ADD CUSTOM CHECKPOINT                                            */}
      {/* ======================================================================= */}
      {showAddCheckpointModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'color-mix(in srgb, var(--bg-app) 75%, transparent)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 100,
          padding: 20
        }}>
          <div className="cal-card" style={{ maxWidth: 600, width: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem' }}>Add Custom Scope Checkpoint</h3>
              <button className="btn btn-secondary" onClick={() => setShowAddCheckpointModal(false)} style={{ padding: '4px 8px' }}>
                ✕
              </button>
            </div>

            <form onSubmit={handleAddCustomCheckpointSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Scope Area</label>
                  <select
                    value={newCheckpointDeptId}
                    onChange={e => setNewCheckpointDeptId(e.target.value)}
                    className="form-select"
                  >
                    {allAvailableDepts.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Category</label>
                  <input
                    type="text"
                    value={newCheckpointCategory}
                    onChange={e => setNewCheckpointCategory(e.target.value)}
                    className="form-input"
                    required
                  />
                </div>
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Checkpoint Title</label>
                <input
                  type="text"
                  value={newCheckpointTitle}
                  onChange={e => setNewCheckpointTitle(e.target.value)}
                  placeholder="e.g. Audit of Cashflow & Escrow Transfer Mandates"
                  className="form-input"
                  required
                />
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Audit Objective</label>
                <textarea
                  rows={2}
                  value={newCheckpointObjective}
                  onChange={e => setNewCheckpointObjective(e.target.value)}
                  placeholder="Objective of testing this point..."
                  className="form-input"
                  required
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">SOP / Regulation Ref</label>
                  <input
                    type="text"
                    value={newCheckpointSop}
                    onChange={e => setNewCheckpointSop(e.target.value)}
                    className="form-input"
                    required
                  />
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Inherent Risk Rating</label>
                  <select
                    value={newCheckpointRisk}
                    onChange={e => setNewCheckpointRisk(e.target.value as any)}
                    className="form-select"
                  >
                    <option value="CRITICAL">Critical</option>
                    <option value="HIGH">High</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="LOW">Low</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Methodology</label>
                  <select
                    value={newCheckpointMethod}
                    onChange={e => setNewCheckpointMethod(e.target.value as any)}
                    className="form-select"
                  >
                    <option value="ATTRIBUTE">Attribute</option>
                    <option value="HIGH_VALUE">High-Value</option>
                    <option value="MONETARY_UNIT">Monetary Unit</option>
                    <option value="RANDOM">Random</option>
                  </select>
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Population Size</label>
                  <input
                    type="number"
                    min={1}
                    value={newCheckpointPop}
                    onChange={e => setNewCheckpointPop(parseInt(e.target.value) || 1)}
                    className="form-input"
                  />
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Sample Size</label>
                  <input
                    type="number"
                    min={1}
                    value={newCheckpointSample}
                    onChange={e => setNewCheckpointSample(parseInt(e.target.value) || 1)}
                    className="form-input"
                  />
                </div>
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Specific Fieldwork Test Procedure</label>
                <textarea
                  rows={2}
                  value={newCheckpointProcedure}
                  onChange={e => setNewCheckpointProcedure(e.target.value)}
                  placeholder="Detail step-by-step verification method..."
                  className="form-input"
                  required
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowAddCheckpointModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Add Checkpoint to Scope
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* MODAL: FINAL REPORT SIGN-OFF & CRYPTOGRAPHIC SEAL                       */}
      {/* ======================================================================= */}
      {isSignOffModalOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'color-mix(in srgb, var(--bg-app) 75%, transparent)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 100,
          padding: 20
        }}>
          <div className="cal-card" style={{ maxWidth: 450, width: '100%' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--status-pass)', fontWeight: 700 }}>
                <ShieldCheck size={18} /> Executive Final Report Sign-Off
              </div>
              <button className="btn btn-secondary" onClick={() => setIsSignOffModalOpen(false)} style={{ padding: '4px 8px' }}>
                ✕
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                Finalizing this audit report generates an immutable cryptographic SHA-256 seal, releases the board document, and automatically synchronizes all gaps into the enterprise CAPA tracker.
              </p>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Authorized Signatory Name</label>
                <input
                  type="text"
                  value={signOffName}
                  onChange={e => setSignOffName(e.target.value)}
                  className="form-input"
                  required
                />
              </div>

              <div style={{ background: 'var(--bg-canvas)', padding: 12, borderRadius: 'var(--radius-sm)', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                <div>• Audited Checkpoints: <strong>{stats.tested}</strong></div>
                <div>• Identified Control Gaps: <strong style={{ color: 'var(--risk-critical)' }}>{stats.gapsCount}</strong></div>
                <div>• Quantified Exposure: <strong style={{ color: 'var(--accent-gold)' }}>{formatINR(stats.totalExposure)}</strong></div>
                <div>• Overall Opinion: <strong style={{ color: 'var(--status-pass)' }}>{selectedExecutiveOpinion}</strong></div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setIsSignOffModalOpen(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleExecuteFinalSignOff}
                  style={{ background: 'var(--status-pass)', borderColor: 'var(--status-pass)' }}
                >
                  <Lock size={14} style={{ marginRight: 6 }} /> Seal & Release Final Report
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
