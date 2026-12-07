"use client";

import React, { useState, useMemo } from "react";
import { DrawingItem, DrawingStatus } from "../types";
import { 
  CheckCircle2, 
  Clock, 
  AlertCircle, 
  Eye, 
  FileCheck, 
  ShieldCheck, 
  Search, 
  Building2, 
  Building,
  SlidersHorizontal, 
  Sparkles, 
  Download, 
  Stamp, 
  MessageSquare,
  PenTool,
  Trash2,
  X
} from "lucide-react";
import { toast } from "react-toastify";
import { DesignTrashConfirmModal } from "./DesignTrashConfirmModal";
import { DesignMultiSelectDropdown, DropdownOption } from "./DesignMultiSelectDropdown";
import { DesignMasterStore } from "../services/designMasterStore";
import { designDate } from "../utils/designDate";
import { UniversalFilterBar } from "@/components/ui/UniversalFilterBar";
import { MetricStrip, type MetricItem } from "@/components/ui/MetricStrip";
import { AppPagination } from "@/components/ui/AppPagination";

interface ApprovalsReviewQueueProps {
  drawings: DrawingItem[];
  onOpenReviewModal: (drawing: DrawingItem) => void;
  onOpenMarkupStudio?: (drawing: DrawingItem) => void;
  canDelete?: boolean;
}

