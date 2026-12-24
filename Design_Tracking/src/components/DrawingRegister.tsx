"use client";

import React, { useState, useMemo, useEffect } from "react";
import { DrawingItem, DrawingStatus } from "../types";
import { 
  FileText, 
  Download, 
  Eye, 
  CheckCircle2, 
  Clock, 
  AlertCircle, 
  Building, 
  ShieldCheck,
  Calendar,
  SlidersHorizontal,
  FileSpreadsheet,
  X,
  Printer,
  Compass,
  Maximize2,
  Sparkles,
  Trash2,
  PenTool,
  Upload
} from "lucide-react";
import { toast } from "react-toastify";
import { DesignMasterStore } from "../services/designMasterStore";
import { DesignMultiSelectDropdown, DropdownOption } from "./DesignMultiSelectDropdown";
import { WorkingDocumentLayout } from "./DesignTransactionLayout";
import { UploadDrawingModal } from "./UploadDrawingModal";
import { useFlashHighlight } from "@/components/ui/record";
import { Pencil, ExternalLink } from "lucide-react";
import { AppCard, AppCardContent, AppCardHeader, AppCardTitle } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import { EmptyState } from "@/components/ui/feedback/States";
import { fetchDesignDrawingSignedUrlAction } from "@/lib/actions/design";
import { recordReceiverDrawingViewedAction } from "@/lib/actions/drawing-coordination";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { DesignTrashConfirmModal } from "./DesignTrashConfirmModal";
import { designDate } from "../utils/designDate";
import { canonicalStatus, statusLabel } from "../utils/coordinationStatus";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { UniversalFilterBar } from "@/components/ui/UniversalFilterBar";
import { todayIST } from "@/lib/utils/date-utils";

interface DrawingRegisterProps {
  drawings: DrawingItem[];
  onOpenReviewModal: (drawing: DrawingItem) => void;
  onOpenUploadModal: () => void;
  onOpenMarkupStudio?: (drawing: DrawingItem) => void;
  canDelete?: boolean;
  /** Record standard: row to highlight after it was just registered. */
  highlightId?: string | null;
}

