"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import { useState, useEffect } from "react";
import { AppButton } from "@/components/ui/AppButton";
import { toast } from 'react-toastify';
import { Paperclip, Trash2, Download, Plus, Loader2, FileText, Eye, X } from "lucide-react";
import { AppTable, AppTableHeader, AppTableBody, AppTableRow, AppTableHead, AppTableCell } from "@/components/ui/AppTable";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { formatDate } from "@/components/ui/data";
import { EmptyState } from "@/components/ui/feedback/States";
import {
  deleteAMCAttachment,
  listAMCAttachments,
  resolveAMCAttachmentUrl,
  uploadAMCAttachment,
  type AMCExistingAttachment,
} from "@/lib/actions/amc-client";

export function AMCAttachmentsTab({ amcId }: { amcId: string; isLightMode?: boolean }) {
  const [attachments, setAttachments] = useState<AMCExistingAttachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [fileType, setFileType] = useState("Purchase Order");
  const [fileToUpload, setFileToUpload] = useState<File | null>(null);

  useEffect(() => {
    fetchAttachments();
  }, [amcId]);

  const fetchAttachments = async () => {
    setLoading(true);
    try {
      const res = await listAMCAttachments(amcId);
      if (!res.success) throw new Error(res.error || "Failed to fetch attachments");
      setAttachments(res.attachments);
    } catch (err: any) {
      toast.error("Failed to fetch attachments: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setFileToUpload(e.target.files[0]);
    }
  };

  const handleUpload = async () => {
    if (!fileToUpload) {
      toast.error("Please select a file to upload.");
      return;
    }

    setUploading(true);
    try {
      const res = await uploadAMCAttachment(amcId, fileToUpload, fileType);
      if (!res.success) throw new Error(res.error || "Upload failed");

      toast.success("File uploaded successfully");
      setFileToUpload(null);
      setFileType("Purchase Order");

      const fileInput = document.getElementById('file-upload') as HTMLInputElement;
      if (fileInput) fileInput.value = '';

      fetchAttachments();
    } catch (err: any) {
      toast.error("Upload failed: " + err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (file: AMCExistingAttachment) => {
    if (!(await confirmAction({ title: `Remove "${file.displayName}"?`, description: "This removes the document from this contract.", confirmLabel: "Remove", tone: "danger" }))) return;

    try {
      const res = await deleteAMCAttachment({ id: file.id, filePath: file.filePath });
      if (!res.success) throw new Error(res.error || "Delete failed");

      toast.success("Attachment deleted");
      fetchAttachments();
    } catch (err: any) {
      toast.error("Delete failed: " + err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row gap-6">
        {/* Upload Form */}
        <div className="w-full md:w-1/3 p-5 rounded-lg border bg-surface/50 border-border">
          <h3 className="font-semibold text-foreground mb-4 flex items-center gap-2">
            <Paperclip className="h-4 w-4 text-accent-soft-text" />
            Upload document
          </h3>
          
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-muted">Document type</label>
              <select 
                value={fileType}
                onChange={(e) => setFileType(e.target.value)}
                className="w-full h-10 px-3 rounded-lg text-sm bg-elevated border border-border text-foreground focus:outline-none focus:border-primary"
              >
                <option value="Purchase Order">Purchase order (PO)</option>
                <option value="Agreement">Signed agreement</option>
                <option value="MSA">Master service agreement (MSA)</option>
                <option value="NDA">Non-disclosure agreement (NDA)</option>
                <option value="DPA">Data processing agreement (DPA)</option>
                <option value="Invoice">Invoice</option>
                <option value="SOW">Statement of work (SOW)</option>
                <option value="Other">Other</option>
              </select>
            </div>
            
            <div className="space-y-2">
              <label className="text-xs font-semibold text-muted">Select file</label>
              <input 
                id="file-upload"
                type="file" 
                onChange={handleFileChange}
                className="w-full text-sm text-foreground file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-accent-soft file:text-primary hover:file:bg-accent-soft"
              />
            </div>

            {fileToUpload && (
              <div className="flex items-center justify-between p-2.5 rounded-lg border border-border bg-surface text-xs">
                <div className="flex items-center gap-2 min-w-0 flex-1 mr-2">
                  <Paperclip className="h-4 w-4 text-accent-soft-text shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold truncate text-foreground" title={fileToUpload.name}>
                      {fileToUpload.name}
                    </p>
                    <p className="text-[11px] text-muted">
                      {(fileToUpload.size / 1024).toFixed(1)} KB • staged for upload
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <AppButton aria-label="View document"
                    variant="ghost"
                    size="sm"
                    type="button"
                    onClick={() => {
                      const url = URL.createObjectURL(fileToUpload);
                      window.open(url, '_blank');
                    }}
                    className="p-1 h-7 w-7 text-accent hover:bg-accent-soft rounded flex items-center justify-center"
                    title="View document"
                  >
                    <Eye className="h-3.5 w-3.5" />
                  </AppButton>
                  <AppButton aria-label="Download document"
                    variant="ghost"
                    size="sm"
                    type="button"
                    onClick={() => {
                      const url = URL.createObjectURL(fileToUpload);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = fileToUpload.name;
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                      URL.revokeObjectURL(url);
                    }}
                    className="p-1 h-7 w-7 text-accent-soft-text hover:bg-accent-soft rounded flex items-center justify-center"
                    title="Download document"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </AppButton>
                  <AppButton aria-label="Remove file"
                    variant="ghost"
                    size="sm"
                    type="button"
                    onClick={() => {
                      setFileToUpload(null);
                      const input = document.getElementById('file-upload') as HTMLInputElement;
                      if (input) input.value = '';
                    }}
                    className="p-1 h-7 w-7 text-muted hover:text-danger-text hover:bg-danger-soft rounded flex items-center justify-center"
                    title="Remove file"
                  >
                    <X className="h-3.5 w-3.5" />
                  </AppButton>
                </div>
              </div>
            )}
            
            <AppButton 
              onClick={handleUpload} 
              disabled={!fileToUpload || uploading}
              className="w-full justify-center mt-2"
              leftIcon={uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            >
              {uploading ? "Uploading..." : "Upload Document"}
            </AppButton>
          </div>
        </div>

        {/* Attachments List */}
        <div className="w-full md:w-2/3 border border-border rounded-lg overflow-hidden bg-surface">
          <AppTable className="w-full text-left border-collapse text-sm">
            <AppTableHeader className="bg-surface/50">
              <AppTableRow>
                <AppTableHead className="p-3 font-medium text-muted">File name</AppTableHead>
                <AppTableHead className="p-3 font-medium text-muted">Type</AppTableHead>
                <AppTableHead className="p-3 font-medium text-muted">Uploaded by</AppTableHead>
                <AppTableHead className="p-3 font-medium text-muted">Date</AppTableHead>
                <AppTableHead className="p-3 font-medium text-muted text-right">Actions</AppTableHead>
              </AppTableRow>
            </AppTableHeader>
            <AppTableBody>
              {loading ? (
                <AppTableRow>
                  <AppTableCell colSpan={5} className="p-8 text-center text-muted">
                    <ChandakLoader size="sm" />
                  </AppTableCell>
                </AppTableRow>
              ) : attachments.length === 0 ? (
                <AppTableRow>
                  <AppTableCell colSpan={5} className="p-0">
                    <EmptyState compact title="No documents attached yet" />
                  </AppTableCell>
                </AppTableRow>
              ) : (
                attachments.map((file) => (
                  <AppTableRow key={file.filePath} className="border-t border-border hover:bg-sunken transition-colors">
                    <AppTableCell className="p-3 font-medium">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-accent-soft-text/70 shrink-0" />
                        <span className="truncate max-w-[200px] block" title={file.displayName}>{file.displayName}</span>
                      </div>
                    </AppTableCell>
                    <AppTableCell className="p-3 text-xs">
                      <span className="px-2 py-1 rounded bg-surface/50 border border-border">
                        {file.fileType}
                      </span>
                    </AppTableCell>
                    <AppTableCell className="p-3 text-muted text-xs">
                      {file.uploadedByName || 'System'}
                    </AppTableCell>
                    <AppTableCell className="p-3 text-muted text-xs whitespace-nowrap">
                      {file.uploadedAt ? formatDate(file.uploadedAt) : "—"}
                    </AppTableCell>
                    <AppTableCell className="p-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <AppButton aria-label="View document" 
                          variant="ghost" 
                          size="sm" 
                          onClick={async () => {
                            try {
                              let url = file.viewUrl;
                              if (!url) {
                                const res = await resolveAMCAttachmentUrl(file.filePath, false);
                                if (!res.success || !res.url) throw new Error(res.error || "File not found");
                                url = res.url;
                              }
                              window.open(url, "_blank", "noopener,noreferrer");
                            } catch (err: any) {
                              toast.error("Could not view attachment: " + (err.message || "File not found"));
                            }
                          }}
                          className="text-accent hover:text-accent hover:bg-accent-soft"
                          title="View document"
                        >
                          <Eye className="h-4 w-4" />
                        </AppButton>
                        <AppButton aria-label="Download document" 
                          variant="ghost" 
                          size="sm" 
                          onClick={async () => {
                            try {
                              let url = file.downloadUrl;
                              if (!url) {
                                const res = await resolveAMCAttachmentUrl(file.filePath, true);
                                if (!res.success || !res.url) throw new Error(res.error || "File not found");
                                url = res.url;
                              }
                              const a = document.createElement("a");
                              a.href = url;
                              a.download = file.displayName;
                              document.body.appendChild(a);
                              a.click();
                              document.body.removeChild(a);
                            } catch (err: any) {
                              toast.error("Could not download attachment: " + (err.message || "File not found"));
                            }
                          }}
                          className="text-accent-soft-text hover:text-accent-soft-text hover:bg-accent-soft"
                          title="Download document"
                        >
                          <Download className="h-4 w-4" />
                        </AppButton>
                        <AppButton aria-label="Delete document" 
                          variant="ghost" 
                          size="sm" 
                          onClick={() => handleDelete(file)}
                          className="text-danger-text hover:text-danger-text hover:bg-danger-soft"
                          title="Delete document"
                        >
                          <Trash2 className="h-4 w-4" />
                        </AppButton>
                      </div>
                    </AppTableCell>
                  </AppTableRow>
                ))
              )}
            </AppTableBody>
          </AppTable>
        </div>
      </div>
    </div>
  );
}
