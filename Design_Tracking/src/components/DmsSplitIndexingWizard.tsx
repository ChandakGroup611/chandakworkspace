"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Upload,
  FileText,
  Layers,
  FolderTree,
  Tag,
  CheckCircle2,
  AlertCircle,
  X,
  Plus,
  Eye,
  Download,
  Split,
  Files,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Maximize2,
  ShieldCheck,
  Calendar,
  Database,
  ExternalLink
} from "lucide-react";
import { AppCard, AppCardContent, AppCardHeader, AppCardTitle } from "@/components/ui/AppCard";
import {
  DmsDocTypeItem,
  DmsEligiblePrincipal,
  DmsFolderNode,
  addDmsDocumentAction,
  checkFolderDuplicateFileAction,
  fetchDocTypesAndFieldsAction,
  fetchFolderEligiblePrincipalsAction,
  createDocTypeAction
} from "@/lib/actions/dms-core";
import { parseAutoIndexFilename, type AutoIndexSeparator } from "@/lib/dms/auto-index";
import { formatSizeWithPages, isDocumentNumberField } from "@/lib/dms/format";
import { confirmDiscardChanges } from "@/lib/navigation/list-state";
import { toast } from "react-toastify";

async function detectClientPageCount(file: File): Promise<number | null> {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (!isPdf) return null;
  try {
    const { PDFDocument } = await import("pdf-lib");
    const bytes = await file.arrayBuffer();
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const count = doc.getPageCount();
    return Number.isFinite(count) && count > 0 ? count : null;
  } catch {
    return null;
  }
}

export type IndexingMode = "SINGLE" | "BATCH" | "SPLIT_PDF";

export interface DmsSplitIndexingWizardProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  targetFolder: DmsFolderNode | null;
  onDocumentIndexed?: () => void;
}

interface StagedFileItem {
  id: string;
  file: File;
  previewUrl: string;
  title: string;
  referenceNumber: string;
  docTypeId: string;
  pageCount: number | null;
  pageRanges?: string;
  fieldValues: Record<string, any>;
  isUploaded: boolean;
  uploadStatus: "queued" | "uploading" | "uploaded" | "error";
  uploadError?: string;
}