export const DrawingRegister: React.FC<DrawingRegisterProps> = ({
  drawings,
  onOpenReviewModal,
  onOpenUploadModal,
  onOpenMarkupStudio,
  canDelete = false,
  highlightId = null
}) => {
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedDisciplineFilters, setSelectedDisciplineFilters] = useState<string[]>([]);
  const [selectedProjectFilters, setSelectedProjectFilters] = useState<string[]>([]);
  const [filtersSheetOpen, setFiltersSheetOpen] = useState(false); // phones: Filters sheet (1 Dec 2026)
  const [selectedStatusFilters, setSelectedStatusFilters] = useState<string[]>([]);
  const [sortMode, setSortMode] = useState<"CODE_ASC" | "CODE_DESC" | "NEWEST">("CODE_ASC");
  const [previewDrawing, setPreviewDrawing] = useState<DrawingItem | null>(null);
  // Record standard: a saved drawing opens in the same form it was registered with.
  const [drawingForm, setDrawingForm] = useState<{ drawing: DrawingItem; mode: "view" | "edit" } | null>(null);
  const [trashTarget, setTrashTarget] = useState<DrawingItem | null>(null);
  const [trashing, setTrashing] = useState(false);

  const handleConfirmTrashDrawing = async (reason: string) => {
    if (!trashTarget) return;
    setTrashing(true);
    const res = await DesignMasterStore.deleteDrawing(trashTarget.id, reason);
    setTrashing(false);
    if (!res.success) {
      toast.error(res.error || "Could not move drawing to trash.");
      return;
    }
    const c = res.counts;
    const refTotal = c
      ? c.trackers + c.tasks + c.dmacTransmittals + c.designTransmittals + c.rfis + c.deliverables
      : 0;
    toast.success(
      refTotal > 0
        ? `Drawing moved to Trash along with ${refTotal} linked reference(s).`
        : "Drawing moved to Trash."
    );
    setTrashTarget(null);
  };
  const [editedId, setEditedId] = useFlashHighlight();

  useEffect(() => {
    if (typeof window === "undefined" || drawings.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const deepId = params.get("id");
    if (!deepId) return;
    const matched = drawings.find((d) => d.id === deepId || d.code === deepId);
    if (matched) {
      setDrawingForm({ drawing: matched, mode: "view" });
      params.delete("id");
      const next = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
      window.history.replaceState({}, "", next);
    }
  }, [drawings]);

  const disciplines = useMemo(() => {
    const fromMasters = (DesignMasterStore.getState().disciplines || []).map(d => d.name);
    const fromDrawings = drawings.map(d => d.discipline);
    return Array.from(new Set([...fromMasters, ...fromDrawings])).filter(Boolean);
  }, [drawings]);
  const accessibleProjects = useMemo(() => {
    return DesignMasterStore.getUserAccessibleProjects();
  }, []);

  const uniqueProjects = useMemo(() => {
    const fromDrawings = drawings.map(d => d.project);
    const fromMasters = accessibleProjects.map(p => p.name);
    return Array.from(new Set([...fromMasters, ...fromDrawings])).filter(Boolean);
  }, [drawings, accessibleProjects]);

  const filteredDrawings = useMemo(() => {
    const filtered = drawings.filter(item => {
      if (selectedDisciplineFilters.length > 0 && !selectedDisciplineFilters.includes(item.discipline)) return false;
      if (selectedProjectFilters.length > 0 && !selectedProjectFilters.includes(item.project)) return false;
      if (selectedStatusFilters.length > 0) {
        const matchesStatus = selectedStatusFilters.some((st) => {
          if (st === "DRAWING_RECEIVED") {
            return canonicalStatus(item.coordinationStatusCode || "") === "DRAWING_RECEIVED";
          }
          return item.status === st;
        });
        if (!matchesStatus) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matches = 
          (item.code || "").toLowerCase().includes(q) || 
          (item.title || "").toLowerCase().includes(q) || 
          (item.project || "").toLowerCase().includes(q) || 
          (item.consultant || "").toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (sortMode === "NEWEST") {
        const ta = new Date(a.submittedDate || a.drawingDate || 0).getTime() || 0;
        const tb = new Date(b.submittedDate || b.drawingDate || 0).getTime() || 0;
        if (tb !== ta) return tb - ta;
      }
      const cmp = String(a.code || "").localeCompare(String(b.code || ""), undefined, {
        numeric: true,
        sensitivity: "base",
      });
      return sortMode === "CODE_DESC" ? -cmp : cmp;
    });
  }, [drawings, selectedDisciplineFilters, selectedProjectFilters, selectedStatusFilters, searchQuery, sortMode]);

  // Dropdown options
  const disciplineOptions = useMemo<DropdownOption[]>(() => {
    return disciplines.map(d => {
      const cnt = drawings.filter(item => item.discipline === d).length;
      return {
        value: d,
        label: d,
        count: cnt,
        subtitle: `${cnt} drawing sheet${cnt === 1 ? "" : "s"}`
      };
    });
  }, [disciplines, drawings]);

  const projectOptions = useMemo<DropdownOption[]>(() => {
    return uniqueProjects.map(p => {
      const cnt = drawings.filter(item => item.project === p).length;
      return {
        value: p,
        label: p,
        count: cnt,
        subtitle: `${cnt} sheet${cnt === 1 ? "" : "s"}`
      };
    });
  }, [uniqueProjects, drawings]);

  const statusOptions = useMemo<DropdownOption[]>(() => {
    return [
      {
        value: "Approved (GFC)",
        label: "Approved (GFC)",
        count: drawings.filter(d => d.status === "Approved (GFC)").length,
        colorDot: "var(--success)",
        subtitle: "Issued for site construction"
      },
      {
        value: "Approved",
        label: "Approved",
        count: drawings.filter(d => d.status === "Approved").length,
        colorDot: "var(--info)",
        subtitle: "Approved pending GFC release"
      },
      {
        value: "Under Review",
        label: "Under Review",
        count: drawings.filter(d => d.status === "Under Review").length,
        colorDot: "var(--warning)",
        subtitle: "Awaiting engineering review"
      },
      {
        value: "Revision Requested",
        label: "Revision Requested",
        count: drawings.filter(d => d.status === "Revision Requested").length,
        colorDot: "var(--danger)",
        subtitle: "Consultant action pending"
      },
      {
        value: "Site Handed Over",
        label: "Site Handed Over",
        count: drawings.filter(d => d.status === "Site Handed Over").length,
        colorDot: "var(--info)",
        subtitle: "Civil team acknowledged"
      },
      {
        value: "DRAWING_RECEIVED",
        label: "Drawing received",
        count: drawings.filter(d => canonicalStatus(d.coordinationStatusCode || "") === "DRAWING_RECEIVED").length,
        colorDot: "var(--info)",
        subtitle: "Opened by receiving department"
      },
      {
        value: "Not Submitted",
        label: "Drawing is Missing (Not Submitted)",
        count: drawings.filter(d => d.status === "Not Submitted" || !d.fileUrl).length,
        colorDot: "var(--danger)",
        subtitle: "Scheduled — attach drawing sheet"
      }
    ];
  }, [drawings]);

  const totalActiveFilterCount =
    selectedDisciplineFilters.length +
    selectedProjectFilters.length +
    selectedStatusFilters.length;

  const handleClearAllFilters = () => {
    setSelectedDisciplineFilters([]);
    setSelectedProjectFilters([]);
    setSelectedStatusFilters([]);
    setSearchQuery("");
  };

  const getStatusBadge = (status: DrawingStatus) => {
    switch (status) {
      case "Approved (GFC)":
        return "bg-success-soft text-success-text border-success-border";
      case "Approved":
        return "bg-info-soft text-info-text border-info-border";
      case "Under Review":
        return "bg-warning-soft text-warning-text border-warning-border";
      case "Revision Requested":
        return "bg-danger-soft text-danger-text border-danger-border";
      case "Site Handed Over":
        return "bg-info-soft text-info-text border-info-border";
      default:
        return "bg-sunken text-muted-foreground border-border";
    }
  };

  const getDisciplineBadge = (disc: string) => {
    switch (disc) {
      case "Architectural": return "bg-info-soft text-info-text border-info-border";
      case "Structural": return "bg-warning-soft text-warning-text border-warning-border";
      case "MEP": return "bg-surface text-foreground border-border";
      case "Landscape": return "bg-success-soft text-success-text border-success-border";
      case "Interior": return "bg-surface text-foreground border-border";
      default: return "bg-sunken text-muted-foreground border-border";
    }
  };

  const handleExportCsv = () => {
    const headers = ["Drawing Code", "Discipline", "Sheet Title", "Project", "Revision", "Status", "Consultant Firm", "Submission Date", "GFC Release Date"];
    const rows = filteredDrawings.map(d => [
      `"${d.code}"`,
      `"${d.discipline}"`,
      `"${d.title.replace(/"/g, '""')}"`,
      `"${d.project}"`,
      `"${d.revision}"`,
      `"${d.status}"`,
      `"${d.consultant.replace(/"/g, '""')}"`,
      `"${d.submittedDate}"`,
      `"${d.approvedDate || "PENDING"}"`
    ].join(","));
    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Chandak_Drawing_Register_${todayIST()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleViewDrawing = async (item: DrawingItem) => {
    if (!item.fileUrl) {
      onOpenReviewModal(item);
      return;
    }
    recordReceiverDrawingViewedAction({ drawingId: item.dmacId || item.id })
      .then(async (vr) => {
        if (vr.success && vr.autoMarkedReceived) {
          toast.info(`${item.code} viewed by Receiving Department — marked Drawing Received.`);
          await DesignMasterStore.refreshDrawings();
        }
      })
      .catch(() => {});
    if (item.fileUrl.startsWith("storage:")) {
      const res = await fetchDesignDrawingSignedUrlAction(item.fileUrl);
      if (res.success && res.signedUrl) {
        window.open(res.signedUrl, "_blank", "noopener,noreferrer");
        return;
      }
    } else {
      window.open(item.fileUrl, "_blank", "noopener,noreferrer");
      return;
    }
    setPreviewDrawing(item);
  };

  const handleDownloadDrawing = async (item: DrawingItem) => {
    if (!item.fileUrl) {
      onOpenReviewModal(item);
      return;
    }
    recordReceiverDrawingViewedAction({ drawingId: item.dmacId || item.id })
      .then(async (vr) => {
        if (vr.success && vr.autoMarkedReceived) {
          toast.info(`${item.code} downloaded by Receiving Department — marked Drawing Received.`);
          await DesignMasterStore.refreshDrawings();
        }
      })
      .catch(() => {});
    if (item.fileUrl.startsWith("storage:")) {
      const res = await fetchDesignDrawingSignedUrlAction(item.fileUrl);
      if (res.success && res.signedUrl) {
        const a = document.createElement("a");
        a.href = res.signedUrl;
        a.download = item.fileName || `${item.code}_${item.revision}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        return;
      }
    } else {
      const a = document.createElement("a");
      a.href = item.fileUrl;
      a.download = item.fileName || `${item.code}_${item.revision}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }
    setPreviewDrawing(item);
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-150">
      {drawingForm && (
        <UploadDrawingModal
          key={`${drawingForm.drawing.id}-${drawingForm.mode}`}
          isOpen
          recordMode={drawingForm.mode}
          drawing={drawingForm.drawing}
          onClose={() => setDrawingForm(null)}
          onDrawingUploaded={() => { /* create happens from the register header */ }}
          onEdit={() => setDrawingForm({ drawing: drawingForm.drawing, mode: "edit" })}
          onOpenFile={(d) => handleViewDrawing(d)}
          onDrawingUpdated={async (d) => {
            const res = await DesignMasterStore.saveDrawing(d);
            if (res.success) setEditedId(d.id);
            return res;
          }}
        />
      )}

      {!previewDrawing && !drawingForm && (
        <>
          <UniversalFilterBar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Search drawing number or title"
            searchAriaLabel="Search drawings"
            searchRight={
              <button
                type="button"
                onClick={handleExportCsv}
                className="h-10 sm:h-9 px-3 rounded-[var(--radius-button)] border border-border bg-surface hover:bg-sunken text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-success-text" />
                <span>Export CSV</span>
              </button>
            }
            filters={
              <>
                {/* Phones: status chips and a Filters sheet instead of three full-width dropdowns */}
                <div className="sm:hidden -mx-1 px-1 flex w-full items-center gap-1.5 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedStatusFilters([])}
                    className={`h-8 shrink-0 rounded-full border px-3 text-xs font-medium ${selectedStatusFilters.length === 0 ? "border-transparent bg-foreground text-background" : "border-border bg-surface text-foreground"}`}
                  >
                    All {drawings.length}
                  </button>
                  {statusOptions.filter(o => (o.count || 0) > 0).map(o => {
                    const on = selectedStatusFilters.length === 1 && selectedStatusFilters[0] === o.value;
                    return (
                      <button
                        key={`chip-${o.value}`}
                        type="button"
                        onClick={() => setSelectedStatusFilters(on ? [] : [o.value])}
                        className={`h-8 shrink-0 rounded-full border px-3 text-xs font-medium ${on ? "border-transparent bg-foreground text-background" : "border-border bg-surface text-foreground"}`}
                      >
                        {o.label} {o.count}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setFiltersSheetOpen(true)}
                    className="h-8 shrink-0 rounded-full border border-border bg-surface px-3 text-xs font-medium text-foreground inline-flex items-center gap-1.5"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Filters{totalActiveFilterCount > 0 ? ` (${totalActiveFilterCount})` : ""}
                  </button>
                </div>
                <BottomSheet
                  open={filtersSheetOpen}
                  onOpenChange={setFiltersSheetOpen}
                  title="Filters"
                  action={totalActiveFilterCount > 0 ? (
                    <button type="button" onClick={handleClearAllFilters} className="text-xs font-semibold text-danger-text">Reset</button>
                  ) : undefined}
                  footer={
                    <button type="button" onClick={() => setFiltersSheetOpen(false)} className="h-11 w-full rounded-[var(--radius-button)] bg-primary text-primary-foreground text-sm font-semibold">
                      Show {filteredDrawings.length} sheet{filteredDrawings.length === 1 ? "" : "s"}
                    </button>
                  }
                >
                  <div className="space-y-4">
                    {([
                      ["Discipline", disciplineOptions, selectedDisciplineFilters, setSelectedDisciplineFilters],
                      ["Project", projectOptions, selectedProjectFilters, setSelectedProjectFilters],
                      ["Status", statusOptions, selectedStatusFilters, setSelectedStatusFilters],
                    ] as const).map(([label, opts, sel, set]) => (
                      <div key={label} className="space-y-2">
                        <div className="text-xs font-semibold text-muted-foreground">{label}</div>
                        <div className="flex flex-wrap gap-1.5">
                          {opts.map(o => {
                            const on = sel.includes(o.value);
                            return (
                              <button
                                key={`${label}-${o.value}`}
                                type="button"
                                aria-pressed={on}
                                onClick={() => set(on ? sel.filter(v => v !== o.value) : [...sel, o.value])}
                                className={`h-8 rounded-full border px-3 text-xs font-medium ${on ? "border-transparent bg-foreground text-background" : "border-border bg-surface text-foreground"}`}
                              >
                                {o.label}{typeof o.count === "number" ? ` · ${o.count}` : ""}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </BottomSheet>

                <div className="hidden sm:flex flex-wrap items-center gap-2">
                  <DesignMultiSelectDropdown
                    label="Discipline"
                    icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
                    options={disciplineOptions}
                    selectedValues={selectedDisciplineFilters}
                    onChange={setSelectedDisciplineFilters}
                    placeholder={`All Disciplines (${disciplines.length})`}
                    searchPlaceholder="Search discipline..."
                  />

                  <DesignMultiSelectDropdown
                    label="Projects"
                    icon={<Building className="h-3.5 w-3.5" />}
                    options={projectOptions}
                    selectedValues={selectedProjectFilters}
                    onChange={setSelectedProjectFilters}
                    placeholder={`All Projects (${uniqueProjects.length})`}
                    searchPlaceholder="Search project..."
                  />

                  <DesignMultiSelectDropdown
                    label="Status"
                    icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                    options={statusOptions}
                    selectedValues={selectedStatusFilters}
                    onChange={setSelectedStatusFilters}
                    placeholder="All statuses"
                    searchPlaceholder="Filter status..."
                    showSearch={false}
                  />

                  <select
                    aria-label="Drawing sort order"
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as "CODE_ASC" | "CODE_DESC" | "NEWEST")}
                    className="h-9 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-foreground cursor-pointer"
                  >
                    <option value="CODE_ASC">Order: Ascending (001 →)</option>
                    <option value="CODE_DESC">Order: Descending (→ 001)</option>
                    <option value="NEWEST">Order: newest first</option>
                  </select>
                </div>
              </>
            }
            activeFilterCount={totalActiveFilterCount}
            onResetFilters={handleClearAllFilters}
            showingCount={filteredDrawings.length}
            totalCount={drawings.length}
            countLabel="sheets"
            activeChips={
              totalActiveFilterCount > 0 ? (
                <>
                  <span className="text-xs font-semibold text-muted-foreground mr-1 shrink-0">
                    Active filters:
                  </span>
                  {selectedDisciplineFilters.map(d => (
                    <span
                      key={`disc-${d}`}
                      className="px-2 py-0.5 rounded-lg bg-success-soft text-success-text border border-success-border text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <SlidersHorizontal className="h-2.5 w-2.5" />
                      <span>{d}</span>
                      <button
                        aria-label="Close"
                        type="button"
                        onClick={() => setSelectedDisciplineFilters(prev => prev.filter(x => x !== d))}
                        className="hover:text-danger-text cursor-pointer p-0.5"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                  {selectedProjectFilters.map(p => (
                    <span
                      key={`proj-${p}`}
                      className="px-2 py-0.5 rounded-lg bg-info-soft text-info-text border border-info-border text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Building className="h-2.5 w-2.5" />
                      <span>{p}</span>
                      <button
                        aria-label="Close"
                        type="button"
                        onClick={() => setSelectedProjectFilters(prev => prev.filter(x => x !== p))}
                        className="hover:text-danger-text cursor-pointer p-0.5"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                  {selectedStatusFilters.map(st => (
                    <span
                      key={`st-${st}`}
                      className="px-2 py-0.5 rounded-lg bg-warning-soft text-warning-text border border-warning-border text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="h-2.5 w-2.5" />
                      <span>{st}</span>
                      <button
                        aria-label="Close"
                        type="button"
                        onClick={() => setSelectedStatusFilters(prev => prev.filter(x => x !== st))}
                        className="hover:text-danger-text cursor-pointer p-0.5"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                </>
              ) : undefined
            }
          />

      {/* Phones: one card per drawing instead of a 1,300 px wide table */}
      <div className="md:hidden space-y-2">
        {filteredDrawings.length === 0 ? (
          <div className="rounded-lg border border-border bg-surface">
            {drawings.length === 0 ? (
              <EmptyState
                title="No drawings in the register yet"
                description="Upload the first drawing sheet and it appears here with its revision and status."
                action={<AppButton type="button" onClick={onOpenUploadModal}>Upload drawing</AppButton>}
              />
            ) : (
              <EmptyState
                kind="no-results"
                title="No drawing sheets match these filters"
                description="Change or clear the filters to see the other sheets."
                action={<AppButton type="button" variant="secondary" onClick={handleClearAllFilters}>Clear filters</AppButton>}
              />
            )}
          </div>
        ) : (
          filteredDrawings.map((item) => (
            <div
              key={item.id}
              data-record-id={item.id}
              data-highlight={item.id === highlightId || item.id === editedId || undefined}
              className="rounded-lg border border-border bg-surface p-3 shadow-xs"
            >
              <button
                type="button"
                onClick={() => setDrawingForm({ drawing: item, mode: "view" })}
                className="w-full text-left cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-[13px] text-foreground break-all">{item.code}</div>
                    <div className="text-[13px] font-semibold text-foreground leading-snug mt-0.5">{item.title}</div>
                  </div>
                  <span className="px-2 py-0.5 rounded font-mono font-semibold text-xs bg-sunken border border-border text-foreground shrink-0">
                    {item.revision}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${getStatusBadge(item.status)}`}>{item.status}</span>
                  <span className={`px-2 py-0.5 rounded text-xs font-semibold border ${getDisciplineBadge(item.discipline)}`}>{item.discipline}</span>
                </div>
                <div className="mt-2 text-xs text-muted-foreground space-y-0.5">
                  <div className="truncate">{item.project}{item.consultant ? ` · ${item.consultant}` : ""}</div>
                  <div>
                    {item.submittedDate ? `Submitted ${designDate(item.submittedDate)}` : "Not submitted yet"}
                    {item.approvedDate ? <span className="text-success-text"> · GFC {designDate(item.approvedDate)}</span> : null}
                  </div>
                </div>
              </button>
              <div className={`grid ${canDelete ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"} gap-2 mt-3`}>
                <button
                  type="button"
                  onClick={() => handleViewDrawing(item)}
                  className="h-11 rounded-lg border border-border bg-surface text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Open
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadDrawing(item)}
                  className="h-11 rounded-lg border border-border bg-surface text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" /> Download
                </button>
                <button
                  type="button"
                  onClick={() => onOpenReviewModal(item)}
                  className="h-11 rounded-lg border border-success-border bg-success-soft text-success-text text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <ShieldCheck className="h-3.5 w-3.5" /> Review
                </button>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => setTrashTarget(item)}
                    className="h-11 rounded-lg border border-danger-border bg-danger-soft text-danger-text text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Trash
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Tablets and up: table with horizontal scroll container */}
      <div className="hidden md:block rounded-lg border border-border bg-surface overflow-hidden shadow-xs">
        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-sunken border-b border-border text-xs text-muted-foreground font-semibold">
                <th className="p-3.5 whitespace-nowrap min-w-[260px]">Drawing code & discipline</th>
                <th className="p-3.5 whitespace-nowrap min-w-[320px]">Sheet title & description</th>
                <th className="p-3.5 whitespace-nowrap min-w-[160px]">Project</th>
                <th className="p-3.5 text-center whitespace-nowrap min-w-[90px]">Revision</th>
                <th className="p-3.5 whitespace-nowrap min-w-[170px]">Status</th>
                <th className="p-3.5 whitespace-nowrap min-w-[200px]">Consultant</th>
                <th className="p-3.5 whitespace-nowrap min-w-[160px]">Dates</th>
                <th className="p-3.5 text-right whitespace-nowrap min-w-[180px]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {filteredDrawings.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-0">
                    {drawings.length === 0 ? (
                      <EmptyState
                        title="No drawings in the register yet"
                        description="Upload the first drawing sheet and it appears here with its revision and status."
                        action={<AppButton type="button" onClick={onOpenUploadModal}>Upload drawing</AppButton>}
                      />
                    ) : (
                      <EmptyState
                        kind="no-results"
                        title="No drawing sheets match these filters"
                        description="Change or clear the filters to see the other sheets."
                        action={<AppButton type="button" variant="secondary" onClick={handleClearAllFilters}>Clear filters</AppButton>}
                      />
                    )}
                  </td>
                </tr>
              ) : (
                filteredDrawings.map((item) => (
                  <tr
                    key={item.id}
                    data-record-id={item.id}
                    data-highlight={item.id === highlightId || item.id === editedId || undefined}
                    onClick={() => setDrawingForm({ drawing: item, mode: "view" })}
                    className="hover:bg-sunken transition-colors cursor-pointer"
                  >
                    <td className="p-3.5 whitespace-nowrap min-w-[260px]">
                      <div className="flex items-center gap-2.5 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded text-xs font-semibold border whitespace-nowrap shrink-0 ${getDisciplineBadge(item.discipline)}`}>
                          {item.discipline}
                        </span>
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-foreground block text-xs whitespace-nowrap select-all tracking-tight">
                            {item.code}
                          </span>
                          <span className="text-xs text-muted-foreground whitespace-nowrap block mt-0.5">
                            {item.fileSize || "—"}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="p-3.5 min-w-[320px] max-w-[420px]">
                      <div className="font-semibold text-foreground leading-snug">
                        {item.title}
                      </div>
                      {item.description && (
                        <div className="text-xs text-muted-foreground mt-0.5 line-clamp-1">
                          {item.description}
                        </div>
                      )}
                    </td>
                    <td className="p-3.5 whitespace-nowrap min-w-[160px]">
                      <span className="font-medium text-foreground flex items-center gap-1.5 whitespace-nowrap">
                        <Building className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span>{item.project}</span>
                      </span>
                    </td>
                    <td className="p-3.5 text-center whitespace-nowrap min-w-[90px]">
                      <span className="px-2.5 py-0.5 rounded font-mono font-semibold text-xs bg-sunken border border-border text-foreground inline-block whitespace-nowrap">
                        {item.revision}
                      </span>
                    </td>
                    <td className="p-3.5 whitespace-nowrap min-w-[170px]">
                      <div className="flex flex-col items-start gap-1">
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1 whitespace-nowrap ${
                          !item.fileUrl || item.status === "Not Submitted"
                            ? "bg-danger-soft text-danger-text border-danger-border"
                            : getStatusBadge(item.status)
                        }`}>
                          {item.status === "Approved (GFC)" && <CheckCircle2 className="h-3 w-3 shrink-0" />}
                          {item.status === "Under Review" && <Clock className="h-3 w-3 shrink-0" />}
                          {(item.status === "Revision Requested" || !item.fileUrl || item.status === "Not Submitted") && <AlertCircle className="h-3 w-3 shrink-0" />}
                          {item.status === "Site Handed Over" && <ShieldCheck className="h-3 w-3 shrink-0" />}
                          <span className="whitespace-nowrap">
                            {!item.fileUrl || item.status === "Not Submitted" ? "Drawing is Missing" : item.status}
                          </span>
                        </span>
                        {item.coordinationStatusCode && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-info-soft text-info-text border border-info-border whitespace-nowrap">
                            {item.taskCode ? `${item.taskCode} · ` : ""}
                            {statusLabel(item.coordinationStatusCode, item.coordinationStatusCode)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3.5 text-foreground font-medium whitespace-nowrap min-w-[200px]">
                      {item.consultant}
                    </td>
                    <td className="p-3.5 font-mono text-xs text-muted-foreground whitespace-nowrap min-w-[160px]">
                      <div className="flex items-center gap-1 whitespace-nowrap">
                        <span className="text-muted-foreground/80">Sub:</span>
                        <span className="text-foreground">{item.submittedDate ? designDate(item.submittedDate) : "Not submitted yet"}</span>
                      </div>
                      {item.approvedDate && (
                        <div className="flex items-center gap-1 text-success-text whitespace-nowrap mt-0.5">
                          <span>{item.status === "Approved (GFC)" || item.status === "Site Handed Over" ? "GFC:" : "Approved:"}</span>
                          <span>{designDate(item.approvedDate)}</span>
                        </div>
                      )}
                    </td>
                    <td className="p-3.5 text-right whitespace-nowrap min-w-[240px]">
                      <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {/* Record standard: View · Edit first, then module actions */}
                        <button
                          type="button"
                          aria-label={`View ${item.code}`}
                          title="View"
                          onClick={() => setDrawingForm({ drawing: item, mode: "view" })}
                          className="h-7 w-7 rounded-lg hover:bg-surface-hover text-muted-foreground hover:text-foreground inline-flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Edit ${item.code}`}
                          title="Edit details"
                          onClick={() => setDrawingForm({ drawing: item, mode: "edit" })}
                          className="h-7 w-7 rounded-lg hover:bg-surface-hover text-muted-foreground hover:text-foreground inline-flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {item.fileUrl ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleViewDrawing(item)}
                              className="h-7 px-2 rounded-lg border border-border bg-surface hover:bg-sunken text-foreground font-semibold text-xs inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                              title="Open the drawing file"
                            >
                              <ExternalLink className="h-3 w-3 shrink-0" />
                              <span>View Drawing</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadDrawing(item)}
                              className="h-7 px-2 rounded-lg border border-border bg-surface hover:bg-sunken text-foreground font-semibold text-xs inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                              title="Download drawing file"
                            >
                              <Download className="h-3 w-3 shrink-0" />
                              <span>Download</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenReviewModal(item)}
                            className="h-7 px-2 rounded-lg border border-danger-border bg-danger-soft text-danger-text hover:opacity-90 font-semibold text-xs inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                            title="Drawing is Missing — attach R0 file"
                          >
                            <Upload className="h-3 w-3 shrink-0" />
                            <span>Drawing is Missing · Attach</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPreviewDrawing(item)}
                          className="h-7 px-2 rounded-lg border border-border bg-surface hover:bg-sunken text-foreground font-semibold text-xs inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                          title="Blueprint CAD preview"
                        >
                          <Maximize2 className="h-3 w-3 shrink-0" />
                          <span>Blueprint</span>
                        </button>
                        {onOpenMarkupStudio && (
                          <button
                            type="button"
                            onClick={() => onOpenMarkupStudio(item)}
                            className="h-7 px-2 rounded-lg border border-border bg-surface hover:bg-sunken text-foreground font-semibold text-xs inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                            title="Markup studio & revision compare"
                          >
                            <PenTool className="h-3 w-3 text-primary shrink-0" />
                            <span>Markup</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenReviewModal(item)}
                          className="h-7 px-2 rounded-lg border border-success-border bg-success-soft text-success-text font-semibold text-xs inline-flex items-center gap-1 transition-colors hover:bg-success-soft cursor-pointer whitespace-nowrap"
                          title="Review / GFC stamp"
                        >
                          <ShieldCheck className="h-3 w-3 shrink-0" />
                          <span>Review</span>
                        </button>
                        {canDelete && (
                          <button aria-label="Move drawing to trash"
                            type="button"
                            onClick={() => setTrashTarget(item)}
                            className="h-7 w-7 rounded-lg hover:bg-danger-soft text-muted-foreground hover:text-danger-text inline-flex items-center justify-center transition-colors cursor-pointer"
                            title="Move drawing to trash (super admin)"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}

      {/* Blueprint CAD Sheet Inspection Working Document Canvas */}
      {previewDrawing && (
        <WorkingDocumentLayout
          title={`${previewDrawing.code}: ${previewDrawing.title}`}
          badge={previewDrawing.status}
          badgeColor={previewDrawing.status === "Approved (GFC)" ? "bg-success-soft text-success-text border border-success-border" : "bg-surface text-accent-soft-text border border-border"}
          category="Architectural Blueprint & GFC Inspection"
          icon={Compass}
          iconBg="bg-surface text-accent-soft-text dark:text-muted-foreground"
          description={`High-fidelity vector engineering sheet verification for ${previewDrawing.project} (${previewDrawing.discipline}).`}
          breadcrumbs={[
            { label: "Design tracking desk" },
            { label: "Drawing register", onClick: () => setPreviewDrawing(null) },
            { label: `${previewDrawing.code} - ${previewDrawing.title}` }
          ]}
          onBack={() => setPreviewDrawing(null)}
          backLabel="Back to Drawing Register"
          headerActions={
            <div className="flex items-center gap-2">
              {previewDrawing.fileUrl ? (
                <>
                  <AppButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleViewDrawing(previewDrawing)}
                    className="text-xs h-9 font-semibold gap-1.5"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>View Drawing</span>
                  </AppButton>
                  <AppButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleDownloadDrawing(previewDrawing)}
                    className="text-xs h-9 font-semibold gap-1.5"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download file</span>
                  </AppButton>
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-danger-border bg-danger-soft text-danger-text text-xs font-semibold">
                  <AlertCircle className="h-3.5 w-3.5" />
                  <span>Drawing is Missing</span>
                </span>
              )}
              <AppButton
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.print()}
                className="text-xs h-9 font-semibold gap-1.5"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print blueprint</span>
              </AppButton>
              {onOpenMarkupStudio && (
                <AppButton
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenMarkupStudio(previewDrawing)}
                  className="text-xs h-9 font-semibold gap-1.5"
                >
                  <PenTool className="h-3.5 w-3.5 text-primary" />
                  <span>Markup Studio &amp; Compare</span>
                </AppButton>
              )}
              <AppButton
                type="button"
                variant="primary"
                size="sm"
                onClick={() => onOpenReviewModal(previewDrawing)}
                className="text-xs h-9 font-semibold gap-1.5"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Open stage-gate review</span>
              </AppButton>
            </div>
          }
        >
          <div className="space-y-6">
            {/* Blueprint Overview Info Header */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="p-3.5 rounded-lg bg-muted/20 border border-border space-y-1">
                <span className="text-xs font-semibold text-muted-foreground block">Project / development</span>
                <span className="text-xs font-semibold text-foreground">{previewDrawing.project}</span>
              </div>
              <div className="p-3.5 rounded-lg bg-muted/20 border border-border space-y-1">
                <span className="text-xs font-semibold text-muted-foreground block">Discipline</span>
                <span className="text-xs font-semibold text-foreground">{previewDrawing.discipline}</span>
              </div>
              <div className="p-3.5 rounded-lg bg-muted/20 border border-border space-y-1">
                <span className="text-xs font-semibold text-muted-foreground block">Author consultant</span>
                <span className="text-xs font-semibold text-foreground">{previewDrawing.consultant}</span>
              </div>
              <div className="p-3.5 rounded-lg bg-muted/20 border border-border space-y-1">
                <span className="text-xs font-semibold text-muted-foreground block">Revision & date</span>
                <span className="text-xs font-semibold font-mono text-foreground">Rev {previewDrawing.revision} • {previewDrawing.submittedDate ? designDate(previewDrawing.submittedDate) : "Not submitted yet"}</span>
              </div>
            </div>

            {/* CAD Blueprint Canvas Simulation */}
            <div
              className="h-96 w-full rounded-lg bg-foreground border border-border relative overflow-hidden flex flex-col justify-between p-6 font-mono select-none shadow-lg text-background"
              style={{
                backgroundImage: "radial-gradient(#0ea5e9 1px, transparent 1px)",
                backgroundSize: "24px 24px"
              }}
            >
              {/* Engineering Coordinate Grid Markers */}
              <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
                <span>GRID COORD: A1-F8 | SCALE: 1:100 METRIC | PROJECTION: ORTHOGRAPHIC</span>
                <span>Chandak design & engineering studio</span>
              </div>

              {/* Center Wireframe Graphics simulation */}
              <div className="flex flex-col items-center justify-center space-y-3 opacity-90 my-auto">
                <div className="w-80 h-44 border border-info-border rounded-lg flex items-center justify-center relative bg-info-soft">
                  <div className="w-64 h-32 border border-border/40 rounded-lg flex flex-col items-center justify-center p-4 text-center">
                    <span className="text-sm font-semibold text-muted-foreground tracking-wider">
                      {previewDrawing.title}
                    </span>
                    <span className="text-xs text-muted-foreground/80 font-mono mt-1">
                      Sheet {previewDrawing.code} • REV {previewDrawing.revision}
                    </span>
                  </div>
                  <div className="absolute -top-3 bg-surface px-3 text-xs text-muted-foreground font-semibold border border-border rounded">
                    Section x-x' elevation architectural
                  </div>
                </div>
              </div>

              {/* Title Block Bottom Right */}
              <div className="flex items-end justify-between border-t border-border pt-3">
                <div className="text-xs text-muted space-y-0.5">
                  <div>Author: <strong className="text-foreground font-semibold">{previewDrawing.consultant}</strong></div>
                  <div>Sheet no: <strong className="text-foreground font-mono font-semibold">{previewDrawing.code}</strong></div>
                  <div>Workflow status: <strong className="text-success-text font-semibold">{previewDrawing.status}</strong></div>
                </div>

                {previewDrawing.status === "Approved (GFC)" && (
                  <div className="p-3 rounded-lg border-2 border-success-border bg-success text-success-text text-center font-semibold text-xs shadow-lg rotate-[-3deg]">
                    Good for construction (GFC)
                  </div>
                )}
              </div>
            </div>
          </div>
        </WorkingDocumentLayout>
      )}

      <DesignTrashConfirmModal
        drawing={trashTarget}
        busy={trashing}
        onClose={() => !trashing && setTrashTarget(null)}
        onConfirm={handleConfirmTrashDrawing}
      />
    </div>
  );
};

