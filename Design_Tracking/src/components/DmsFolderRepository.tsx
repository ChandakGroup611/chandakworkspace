"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  FolderTree,
  Folder,
  FolderPlus,
  FileText,
  Search,
  Plus,
  Upload,
  Download,
  Eye,
  Lock,
  Unlock,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Clock,
  ChevronRight,
  ChevronDown,
  Filter,
  RefreshCw,
  MoreVertical,
  X,
  Layers,
  Sparkles,
  Info,
  ExternalLink,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Trash2,
  Link2,
  Star,
  Users,
  SlidersHorizontal,
  ArrowLeft,
  ArrowRightLeft,
  History,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Palette,
  Pencil,
  Columns3,
  GripVertical,
} from "lucide-react";
import { DmsColumnsPopover, type DmsColumnMeta } from "./DmsColumnsPopover";
import { DmsDocumentEditModal } from "./DmsDocumentEditModal";
import {
  getDmsColumnPrefsAction,
  getDmsQuickChipsAction,
  resetDmsColumnPrefsAction,
  saveDmsColumnPrefsAction,
  saveDmsQuickChipsAction,
  type DmsColumnPrefItem,
  type DmsQuickSearchChip,
} from "@/lib/actions/dms-column-prefs";
import { DmsGroupsView } from "./DmsGroupsView";
import { DmsShareSettingsView } from "./DmsShareSettingsView";
import { AppCard, AppCardContent, AppCardHeader, AppCardTitle } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import {
  DmsFolderNode,
  DmsDocumentSummary,
  fetchFolderTreeAction,
  fetchFolderDocumentsAction,
  fetchDocumentDetailAction,
  createFolderAction,
  updateFolderAction,
  deleteFolderAction,
  deleteDocumentAction,
  bulkDeleteDocumentsAction,
  uploadDocumentVersionAction,
  fetchDmsQaReviewersAction,
  type DmsRights
} from "@/lib/actions/dms-core";
import { isUploadedWithin24Hours } from "@/lib/dms/filename-rules";
import {
  bulkApproveQcAction,
  exportFolderIndexCsvAction,
  fetchFavouriteIdsAction,
  importFolderIndexCsvAction,
  toggleFavouriteAction,
} from "@/lib/actions/dms-extras";
import { DmsSplitIndexingWizard } from "./DmsSplitIndexingWizard";
import { DmsDocumentPanel, formatBytes } from "./DmsDocumentPanel";
import { DmsQcQueueView, DmsRecycleBinView } from "./DmsBinAndQcViews";
import { DmsSearchView } from "./DmsSearchView";
import { DmsMastersView } from "./DmsMastersView";
import { DmsShareDialog, DmsSharesView } from "./DmsShares";
import { DmsFolderPermissionsModal } from "./DmsFolderPermissionsModal";
import { DMS_FOLDER_COLORS, Dms3dFolderIcon, Dms3dFileIcon } from "./Dms3dIcons";
import {
  DmsDeleteFolderDependencyModal,
  DmsFolderEditModal,
  DmsFolderInfoAuditDrawer,
  DmsTransferDialog,
} from "./DmsFolderModals";
import { logFolderOpenedAction } from "@/lib/actions/dms-enterprise";
import { formatSizeWithPages } from "@/lib/dms/format";
import { BACK_BUTTON_CLASS } from "@/lib/navigation/list-state";
import { toast } from "react-toastify";

interface DmsFolderRepositoryProps {
  workspaceId?: string;
  currentUser?: {
    id: string;
    email: string;
    fullName: string;
    roleCode: string;
    isAdmin: boolean;
  };
}

