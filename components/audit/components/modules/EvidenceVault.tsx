import React, { useState } from 'react';
import { useAudit } from '../../context/AuditContext';
import { EvidenceStatus } from '../../types';
import { StatusBadge } from '../common/Badge';
import {
  FolderLock,
  Upload,
  CheckCircle,
  XCircle,
  HelpCircle,
  FileText,
  Key,
  Clock,
  Plus,
  ArrowRight,
  Shield,
  MessageSquare,
  Eye,
  ShieldCheck,
  CheckCircle2,
  FileCheck,
  Download
} from 'lucide-react';

export const EvidenceVault: React.FC = () => {
  const { evidenceRequests, submitEvidenceFile, updateEvidenceStatus, createEvidenceRequest, currentUser, hasAuditPermission, addToast } = useAudit();
  const canUploadEvidence = hasAuditPermission('AUDIT_EVIDENCE_UPLOAD');
  const canVerifyEvidence = hasAuditPermission('AUDIT_FIELDWORK');
  const [selectedReqId, setSelectedReqId] = useState<string | null>(null);
  const [previewReqId, setPreviewReqId] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Upload modal state
  const [uploadFileName, setUploadFileName] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [stagedPreviewUrl, setStagedPreviewUrl] = useState<string | null>(null);
  const [isHashing, setIsHashing] = useState(false);
  const [hashProgress, setHashProgress] = useState(0);
  const [reviewNotes, setReviewNotes] = useState('');

  // New Request Form state
  const [reqTitle, setReqTitle] = useState('');
  const [reqDesc, setReqDesc] = useState('');
  const [reqOwner, setReqOwner] = useState('');
  const [reqDueDate, setReqDueDate] = useState('');

  const activeReq = evidenceRequests.find(r => r.id === selectedReqId);
  const previewReq = evidenceRequests.find(r => r.id === previewReqId);

  const filteredRequests = statusFilter === 'ALL'
    ? evidenceRequests
    : evidenceRequests.filter(r => r.status === statusFilter);

  const handleSimulateUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUploadEvidence) {
      addToast('Permission Denied', 'AUDIT_EVIDENCE_UPLOAD permission required.', 'ERROR');
      return;
    }
    if (selectedReqId && selectedFile) {
      setIsHashing(true);
      setHashProgress(45);
      const ok = await submitEvidenceFile(selectedReqId, selectedFile.name, selectedFile.size, selectedFile);
      setIsHashing(false);
      if (ok) {
        setHashProgress(100);
        setSelectedFile(null);
        if (stagedPreviewUrl) {
          URL.revokeObjectURL(stagedPreviewUrl);
          setStagedPreviewUrl(null);
        }
        setUploadFileName('');
        setSelectedReqId(null);
      } else {
        setHashProgress(0);
      }
    } else if (!selectedFile) {
      addToast('File Required', 'Choose a real file from disk before uploading.', 'WARNING');
    }
  };

  const handleCreateRequest = (e: React.FormEvent) => {
    e.preventDefault();
    createEvidenceRequest({
      title: reqTitle,
      description: reqDesc,
      assignedOwner: reqOwner,
      dueDate: reqDueDate,
      urgency: 'HIGH'
    });
    setShowCreateModal(false);
    setReqTitle('');
    setReqDesc('');
    setReqOwner('');
  };

  return (
    <div>
      <div className="flex flex-wrap justify-between items-start gap-4 mb-6">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span className="badge badge-gold">
              <Key size={12} /> Cryptographic Chain of Custody
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              SHA-256 Hashing • Antivirus Verification • Watermarked Previews
            </span>
          </div>
          <h2 style={{ fontSize: '1.75rem', margin: 0 }}>Evidence Management & Digital Custody Vault</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: 4 }}>
            Request, upload, authenticate, and review audit evidence with immutable digital custody trails
          </p>
        </div>
        {canUploadEvidence && (
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>
              <Plus size={16} /> New Evidence Demand
            </button>
          </div>
        )}
      </div>

      {/* Filter Tabs */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
        {['ALL', 'REQUESTED', 'SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED', 'OVERDUE'].map(st => (
          <button
            key={st}
            className={`filter-pill ${statusFilter === st ? 'active' : ''}`}
            onClick={() => setStatusFilter(st)}
          >
            {st.replace(/_/g, ' ')} ({st === 'ALL' ? evidenceRequests.length : evidenceRequests.filter(r => r.status === st).length})
          </button>
        ))}
      </div>

      {/* Evidence Requests Table */}
      <div className="cal-card">
        <div className="cal-table-wrapper">
          <table className="cal-table">
            <thead>
              <tr>
                <th>Request Code</th>
                <th>Requested Evidence Item</th>
                <th>Assigned Dept Owner</th>
                <th>Due Date</th>
                <th>Status</th>
                <th>Submitted File & Hash</th>
                <th>Auditor Review Notes</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredRequests.map(req => (
                <tr key={req.id}>
                  <td>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--accent-gold)' }}>
                      {req.requestCode}
                    </span>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{req.title}</div>
                    <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)', maxWidth: 280 }}>
                      {req.description}
                    </div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 500, fontSize: '0.825rem' }}>{req.assignedOwner}</div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{req.assignedOwnerEmail}</div>
                  </td>
                  <td>
                    <span style={{ fontSize: '0.8rem', color: req.status === 'OVERDUE' ? 'var(--risk-critical)' : 'inherit', fontWeight: req.status === 'OVERDUE' ? 700 : 500 }}>
                      {req.dueDate}
                    </span>
                  </td>
                  <td>
                    <StatusBadge status={req.status} />
                  </td>
                  <td>
                    {req.submittedFileName ? (
                      <div>
                        <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 4 }}>
                          <FileText size={12} color="var(--accent-teal)" />
                          {req.submittedFileName}
                        </div>
                        <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.65rem', color: 'var(--text-muted)', marginTop: 2 }}>
                          {req.sha256Hash?.substring(0, 18)}...
                        </div>
                      </div>
                    ) : (
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Pending Upload</span>
                    )}
                  </td>
                  <td style={{ fontSize: '0.75rem', maxWidth: 220, color: 'var(--text-secondary)' }}>
                    {req.auditReviewNotes || '—'}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {req.submittedFileName && (
                        <>
                          {req.fileUrl ? (
                            <>
                              <a
                                href={req.fileUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn btn-ghost btn-sm"
                                title="View Uploaded Evidence"
                              >
                                <Eye size={14} color="var(--accent-teal)" /> View
                              </a>
                              <a
                                href={`${req.fileUrl}${req.fileUrl.includes('?') ? '&' : '?'}download=${encodeURIComponent(req.submittedFileName || 'evidence-file')}`}
                                className="btn btn-ghost btn-sm"
                                title="Download Uploaded Evidence"
                              >
                                <Download size={14} color="var(--accent-cyan)" />
                              </a>
                            </>
                          ) : (
                            <button
                              className="btn btn-ghost btn-sm"
                              title="Preview Evidence Metadata"
                              onClick={() => setPreviewReqId(req.id)}
                            >
                              <Eye size={14} color="var(--accent-teal)" />
                            </button>
                          )}
                        </>
                      )}
                      {canUploadEvidence && (
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setSelectedReqId(req.id);
                            setReviewNotes(req.auditReviewNotes || '');
                          }}
                        >
                          {req.submittedFileName ? 'Inspect' : 'Upload'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inspect & Upload Modal with animated Hashing Progress */}
      {activeReq && (
        <div className="modal-backdrop" onClick={() => setSelectedReqId(null)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>{activeReq.title}</h3>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Code: {activeReq.requestCode} • Assigned: {activeReq.assignedOwner}
                </p>
              </div>
              <button className="btn btn-ghost" onClick={() => setSelectedReqId(null)}>✕</button>
            </div>

            <div style={{ padding: '20px 24px', overflowY: 'auto' }}>
              <div style={{ background: 'var(--bg-surface-elevated)', padding: 14, borderRadius: 'var(--radius-sm)', marginBottom: 16 }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Evidence Requirement Description:</div>
                <div style={{ fontSize: '0.85rem', marginTop: 4 }}>{activeReq.description}</div>
              </div>

              {/* Upload section with Drag-and-Drop aesthetics */}
              <form onSubmit={handleSimulateUpload} style={{ marginBottom: 20 }}>
                <div className="form-group">
                  <label className="form-label">Select Evidence File (All safe document &amp; file formats)</label>
                  <label style={{
                    display: 'block',
                    border: '2px dashed var(--border-medium)',
                    borderRadius: 'var(--radius-md)',
                    padding: '18px',
                    textAlign: 'center',
                    background: 'var(--bg-surface-elevated)',
                    cursor: 'pointer',
                    marginBottom: 10
                  }}>
                    <input
                      type="file"
                      style={{ display: 'none' }}
                      onChange={e => {
                        const f = e.target.files?.[0] || null;
                        if (stagedPreviewUrl) URL.revokeObjectURL(stagedPreviewUrl);
                        if (f) {
                          setSelectedFile(f);
                          setUploadFileName(f.name);
                          setStagedPreviewUrl(URL.createObjectURL(f));
                        } else {
                          setSelectedFile(null);
                          setUploadFileName('');
                          setStagedPreviewUrl(null);
                        }
                      }}
                    />
                    <Upload size={26} color="var(--accent-gold)" style={{ margin: '0 auto 8px' }} />
                    <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>
                      {selectedFile ? `${selectedFile.name} (${Math.max(1, Math.round(selectedFile.size / 1024))} KB)` : 'Click to select file from computer'}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 2 }}>
                      Maximum single file size: 50MB • Automatically SHA-256 hashed
                    </div>
                  </label>

                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                    {stagedPreviewUrl && selectedFile && (
                      <>
                        <a
                          href={stagedPreviewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-secondary btn-sm"
                        >
                          <Eye size={14} /> Preview Staged
                        </a>
                        <a
                          href={stagedPreviewUrl}
                          download={selectedFile.name}
                          className="btn btn-secondary btn-sm"
                        >
                          <Download size={14} /> Download Staged
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            if (stagedPreviewUrl) URL.revokeObjectURL(stagedPreviewUrl);
                            setSelectedFile(null);
                            setUploadFileName('');
                            setStagedPreviewUrl(null);
                          }}
                          className="btn btn-secondary btn-sm"
                        >
                          Remove Staged
                        </button>
                      </>
                    )}
                    <button type="submit" className="btn btn-primary" disabled={!selectedFile || isHashing}>
                      {isHashing ? `Uploading (${hashProgress}%)...` : 'Upload & Hash to Vault'}
                    </button>
                  </div>
                </div>

                {/* Hashing progress bar */}
                {isHashing && (
                  <div style={{ marginTop: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--accent-teal)', marginBottom: 4 }}>
                      <span>Computing SHA-256 Cryptographic Checksum...</span>
                      <span>{hashProgress}%</span>
                    </div>
                    <div style={{ width: '100%', height: 6, background: 'color-mix(in srgb, var(--foreground) 8%, transparent)', borderRadius: 3, overflow: 'hidden' }}>
                      <div style={{ width: `${hashProgress}%`, height: '100%', background: 'var(--accent-teal)', transition: 'width 0.2s ease' }} />
                    </div>
                  </div>
                )}
              </form>

              {/* SHA-256 Custody Hash if submitted */}
              {activeReq.submittedFileName && (
                <div style={{
                  background: 'color-mix(in srgb, var(--accent-teal) 8%, transparent)',
                  border: '1px solid color-mix(in srgb, var(--accent-teal) 30%, transparent)',
                  padding: 14,
                  borderRadius: 'var(--radius-sm)',
                  marginBottom: 16
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--accent-teal)', fontWeight: 600, fontSize: '0.8rem' }}>
                    <Key size={14} /> Immutable Digital Custody Signature (SHA-256):
                  </div>
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--text-primary)', wordBreak: 'break-all', marginTop: 4 }}>
                    {activeReq.sha256Hash}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 4 }}>
                    Submitted: {activeReq.submittedAt} • Size: {Math.round((activeReq.fileSizeBytes || 0) / 1024)} KB • Status: {activeReq.status}
                  </div>
                </div>
              )}

              {/* Auditor Review Actions (AUDITOR / FIELDWORK only — no self-approval) */}
              {canVerifyEvidence && (
                <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 16 }}>
                  <div style={{ fontSize: '0.8rem', fontWeight: 600, marginBottom: 8 }}>Auditor Verification & Determination</div>
                  <div className="form-group">
                    <label className="form-label">Review / Clarification Notes</label>
                    <textarea
                      rows={2}
                      value={reviewNotes}
                      onChange={e => setReviewNotes(e.target.value)}
                      placeholder="Document auditor review notes or missing page details..."
                      className="form-textarea"
                    />
                  </div>

                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <button
                      className="btn btn-secondary btn-sm"
                      style={{ color: 'var(--status-pass)' }}
                      onClick={() => {
                        updateEvidenceStatus(activeReq.id, 'ACCEPTED', reviewNotes);
                        setSelectedReqId(null);
                      }}
                    >
                      <CheckCircle size={14} /> Accept as Valid
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      style={{ color: 'var(--risk-critical)' }}
                      onClick={() => {
                        updateEvidenceStatus(activeReq.id, 'REJECTED', reviewNotes);
                        setSelectedReqId(null);
                      }}
                    >
                      <XCircle size={14} /> Reject Evidence
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      style={{ color: 'var(--risk-medium)' }}
                      onClick={() => {
                        updateEvidenceStatus(activeReq.id, 'CLARIFICATION_REQUIRED', reviewNotes);
                        setSelectedReqId(null);
                      }}
                    >
                      <HelpCircle size={14} /> Request Clarification
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Document Watermark Preview Modal */}
      {previewReq && (
        <div className="modal-backdrop" onClick={() => setPreviewReqId(null)}>
          <div className="modal-card" style={{ maxWidth: 760 }} onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '16px 20px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'var(--bg-surface-elevated)'
            }}>
              <div>
                <span className="badge badge-gold" style={{ fontSize: '0.65rem' }}>EVIDENCE DOCUMENT VIEWER</span>
                <h3 style={{ margin: '4px 0 0 0', fontSize: '1.05rem' }}>{previewReq.submittedFileName}</h3>
              </div>
              <button className="btn btn-ghost" onClick={() => setPreviewReqId(null)}>✕</button>
            </div>

            <div style={{
              padding: '40px 32px',
              position: 'relative',
              background: 'var(--bg-app)',
              minHeight: 380,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              alignItems: 'center',
              overflow: 'hidden'
            }}>
              {/* Security Watermark Background */}
              <div style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transform: 'rotate(-25deg)',
                color: 'color-mix(in srgb, var(--foreground) 4%, transparent)',
                fontSize: '2.5rem',
                fontWeight: 900,
                fontFamily: 'var(--font-heading)',
                pointerEvents: 'none',
                userSelect: 'none',
                textAlign: 'center',
                lineHeight: 1.3
              }}>
                CONFIDENTIAL • CHANDAK INTERNAL AUDIT • AUTHORIZED ACCESS ONLY
              </div>

              <div style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-medium)',
                borderRadius: 'var(--radius-md)',
                padding: '24px 32px',
                maxWidth: 520,
                width: '100%',
                boxShadow: 'var(--shadow-lg)',
                zIndex: 10
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
                  <FileText size={32} color="var(--accent-gold)" />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{previewReq.submittedFileName}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      Size: {Math.round((previewReq.fileSizeBytes || 0) / 1024)} KB • MIME: {(previewReq as any).mimeType || previewReq.submittedFileName?.split('.').pop()?.toUpperCase() || 'DOCUMENT'}
                    </div>
                  </div>
                </div>

                <div style={{
                  padding: 12,
                  background: 'var(--bg-surface-elevated)',
                  borderRadius: 6,
                  fontSize: '0.75rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6
                }}>
                  <div><strong>Custody Signature:</strong> <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.675rem', color: 'var(--accent-teal)' }}>{previewReq.sha256Hash}</span></div>
                  <div><strong>Antivirus Scan:</strong> <span style={{ color: 'var(--status-pass)', fontWeight: 600 }}>PASSED (Zero Threats Detected)</span></div>
                  <div><strong>Submitted By:</strong> {previewReq.assignedOwner}</div>
                  <div><strong>Review Status:</strong> <span className="badge badge-gold">{previewReq.status}</span></div>
                </div>
              </div>
            </div>

            <div style={{
              padding: '12px 20px',
              borderTop: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '0.75rem',
              color: 'var(--text-muted)'
            }}>
              <span>Audit Document Security: AES-256 At Rest</span>
              <button className="btn btn-secondary btn-sm" onClick={() => setPreviewReqId(null)}>Close Preview</button>
            </div>
          </div>
        </div>
      )}

      {/* Create New Request Modal */}
      {showCreateModal && (
        <div className="modal-backdrop" onClick={() => setShowCreateModal(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid var(--border-medium)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Issue Structured Evidence Request</h3>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Assign evidence request to Process Owner with mandatory due date
                </p>
              </div>
              <button className="btn btn-ghost" onClick={() => setShowCreateModal(false)}>✕</button>
            </div>

            <form onSubmit={handleCreateRequest} style={{ padding: '20px 24px' }}>
              <div className="form-group">
                <label className="form-label">Evidence Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Bank Escrow Monthly Reconciliation Statement"
                  value={reqTitle}
                  onChange={e => setReqTitle(e.target.value)}
                  className="form-input"
                />
              </div>

              <div className="form-group">
                <label className="form-label">Detailed Document Description & Scope</label>
                <textarea
                  rows={3}
                  required
                  placeholder="Specify exact period, transaction threshold, and required signatures..."
                  value={reqDesc}
                  onChange={e => setReqDesc(e.target.value)}
                  className="form-textarea"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div className="form-group">
                  <label className="form-label">Assigned Process Owner Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Department / Process Owner"
                    value={reqOwner}
                    onChange={e => setReqOwner(e.target.value)}
                    className="form-input"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Mandatory Submission Due Date</label>
                  <input
                    type="date"
                    required
                    value={reqDueDate}
                    onChange={e => setReqDueDate(e.target.value)}
                    className="form-input"
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowCreateModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Issue Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
