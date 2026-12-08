import React, { useState } from 'react';
import { createClient } from '@/utils/supabase/client';
import { useAudit } from '../../context/AuditContext';
import { SOPDocument, SOPClause } from '../../types';
import { resolveAuditDepartmentId } from '../../utils/exportUtils';
import {
  extractSopClausesAction,
  confirmSopClauseParametersAction,
  runAutomativeSopAnalysisAction,
  type AutomativeRuleRunSummary,
} from '@/lib/actions/audit-auto';
import {
  BookOpen,
  Search,
  Upload,
  FileText,
  CheckCircle,
  Eye,
  Sliders,
  Sparkles,
  GitCompare,
  ArrowRight,
  ShieldCheck,
  Scan,
  Filter,
  Layers,
  ChevronRight,
  AlertTriangle,
  FileSpreadsheet,
  Cpu,
  Plus,
  Download
} from 'lucide-react';

export const SOPKnowledgeCenter: React.FC = () => {
  const { sops, setSops, departments, addSOP, updateSOP, refreshAuditData, setActiveTab, hasAuditPermission, addToast } = useAudit();
  const canManageSop = hasAuditPermission('AUDIT_SOP_MANAGE');
  const [selectedSopId, setSelectedSopId] = useState<string>(sops[0]?.id || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'CLAUSES' | 'DIFF' | 'OCR_BOUNDING'>('CLAUSES');
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showAddClauseModal, setShowAddClauseModal] = useState(false);
  const [filterMandatoryOnly, setFilterMandatoryOnly] = useState(false);
  const [selectedBoundingBox, setSelectedBoundingBox] = useState<number | null>(null);
  const [analyzingSop, setAnalyzingSop] = useState(false);
  const [automativeReport, setAutomativeReport] = useState<{
    sopId: string;
    sopCode: string;
    sopTitle: string;
    sopPeriod: string;
    aiProvider: 'ai' | 'deterministic';
    totalRulesExecuted: number;
    totalPopulation: number;
    totalExceptions: number;
    totalExposureInr: number;
    results: AutomativeRuleRunSummary[];
  } | null>(null);

  // New SOP Form state
  const getTodayIso = () => new Date().toISOString().substring(0, 10);
  const getOneYearLaterIso = (fromIso: string) => {
    const d = new Date(`${fromIso}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return '2028-12-31';
    d.setUTCFullYear(d.getUTCFullYear() + 1);
    return d.toISOString().substring(0, 10);
  };

  const [title, setTitle] = useState('');
  const [deptId, setDeptId] = useState(departments[0]?.id || '');
  const [version, setVersion] = useState('3.2');
  const [effectiveDate, setEffectiveDate] = useState<string>(getTodayIso);
  const [expiryDate, setExpiryDate] = useState<string>(() => getOneYearLaterIso(getTodayIso()));
  const [summary, setSummary] = useState('');
  const [owner, setOwner] = useState('');
  const [sopFile, setSopFile] = useState<File | null>(null);
  const [stagedSopUrl, setStagedSopUrl] = useState<string | null>(null);
  const [uploadingSop, setUploadingSop] = useState(false);

  // OCR Document Specific Form State
  const [ocrText, setOcrText] = useState('');
  const [ocrFileName, setOcrFileName] = useState('');
  const [ocrConfidence, setOcrConfidence] = useState(99.4);

  const handleLoadSampleOcr = (type: 'SALES' | 'RA_BILLS' | 'LAND') => {
    if (type === 'SALES') {
      setTitle('Real Estate Sales, Booking Agreements & Price Concessions SOP');
      setDeptId(resolveAuditDepartmentId(departments, 'sales', 'crm'));
      setVersion('3.4');
      setOwner('Suresh Mehta (Chief Sales Officer)');
      setOcrFileName('SOP_SALES_BOOKING_OCR_SCAN_2026.pdf');
      setSummary('Mandatory verification of Sales Tariff card, CSO DoA threshold limit (max 2% discount), 10% Earnest Money Deposit forfeiture on cancellation, and active MahaRERA broker license check prior to brokerage release.');
      setOcrText(`[OCR TRANSCRIPTION - SOURCE: SCAN_0842.PDF - CONFIDENCE: 99.4%]
CLAUSE 4.1.2: All residential booking contracts must strictly align with published Card Rate per sq.ft. Concessions up to 2.0% require Chief Sales Officer approval. Any concession > 2.0% requires Managing Director written approval.
CLAUSE 7.2.4: Channel partner brokerage invoices are releaseable only upon verification of active MahaRERA registration and customer agreement registration Index-II.
CLAUSE 7.3.1: In event of customer cancellation, 10% Earnest Money Deposit must be forfeited before token refund.`);
    } else if (type === 'RA_BILLS') {
      setTitle('Contractor RA Bill Verification, JMR Laser Measurement & Rebar Yield SOP');
      setDeptId(resolveAuditDepartmentId(departments, 'finance', 'account', 'acc'));
      setVersion('4.1');
      setOwner('Kavita Rao (GM - Accounts Payable)');
      setOcrFileName('SOP_CIV_RA_BILL_JMR_OCR_2026.pdf');
      setSummary('Standard 3-way matching between Work Order BOQ rates, Joint Measurement Records (JMR), and GFC drawings. Mandatory deduction of 5% Retention Money, 1% BOCW Cess, and verification of subcontractor PF/ESIC ECR challans.');
      setOcrText(`[OCR TRANSCRIPTION - SOURCE: SCAN_1192.PDF - CONFIDENCE: 98.9%]
CLAUSE 3.2.1: Prior to certification of Contractor RA Bill, site quantity surveyor must perform physical laser measurement and sign Joint Measurement Record (JMR).
CLAUSE 5.1.1: 5% of gross bill must be deducted as Retention Money until Defect Liability Period (DLP) completion.
CLAUSE 5.3.2: No contractor payment voucher may be disbursed without electronic challan receipts (ECR) for PF and ESIC.`);
    } else {
      setTitle('Land Due Diligence, 30-Year Title Search & JDA Entitlement SOP');
      setDeptId(resolveAuditDepartmentId(departments, 'legal', 'compliance', 'rera'));
      setVersion('2.8');
      setOwner('Adv. Manisha Trivedi (Legal Head)');
      setOcrFileName('SOP_LAND_DUE_DILIGENCE_OCR_2026.pdf');
      setSummary('Legal standards for land acquisition, 30-year title search by empanelled advocate, public notice objection handling, 7/12 extract mutation, and JDA carpet area entitlement reconciliation.');
      setOcrText(`[OCR TRANSCRIPTION - SOURCE: SCAN_0451.PDF - CONFIDENCE: 99.6%]
CLAUSE 2.1.1: Every land parcel acquisition requires a minimum 30-year Title Search Certificate from an empanelled High Court advocate.
CLAUSE 2.3.4: All public notices in English and Marathi newspapers must be vetted with a 14-day objection window.
CLAUSE 4.2.1: Landowner share entitlement units in Joint Development Agreements must be strictly reconciled against MCGM/MMRDA sanctioned plans.`);
    }
  };

  // New Clause Form state
  const [newClauseNumber, setNewClauseNumber] = useState('');
  const [newClauseTitle, setNewClauseTitle] = useState('');
  const [newClauseContent, setNewClauseContent] = useState('');
  const [newClauseMandatory, setNewClauseMandatory] = useState(true);
  const [newClauseDoa, setNewClauseDoa] = useState('');

  const activeSop = sops.find(s => s.id === selectedSopId) || sops[0];
  const activeDept = departments.find(d => d.id === activeSop?.departmentId);

  const filteredClauses = activeSop?.clauses.filter(c => {
    const matchesSearch = c.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.content.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.clauseNumber.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesMandatory = filterMandatoryOnly ? c.mandatoryRequirement : true;
    return matchesSearch && matchesMandatory;
  }) || [];

  const uploadSopFile = async (file: File) => {
    const signRes = await fetch('/api/audit/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'sign',
        bucket: 'sop-originals',
        fileName: file.name,
        fileSizeBytes: file.size,
        mimeType: file.type,
      }),
    });

    const rawText = await signRes.text();
    let signJson: any = null;
    try {
      signJson = rawText ? JSON.parse(rawText) : null;
    } catch {
      throw new Error(`Upload authorization failed (HTTP ${signRes.status})`);
    }

    if (!signRes.ok || !signJson?.success || !signJson?.token || !signJson?.storagePath) {
      throw new Error(signJson?.error || `Could not prepare SOP upload (HTTP ${signRes.status})`);
    }

    const supabase = createClient();
    const { error: storageError } = await supabase.storage
      .from('sop-originals')
      .uploadToSignedUrl(signJson.storagePath, signJson.token, file, {
        contentType: signJson.mimeType || file.type || undefined,
      });

    if (storageError) {
      throw new Error(storageError.message || 'Direct storage upload failed.');
    }

    return {
      viewUrl: String(signJson.viewUrl || ''),
      storagePath: String(signJson.storagePath || ''),
      fileSizeBytes: Number(signJson.fileSizeBytes || file.size),
      fileName: String(signJson.fileName || file.name),
    };
  };

  const handleRunAutomativeAnalysis = async (sopId: string) => {
    if (!canManageSop) {
      addToast('Permission Denied', 'AUDIT_SOP_MANAGE permission required.', 'ERROR');
      return;
    }
    setAnalyzingSop(true);
    try {
      const res = await runAutomativeSopAnalysisAction(sopId);
      if (!res.success || !res.results) {
        addToast('Automative Analysis Failed', res.error || 'Could not execute AI analysis on this SOP.', 'ERROR');
        return;
      }
      setAutomativeReport({
        sopId: res.sopId || sopId,
        sopCode: res.sopCode || 'SOP',
        sopTitle: res.sopTitle || '',
        sopPeriod: res.sopPeriod || '',
        aiProvider: res.aiProvider || 'deterministic',
        totalRulesExecuted: Number(res.totalRulesExecuted || 0),
        totalPopulation: Number(res.totalPopulation || 0),
        totalExceptions: Number(res.totalExceptions || 0),
        totalExposureInr: Number(res.totalExposureInr || 0),
        results: res.results,
      });
      await refreshAuditData();
      addToast(
        'Automative AI Analysis Complete',
        `${res.totalRulesExecuted} rules analyzed ${res.totalPopulation} records · ${res.totalExceptions} exceptions (₹${Number(res.totalExposureInr || 0).toLocaleString('en-IN')}).`,
        Number(res.totalExceptions || 0) > 0 ? 'WARNING' : 'SUCCESS'
      );
    } catch (err: any) {
      addToast('Automative Analysis Error', err?.message || 'Unexpected error during AI analysis.', 'ERROR');
    } finally {
      setAnalyzingSop(false);
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent, generatePlanImmediately: boolean = false) => {
    e.preventDefault();
    if (!canManageSop) {
      addToast('Permission Denied', 'AUDIT_SOP_MANAGE permission required.', 'ERROR');
      return;
    }
    if (!title.trim()) {
      addToast('Missing Title', 'Please enter the SOP document title.', 'ERROR');
      return;
    }
    if (!effectiveDate || !expiryDate) {
      addToast('Missing SOP Period', 'Please select both Start Date and End Date for this SOP.', 'ERROR');
      return;
    }
    if (expiryDate < effectiveDate) {
      addToast('Invalid SOP Period', 'End Date must be on or after the Start Date.', 'ERROR');
      return;
    }
    if (!summary.trim() && !ocrText.trim()) {
      addToast('Missing Summary', 'Please enter an executive policy summary or OCR text.', 'ERROR');
      return;
    }

    setUploadingSop(true);
    try {
      const resolvedDeptId = deptId || departments[0]?.id || '';
      const resolvedSummary = summary.trim() || ocrText.trim().slice(0, 280);

      let uploadedUrl = '';
      let uploadedStoragePath = '';
      let uploadedSize = sopFile?.size || 0;
      let resolvedFileName = ocrFileName || sopFile?.name || `${title.trim().replace(/\s+/g, '_')}_v${version}.pdf`;

      if (sopFile) {
        const uploaded = await uploadSopFile(sopFile);
        uploadedUrl = uploaded.viewUrl;
        uploadedStoragePath = uploaded.storagePath;
        uploadedSize = uploaded.fileSizeBytes;
        resolvedFileName = uploaded.fileName;
      }

      const extracted = await extractSopClausesAction({
        title: title.trim(),
        text: ocrText || resolvedSummary || title.trim(),
      });
      const generatedClauses: SOPClause[] = extracted.clauses.map((c, idx) => ({
        id: `CLS-${Date.now()}-${idx + 1}`,
        clauseNumber: c.clauseNumber,
        title: c.title,
        content: c.content,
        mandatoryRequirement: c.mandatoryRequirement,
        delegationOfAuthority: c.delegationOfAuthority,
        metadata: {
          parameters: c.proposedParameters || {},
          confirmed: false,
          sopVersion: version,
        },
      }));

      const savedDoc = await addSOP({
        code: `SOP-${Date.now().toString().slice(-4)}`,
        title: title.trim(),
        departmentId: resolvedDeptId,
        version,
        status: 'ACTIVE',
        effectiveDate,
        expiryDate,
        ownerName: owner || 'Department Head',
        approverName: 'Board of Directors / MD',
        fileName: resolvedFileName,
        fileUrl: uploadedUrl,
        storagePath: uploadedStoragePath,
        fileSizeBytes: uploadedSize,
        ocrProcessed: true,
        confidenceScore: ocrConfidence,
        tags: ['Operational SOP', 'Compliance', 'RERA Benchmark', 'OCR Ingested'],
        summary: resolvedSummary,
        lastRevisedBy: 'Internal Audit Leadership',
        clauses: generatedClauses
      });

      const resetStart = getTodayIso();
      setShowUploadModal(false);
      setTitle('');
      setEffectiveDate(resetStart);
      setExpiryDate(getOneYearLaterIso(resetStart));
      setSummary('');
      setOcrText('');
      setOcrFileName('');
      setSopFile(null);
      if (stagedSopUrl) {
        URL.revokeObjectURL(stagedSopUrl);
        setStagedSopUrl(null);
      }

      if (savedDoc?.id) {
        setSelectedSopId(savedDoc.id);
      }

      if (generatePlanImmediately && savedDoc?.id) {
        await handleRunAutomativeAnalysis(savedDoc.id);
      } else if (generatePlanImmediately) {
        setActiveTab('AI_PLANNER');
        addToast('SOP Saved', 'Forwarded to AI Audit Scoper.', 'INFO');
      } else {
        addToast('SOP Ingested', `${title.trim()} (${effectiveDate} → ${expiryDate}) saved to Supabase.`, 'SUCCESS');
      }
    } catch (err: any) {
      addToast('SOP File Upload Failed', err?.message || 'Failed uploading SOP document.', 'ERROR');
    } finally {
      setUploadingSop(false);
    }
  };

  const handleAddClauseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSop) return;
    const newClause: SOPClause = {
      id: `CLS-${Date.now()}`,
      clauseNumber: newClauseNumber || `Clause ${activeSop.clauses.length + 1}.0`,
      title: newClauseTitle,
      content: newClauseContent,
      mandatoryRequirement: newClauseMandatory,
      delegationOfAuthority: newClauseDoa || undefined
    };
    updateSOP(activeSop.id, {
      clauses: [...activeSop.clauses, newClause]
    });
    setShowAddClauseModal(false);
    setNewClauseNumber('');
    setNewClauseTitle('');
    setNewClauseContent('');
    setNewClauseDoa('');
  };

  // Mock OCR bounding boxes for visual inspection simulator
  const mockBoundingBoxes = [
    { id: 1, top: '14%', left: '10%', width: '80%', height: '10%', clause: 'Clause 4.1', title: 'Managing Director Approval Limits', confidence: 99.8, text: 'Any flat customer price discount exceeding 2.0% requires written approval of the Managing Director prior to CRM booking generation.' },
    { id: 2, top: '27%', left: '10%', width: '80%', height: '14%', clause: 'Clause 4.2', title: 'Payment Milestones & Architect Verification', confidence: 98.9, text: 'Demand letter issuance must strictly mirror certified completion certificates by independent structural engineer & architect under RERA guidelines.' },
    { id: 3, top: '44%', left: '10%', width: '80%', height: '12%', clause: 'Clause 4.3', title: 'Channel Partner Brokerage Clearance', confidence: 99.4, text: 'Brokerage commission is releaseable only upon receipt of minimum 20% flat value plus statutory taxes and verified customer agreement registration Index-II.' },
    { id: 4, top: '59%', left: '10%', width: '80%', height: '13%', clause: 'Clause 4.4', title: 'Dual Authentication & Maker-Checker Protocol', confidence: 99.1, text: 'CRM customer master record changes including payment schedule alteration must be initiated by Sales Admin and verified by VP Finance.' },
    { id: 5, top: '75%', left: '10%', width: '80%', height: '15%', clause: 'Clause 4.5', title: 'Audit Trail & Document Retention Standard', confidence: 97.9, text: 'All KYC documents, verified PAN copies, and stamped agreements shall be archived with immutable timestamping for a minimum tenure of 10 years.' }
  ];

  return (
    <div>
      {/* Header Banner */}
      <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-4 mb-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="badge badge-gold whitespace-nowrap">
              <BookOpen size={12} /> Retrieval-Augmented Generation (RAG) Corpus
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Optical Character Recognition (OCR) • Vector Embeddings (1536-dim) • Deterministic Citations
            </span>
          </div>
          <h2 style={{ fontSize: '1.75rem', margin: 0, fontWeight: 700, letterSpacing: '-0.02em' }}>
            SOP & Policy Knowledge Center
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: 4 }}>
            Enterprise library of authoritative Standard Operating Procedures, Delegation of Authority (DoA) matrices, and policy clauses
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManageSop && activeSop && (
            <button
              type="button"
              className="btn btn-primary min-h-11 sm:min-h-0"
              disabled={analyzingSop}
              onClick={() => handleRunAutomativeAnalysis(activeSop.id)}
              style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            >
              <Cpu size={16} />
              <span>{analyzingSop ? 'Running Automative Analysis...' : 'Run Automative AI Analysis'}</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-secondary min-h-11 sm:min-h-0"
            onClick={() => {
              setActiveTab('AI_PLANNER');
              addToast('AI Planner Ready', `Loaded ${activeSop?.title} into Audit Scoper`, 'INFO');
            }}
            style={{ display: 'flex', alignItems: 'center', gap: 6, borderColor: 'var(--accent-teal)' }}
          >
            <Sparkles size={16} color="var(--accent-teal)" />
            <span>Open AI Audit Scoper</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary min-h-11 sm:min-h-0"
            onClick={() => setActiveTab('AI_PLANNER')}
            style={{ display: 'flex', alignItems: 'center', gap: 6, borderColor: 'var(--accent-gold)' }}
          >
            <Layers size={16} color="var(--accent-gold)" />
            <span>User KRA & Scope</span>
          </button>

          {canManageSop && (
            <>
              <button type="button" className="btn btn-secondary min-h-11 sm:min-h-0" onClick={() => setShowAddClauseModal(true)}>
                <Plus size={16} /> Append Clause
              </button>
              
              <button type="button" className="btn btn-primary min-h-11 sm:min-h-0" onClick={() => setShowUploadModal(true)}>
                <Upload size={16} /> Ingest OCR SOP Document
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mode Switcher Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={`filter-pill ${viewMode === 'CLAUSES' ? 'active' : ''}`}
            onClick={() => setViewMode('CLAUSES')}
          >
            <FileText size={14} style={{ display: 'inline', marginRight: 6 }} />
            Authoritative Clauses ({activeSop?.clauses.length || 0})
          </button>
          <button
            type="button"
            className={`filter-pill ${viewMode === 'DIFF' ? 'active' : ''}`}
            onClick={() => setViewMode('DIFF')}
          >
            <GitCompare size={14} style={{ display: 'inline', marginRight: 6 }} />
            Side-by-Side Version Diff (v{activeSop?.version} vs v2.0)
          </button>
          <button
            type="button"
            className={`filter-pill ${viewMode === 'OCR_BOUNDING' ? 'active' : ''}`}
            onClick={() => setViewMode('OCR_BOUNDING')}
          >
            <Scan size={14} style={{ display: 'inline', marginRight: 6 }} />
            OCR Bounding-Box & Spatial Scanner
          </button>
        </div>

        <div className="flex items-center gap-3">
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.775rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={filterMandatoryOnly}
              onChange={e => setFilterMandatoryOnly(e.target.checked)}
              style={{ cursor: 'pointer', accentColor: 'var(--accent-gold)' }}
            />
            Show Mandatory Benchmarks Only
          </label>
        </div>
      </div>

      {/* Main Grid: Left SOP Document List & Right Active Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-6">
        {/* Left: Approved SOP Master Documents List */}
        <div className="cal-card" style={{ padding: 14, height: 'fit-content' }}>
          <div style={{ fontSize: '0.775rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 12, padding: '0 6px', letterSpacing: '0.05em' }}>
            Active SOP Documents ({sops.length})
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {sops.map(doc => {
              const isSelected = doc.id === activeSop?.id;
              const dept = departments.find(d => d.id === doc.departmentId);
              return (
                <div
                  key={doc.id}
                  onClick={() => setSelectedSopId(doc.id)}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-sm)',
                    background: isSelected ? 'var(--accent-gold-subtle)' : 'var(--bg-surface-elevated)',
                    border: isSelected ? '1px solid var(--accent-gold)' : '1px solid var(--border-subtle)',
                    cursor: 'pointer',
                    transition: 'all var(--transition-fast)'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.675rem', color: 'var(--accent-gold)', fontWeight: 700 }}>
                      v{doc.version}
                    </span>
                    <span style={{ fontSize: '0.675rem', color: 'var(--accent-teal)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                      <Cpu size={10} /> OCR {doc.confidenceScore}%
                    </span>
                  </div>
                  <div style={{ fontWeight: 600, fontSize: '0.825rem', color: 'var(--text-primary)', lineHeight: 1.3 }}>
                    {doc.title}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 4 }}>
                    {dept?.name} • Period: {doc.effectiveDate || '—'} → {doc.expiryDate || '—'}
                  </div>
                  <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                    {doc.tags.map(t => (
                      <span key={t} style={{ fontSize: '0.625rem', padding: '1px 6px', borderRadius: 3, background: 'color-mix(in srgb, var(--text-primary) 5%, transparent)', color: 'var(--text-secondary)' }}>
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Active Document Viewer based on viewMode */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {activeSop && (
            <>
              {/* Document Metadata Header */}
              <div className="cal-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <span className="badge badge-pass">AUTHORIZED PRODUCTION POLICY</span>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--accent-gold)', fontWeight: 700 }}>
                        {activeSop.code}
                      </span>
                    </div>
                    <h3 style={{ fontSize: '1.25rem', margin: 0, fontWeight: 700 }}>{activeSop.title}</h3>
                    <div style={{ fontSize: '0.775rem', color: 'var(--text-secondary)', marginTop: 4, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
                      <span>
                        Process Owner: <strong>{activeSop.ownerName}</strong> • Signatory: <strong>{activeSop.approverName}</strong> • Period:{' '}
                        <strong>{activeSop.effectiveDate || '—'} → {activeSop.expiryDate || '—'}</strong> • File:{' '}
                        <strong>{activeSop.fileName}</strong>
                      </span>
                      {(activeSop.fileUrl || activeSop.storagePath) && (
                        <>
                          <a
                            href={activeSop.fileUrl || `/api/audit/upload?bucket=sop-originals&path=${encodeURIComponent(activeSop.storagePath || '')}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-secondary btn-sm"
                          >
                            <Eye size={13} /> View Document
                          </a>
                          <a
                            href={`${activeSop.fileUrl || `/api/audit/upload?bucket=sop-originals&path=${encodeURIComponent(activeSop.storagePath || '')}`}&download=${encodeURIComponent(activeSop.fileName || 'sop-document')}`}
                            className="btn btn-secondary btn-sm"
                          >
                            <Download size={13} /> Download
                          </a>
                        </>
                      )}
                    </div>
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Semantic Clauses</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--accent-gold)' }}>
                      {activeSop.clauses.length}
                    </div>
                  </div>
                </div>

                <p style={{ fontSize: '0.825rem', color: 'var(--text-primary)', lineHeight: 1.5, background: 'var(--bg-surface-elevated)', padding: 12, borderRadius: 'var(--radius-sm)', margin: 0 }}>
                  {activeSop.summary}
                </p>
              </div>

              {automativeReport && automativeReport.sopId === activeSop.id && (
                <div className="cal-card" style={{ borderColor: 'var(--accent-teal)' }}>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div>
                      <span className="badge badge-pass" style={{ marginRight: 8 }}>
                        AUTOMATIVE AI ANALYSIS ({automativeReport.aiProvider.toUpperCase()})
                      </span>
                      <strong style={{ fontSize: '0.95rem' }}>{automativeReport.sopCode}</strong>
                      <span style={{ marginLeft: 8, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        Zero manual parameters · Period {automativeReport.sopPeriod}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setActiveTab('FINDINGS_MANAGER')}>
                        View Findings
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setActiveTab('CONTINUOUS_ANALYTICS')}>
                        View Analytics
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setActiveTab('PROCESS_CONTROL_LIBRARY')}>
                        Inspect Controls
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
                    <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface-elevated)' }}>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>AI Rules Executed</div>
                      <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>{automativeReport.totalRulesExecuted}</div>
                    </div>
                    <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface-elevated)' }}>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Records Screened</div>
                      <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>{automativeReport.totalPopulation.toLocaleString('en-IN')}</div>
                    </div>
                    <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface-elevated)' }}>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Exceptions Flagged</div>
                      <div style={{ fontSize: '1.25rem', fontWeight: 700, color: automativeReport.totalExceptions > 0 ? 'var(--risk-high)' : 'var(--status-pass)' }}>
                        {automativeReport.totalExceptions.toLocaleString('en-IN')}
                      </div>
                    </div>
                    <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface-elevated)' }}>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Quantified Exposure</div>
                      <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>₹{automativeReport.totalExposureInr.toLocaleString('en-IN')}</div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {automativeReport.results.map((r) => (
                      <div
                        key={r.ruleKey}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--bg-surface-elevated)',
                          border: '1px solid var(--border-subtle)',
                          display: 'flex',
                          flexWrap: 'wrap',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <div style={{ minWidth: 220, flex: 1 }}>
                          <div style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                            {r.ruleKey} · <span style={{ color: 'var(--accent-gold)' }}>{r.clauseNumber}</span>
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{r.rationale}</div>
                          {r.error && (
                            <div style={{ fontSize: '0.72rem', color: 'var(--risk-critical-text)', marginTop: 2 }}>{r.error}</div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            {r.exceptionCount}/{r.populationCount} failed · ₹{r.exceptionAmountInr.toLocaleString('en-IN')}
                          </span>
                          <span className={`badge ${r.status === 'PASS' ? 'badge-pass' : 'badge-fail'}`}>
                            {r.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* VIEW MODE 1: CLAUSES LIST & SEMANTIC SEARCH */}
              {viewMode === 'CLAUSES' && (
                <div className="cal-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      background: 'var(--bg-surface-elevated)',
                      border: '1px solid var(--border-medium)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '6px 12px',
                      width: 360
                    }}>
                      <Search size={16} color="var(--text-muted)" />
                      <input
                        type="text"
                        placeholder="Search clauses by keyword, DoA limit, or number..."
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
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

                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      Displaying <strong>{filteredClauses.length}</strong> authoritative parsed clauses
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    {filteredClauses.map(clause => (
                      <div
                        key={clause.id}
                        style={{
                          padding: '16px 18px',
                          background: 'var(--bg-surface-elevated)',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-sm)',
                          borderLeft: clause.mandatoryRequirement ? '4px solid var(--accent-gold)' : '4px solid var(--border-medium)'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                          <span style={{
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.8rem',
                            fontWeight: 700,
                            color: 'var(--accent-gold)'
                          }}>
                            {clause.clauseNumber}
                          </span>
                          {clause.mandatoryRequirement && (
                            <span className="badge badge-critical" style={{ fontSize: '0.65rem' }}>
                              MANDATORY AUDIT BENCHMARK
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>
                          {clause.title}
                        </div>
                        <p style={{ fontSize: '0.825rem', color: 'var(--text-secondary)', lineHeight: 1.6, margin: 0 }}>
                          "{clause.content}"
                        </p>
                        {clause.delegationOfAuthority && (
                          <div style={{
                            marginTop: 10,
                            padding: '6px 10px',
                            background: 'color-mix(in srgb, var(--accent-gold) 8%, transparent)',
                            borderRadius: 4,
                            fontSize: '0.75rem',
                            color: 'var(--accent-gold)',
                            fontWeight: 600,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6
                          }}>
                            <ShieldCheck size={14} /> Delegation of Authority (DoA) Threshold: {clause.delegationOfAuthority}
                          </div>
                        )}
                        <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            {clause.metadata?.parameters && Object.keys(clause.metadata.parameters).length > 0 ? (
                              <span>
                                Rule Params: <code>{JSON.stringify(clause.metadata.parameters)}</code>
                              </span>
                            ) : (
                              <span>No numeric rule parameters attached</span>
                            )}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            {clause.metadata?.confirmed ? (
                              <span className="badge badge-pass" style={{ fontSize: '0.68rem' }}>
                                Confirmed ({clause.metadata.sopVersion || activeSop.version})
                              </span>
                            ) : canManageSop && !clause.id.startsWith('CLS-') ? (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={async () => {
                                  const res = await confirmSopClauseParametersAction(clause.id, clause.metadata?.parameters || {});
                                  if (!res.success) {
                                    addToast('Confirmation Failed', res.error || 'Could not confirm clause parameters.', 'ERROR');
                                    return;
                                  }
                                  setSops((prev) =>
                                    prev.map((s) =>
                                      s.id !== activeSop.id
                                        ? s
                                        : {
                                            ...s,
                                            clauses: s.clauses.map((cl) =>
                                              cl.id === clause.id ? { ...cl, metadata: res.metadata } : cl
                                            ),
                                          }
                                    )
                                  );
                                  addToast('Parameters Confirmed', `${clause.clauseNumber} parameters locked for automated tests.`, 'SUCCESS');
                                }}
                              >
                                <CheckCircle size={12} /> Confirm Parameters
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* VIEW MODE 2: SIDE-BY-SIDE VERSION DIFF */}
              {viewMode === 'DIFF' && (
                <div className="cal-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                    <div>
                      <h4 style={{ margin: 0, fontSize: '1rem', color: 'var(--accent-gold)', display: 'flex', alignItems: 'center', gap: 8 }}>
                        <GitCompare size={18} /> Side-by-Side Version Diff Comparison
                      </h4>
                      <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        Comparing Active Version (v{activeSop.version}) against Previous Baseline (v2.0)
                      </p>
                    </div>
                    <span className="badge badge-gold">Audited Policy Revision</span>
                  </div>

                  {/* Diff Columns */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                    {/* Left: Previous Baseline v2.0 */}
                    <div style={{
                      background: 'var(--bg-surface-elevated)',
                      border: '1px solid var(--border-medium)',
                      borderRadius: 'var(--radius-sm)',
                      padding: 16
                    }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 12, paddingBottom: 6, borderBottom: '1px solid var(--border-subtle)' }}>
                        BASELINE VERSION 2.0 (DEPRECATED)
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                        <div style={{
                          padding: 12,
                          background: 'color-mix(in srgb, var(--risk-critical) 8%, transparent)',
                          borderLeft: '3px solid var(--risk-critical)',
                          borderRadius: 4,
                          fontSize: '0.8rem'
                        }}>
                          <div style={{ fontWeight: 600, color: 'var(--risk-critical)', marginBottom: 4 }}>
                            [Clause 3.4 - DELETED] Verbal Discount Pre-Approval
                          </div>
                          <p style={{ color: 'var(--text-secondary)', margin: 0, textDecoration: 'line-through' }}>
                            "Oral confirmation from the Sales Director is sufficient for early-bird customer price concession up to 4.0% during launch events."
                          </p>
                        </div>

                        <div style={{
                          padding: 12,
                          background: 'color-mix(in srgb, var(--risk-medium) 8%, transparent)',
                          borderLeft: '3px solid var(--risk-medium)',
                          borderRadius: 4,
                          fontSize: '0.8rem'
                        }}>
                          <div style={{ fontWeight: 600, color: 'var(--risk-medium)', marginBottom: 4 }}>
                            [Clause 4.1 - MODIFIED] Brokerage Commission Payout
                          </div>
                          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                            "Brokerage invoices may be cleared upon receipt of 10% customer booking deposit."
                          </p>
                        </div>

                        <div style={{
                          padding: 12,
                          background: 'color-mix(in srgb, var(--text-primary) 2%, transparent)',
                          borderLeft: '3px solid var(--border-medium)',
                          borderRadius: 4,
                          fontSize: '0.8rem'
                        }}>
                          <div style={{ fontWeight: 600, color: 'var(--text-muted)', marginBottom: 4 }}>
                            [Clause 1.1 - UNCHANGED] Customer KYC Verification
                          </div>
                          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                            "Valid PAN and Aadhaar copies are mandatory before issuance of allotment letters."
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Right: Active Version v3.2 */}
                    <div style={{
                      background: 'var(--bg-surface-elevated)',
                      border: '1px solid var(--border-medium)',
                      borderRadius: 'var(--radius-sm)',
                      padding: 16
                    }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-gold)', textTransform: 'uppercase', marginBottom: 12, paddingBottom: 6, borderBottom: '1px solid var(--border-subtle)' }}>
                        CURRENT ACTIVE VERSION {activeSop.version} (ENFORCED)
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                        <div style={{
                          padding: 12,
                          background: 'color-mix(in srgb, var(--status-pass) 8%, transparent)',
                          borderLeft: '3px solid var(--status-pass)',
                          borderRadius: 4,
                          fontSize: '0.8rem'
                        }}>
                          <div style={{ fontWeight: 600, color: 'var(--status-pass)', marginBottom: 4 }}>
                            [Clause 4.1.2 - ADDED] Hard-Stop MD Discount Threshold
                          </div>
                          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                            "Strict hard-stop: Any price concession exceeding 2.0% requires signed approval from the Managing Director prior to CRM booking generation."
                          </p>
                        </div>

                        <div style={{
                          padding: 12,
                          background: 'color-mix(in srgb, var(--accent-teal) 8%, transparent)',
                          borderLeft: '3px solid var(--accent-teal)',
                          borderRadius: 4,
                          fontSize: '0.8rem'
                        }}>
                          <div style={{ fontWeight: 600, color: 'var(--accent-teal)', marginBottom: 4 }}>
                            [Clause 4.1 - STRENGTHENED] Dual Condition Brokerage Release
                          </div>
                          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                            "Brokerage invoice release is strictly conditioned on: (1) Minimum 20% receipt of flat consideration, and (2) verified registered Index-II document."
                          </p>
                        </div>

                        <div style={{
                          padding: 12,
                          background: 'color-mix(in srgb, var(--text-primary) 2%, transparent)',
                          borderLeft: '3px solid var(--border-medium)',
                          borderRadius: 4,
                          fontSize: '0.8rem'
                        }}>
                          <div style={{ fontWeight: 600, color: 'var(--text-muted)', marginBottom: 4 }}>
                            [Clause 1.1 - UNCHANGED] Customer KYC Verification
                          </div>
                          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                            "Valid PAN and Aadhaar copies are mandatory before issuance of allotment letters."
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* VIEW MODE 3: OCR BOUNDING-BOX & SPATIAL SCANNER */}
              {viewMode === 'OCR_BOUNDING' && (
                <div className="cal-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                    <div>
                      <h4 style={{ margin: 0, fontSize: '1rem', color: 'var(--accent-gold)', display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Scan size={18} /> Optical Spatial Clause Vectorizer & OCR Inspector
                      </h4>
                      <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        Interactive bounding boxes over scanned Chandak SOP document page 4 (99.4% confidence)
                      </p>
                    </div>
                    <span className="badge badge-teal">Tesseract / LayoutLM Engine</span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 20 }}>
                    {/* Simulated Document Canvas with Bounding Boxes */}
                    <div style={{
                      position: 'relative',
                      background: 'var(--bg-surface-elevated)',
                      border: '1px solid var(--border-medium)',
                      borderRadius: 'var(--radius-md)',
                      minHeight: 520,
                      padding: 24,
                      fontFamily: 'serif',
                      color: 'var(--text-primary)',
                      boxShadow: 'inset 0 0 20px color-mix(in srgb, var(--bg-app) 50%, transparent)'
                    }}>
                      <div style={{
                        textAlign: 'center',
                        borderBottom: '2px solid color-mix(in srgb, var(--accent-gold) 40%, transparent)',
                        paddingBottom: 12,
                        marginBottom: 16
                      }}>
                        <div style={{ fontSize: '0.9rem', fontWeight: 700, letterSpacing: '0.1em', color: 'var(--accent-gold)' }}>
                          CHANDAK REALTORS PRIVATE LIMITED
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          Standard Operating Procedure: Sales, Pricing & Collections • Section IV
                        </div>
                      </div>

                      {/* Interactive Bounding Boxes Overlay */}
                      {mockBoundingBoxes.map(box => {
                        const isHovered = selectedBoundingBox === box.id;
                        return (
                          <div
                            key={box.id}
                            onClick={() => setSelectedBoundingBox(box.id)}
                            style={{
                              position: 'relative',
                              marginBottom: 18,
                              padding: '10px 12px',
                              borderRadius: 4,
                              background: isHovered ? 'color-mix(in srgb, var(--accent-gold) 15%, transparent)' : 'color-mix(in srgb, var(--accent-teal) 8%, transparent)',
                              border: isHovered ? '2px solid var(--accent-gold)' : '1px dashed color-mix(in srgb, var(--accent-teal) 50%, transparent)',
                              cursor: 'pointer',
                              transition: 'all var(--transition-fast)'
                            }}
                          >
                            <div style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              marginBottom: 4,
                              fontFamily: 'sans-serif'
                            }}>
                              <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--accent-gold)' }}>
                                {box.clause}: {box.title}
                              </span>
                              <span style={{ fontSize: '0.65rem', color: 'var(--accent-teal)', fontFamily: 'var(--font-mono)' }}>
                                OCR {box.confidence}%
                              </span>
                            </div>
                            <div style={{ fontSize: '0.8rem', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                              {box.text}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Right: Selected Bounding Box Metadata & RAG Vector Info */}
                    <div style={{
                      background: 'var(--bg-surface-elevated)',
                      border: '1px solid var(--border-medium)',
                      borderRadius: 'var(--radius-md)',
                      padding: 20,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 16
                    }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                        Vector & Spatial Clause Inspector
                      </div>

                      {selectedBoundingBox ? (() => {
                        const box = mockBoundingBoxes.find(b => b.id === selectedBoundingBox)!;
                        return (
                          <>
                            <div>
                              <span className="badge badge-gold" style={{ marginBottom: 6 }}>
                                {box.clause}
                              </span>
                              <h4 style={{ margin: '4px 0', fontSize: '1.05rem', color: 'var(--text-primary)' }}>
                                {box.title}
                              </h4>
                              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 8, lineHeight: 1.5 }}>
                                "{box.text}"
                              </p>
                            </div>

                            <div style={{ background: 'var(--bg-surface)', padding: 12, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
                              <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginBottom: 4 }}>
                                SPATIAL COORDINATES (Normalized Bounding Box)
                              </div>
                              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--accent-gold)' }}>
                                Top: {box.top} • Left: {box.left} • Width: {box.width} • Height: {box.height}
                              </div>
                            </div>

                            <div style={{ background: 'var(--bg-surface)', padding: 12, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
                              <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginBottom: 4 }}>
                                RAG VECTOR CHUNK ID & EMBEDDING
                              </div>
                              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--accent-teal)' }}>
                                chunk_sop_sales_p4_c{box.id} • 1536 floats (Cosine Similarity 0.941)
                              </div>
                            </div>

                            <div style={{ background: 'color-mix(in srgb, var(--status-pass) 8%, transparent)', padding: 12, borderRadius: 'var(--radius-sm)', border: '1px solid var(--status-pass)' }}>
                              <div style={{ fontSize: '0.7rem', color: 'var(--status-pass)', fontWeight: 700, marginBottom: 2 }}>
                                ✓ DETERMINISTIC AUDIT CITATION LINKED
                              </div>
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                Automatically injected as benchmark rule into Audit Testing Engine & 5-Part Finding criteria.
                              </div>
                            </div>
                          </>
                        );
                      })() : (
                        <div style={{ textAlign: 'center', padding: '40px 10px', color: 'var(--text-muted)' }}>
                          <Scan size={36} color="var(--accent-gold)" style={{ margin: '0 auto 12px', opacity: 0.6 }} />
                          <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>Click any clause paragraph on the left document</div>
                          <div style={{ fontSize: '0.75rem', marginTop: 4 }}>To inspect its spatial OCR coordinates, semantic vector, and DoA mapping</div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Ingest New SOP Modal */}
      {showUploadModal && (
        <div className="modal-backdrop" onClick={() => setShowUploadModal(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Ingest Standard Operating Procedure (SOP)</h3>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Upload enterprise policy document for automated OCR, semantic parsing & RAG indexing
                </p>
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => setShowUploadModal(false)}>✕</button>
            </div>

            <form onSubmit={e => handleUploadSubmit(e, false)} style={{ padding: '20px 24px' }}>
              <div className="form-group">
                <label className="form-label">SOP Document Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Legal Title Search, Development Agreements & Land Due Diligence"
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  className="form-input"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="form-group">
                  <label className="form-label">Enterprise Department</label>
                  <select
                    value={deptId}
                    onChange={e => setDeptId(e.target.value)}
                    className="form-select"
                  >
                    {departments.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Version Number</label>
                  <input
                    type="text"
                    required
                    value={version}
                    onChange={e => setVersion(e.target.value)}
                    className="form-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="form-group">
                  <label className="form-label">SOP Period Start Date *</label>
                  <input
                    type="date"
                    required
                    value={effectiveDate}
                    onChange={e => {
                      const val = e.target.value;
                      setEffectiveDate(val);
                      if (val && expiryDate && expiryDate < val) {
                        setExpiryDate(getOneYearLaterIso(val));
                      }
                    }}
                    className="form-input"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">SOP Period End Date *</label>
                  <input
                    type="date"
                    required
                    min={effectiveDate || undefined}
                    value={expiryDate}
                    onChange={e => setExpiryDate(e.target.value)}
                    className="form-input"
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Process Owner</label>
                <input
                  type="text"
                  placeholder="e.g. Adv. Manisha Trivedi (Legal Head)"
                  value={owner}
                  onChange={e => setOwner(e.target.value)}
                  className="form-input"
                />
              </div>

              {/* Quick Fill Real Estate SOP Samples */}
              <div>
                <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>
                  Quick Fill with Real Estate OCR Scanned Documents:
                </span>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ fontSize: '0.725rem', padding: '4px 10px' }}
                    onClick={() => handleLoadSampleOcr('SALES')}
                  >
                    Load Sales Booking SOP
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ fontSize: '0.725rem', padding: '4px 10px' }}
                    onClick={() => handleLoadSampleOcr('RA_BILLS')}
                  >
                    Load Contractor RA Bill SOP
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ fontSize: '0.725rem', padding: '4px 10px' }}
                    onClick={() => handleLoadSampleOcr('LAND')}
                  >
                    Load Land Due Diligence SOP
                  </button>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Attach Source SOP Document (Optional — all safe document &amp; file formats)</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                  <input
                    type="file"
                    onChange={e => {
                      const f = e.target.files?.[0] || null;
                      if (stagedSopUrl) URL.revokeObjectURL(stagedSopUrl);
                      setSopFile(f);
                      if (f) {
                        setOcrFileName(f.name);
                        setStagedSopUrl(URL.createObjectURL(f));
                      } else {
                        setStagedSopUrl(null);
                      }
                    }}
                    className="form-input"
                  />
                  {stagedSopUrl && sopFile && (
                    <>
                      <a href={stagedSopUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">
                        <Eye size={13} /> View Staged
                      </a>
                      <a href={stagedSopUrl} download={sopFile.name} className="btn btn-secondary btn-sm">
                        <Download size={13} /> Download Staged
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          if (stagedSopUrl) URL.revokeObjectURL(stagedSopUrl);
                          setSopFile(null);
                          setStagedSopUrl(null);
                        }}
                        className="btn btn-secondary btn-sm"
                      >
                        Remove Staged
                      </button>
                    </>
                  )}
                </div>
                <label className="form-label">OCR Document File Name</label>
                <input
                  type="text"
                  placeholder="e.g. SOP_CHANDAK_SALES_SCAN_OCR_2026.pdf"
                  value={ocrFileName}
                  onChange={e => setOcrFileName(e.target.value)}
                  className="form-input"
                />
              </div>

              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <label className="form-label" style={{ margin: 0 }}>Raw OCR Scanned Transcription / Extracted Text</label>
                  <span className="badge badge-pass" style={{ fontSize: '0.65rem' }}>
                    {ocrConfidence}% OCR Optical Accuracy
                  </span>
                </div>
                <textarea
                  rows={4}
                  placeholder="Paste OCR extracted transcription or clauses with Clause #, title, and DoA thresholds..."
                  value={ocrText}
                  onChange={e => setOcrText(e.target.value)}
                  className="form-textarea"
                  style={{ fontFamily: 'var(--font-mono)', fontSize: '0.775rem' }}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Executive Policy Summary</label>
                <textarea
                  rows={2}
                  required
                  placeholder="Summarize key compliance checkpoints, delegation of authority, and controls..."
                  value={summary}
                  onChange={e => setSummary(e.target.value)}
                  className="form-textarea"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary min-h-11 sm:min-h-0" disabled={uploadingSop} onClick={() => setShowUploadModal(false)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-secondary min-h-11 sm:min-h-0"
                  disabled={uploadingSop}
                >
                  {uploadingSop ? 'Uploading & Indexing...' : 'Upload & Index SOP'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary min-h-11 sm:min-h-0"
                  disabled={uploadingSop || analyzingSop}
                  onClick={e => handleUploadSubmit(e, true)}
                  style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                >
                  <Sparkles size={15} />
                  <span>{uploadingSop || analyzingSop ? 'Uploading & Analyzing...' : 'Upload & Run Automative Analysis'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Append Clause Modal */}
      {showAddClauseModal && (
        <div className="modal-backdrop" onClick={() => setShowAddClauseModal(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Append Clause to {activeSop?.title}</h3>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Add a specific governance rule or DoA threshold to this active SOP
                </p>
              </div>
              <button className="btn btn-ghost" onClick={() => setShowAddClauseModal(false)}>✕</button>
            </div>

            <form onSubmit={handleAddClauseSubmit} style={{ padding: '20px 24px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 16 }}>
                <div className="form-group">
                  <label className="form-label">Clause Number</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Clause 4.6"
                    value={newClauseNumber}
                    onChange={e => setNewClauseNumber(e.target.value)}
                    className="form-input"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Clause Title</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Advance Payment Recovery & Bank Guarantee"
                    value={newClauseTitle}
                    onChange={e => setNewClauseTitle(e.target.value)}
                    className="form-input"
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Clause Exact Text</label>
                <textarea
                  rows={4}
                  required
                  placeholder="Enter the exact benchmark text as approved by the board..."
                  value={newClauseContent}
                  onChange={e => setNewClauseContent(e.target.value)}
                  className="form-textarea"
                />
              </div>

              <div className="form-group">
                <label className="form-label">Delegation of Authority (DoA) Rule (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Requires approval of Joint MD for values exceeding ₹25,00,000"
                  value={newClauseDoa}
                  onChange={e => setNewClauseDoa(e.target.value)}
                  className="form-input"
                />
              </div>

              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={newClauseMandatory}
                    onChange={e => setNewClauseMandatory(e.target.checked)}
                    style={{ accentColor: 'var(--accent-gold)' }}
                  />
                  Mark as Mandatory Audit Benchmark (Triggers exception if violated)
                </label>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowAddClauseModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save Clause
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