export const ApprovalsReviewQueue: React.FC<ApprovalsReviewQueueProps> = ({
  drawings,
  onOpenReviewModal,
  onOpenMarkupStudio,
  canDelete = false,
}) => {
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
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStatusFilters, setSelectedStatusFilters] = useState<string[]>([]);
  const [selectedDisciplineFilters, setSelectedDisciplineFilters] = useState<string[]>([]);
  const [selectedProjectFilters, setSelectedProjectFilters] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const disciplines = useMemo(() => {
    const fromMasters = (DesignMasterStore.getState().disciplines || []).map(d => d.name);
    const fromDrawings = drawings.map(d => d.discipline);
    return Array.from(new Set([...fromMasters, ...fromDrawings])).filter(Boolean);
  }, [drawings]);
  const uniqueProjects = useMemo(() => Array.from(new Set(drawings.map(d => d.project))), [drawings]);

  const filteredDrawings = useMemo(() => {
    return drawings.filter(d => {
      if (selectedStatusFilters.length > 0) {
        const matches = selectedStatusFilters.some(
          (f) => f === d.status || (f === "Approved (GFC)" && d.status === "Site Handed Over")
        );
        if (!matches) return false;
      }
      if (selectedDisciplineFilters.length > 0 && !selectedDisciplineFilters.includes(d.discipline)) return false;
      if (selectedProjectFilters.length > 0 && !selectedProjectFilters.includes(d.project)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          (d.code || "").toLowerCase().includes(q) ||
          (d.title || "").toLowerCase().includes(q) ||
          (d.project || "").toLowerCase().includes(q) ||
          (d.consultant || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [drawings, selectedStatusFilters, selectedDisciplineFilters, selectedProjectFilters, searchQuery]);

  const underReviewCount = drawings.filter(d => d.status === "Under Review").length;
  const revisionReqCount = drawings.filter(d => d.status === "Revision Requested").length;
  const readyForGfcCount = drawings.filter(d => d.status === "Approved").length;
  const completedGfcCount = drawings.filter(d => d.status === "Approved (GFC)" || d.status === "Site Handed Over").length;

  // Dropdown options
  const statusOptions = useMemo<DropdownOption[]>(() => {
    return [
      {
        value: "Under Review",
        label: "Under Review",
        count: underReviewCount,
        colorDot: "var(--warning)",
        subtitle: "Pending Approve / Reject decision"
      },
      {
        value: "Revision Requested",
        label: "Revision Requested",
        count: drawings.filter(d => d.status === "Revision Requested").length,
        colorDot: "var(--danger)",
        subtitle: "Returned for next revision"
      },
      {
        value: "Approved",
        label: "Approved (Pending GFC)",
        count: readyForGfcCount,
        colorDot: "var(--info)",
        subtitle: "Ready for Final GFC Release"
      },
      {
        value: "Approved (GFC)",
        label: "Approved (GFC)",
        count: completedGfcCount,
        colorDot: "var(--success)",
        subtitle: "Approval cycle complete"
      }
    ];
  }, [drawings, underReviewCount, readyForGfcCount, completedGfcCount]);

  const disciplineOptions = useMemo<DropdownOption[]>(() => {
    return disciplines.map(d => {
      const cnt = drawings.filter(item => item.discipline === d).length;
      return {
        value: d,
        label: d,
        count: cnt,
        subtitle: `${cnt} drawing${cnt === 1 ? "" : "s"}`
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

  const totalActiveFilterCount =
    selectedStatusFilters.length +
    selectedDisciplineFilters.length +
    selectedProjectFilters.length;

  const handleClearAllFilters = () => {
    setSelectedStatusFilters([]);
    setSelectedDisciplineFilters([]);
    setSelectedProjectFilters([]);
    setSearchQuery("");
    setPage(1);
  };

  const pagedDrawings = useMemo(() => {
    if (pageSize <= 0) return filteredDrawings;
    const start = (page - 1) * pageSize;
    return filteredDrawings.slice(start, start + pageSize);
  }, [filteredDrawings, page, pageSize]);

  const metricItems: MetricItem[] = [
    {
      id: "under-review",
      label: "1. Pending review",
      value: underReviewCount,
      sublabel: "Approve / Resubmit / Reject",
      tone: "warning",
      icon: <Clock className="h-4 w-4" />,
      active: selectedStatusFilters.includes("Under Review"),
      onClick: () => {
        setPage(1);
        setSelectedStatusFilters(selectedStatusFilters.includes("Under Review") ? [] : ["Under Review"]);
      },
    },
    {
      id: "revision-requested",
      label: "2. Returned / Resubmit",
      value: revisionReqCount,
      sublabel: "Awaiting revised sheet",
      tone: "danger",
      icon: <AlertCircle className="h-4 w-4" />,
      active: selectedStatusFilters.includes("Revision Requested"),
      onClick: () => {
        setPage(1);
        setSelectedStatusFilters(selectedStatusFilters.includes("Revision Requested") ? [] : ["Revision Requested"]);
      },
    },
    {
      id: "ready-gfc",
      label: "3. Ready for Final GFC",
      value: readyForGfcCount,
      sublabel: "Approved, issue final GFC",
      tone: "info",
      icon: <ShieldCheck className="h-4 w-4" />,
      active: selectedStatusFilters.includes("Approved"),
      onClick: () => {
        setPage(1);
        setSelectedStatusFilters(selectedStatusFilters.includes("Approved") ? [] : ["Approved"]);
      },
    },
    {
      id: "completed-gfc",
      label: "4. GFC Completed",
      value: completedGfcCount,
      sublabel: "Approval ended & QR live",
      tone: "success",
      icon: <CheckCircle2 className="h-4 w-4" />,
      active: selectedStatusFilters.includes("Approved (GFC)"),
      onClick: () => {
        setPage(1);
        setSelectedStatusFilters(selectedStatusFilters.includes("Approved (GFC)") ? [] : ["Approved (GFC)"]);
      },
    },
  ];

  return (
    <div className="space-y-4">
      <UniversalFilterBar
        searchValue={searchQuery}
        onSearchChange={(val) => {
          setPage(1);
          setSearchQuery(val);
        }}
        searchPlaceholder="Search drawing code, title, project or consultant…"
        searchAriaLabel="Search approvals review queue"
        activeFilterCount={totalActiveFilterCount}
        onResetFilters={handleClearAllFilters}
        showingCount={filteredDrawings.length}
        totalCount={drawings.length}
        countLabel="review items"
        filters={
          <>
            <DesignMultiSelectDropdown
              label="Review status"
              icon={<Clock className="h-3.5 w-3.5" />}
              options={statusOptions}
              selectedValues={selectedStatusFilters}
              onChange={(vals) => {
                setPage(1);
                setSelectedStatusFilters(vals);
              }}
              placeholder="All queue items"
              searchPlaceholder="Filter status..."
              showSearch={false}
            />
            <DesignMultiSelectDropdown
              label="Discipline"
              icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
              options={disciplineOptions}
              selectedValues={selectedDisciplineFilters}
              onChange={(vals) => {
                setPage(1);
                setSelectedDisciplineFilters(vals);
              }}
              placeholder={`All Disciplines (${disciplines.length})`}
              searchPlaceholder="Search discipline..."
            />
            <DesignMultiSelectDropdown
              label="Projects"
              icon={<Building className="h-3.5 w-3.5" />}
              options={projectOptions}
              selectedValues={selectedProjectFilters}
              onChange={(vals) => {
                setPage(1);
                setSelectedProjectFilters(vals);
              }}
              placeholder={`All Projects (${uniqueProjects.length})`}
              searchPlaceholder="Search project..."
            />
          </>
        }
        activeChips={
          totalActiveFilterCount > 0 ? (
            <>
              <span className="text-[11px] font-semibold text-muted mr-1 shrink-0">
                Active filters:
              </span>
              {selectedStatusFilters.map((st) => (
                <span
                  key={`st-${st}`}
                  className="px-2 py-0.5 rounded-full bg-sunken text-foreground border border-border text-[11px] font-medium inline-flex items-center gap-1"
                >
                  <span>{st}</span>
                  <button
                    aria-label={`Remove ${st}`}
                    type="button"
                    onClick={() => setSelectedStatusFilters((prev) => prev.filter((x) => x !== st))}
                    className="hover:text-danger-text cursor-pointer p-0.5"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
              ))}
              {selectedDisciplineFilters.map((d) => (
                <span
                  key={`disc-${d}`}
                  className="px-2 py-0.5 rounded-full bg-sunken text-foreground border border-border text-[11px] font-medium inline-flex items-center gap-1"
                >
                  <span>{d}</span>
                  <button
                    aria-label={`Remove ${d}`}
                    type="button"
                    onClick={() => setSelectedDisciplineFilters((prev) => prev.filter((x) => x !== d))}
                    className="hover:text-danger-text cursor-pointer p-0.5"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
              ))}
              {selectedProjectFilters.map((p) => (
                <span
                  key={`proj-${p}`}
                  className="px-2 py-0.5 rounded-full bg-sunken text-foreground border border-border text-[11px] font-medium inline-flex items-center gap-1"
                >
                  <span>{p}</span>
                  <button
                    aria-label={`Remove ${p}`}
                    type="button"
                    onClick={() => setSelectedProjectFilters((prev) => prev.filter((x) => x !== p))}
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

      <MetricStrip items={metricItems} columns={4} />

      {/* Review Queue Cards */}
      <div className="space-y-3">
        {pagedDrawings.length === 0 ? (
          <div className="text-center py-14 p-6 rounded-[var(--radius-card)] border border-border bg-surface text-muted text-xs">
            No drawing sheets found matching the current review filter.
          </div>
        ) : (
          pagedDrawings.map((drawing) => (
            <div 
              key={drawing.id} 
              className="p-4 sm:p-5 rounded-lg border border-border bg-surface shadow-xs hover:border-success-border transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-xs text-foreground bg-sunken px-2 py-0.5 rounded border border-border">
                    {drawing.code}
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-sunken text-muted-foreground">
                    {drawing.discipline}
                  </span>
                  <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-info-soft text-info-text border border-info-border">
                    Rev {drawing.revision}
                  </span>
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                    drawing.status === "Approved (GFC)" || drawing.status === "Site Handed Over"
                      ? "bg-success-soft text-success-text border-success-border"
                      : drawing.status === "Approved"
                      ? "bg-info-soft text-info-text border-info-border"
                      : drawing.status === "Under Review"
                      ? "bg-warning-soft text-warning-text border-warning-border"
                      : "bg-danger-soft text-danger-text border-danger-border"
                  }`}>
                    {drawing.status === "Approved" ? "Approved (Pending GFC)" : drawing.status}
                  </span>
                </div>

                <h4 className="text-sm font-semibold text-foreground">
                  {drawing.title}
                </h4>

                <div className="flex flex-wrap items-center gap-y-1 gap-x-4 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1 font-medium text-foreground">
                    <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>{drawing.project}</span>
                  </span>
                  <span>Consultant: <strong className="text-foreground">{drawing.consultant}</strong></span>
                  <span>Submitted: <strong className="text-foreground font-mono">{drawing.submittedDate ? designDate(drawing.submittedDate) : "not yet"}</strong></span>
                  {drawing.approvedDate && (
                    <span className="text-success-text font-semibold">
                      {drawing.status === "Approved (GFC)" || drawing.status === "Site Handed Over" ? "GFC Date:" : "Approved Date:"} {designDate(drawing.approvedDate)}
                    </span>
                  )}
                </div>

                {drawing.description && (
                  <p className="text-xs text-muted-foreground italic bg-sunken p-2 rounded-lg border border-border">
                    "{drawing.description}"
                  </p>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2 shrink-0 self-end md:self-center">
                {onOpenMarkupStudio && (
                  <button
                    type="button"
                    onClick={() => onOpenMarkupStudio(drawing)}
                    className="h-8 px-3 rounded-lg border border-border bg-surface hover:bg-sunken text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer"
                    title="Open interactive Vector Markup Studio & Compare"
                  >
                    <PenTool className="h-3.5 w-3.5 text-primary" />
                    <span>Markup &amp; Compare</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenReviewModal(drawing)}
                  className={`h-8 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all shadow-sm cursor-pointer ${
                    drawing.status === "Approved"
                      ? "bg-primary text-primary-foreground hover:opacity-90"
                      : drawing.status === "Approved (GFC)" || drawing.status === "Site Handed Over"
                      ? "border border-success-border bg-success-soft text-success-text hover:opacity-90"
                      : "bg-success text-white hover:opacity-90"
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>
                    {drawing.status === "Under Review"
                      ? "Review (Approve / Reject)"
                      : drawing.status === "Approved"
                      ? "Finalize GFC Approval"
                      : drawing.status === "Approved (GFC)" || drawing.status === "Site Handed Over"
                      ? "View Final Certificate"
                      : "Resubmit Next Revision"}
                  </span>
                </button>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => setTrashTarget(drawing)}
                    className="h-8 px-2.5 rounded-lg border border-danger-border bg-danger-soft text-danger-text text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    title="Move drawing to trash (Super Admin)"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Trash</span>
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {filteredDrawings.length > 0 && (
        <AppCardPaginationBar
          page={page}
          pageSize={pageSize}
          totalItems={filteredDrawings.length}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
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

function AppCardPaginationBar({
  page,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (p: number) => void;
  onPageSizeChange: (s: number) => void;
}) {
  return (
    <div className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface">
      <AppPagination
        mode="paged"
        page={page}
        pageSize={pageSize}
        totalItems={totalItems}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        label="review items"
      />
    </div>
  );
}