export const DmsFolderRepository: React.FC<DmsFolderRepositoryProps> = ({
  workspaceId = "CHANDAK_CORP",
  currentUser,
}) => {
  const [folders, setFolders] = useState<DmsFolderNode[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<DmsFolderNode | null>(null);
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(new Set());
  const [folderSearchQuery, setFolderSearchQuery] = useState<string>("");

  const [documents, setDocuments] = useState<DmsDocumentSummary[]>([]);
  const [listIndexFields, setListIndexFields] = useState<{ id: string; label: string; groupName: string }[]>([]);
  const [isLoadingDocuments, setIsLoadingDocuments] = useState<boolean>(false);
  const [docSearchQuery, setDocSearchQuery] = useState<string>("");
  const [debouncedDocSearchQuery, setDebouncedDocSearchQuery] = useState<string>("");
  const [docSearchScope, setDocSearchScope] = useState<"THIS" | "SUBFOLDERS" | "ALL">("SUBFOLDERS");
  const [quickChips, setQuickChips] = useState<DmsQuickSearchChip[]>([]);
  const [savingChip, setSavingChip] = useState(false);
  const docsRequestIdRef = useRef<number>(0);
  const columnsBtnRef = useRef<HTMLButtonElement | null>(null);

  // Debounce search query so typing doesn't fire a server action per keystroke
  useEffect(() => {
    const trimmed = docSearchQuery.trim();
    if (!trimmed) {
      setDebouncedDocSearchQuery("");
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedDocSearchQuery(trimmed);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [docSearchQuery]);

  useEffect(() => {
    getDmsQuickChipsAction().then((list) => {
      if (Array.isArray(list)) setQuickChips(list);
    });
  }, []);

  const handleSaveQuickChip = async () => {
    const cleanQ = docSearchQuery.trim();
    if (!cleanQ) return;
    const exists = quickChips.some(
      (c) => c.query.toLowerCase() === cleanQ.toLowerCase() && c.scope === docSearchScope
    );
    if (exists) {
      toast.info("Already saved in Quick try.");
      return;
    }
    if (quickChips.length >= 20) {
      toast.error("Maximum 20 Quick try chips allowed. Remove one first.");
      return;
    }
    const next: DmsQuickSearchChip[] = [
      ...quickChips,
      { id: `chip-${Date.now()}`, label: cleanQ, query: cleanQ, scope: docSearchScope },
    ];
    setSavingChip(true);
    setQuickChips(next);
    const res = await saveDmsQuickChipsAction(next);
    setSavingChip(false);
    if (!res.success) {
      toast.error(res.error || "Could not save Quick try chip.");
    } else {
      setQuickChips(res.chips);
      toast.success(`Saved "${cleanQ}" to Quick try.`);
    }
  };

  const handleRemoveQuickChip = async (chipId: string) => {
    const next = quickChips.filter((c) => c.id !== chipId);
    setQuickChips(next);
    const res = await saveDmsQuickChipsAction(next);
    if (!res.success) {
      toast.error(res.error || "Could not remove Quick try chip.");
    } else {
      setQuickChips(res.chips);
    }
  };
  const [docTypeFilter, setDocTypeFilter] = useState<string>("ALL");
  const [selectedDocIds, setSelectedDocIds] = useState<Set<string>>(new Set());
  const [zipBusy, setZipBusy] = useState(false);
  const [favouriteIds, setFavouriteIds] = useState<Set<string>>(new Set());
  const [favouritesOnly, setFavouritesOnly] = useState<boolean>(false);
  const [bulkSharing, setBulkSharing] = useState<boolean>(false);
  const [shareSingleDoc, setShareSingleDoc] = useState<DmsDocumentSummary | null>(null);
  const [editModalDocs, setEditModalDocs] = useState<DmsDocumentSummary[] | null>(null);
  const [showFieldsMenu, setShowFieldsMenu] = useState<boolean>(false);
  const [showFolderSettingsMenu, setShowFolderSettingsMenu] = useState<boolean>(false);
  const [globalColPrefs, setGlobalColPrefs] = useState<DmsColumnPrefItem[] | null>(null);
  const [folderColOverride, setFolderColOverride] = useState<DmsColumnPrefItem[] | null>(null);
  const [colScope, setColScope] = useState<"default" | "folder">("default");
  const [colLayout, setColLayout] = useState<DmsColumnPrefItem[]>([]);
  const [savingColPrefs, setSavingColPrefs] = useState<boolean>(false);
  const [headerDragKey, setHeaderDragKey] = useState<string | null>(null);
  const [headerDragOverKey, setHeaderDragOverKey] = useState<string | null>(null);

  // Subfolder creation modal state
  const [showCreateFolderModal, setShowCreateFolderModal] = useState<boolean>(false);
  const [newFolderName, setNewFolderName] = useState<string>("");
  const [newFolderColor, setNewFolderColor] = useState<string>("");
  const [newFolderApprovalRequired, setNewFolderApprovalRequired] = useState<boolean>(true);
  const [newFolderQaAssigneeId, setNewFolderQaAssigneeId] = useState<string>("");
  const [qaReviewerOptions, setQaReviewerOptions] = useState<{ id: string; fullName: string; email: string }[]>([]);
  const [replicateFromFolderId, setReplicateFromFolderId] = useState<string>("");
  const [isCreatingFolder, setIsCreatingFolder] = useState<boolean>(false);

  // Enterprise folder/doc lifecycle modals, view modes & audit tracking
  const [docViewMode, setDocViewMode] = useState<"LIST" | "GRID" | "GALLERY">("LIST");
  const [editingFolder, setEditingFolder] = useState<DmsFolderNode | null>(null);
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<DmsFolderNode | null>(null);
  const [transferDialog, setTransferDialog] = useState<{
    mode: "FOLDER" | "DOCUMENTS";
    sourceFolder?: DmsFolderNode | null;
    docIds?: string[];
    docLabels?: string[];
  } | null>(null);
  const [infoAuditFolderId, setInfoAuditFolderId] = useState<string | null>(null);
  const loggedFolderOpenRef = useRef<Set<string>>(new Set());
  const [editingRenamePattern, setEditingRenamePattern] = useState<boolean>(false);
  const [renameSep, setRenameSep] = useState<"_" | "-" | ".">("_");
  const [renameParts, setRenameParts] = useState<string>("docType,title,version");
  const [versionUploadDoc, setVersionUploadDoc] = useState<DmsDocumentSummary | null>(null);
  const [versionFile, setVersionFile] = useState<File | null>(null);
  const [versionWhatChanged, setVersionWhatChanged] = useState<string>("");
  const [versionRemark, setVersionRemark] = useState<string>("");
  const [isUploadingVersion, setIsUploadingVersion] = useState<boolean>(false);

  // Split Indexing Wizard Modal State
  const [showIndexingWizard, setShowIndexingWizard] = useState<boolean>(false);

  // Folder Permissions Modal State
  const [showPermissionsModal, setShowPermissionsModal] = useState<boolean>(false);
  const [folderForPermissions, setFolderForPermissions] = useState<DmsFolderNode | null>(null);

  // Selected document detail drawer & in-app viewer modal
  const [selectedDoc, setSelectedDoc] = useState<DmsDocumentSummary | null>(null);
  const [docModalMode, setDocModalMode] = useState<"PREVIEW" | "DETAILS">("PREVIEW");
  const [panelInitialTab, setPanelInitialTab] = useState<"details" | "versions" | "activity">("details");
  const [panelInitialEditing, setPanelInitialEditing] = useState<boolean>(false);
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);
  const [actionMenuPos, setActionMenuPos] = useState<{ top: number; right: number } | null>(null);
  const [openFolderMenuId, setOpenFolderMenuId] = useState<string | null>(null);
  const [docViewerZoom, setDocViewerZoom] = useState<number>(1);

  // Which list the main area shows, and what the person may do in the open folder
  const [view, setView] = useState<"FOLDER" | "SEARCH" | "BIN" | "MASTERS" | "SHARES" | "GROUPS" | "SETTINGS">("FOLDER");
  const [folderRights, setFolderRights] = useState<DmsRights | null>(null);
  const [docsError, setDocsError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState<boolean>(false);

  const router = useRouter();
  const searchParams = useSearchParams();
  const urlView = searchParams.get("view");
  const urlFolderId = searchParams.get("folder");
  const urlDocId = searchParams.get("doc");
  const handledDeepLinkRef = useRef<string>("");

  const flatFolders = useMemo(() => {
    const out: { id: string; name: string; path: string; canOpen: boolean }[] = [];
    const walk = (nodes: DmsFolderNode[], prefix = "") => {
      for (const n of nodes) {
        const label = prefix ? `${prefix} / ${n.name}` : n.name;
        out.push({ id: n.id, name: label, path: n.path, canOpen: n.canOpen !== false });
        if (n.children?.length) walk(n.children, label);
      }
    };
    walk(folders);
    return out;
  }, [folders]);

  const openableFlatFolders = useMemo(
    () => flatFolders.filter((f) => f.canOpen),
    [flatFolders]
  );

  const folderBreadcrumb = useMemo(() => {
    if (!selectedFolder) return [] as DmsFolderNode[];
    const pathNodes: DmsFolderNode[] = [];
    const findPath = (nodes: DmsFolderNode[], targetId: string): boolean => {
      for (const n of nodes) {
        pathNodes.push(n);
        if (n.id === targetId) return true;
        if (n.children?.length && findPath(n.children, targetId)) return true;
        pathNodes.pop();
      }
      return false;
    };
    findPath(folders, selectedFolder.id);
    return pathNodes;
  }, [folders, selectedFolder]);

  const currentSubfolders = useMemo(() => {
    const list = selectedFolder ? selectedFolder.children || [] : folders;
    const q = (folderSearchQuery || docSearchQuery).trim().toLowerCase();
    return q ? list.filter((f) => f.name.toLowerCase().includes(q)) : list;
  }, [folders, selectedFolder, folderSearchQuery, docSearchQuery]);

  const displayedDocuments = useMemo(
    () => (favouritesOnly ? documents.filter((d) => favouriteIds.has(d.id)) : documents),
    [documents, favouritesOnly, favouriteIds]
  );

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("dms_doc_view_mode");
      if (saved === "LIST" || saved === "GRID" || saved === "GALLERY") {
        setDocViewMode(saved);
      }
    } catch {}
    fetchFavouriteIdsAction().then((res) => {
      if (res.success) setFavouriteIds(new Set(res.ids));
    });
    fetchDmsQaReviewersAction().then((res) => {
      if (res.success && res.reviewers) setQaReviewerOptions(res.reviewers);
    });
  }, []);

  useEffect(() => {
    if (!selectedFolder?.id || selectedFolder.canOpen === false) return;
    if (loggedFolderOpenRef.current.has(selectedFolder.id)) return;
    loggedFolderOpenRef.current.add(selectedFolder.id);
    logFolderOpenedAction(selectedFolder.id).catch(() => {});
  }, [selectedFolder?.id, selectedFolder?.canOpen]);

  const selectedFolderIdRef = useRef<string | null>(null);
  selectedFolderIdRef.current = selectedFolder?.id ?? null;
  const urlFolderIdRef = useRef<string | null>(urlFolderId);
  urlFolderIdRef.current = urlFolderId;
  const lastAppliedUrlFolderRef = useRef<string | null>(null);
  const lastPushedQsRef = useRef<string | null>(null);

  // Load Folder Hierarchy on mount
  const loadFolderTree = useCallback(async () => {
    try {
      const res = await fetchFolderTreeAction(workspaceId);
      if (res.success && res.folders) {
        setFolders(res.folders);
        const findNodeById = (nodes: DmsFolderNode[], targetId: string): DmsFolderNode | null => {
          for (const n of nodes) {
            if (n.id === targetId) return n;
            const c = findNodeById(n.children || [], targetId);
            if (c) return c;
          }
          return null;
        };
        const curSelectedId = selectedFolderIdRef.current;
        const curUrlFolderId = urlFolderIdRef.current;
        if (curSelectedId) {
          const refreshed = findNodeById(res.folders, curSelectedId);
          if (refreshed) setSelectedFolder(refreshed);
        } else if (res.folders.length > 0) {
          const firstOpen = (nodes: DmsFolderNode[]): DmsFolderNode | null => {
            for (const n of nodes) {
              if (n.canOpen !== false) return n;
              const c = firstOpen(n.children || []);
              if (c) return c;
            }
            return null;
          };
          const targetFromUrl = curUrlFolderId ? findNodeById(res.folders, curUrlFolderId) : null;
          const initial = targetFromUrl && targetFromUrl.canOpen !== false ? targetFromUrl : firstOpen(res.folders);
          if (initial) {
            lastAppliedUrlFolderRef.current = initial.id;
            setSelectedFolder(initial);
          }
          setExpandedFolderIds(new Set(res.folders.map((f) => f.id)));
        }
      } else if (!res.success) {
        toast.error(res.error || "Could not load folders.");
      }
    } catch (err) {
      console.error("Failed to load folder tree:", err);
    }
  }, [workspaceId]);

  useEffect(() => {
    loadFolderTree();
  }, [loadFolderTree]);

  // Sync URL query params (?view=&folder=&doc=) for deep-linking & browser Back/Forward
  useEffect(() => {
    if (urlView && ["FOLDER", "SEARCH", "BIN", "MASTERS", "SHARES", "GROUPS", "SETTINGS"].includes(urlView)) {
      setView(urlView as any);
    }
    if (urlFolderId && urlFolderId !== lastAppliedUrlFolderRef.current && folders.length > 0) {
      const findNode = (nodes: DmsFolderNode[]): DmsFolderNode | null => {
        for (const n of nodes) {
          if (n.id === urlFolderId) return n;
          const c = findNode(n.children || []);
          if (c) return c;
        }
        return null;
      };
      const found = findNode(folders);
      if (found && found.canOpen !== false) {
        lastAppliedUrlFolderRef.current = found.id;
        if (selectedFolderIdRef.current !== found.id) {
          setSelectedFolder(found);
        }
      }
    }
    if (urlDocId && handledDeepLinkRef.current !== `${urlFolderId || ""}:${urlDocId}`) {
      handledDeepLinkRef.current = `${urlFolderId || ""}:${urlDocId}`;
      fetchDocumentDetailAction(urlDocId).then((res) => {
        if (res.success && res.document) {
          setDocModalMode("DETAILS");
          setPanelInitialTab("details");
          setPanelInitialEditing(false);
          setSelectedDoc(res.document);
        } else {
          toast.error((!res.success && res.error) || "Document not found or access denied.");
        }
      });
    }
  }, [urlView, urlFolderId, urlDocId, folders]);

  useEffect(() => {
    const next = new URLSearchParams();
    if (view !== "FOLDER") next.set("view", view);
    if (selectedFolder?.id) {
      next.set("folder", selectedFolder.id);
      lastAppliedUrlFolderRef.current = selectedFolder.id;
    }
    if (selectedDoc?.id) next.set("doc", selectedDoc.id);
    const qs = next.toString();
    const cur = searchParams.toString();
    if (qs !== cur && qs !== lastPushedQsRef.current && selectedFolder?.id) {
      lastPushedQsRef.current = qs;
      router.replace(qs ? `/design/dms?${qs}` : "/design/dms", { scroll: false });
    }
  }, [view, selectedFolder?.id, selectedDoc?.id, router, searchParams]);

  // Load Documents whenever selectedFolder ID changes or debounced search triggers
  const selectedFolderId = selectedFolder?.id ?? null;
  const loadFolderDocuments = useCallback(async () => {
    if (!selectedFolderId) return;
    const reqId = ++docsRequestIdRef.current;
    setIsLoadingDocuments(true);
    try {
      const res = await fetchFolderDocumentsAction({
        folderId: selectedFolderId,
        searchQuery: debouncedDocSearchQuery,
        searchScope: docSearchScope,
        docTypeId: docTypeFilter === "ALL" ? undefined : docTypeFilter,
      });
      if (reqId !== docsRequestIdRef.current) return;
      if (res.success && res.documents) {
        setDocuments(res.documents);
        setListIndexFields(res.listFields || []);
        setFolderRights(res.folderRights || null);
        setDocsError(null);
      } else {
        setDocuments([]);
        setListIndexFields([]);
        setFolderRights(null);
        setDocsError(res.error || "Could not load documents.");
      }
    } catch (err) {
      if (reqId === docsRequestIdRef.current) {
        console.error("Failed to load folder documents:", err);
      }
    } finally {
      if (reqId === docsRequestIdRef.current) {
        setIsLoadingDocuments(false);
      }
    }
  }, [selectedFolderId, debouncedDocSearchQuery, docSearchScope, docTypeFilter]);

  useEffect(() => {
    loadFolderDocuments();
  }, [loadFolderDocuments]);

  // ---------------------------------------------------------------------------
  // Per-user customizable columns & sequence shuffle (persisted in
  // user_dashboard_preferences.report_layouts — zero DB migration required)
  // ---------------------------------------------------------------------------
  const allDmsColumns = useMemo<DmsColumnMeta[]>(() => {
    const sysCols: DmsColumnMeta[] = [
      { key: "docId", label: "ID", type: "system" },
      { key: "refNo", label: "Doc ref. no.", type: "system" },
      { key: "uploadedDate", label: "Uploaded date", type: "system" },
      { key: "uploadedBy", label: "Uploaded by", type: "system" },
      { key: "size", label: "Size & Pages", type: "system" },
      { key: "docType", label: "Doc-set type", type: "system" },
      { key: "version", label: "Version", type: "system" },
      { key: "qc", label: "Status", type: "system" },
      { key: "lock", label: "Lock", type: "system" },
    ];
    const idxCols: DmsColumnMeta[] = listIndexFields.map((lf) => ({
      key: `idx:${lf.id}`,
      label: lf.label,
      type: "index",
      groupName: lf.groupName,
    }));
    return [...sysCols, ...idxCols];
  }, [listIndexFields]);

  const mergeLayoutWithColumns = useCallback(
    (saved: DmsColumnPrefItem[] | null, cols: DmsColumnMeta[]): DmsColumnPrefItem[] => {
      const validKeys = new Set(cols.map((c) => c.key));
      const merged: DmsColumnPrefItem[] = [];
      const seen = new Set<string>();
      if (saved && saved.length > 0) {
        const sorted = [...saved].sort((a, b) => a.order - b.order);
        for (const item of sorted) {
          if (!validKeys.has(item.key) || seen.has(item.key)) continue;
          seen.add(item.key);
          merged.push({ key: item.key, visible: item.visible !== false, order: merged.length });
        }
      }
      // Append any newly added system/index columns as visible so nothing is silently hidden
      for (const col of cols) {
        if (!seen.has(col.key)) {
          merged.push({ key: col.key, visible: true, order: merged.length });
        }
      }
      return merged;
    },
    []
  );

  // Load saved per-user column prefs whenever the selected folder changes
  useEffect(() => {
    let active = true;
    const fId = selectedFolder?.id || null;
    getDmsColumnPrefsAction(fId).then(({ globalDefault, folderOverride }) => {
      if (!active) return;
      setGlobalColPrefs(globalDefault);
      setFolderColOverride(folderOverride);
      setColScope(folderOverride ? "folder" : "default");
    });
    return () => {
      active = false;
    };
  }, [selectedFolder?.id]);

  // Keep working layout aligned with available folder columns & active saved scope
  useEffect(() => {
    const activeSaved = colScope === "folder" ? folderColOverride || globalColPrefs : globalColPrefs;
    setColLayout(mergeLayoutWithColumns(activeSaved, allDmsColumns));
  }, [allDmsColumns, colScope, folderColOverride, globalColPrefs, mergeLayoutWithColumns]);

  const visibleOrderedCols = useMemo<DmsColumnMeta[]>(() => {
    const byKey = new Map(allDmsColumns.map((c) => [c.key, c]));
    return colLayout
      .filter((item) => item.visible)
      .map((item) => byKey.get(item.key))
      .filter((c): c is DmsColumnMeta => Boolean(c));
  }, [allDmsColumns, colLayout]);

  const handleColScopeChange = (nextScope: "default" | "folder") => {
    setColScope(nextScope);
    const base = nextScope === "folder" ? folderColOverride || globalColPrefs : globalColPrefs;
    setColLayout(mergeLayoutWithColumns(base, allDmsColumns));
  };

  const handleToggleCol = (key: string, visible: boolean) => {
    setColLayout((prev) => prev.map((x) => (x.key === key ? { ...x, visible } : x)));
  };

  const handleMoveCol = (key: string, delta: -1 | 1) => {
    setColLayout((prev) => {
      const idx = prev.findIndex((x) => x.key === key);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy.map((x, i) => ({ ...x, order: i }));
    });
  };

  const handleReorderCols = (sourceKey: string, targetKey: string, autoSave: boolean) => {
    setColLayout((prev) => {
      const from = prev.findIndex((x) => x.key === sourceKey);
      const to = prev.findIndex((x) => x.key === targetKey);
      if (from < 0 || to < 0 || from === to) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(from, 1);
      copy.splice(to, 0, moved);
      const nextLayout = copy.map((x, i) => ({ ...x, order: i }));
      if (autoSave) {
        const fId = selectedFolder?.id || null;
        saveDmsColumnPrefsAction(colScope, fId, nextLayout).then((res) => {
          if (res.success) {
            if (colScope === "folder") setFolderColOverride(nextLayout);
            else setGlobalColPrefs(nextLayout);
            toast.success("Column order saved");
          } else {
            toast.error(res.error || "Could not save column order");
          }
        });
      }
      return nextLayout;
    });
  };

  const handleSaveColPrefs = async () => {
    setSavingColPrefs(true);
    try {
      const fId = selectedFolder?.id || null;
      const res = await saveDmsColumnPrefsAction(colScope, fId, colLayout);
      if (!res.success) {
        toast.error(res.error || "Could not save column view");
        return;
      }
      if (colScope === "folder") setFolderColOverride(colLayout);
      else setGlobalColPrefs(colLayout);
      toast.success(
        colScope === "folder" ? "Saved column view for this folder" : "Saved default column view for all folders"
      );
      setShowFieldsMenu(false);
    } finally {
      setSavingColPrefs(false);
    }
  };

  const handleResetColPrefs = async () => {
    setSavingColPrefs(true);
    try {
      const fId = selectedFolder?.id || null;
      const res = await resetDmsColumnPrefsAction(colScope, fId);
      if (!res.success) {
        toast.error(res.error || "Could not reset column view");
        return;
      }
      if (colScope === "folder") {
        setFolderColOverride(null);
        setColLayout(mergeLayoutWithColumns(globalColPrefs, allDmsColumns));
        toast.success("Cleared folder override — reverted to your default");
      } else {
        setGlobalColPrefs(null);
        setColLayout(mergeLayoutWithColumns(null, allDmsColumns));
        toast.success("Reset default columns");
      }
    } finally {
      setSavingColPrefs(false);
    }
  };

  const toggleFolderExpand = (folderId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  };

  // Create Subfolder
  const handleCreateSubfolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setIsCreatingFolder(true);
    try {
      const parentId = selectedFolder?.id;
      const res = await createFolderAction({
        workspaceId,
        parentId,
        name: newFolderName.trim(),
        colorToken: newFolderColor || null,
        approvalRequired: newFolderApprovalRequired,
        qaAssigneeId: newFolderApprovalRequired && newFolderQaAssigneeId ? newFolderQaAssigneeId : null,
        replicateFromFolderId: replicateFromFolderId || undefined,
      });

      if (res.success && res.folder) {
        setShowCreateFolderModal(false);
        setNewFolderName("");
        setNewFolderColor("");
        setNewFolderQaAssigneeId("");
        setReplicateFromFolderId("");
        if (parentId) {
          setExpandedFolderIds((prev) => new Set([...prev, parentId, res.folder!.id]));
        }
        await loadFolderTree();
        setSelectedFolder(res.folder);
        toast.success(`Folder "${res.folder.name}" created successfully!`);
      } else {
        toast.error(res.error || "Failed to create folder");
      }
    } catch (err: any) {
      console.error("Create folder error:", err);
      toast.error(err.message || "Failed to create folder");
    } finally {
      setIsCreatingFolder(false);
    }
  };

  const handleRenameFolder = async (folder: DmsFolderNode, name: string) => {
    const res = await updateFolderAction({ folderId: folder.id, name });
    if (!res.success) return toast.error(res.error);
    setRenaming(null);
    setSelectedFolder({ ...folder, name });
    const count = res.propagatedChildren || 0;
    toast.success(
      count > 0
        ? `Folder renamed (updated hierarchy across ${count} subfolder(s)).`
        : "Folder renamed."
    );
    await loadFolderTree();
  };

  const handleToggleFolderQc = async (folder: DmsFolderNode) => {
    const res = await updateFolderAction({ folderId: folder.id, approvalRequired: !folder.approvalRequired });
    if (!res.success) return toast.error(res.error);
    setSelectedFolder({ ...folder, approvalRequired: !folder.approvalRequired });
    toast.success(folder.approvalRequired ? "New uploads here no longer need QC." : "New uploads here now need QC approval.");
    await loadFolderTree();
  };

  const handleDeleteFolder = (folder: DmsFolderNode) => {
    setDeleteFolderTarget(folder);
  };

  // Recursive Tree Renderer
  const renderFolderNode = (node: DmsFolderNode) => {
    const isSelected = selectedFolder?.id === node.id;
    const isExpanded = expandedFolderIds.has(node.id);
    const hasChildren = node.children && node.children.length > 0;

    return (
      <div key={node.id} className="select-none group">
        <div
          onClick={() => {
            if (node.canOpen === false) return;
            setSelectedFolder(node);
            setView("FOLDER");
          }} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-all ${
            isSelected
              ? "bg-accent-soft text-primary font-semibold border border-border-active"
              : "hover:bg-surface text-foreground"
          }`}
          style={{ paddingLeft: `${Math.max(10, node.depth * 18 + 10)}px` }}
        >
          <div className="flex items-center gap-2 min-w-0">
            {hasChildren ? (
              <button type="button"
                onClick={(e) => toggleFolderExpand(node.id, e)}
                aria-label={isExpanded ? "Collapse folder" : "Expand folder"}
                aria-expanded={isExpanded}
                className="p-0.5 hover:bg-surface rounded-sm text-muted-foreground"
              >
                {isExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
            ) : (
              <span className="w-3.5 h-3.5" />
            )}
            <Dms3dFolderIcon
              open={isExpanded || isSelected}
              selected={isSelected}
              folderName={node.name}
              colorToken={node.colorToken}
              className="h-[18px] w-[18px] shrink-0"
            />
            <span className={`truncate ${node.canOpen === false ? "text-muted-foreground italic" : ""}`}>{node.name}</span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {node.documentCount !== undefined && node.documentCount > 0 && (
              <span className="text-xs font-mono text-muted-foreground px-1.5 py-0.5 rounded-full bg-surface border border-border">
                {node.documentCount}
              </span>
            )}
            {node.rights?.create_folder && (
            <button aria-label="Add subfolder"
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedFolder(node);
                setShowCreateFolderModal(true);
              }}
              className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-accent-soft text-muted-foreground hover:text-warning-text transition-opacity"
              title="Add subfolder"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
            )}
            {node.canOpen !== false && (
            <button aria-label="Folder access & permissions"
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setFolderForPermissions(node);
                setShowPermissionsModal(true);
              }}
              className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-accent-soft text-muted-foreground hover:text-primary transition-opacity"
              title="Folder access & permissions"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
            </button>
            )}
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div className="space-y-0.5 mt-0.5">
            {node.children!.map((child) => renderFolderNode(child))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* 1. CLEAN TOP NAVIGATION & PRIMARY ACTIONS */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-surface border border-border px-3.5 py-2.5 rounded-xl shadow-xs">
        <div className="flex flex-nowrap overflow-x-auto max-w-full items-center gap-1 bg-sunken p-1 rounded-lg border border-border">
          {(
            [
              { id: "FOLDER", label: "Folders", icon: FolderTree },
              { id: "SEARCH", label: "Search", icon: Search },
              { id: "MASTERS", label: "Master tables", icon: Layers },
              { id: "GROUPS", label: "Groups", icon: Users },
              { id: "SHARES", label: "Shared links", icon: Link2 },
              ...(folderRights?.admin ? [{ id: "SETTINGS" as const, label: "Share Settings", icon: SlidersHorizontal }] : []),
              { id: "BIN", label: "Recycle bin", icon: Trash2 },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = view === t.id && !(selectedDoc && docModalMode === "DETAILS");
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSelectedDoc(null);
                  setView(t.id);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? "bg-surface text-primary shadow-xs border border-border"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${t.id === "BIN" ? "text-danger-text" : active ? "text-primary" : ""}`} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 relative">
          <button
            type="button"
            onClick={() => setShowCreateFolderModal(true)}
            disabled={!selectedFolder || !folderRights?.create_folder}
            title={selectedFolder && !folderRights?.create_folder ? "You can't create folders here" : undefined}
            className="disabled:opacity-50 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-border bg-surface hover:bg-sunken text-foreground transition-colors cursor-pointer"
          >
            <FolderPlus className="h-3.5 w-3.5 text-warning-text" />
            <span>New folder</span>
          </button>
          <div className="relative">
            <button
              type="button"
              disabled={!selectedFolder}
              onClick={() => setShowFolderSettingsMenu((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-border bg-surface hover:bg-sunken text-foreground transition-colors disabled:opacity-50 cursor-pointer"
              title="Folder access, rename, QC & download settings"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              <span>Folder settings</span>
              <ChevronDown className="h-3 w-3" />
            </button>
            {showFolderSettingsMenu && selectedFolder && (
              <>
                <button
                  type="button"
                  aria-label="Close folder settings menu"
                  tabIndex={-1}
                  className="fixed inset-0 z-40"
                  onClick={() => setShowFolderSettingsMenu(false)}
                />
                <div className="absolute right-0 top-full mt-1 z-50 w-56 rounded-lg border border-border bg-elevated shadow-lg py-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setShowFolderSettingsMenu(false);
                      setInfoAuditFolderId(selectedFolder.id);
                    }}
                    className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-left text-foreground"
                  >
                    <Info className="h-3.5 w-3.5 text-primary" /> Folder info &amp; audit log
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowFolderSettingsMenu(false);
                      setFolderForPermissions(selectedFolder);
                      setShowPermissionsModal(true);
                    }}
                    className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-left text-foreground"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-primary" /> Folder access &amp; RBAC
                  </button>
                  {(folderRights?.admin || folderRights?.manage) && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setShowFolderSettingsMenu(false);
                          setEditingFolder(selectedFolder);
                        }}
                        className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-left text-foreground"
                      >
                        <Pencil className="h-3.5 w-3.5 text-primary" /> Edit folder &amp; color
                      </button>
                      {selectedFolder.parentId && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowFolderSettingsMenu(false);
                            setTransferDialog({ mode: "FOLDER", sourceFolder: selectedFolder });
                          }}
                          className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-left text-foreground"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5 text-primary" /> Transfer folder
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setShowFolderSettingsMenu(false);
                          handleToggleFolderQc(selectedFolder);
                        }}
                        className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-left text-foreground"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                        {selectedFolder.approvalRequired ? "Stop requiring QC" : "Require QC approval"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowFolderSettingsMenu(false);
                          setRenameSep(selectedFolder.renamePattern?.separator || "_");
                          setRenameParts((selectedFolder.renamePattern?.parts || ["docType", "title", "version"]).join(","));
                          setEditingRenamePattern(true);
                        }}
                        className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-left text-foreground"
                      >
                        <Download className="h-3.5 w-3.5 text-primary" /> Download rename pattern
                      </button>
                      {selectedFolder.parentId && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowFolderSettingsMenu(false);
                            handleDeleteFolder(selectedFolder);
                          }}
                          className="w-full px-3 py-1.5 hover:bg-danger-soft/50 flex items-center gap-2 text-left text-danger-text"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete folder
                        </button>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowIndexingWizard(true)}
            disabled={!selectedFolder || !folderRights?.upload}
            title={selectedFolder && !folderRights?.upload ? "You can't add documents to this folder" : undefined}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-primary text-primary-foreground hover:brightness-110 shadow-xs transition-all disabled:opacity-50 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload &amp; index</span>
          </button>
        </div>
      </div>

      {/* 2. UNIFIED WORKSPACE CONTAINER */}
      <div>
        {(shareSingleDoc || bulkSharing) ? (
          <DmsShareDialog
            inline
            documents={
              shareSingleDoc
                ? [{ id: shareSingleDoc.id, title: shareSingleDoc.title }]
                : documents
                    .filter((d) => selectedDocIds.has(d.id) && d.approvalStatus === "APPROVED" && d.rights?.email)
                    .map((d) => ({ id: d.id, title: d.title }))
            }
            onClose={() => {
              setShareSingleDoc(null);
              setBulkSharing(false);
            }}
            onCreated={() => {
              setSelectedDocIds(new Set());
            }}
          />
        ) : selectedDoc && docModalMode === "DETAILS" ? (
          <section className="w-full bg-surface border border-border rounded-lg shadow-xs overflow-hidden">
            <div className="px-4 py-3 border-b border-border bg-sunken flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedDoc(null)}
                  className={BACK_BUTTON_CLASS}
                >
                  &larr; Back to folder
                </button>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-foreground truncate">{selectedDoc.title}</h2>
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-accent-soft text-primary">
                      {selectedDoc.docTypeCode}
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-xs font-mono bg-surface border border-border text-muted-foreground">
                      v{selectedDoc.currentVersionNo} Live
                    </span>
                  </div>
                  <p className="text-xs font-mono text-muted-foreground truncate">
                    {selectedDoc.originalFileName} &bull; {formatSizeWithPages(selectedDoc.fileSizeBytes, selectedDoc.pageCount)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setDocModalMode("PREVIEW")}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-surface border border-border hover:bg-sunken text-foreground inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5 text-primary" />
                  <span>Preview document</span>
                </button>
                <a
                  href={`/api/proxy-attachment/${selectedDoc.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-surface border border-border hover:bg-sunken text-foreground inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open in tab</span>
                </a>
              </div>
            </div>
            <div className="p-4 sm:p-6">
              <DmsDocumentPanel
                documentId={selectedDoc.id}
                folders={flatFolders}
                folderDocs={documents.filter((d) => d.id !== selectedDoc.id).map((d) => ({ id: d.id, title: d.title }))}
                initialTab={panelInitialTab}
                initialEditing={panelInitialEditing}
                onChanged={(updated) => {
                  loadFolderDocuments();
                  loadFolderTree();
                  if (updated) setSelectedDoc(updated);
                  else setSelectedDoc(null);
                }}
              />
            </div>
          </section>
        ) : (
        <>
        <div className="w-full bg-surface border border-border rounded-xl shadow-xs overflow-hidden">
        {view === "FOLDER" && (
          <section className="bg-sunken/40 border-b border-border px-4 py-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-border">
              <div className="flex flex-wrap items-center gap-1.5 text-xs min-w-0">
                {folderBreadcrumb.length > 1 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const parentNode = folderBreadcrumb[folderBreadcrumb.length - 2];
                        if (parentNode && parentNode.canOpen !== false) {
                          setSelectedFolder(parentNode);
                        } else if (folders[0]) {
                          setSelectedFolder(folders[0]);
                        }
                      }}
                      className={`${BACK_BUTTON_CLASS} h-8 px-2.5 inline-flex items-center gap-1.5`}
                      title="Back to parent folder"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      <span>Back</span>
                    </button>
                    <FolderTree className="h-3.5 w-3.5 text-primary ml-1 shrink-0" />
                    {folderBreadcrumb.map((node, idx) => (
                      <React.Fragment key={node.id}>
                        {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />}
                        <button
                          type="button"
                          onClick={() => {
                            if (node.canOpen !== false) setSelectedFolder(node);
                          }}
                          className={`px-2 py-1 rounded-md hover:bg-sunken transition-colors truncate max-w-[180px] ${
                            idx === folderBreadcrumb.length - 1
                              ? "font-semibold text-primary bg-accent-soft"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {node.name}
                        </button>
                      </React.Fragment>
                    ))}
                  </>
                ) : (
                  <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                    <FolderTree className="h-4 w-4 text-primary" />
                    <span>Folders ({currentSubfolders.length})</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-[36px_minmax(0,1fr)] sm:flex sm:flex-nowrap items-center gap-2 w-full sm:w-auto sm:shrink-0">
                <button
                  aria-label="Refresh folders"
                  type="button"
                  onClick={loadFolderTree}
                  className="h-9 w-9 shrink-0 inline-flex items-center justify-center bg-surface hover:bg-sunken rounded-lg text-muted-foreground hover:text-foreground border border-border cursor-pointer"
                  title="Refresh folders"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <select
                  aria-label="Jump to folder"
                  value={selectedFolder?.id || ""}
                  onChange={(e) => {
                    const targetId = e.target.value;
                    const findNode = (nodes: DmsFolderNode[]): DmsFolderNode | null => {
                      for (const n of nodes) {
                        if (n.id === targetId) return n;
                        const c = n.children?.length ? findNode(n.children) : null;
                        if (c) return c;
                      }
                      return null;
                    };
                    const found = findNode(folders);
                    if (found && found.canOpen !== false) setSelectedFolder(found);
                  }}
                  className="h-9 text-xs rounded-lg bg-surface border border-border px-2.5 text-foreground w-full sm:w-48 min-w-0 shrink-0"
                >
                  {openableFlatFolders.map((f) => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </select>
                <div className="relative col-span-2 sm:col-span-1 w-full sm:w-48 shrink-0">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <input
                    type="text"
                    value={folderSearchQuery}
                    onChange={(e) => setFolderSearchQuery(e.target.value)}
                    placeholder="Filter subfolders…"
                    className="h-9 w-full text-xs rounded-lg bg-surface border border-border pl-8 pr-2.5 text-foreground focus:ring-1 focus:ring-ring"
                  />
                </div>
              </div>
            </div>

            {currentSubfolders.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                {currentSubfolders.map((sub) => {
                  const menuOpen = openFolderMenuId === sub.id;
                  return (
                    <div
                      key={sub.id}
                      onClick={() => {
                        if (sub.canOpen !== false) setSelectedFolder(sub);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          (e.currentTarget as HTMLElement).click();
                        }
                      }}
                      className={`group relative flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-border bg-surface hover:bg-sunken hover:border-primary/40 cursor-pointer transition-all text-xs min-h-[44px] ${
                        menuOpen ? "z-40 border-primary/50" : ""
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <Dms3dFolderIcon folderName={sub.name} colorToken={sub.colorToken} className="h-5 w-5 shrink-0" />
                        <span className="font-medium truncate text-foreground" title={sub.name}>
                          {sub.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        {sub.documentCount !== undefined && sub.documentCount > 0 && (
                          <span className="text-xs font-mono text-muted-foreground px-1.5 py-0.5 rounded-full bg-sunken border border-border">
                            {sub.documentCount}
                          </span>
                        )}
                        {sub.canOpen !== false && (
                          <div className="relative">
                            <button
                              aria-label={`Actions for ${sub.name}`}
                              type="button"
                              onClick={() => setOpenFolderMenuId(menuOpen ? null : sub.id)}
                              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent-soft transition-colors cursor-pointer"
                              title="Folder actions"
                            >
                              <MoreVertical className="h-3.5 w-3.5" />
                            </button>
                            {menuOpen && (
                              <>
                                <div
                                  className="fixed inset-0 z-30"
                                  onClick={() => setOpenFolderMenuId(null)}
                                />
                                <div className="absolute right-0 top-full mt-1 z-40 w-48 rounded-lg border border-border bg-elevated shadow-xl py-1 text-left text-xs">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenFolderMenuId(null);
                                      setInfoAuditFolderId(sub.id);
                                    }}
                                    className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-foreground cursor-pointer"
                                  >
                                    <Info className="h-3.5 w-3.5 text-primary shrink-0" />
                                    <span>Info &amp; Audit Log</span>
                                  </button>
                                  {(sub.rights?.admin || sub.rights?.manage) && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenFolderMenuId(null);
                                        setEditingFolder(sub);
                                      }}
                                      className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-foreground cursor-pointer"
                                    >
                                      <Pencil className="h-3.5 w-3.5 text-primary shrink-0" />
                                      <span>Edit &amp; Color</span>
                                    </button>
                                  )}
                                  {(sub.rights?.admin || sub.rights?.manage) && sub.parentId && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenFolderMenuId(null);
                                        setTransferDialog({ mode: "FOLDER", sourceFolder: sub });
                                      }}
                                      className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-foreground cursor-pointer"
                                    >
                                      <ArrowRightLeft className="h-3.5 w-3.5 text-primary shrink-0" />
                                      <span>Transfer folder</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenFolderMenuId(null);
                                      setFolderForPermissions(sub);
                                      setShowPermissionsModal(true);
                                    }}
                                    className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-foreground cursor-pointer"
                                  >
                                    <ShieldCheck className="h-3.5 w-3.5 text-primary shrink-0" />
                                    <span>Permissions</span>
                                  </button>
                                  {(sub.rights?.admin || sub.rights?.manage) && sub.parentId && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenFolderMenuId(null);
                                        handleDeleteFolder(sub);
                                      }}
                                      className="w-full px-3 py-1.5 hover:bg-danger-soft/50 flex items-center gap-2 text-danger-text cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5 shrink-0" />
                                      <span>Delete folder</span>
                                    </button>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* MAIN STAGE: FULL-WIDTH DOCUMENT REGISTER TABLE */}
        <section className="w-full p-4 space-y-4">
          {view !== "FOLDER" ? (
            <>
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <h2 className="text-sm font-semibold text-foreground">
                  {view === "SEARCH"
                    ? "Search documents"
                    : view === "MASTERS"
                    ? "Master tables"
                    : view === "GROUPS"
                    ? "DMS Groups"
                    : view === "SETTINGS"
                    ? "Share Settings"
                    : view === "SHARES"
                    ? "Shared outside the company"
                    : "Recycle bin"}
                </h2>
                <button
                  type="button"
                  onClick={() => setView("FOLDER")}
                  className={BACK_BUTTON_CLASS}
                >
                  &larr; Back to folders
                </button>
              </div>
              {view === "SHARES" ? (
                <DmsSharesView />
              ) : view === "GROUPS" ? (
                <DmsGroupsView />
              ) : view === "SETTINGS" ? (
                <DmsShareSettingsView />
              ) : view === "MASTERS" ? (
                <DmsMastersView workspaceId={workspaceId} />
              ) : view === "SEARCH" ? (
                <DmsSearchView
                  workspaceId={workspaceId}
                  currentFolder={selectedFolder}
                  onOpen={(doc) => {
                    const findNode = (nodes: DmsFolderNode[]): DmsFolderNode | null => {
                      for (const n of nodes) {
                        if (n.id === doc.folderId) return n;
                        const c = findNode(n.children || []);
                        if (c) return c;
                      }
                      return null;
                    };
                    const targetFolder = findNode(folders);
                    if (targetFolder && targetFolder.canOpen !== false) {
                      setSelectedFolder(targetFolder);
                    }
                    setView("FOLDER");
                    setDocModalMode("PREVIEW");
                    setPanelInitialTab("details");
                    setPanelInitialEditing(false);
                    setSelectedDoc(doc);
                  }}
                />
              ) : (
                <DmsRecycleBinView
                  workspaceId={workspaceId}
                  onRestored={() => {
                    loadFolderTree();
                    loadFolderDocuments();
                  }}
                />
              )}
            </>
          ) : (
          <>
          {/* Active Folder Dossier Header (Uniform h-9 Control Bar) */}
          <div className="flex flex-col gap-3 pb-3 border-b border-border">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <Dms3dFolderIcon open folderName={selectedFolder?.name} colorToken={selectedFolder?.colorToken} className="h-5 w-5 shrink-0" />
                {selectedFolder && renaming !== null ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (renaming.trim()) handleRenameFolder(selectedFolder, renaming.trim());
                    }}
                    className="flex items-center gap-1"
                  >
                    <input
                      autoFocus
                      aria-label="Folder name"
                      value={renaming}
                      onChange={(e) => setRenaming(e.target.value)}
                      className="h-9 text-xs rounded-lg bg-surface border border-border px-2.5"
                    />
                    <button type="submit" className="h-9 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-semibold">Save</button>
                    <button type="button" onClick={() => setRenaming(null)} className="h-9 px-3 rounded-lg border border-border bg-surface text-xs font-medium text-muted-foreground hover:bg-sunken">Cancel</button>
                  </form>
                ) : (
                  <h2 className="text-sm font-semibold text-foreground">
                    {selectedFolder?.name || "Select a folder"}
                  </h2>
                )}
                {selectedFolder?.approvalRequired && (
                  <>
                    {selectedFolder.qaStatus === "COMPLETED" && (selectedFolder.pendingQcCount || 0) === 0 ? (
                      <span
                        className="inline-flex h-7 items-center px-2.5 rounded-full text-xs font-semibold bg-success-soft text-success-text"
                        title="QC approval is enabled for this folder and all items are completed"
                      >
                        QC completed
                      </span>
                    ) : (
                      <span
                        className="inline-flex h-7 items-center px-2.5 rounded-full text-xs font-semibold bg-warning-soft text-warning-text"
                        title="Documents in this folder require QC approval before release"
                      >
                        QC required · QA pending{(selectedFolder.pendingQcCount || 0) > 0 ? ` (${selectedFolder.pendingQcCount})` : ""}
                      </span>
                    )}
                    {(folderRights?.admin || folderRights?.manage) ? (
                      <div className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-surface border border-border px-2.5 text-xs text-muted-foreground">
                        <span className="font-medium shrink-0">QA:</span>
                        <select
                          aria-label="Folder QA reviewer"
                          value={selectedFolder.qaAssigneeId || ""}
                          onChange={async (e) => {
                            const nextId = e.target.value || null;
                            const res = await updateFolderAction({ folderId: selectedFolder.id, qaAssigneeId: nextId });
                            if (res.success) {
                              toast.success("Folder QA reviewer updated.");
                              await loadFolderTree();
                            } else {
                              toast.error(res.error || "Could not update QA reviewer.");
                            }
                          }}
                          className="border-0 bg-transparent text-foreground font-medium outline-none cursor-pointer h-7 py-0 pl-0.5 pr-1 max-w-[160px] shadow-none focus-visible:shadow-none"
                        >
                          <option value="">Unassigned</option>
                          {qaReviewerOptions.map((u) => (
                            <option key={u.id} value={u.id}>{u.fullName}</option>
                          ))}
                        </select>
                      </div>
                    ) : selectedFolder.qaAssigneeName ? (
                      <span className="inline-flex h-9 items-center px-2.5 rounded-lg text-xs font-medium bg-surface border border-border text-muted-foreground">
                        QA: {selectedFolder.qaAssigneeName}
                      </span>
                    ) : null}
                  </>
                )}
              </div>

              {selectedFolder && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setInfoAuditFolderId(selectedFolder.id)}
                    className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground hover:bg-sunken cursor-pointer"
                    title="Inspect folder details and activity history"
                  >
                    <History className="h-3.5 w-3.5 text-primary" />
                    <span>Info &amp; Audit</span>
                  </button>
                  {(folderRights?.admin || folderRights?.manage) && (
                    <button
                      type="button"
                      onClick={() => setEditingFolder(selectedFolder)}
                      className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground hover:bg-sunken cursor-pointer"
                      title="Rename folder or change color"
                    >
                      <Palette className="h-3.5 w-3.5 text-primary" />
                      <span>Edit / color</span>
                    </button>
                  )}
                  {(folderRights?.admin || folderRights?.manage) && selectedFolder.parentId && (
                    <button
                      type="button"
                      onClick={() => setTransferDialog({ mode: "FOLDER", sourceFolder: selectedFolder })}
                      className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground hover:bg-sunken cursor-pointer"
                      title="Transfer folder subtree to another parent"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5 text-primary" />
                      <span>Transfer</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {selectedFolder && editingRenamePattern && (
                <div className="mt-2 p-2 rounded-lg border border-border bg-surface/60 flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-semibold text-muted-foreground">Auto-rename on download:</span>
                  <select
                    aria-label="Download rename separator"
                    value={renameSep}
                    onChange={(e) => setRenameSep(e.target.value as "_" | "-" | ".")}
                    className="rounded border border-border bg-background px-1.5 py-0.5"
                  >
                    <option value="_">_</option>
                    <option value="-">-</option>
                    <option value=".">.</option>
                  </select>
                  <input
                    value={renameParts}
                    onChange={(e) => setRenameParts(e.target.value)}
                    placeholder="docType,title,version,date"
                    className="flex-1 min-w-[160px] rounded border border-border bg-background px-2 py-0.5"
                    title="Up to 5 tokens: docType, title, version, date, or field UUID"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const parts = renameParts.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 5);
                      const res = await updateFolderAction({
                        folderId: selectedFolder.id,
                        renamePattern: parts.length ? { separator: renameSep, parts } : null,
                      });
                      if (res.success) {
                        toast.success(parts.length ? "Download rename pattern saved" : "Download rename cleared");
                        setEditingRenamePattern(false);
                        await loadFolderTree();
                      } else toast.error(res.error);
                    }}
                    className="px-2 py-0.5 rounded bg-primary text-primary-foreground font-semibold"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await updateFolderAction({ folderId: selectedFolder.id, renamePattern: null });
                      if (res.success) {
                        toast.success("Download rename cleared");
                        setEditingRenamePattern(false);
                        await loadFolderTree();
                      } else {
                        toast.error(res.error || "Could not clear download rename pattern");
                      }
                    }}
                    className="px-2 py-0.5 rounded border border-border text-muted-foreground"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            {/* Document Search, Show Fields & Bulk Actions */}
            <div className="flex flex-wrap items-center gap-2 relative">
              {selectedDocIds.size > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-primary/30 bg-accent-soft/50 px-2.5 py-1 text-xs">
                  <span className="font-semibold text-foreground">{selectedDocIds.size} selected</span>
                  <button
                    type="button"
                    onClick={() => {
                      const rows = documents.filter(
                        (d) => selectedDocIds.has(d.id) && d.rights?.edit && (!d.isLocked || d.lockedByMe)
                      );
                      if (rows.length === 0) {
                        toast.info("None of the selected documents can be edited.");
                        return;
                      }
                      setEditModalDocs(rows);
                    }}
                    className="px-2 py-0.5 rounded bg-theme-btn-primary text-theme-btn-primary-text font-semibold hover:opacity-90 cursor-pointer"
                  >
                    Edit selected ({selectedDocIds.size})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const rows = documents.filter((d) => selectedDocIds.has(d.id));
                      const csv = [
                        ["Title", "File Name", "Doc Type", "Version", "QC Status", "Size (Bytes)"].join(","),
                        ...rows.map((d) =>
                          [d.title, d.originalFileName, d.docTypeCode, `v${d.currentVersionNo}`, d.approvalStatus, d.fileSizeBytes]
                            .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
                            .join(",")
                        ),
                      ].join("\n");
                      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `${selectedFolder?.name || "dms"}-documents.csv`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="px-2 py-0.5 rounded bg-surface border border-border font-medium hover:bg-surface/80"
                  >
                    Export CSV
                  </button>
                  <button
                    type="button"
                    disabled={zipBusy}
                    onClick={async () => {
                      setZipBusy(true);
                      try {
                        const res = await fetch("/api/design/dms-zip", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ documentIds: Array.from(selectedDocIds) }),
                        });
                        if (!res.ok) {
                          toast.error((await res.text()) || "Download failed.");
                          return;
                        }
                        const blob = await res.blob();
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `${selectedFolder?.name || "dms"}-documents.zip`;
                        a.click();
                        URL.revokeObjectURL(url);
                      } catch {
                        toast.error("Download failed. Check your connection and try again.");
                      } finally {
                        setZipBusy(false);
                      }
                    }}
                    className="px-2 py-0.5 rounded bg-surface border border-border font-medium hover:bg-surface/80 disabled:opacity-60"
                    title="Download the selected files in one ZIP, with an Excel index of their details"
                  >
                    {zipBusy ? "Preparing ZIP…" : "Download ZIP"}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-2 py-0.5 rounded bg-surface border border-border font-medium hover:bg-surface/80"
                  >
                    Print
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const approved = documents.filter((d) => selectedDocIds.has(d.id) && d.approvalStatus === "APPROVED" && d.rights?.email);
                      if (approved.length === 0) return toast.info("Select at least one QC-approved document you can share.");
                      setBulkSharing(true);
                    }}
                    className="px-2 py-0.5 rounded bg-surface border border-border font-medium hover:bg-surface/80"
                  >
                    Share
                  </button>
                  {folderRights?.qc && (
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={async () => {
                        setBulkBusy(true);
                        try {
                          const res = await bulkApproveQcAction(Array.from(selectedDocIds), "Bulk approved from folder");
                          if (res.success) {
                            toast.success(`Approved ${res.approved} document(s)${res.skipped ? ` (${res.skipped} skipped)` : ""}`);
                            setSelectedDocIds(new Set());
                            loadFolderDocuments();
                          } else toast.error(res.error || "Bulk QC approval failed");
                        } finally {
                          setBulkBusy(false);
                        }
                      }}
                      className="px-2.5 py-0.5 rounded bg-success-soft text-success-text border border-success-border hover:opacity-90 disabled:opacity-50 font-semibold cursor-pointer"
                    >
                      Approve QC
                    </button>
                  )}
                  {folderRights?.edit && (
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => {
                        const selectedDocs = documents.filter((d) => selectedDocIds.has(d.id));
                        setTransferDialog({
                          mode: "DOCUMENTS",
                          docIds: selectedDocs.map((d) => d.id),
                          docLabels: selectedDocs.map((d) => d.title),
                        });
                      }}
                      className="px-2.5 py-1 rounded bg-surface border border-border font-medium hover:bg-sunken inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowRightLeft className="h-3 w-3 text-primary" /> Transfer
                    </button>
                  )}
                  {folderRights?.delete && (
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={async () => {
                        setBulkBusy(true);
                        try {
                          const res = await bulkDeleteDocumentsAction(Array.from(selectedDocIds));
                          if (res.success) {
                            toast.success(`Moved ${res.deleted} document(s) to recycle bin`);
                            setSelectedDocIds(new Set());
                            loadFolderDocuments();
                            loadFolderTree();
                          } else {
                            toast.error(res.error || "Bulk delete failed");
                          }
                        } finally {
                          setBulkBusy(false);
                        }
                      }}
                      className="px-2.5 py-0.5 rounded bg-danger-soft text-danger-text border border-danger-border hover:opacity-90 disabled:opacity-50 font-semibold cursor-pointer"
                    >
                      Delete
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-1 flex-wrap items-center gap-2 sm:flex-none">
                <div className="relative flex-1 sm:w-72 min-w-[200px]">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <input
                    type="text"
                    value={docSearchQuery}
                    onChange={(e) => setDocSearchQuery(e.target.value)}
                    placeholder="Search folder, doc, ref, type, field…"
                    className="h-9 w-full text-xs rounded-lg bg-surface border border-border pl-8 pr-7 text-foreground focus:ring-1 focus:ring-ring"
                  />
                  {docSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setDocSearchQuery("")}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {docSearchQuery.trim().length > 0 && (
                  <>
                    <div className="inline-flex h-9 items-center rounded-lg border border-border bg-sunken p-0.5 text-xs font-medium">
                      {(
                        [
                          { id: "THIS", label: "This folder" },
                          { id: "SUBFOLDERS", label: "+ Subfolders" },
                          { id: "ALL", label: "All DMS" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setDocSearchScope(opt.id)}
                          className={`h-8 rounded-md px-2.5 whitespace-nowrap cursor-pointer transition-colors ${
                            docSearchScope === opt.id
                              ? "bg-primary text-primary-foreground font-semibold"
                              : "text-subtle hover:text-foreground"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={savingChip}
                      onClick={handleSaveQuickChip}
                      title="Save current search as a Quick try chip"
                      className="h-9 inline-flex items-center gap-1 rounded-lg border border-primary/35 bg-accent-soft/50 px-2.5 text-xs font-semibold text-primary hover:bg-accent-soft whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Save chip</span>
                    </button>
                  </>
                )}
              </div>

              {quickChips.length > 0 && (
                <div className="flex w-full flex-wrap items-center gap-1.5 pt-1 text-xs">
                  <span className="font-medium text-muted-foreground">Quick try:</span>
                  {quickChips.map((chip) => {
                    const active =
                      docSearchQuery.trim().toLowerCase() === chip.query.toLowerCase() &&
                      docSearchScope === chip.scope;
                    const scopeTag =
                      chip.scope === "ALL" ? "All" : chip.scope === "THIS" ? "Folder" : "+Sub";
                    return (
                      <span
                        key={chip.id}
                        className={`inline-flex items-center gap-1 rounded-full border pl-2.5 pr-1 py-0.5 font-medium transition-colors ${
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-surface text-foreground hover:border-primary/50"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setDocSearchScope(chip.scope);
                            setDocSearchQuery(chip.query);
                          }}
                          className="cursor-pointer whitespace-nowrap"
                          title={`Search "${chip.query}" (${chip.scope})`}
                        >
                          {chip.label}
                          <span className="ml-1 text-xs opacity-75">({scopeTag})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveQuickChip(chip.id)}
                          aria-label={`Remove ${chip.label}`}
                          className={`rounded-full p-0.5 cursor-pointer ${
                            active ? "hover:bg-primary-foreground/20" : "hover:bg-sunken"
                          }`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}

              {selectedFolder && (
                <Link
                  href="/design/dms-approvals"
                  className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-foreground hover:bg-sunken cursor-pointer whitespace-nowrap shrink-0"
                  title="Open dedicated approval queue"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                  <span>Approval queue</span>
                </Link>
              )}

              <button
                type="button"
                onClick={() => setFavouritesOnly((v) => !v)}
                className={`h-9 inline-flex items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                  favouritesOnly
                    ? "border-warning-border bg-warning-soft text-warning-text"
                    : "border-border bg-surface text-foreground hover:bg-sunken"
                }`}
                title="Show only favourite documents"
              >
                <Star className={`h-3.5 w-3.5 ${favouritesOnly ? "fill-current text-warning-text" : "text-muted-foreground"}`} />
                <span>Favourites</span>
              </button>

              <div className="relative">
                <button
                  ref={columnsBtnRef}
                  type="button"
                  onClick={() => setShowFieldsMenu((v) => !v)}
                  className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground hover:bg-sunken cursor-pointer"
                >
                  <Columns3 className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Columns</span>
                  <span className="px-1.5 py-0.5 rounded-full bg-sunken text-[10px] font-semibold text-muted-foreground tabular-nums">
                    {visibleOrderedCols.length}/{allDmsColumns.length}
                  </span>
                </button>
                <DmsColumnsPopover
                  open={showFieldsMenu}
                  onClose={() => setShowFieldsMenu(false)}
                  anchorRef={columnsBtnRef}
                  columns={allDmsColumns}
                  layout={colLayout}
                  scope={colScope}
                  hasFolder={Boolean(selectedFolder?.id)}
                  hasFolderOverride={Boolean(folderColOverride)}
                  saving={savingColPrefs}
                  onScopeChange={handleColScopeChange}
                  onToggle={handleToggleCol}
                  onMove={handleMoveCol}
                  onReorder={(src, target) => handleReorderCols(src, target, false)}
                  onShowAll={() => setColLayout((prev) => prev.map((x) => ({ ...x, visible: true })))}
                  onMinimal={() => {
                    const keep = new Set(["qc", "version", "uploadedDate"]);
                    setColLayout((prev) => prev.map((x) => ({ ...x, visible: keep.has(x.key) })));
                  }}
                  onReset={handleResetColPrefs}
                  onSave={handleSaveColPrefs}
                />
              </div>

              {selectedFolder && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await exportFolderIndexCsvAction(selectedFolder.id);
                      if (!res.success) return toast.error(res.error);
                      const blob = new Blob([res.csv], { type: "text/csv;charset=utf-8;" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = res.fileName;
                      a.click();
                      URL.revokeObjectURL(url);
                      toast.success("Folder index template exported");
                    }}
                    className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-foreground hover:bg-sunken cursor-pointer whitespace-nowrap shrink-0"
                    title="Export folder document index CSV (bulk indexing template)"
                  >
                    <Download className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>Index CSV</span>
                  </button>
                  {folderRights?.edit && (
                    <label
                      className="h-9 w-auto inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-foreground hover:bg-sunken cursor-pointer whitespace-nowrap shrink-0"
                      title="Import edited folder index CSV to bulk-update titles & doc types"
                    >
                      <Upload className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      <span>Import CSV</span>
                      <input
                        type="file"
                        accept=".csv"
                        className="sr-only"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          const text = await file.text();
                          const lines = text.split(/\r?\n/).filter((l) => l.trim());
                          if (lines.length < 2) return toast.info("CSV needs a header row and at least 1 data row.");
                          const parseRow = (line: string) => {
                            const out: string[] = [];
                            let cur = "";
                            let inQ = false;
                            for (let i = 0; i < line.length; i++) {
                              const ch = line[i];
                              if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
                              else if (ch === '"') inQ = !inQ;
                              else if (ch === "," && !inQ) { out.push(cur); cur = ""; }
                              else cur += ch;
                            }
                            out.push(cur);
                            return out.map((c) => c.trim());
                          };
                          const rows = lines.slice(1).map((l) => {
                            const cols = parseRow(l);
                            return { documentId: cols[0] || "", title: cols[1] || "", docTypeCode: cols[3] || "", referenceNumber: cols[5] || "" };
                          });
                          const res = await importFolderIndexCsvAction({ folderId: selectedFolder.id, rows });
                          if (res.success) {
                            toast.success(`Updated ${res.updated} document(s)${res.skipped ? ` (${res.skipped} skipped)` : ""}`);
                            loadFolderDocuments();
                          } else toast.error(res.error);
                        }}
                      />
                    </label>
                  )}
                </>
              )}

              <div className="inline-flex h-9 items-center rounded-lg border border-border bg-sunken p-0.5 gap-0.5 ml-auto shrink-0" role="group" aria-label="Document view mode">
                {(
                  [
                    { id: "LIST" as const, label: "List", icon: List },
                    { id: "GRID" as const, label: "Grid", icon: LayoutGrid },
                    { id: "GALLERY" as const, label: "Gallery", icon: ImageIcon },
                  ]
                ).map((vm) => {
                  const Icon = vm.icon;
                  const active = docViewMode === vm.id;
                  return (
                    <button
                      key={vm.id}
                      type="button"
                      onClick={() => {
                        setDocViewMode(vm.id);
                        try {
                          window.localStorage.setItem("dms_doc_view_mode", vm.id);
                        } catch {}
                      }}
                      className={`h-8 inline-flex items-center gap-1.5 px-2.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                        active ? "bg-surface text-primary shadow-xs border border-border" : "text-muted-foreground hover:text-foreground"
                      }`}
                      title={`${vm.label} view`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{vm.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

          {docViewMode === "GRID" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {docsError ? (
                <p className="col-span-full py-10 text-center text-xs text-muted-foreground">{docsError}</p>
              ) : isLoadingDocuments ? (
                <div className="flex w-full justify-center py-6 col-span-full"><ChandakLoader size="sm" subtitle="Loading folder documents…" /></div>
              ) : displayedDocuments.length === 0 ? (
                <div className="col-span-full py-10 text-center text-xs text-muted-foreground">
                  {favouritesOnly ? "No favourite documents in this folder." : "No documents in this folder."}
                </div>
              ) : (
                displayedDocuments.map((doc) => {
                  const checked = selectedDocIds.has(doc.id);
                  return (
                    <div
                      key={doc.id}
                      onClick={() => {
                        setDocModalMode("PREVIEW");
                        setPanelInitialTab("details");
                        setPanelInitialEditing(false);
                        setSelectedDoc(doc);
                      }}
                      className={`group rounded-xl border p-3.5 space-y-3 cursor-pointer transition-colors ${
                        checked ? "border-primary bg-accent-soft/40" : "border-border bg-surface hover:bg-sunken/50"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            aria-label={`Select ${doc.title}`}
                            checked={checked}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              setSelectedDocIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(doc.id);
                                else next.delete(doc.id);
                                return next;
                              });
                            }}
                          />
                          <Dms3dFileIcon fileName={doc.originalFileName} className="h-9 w-9 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-foreground truncate">{doc.title}</div>
                            <div className="text-xs font-mono text-muted-foreground truncate">{doc.originalFileName}</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            const res = await toggleFavouriteAction(doc.id);
                            if (res.success) {
                              setFavouriteIds((prev) => {
                                const next = new Set(prev);
                                if (res.isFavourite) next.add(doc.id);
                                else next.delete(doc.id);
                                return next;
                              });
                            }
                          }}
                          className="p-1 rounded hover:bg-sunken text-muted-foreground hover:text-warning-text"
                          aria-label="Toggle favourite"
                        >
                          <Star className={`h-3.5 w-3.5 ${favouriteIds.has(doc.id) ? "fill-current text-warning-text" : ""}`} />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                        <span className="px-2 py-0.5 rounded bg-sunken border border-border font-medium text-foreground">
                          {doc.docTypeName || doc.docTypeCode} · v{doc.currentVersionNo}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            doc.approvalStatus === "APPROVED"
                              ? "bg-success-soft text-success-text"
                              : doc.approvalStatus === "REJECTED"
                              ? "bg-danger-soft text-danger-text"
                              : "bg-warning-soft text-warning-text"
                          }`}
                        >
                          {doc.approvalStatus === "APPROVED" ? "Approved" : doc.approvalStatus === "REJECTED" ? "Rejected" : "Pending QC"}
                        </span>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-border text-xs text-muted-foreground" onClick={(e) => e.stopPropagation()}>
                        <span>{formatSizeWithPages(doc.fileSizeBytes, doc.pageCount)}</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setDocModalMode("DETAILS");
                              setPanelInitialTab("details");
                              setPanelInitialEditing(false);
                              setSelectedDoc(doc);
                            }}
                            className="p-1.5 rounded hover:bg-sunken text-muted-foreground hover:text-foreground"
                            title="Document info"
                          >
                            <Info className="h-3.5 w-3.5" />
                          </button>
                          {doc.rights?.edit && (!doc.isLocked || doc.lockedByMe) && (
                            <button
                              type="button"
                              onClick={() => setTransferDialog({ mode: "DOCUMENTS", docIds: [doc.id], docLabels: [doc.title] })}
                              className="p-1.5 rounded hover:bg-sunken text-muted-foreground hover:text-primary"
                              title="Transfer document"
                            >
                              <ArrowRightLeft className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {doc.rights?.download && (
                            <a
                              href={`/api/proxy-attachment/${doc.id}?download=1`}
                              className="p-1.5 rounded hover:bg-sunken text-muted-foreground hover:text-primary"
                              title="Download"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : docViewMode === "GALLERY" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {docsError ? (
                <p className="col-span-full py-10 text-center text-xs text-muted-foreground">{docsError}</p>
              ) : isLoadingDocuments ? (
                <div className="flex w-full justify-center py-6 col-span-full"><ChandakLoader size="sm" subtitle="Loading gallery…" /></div>
              ) : displayedDocuments.length === 0 ? (
                <div className="col-span-full py-10 text-center text-xs text-muted-foreground">
                  {favouritesOnly ? "No favourite documents in this folder." : "No documents in this folder."}
                </div>
              ) : (
                displayedDocuments.map((doc) => {
                  const isImg =
                    (doc.mimeType && doc.mimeType.startsWith("image/")) ||
                    /\.(jpe?g|png|webp|gif|bmp)$/i.test(doc.originalFileName);
                  return (
                    <div
                      key={doc.id}
                      onClick={() => {
                        setDocModalMode("PREVIEW");
                        setPanelInitialTab("details");
                        setPanelInitialEditing(false);
                        setSelectedDoc(doc);
                      }}
                      className="group rounded-xl border border-border bg-surface overflow-hidden hover:border-primary/50 transition-all cursor-pointer flex flex-col"
                    >
                      <div className="relative h-40 bg-sunken/70 border-b border-border flex items-center justify-center overflow-hidden">
                        {isImg ? (
                          <img
                            src={`/api/proxy-attachment/${doc.id}`}
                            alt={doc.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-2 p-4 text-center">
                            <Dms3dFileIcon fileName={doc.originalFileName} className="h-14 w-14" />
                            <span className="text-xs font-mono text-muted-foreground">
                              {formatSizeWithPages(doc.fileSizeBytes, doc.pageCount)}
                            </span>
                          </div>
                        )}
                        <span className="absolute top-2 left-2 rounded-md bg-surface/95 border border-border px-2 py-0.5 text-xs font-mono font-semibold text-foreground">
                          v{doc.currentVersionNo}
                        </span>
                        <span
                          className={`absolute top-2 right-2 rounded-full px-2 py-0.5 text-xs font-semibold ${
                            doc.approvalStatus === "APPROVED"
                              ? "bg-success-soft text-success-text"
                              : doc.approvalStatus === "REJECTED"
                              ? "bg-danger-soft text-danger-text"
                              : "bg-warning-soft text-warning-text"
                          }`}
                        >
                          {doc.approvalStatus === "APPROVED" ? "Approved" : doc.approvalStatus === "REJECTED" ? "Rejected" : "Pending"}
                        </span>
                      </div>
                      <div className="p-3 space-y-1.5 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="text-xs font-semibold text-foreground truncate">{doc.title}</div>
                          <div className="text-xs text-muted-foreground truncate">
                            {doc.docTypeName}{doc.referenceNumber ? ` · ${doc.referenceNumber}` : ""}
                          </div>
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-border text-xs text-muted-foreground" onClick={(e) => e.stopPropagation()}>
                          <span className="truncate">{doc.createdByName || "User"}</span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setDocModalMode("DETAILS");
                                setPanelInitialTab("activity");
                                setPanelInitialEditing(false);
                                setSelectedDoc(doc);
                              }}
                              className="p-1 rounded hover:bg-sunken hover:text-foreground"
                              title="Audit & details"
                            >
                              <Info className="h-3.5 w-3.5" />
                            </button>
                            {doc.rights?.download && (
                              <a
                                href={`/api/proxy-attachment/${doc.id}?download=1`}
                                className="p-1 rounded hover:bg-sunken hover:text-primary"
                                title="Download"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
          <>
          {/* Phones: one card per document instead of an 11-column table */}
          <div className="md:hidden space-y-2">
            {docsError ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{docsError}</p>
            ) : isLoadingDocuments ? (
              <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading folder documents…" /></div>
            ) : displayedDocuments.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {favouritesOnly ? "No favourite documents in this folder." : "No documents in this folder."}
              </p>
            ) : (
              displayedDocuments.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => {
                    setDocModalMode("PREVIEW");
                    setPanelInitialTab("details");
                    setPanelInitialEditing(false);
                    setSelectedDoc(doc);
                  }}
                  className="w-full text-left rounded-lg border border-border bg-surface p-3 min-h-[44px] cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-foreground break-words">{doc.title}</div>
                      <div className="text-xs text-muted-foreground mt-0.5 truncate">
                        {doc.docTypeName}
                        {doc.referenceNumber ? ` · Ref: ${doc.referenceNumber}` : ""}
                      </div>
                    </div>
                    <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded bg-sunken border border-border shrink-0">
                      v{doc.currentVersionNo}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-xs text-muted-foreground">
                    <span>{doc.approvalStatus === "APPROVED" ? "Approved" : doc.approvalStatus === "REJECTED" ? "Rejected" : "Waiting for QC"}</span>
                    <span>{formatSizeWithPages(doc.fileSizeBytes, doc.pageCount)}</span>
                    <span>{new Date(doc.updatedAt || doc.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</span>
                    {doc.isLocked && <span className="text-warning-text">Checked out{doc.lockedByName ? ` by ${doc.lockedByName}` : ""}</span>}
                  </div>
                </button>
              ))
            )}
          </div>

                <div className="hidden md:block overflow-x-auto rounded-lg border border-border">
                  {/* table wrapper */}
            <table className="w-full text-left text-xs">
              <thead className="bg-surface/50 border-b border-border text-muted-foreground font-semibold text-xs">
                <tr>
                  <th className="py-2.5 px-3 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all documents"
                      checked={documents.length > 0 && selectedDocIds.size === documents.length}
                      onChange={(e) => {
                        if (e.target.checked) setSelectedDocIds(new Set(documents.map((d) => d.id)));
                        else setSelectedDocIds(new Set());
                      }}
                    />
                  </th>
                  <th className="py-2.5 px-2 w-12 text-center">#</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Doc name</th>
                  {visibleOrderedCols.map((col) => (
                    <th
                      key={col.key}
                      draggable
                      onDragStart={() => setHeaderDragKey(col.key)}
                      onDragEnd={() => {
                        setHeaderDragKey(null);
                        setHeaderDragOverKey(null);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (headerDragKey && headerDragKey !== col.key) setHeaderDragOverKey(col.key);
                      }}
                      onDragLeave={() => {
                        if (headerDragOverKey === col.key) setHeaderDragOverKey(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (headerDragKey && headerDragKey !== col.key) {
                          handleReorderCols(headerDragKey, col.key, true);
                        }
                        setHeaderDragKey(null);
                        setHeaderDragOverKey(null);
                      }}
                      className={`py-2.5 px-3 whitespace-nowrap cursor-grab active:cursor-grabbing select-none transition-colors ${
                        headerDragOverKey === col.key ? "bg-accent-soft text-primary border-l-2 border-primary" : "hover:bg-sunken"
                      }`}
                      title={col.groupName ? `${col.groupName}: ${col.label} — drag to reorder` : `${col.label} — drag to reorder`}
                    >
                      <span className="inline-flex items-center gap-1">
                        <GripVertical className="h-3 w-3 opacity-40 shrink-0" />
                        <span>{col.label}</span>
                      </span>
                    </th>
                  ))}
                  <th className="py-2.5 px-3 text-right sticky right-0 z-10 bg-sunken border-l border-border shadow-[-4px_0_8px_-4px_rgba(0,0,0,0.08)]">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {docsError ? (
                  <tr>
                    <td colSpan={4 + visibleOrderedCols.length} className="py-12 text-center text-muted-foreground">{docsError}</td>
                  </tr>
                ) : isLoadingDocuments ? (
                  <tr>
                    <td colSpan={4 + visibleOrderedCols.length} className="py-12 text-center text-muted-foreground">
                      Loading folder documents…
                    </td>
                  </tr>
                  ) : displayedDocuments.length === 0 ? (
                  <tr>
                    <td colSpan={4 + visibleOrderedCols.length} className="py-12 text-center text-muted-foreground space-y-2">
                      <FileText className="h-8 w-8 mx-auto opacity-40" />
                      <p className="font-medium text-xs">{favouritesOnly ? "No favourite documents in this folder." : "No documents in this folder."}</p>
                      {!favouritesOnly && folderRights?.upload && (
                        <button type="button"
                          onClick={() => setShowIndexingWizard(true)}
                          className="text-xs text-primary font-semibold hover:underline"
                        >
                          Upload and index the first document &rarr;
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  displayedDocuments.map((doc, rowIdx) => (
                    <tr
                      key={doc.id}
                      onClick={() => {
                        setDocModalMode("PREVIEW");
                        setPanelInitialTab("details");
                        setPanelInitialEditing(false);
                        setSelectedDoc(doc);
                      }}
                      className="group hover:bg-surface/50 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${doc.title}`}
                          checked={selectedDocIds.has(doc.id)}
                          onChange={(e) => {
                            setSelectedDocIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(doc.id);
                              else next.delete(doc.id);
                              return next;
                            });
                          }}
                        />
                      </td>
                      <td className="py-2.5 px-2 text-center font-mono text-xs text-muted-foreground tabular-nums">
                        {rowIdx + 1}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-foreground">
                        <div className="flex items-center gap-2">
                          <Dms3dFileIcon fileName={doc.originalFileName} className="h-6 w-6 shrink-0" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold truncate">{doc.title}</span>
                              {isUploadedWithin24Hours(doc.createdAt) && (
                                <span className="px-1.5 py-0.5 rounded bg-success-soft text-success-text border border-success-border text-xs font-semibold theme-label shrink-0">
                                  New
                                </span>
                              )}
                            </div>
                            <span className="text-xs text-muted-foreground font-mono truncate block">
                              {doc.originalFileName}
                            </span>
                          </div>
                        </div>
                      </td>

                      {visibleOrderedCols.map((col) => {
                        if (col.key === "docId") {
                          return (
                            <td key={col.key} className="py-2.5 px-3 font-mono text-xs text-muted-foreground" title={doc.id}>
                              {doc.id.slice(0, 8)}
                            </td>
                          );
                        }
                        if (col.key === "refNo") {
                          return (
                            <td key={col.key} className="py-2.5 px-3 font-mono text-xs text-foreground whitespace-nowrap">
                              {doc.referenceNumber || "–"}
                            </td>
                          );
                        }
                        if (col.key === "uploadedDate") {
                          return (
                            <td key={col.key} className="py-2.5 px-3 text-xs text-muted-foreground whitespace-nowrap">
                              {new Date(doc.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}
                            </td>
                          );
                        }
                        if (col.key === "uploadedBy") {
                          return (
                            <td key={col.key} className="py-2.5 px-3 text-xs text-foreground truncate max-w-[140px]">
                              {doc.createdByName || "–"}
                            </td>
                          );
                        }
                        if (col.key === "size") {
                          return (
                            <td key={col.key} className="py-2.5 px-3 font-mono text-xs text-muted-foreground whitespace-nowrap">
                              {formatSizeWithPages(doc.fileSizeBytes, doc.pageCount)}
                            </td>
                          );
                        }
                        if (col.key === "docType") {
                          return (
                            <td key={col.key} className="py-2.5 px-3">
                              <span
                                className="px-2 py-0.5 rounded-full text-xs font-semibold bg-accent-soft text-primary whitespace-nowrap"
                                title={doc.docTypeCode}
                              >
                                {doc.docTypeName || doc.docTypeCode}
                              </span>
                            </td>
                          );
                        }
                        if (col.key === "version") {
                          return (
                            <td key={col.key} className="py-2.5 px-3 font-mono text-xs">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-accent-soft text-primary font-semibold">
                                v{doc.currentVersionNo}
                                <span className="text-xs">Live</span>
                              </span>
                            </td>
                          );
                        }
                        if (col.key === "qc") {
                          return (
                            <td key={col.key} className="py-2.5 px-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${
                                  doc.approvalStatus === "APPROVED"
                                    ? "bg-success-soft text-success-text"
                                    : doc.approvalStatus === "REJECTED"
                                    ? "bg-danger-soft text-danger-text"
                                    : "bg-info-soft text-info-text"
                                }`}
                              >
                                {doc.approvalStatus === "PENDING" ? "Waiting for QC" : doc.approvalStatus === "APPROVED" ? "Approved" : "Rejected"}
                              </span>
                            </td>
                          );
                        }
                        if (col.key === "lock") {
                          return (
                            <td key={col.key} className="py-2.5 px-3">
                              <span
                                className={`inline-flex items-center gap-1 text-xs ${doc.isLocked ? "text-warning-text" : "text-muted-foreground"}`}
                                title={doc.isLocked ? `Checked out by ${doc.lockedByMe ? "you" : doc.lockedByName}` : "Available"}
                              >
                                {doc.isLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                                {doc.isLocked ? (doc.lockedByMe ? "You" : doc.lockedByName) : ""}
                              </span>
                            </td>
                          );
                        }
                        if (col.key.startsWith("idx:")) {
                          const fieldId = col.key.slice(4);
                          return (
                            <td key={col.key} className="py-2.5 px-3 text-xs text-foreground max-w-[160px] truncate" title={doc.fieldValues?.[fieldId] || ""}>
                              {doc.fieldValues?.[fieldId] || "—"}
                            </td>
                          );
                        }
                        return <td key={col.key} className="py-2.5 px-3 text-xs text-muted-foreground">—</td>;
                      })}

                      <td className="py-2.5 px-3 text-right sticky right-0 z-10 bg-elevated group-hover:bg-surface border-l border-border shadow-[-4px_0_8px_-4px_rgba(0,0,0,0.08)]">
                        <div className="relative flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await toggleFavouriteAction(doc.id);
                              if (res.success) {
                                setFavouriteIds((prev) => {
                                  const next = new Set(prev);
                                  if (res.isFavourite) next.add(doc.id);
                                  else next.delete(doc.id);
                                  return next;
                                });
                                toast.success(res.isFavourite ? "Added to Favourites" : "Removed from Favourites");
                              } else toast.error(res.error);
                            }}
                            className="p-1 hover:bg-surface rounded-md text-muted-foreground hover:text-warning-text cursor-pointer"
                            title={favouriteIds.has(doc.id) ? "Remove favourite" : "Mark favourite"}
                            aria-label={favouriteIds.has(doc.id) ? "Remove favourite" : "Mark favourite"}
                          >
                            <Star className={`h-3.5 w-3.5 ${favouriteIds.has(doc.id) ? "fill-current text-warning-text" : ""}`} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              if (openActionMenuId === doc.id) {
                                setOpenActionMenuId(null);
                                setActionMenuPos(null);
                              } else {
                                const rect = e.currentTarget.getBoundingClientRect();
                                const menuHeight = 290;
                                const openUp = rect.bottom + menuHeight > window.innerHeight - 16;
                                setActionMenuPos({
                                  top: openUp ? Math.max(12, rect.top - menuHeight) : rect.bottom + 4,
                                  right: Math.max(12, window.innerWidth - rect.right),
                                });
                                setOpenActionMenuId(doc.id);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border bg-surface text-xs font-semibold text-foreground hover:bg-sunken cursor-pointer"
                            title="Document actions"
                          >
                            <span>Actions</span>
                            <ChevronDown className="h-3 w-3" />
                          </button>
                          {openActionMenuId === doc.id && actionMenuPos && (
                            <>
                              <button
                                type="button"
                                aria-label="Close document actions menu"
                                tabIndex={-1}
                                className="fixed inset-0 z-50"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  setActionMenuPos(null);
                                }}
                              />
                              <div
                                style={{ top: actionMenuPos.top, right: actionMenuPos.right }}
                                className="fixed z-50 w-52 rounded-lg border border-border bg-elevated shadow-xl py-1 text-left text-xs"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenActionMenuId(null);
                                    setActionMenuPos(null);
                                    setDocModalMode("PREVIEW");
                                    setPanelInitialTab("details");
                                    setPanelInitialEditing(false);
                                    setSelectedDoc(doc);
                                  }}
                                  className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-foreground"
                                >
                                  <Eye className="h-3.5 w-3.5 text-primary" /> Preview
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenActionMenuId(null);
                                    setActionMenuPos(null);
                                    setDocModalMode("DETAILS");
                                    setPanelInitialTab("details");
                                    setPanelInitialEditing(false);
                                    setSelectedDoc(doc);
                                  }}
                                  className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-foreground"
                                >
                                  <Info className="h-3.5 w-3.5 text-primary" /> Information
                                </button>
                                {doc.rights?.edit && (!doc.isLocked || doc.lockedByMe) && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenActionMenuId(null);
                                        setActionMenuPos(null);
                                        setEditModalDocs([doc]);
                                      }}
                                      className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-foreground"
                                    >
                                      <FileText className="h-3.5 w-3.5 text-primary" /> Edit &amp; Indexing
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenActionMenuId(null);
                                        setActionMenuPos(null);
                                        setTransferDialog({
                                          mode: "DOCUMENTS",
                                          docIds: [doc.id],
                                          docLabels: [doc.title],
                                        });
                                      }}
                                      className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-foreground"
                                    >
                                      <ArrowRightLeft className="h-3.5 w-3.5 text-primary" /> Transfer to folder
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenActionMenuId(null);
                                    setActionMenuPos(null);
                                    setDocModalMode("DETAILS");
                                    setPanelInitialTab("versions");
                                    setPanelInitialEditing(false);
                                    setSelectedDoc(doc);
                                  }}
                                  className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-foreground"
                                >
                                  <Layers className="h-3.5 w-3.5 text-primary" /> Versions (v{doc.currentVersionNo} Live)
                                </button>
                                {(doc.rights?.upload || doc.rights?.edit) && (!doc.isLocked || doc.lockedByMe) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenActionMenuId(null);
                                      setActionMenuPos(null);
                                      setVersionUploadDoc(doc);
                                      setVersionFile(null);
                                      setVersionWhatChanged("");
                                      setVersionRemark("");
                                    }}
                                    className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-foreground"
                                  >
                                    <Upload className="h-3.5 w-3.5 text-primary" /> Data Versioning (+ v{doc.currentVersionNo + 1})
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenActionMenuId(null);
                                    setActionMenuPos(null);
                                    setDocModalMode("DETAILS");
                                    setPanelInitialTab("activity");
                                    setPanelInitialEditing(false);
                                    setSelectedDoc(doc);
                                  }}
                                  className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-foreground"
                                >
                                  <Clock className="h-3.5 w-3.5 text-primary" /> File status / audit
                                </button>
                                <button
                                  type="button"
                                  disabled={!doc.rights?.email || doc.approvalStatus !== "APPROVED"}
                                  onClick={() => {
                                    setOpenActionMenuId(null);
                                    setActionMenuPos(null);
                                    setShareSingleDoc(doc);
                                  }}
                                  className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-foreground disabled:opacity-50"
                                  title={doc.approvalStatus !== "APPROVED" ? "Approve QC first to share outside the company" : "Share outside the company"}
                                >
                                  <Link2 className="h-3.5 w-3.5 text-primary" />
                                  <span>{doc.approvalStatus === "APPROVED" ? "Share" : "Share (Approve QC first)"}</span>
                                </button>
                                {doc.rights?.download && (
                                  <a
                                    href={`/api/proxy-attachment/${doc.id}?download=1`}
                                    onClick={() => {
                                      setOpenActionMenuId(null);
                                      setActionMenuPos(null);
                                    }}
                                    className="w-full px-3 py-1.5 hover:bg-surface flex items-center gap-2 text-foreground"
                                  >
                                    <Download className="h-3.5 w-3.5 text-primary" /> Download
                                  </a>
                                )}
                                {doc.rights?.delete && (!doc.isLocked || doc.lockedByMe) && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      setOpenActionMenuId(null);
                                      setActionMenuPos(null);
                                      const res = await deleteDocumentAction(doc.id);
                                      if (res.success) {
                                        toast.success("Moved to recycle bin");
                                        loadFolderDocuments();
                                        loadFolderTree();
                                      } else toast.error(res.error || "Could not delete document.");
                                    }}
                                    className="w-full px-3 py-1.5 hover:bg-danger-soft/50 flex items-center gap-2 text-danger-text"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" /> Delete
                                  </button>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          </>
          )}
          </>
          )}
        </section>
        </div>
        </>
        )}
      </div>

      {/* CREATE SUBFOLDER MODAL */}
      {showCreateFolderModal && (
        <div className="fixed inset-0 z-60 bg-[var(--overlay)] flex items-center justify-center p-4">
          <div className="bg-surface border border-border rounded-lg shadow-lg max-w-md w-full overflow-hidden animate-in zoom-in-95">
            <div className="p-4 border-b border-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderPlus className="h-4 w-4 text-warning-text" />
                <h3 className="text-sm font-semibold text-foreground">Create new subfolder</h3>
              </div>
              <button aria-label="Close" type="button"
                onClick={() => setShowCreateFolderModal(false)}
                className="p-1 hover:bg-surface rounded-md text-muted-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubfolder} className="p-4 space-y-4">
              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  Target parent folder
                </label>
                <p className="text-xs font-medium text-foreground mt-0.5">
                  {selectedFolder ? `${selectedFolder.name} (${selectedFolder.path})` : "Chandak master archive (root)"}
                </p>
              </div>

              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  Folder name *
                </label>
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="e.g. Structural calculations"
                  className="w-full mt-1 text-xs rounded-lg bg-surface border border-border p-2.5 text-foreground focus:ring-1 focus:ring-ring"
                  autoFocus
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <Palette className="h-3.5 w-3.5" /> Folder color
                  </span>
                  <Dms3dFolderIcon folderName={newFolderName || "Preview"} colorToken={newFolderColor || null} className="h-5 w-5" />
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {DMS_FOLDER_COLORS.map((c) => {
                    const selected = newFolderColor === c.key;
                    return (
                      <button
                        key={c.key}
                        type="button"
                        onClick={() => setNewFolderColor(selected ? "" : c.key)}
                        className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                          selected
                            ? "border-primary bg-accent-soft text-foreground font-semibold"
                            : "border-border bg-background text-muted-foreground hover:bg-sunken"
                        }`}
                      >
                        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: c.token }} />
                        <span className="truncate">{c.label.split(" ")[0]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-border">
                <div>
                  <span className="text-xs font-semibold text-foreground">Require QC verification</span>
                  <p className="text-xs text-muted-foreground">New documents will require QC sign-off.</p>
                </div>
                <input
                  type="checkbox"
                  checked={newFolderApprovalRequired}
                  onChange={(e) => setNewFolderApprovalRequired(e.target.checked)}
                  className="h-4 w-4 rounded-sm border-border text-primary focus:ring-ring"
                />
              </div>

              {newFolderApprovalRequired && (
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    QA reviewer (optional)
                  </label>
                  <select
                    value={newFolderQaAssigneeId}
                    onChange={(e) => setNewFolderQaAssigneeId(e.target.value)}
                    className="w-full mt-1 text-xs rounded-lg bg-surface border border-border p-2 text-foreground"
                  >
                    <option value="">Any folder QC reviewer / admin</option>
                    {qaReviewerOptions.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName} ({u.email})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  Copy settings from folder (optional)
                </label>
                <select
                  value={replicateFromFolderId}
                  onChange={(e) => setReplicateFromFolderId(e.target.value)}
                  className="w-full mt-1 text-xs rounded-lg bg-surface border border-border p-2 text-foreground"
                >
                  <option value="">None (start with defaults)</option>
                  {openableFlatFolders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-muted-foreground mt-1">
                  Copies QC, auto-index, and download rename settings (user permissions are not copied).
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setShowCreateFolderModal(false)}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-border hover:bg-surface text-muted-foreground"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingFolder || !newFolderName.trim()}
                  className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-primary text-primary-foreground hover:brightness-110 shadow-xs disabled:opacity-50"
                >
                  {isCreatingFolder ? "Creating..." : "Create Folder"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SPLIT INDEXING WIZARD MODAL */}
      <DmsSplitIndexingWizard
        isOpen={showIndexingWizard}
        onClose={() => setShowIndexingWizard(false)}
        workspaceId={workspaceId}
        targetFolder={selectedFolder}
        onDocumentIndexed={() => {
          loadFolderDocuments();
          loadFolderTree();
        }}
      />

      {/* FOLDER PERMISSIONS & ACCESS CONTROL MODAL */}
      {showPermissionsModal && folderForPermissions && (
        <DmsFolderPermissionsModal
          folder={folderForPermissions}
          isOpen={showPermissionsModal}
          onClose={() => {
            setShowPermissionsModal(false);
            setFolderForPermissions(null);
          }}
          onPermissionsUpdated={() => {
            loadFolderTree();
          }}
          currentUser={currentUser}
        />
      )}

      {editingFolder && (
        <DmsFolderEditModal
          folder={editingFolder}
          onClose={() => setEditingFolder(null)}
          onSaved={() => {
            loadFolderTree();
          }}
        />
      )}

      {deleteFolderTarget && (
        <DmsDeleteFolderDependencyModal
          folder={deleteFolderTarget}
          onClose={() => setDeleteFolderTarget(null)}
          onDeleted={() => {
            if (selectedFolder?.id === deleteFolderTarget.id) setSelectedFolder(null);
            loadFolderTree();
          }}
          onOpenBin={() => {
            setView("BIN");
          }}
          onOpenTransfer={(f) => {
            setTransferDialog({ mode: "FOLDER", sourceFolder: f });
          }}
        />
      )}

      {transferDialog && (
        <DmsTransferDialog
          mode={transferDialog.mode}
          sourceFolder={transferDialog.sourceFolder}
          documentIds={transferDialog.docIds}
          documentLabels={transferDialog.docLabels}
          flatFolders={flatFolders}
          onClose={() => setTransferDialog(null)}
          onCompleted={() => {
            setSelectedDocIds(new Set());
            loadFolderTree();
            loadFolderDocuments();
          }}
        />
      )}

      {infoAuditFolderId && (
        <DmsFolderInfoAuditDrawer
          folderId={infoAuditFolderId}
          onClose={() => setInfoAuditFolderId(null)}
        />
      )}

      {/* IN-APP UPLOADED DOCUMENT PREVIEW MODAL */}
      {selectedDoc && docModalMode === "PREVIEW" && (
        <div className="fixed inset-0 z-60 bg-[var(--overlay)] flex flex-col overflow-hidden animate-in fade-in duration-150">
          {/* Header */}
          <header className="min-h-14 border-b border-border bg-surface px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 sm:shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-8 w-8 rounded-lg bg-accent-soft border border-border-active flex items-center justify-center text-primary shrink-0">
                <FileText className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-foreground truncate">{selectedDoc.title}</h3>
                  <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-accent-soft text-primary shrink-0">
                    {selectedDoc.docTypeCode}
                  </span>
                  <span className="px-1.5 py-0.5 rounded text-xs font-mono bg-surface border border-border text-muted-foreground shrink-0">
                    v{selectedDoc.currentVersionNo}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-semibold shrink-0 ${
                      selectedDoc.approvalStatus === "APPROVED"
                        ? "bg-success-soft text-success-text"
                        : selectedDoc.approvalStatus === "REJECTED"
                        ? "bg-danger-soft text-danger-text"
                        : "bg-info-soft text-info-text"
                    }`}
                  >
                    {selectedDoc.approvalStatus}
                  </span>
                </div>
                <p className="text-xs font-mono text-muted-foreground truncate">
                  {selectedDoc.originalFileName} &bull; {formatBytes(selectedDoc.fileSizeBytes)}
                </p>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
              <div className="flex items-center gap-1 bg-surface border border-border rounded-lg px-2 py-1 mr-1">
                <button aria-label="Zoom out" type="button"
                  onClick={() => setDocViewerZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
                  className="p-1 hover:bg-surface rounded-sm text-muted-foreground cursor-pointer"
                  title="Zoom out"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="text-xs font-mono font-medium px-1 text-foreground min-w-[36px] text-center">
                  {Math.round(docViewerZoom * 100)}%
                </span>
                <button aria-label="Zoom in" type="button"
                  onClick={() => setDocViewerZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
                  className="p-1 hover:bg-surface rounded-sm text-muted-foreground cursor-pointer"
                  title="Zoom in"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <button aria-label="Reset (100%)" type="button"
                  onClick={() => setDocViewerZoom(1)}
                  className="p-1 hover:bg-surface rounded-sm text-muted-foreground cursor-pointer"
                  title="Reset (100%)"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => setDocModalMode("DETAILS")}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-surface border border-border hover:bg-sunken text-foreground inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Info className="h-3.5 w-3.5 text-primary" />
                <span>Information &amp; Audit</span>
              </button>

              <a
                href={`/api/proxy-attachment/${selectedDoc.id}`}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-surface border border-border hover:bg-surface/80 text-foreground inline-flex items-center gap-1.5 cursor-pointer"
                title="Open in new browser tab"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open in tab</span>
              </a>

              <button aria-label="Close viewer" type="button"
                onClick={() => setSelectedDoc(null)}
                className="p-1.5 hover:bg-surface text-muted-foreground hover:text-foreground rounded-lg ml-1 cursor-pointer"
                title="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </header>

          <div className="flex-1 flex flex-col overflow-hidden">
          {/* Viewer Stage */}
          <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-muted/10 relative">
            {(() => {
              const fileSrc = `/api/proxy-attachment/${selectedDoc.id}`;
              const isImage =
                (selectedDoc.mimeType && selectedDoc.mimeType.startsWith("image/")) ||
                /\.(jpe?g|png|webp|gif|svg|bmp)$/i.test(selectedDoc.originalFileName);
              const isPdf =
                selectedDoc.mimeType === "application/pdf" ||
                /\.pdf$/i.test(selectedDoc.originalFileName);

              if (isImage) {
                return (
                  <div className="w-full h-full flex items-center justify-center overflow-auto p-4">
                    <img
                      src={fileSrc}
                      alt={selectedDoc.title}
                      style={{ transform: `scale(${docViewerZoom})` }}
                      className="max-h-full max-w-full object-contain rounded-lg shadow-lg border border-border bg-surface transition-transform duration-100 origin-center"
                    />
                  </div>
                );
              }

              if (isPdf) {
                return (
                  <div
                    className="w-full h-full max-w-6xl bg-surface rounded-lg shadow-lg border border-border overflow-hidden transition-transform duration-100 origin-center flex flex-col"
                    style={{ transform: `scale(${docViewerZoom})` }}
                  >
                    <iframe
                      src={fileSrc}
                      className="w-full h-full flex-1 border-none"
                      title={selectedDoc.title}
                    />
                  </div>
                );
              }

              // Office and other documents
              return (
                <div className="max-w-lg w-full bg-surface border border-border rounded-lg p-8 text-center space-y-5 shadow-lg animate-in zoom-in-95">
                  <div className="h-20 w-20 mx-auto rounded-full bg-accent-soft border border-border-active flex items-center justify-center text-primary">
                    <FileText className="h-10 w-10 stroke-[1.5]" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-foreground truncate">{selectedDoc.title}</h3>
                    <p className="text-xs font-mono text-muted-foreground mt-1">
                      {selectedDoc.originalFileName} &bull; {formatBytes(selectedDoc.fileSizeBytes)}
                    </p>
                  </div>
                  <div className="p-3 bg-surface/50 border border-border rounded-lg text-left text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Document type:</span>
                      <span className="font-semibold text-foreground">{selectedDoc.docTypeName}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Version:</span>
                      <span className="font-mono text-foreground">v{selectedDoc.currentVersionNo}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Approval status:</span>
                      <span className="font-semibold text-foreground">{selectedDoc.approvalStatus}</span>
                    </div>
                  </div>
                  <div className="flex items-center justify-center gap-3 pt-2">
                    <a
                      href={fileSrc}
                      target="_blank"
                      rel="noreferrer"
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-surface border border-border hover:bg-surface/80 text-foreground inline-flex items-center gap-2"
                    >
                      <ExternalLink className="h-4 w-4" />
                      <span>Open document</span>
                    </a>
                    <a
                      href={`${fileSrc}?download=1`}
                      download={selectedDoc.originalFileName}
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-primary text-primary-foreground inline-flex items-center gap-2"
                    >
                      <Download className="h-4 w-4" />
                      <span>Download file</span>
                    </a>
                  </div>
                </div>
              );
            })()}
          </div>
          </div>
        </div>
      )}

      <DmsDocumentEditModal
        open={Boolean(editModalDocs && editModalDocs.length > 0)}
        documents={editModalDocs || []}
        folderName={selectedFolder?.name}
        onClose={() => setEditModalDocs(null)}
        onSaved={() => {
          setEditModalDocs(null);
          setSelectedDocIds(new Set());
          loadFolderDocuments();
        }}
      />

      {versionUploadDoc && (
        <div className="fixed inset-0 z-60 bg-[var(--overlay)] flex items-center justify-center p-4">
          <div className="bg-surface border border-border rounded-lg shadow-lg max-w-md w-full overflow-hidden">
            <div className="p-4 border-b border-border flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Upload Version v{versionUploadDoc.currentVersionNo + 1}
                </h3>
                <p className="text-xs text-muted-foreground truncate">
                  {versionUploadDoc.title} · Locks v{versionUploadDoc.currentVersionNo} and makes v{versionUploadDoc.currentVersionNo + 1} live
                </p>
              </div>
              <button type="button" aria-label="Close" onClick={() => setVersionUploadDoc(null)} className="p-1 rounded hover:bg-sunken">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!versionFile || !versionWhatChanged.trim() || !versionRemark.trim()) return;
                setIsUploadingVersion(true);
                const fd = new FormData();
                fd.append("documentId", versionUploadDoc.id);
                fd.append("file", versionFile);
                fd.append("whatChanged", versionWhatChanged.trim());
                fd.append("remark", versionRemark.trim());
                const res = await uploadDocumentVersionAction(fd);
                setIsUploadingVersion(false);
                if (res.success) {
                  toast.success(`Uploaded v${res.versionNo} (v${versionUploadDoc.currentVersionNo} locked, v${res.versionNo} live).`);
                  setVersionUploadDoc(null);
                  loadFolderDocuments();
                } else {
                  toast.error(res.error || "Could not upload version.");
                }
              }}
              className="p-4 space-y-3 text-xs"
            >
              <label className="block space-y-1">
                <span className="font-semibold text-muted-foreground">Select file *</span>
                <input
                  type="file"
                  required
                  onChange={(e) => setVersionFile(e.target.files?.[0] || null)}
                  className="block w-full text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-muted-foreground">What changed in document *</span>
                <input
                  type="text"
                  required
                  value={versionWhatChanged}
                  onChange={(e) => setVersionWhatChanged(e.target.value)}
                  placeholder="Describe changes…"
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-muted-foreground">Remark *</span>
                <input
                  type="text"
                  required
                  value={versionRemark}
                  onChange={(e) => setVersionRemark(e.target.value)}
                  placeholder="Enter remark for audit trail…"
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <button type="button" onClick={() => setVersionUploadDoc(null)} className="px-3 py-1.5 rounded-lg border border-border">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUploadingVersion || !versionFile || !versionWhatChanged.trim() || !versionRemark.trim()}
                  className="px-4 py-1.5 rounded-lg bg-primary text-primary-foreground font-semibold disabled:opacity-50"
                >
                  {isUploadingVersion ? "Uploading..." : `Check in v${versionUploadDoc.currentVersionNo + 1}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
