"use client";
import { toast } from 'react-toastify';

import React, { useState, useRef, useEffect } from "react";
import { AppButton } from '@/components/ui/AppButton';
import { confirmAction } from "@/components/ui/feedback/confirm";
import { UploadCloud, X, File as FileIcon, FileText, FileArchive, Image as ImageIcon, Loader2, CheckCircle2, AlertCircle, Eye, Download, FileSpreadsheet, Pencil, Check, Trash2 } from "lucide-react";
import { initializeAttachmentUpload, fetchAttachments, renameAttachmentAction, deleteAttachmentAction } from "@/lib/actions/attachments";
import { validateFileSecurity } from "@/lib/security/file-guard";
import { createClient } from "@/utils/supabase/client";

interface EnterpriseUploaderProps {
  moduleType: 'ticket' | 'chat' | 'resolution' | 'requirement' | 'task';
  recordId: string;
  onUploadComplete?: () => void;
  isLightMode?: boolean;
}

interface UploadQueueItem {
  id: string;
  file: File;
  displayName: string;
  attachmentId?: string;
  status: 'pending' | 'uploading' | 'success' | 'error';
  progress: number;
  errorMsg?: string;
}

export function EnterpriseUploader({ moduleType, recordId, onUploadComplete, isLightMode = false }: EnterpriseUploaderProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [files, setFiles] = useState<UploadQueueItem[]>([]);
  const [existingAttachments, setExistingAttachments] = useState<any[]>([]);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [editingQueueId, setEditingQueueId] = useState<string | null>(null);
  const [editingQueueName, setEditingQueueName] = useState("");
  const [editingExistingId, setEditingExistingId] = useState<string | null>(null);
  const [editingExistingName, setEditingExistingName] = useState("");
  const [savingRenameId, setSavingRenameId] = useState<string | null>(null);
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadExisting = async () => {
    if (!recordId) return;
    setLoadingExisting(true);
    try {
      const atts = await fetchAttachments(moduleType, recordId);
      setExistingAttachments(atts || []);
    } catch (e) {
      console.error("Failed to load attachments:", e);
    } finally {
      setLoadingExisting(false);
    }
  };

  useEffect(() => {
    loadExisting();
  }, [moduleType, recordId]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addAndUploadFiles(Array.from(e.dataTransfer.files));
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addAndUploadFiles(Array.from(e.target.files));
      e.target.value = ''; // Reset input to allow re-selecting same file
    }
  };

  const addAndUploadFiles = async (newFiles: File[]) => {
    const safeFiles: File[] = [];
    for (const f of newFiles) {
      const check = validateFileSecurity(f.name, f.size);
      if (!check.safe) {
        toast.warning(check.error || `File "${f.name}" is not permitted.`);
      } else {
        safeFiles.push(f);
      }
    }

    if (safeFiles.length === 0) return;

    const newQueueItems: UploadQueueItem[] = safeFiles.map(f => ({
      id: `${Date.now()}_${Math.random().toString(36).substring(2, 7)}_${f.name}`,
      file: f,
      displayName: f.name,
      status: 'pending',
      progress: 0
    }));

    setFiles(prev => [...prev, ...newQueueItems]);

    // Automatically trigger upload for these newly queued items
    for (const item of newQueueItems) {
      await processSingleUpload(item);
    }

    loadExisting();
    if (onUploadComplete) onUploadComplete();
  };

  const processSingleUpload = async (item: UploadQueueItem) => {
    const supabase = createClient();

    setFiles(prev => prev.map(f => f.id === item.id ? { ...f, status: 'uploading', progress: 20 } : f));

    try {
      const file = item.file;
      const fileNameToUpload = item.displayName || file.name;
      const uploadRes = await initializeAttachmentUpload({
        module_type: moduleType,
        record_id: recordId,
        file_name: fileNameToUpload,
        mime_type: file.type || 'application/octet-stream',
        file_size: file.size
      });

      setFiles(prev => prev.map(f => f.id === item.id ? { ...f, progress: 60 } : f));

      const bucketName = moduleType === 'chat' ? 'chat-attachments' 
                       : moduleType === 'resolution' ? 'resolution-files' 
                       : moduleType === 'requirement' ? 'requirement-files'
                       : 'ticket-attachments';

      const { error } = await supabase.storage
        .from(bucketName)
        .uploadToSignedUrl(uploadRes.path, uploadRes.token, file);

      if (error) throw new Error(error.message);

      setFiles(prev => prev.map(f => f.id === item.id ? { ...f, status: 'success', progress: 100, attachmentId: uploadRes.attachment_id } : f));
    } catch (err: any) {
      console.error("Upload error:", err);
      setFiles(prev => prev.map(f => f.id === item.id ? { ...f, status: 'error', errorMsg: err.message || "Upload failed." } : f));
    }
  };

  const retryUpload = async (item: UploadQueueItem) => {
    await processSingleUpload(item);
    loadExisting();
    if (onUploadComplete) onUploadComplete();
  };

  const saveQueueRename = async (item: UploadQueueItem) => {
    const trimmed = editingQueueName.trim();
    if (!trimmed) {
      toast.error("File name cannot be empty.");
      return;
    }
    const sec = validateFileSecurity(trimmed);
    if (!sec.safe) {
      toast.error(sec.error || "Invalid file name.");
      return;
    }

    if (item.status === 'success' && item.attachmentId) {
      setSavingRenameId(item.id);
      try {
        const res = await renameAttachmentAction(item.attachmentId, trimmed);
        if (res?.error) throw new Error(res.error);
        await loadExisting();
        if (onUploadComplete) onUploadComplete();
      } catch (err: any) {
        toast.error(err?.message || "Failed to rename attachment.");
        setSavingRenameId(null);
        return;
      }
      setSavingRenameId(null);
    }

    const renamedFile = new File([item.file], trimmed, { type: item.file.type, lastModified: item.file.lastModified });
    setFiles(prev => prev.map(f => f.id === item.id ? { ...f, file: renamedFile, displayName: trimmed } : f));
    setEditingQueueId(null);
    setEditingQueueName("");
    toast.success("File name updated");
  };

  const removeFile = async (item: UploadQueueItem) => {
    if (item.status === 'success' && item.attachmentId) {
      if (!(await confirmAction("Remove this uploaded attachment?"))) return;
      setDeletingAttachmentId(item.id);
      try {
        const res = await deleteAttachmentAction(item.attachmentId);
        if (res?.error) throw new Error(res.error);
        setFiles(prev => prev.filter(f => f.id !== item.id));
        await loadExisting();
        if (onUploadComplete) onUploadComplete();
        toast.success("Attachment removed");
      } catch (err: any) {
        toast.error(err?.message || "Failed to remove attachment.");
      } finally {
        setDeletingAttachmentId(null);
      }
      return;
    }
    setFiles(prev => prev.filter(f => f.id !== item.id));
  };

  const saveExistingRename = async (attId: string) => {
    const trimmed = editingExistingName.trim();
    if (!trimmed) {
      toast.error("File name cannot be empty.");
      return;
    }
    const sec = validateFileSecurity(trimmed);
    if (!sec.safe) {
      toast.error(sec.error || "Invalid file name.");
      return;
    }
    setSavingRenameId(attId);
    try {
      const res = await renameAttachmentAction(attId, trimmed);
      if (res?.error) throw new Error(res.error);
      setExistingAttachments(prev => prev.map(a => a.id === attId ? { ...a, original_file_name: trimmed, file_name: trimmed } : a));
      setEditingExistingId(null);
      setEditingExistingName("");
      if (onUploadComplete) onUploadComplete();
      toast.success("Attachment renamed successfully");
    } catch (err: any) {
      toast.error(err?.message || "Failed to rename attachment.");
    } finally {
      setSavingRenameId(null);
    }
  };

  const handleDeleteExisting = async (attId: string) => {
    if (!(await confirmAction("Are you sure you want to remove this attachment? This action cannot be undone."))) return;
    setDeletingAttachmentId(attId);
    try {
      const res = await deleteAttachmentAction(attId);
      if (res?.error) throw new Error(res.error);
      setExistingAttachments(prev => prev.filter(a => a.id !== attId));
      setFiles(prev => prev.filter(f => f.attachmentId !== attId));
      if (onUploadComplete) onUploadComplete();
      toast.success("Attachment removed successfully");
    } catch (err: any) {
      toast.error(err?.message || "Failed to remove attachment.");
    } finally {
      setDeletingAttachmentId(null);
    }
  };

  const getFileIcon = (mime: string, fileName: string = '') => {
    const ext = fileName.split('.').pop()?.toLowerCase() || '';
    if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext)) {
      return <ImageIcon className="h-4 w-4 text-success shrink-0" />;
    }
    if (mime.includes('pdf') || ext === 'pdf') {
      return <FileText className="h-4 w-4 text-danger shrink-0" />;
    }
    if (mime.includes('sheet') || mime.includes('excel') || ['xls', 'xlsx', 'csv'].includes(ext)) {
      return <FileSpreadsheet className="h-4 w-4 text-success shrink-0" />;
    }
    if (mime.includes('word') || ['doc', 'docx'].includes(ext)) {
      return <FileText className="h-4 w-4 text-accent shrink-0" />;
    }
    if (mime.includes('zip') || mime.includes('compressed') || ['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) {
      return <FileArchive className="h-4 w-4 text-warning shrink-0" />;
    }
    return <FileIcon className="h-4 w-4 text-muted shrink-0" />;
  };

  return (
    <div className="w-full space-y-4">
      {/* Dropzone */}
      {/* Dropzone */}
      <div onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop} className="w-full">
        {/* ui-audit-ignore-next-line dropzone upload area */}
        <button type="button" onClick={() => fileInputRef.current?.click()} className={`w-full text-center relative border-2 border-dashed rounded-2xl p-6 flex flex-col items-center justify-center cursor-pointer transition-colors ${isDragging ? "border-primary bg-accent-soft" : "border-border hover:border-primary bg-surface hover:bg-surface-hover"}`}>
        <input 
          type="file" 
          multiple 
          ref={fileInputRef} 
          className="hidden" 
          onChange={handleFileSelect} 
        />
        <div className={`p-3 rounded-2xl mb-2 bg-surface shadow-xs text-primary`}>
          <UploadCloud className="h-6 w-6" />
        </div>
        <h4 className="text-xs font-bold mb-1 text-foreground">
          Click or drag files here to upload
        </h4>
        <p className="text-[11px] text-muted">
          Supports all safe document and file formats (up to 100 MB)
        </p>
      </button>
      </div>

      {/* Live Uploading / Queued Files */}
      {files.length > 0 && (
        <div className="space-y-2">
          {files.map((fileObj) => {
            const isEditingQueue = editingQueueId === fileObj.id;
            const currentDisplayName = fileObj.displayName || fileObj.file.name;
            return (
            <div key={fileObj.id} className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-surface border border-border">
              <div className="flex-shrink-0">
                {getFileIcon(fileObj.file.type, currentDisplayName)}
              </div>
              <div className="flex-1 min-w-0">
                {isEditingQueue ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="text"
                      value={editingQueueName}
                      onChange={(e) => setEditingQueueName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          saveQueueRename(fileObj);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditingQueueId(null);
                        }
                      }}
                      className="min-w-0 flex-1 rounded-md border border-border bg-sunken px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                      aria-label="Edit queued file name"
                      autoFocus
                    />
                    <AppButton
                      variant="primary"
                      size="sm"
                      type="button"
                      onClick={() => saveQueueRename(fileObj)}
                      disabled={savingRenameId === fileObj.id}
                      className="h-7 px-2 text-xs"
                    >
                      {savingRenameId === fileObj.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />} Save
                    </AppButton>
                    <AppButton
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() => setEditingQueueId(null)}
                      className="h-7 px-2 text-xs"
                    >
                      Cancel
                    </AppButton>
                  </div>
                ) : (
                  <p className="text-xs font-semibold truncate text-foreground" title={currentDisplayName}>
                    {currentDisplayName}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 mt-1">
                  <span className="text-[11px] text-muted">
                    {(fileObj.file.size / (1024 * 1024)).toFixed(2)} MB
                  </span>
                  {fileObj.status === 'uploading' && (
                    <span className="text-[11px] text-primary flex items-center gap-1 font-medium">
                      <Loader2 className="h-3 w-3 animate-spin" /> Uploading…
                    </span>
                  )}
                  {fileObj.status === 'error' && (
                    <span className="text-[11px] text-danger flex items-center gap-1 font-medium">
                      <AlertCircle className="h-3 w-3" /> {fileObj.errorMsg}
                    </span>
                  )}
                  {fileObj.status === 'success' && (
                    <span className="text-[11px] text-success flex items-center gap-1 font-medium">
                      <CheckCircle2 className="h-3 w-3" /> Uploaded successfully
                    </span>
                  )}
                </div>
                {/* Progress bar */}
                {fileObj.status === 'uploading' && (
                  <div className="w-full h-1 bg-surface rounded-full mt-1.5 overflow-hidden">
                    <div className="h-full bg-primary transition-all duration-300" style={{ width: `${fileObj.progress}%` }} />
                  </div>
                )}
              </div>
              
              <div className="flex flex-wrap items-center gap-1 shrink-0">
                {fileObj.file && (
                  <>
                    <AppButton
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() => {
                        const url = URL.createObjectURL(fileObj.file);
                        window.open(url, '_blank');
                      }}
                      className="h-8 px-2 text-xs text-accent hover:bg-accent-soft rounded flex items-center gap-1"
                      aria-label="View staged file" title="View file"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">View</span>
                    </AppButton>
                    <AppButton
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() => {
                        const url = URL.createObjectURL(fileObj.file);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = currentDisplayName;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        URL.revokeObjectURL(url);
                      }}
                      className="h-8 px-2 text-xs text-primary hover:bg-accent-soft rounded flex items-center gap-1"
                      aria-label="Download staged file" title="Download file"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Download</span>
                    </AppButton>
                  </>
                )}
                {fileObj.status !== 'uploading' && !isEditingQueue && (
                  <AppButton
                    variant="ghost"
                    size="sm"
                    type="button"
                    onClick={() => {
                      setEditingQueueId(fileObj.id);
                      setEditingQueueName(currentDisplayName);
                    }}
                    className="h-8 px-2 text-xs text-muted hover:text-foreground rounded flex items-center gap-1"
                    aria-label="Edit file name" title="Edit file name"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Edit</span>
                  </AppButton>
                )}
                {fileObj.status === 'error' && (
                  <AppButton 
                    variant="ghost"
                    size="sm"
                    onClick={() => retryUpload(fileObj)}
                    className="h-8 text-xs text-primary hover:underline px-2"
                  >
                    Retry
                  </AppButton>
                )}
                {fileObj.status !== 'uploading' && (
                  <AppButton
                    aria-label="Remove file" 
                    variant="ghost"
                    size="sm"
                    type="button"
                    disabled={deletingAttachmentId === fileObj.id}
                    onClick={() => removeFile(fileObj)}
                    className="h-8 px-2 text-xs rounded-lg text-muted hover:text-danger hover:bg-danger/10 transition-colors flex items-center gap-1"
                    title="Remove file"
                  >
                    {deletingAttachmentId === fileObj.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    <span className="hidden sm:inline">Remove</span>
                  </AppButton>
                )}
              </div>
            </div>
            );
          })}
        </div>
      )}

      {/* Existing Attachments Listing */}
      <div className="space-y-2 pt-2 border-t border-border/50">
        <div className="flex items-center justify-between">
          <h5 className="text-xs font-semibold text-heading">
            Attachments {existingAttachments.length > 0 ? `(${existingAttachments.length})` : ''}
          </h5>
          {loadingExisting && <Loader2 className="h-3 w-3 animate-spin text-muted" />}
        </div>

        {existingAttachments.length === 0 && !loadingExisting ? (
          <p className="text-xs text-muted/70 italic py-2">No attachments uploaded yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {existingAttachments.map((att) => {
              const fileName = att.original_file_name || att.file_name;
              const viewUrl = `/api/proxy-attachment/${att.id}`;
              const downloadUrl = `/api/proxy-attachment/${att.id}?download=1`;
              const isEditingThis = editingExistingId === att.id;
              const canModify = att.can_modify !== false;
              return (
                <div key={att.id} className="flex flex-col gap-2 p-2.5 rounded-xl bg-surface border border-border text-xs hover:border-primary/40 transition-all">
                  {isEditingThis ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        value={editingExistingName}
                        onChange={(e) => setEditingExistingName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            saveExistingRename(att.id);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setEditingExistingId(null);
                          }
                        }}
                        className="min-w-0 flex-1 rounded-md border border-border bg-sunken px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                        aria-label="Edit attachment name"
                        disabled={savingRenameId === att.id}
                        autoFocus
                      />
                      <AppButton
                        variant="primary"
                        size="sm"
                        type="button"
                        onClick={() => saveExistingRename(att.id)}
                        disabled={savingRenameId === att.id}
                        className="h-7 px-2 text-xs"
                      >
                        {savingRenameId === att.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />} Save
                      </AppButton>
                      <AppButton
                        variant="ghost"
                        size="sm"
                        type="button"
                        onClick={() => setEditingExistingId(null)}
                        disabled={savingRenameId === att.id}
                        className="h-7 px-2 text-xs"
                      >
                        Cancel
                      </AppButton>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {getFileIcon(att.mime_type || '', fileName)}
                        <span className="truncate font-medium text-foreground text-xs" title={fileName}>{fileName}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1 shrink-0">
                        <a 
                          href={viewUrl} 
                          target="_blank" 
                          rel="noopener noreferrer" 
                          className="px-2 py-1 rounded-lg text-primary hover:bg-accent-soft transition-colors flex items-center gap-1 font-semibold" 
                          title="View attachment"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span className="text-[11px] font-bold">View</span>
                        </a>
                        <a 
                          href={downloadUrl} 
                          download={fileName} 
                          className="px-2 py-1 rounded-lg text-primary hover:bg-accent-soft transition-colors flex items-center gap-1 font-semibold" 
                          title="Download attachment"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span className="text-[11px] font-bold">Download</span>
                        </a>
                        {canModify && (
                          <AppButton
                            variant="ghost"
                            size="sm"
                            type="button"
                            onClick={() => {
                              setEditingExistingId(att.id);
                              setEditingExistingName(fileName);
                            }}
                            className="h-7 px-1.5 text-[11px] font-semibold text-muted hover:text-foreground"
                            title="Edit attachment name"
                          >
                            <Pencil className="h-3 w-3" /> Edit
                          </AppButton>
                        )}
                        {canModify && (
                          <AppButton
                            variant="ghost"
                            size="sm"
                            type="button"
                            disabled={deletingAttachmentId === att.id}
                            onClick={() => handleDeleteExisting(att.id)}
                            className="h-7 px-1.5 text-[11px] font-semibold text-danger-text hover:bg-danger/10"
                            title="Remove attachment"
                          >
                            {deletingAttachmentId === att.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />} Remove
                          </AppButton>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