export const DmsSplitIndexingWizard: React.FC<DmsSplitIndexingWizardProps> = ({
  isOpen,
  onClose,
  workspaceId,
  targetFolder,
  onDocumentIndexed,
}) => {
  const [mode, setMode] = useState<IndexingMode>("SINGLE");
  const [docTypes, setDocTypes] = useState<DmsDocTypeItem[]>([]);
  const [allDocTypes, setAllDocTypes] = useState<DmsDocTypeItem[]>([]);
  const [designDepartments, setDesignDepartments] = useState<{ id: string; code: string; name: string }[]>([]);
  const [userDepartmentId, setUserDepartmentId] = useState<string | null>(null);
  const [userDepartmentName, setUserDepartmentName] = useState<string | null>(null);
  const [isAdminUser, setIsAdminUser] = useState<boolean>(false);
  const [selectedDeptFilter, setSelectedDeptFilter] = useState<string>("MINE");
  const [selectedDocTypeId, setSelectedDocTypeId] = useState<string>("");
  const [stagedFiles, setStagedFiles] = useState<StagedFileItem[]>([]);
  const [activeFileIndex, setActiveFileIndex] = useState<number>(0);

  // Quick Add Document Type Master Modal State
  const [showAddDocTypeModal, setShowAddDocTypeModal] = useState<boolean>(false);
  const [newDocTypeName, setNewDocTypeName] = useState<string>("");
  const [newDocTypeCode, setNewDocTypeCode] = useState<string>("");
  const [newDocTypeDesc, setNewDocTypeDesc] = useState<string>("");
  const [newDocTypeCommon, setNewDocTypeCommon] = useState<boolean>(false);
  const [newDocTypeDeptIds, setNewDocTypeDeptIds] = useState<string[]>([]);
  const [isCreatingDocType, setIsCreatingDocType] = useState<boolean>(false);

  // Dynamic Metadata Form State
  const [docTitle, setDocTitle] = useState<string>("");
  const [docReferenceNumber, setDocReferenceNumber] = useState<string>("");
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, any>>({});
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [previewZoom, setPreviewZoom] = useState<number>(1);

  // Page split ranges for SPLIT_PDF mode
  const [splitPageRanges, setSplitPageRanges] = useState<string>("1-5");

  // Document-level RBAC (filtered to folder-eligible users & roles)
  const [eligiblePrincipals, setEligiblePrincipals] = useState<DmsEligiblePrincipal[]>([]);
  const [docRbacGrants, setDocRbacGrants] = useState<
    { key: string; userId?: string; roleCode?: string; label: string; canView: boolean; canEdit: boolean; canDownload: boolean; canManage: boolean }[]
  >([]);
  const [selectedPrincipalKey, setSelectedPrincipalKey] = useState<string>("");
  const [dupInfo, setDupInfo] = useState<{ exists: boolean; currentVersionNo?: number; title?: string } | null>(null);
  const [whatChanged, setWhatChanged] = useState<string>("");
  const [remark, setRemark] = useState<string>("");
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Hydrate doc types and custom field definitions
  useEffect(() => {
    if (isOpen) {
      const loadSchema = async () => {
        const [res, elig] = await Promise.all([
          fetchDocTypesAndFieldsAction(workspaceId, { filterForDepartment: true }),
          targetFolder?.id ? fetchFolderEligiblePrincipalsAction(targetFolder.id) : Promise.resolve(null),
        ]);
        if (res.success) {
          const all = res.allDocTypes || res.docTypes || [];
          const scoped = res.docTypes || [];
          setAllDocTypes(all);
          setDesignDepartments(res.departments || []);
          setUserDepartmentId(res.userDepartmentId || null);
          setUserDepartmentName(res.userDepartmentName || null);
          setIsAdminUser(Boolean(res.isAdmin));
          const initialDeptMode = res.userDepartmentId ? "MINE" : "ALL";
          setSelectedDeptFilter(initialDeptMode);
          if (res.userDepartmentId) {
            setNewDocTypeDeptIds([res.userDepartmentId]);
          }
          const initialList =
            res.isAdmin && initialDeptMode === "MINE" && res.userDepartmentId
              ? all.filter((dt) => dt.isCommon || (dt.departmentIds || []).includes(res.userDepartmentId!))
              : scoped;
          setDocTypes(initialList);
          if (initialList.length > 0) {
            setSelectedDocTypeId(initialList[0].id);
          } else if (scoped.length > 0) {
            setDocTypes(scoped);
            setSelectedDocTypeId(scoped[0].id);
          }
        }
        if (elig && elig.success) {
          setEligiblePrincipals(elig.principals || []);
        } else {
          setEligiblePrincipals([]);
        }
        setDocRbacGrants([]);
      };
      loadSchema();
    }
  }, [isOpen, workspaceId, targetFolder?.id]);

  // Keep visible doc types synchronized when Admin switches department filter
  const visibleDocTypes = React.useMemo(() => {
    if (!isAdminUser) return docTypes;
    if (selectedDeptFilter === "ALL") return allDocTypes;
    const deptId = selectedDeptFilter === "MINE" ? userDepartmentId : selectedDeptFilter;
    if (!deptId) return allDocTypes;
    return allDocTypes.filter((dt) => dt.isCommon || (dt.departmentIds || []).includes(deptId));
  }, [isAdminUser, docTypes, allDocTypes, selectedDeptFilter, userDepartmentId]);

  useEffect(() => {
    if (visibleDocTypes.length > 0 && !visibleDocTypes.some((d) => d.id === selectedDocTypeId)) {
      setSelectedDocTypeId(visibleDocTypes[0].id);
    }
  }, [visibleDocTypes, selectedDocTypeId]);

  // Handle Quick Create Document Type Master
  const handleCreateDocTypeMaster = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newDocTypeName.trim()) return;

    setIsCreatingDocType(true);
    try {
      const res = await createDocTypeAction({
        name: newDocTypeName.trim(),
        code: newDocTypeCode.trim() || undefined,
        description: newDocTypeDesc.trim() || undefined,
        workspaceId,
        departmentIds: newDocTypeDeptIds,
        isCommon: newDocTypeCommon,
      });

      if (res.success && res.docType) {
        const created = res.docType;
        // 1. Immediately reflect in dropdown list
        setAllDocTypes((prev) => (prev.some((d) => d.id === created.id) ? prev : [...prev, created]));
        setDocTypes((prev) => {
          const exists = prev.some((d) => d.id === created.id || d.code === created.code);
          return exists ? prev : [...prev, created];
        });
        // 2. Immediately select the newly created document type
        setSelectedDocTypeId(created.id);
        // 3. Update staged file if active
        setStagedFiles((prev) => {
          if (!prev[activeFileIndex]) return prev;
          const copy = [...prev];
          copy[activeFileIndex] = { ...copy[activeFileIndex], docTypeId: created.id };
          return copy;
        });

        // 4. Reset & Close
        setShowAddDocTypeModal(false);
        setNewDocTypeName("");
        setNewDocTypeCode("");
        setNewDocTypeDesc("");
        setNewDocTypeCommon(false);
        setNewDocTypeDeptIds(userDepartmentId ? [userDepartmentId] : []);
      } else {
        toast.info(res.error || "Failed to create document type master");
      }
    } catch (err: any) {
      toast.info(err.message || "Failed to create document type master");
    } finally {
      setIsCreatingDocType(false);
    }
  };

  // Handle local file drop / staging (supports single & multi-file upload with PDF page detection)
  const handleFileSelect = (files: FileList | null) => {
    if (!files || files.length === 0) return;

    const effectiveMode: IndexingMode = files.length > 1 && mode === "SINGLE" ? "BATCH" : mode;
    if (effectiveMode !== mode) {
      setMode(effectiveMode);
    }

    const newItems: StagedFileItem[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const previewUrl = URL.createObjectURL(file);
      const cleanTitle = file.name
        .replace(/\.[^/.]+$/, "")
        .replace(/[-_]+/g, " ")
        .trim();

      newItems.push({
        id: `staged-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${i}`,
        file,
        previewUrl,
        title: cleanTitle,
        referenceNumber: "",
        docTypeId: selectedDocTypeId || (docTypes[0]?.id ?? ""),
        pageCount: null,
        fieldValues: {},
        isUploaded: false,
        uploadStatus: "queued",
      });
    }

    // Async PDF page count detection per file
    newItems.forEach((item) => {
      void detectClientPageCount(item.file).then((pages) => {
        if (pages == null) return;
        setStagedFiles((curr) =>
          curr.map((sf) => (sf.id === item.id ? { ...sf, pageCount: pages } : sf))
        );
      });
    });

    setStagedFiles((prev) => {
      const next = effectiveMode === "BATCH" ? [...prev, ...newItems] : newItems.slice(0, 1);
      const nextActiveIdx = effectiveMode === "BATCH" ? prev.length : 0;
      const focusItem = next[nextActiveIdx];
      setActiveFileIndex(nextActiveIdx);
      if (focusItem) {
        setDocTitle(focusItem.title);
        setDocReferenceNumber(focusItem.referenceNumber || "");
        if (focusItem.docTypeId) setSelectedDocTypeId(focusItem.docTypeId);
        setCustomFieldValues(focusItem.fieldValues || {});
        setWhatChanged("");
        setRemark("");
        if (targetFolder?.id) {
          checkFolderDuplicateFileAction({ folderId: targetFolder.id, fileName: focusItem.file.name }).then((r) => {
            if (r.success && r.exists) setDupInfo({ exists: true, currentVersionNo: r.currentVersionNo, title: r.title });
            else setDupInfo({ exists: false });
          });
        }
      }
      return next;
    });
  };

  const activeStagedFile = stagedFiles[activeFileIndex] || null;
  const currentDocType = docTypes.find((dt) => dt.id === selectedDocTypeId);
  const [autoSep, setAutoSep] = useState<AutoIndexSeparator>("_");
  const [autoPattern, setAutoPattern] = useState("docType,title");

  const handleDownloadActiveFile = () => {
    if (activeStagedFile?.file) {
      const a = document.createElement("a");
      a.href = activeStagedFile.previewUrl;
      a.download = activeStagedFile.file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  const handleClose = (skipConfirm = false) => {
    const hasPending = stagedFiles.some((sf) => !sf.isUploaded);
    if (!skipConfirm && hasPending && !confirmDiscardChanges(true, "Discard staged uploads that haven't been saved yet?")) {
      return;
    }
    for (const sf of stagedFiles) {
      if (sf.previewUrl) URL.revokeObjectURL(sf.previewUrl);
    }
    setStagedFiles([]);
    setActiveFileIndex(0);
    setDocTitle("");
    setDocReferenceNumber("");
    setCustomFieldValues({});
    setSplitPageRanges("1-5");
    setDupInfo(null);
    setWhatChanged("");
    setRemark("");
    setPreviewZoom(1);
    setDocRbacGrants([]);
    setSelectedPrincipalKey("");
    setShowAddDocTypeModal(false);
    setMode("SINGLE");
    onClose();
  };

  // Build FormData for one staged document item (1 individual record per file)
  const buildItemFormData = (
    item: StagedFileItem,
    overrideTitle?: string,
    overrideDocTypeId?: string,
    overrideFields?: Record<string, any>,
    overrideRefNo?: string
  ) => {
    const fd = new FormData();
    fd.append("file", item.file);
    fd.append("folderId", targetFolder!.id);
    fd.append("docTypeId", overrideDocTypeId || item.docTypeId || selectedDocTypeId);
    fd.append("title", (overrideTitle ?? item.title).trim() || item.file.name);
    const refVal = (overrideRefNo ?? item.referenceNumber ?? "").trim();
    if (refVal) fd.append("referenceNumber", refVal);
    fd.append("fieldValues", JSON.stringify(overrideFields ?? item.fieldValues ?? {}));
    if (item.pageCount != null && item.pageCount > 0) {
      fd.append("pageCount", String(item.pageCount));
    }
    if (mode === "SPLIT_PDF") {
      fd.append("splitPageRanges", splitPageRanges.trim());
    }
    if (docRbacGrants.length > 0) {
      fd.append(
        "documentPermissions",
        JSON.stringify(
          docRbacGrants.map((g) => ({
            user_id: g.userId || null,
            role_code: g.roleCode || null,
            can_view: g.canView,
            can_edit: g.canEdit,
            can_download: g.canDownload,
            can_manage: g.canManage,
            can_delete: g.canManage,
          }))
        )
      );
    }
    return fd;
  };

  const validateRequiredFields = (docTypeId: string, values: Record<string, any>) => {
    const activeFieldDefs = docTypes.find((d) => d.id === docTypeId)?.fieldDefinitions || [];
    for (const f of activeFieldDefs) {
      if (isDocumentNumberField(f)) continue; // Issue 3A: Document Number is always optional
      const val = values[f.id] ?? values[f.fieldKey];
      if (f.isRequired && !String(val ?? "").trim()) {
        return `"${f.fieldLabel}" is required.`;
      }
    }
    return null;
  };

  // Switch active staged file while saving current edits back to item
  const selectStagedIndex = (nextIdx: number) => {
    setStagedFiles((prev) =>
      prev.map((sf, idx) =>
        idx === activeFileIndex
          ? { ...sf, title: docTitle, referenceNumber: docReferenceNumber, docTypeId: selectedDocTypeId, fieldValues: customFieldValues }
          : sf
      )
    );
    const clamped = Math.max(0, Math.min(stagedFiles.length - 1, nextIdx));
    setActiveFileIndex(clamped);
    const target = stagedFiles[clamped];
    if (target) {
      setDocTitle(target.title);
      setDocReferenceNumber(target.referenceNumber || "");
      if (target.docTypeId) setSelectedDocTypeId(target.docTypeId);
      setCustomFieldValues(target.fieldValues || {});
      setWhatChanged("");
      setRemark("");
      if (targetFolder?.id) {
        checkFolderDuplicateFileAction({ folderId: targetFolder.id, fileName: target.file.name }).then((r) =>
          setDupInfo(r.success ? { exists: r.exists, currentVersionNo: r.currentVersionNo, title: r.title } : null)
        );
      }
    }
  };

  // Upload & index ALL remaining queued/failed files in Multi-Document mode (1 individual record per file)
  const handleBatchUploadAll = async () => {
    if (!targetFolder) return;
    const snapshot = stagedFiles.map((sf, idx) =>
      idx === activeFileIndex
        ? { ...sf, title: docTitle, referenceNumber: docReferenceNumber, docTypeId: selectedDocTypeId, fieldValues: customFieldValues }
        : sf
    );
    setStagedFiles(snapshot);

    const pending = snapshot.filter((sf) => !sf.isUploaded);
    if (pending.length === 0) return;

    for (const item of pending) {
      if (!item.title.trim()) {
        toast.info(`Title is required for "${item.file.name}".`);
        return;
      }
      const err = validateRequiredFields(item.docTypeId || selectedDocTypeId, item.fieldValues || {});
      if (err) {
        toast.info(`${item.file.name}: ${err}`);
        return;
      }
    }

    setIsSubmitting(true);
    setBatchProgress({ done: 0, total: pending.length });
    let succeeded = 0;
    let failed = 0;

    try {
      for (const item of pending) {
        setStagedFiles((curr) =>
          curr.map((sf) => (sf.id === item.id ? { ...sf, uploadStatus: "uploading", uploadError: undefined } : sf))
        );
        try {
          const fd = buildItemFormData(item);
          const res = await addDmsDocumentAction(fd);
          if (res.success) {
            succeeded++;
            setStagedFiles((curr) =>
              curr.map((sf) => (sf.id === item.id ? { ...sf, isUploaded: true, uploadStatus: "uploaded", uploadError: undefined } : sf))
            );
          } else {
            failed++;
            setStagedFiles((curr) =>
              curr.map((sf) => (sf.id === item.id ? { ...sf, uploadStatus: "error", uploadError: res.error || "Upload failed" } : sf))
            );
          }
        } catch (err: any) {
          failed++;
          setStagedFiles((curr) =>
            curr.map((sf) => (sf.id === item.id ? { ...sf, uploadStatus: "error", uploadError: err?.message || "Upload failed" } : sf))
          );
        }
        setBatchProgress({ done: succeeded + failed, total: pending.length });
      }

      if (succeeded > 0 && onDocumentIndexed) onDocumentIndexed();

      if (failed === 0) {
        toast.success(`Uploaded and indexed ${succeeded} individual document record${succeeded === 1 ? "" : "s"}.`);
        handleClose(true);
      } else {
        toast.warning(`Uploaded ${succeeded} of ${pending.length} documents. ${failed} failed — review error badges and click Retry.`);
      }
    } finally {
      setIsSubmitting(false);
      setBatchProgress(null);
    }
  };

  // Commit Indexing Action (active single item or split)
  const handleCommitIndexing = async () => {
    if (!activeStagedFile || !targetFolder) {
      toast.info("Please select a valid folder and staged file.");
      return;
    }
    if (!docTitle.trim()) {
      toast.info("Document title is required.");
      return;
    }
    if (mode === "SPLIT_PDF") {
      if (!activeStagedFile.file.name.toLowerCase().endsWith(".pdf")) {
        toast.info("Split PDF Set requires a .pdf file.");
        return;
      }
      if (!splitPageRanges.trim()) {
        toast.info("Enter page ranges to split (e.g. 1-5, 6-10).");
        return;
      }
    }
    const reqErr = validateRequiredFields(selectedDocTypeId, customFieldValues);
    if (reqErr) {
      toast.info(reqErr);
      return;
    }

    setIsSubmitting(true);
    try {
      const formData = buildItemFormData(activeStagedFile, docTitle, selectedDocTypeId, customFieldValues, docReferenceNumber);
      if (dupInfo?.exists) {
        if (!whatChanged.trim() || !remark.trim()) {
          toast.info("Enter both 'What changed in document' and 'Remark' for the new version.");
          setIsSubmitting(false);
          return;
        }
        formData.append("whatChanged", whatChanged.trim());
        formData.append("remark", remark.trim());
      }

      setStagedFiles((curr) =>
        curr.map((sf, idx) => (idx === activeFileIndex ? { ...sf, uploadStatus: "uploading", uploadError: undefined } : sf))
      );
      const res = await addDmsDocumentAction(formData);

      if (res.success) {
        if (onDocumentIndexed) onDocumentIndexed();
        if (mode === "BATCH") {
          const nextQueuedIdx = stagedFiles.findIndex((sf, idx) => idx !== activeFileIndex && !sf.isUploaded);
          setStagedFiles((curr) =>
            curr.map((sf, idx) =>
              idx === activeFileIndex
                ? { ...sf, title: docTitle, referenceNumber: docReferenceNumber, docTypeId: selectedDocTypeId, fieldValues: customFieldValues, isUploaded: true, uploadStatus: "uploaded" }
                : sf
            )
          );
          if (nextQueuedIdx !== -1) {
            selectStagedIndex(nextQueuedIdx);
          } else {
            handleClose(true);
          }
        } else {
          handleClose(true);
        }
        toast.success(
          res.isNewVersion
            ? `Uploaded v${res.versionNo} (previous version locked, new version is live).`
            : res.approvalStatus === "PENDING"
            ? "Document added (v1). It is waiting for QC approval."
            : "Document added (v1)."
        );
      } else {
        setStagedFiles((curr) =>
          curr.map((sf, idx) => (idx === activeFileIndex ? { ...sf, uploadStatus: "error", uploadError: res.error || "Failed to index document" } : sf))
        );
        toast.error(res.error || "Failed to index document");
      }
    } catch (err: any) {
      console.error("Indexing error:", err);
      toast.info(err.message || "Failed to index document");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-background/95 flex flex-col overflow-hidden animate-in fade-in duration-150">
      {/* 1. TOP HEADER & MODE SWITCHER */}
      <header className="h-14 border-b border-border bg-surface px-6 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-lg bg-accent-soft border border-border-active flex items-center justify-center text-primary shrink-0">
            <Upload className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <span>Split-screen document indexing studio</span>
              <span className="text-xs font-normal text-muted-foreground">
                in <strong className="font-semibold text-foreground">{targetFolder?.name || "Root"}</strong>
              </span>
            </h2>
            <p className="text-xs font-mono text-muted-foreground">{targetFolder?.path || "chandak.root"}</p>
          </div>
        </div>

        {/* 3-Mode Pill Selector */}
        <div className="flex items-center bg-surface border border-border rounded-lg p-1">
          <button type="button"
            onClick={() => setMode("SINGLE")}
            className={`flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md transition-all ${
              mode === "SINGLE"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Single file</span>
          </button>
          <button type="button"
            onClick={() => setMode("BATCH")}
            className={`flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md transition-all ${
              mode === "BATCH"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Files className="h-3.5 w-3.5" />
            <span>Batch queue</span>
          </button>
          <button type="button"
            onClick={() => setMode("SPLIT_PDF")}
            className={`flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md transition-all ${
              mode === "SPLIT_PDF"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Split className="h-3.5 w-3.5" />
            <span>Split PDF set</span>
          </button>
        </div>

        <button aria-label="Close" type="button"
          onClick={() => handleClose()}
          className="p-2 hover:bg-surface rounded-lg text-muted-foreground hover:text-foreground transition-colors"
        >
          <X className="h-5 w-5" />
        </button>
      </header>

      {/* 2. DUAL-LANE SPLIT SCREEN WORKSPACE */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
        {/* LEFT LANE: DYNAMIC METADATA INDEXING FORM */}
        <div className="w-full md:w-[480px] lg:w-[520px] border-r border-border bg-surface flex flex-col shrink-0 overflow-y-auto">
          <div className="p-6 space-y-6">
            {/* File Drop Stage / Queue Indicator */}
            {stagedFiles.length === 0 ? (
              <div
                onClick={() => fileInputRef.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                className="border-2 border-dashed border-border hover:border-border-active rounded-lg p-8 text-center cursor-pointer bg-surface/50 hover:bg-accent-soft transition-all group"
              >
                <Upload className="h-8 w-8 mx-auto text-muted-foreground group-hover:text-primary transition-colors" />
                <h4 className="text-xs font-semibold text-foreground mt-2">
                  Select or drop {mode === "SPLIT_PDF" ? "a PDF to split" : "one or multiple documents"} here
                </h4>
                <p className="text-xs text-muted-foreground mt-1">
                  PDF, DWG CAD, XLSX, DOCX, PNG (up to 28MB each • multiple files supported)
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple={mode !== "SPLIT_PDF"}
                  onChange={(e) => handleFileSelect(e.target.files)}
                  className="hidden"
                />
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="p-3.5 bg-surface border border-border rounded-lg flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-lg bg-accent-soft border border-border-active flex items-center justify-center text-primary shrink-0">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground truncate">
                        {activeStagedFile?.file.name}
                      </p>
                      <p className="text-xs text-muted-foreground font-mono">
                        {formatSizeWithPages(activeStagedFile?.file.size, activeStagedFile?.pageCount)}
                        {stagedFiles.length > 1 && ` • ${activeFileIndex + 1} of ${stagedFiles.length}`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {stagedFiles.length > 1 && (
                      <div className="flex items-center gap-1 mr-1">
                        <button aria-label="Previous" type="button"
                          onClick={() => selectStagedIndex(activeFileIndex - 1)}
                          disabled={activeFileIndex === 0}
                          className="p-1 hover:bg-surface rounded-md disabled:opacity-30"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button aria-label="Next" type="button"
                          onClick={() => selectStagedIndex(activeFileIndex + 1)}
                          disabled={activeFileIndex === stagedFiles.length - 1}
                          className="p-1 hover:bg-surface rounded-md disabled:opacity-30"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                    <button aria-label="Clear staged files" type="button"
                      onClick={() => {
                        setStagedFiles([]);
                        setActiveFileIndex(0);
                      }}
                      className="p-1.5 hover:bg-surface text-muted-foreground hover:text-danger-text rounded-md"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Multi-Document Line Items List */}
                {(mode === "BATCH" || stagedFiles.length > 1) && (
                  <div className="rounded-lg border border-border bg-sunken/40 p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        Document line items ({stagedFiles.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline cursor-pointer"
                      >
                        <Plus className="h-3 w-3" /> Add more files
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        onChange={(e) => handleFileSelect(e.target.files)}
                        className="hidden"
                      />
                    </div>
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {stagedFiles.map((item, idx) => {
                        const isActive = idx === activeFileIndex;
                        return (
                          <div
                            key={item.id}
                            onClick={() => selectStagedIndex(idx)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                selectStagedIndex(idx);
                              }
                            }}
                            className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                              isActive
                                ? "border-primary bg-surface shadow-xs"
                                : "border-border bg-surface/60 hover:bg-surface"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-muted-foreground shrink-0">#{idx + 1}</span>
                                <span className="font-semibold text-foreground truncate">{item.title || item.file.name}</span>
                              </div>
                              <div className="text-xs font-mono text-muted-foreground truncate">
                                {item.file.name} &bull; {formatSizeWithPages(item.file.size, item.pageCount)}
                                {item.referenceNumber ? ` • Ref: ${item.referenceNumber}` : ""}
                              </div>
                              {item.uploadStatus === "error" && item.uploadError && (
                                <div className="text-xs text-danger-text truncate">{item.uploadError}</div>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span
                                className={`px-1.5 py-0.5 rounded text-xs font-semibold ${
                                  item.uploadStatus === "uploaded"
                                    ? "bg-success-soft text-success-text"
                                    : item.uploadStatus === "error"
                                    ? "bg-danger-soft text-danger-text"
                                    : item.uploadStatus === "uploading"
                                    ? "bg-info-soft text-info-text"
                                    : "bg-sunken text-muted-foreground"
                                }`}
                              >
                                {item.uploadStatus === "uploaded"
                                  ? "Uploaded"
                                  : item.uploadStatus === "error"
                                  ? "Failed"
                                  : item.uploadStatus === "uploading"
                                  ? "Uploading…"
                                  : "Queued"}
                              </span>
                              {!item.isUploaded && !isSubmitting && (
                                <button
                                  type="button"
                                  aria-label={`Remove ${item.file.name}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    URL.revokeObjectURL(item.previewUrl);
                                    const filtered = stagedFiles.filter((x) => x.id !== item.id);
                                    setStagedFiles(filtered);
                                    if (filtered.length > 0) {
                                      const nextI = Math.min(activeFileIndex, filtered.length - 1);
                                      setActiveFileIndex(nextI);
                                      setDocTitle(filtered[nextI].title);
                                      setDocReferenceNumber(filtered[nextI].referenceNumber || "");
                                      setSelectedDocTypeId(filtered[nextI].docTypeId || selectedDocTypeId);
                                      setCustomFieldValues(filtered[nextI].fieldValues || {});
                                    } else {
                                      setActiveFileIndex(0);
                                    }
                                  }}
                                  className="p-0.5 text-muted-foreground hover:text-danger-text"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {batchProgress && (
                      <div className="text-xs font-medium text-primary">
                        Uploading {batchProgress.done} of {batchProgress.total} documents…
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* SPLIT PDF SETTINGS (If mode === 'SPLIT_PDF') */}
            {mode === "SPLIT_PDF" && (
              <div className="p-4 bg-primary/5 border border-primary/20 rounded-lg space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-primary flex items-center gap-1.5">
                    <Split className="h-3.5 w-3.5" />
                    <span>Page range specification</span>
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Specify page range for this document dossier (e.g., 1-5, 6-10, or 12).
                </p>
                <input
                  type="text"
                  value={splitPageRanges}
                  onChange={(e) => setSplitPageRanges(e.target.value)}
                  placeholder="e.g. 1-5"
                  className="w-full text-xs font-mono rounded-lg bg-surface border border-border px-3 py-1.5 text-foreground focus:ring-1 focus:ring-primary"
                />
              </div>
            )}

            {/* Core Metadata Fields */}
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Document type set *
                    </label>
                    {userDepartmentName && (
                      <span className="text-xs px-1.5 py-0.5 rounded bg-accent-soft text-accent-soft-text border border-border truncate">
                        {userDepartmentName}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAddDocTypeModal(true)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline hover:brightness-110 cursor-pointer shrink-0"
                    title="Add new document type master"
                  >
                    <Plus className="h-3 w-3 stroke-[2.5]" />
                    <span>Add master</span>
                  </button>
                </div>
                {isAdminUser && designDepartments.length > 0 && (
                  <div className="mt-1.5">
                    <select
                      aria-label="Filter document type set by department"
                      value={selectedDeptFilter}
                      onChange={(e) => setSelectedDeptFilter(e.target.value)}
                      className="w-full text-xs rounded-md bg-surface border border-border px-2 py-1 text-muted-foreground"
                    >
                      {userDepartmentId && (
                        <option value="MINE">My Department ({userDepartmentName})</option>
                      )}
                      <option value="ALL">All departments (admin view)</option>
                      {designDepartments.map((dd) => (
                        <option key={dd.id} value={dd.id}>
                          Department: {dd.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="flex items-center gap-1.5 mt-1.5">
                  <select
                    value={selectedDocTypeId}
                    onChange={(e) => setSelectedDocTypeId(e.target.value)}
                    className="flex-1 text-xs font-medium rounded-lg bg-surface border border-border p-2.5 text-foreground focus:ring-1 focus:ring-ring"
                  >
                    {visibleDocTypes.map((dt) => (
                      <option key={dt.id} value={dt.id}>
                        {dt.name} ({dt.code})
                      </option>
                    ))}
                  </select>
                  <button aria-label="Create new document type master"
                    type="button"
                    onClick={() => setShowAddDocTypeModal(true)}
                    className="p-2.5 rounded-lg border border-border bg-surface hover:bg-surface/80 text-foreground shrink-0 cursor-pointer"
                    title="Create new document type master"
                  >
                    <Plus className="h-4 w-4 text-primary" />
                  </button>
                </div>
                {!isAdminUser && !userDepartmentId && (
                  <p className="text-xs text-warning-text mt-1">
                    No Design department is assigned to your account yet — showing common document types only.
                  </p>
                )}
              </div>

              {activeStagedFile && (
                <div className="rounded-lg border border-border bg-surface/60 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">Auto-index from filename</span>
                    <button
                      type="button"
                      onClick={() => {
                        const parsed = parseAutoIndexFilename(
                          activeStagedFile.file.name,
                          autoSep,
                          autoPattern.split(",").map((s) => s.trim())
                        );
                        if (parsed.title) setDocTitle(parsed.title);
                        if (parsed.referenceNumber) setDocReferenceNumber(parsed.referenceNumber);
                        if (parsed.docTypeCode) {
                          const dt = docTypes.find(
                            (d) => d.code.toLowerCase() === parsed.docTypeCode!.toLowerCase()
                          );
                          if (dt) setSelectedDocTypeId(dt.id);
                        }
                        if (Object.keys(parsed.fields).length > 0) {
                          setCustomFieldValues((prev) => ({ ...prev, ...parsed.fields }));
                        }
                        toast.success("Applied filename parts");
                      }}
                      className="px-2 py-0.5 rounded bg-primary text-primary-foreground text-xs font-semibold"
                    >
                      Apply
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Filename separator"
                      value={autoSep}
                      onChange={(e) => setAutoSep(e.target.value as AutoIndexSeparator)}
                      className="rounded border border-border bg-background px-2 py-1 text-xs"
                    >
                      <option value="_">_ (Underscore)</option>
                      <option value="-">- (Hyphen)</option>
                      <option value=".">. (Dot)</option>
                    </select>
                    <input
                      value={autoPattern}
                      onChange={(e) => setAutoPattern(e.target.value)}
                      placeholder="docType,title,ignore"
                      className="flex-1 min-w-0 rounded border border-border bg-background px-2 py-1 text-xs"
                      title="Comma-separated roles (max 5 parts): docType, title, ignore, or fieldId"
                    />
                  </div>
                </div>
              )}

              {dupInfo?.exists && (
                <div className="rounded-lg border border-warning-border bg-warning-soft/50 p-3 space-y-2.5">
                  <div className="text-xs font-semibold text-warning-text">
                    Existing document detected (v{dupInfo.currentVersionNo}). Uploading will lock v{dupInfo.currentVersionNo} and make v{(dupInfo.currentVersionNo || 1) + 1} live.
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-foreground">What changed in document *</label>
                    <input
                      type="text"
                      required
                      value={whatChanged}
                      onChange={(e) => setWhatChanged(e.target.value)}
                      placeholder="Describe changes from previous version…"
                      className="w-full mt-1 text-xs rounded-md bg-surface border border-border px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-foreground">Remark *</label>
                    <input
                      type="text"
                      required
                      value={remark}
                      onChange={(e) => setRemark(e.target.value)}
                      placeholder="Enter remark for audit history…"
                      className="w-full mt-1 text-xs rounded-md bg-surface border border-border px-2.5 py-1.5"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  Document title / dossier label *
                </label>
                <input
                  type="text"
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="e.g. Tower a - g+10 structural general arrangement"
                  className="w-full mt-1.5 text-xs rounded-lg bg-surface border border-border p-2.5 text-foreground focus:ring-1 focus:ring-ring"
                />
              </div>

              <div>
                <label htmlFor="dms-doc-reference-number" className="text-xs font-semibold text-muted-foreground">
                  Document reference number <span className="font-normal">(Optional)</span>
                </label>
                <input
                  id="dms-doc-reference-number"
                  type="text"
                  maxLength={100}
                  value={docReferenceNumber}
                  onChange={(e) => setDocReferenceNumber(e.target.value)}
                  placeholder="e.g. CHANDAK/STR/2026/001"
                  className="w-full mt-1.5 text-xs font-mono rounded-lg bg-surface border border-border p-2.5 text-foreground focus:ring-1 focus:ring-ring"
                />
              </div>

              {/* Dynamic Index Group Schema */}
              {currentDocType?.fieldDefinitions && currentDocType.fieldDefinitions.length > 0 && (() => {
                const grouped = new Map<string, typeof currentDocType.fieldDefinitions>();
                for (const fld of currentDocType.fieldDefinitions) {
                  const gName = fld.fieldGroupName || "Indexing fields";
                  const arr = grouped.get(gName) || [];
                  arr.push(fld);
                  grouped.set(gName, arr);
                }
                return (
                  <div className="pt-3 border-t border-border space-y-4">
                    {Array.from(grouped.entries()).map(([groupName, groupFields]) => (
                      <div key={groupName} className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-foreground">
                            Index group · {groupName}
                          </span>
                          <span className="text-xs font-mono text-primary">
                            {groupFields.length} {groupFields.length === 1 ? "field" : "fields"}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {groupFields.map((field) => {
                            const requiredField = field.isRequired && !isDocumentNumberField(field);
                            return (
                              <div key={field.id} className={field.dataType === "TEXTAREA" ? "sm:col-span-2" : ""}>
                                <label className="text-xs font-medium text-foreground flex items-center gap-1">
                                  <span>{field.fieldLabel}</span>
                                  {requiredField && <span className="text-danger-text">*</span>}
                                </label>

                                {field.dataType === "DROPDOWN" && field.dropdownOptions ? (
                                  <select
                                    value={customFieldValues[field.id] ?? field.defaultValue ?? ""}
                                    onChange={(e) =>
                                      setCustomFieldValues((prev) => ({
                                        ...prev,
                                        [field.id]: e.target.value,
                                      }))
                                    }
                                    className="w-full mt-1 text-xs rounded-md bg-surface border border-border p-2 text-foreground"
                                  >
                                    <option value="">Select option…</option>
                                    {field.dropdownOptions.map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                  </select>
                                ) : field.dataType === "DATE" ? (
                                  <input
                                    type="date"
                                    value={customFieldValues[field.id] || ""}
                                    onChange={(e) =>
                                      setCustomFieldValues((prev) => ({
                                        ...prev,
                                        [field.id]: e.target.value,
                                      }))
                                    }
                                    className="w-full mt-1 text-xs rounded-md bg-surface border border-border p-2 text-foreground"
                                  />
                                ) : field.dataType === "NUMBER" ? (
                                  <input
                                    type="number"
                                    value={customFieldValues[field.id] ?? ""}
                                    onChange={(e) =>
                                      setCustomFieldValues((prev) => ({
                                        ...prev,
                                        [field.id]: e.target.value === "" ? "" : Number(e.target.value),
                                      }))
                                    }
                                    placeholder={field.placeholder || "0"}
                                    className="w-full mt-1 text-xs rounded-md bg-surface border border-border p-2 text-foreground"
                                  />
                                ) : field.dataType === "TEXTAREA" ? (
                                  <textarea
                                    rows={2}
                                    value={customFieldValues[field.id] || ""}
                                    onChange={(e) =>
                                      setCustomFieldValues((prev) => ({
                                        ...prev,
                                        [field.id]: e.target.value,
                                      }))
                                    }
                                    placeholder={field.placeholder || field.defaultValue || "Enter description…"}
                                    className="w-full mt-1 text-xs rounded-md bg-surface border border-border p-2 text-foreground"
                                  />
                                ) : field.dataType === "BOOLEAN" ? (
                                  <label className="mt-2 inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(customFieldValues[field.id])}
                                      onChange={(e) =>
                                        setCustomFieldValues((prev) => ({
                                          ...prev,
                                          [field.id]: e.target.checked,
                                        }))
                                      }
                                      className="h-4 w-4 rounded border-border accent-primary"
                                    />
                                    <span>{field.placeholder || "Yes"}</span>
                                  </label>
                                ) : (
                                  <input
                                    type="text"
                                    value={customFieldValues[field.id] || ""}
                                    onChange={(e) =>
                                      setCustomFieldValues((prev) => ({
                                        ...prev,
                                        [field.id]: e.target.value,
                                      }))
                                    }
                                    placeholder={field.placeholder || field.defaultValue || "Enter value…"}
                                    className="w-full mt-1 text-xs rounded-md bg-surface border border-border p-2 text-foreground"
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}

              {/* Document-level RBAC (filtered by folder access) */}
              <div className="pt-3 border-t border-border space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">Document access (RBAC)</span>
                  <span className="text-xs text-muted-foreground">
                    {docRbacGrants.length === 0 ? "Default: all folder users" : `${docRbacGrants.length} restricted`}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Only users and roles with access to this folder are listed. Leave empty to allow everyone in the folder.
                </p>
                {eligiblePrincipals.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Select folder user or role for document RBAC"
                      value={selectedPrincipalKey}
                      onChange={(e) => setSelectedPrincipalKey(e.target.value)}
                      className="flex-1 min-w-0 text-xs rounded-md border border-border bg-surface px-2 py-1.5"
                    >
                      <option value="">Choose folder user or role…</option>
                      {eligiblePrincipals
                        .filter((p) => !docRbacGrants.some((g) => g.key === p.key))
                        .map((p) => (
                          <option key={p.key} value={p.key}>
                            {p.label}{p.email ? ` (${p.email})` : ""}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      disabled={!selectedPrincipalKey}
                      onClick={() => {
                        const p = eligiblePrincipals.find((x) => x.key === selectedPrincipalKey);
                        if (!p) return;
                        setDocRbacGrants((prev) => [
                          ...prev,
                          { key: p.key, userId: p.userId, roleCode: p.roleCode, label: p.label, canView: true, canEdit: false, canDownload: true, canManage: false },
                        ]);
                        setSelectedPrincipalKey("");
                      }}
                      className="px-2.5 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50"
                    >
                      Add
                    </button>
                  </div>
                )}
                {docRbacGrants.length > 0 && (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {docRbacGrants.map((g, idx) => (
                      <div key={g.key} className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-md border border-border bg-surface text-xs">
                        <span className="font-medium truncate max-w-[140px]">{g.label}</span>
                        <div className="flex items-center gap-2">
                          {(
                            [
                              ["canView", "View"],
                              ["canEdit", "Edit"],
                              ["canDownload", "Download"],
                              ["canManage", "Manage"],
                            ] as const
                          ).map(([k, lbl]) => (
                            <label key={k} className="inline-flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={g[k]}
                                onChange={(e) =>
                                  setDocRbacGrants((prev) =>
                                    prev.map((row, i) => (i === idx ? { ...row, [k]: e.target.checked } : row))
                                  )
                                }
                              />
                              <span>{lbl}</span>
                            </label>
                          ))}
                          <button
                            type="button"
                            onClick={() => setDocRbacGrants((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-danger-text hover:underline"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Quality Control gate: set on the folder, not by the uploader */}
              <div className="pt-3 border-t border-border">
                <div className="text-xs font-semibold text-foreground">QC approval</div>
                <p className="text-xs text-muted-foreground">
                  {targetFolder?.approvalRequired
                    ? "This folder needs QC approval. Until a QC approver signs off, only you and QC approvers can see the document."
                    : "This folder does not need QC approval. The document is available as soon as it is added."}
                </p>
              </div>
            </div>
          </div>

          {/* Action Footer */}
          <div className="mt-auto p-4 bg-surface border-t border-border flex flex-wrap items-center justify-end gap-2">
            <button type="button"
              onClick={() => handleClose()}
              className="px-4 py-2 text-xs font-semibold rounded-lg border border-border hover:bg-surface text-muted-foreground"
            >
              Cancel
            </button>
            {mode === "BATCH" && stagedFiles.filter((f) => !f.isUploaded).length > 1 && (
              <button
                type="button"
                onClick={handleBatchUploadAll}
                disabled={isSubmitting}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-primary bg-accent-soft text-primary hover:brightness-95 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
              >
                <Files className="h-4 w-4" />
                <span>
                  {isSubmitting && batchProgress
                    ? `Uploading ${batchProgress.done}/${batchProgress.total}…`
                    : `Upload All (${stagedFiles.filter((f) => !f.isUploaded).length} Docs)`}
                </span>
              </button>
            )}
            <button type="button"
              onClick={handleCommitIndexing}
              disabled={!activeStagedFile || isSubmitting || !docTitle.trim() || (!!dupInfo?.exists && (!whatChanged.trim() || !remark.trim()))}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-primary text-primary-foreground hover:brightness-110 shadow-xs disabled:opacity-50 flex items-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {isSubmitting && !batchProgress
                  ? "Indexing..."
                  : mode === "BATCH" && stagedFiles.some((f, idx) => idx !== activeFileIndex && !f.isUploaded)
                  ? "Save This & Next"
                  : "Save & Index Document"}
              </span>
            </button>
          </div>
        </div>

        {/* RIGHT LANE: REAL-TIME DOCUMENT PREVIEW STAGE */}
        <div className="flex-1 bg-surface/50 flex flex-col overflow-hidden">
          {/* Preview Viewport Toolbar */}
          <div className="h-10 border-b border-border bg-surface px-4 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 shrink-0">
                <Eye className="h-3.5 w-3.5 text-primary" />
                <span>Real-time document preview</span>
              </span>
              {activeStagedFile && (
                <span className="text-xs font-mono text-foreground truncate max-w-[320px] border-l border-border pl-2">
                  {activeStagedFile.file.name} &bull; {formatSizeWithPages(activeStagedFile.file.size, activeStagedFile.pageCount)}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {activeStagedFile && (
                <>
                  <a
                    href={activeStagedFile.previewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1 hover:bg-surface rounded-md text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs px-2 font-medium"
                    title="Open document in new tab"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Popout</span>
                  </a>
                  <button type="button"
                    onClick={handleDownloadActiveFile}
                    className="p-1 hover:bg-surface rounded-md text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs px-2 font-medium"
                    title="Download staged file"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download</span>
                  </button>
                  <div className="h-3 w-px bg-border mx-1" />
                </>
              )}
              <button aria-label="Zoom out" type="button"
                onClick={() => setPreviewZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
                className="p-1 hover:bg-surface rounded-sm text-muted-foreground"
                title="Zoom out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="text-xs font-mono font-medium px-1 text-foreground min-w-[40px] text-center">
                {Math.round(previewZoom * 100)}%
              </span>
              <button aria-label="Zoom in" type="button"
                onClick={() => setPreviewZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
                className="p-1 hover:bg-surface rounded-sm text-muted-foreground"
                title="Zoom in"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button aria-label="Reset zoom (100%)" type="button"
                onClick={() => setPreviewZoom(1)}
                className="p-1 hover:bg-surface rounded-sm text-muted-foreground"
                title="Reset zoom (100%)"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Preview Container */}
          <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-muted/10 relative">
            {activeStagedFile ? (
              (() => {
                const isImage =
                  activeStagedFile.file.type.startsWith("image/") ||
                  /\.(jpe?g|png|webp|gif|svg|bmp)$/i.test(activeStagedFile.file.name);
                const isPdf =
                  activeStagedFile.file.type === "application/pdf" ||
                  /\.pdf$/i.test(activeStagedFile.file.name);

                if (isImage) {
                  return (
                    <div className="w-full h-full flex items-center justify-center overflow-auto p-4">
                      <img
                        src={activeStagedFile.previewUrl}
                        alt={activeStagedFile.title}
                        style={{ transform: `scale(${previewZoom})` }}
                        className="max-h-full max-w-full object-contain rounded-lg shadow-md border border-border bg-surface transition-transform duration-100 origin-center"
                      />
                    </div>
                  );
                }

                if (isPdf) {
                  return (
                    <div
                      className="w-full h-full max-w-5xl bg-surface rounded-lg shadow-lg border border-border overflow-hidden transition-transform duration-100 origin-center flex flex-col"
                      style={{ transform: `scale(${previewZoom})` }}
                    >
                      <object
                        data={activeStagedFile.previewUrl}
                        type="application/pdf"
                        className="w-full h-full flex-1"
                      >
                        <iframe
                          src={activeStagedFile.previewUrl}
                          className="w-full h-full border-none"
                          title="PDF preview"
                        >
                          <div className="flex flex-col items-center justify-center h-full p-6 text-center space-y-3">
                            <FileText className="h-12 w-12 text-muted-foreground stroke-1" />
                            <p className="text-xs font-semibold text-foreground">
                              PDF preview unavailable in embedded viewer.
                            </p>
                            <a
                              href={activeStagedFile.previewUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-primary text-primary-foreground inline-flex items-center gap-1.5"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              <span>Open PDF in new window</span>
                            </a>
                          </div>
                        </iframe>
                      </object>
                    </div>
                  );
                }

                // Other formats (Documents, Spreadsheets, Archives)
                return (
                  <div className="max-w-md w-full bg-surface border border-border rounded-lg p-6 text-center space-y-4 shadow-lg animate-in fade-in">
                    <div className="h-16 w-16 mx-auto rounded-full bg-accent-soft flex items-center justify-center text-primary">
                      <FileText className="h-8 w-8 stroke-[1.5]" />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-foreground truncate">{activeStagedFile.file.name}</h4>
                      <p className="text-xs text-muted-foreground mt-1">
                        {(activeStagedFile.file.size / 1024).toFixed(1)} KB &bull; {activeStagedFile.file.type || "Document"}
                      </p>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      This file format does not support inline web rendering, but you can inspect or download it directly.
                    </p>
                    <div className="flex items-center justify-center gap-2 pt-2">
                      <a
                        href={activeStagedFile.previewUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-surface border border-border hover:bg-surface/80 text-foreground inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>View raw</span>
                      </a>
                      <button type="button"
                        onClick={handleDownloadActiveFile}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-primary text-primary-foreground inline-flex items-center gap-1.5"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download</span>
                      </button>
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="text-center py-16 text-muted-foreground space-y-3">
                <FileText className="h-12 w-12 mx-auto stroke-1 opacity-40" />
                <p className="text-xs font-semibold">No document preview active.</p>
                <p className="text-xs opacity-75 max-w-sm mx-auto">
                  Stage a file on the left panel to immediately render page-by-page previews alongside your metadata fields.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* QUICK ADD DOCUMENT TYPE MASTER MODAL */}
      {showAddDocTypeModal && (
        <div className="fixed inset-0 z-70 bg-[var(--overlay)] flex items-center justify-center p-4">
          <div className="bg-surface border border-border rounded-lg shadow-lg max-w-md w-full overflow-hidden animate-in zoom-in-95">
            <div className="p-4 border-b border-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Tag className="h-4 w-4 text-primary" />
                <h3 className="text-sm font-semibold text-foreground">Add document type master</h3>
              </div>
              <button aria-label="Close"
                type="button"
                onClick={() => setShowAddDocTypeModal(false)}
                className="p-1 hover:bg-surface rounded-md text-muted-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateDocTypeMaster} className="p-4 space-y-4">
              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  Document type name *
                </label>
                <input
                  type="text"
                  value={newDocTypeName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewDocTypeName(val);
                    if (
                      !newDocTypeCode ||
                      newDocTypeCode ===
                        newDocTypeName.toUpperCase().replace(/[^A-Z0-9_]/g, "_").slice(0, 32)
                    ) {
                      setNewDocTypeCode(val.toUpperCase().replace(/[^A-Z0-9_]/g, "_").slice(0, 32));
                    }
                  }}
                  placeholder="e.g. Facade engineering & details"
                  className="w-full mt-1.5 text-xs rounded-lg bg-surface border border-border p-2.5 text-foreground focus:ring-1 focus:ring-ring"
                  autoFocus
                  required
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  Type code *
                </label>
                <input
                  type="text"
                  value={newDocTypeCode}
                  onChange={(e) =>
                    setNewDocTypeCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_"))
                  }
                  placeholder="e.g. FACADE_ENG"
                  className="w-full mt-1.5 text-xs font-mono rounded-lg bg-surface border border-border p-2.5 text-foreground focus:ring-1 focus:ring-ring"
                  required
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  Description
                </label>
                <textarea
                  value={newDocTypeDesc}
                  onChange={(e) => setNewDocTypeDesc(e.target.value)}
                  placeholder="Brief description of documents classified under this type…"
                  rows={2}
                  className="w-full mt-1.5 text-xs rounded-lg bg-surface border border-border p-2.5 text-foreground focus:ring-1 focus:ring-ring resize-none"
                />
              </div>

              {designDepartments.length > 0 && (
                <div className="space-y-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newDocTypeCommon}
                      onChange={(e) => setNewDocTypeCommon(e.target.checked)}
                    />
                    <span>Visible to all departments (common)</span>
                  </label>
                  <div className="text-xs font-semibold text-muted-foreground">Map to design departments</div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded-lg border border-border bg-sunken/30">
                    {designDepartments.map((dd) => {
                      const checked = newDocTypeDeptIds.includes(dd.id);
                      return (
                        <label
                          key={dd.id}
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs border cursor-pointer ${
                            checked ? "border-primary bg-primary/10 text-primary font-semibold" : "border-border bg-surface"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setNewDocTypeDeptIds((prev) =>
                                checked ? prev.filter((x) => x !== dd.id) : [...prev, dd.id]
                              )
                            }
                          />
                          <span>{dd.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setShowAddDocTypeModal(false)}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-border hover:bg-surface text-muted-foreground"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingDocType || !newDocTypeName.trim()}
                  className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-primary text-primary-foreground hover:brightness-110 shadow-xs disabled:opacity-50 flex items-center gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isCreatingDocType ? "Saving..." : "Save & Select Master"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
