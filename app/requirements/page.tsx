"use client";
import { useRecordHighlight } from "@/components/ui/record";
import { toast } from 'react-toastify';

import React, { useState, useEffect, useMemo, useRef, Suspense } from "react";
import { AppCard, AppCardContent } from "@/components/ui/AppCard";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { AppTable, AppTableContainer, AppTableHeader, AppTableRow, AppTableHead, AppTableBody, AppTableCell } from "@/components/ui/AppTable";
import { createClient } from "@/utils/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { appendReturnTo, currentBrowserUrl } from "@/lib/navigation/list-state";
import {
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Eye,
  Edit2,
  Calendar,
  AlertCircle,
  AlertTriangle,
  RotateCcw,
  X,
  Search,
  CheckCircle2,
  Clock,
  Layers,
  LayoutList,
  Printer,
  Settings2,
  GripVertical
} from "lucide-react";
import { useLocalReportConfig, UIFieldDefinition } from "@/hooks/useLocalReportConfig";
import DynamicReportBuilder from "@/components/reports/DynamicReportBuilder";
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, horizontalListSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useIsDesktop } from "@/hooks/useMediaQuery";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { TicketCreationWizard } from "@/components/tickets/TicketCreationWizard";
import { EditRequirementModal } from "@/components/requirements/EditRequirementModal";
import { RequirementPrintModal } from "@/components/requirements/RequirementPrintModal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { formatDate, StatusBadge, statusTone, PriorityIndicator, UserCell, DueDateCell } from "@/components/ui/data";
import { extractDateExtension } from "@/lib/utils/date-extension";
import { EmptyState } from "@/components/ui/feedback/States";
import { MultiSelectFilter } from "@/components/ui/MultiSelectFilter";
import { useSavedFilters, SavedFilter } from "@/hooks/useSavedFilters";
import { SavedFiltersDropdown } from "@/components/ui/SavedFiltersDropdown";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { cn } from "@/lib/utils";
import { ResetFiltersButton } from "@/components/ui/ResetFiltersButton";
import { ResultCount } from "@/components/ui/ResultCount";

interface RequirementItem {
  id: string;
  dbId: string;
  title: string;
  scope: string;
  softwareSystem: string;
  module: string;
  subModule: string;
  category: string;
  subCategory: string;
  priority: string;
  priorityColor: string | null;
  department: string;
  createdBy: string;
  assignee: string;
  requester: string;
  stage: string;
  approvalStatus: string;
  taskStatus: string;
  hasActiveTasks?: boolean;
  currentApprover: string;
  currentApproverId?: string | null;
  createdAt: string;
  createdDateRaw: string;
  ageing: number;
  storyPoints: number;
  acceptanceCriteria?: string;
  tags: string[];
  targetRelease?: string;
  objective?: string;
  functionalScope?: string;
  technicalScope?: string;
  isDeleted?: boolean;
  dueDate?: string | null;
  sourceTicketId?: string | null;
  overdueDays?: number;
  remainingDays?: number;
  tatStatus?: string | null;
  requirementReason?: string | null;
  original_start_date?: string | null;
  original_end_date?: string | null;
  extended_start_date?: string | null;
  extended_end_date?: string | null;
  extended_days?: number;
  extension_count?: number;
  last_extended_at?: string | null;
  last_extended_by_name?: string | null;
}

interface ReqListFilterPayload {
  search: string;
  systems: string[];
  departments: string[];
  statuses: string[];
  priorities: string[];
  assignees: string[];
  requesters: string[];
  dateMode: "CREATED" | "DUE" | "BOTH";
  createdFrom: string;
  createdTo: string;
  dueFrom: string;
  dueTo: string;
  kpiCard: null | "PENDING" | "APPROVED" | "IN_PROGRESS" | "REJECTED" | "OVERDUE";
}

const INITIAL_REQUIREMENT_FIELDS: UIFieldDefinition[] = [
  { field_key: "id", display_name: "Requirement", data_type: "text", is_default: true, default_width: 140 },
  { field_key: "title", display_name: "Title", data_type: "text", is_default: true, default_width: 240 },
  { field_key: "softwareSystem", display_name: "System or asset", data_type: "text", is_default: true, default_width: 150 },
  { field_key: "module", display_name: "Module", data_type: "text", is_default: true, default_width: 130 },
  { field_key: "priority", display_name: "Priority", data_type: "badge", is_default: true, default_width: 110 },
  { field_key: "storyPoints", display_name: "Points", data_type: "number", is_default: true, default_width: 80 },
  { field_key: "dueDate", display_name: "Due Date", data_type: "date", is_default: true, default_width: 120 },
  { field_key: "department", display_name: "Requested department", data_type: "text", is_default: true, default_width: 140 },
  { field_key: "createdBy", display_name: "Requested by", data_type: "text", is_default: true, default_width: 150 },
  { field_key: "assignee", display_name: "Assignee", data_type: "text", is_default: true, default_width: 160 },
  { field_key: "taskStatus", display_name: "Task status", data_type: "badge", is_default: true, default_width: 140 },
  { field_key: "approvalStatus", display_name: "Approval", data_type: "badge", is_default: true, default_width: 150 },
];

function DraggableReqTableHead({ col }: { col: { field_id: string; field_key: string; display_name: string } }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: col.field_id });
  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
    zIndex: isDragging ? 40 : undefined,
  };
  return (
    <AppTableHead
      ref={setNodeRef}
      style={style}
      className={cn(
        col.field_key === "id" && "w-[140px]",
        col.field_key === "title" && "min-w-[220px]",
        col.field_key === "storyPoints" && "text-right"
      )}
    >
      <div
        className={cn(
          "inline-flex items-center gap-1 cursor-grab active:cursor-grabbing select-none group",
          col.field_key === "storyPoints" && "justify-end w-full"
        )}
        title="Drag to shuffle column order"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-3 w-3 text-muted opacity-0 group-hover:opacity-100 transition-opacity shrink-0" aria-hidden />
        <span>{col.display_name}</span>
      </div>
    </AppTableHead>
  );
}

function istDay(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
}

export default function RequirementsPage() {
  return (
    <Suspense fallback={<div className="flex h-[60vh] items-center justify-center"><ChandakLoader size="lg" title="Loading requirements…" /></div>}>
      <RequirementsPageContent />
    </Suspense>
  );
}

function RequirementsPageContent() {
  const router = useRouter();
  const supabase = createClient();
  const { hasPermission, loading: permsLoading } = usePermissions();

  const [mounted, setMounted] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [reqs, setReqs] = useState<RequirementItem[]>([]);
  const [loadingReqs, setLoadingReqs] = useState(true);
  const [showWizard, setShowWizard] = useState(false);
  // Record standard: highlight the requirement just raised (?created=<code> or this page's wizard).
  const createdFromUrl = useRecordHighlight();
  const [createdHere, setCreatedHere] = useState<string | null>(null);
  useEffect(() => {
    if (!createdHere) return;
    const t = window.setTimeout(() => setCreatedHere(null), 4000);
    return () => window.clearTimeout(t);
  }, [createdHere]);
  const highlightId = createdHere || createdFromUrl;
  const [editReqId, setEditReqId] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [printTargetReq, setPrintTargetReq] = useState<RequirementItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);

  // Filters State
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSystems, setSelectedSystems] = useState<string[]>([]);
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [selectedPriorities, setSelectedPriorities] = useState<string[]>([]);
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([]);
  const [selectedRequesters, setSelectedRequesters] = useState<string[]>([]);

  // Interactive KPI Card Filter: null | "PENDING" | "APPROVED" | "IN_PROGRESS" | "REJECTED" | "OVERDUE"
  const [kpiCard, setKpiCard] = useState<null | "PENDING" | "APPROVED" | "IN_PROGRESS" | "REJECTED" | "OVERDUE">(null);

  // Date Filtering Mode & State
  const [dateMode, setDateMode] = useState<"CREATED" | "DUE" | "BOTH">("CREATED");
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");
  const [dateError, setDateError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const REQS_PAGE_SIZE = 50;
  const isDesktop = useIsDesktop();
  const {
    layout: reqColumnLayout,
    availableFields: reqAvailableFields,
    loading: reqColumnsLoading,
    saveLayout: saveReqColumnLayout,
    resetToDefault: resetReqColumnLayout,
  } = useLocalReportConfig("REQUIREMENTS_LIST", INITIAL_REQUIREMENT_FIELDS);
  const [isColumnsOpen, setIsColumnsOpen] = useState(false);

  const visibleColumns = useMemo(
    () => [...reqColumnLayout].filter((c) => c.is_visible).sort((a, b) => a.display_order - b.display_order),
    [reqColumnLayout]
  );

  const columnSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleColumnDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const sorted = [...reqColumnLayout].sort((a, b) => a.display_order - b.display_order);
    const oldIndex = sorted.findIndex((i) => i.field_id === active.id);
    const newIndex = sorted.findIndex((i) => i.field_id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const reordered = arrayMove(sorted, oldIndex, newIndex).map((item, idx) => ({
      ...item,
      display_order: idx + 1,
    }));
    await saveReqColumnLayout(reordered);
  };

  const isReqListFilterHydratedRef = useRef(false);
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem("chandak_requirements_list_filter_state_v1");
      if (raw) {
        const p = JSON.parse(raw);
        if (p && typeof p === "object") {
          if (typeof p.searchQuery === "string") setSearchQuery(p.searchQuery);
          if (Array.isArray(p.selectedSystems)) setSelectedSystems(p.selectedSystems);
          if (Array.isArray(p.selectedDepartments)) setSelectedDepartments(p.selectedDepartments);
          if (Array.isArray(p.selectedStatuses)) setSelectedStatuses(p.selectedStatuses);
          if (Array.isArray(p.selectedPriorities)) setSelectedPriorities(p.selectedPriorities);
          if (Array.isArray(p.selectedAssignees)) setSelectedAssignees(p.selectedAssignees);
          if (Array.isArray(p.selectedRequesters)) setSelectedRequesters(p.selectedRequesters);
          if (p.kpiCard !== undefined) setKpiCard(p.kpiCard);
          if (p.dateMode) setDateMode(p.dateMode);
          if (typeof p.createdFrom === "string") setCreatedFrom(p.createdFrom);
          if (typeof p.createdTo === "string") setCreatedTo(p.createdTo);
          if (typeof p.dueFrom === "string") setDueFrom(p.dueFrom);
          if (typeof p.dueTo === "string") setDueTo(p.dueTo);
          if (typeof p.currentPage === "number" && p.currentPage >= 1) setCurrentPage(p.currentPage);
        }
      }
    } catch { /* ignore */ }
    isReqListFilterHydratedRef.current = true;
  }, []);

  const prevReqFilterSigRef = useRef<string | null>(null);
  const reqFilterSig = useMemo(
    () =>
      JSON.stringify({
        searchQuery,
        selectedSystems,
        selectedDepartments,
        selectedStatuses,
        selectedPriorities,
        selectedAssignees,
        selectedRequesters,
        kpiCard,
        dateMode,
        createdFrom,
        createdTo,
        dueFrom,
        dueTo,
      }),
    [searchQuery, selectedSystems, selectedDepartments, selectedStatuses, selectedPriorities, selectedAssignees, selectedRequesters, kpiCard, dateMode, createdFrom, createdTo, dueFrom, dueTo]
  );

  useEffect(() => {
    if (!isReqListFilterHydratedRef.current) return;
    if (prevReqFilterSigRef.current !== null && prevReqFilterSigRef.current !== reqFilterSig) {
      setCurrentPage(1);
    }
    prevReqFilterSigRef.current = reqFilterSig;
  }, [reqFilterSig]);

  useEffect(() => {
    if (!isReqListFilterHydratedRef.current) return;
    try {
      window.sessionStorage.setItem(
        "chandak_requirements_list_filter_state_v1",
        JSON.stringify({
          searchQuery,
          selectedSystems,
          selectedDepartments,
          selectedStatuses,
          selectedPriorities,
          selectedAssignees,
          selectedRequesters,
          kpiCard,
          dateMode,
          createdFrom,
          createdTo,
          dueFrom,
          dueTo,
          currentPage,
        })
      );
    } catch { /* ignore */ }
  }, [searchQuery, selectedSystems, selectedDepartments, selectedStatuses, selectedPriorities, selectedAssignees, selectedRequesters, kpiCard, dateMode, createdFrom, createdTo, dueFrom, dueTo, currentPage]);

  const searchParams = useSearchParams();
  useEffect(() => {
    if (searchParams?.get("create") === "true") {
      setShowWizard(true);
    }
    const sliceParam = searchParams?.get("slice");
    if (sliceParam) {
      if (sliceParam === "pending_approval") setKpiCard("PENDING");
      else if (sliceParam === "approved" || sliceParam === "on_time") setKpiCard("APPROVED");
      else if (sliceParam === "in_progress" || sliceParam === "open") setKpiCard("IN_PROGRESS");
      else if (sliceParam === "rejected") setKpiCard("REJECTED");
      else if (sliceParam === "overdue") setKpiCard("OVERDUE");
      if (typeof window !== "undefined") {
        try {
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete("slice");
          window.history.replaceState({}, "", cleanUrl.pathname + (cleanUrl.searchParams.toString() ? `?${cleanUrl.searchParams.toString()}` : ""));
        } catch { /* ignore */ }
      }
    }
  }, [searchParams]);

  useEffect(() => {
    setMounted(true);
    setIsSuperAdmin(hasPermission("SUPER_ADMIN"));
    supabase.auth.getUser().then(({ data }: any) => {
      if (data?.user) setCurrentUserId(data.user.id);
    });
  }, [hasPermission, supabase]);

  // Saved Filters Integration
  const currentFilterPayload: ReqListFilterPayload = useMemo(() => ({
    search: searchQuery,
    systems: selectedSystems,
    departments: selectedDepartments,
    statuses: selectedStatuses,
    priorities: selectedPriorities,
    assignees: selectedAssignees,
    requesters: selectedRequesters,
    dateMode,
    createdFrom,
    createdTo,
    dueFrom,
    dueTo,
    kpiCard
  }), [searchQuery, selectedSystems, selectedDepartments, selectedStatuses, selectedPriorities, selectedAssignees, selectedRequesters, dateMode, createdFrom, createdTo, dueFrom, dueTo, kpiCard]);

  const {
    savedFilters,
    activeSavedFilterId,
    saveCurrentFilter,
    updateSavedFilter,
    applySavedFilter,
    deleteSavedFilter
  } = useSavedFilters<ReqListFilterPayload>(
    "chandak_requirements_list_v1",
    currentUserId,
    (payload) => {
      setSearchQuery(payload.search || "");
      setSelectedSystems(payload.systems || []);
      setSelectedDepartments(payload.departments || []);
      setSelectedStatuses(payload.statuses || []);
      setSelectedPriorities(payload.priorities || []);
      setSelectedAssignees(payload.assignees || []);
      setSelectedRequesters(payload.requesters || []);
      setDateMode(payload.dateMode || "CREATED");
      setCreatedFrom(payload.createdFrom || "");
      setCreatedTo(payload.createdTo || "");
      setDueFrom(payload.dueFrom || "");
      setDueTo(payload.dueTo || "");
      setKpiCard(payload.kpiCard || null);
    }
  );

  const resetAllFilters = () => {
    setSearchQuery("");
    setSelectedSystems([]);
    setSelectedDepartments([]);
    setSelectedStatuses([]);
    setSelectedPriorities([]);
    setSelectedAssignees([]);
    setSelectedRequesters([]);
    setKpiCard(null);
    setCreatedFrom("");
    setCreatedTo("");
    setDueFrom("");
    setDueTo("");
    setDateError(null);
    try {
      window.sessionStorage.removeItem("chandak_requirements_list_filter_state_v1");
    } catch { /* ignore */ }
  };

  const handleApplySavedFilter = (f: SavedFilter<ReqListFilterPayload>) => {
    applySavedFilter(
      f,
      (payload) => {
        setSearchQuery(payload.search || "");
        setSelectedSystems(payload.systems || []);
        setSelectedDepartments(payload.departments || []);
        setSelectedStatuses(payload.statuses || []);
        setSelectedPriorities(payload.priorities || []);
        setSelectedAssignees(payload.assignees || []);
        setSelectedRequesters(payload.requesters || []);
        setDateMode(payload.dateMode || "CREATED");
        setCreatedFrom(payload.createdFrom || "");
        setCreatedTo(payload.createdTo || "");
        setDueFrom(payload.dueFrom || "");
        setDueTo(payload.dueTo || "");
        setKpiCard(payload.kpiCard || null);
      },
      resetAllFilters
    );
  };

  const loadRequirements = async () => {
    setLoadingReqs(true);
    try {
      let data: any = null;
      try {
        const res = await fetch("/api/requirements", { cache: "no-store" });
        if (res.ok) {
          data = await res.json();
        }
      } catch { }

      if (!data) {
        const m = await import("@/lib/actions/requirements");
        data = await m.fetchRequirements();
      }

      // Fetch assets for INFRA mapping
      const { data: assets } = await supabase.from('assets').select('id, name').eq('is_deleted', false);
      const assetMap = new Map(assets?.map((a: any) => [a.id, a.name]) || []);

      const mapped = data.map((d: any) => {
        const createdDate = new Date(d.created_at);
        const diffTime = Math.abs(new Date().getTime() - createdDate.getTime());
        const ageingDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

        const hasApprovedFlowStep = Array.isArray(d?.requirement_approval_flow) && d.requirement_approval_flow.some((f: any) => f?.status === 'Approved');
        let statusStr = d?.approval_status || 'Draft';
        if (
          statusStr === 'In Progress' &&
          (hasApprovedFlowStep || (Array.isArray(d?.linked_task_statuses) && d.linked_task_statuses.length > 0))
        ) {
          statusStr = 'Approved';
        }
        if (d?.requirement_approval_flow && Array.isArray(d.requirement_approval_flow) && d.requirement_approval_flow.length > 0) {
          if (statusStr === 'Pending' || statusStr === 'Pending Approval') {
            const pendingLevel = d.requirement_approval_flow.find((f: any) => f?.status === 'Pending')?.level;
            const levels = d.requirement_approval_flow.map((f: any) => f?.level).filter((l: any) => typeof l === 'number');
            const totalLevels = levels.length > 0 ? Math.max(...levels) : 1;
            if (pendingLevel) {
              statusStr = `${statusStr} · level ${pendingLevel} of ${totalLevels}`;
            }
          }
        }

        const linkedTaskAssignees: string[] = Array.isArray(d?.linked_task_assignees) ? d.linked_task_assignees : [];
        const assigneeDisplay =
          linkedTaskAssignees.length > 0
            ? linkedTaskAssignees.join(', ')
            : (d?.assignee?.full_name || (d?.current_assignee_id ? 'Assigned' : 'Unassigned'));

        return {
          id: d?.code || d?.requirement_code || d?.id,
          dbId: d?.id,
          title: d?.title || 'Untitled',
          scope: d?.scope || '-',
          softwareSystem: d?.scope === 'INFRA'
            ? (d?.custom_fields?.intake_snapshot?.assetId ? assetMap.get(d?.custom_fields?.intake_snapshot?.assetId) || '-' : '-')
            : (d?.software_system?.name || '-'),
          module: d?.module?.name || '-',
          subModule: d?.sub_module?.name || '-',
          category: d?.category?.name || '-',
          subCategory: d?.sub_category?.name || '-',
          priority: d?.priority?.name || '-',
          priorityColor: d?.priority?.priority_color || null,
          department: d?.department?.name || '-',
          createdBy: d?.creator?.full_name || '-',
          assignee: assigneeDisplay,
          requester: d?.custom_fields?.requested_by_name || d?.requester?.full_name || d?.creator?.full_name || '-',
          stage: d?.current_stage || d?.status?.status_name || 'Requirement Registration',
          approvalStatus: statusStr,
          taskStatus: d?.task_status_summary || '—',
          hasActiveTasks: Boolean(d?.has_active_tasks),
          currentApprover: d?.current_assignee_id ? 'Assigned' : '-',
          currentApproverId: d.current_assignee_id,
          createdAt: formatDate(createdDate),
          createdDateRaw: d?.created_at,
          ageing: ageingDays,
          storyPoints: d.estimated_effort ? parseInt(d.estimated_effort, 10) : 0,
          acceptanceCriteria: d.acceptance_criteria || '',
          tags: d.tags || [],
          targetRelease: d.target_release || d.release_version || '-',
          objective: d.objective,
          functionalScope: d.functional_scope,
          technicalScope: d.technical_scope,
          isDeleted: d.is_deleted,
          dueDate: d.due_date,
          sourceTicketId: d.source_ticket_id,
          overdueDays: d.overdue_days || 0,
          remainingDays: d.remaining_days || 0,
          tatStatus: d.tat_status,
          requirementReason: d.requirement_reason,
          original_start_date: d.original_start_date ?? null,
          original_end_date: d.original_end_date ?? null,
          extended_start_date: d.extended_start_date ?? null,
          extended_end_date: d.extended_end_date ?? null,
          extended_days: d.extended_days ?? 0,
          extension_count: d.extension_count ?? 0,
          last_extended_at: d.last_extended_at ?? null,
          last_extended_by_name: d.last_extended_by_name ?? null,
        };
      });
      setReqs(mapped);
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingReqs(false);
    }
  };

  const handleDeleteClick = (e: React.MouseEvent, dbId: string) => {
    e.stopPropagation();
    setDeleteTargetId(dbId);
  };

  const confirmDelete = async () => {
    if (!deleteTargetId) return;
    setIsDeleting(true);
    try {
      const { deleteRequirement } = await import("@/lib/actions/requirements");
      const { data: { user } } = await supabase.auth.getUser();
      const res = await deleteRequirement(deleteTargetId, user!.id);
      if (res?.error) throw new Error(res.error);
      setDeleteTargetId(null);
      await loadRequirements();
    } catch (err: any) {
      toast.error(err.message || "Couldn't delete the requirement. Try again.");
    } finally {
      setIsDeleting(false);
    }
  };

  useEffect(() => {
    if (mounted) {
      loadRequirements();
    }
  }, [mounted]);

  // Date validation check
  useEffect(() => {
    if (createdFrom && createdTo && createdFrom > createdTo) {
      setDateError("Created 'From' date cannot be later than 'To' date");
    } else if (dueFrom && dueTo && dueFrom > dueTo) {
      setDateError("Due 'From' date cannot be later than 'To' date");
    } else {
      setDateError(null);
    }
  }, [createdFrom, createdTo, dueFrom, dueTo]);

  // Helper to extract base status name (stripping level indicators)
  const baseStatus = (s: string) => (s || "").split(" · ")[0];

  // Overdue check
  const today = istDay(new Date().toISOString());
  const isOverdue = (r: RequirementItem) => {
    const s = r.approvalStatus.toLowerCase();
    if (s.includes("approved") || s.includes("closed") || s.includes("rejected") || s.includes("cancelled")) return false;
    if (r.overdueDays && r.overdueDays > 0) return true;
    if (r.dueDate && istDay(r.dueDate) < today) return true;
    return false;
  };

  // KPI Metrics Calculation from authorized dataset
  const isApprovedReq = (r: RequirementItem) => {
    const s = r.approvalStatus.toLowerCase();
    return !s.includes('pending') && (s.includes('approved') || s === 'ready to put to use' || s === 'closed');
  };
  const isInProgressReq = (r: RequirementItem) => {
    const s = r.approvalStatus.toLowerCase();
    return Boolean(r.hasActiveTasks) || r.stage.toLowerCase().includes('development') || s.includes('in progress') || s.includes('development') || s.includes('uat');
  };
  const countPending = useMemo(() => reqs.filter(r => r.approvalStatus.toLowerCase().includes('pending')).length, [reqs]);
  const countApproved = useMemo(() => reqs.filter(isApprovedReq).length, [reqs]);
  const countInProgress = useMemo(() => reqs.filter(isInProgressReq).length, [reqs]);
  const countRejected = useMemo(() => reqs.filter(r => {
    const s = r.approvalStatus.toLowerCase();
    return s.includes('rejected') || s.includes('hold') || s.includes('cancelled');
  }).length, [reqs]);
  const countOverdue = useMemo(() => reqs.filter(isOverdue).length, [reqs, today]);

  // Multi-Select Options extraction
  const systemOptions = useMemo(() => {
    const set = new Set<string>();
    reqs.forEach(r => { if (r.softwareSystem && r.softwareSystem !== '-') set.add(r.softwareSystem); });
    return Array.from(set).sort().map(s => ({ value: s, label: s }));
  }, [reqs]);

  const departmentOptions = useMemo(() => {
    const set = new Set<string>();
    reqs.forEach(r => { if (r.department && r.department !== '-') set.add(r.department); });
    return Array.from(set).sort().map(d => ({ value: d, label: d }));
  }, [reqs]);

  const statusOptions = useMemo(() => {
    const set = new Set<string>();
    reqs.forEach(r => {
      const b = baseStatus(r.approvalStatus);
      if (b && b !== '-') set.add(b);
    });
    return Array.from(set).sort().map(s => ({ value: s, label: s }));
  }, [reqs]);

  const priorityOptions = useMemo(() => {
    const set = new Set<string>();
    reqs.forEach(r => { if (r.priority && r.priority !== '-') set.add(r.priority); });
    return Array.from(set).sort().map(p => ({ value: p, label: p }));
  }, [reqs]);

  const assigneeOptions = useMemo(() => {
    const set = new Set<string>(["Unassigned"]);
    reqs.forEach(r => {
      if (r.assignee && r.assignee !== '-') set.add(r.assignee);
    });
    return Array.from(set)
      .sort((a, b) => (a === "Unassigned" ? -1 : b === "Unassigned" ? 1 : a.localeCompare(b)))
      .map(a => ({ value: a, label: a }));
  }, [reqs]);

  const requesterOptions = useMemo(() => {
    const set = new Set<string>();
    reqs.forEach(r => {
      if (r.requester && r.requester !== '-') set.add(r.requester);
      else if (r.createdBy && r.createdBy !== '-') set.add(r.createdBy);
    });
    return Array.from(set).sort().map(u => ({ value: u, label: u }));
  }, [reqs]);

  // Combined Comprehensive Filtering
  const visibleReqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return reqs.filter(r => {
      // 1. Search Query
      if (q) {
        const fullText = `${r.id} ${r.title} ${r.objective || ''} ${r.functionalScope || ''} ${r.requirementReason || ''}`.toLowerCase();
        if (!fullText.includes(q)) return false;
      }

      // 2. Interactive KPI Card
      if (kpiCard === "PENDING") {
        if (!r.approvalStatus.toLowerCase().includes('pending')) return false;
      } else if (kpiCard === "APPROVED") {
        if (!isApprovedReq(r)) return false;
      } else if (kpiCard === "IN_PROGRESS") {
        if (!isInProgressReq(r)) return false;
      } else if (kpiCard === "REJECTED") {
        const s = r.approvalStatus.toLowerCase();
        if (!s.includes('rejected') && !s.includes('hold') && !s.includes('cancelled')) return false;
      } else if (kpiCard === "OVERDUE") {
        if (!isOverdue(r)) return false;
      }

      // 3. Systems Multi-Select
      if (selectedSystems.length > 0) {
        if (!selectedSystems.includes(r.softwareSystem)) return false;
      }

      // 4. Departments Multi-Select
      if (selectedDepartments.length > 0) {
        if (!selectedDepartments.includes(r.department)) return false;
      }

      // 5. Statuses Multi-Select
      if (selectedStatuses.length > 0) {
        const b = baseStatus(r.approvalStatus);
        if (!selectedStatuses.includes(b)) return false;
      }

      // 6. Priorities Multi-Select
      if (selectedPriorities.length > 0) {
        if (!selectedPriorities.includes(r.priority)) return false;
      }

      // 7. Assignees Multi-Select
      if (selectedAssignees.length > 0) {
        const aName = r.assignee || "Unassigned";
        if (!selectedAssignees.includes(aName)) return false;
      }

      // 8. Requesters Multi-Select
      if (selectedRequesters.length > 0) {
        const reqName = r.requester || r.createdBy;
        if (!selectedRequesters.includes(reqName)) return false;
      }

      // 9. Created Date Range
      if (dateMode === "CREATED" || dateMode === "BOTH") {
        const createdDay = istDay(r.createdDateRaw);
        if (createdFrom && (!createdDay || createdDay < createdFrom)) return false;
        if (createdTo && (!createdDay || createdDay > createdTo)) return false;
      }

      // 10. Due Date Range
      if (dateMode === "DUE" || dateMode === "BOTH") {
        if (dueFrom || dueTo) {
          if (!r.dueDate) return false;
          const dueDay = istDay(r.dueDate);
          if (dueFrom && (!dueDay || dueDay < dueFrom)) return false;
          if (dueTo && (!dueDay || dueDay > dueTo)) return false;
        }
      }

      return true;
    });
  }, [
    reqs,
    searchQuery,
    kpiCard,
    selectedSystems,
    selectedDepartments,
    selectedStatuses,
    selectedPriorities,
    selectedAssignees,
    selectedRequesters,
    dateMode,
    createdFrom,
    createdTo,
    dueFrom,
    dueTo,
    today
  ]);

  const filtersActive = Boolean(
    searchQuery ||
    kpiCard ||
    selectedSystems.length ||
    selectedDepartments.length ||
    selectedStatuses.length ||
    selectedPriorities.length ||
    selectedAssignees.length ||
    selectedRequesters.length ||
    createdFrom ||
    createdTo ||
    dueFrom ||
    dueTo
  );

  const canUpdate = isSuperAdmin || hasPermission('REQUIREMENTS_UPDATE');
  const canDelete = isSuperAdmin || hasPermission('REQUIREMENTS_DELETE');
  const iconBtn = "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-hover hover:text-foreground";

  const navigateToRequirement = (dbId: string, tabOrMode: string) => {
    // Preserve exact list filter state key across Back navigation
    try {
      window.sessionStorage.setItem(
        "chandak_requirements_list_filter_state_v1",
        JSON.stringify({
          searchQuery,
          selectedSystems,
          selectedDepartments,
          selectedStatuses,
          selectedPriorities,
          selectedAssignees,
          selectedRequesters,
          kpiCard,
          dateMode,
          createdFrom,
          createdTo,
          dueFrom,
          dueTo,
        })
      );
    } catch {}
    router.push(appendReturnTo(`/requirements/${dbId}?${tabOrMode}`, currentBrowserUrl()));
  };

  if (!mounted || permsLoading) {
    return (
      <div className="flex h-[60vh] flex-col items-center justify-center">
        <ChandakLoader size="lg" title="Loading requirements…" />
      </div>
    );
  }

  if (!hasPermission("REQUIREMENTS_VIEW")) {
    return (
      <div className="flex h-[60vh] flex-col items-center justify-center space-y-3 text-center text-foreground">
        <div className="rounded-full bg-warning-soft p-3 text-warning-text">
          <ShieldAlert className="h-6 w-6" aria-hidden />
        </div>
        <h2 className="text-[15px] font-semibold text-heading">You don't have access to requirements</h2>
        <p className="text-[13px] text-muted">Ask your administrator to grant Requirements view access in RBAC access policies.</p>
      </div>
    );
  }

  return (
    <PageContainer>
      <PageHeader
        title="Requirements"
        description="Change requests and new requirements, from registration to approval"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <AppButton
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Refresh requirements"
              title="Refresh"
              onClick={loadRequirements}
            >
              <RefreshCw className={`h-4 w-4 ${loadingReqs ? 'animate-spin' : ''}`} />
            </AppButton>

            <ResetFiltersButton hasFilters={filtersActive} onReset={resetAllFilters} />

            <SavedFiltersDropdown<ReqListFilterPayload>
              savedFilters={savedFilters}
              activeSavedFilterId={activeSavedFilterId}
              onSaveCurrent={() => saveCurrentFilter(currentFilterPayload)}
              onApplyFilter={handleApplySavedFilter}
              onDeleteFilter={deleteSavedFilter}
              onUpdateFilter={updateSavedFilter}
              currentPayload={currentFilterPayload}
            />

            <AppButton
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Settings2 className="h-4 w-4" />}
              onClick={() => setIsColumnsOpen(true)}
              disabled={reqColumnsLoading}
            >
              Columns
            </AppButton>

            {hasPermission("REQUIREMENTS_REPORTS_VIEW") && (
              <AppButton type="button" variant="ghost" onClick={() => router.push('/requirements/reports')}>
                Reports
              </AppButton>
            )}

            <AppButton
              type="button"
              variant="secondary"
              leftIcon={<ShieldAlert className="h-4 w-4" />}
              onClick={() => router.push('/requirements/approvals')}
            >
              Approvals
            </AppButton>

            <AppButton
              type="button"
              variant="primary"
              leftIcon={<Plus className="h-4 w-4" />}
              disabled={!hasPermission("REQUIREMENTS_CREATE")}
              onClick={() => setShowWizard(true)}
            >
              New requirement
            </AppButton>
          </div>
        }
      />

      {showWizard && (
        <TicketCreationWizard
          mode="requirement"
          onClose={() => setShowWizard(false)}
          onSuccess={(code) => {
            setShowWizard(false);
            setCreatedHere(code);
            loadRequirements();
          }}
        />
      )}

      {editReqId && (
        <EditRequirementModal
          reqId={editReqId}
          onClose={() => setEditReqId(null)}
          onSuccess={() => {
            setEditReqId(null);
            loadRequirements();
          }}
        />
      )}

      <div className="flex flex-col gap-3">
        {/* Interactive KPI Status Summary Cards */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {/* 1. Total */}
          <button
            type="button"
            onClick={() => setKpiCard(null)}
            className={cn(
              "group relative flex flex-col justify-between p-3 rounded-xl border text-left transition-all",
              kpiCard === null
                ? "bg-elevated border-primary/40 ring-1 ring-primary/40 shadow-xs"
                : "bg-surface border-border hover:border-border-active hover:bg-surface-hover"
            )}
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="text-[11.5px] font-semibold text-muted theme-label">Total</span>
              <div className="rounded-lg p-1.5 bg-accent-soft text-theme-icon">
                <LayoutList className="h-4 w-4" />
              </div>
            </div>
            <div className="text-xl font-bold tracking-tight text-foreground">{reqs.length}</div>
          </button>

          {/* 2. Pending Approval */}
          <button
            type="button"
            onClick={() => setKpiCard(prev => prev === "PENDING" ? null : "PENDING")}
            className={cn(
              "group relative flex flex-col justify-between p-3 rounded-xl border text-left transition-all",
              kpiCard === "PENDING"
                ? "bg-elevated border-warning/50 ring-1 ring-warning/50 shadow-xs"
                : "bg-surface border-border hover:border-warning/30 hover:bg-surface-hover"
            )}
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="text-[11.5px] font-semibold text-warning-text theme-label">Pending</span>
              <div className="rounded-lg p-1.5 bg-warning-soft text-warning-text">
                <Layers className="h-4 w-4" />
              </div>
            </div>
            <div className="text-xl font-bold tracking-tight text-warning-text">{countPending}</div>
          </button>

          {/* 3. Approved */}
          <button
            type="button"
            onClick={() => setKpiCard(prev => prev === "APPROVED" ? null : "APPROVED")}
            className={cn(
              "group relative flex flex-col justify-between p-3 rounded-xl border text-left transition-all",
              kpiCard === "APPROVED"
                ? "bg-elevated border-success/50 ring-1 ring-success/50 shadow-xs"
                : "bg-surface border-border hover:border-success/30 hover:bg-surface-hover"
            )}
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="text-[11.5px] font-semibold text-success-text theme-label">Approved</span>
              <div className="rounded-lg p-1.5 bg-success-soft text-success-text">
                <CheckCircle2 className="h-4 w-4" />
              </div>
            </div>
            <div className="text-xl font-bold tracking-tight text-success-text">{countApproved}</div>
          </button>

          {/* 4. In Progress */}
          <button
            type="button"
            onClick={() => setKpiCard(prev => prev === "IN_PROGRESS" ? null : "IN_PROGRESS")}
            className={cn(
              "group relative flex flex-col justify-between p-3 rounded-xl border text-left transition-all",
              kpiCard === "IN_PROGRESS"
                ? "bg-elevated border-accent-soft-text/50 ring-1 ring-accent-soft-text/50 shadow-xs"
                : "bg-surface border-border hover:border-accent-soft-text/30 hover:bg-surface-hover"
            )}
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="text-[11.5px] font-semibold text-accent-soft-text theme-label">In Progress</span>
              <div className="rounded-lg p-1.5 bg-accent-soft text-accent-soft-text">
                <RefreshCw className="h-4 w-4" />
              </div>
            </div>
            <div className="text-xl font-bold tracking-tight text-accent-soft-text">{countInProgress}</div>
          </button>

          {/* 5. Rejected / Hold */}
          <button
            type="button"
            onClick={() => setKpiCard(prev => prev === "REJECTED" ? null : "REJECTED")}
            className={cn(
              "group relative flex flex-col justify-between p-3 rounded-xl border text-left transition-all",
              kpiCard === "REJECTED"
                ? "bg-elevated border-danger/50 ring-1 ring-danger/50 shadow-xs"
                : "bg-surface border-border hover:border-danger/30 hover:bg-surface-hover"
            )}
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="text-[11.5px] font-semibold text-danger-text theme-label">Rejected/Hold</span>
              <div className="rounded-lg p-1.5 bg-danger-soft text-danger-text">
                <AlertCircle className="h-4 w-4" />
              </div>
            </div>
            <div className="text-xl font-bold tracking-tight text-danger-text">{countRejected}</div>
          </button>

          {/* 6. Overdue */}
          <button
            type="button"
            onClick={() => setKpiCard(prev => prev === "OVERDUE" ? null : "OVERDUE")}
            className={cn(
              "group relative flex flex-col justify-between p-3 rounded-xl border text-left transition-all",
              kpiCard === "OVERDUE"
                ? "bg-elevated border-border-active ring-1 ring-accent-soft-text/50 shadow-xs"
                : "bg-surface border-border hover:border-border-active hover:bg-surface-hover"
            )}
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="text-[11.5px] font-semibold text-accent-soft-text theme-label">Overdue</span>
              <div className="rounded-lg p-1.5 bg-accent-soft text-accent-soft-text">
                <Clock className="h-4 w-4" />
              </div>
            </div>
            <div className="text-xl font-bold tracking-tight text-accent-soft-text">{countOverdue}</div>
          </button>
        </div>

        {/* Filter Controls Bar */}
        <div className="theme-card-structural space-y-3 p-3">
          {/* Row 1: Search & Multi-Select Dropdowns */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-7">
            {/* Search */}
            <div className="sm:col-span-2 lg:col-span-2">
              <label htmlFor="rq-search" className="mb-1 block text-[11.5px] font-semibold theme-label text-muted">
                Search
              </label>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted pointer-events-none" />
                <AppInput
                  id="rq-search"
                  type="search"
                  placeholder="Code, title, objective..."
                  value={searchQuery}
                  onChange={(e: any) => setSearchQuery(e.target.value)}
                  className="pl-8 text-xs h-8.5"
                />
              </div>
            </div>

            {/* Scope / System */}
            <div>
              <label className="mb-1 block text-[11.5px] font-semibold theme-label text-muted">
                System / Asset
              </label>
              <MultiSelectFilter
                options={systemOptions}
                selectedValues={selectedSystems}
                onChange={setSelectedSystems}
                placeholder="All systems"
              />
            </div>

            {/* Department */}
            <div>
              <label className="mb-1 block text-[11.5px] font-semibold theme-label text-muted">
                Department
              </label>
              <MultiSelectFilter
                options={departmentOptions}
                selectedValues={selectedDepartments}
                onChange={setSelectedDepartments}
                placeholder="All depts"
              />
            </div>

            {/* Status / Approval */}
            <div>
              <label className="mb-1 block text-[11.5px] font-semibold theme-label text-muted">
                Approval Status
              </label>
              <MultiSelectFilter
                options={statusOptions}
                selectedValues={selectedStatuses}
                onChange={setSelectedStatuses}
                placeholder="All statuses"
              />
            </div>

            {/* Priority */}
            <div>
              <label className="mb-1 block text-[11.5px] font-semibold theme-label text-muted">
                Priority
              </label>
              <MultiSelectFilter
                options={priorityOptions}
                selectedValues={selectedPriorities}
                onChange={setSelectedPriorities}
                placeholder="All priorities"
              />
            </div>

            {/* Assignee / Approver */}
            <div>
              <label className="mb-1 block text-[11.5px] font-semibold theme-label text-muted">
                Assignee
              </label>
              <MultiSelectFilter
                options={assigneeOptions}
                selectedValues={selectedAssignees}
                onChange={setSelectedAssignees}
                placeholder="All assignees"
              />
            </div>
          </div>

          {/* Row 2: Date Filtering with Modes */}
          <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2 text-xs">
            <div className="flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-muted" />
              <span className="font-semibold text-muted text-[11.5px] theme-label">Date Mode:</span>
              <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
                {(["CREATED", "DUE", "BOTH"] as const).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setDateMode(mode)}
                    className={cn(
                      "px-2.5 py-1 text-[11.5px] font-medium rounded-md transition-colors",
                      dateMode === mode
                        ? "bg-accent-soft text-accent-soft-text font-semibold shadow-2xs"
                        : "text-muted hover:text-foreground"
                    )}
                  >
                    {mode === "CREATED" ? "Created date" : mode === "DUE" ? "Due date" : "Both dates"}
                  </button>
                ))}
              </div>
            </div>

            {(dateMode === "CREATED" || dateMode === "BOTH") && (
              <div className="flex items-center gap-1.5">
                <span className="text-muted text-[11.5px]">Created:</span>
                <input
                  type="date"
                  value={createdFrom}
                  onChange={(e) => setCreatedFrom(e.target.value)}
                  className="h-7.5 rounded-md border border-border bg-surface px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  title="Created From"
                />
                <span className="text-muted text-[11.5px]">to</span>
                <input
                  type="date"
                  value={createdTo}
                  onChange={(e) => setCreatedTo(e.target.value)}
                  className="h-7.5 rounded-md border border-border bg-surface px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  title="Created To"
                />
              </div>
            )}

            {(dateMode === "DUE" || dateMode === "BOTH") && (
              <div className="flex items-center gap-1.5">
                <span className="text-muted text-[11.5px]">Due:</span>
                <input
                  type="date"
                  value={dueFrom}
                  onChange={(e) => setDueFrom(e.target.value)}
                  className="h-7.5 rounded-md border border-border bg-surface px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  title="Due From"
                />
                <span className="text-muted text-[11.5px]">to</span>
                <input
                  type="date"
                  value={dueTo}
                  onChange={(e) => setDueTo(e.target.value)}
                  className="h-7.5 rounded-md border border-border bg-surface px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  title="Due To"
                />
              </div>
            )}

            {(createdFrom || createdTo || dueFrom || dueTo) && (
              <button
                type="button"
                onClick={() => {
                  setCreatedFrom("");
                  setCreatedTo("");
                  setDueFrom("");
                  setDueTo("");
                  setDateError(null);
                }}
                className="text-[11.5px] text-muted hover:text-foreground underline"
              >
                Reset dates
              </button>
            )}

            <ResultCount
              showing={visibleReqs.length}
              total={reqs.length}
              label="requirements"
              className="sm:ml-auto"
            />

            {dateError && (
              <div className="flex items-center gap-1 text-[11.5px] text-danger-text w-full">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{dateError}</span>
              </div>
            )}
          </div>

          {/* Active Filter Chips */}
          {filtersActive && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2 text-xs">
              <span className="text-[11px] font-semibold theme-label text-muted mr-1">Active:</span>

              {searchQuery && (
                <span className="inline-flex items-center gap-1 rounded-md bg-accent-soft px-2 py-0.5 text-[11.5px] text-accent-soft-text">
                  Search: &ldquo;{searchQuery}&rdquo;
                  <button type="button" aria-label="Remove search filter" onClick={() => setSearchQuery("")} className="hover:text-foreground">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}

              {kpiCard && (
                <span className="inline-flex items-center gap-1 rounded-md bg-accent-soft px-2 py-0.5 text-[11.5px] text-accent-soft-text font-semibold">
                  Card: {kpiCard.replace('_', ' ')}
                  <button type="button" aria-label="Remove card filter" onClick={() => setKpiCard(null)} className="hover:text-foreground">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}

              {selectedSystems.map(s => (
                <span key={s} className="inline-flex items-center gap-1 rounded-md bg-surface border border-border px-2 py-0.5 text-[11.5px] text-foreground">
                  System: {s}
                  <button type="button" aria-label={`Remove system filter ${s}`} onClick={() => setSelectedSystems(prev => prev.filter(x => x !== s))} className="hover:text-danger-text">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}

              {selectedDepartments.map(d => (
                <span key={d} className="inline-flex items-center gap-1 rounded-md bg-surface border border-border px-2 py-0.5 text-[11.5px] text-foreground">
                  Dept: {d}
                  <button type="button" aria-label={`Remove department filter ${d}`} onClick={() => setSelectedDepartments(prev => prev.filter(x => x !== d))} className="hover:text-danger-text">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}

              {selectedStatuses.map(s => (
                <span key={s} className="inline-flex items-center gap-1 rounded-md bg-surface border border-border px-2 py-0.5 text-[11.5px] text-foreground">
                  Status: {s}
                  <button type="button" aria-label={`Remove status filter ${s}`} onClick={() => setSelectedStatuses(prev => prev.filter(x => x !== s))} className="hover:text-danger-text">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}

              {selectedPriorities.map(p => (
                <span key={p} className="inline-flex items-center gap-1 rounded-md bg-surface border border-border px-2 py-0.5 text-[11.5px] text-foreground">
                  Priority: {p}
                  <button type="button" aria-label={`Remove priority filter ${p}`} onClick={() => setSelectedPriorities(prev => prev.filter(x => x !== p))} className="hover:text-danger-text">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}

              {selectedAssignees.map(a => (
                <span key={a} className="inline-flex items-center gap-1 rounded-md bg-surface border border-border px-2 py-0.5 text-[11.5px] text-foreground">
                  Assignee: {a}
                  <button type="button" aria-label={`Remove assignee filter ${a}`} onClick={() => setSelectedAssignees(prev => prev.filter(x => x !== a))} className="hover:text-danger-text">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}

              {(createdFrom || createdTo) && (
                <span className="inline-flex items-center gap-1 rounded-md bg-surface border border-border px-2 py-0.5 text-[11.5px] text-foreground">
                  Created: {createdFrom || "start"} → {createdTo || "now"}
                  <button type="button" aria-label="Remove created date range filter" onClick={() => { setCreatedFrom(""); setCreatedTo(""); }} className="hover:text-danger-text">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}

              {(dueFrom || dueTo) && (
                <span className="inline-flex items-center gap-1 rounded-md bg-surface border border-border px-2 py-0.5 text-[11.5px] text-foreground">
                  Due: {dueFrom || "start"} → {dueTo || "now"}
                  <button type="button" aria-label="Remove due date range filter" onClick={() => { setDueFrom(""); setDueTo(""); }} className="hover:text-danger-text">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}

              <button
                type="button"
                onClick={resetAllFilters}
                className="ml-auto inline-flex items-center gap-1 text-[11.5px] text-primary hover:underline font-medium"
              >
                <RotateCcw className="h-3 w-3" />
                Clear all filters
              </button>
            </div>
          )}
        </div>

        {/* Requirements Table / Mobile View */}
        <div className="flex min-w-0 flex-1 flex-col">
          {visibleReqs.length === 0 ? (
            <div className="theme-card-structural">
              {loadingReqs ? (
                <div className="flex h-48 items-center justify-center">
                  <ChandakLoader size="md" title="Loading requirements…" />
                </div>
              ) : (
                <EmptyState
                  kind={filtersActive ? "no-results" : "empty"}
                  title={filtersActive ? "No requirements match these filters" : "No requirements yet"}
                  description={filtersActive ? "Try clearing a filter chip or searching with another keyword." : "Register a requirement when a team needs a change in a system or asset."}
                  action={filtersActive ? (
                    <AppButton variant="secondary" onClick={resetAllFilters}>
                      Clear filters
                    </AppButton>
                  ) : undefined}
                />
              )}
            </div>
          ) : (() => {
            const totalReqPages = Math.max(1, Math.ceil(visibleReqs.length / REQS_PAGE_SIZE));
            const safeReqPage = Math.min(currentPage, totalReqPages);
            const pagedReqs = visibleReqs.slice(
              (safeReqPage - 1) * REQS_PAGE_SIZE,
              safeReqPage * REQS_PAGE_SIZE
            );
            return (
            <>
              {!isDesktop ? (
              /* Mobile Cards */
              <ul className="space-y-2">
                {pagedReqs.map((r) => {
                  const overdue = isOverdue(r);
                  return (
                    <li key={r.id} data-record-id={r.id} data-highlight={highlightId === r.id || highlightId === r.dbId || undefined} className="theme-card-structural p-4">
                      <button
                        type="button"
                        onClick={() => navigateToRequirement(r.dbId, "tab=details")}
                        className="w-full space-y-2 text-left"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[12.5px] font-medium text-accent-soft-text">{r.id}</span>
                            {overdue && (
                              <span className="inline-flex items-center gap-1 rounded bg-danger-soft px-1.5 py-0.5 text-[11px] font-bold text-danger-text">
                                <Clock className="h-3 w-3" />
                                Overdue
                              </span>
                            )}
                          </div>
                          <StatusBadge status={baseStatus(r.approvalStatus)} size="sm" />
                        </div>
                        <div className="line-clamp-2 text-[14px] font-semibold text-foreground">{r.title}</div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted">
                          {r.priority !== '-' && <PriorityIndicator priority={r.priority} className="text-[12.5px]" />}
                          {r.softwareSystem !== '-' && <span>{r.softwareSystem}{r.module !== '-' ? ` › ${r.module}` : ''}</span>}
                          {r.department !== '-' && <span>{r.department}</span>}
                        </div>
                      </button>
                      <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2 text-[12.5px] text-muted">
                        <span className="truncate">{(r.requester !== '-' ? r.requester : r.createdBy) !== '-' ? (r.requester !== '-' ? r.requester : r.createdBy) : '—'} · {r.createdAt}</span>
                        <div className="flex flex-wrap sm:shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            className={iconBtn}
                            title="Print Change Order"
                            aria-label={`Print ${r.id}`}
                            onClick={() => setPrintTargetReq(r)}
                          >
                            <Printer className="h-4 w-4" aria-hidden />
                          </button>
                          <button
                            type="button"
                            className={iconBtn}
                            title="View"
                            aria-label={`View ${r.id}`}
                            onClick={() => navigateToRequirement(r.dbId, "mode=view")}
                          >
                            <Eye className="h-4 w-4" aria-hidden />
                          </button>
                          {canUpdate && (
                            <button
                              type="button"
                              className={iconBtn}
                              title="Edit"
                              aria-label={`Edit ${r.id}`}
                              onClick={() => navigateToRequirement(r.dbId, "tab=details&mode=edit")}
                            >
                              <Edit2 className="h-4 w-4" aria-hidden />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              className={`${iconBtn} hover:bg-danger-soft hover:text-danger-text`}
                              title="Delete"
                              aria-label={`Delete ${r.id}`}
                              onClick={(e) => handleDeleteClick(e, r.dbId)}
                            >
                              <Trash2 className="h-4 w-4" aria-hidden />
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
              ) : (
              /* Desktop Table */
              <div className="min-w-0 flex-1">
                <DndContext sensors={columnSensors} collisionDetection={closestCenter} onDragEnd={handleColumnDragEnd}>
                  <AppTableContainer>
                    <AppTable>
                      <AppTableHeader>
                        <AppTableRow>
                          <SortableContext items={visibleColumns.map((c) => c.field_id)} strategy={horizontalListSortingStrategy}>
                            {visibleColumns.map((col) => (
                              <DraggableReqTableHead key={col.field_id} col={col} />
                            ))}
                          </SortableContext>
                          <AppTableHead className="w-24 text-right">Actions</AppTableHead>
                        </AppTableRow>
                      </AppTableHeader>
                      <AppTableBody>
                        {pagedReqs.map((r) => {
                          const overdue = isOverdue(r);
                          const renderReqCell = (fieldKey: string) => {
                            switch (fieldKey) {
                              case "id":
                                return (
                                  <AppTableCell key={fieldKey} className="whitespace-nowrap font-mono text-[12.5px] font-medium text-accent-soft-text">
                                    <div className="flex items-center gap-1.5">
                                      <span>{r.id}</span>
                                      {overdue && (
                                        <span className="inline-flex items-center gap-0.5 rounded bg-danger-soft px-1 py-0.2 text-[11px] font-bold text-danger-text" title="Overdue">
                                          <Clock className="h-3 w-3" />
                                        </span>
                                      )}
                                    </div>
                                  </AppTableCell>
                                );
                              case "title":
                                return (
                                  <AppTableCell key={fieldKey} className="max-w-[280px] truncate font-medium text-foreground" title={r.title}>
                                    {r.title}
                                  </AppTableCell>
                                );
                              case "softwareSystem":
                                return <AppTableCell key={fieldKey} className="text-subtle">{r.softwareSystem !== '-' ? r.softwareSystem : '—'}</AppTableCell>;
                              case "module":
                                return <AppTableCell key={fieldKey} className="text-subtle">{r.module !== '-' ? r.module : '—'}</AppTableCell>;
                              case "priority":
                                return <AppTableCell key={fieldKey}>{r.priority !== '-' ? <PriorityIndicator priority={r.priority} /> : <span className="text-muted">—</span>}</AppTableCell>;
                              case "storyPoints":
                                return <AppTableCell key={fieldKey} className="text-right tabular text-subtle">{r.storyPoints > 0 ? r.storyPoints : '—'}</AppTableCell>;
                              case "dueDate": {
                                const stLower = (r.approvalStatus || "").toLowerCase();
                                const isClosedReq =
                                  stLower.includes("closed") ||
                                  stLower.includes("rejected") ||
                                  stLower.includes("cancelled") ||
                                  stLower.includes("completed") ||
                                  stLower.includes("action not required") ||
                                  stLower.includes("action cannot be done") ||
                                  stLower.includes("not applicable");
                                return (
                                  <AppTableCell key={fieldKey} className="whitespace-nowrap">
                                    <DueDateCell
                                      value={r.dueDate}
                                      done={isClosedReq}
                                      extension={extractDateExtension(r)}
                                    />
                                  </AppTableCell>
                                );
                              }
                              case "department":
                                return <AppTableCell key={fieldKey} className="text-subtle">{r.department !== '-' ? r.department : '—'}</AppTableCell>;
                              case "createdBy": {
                                const reqPerson = r.requester && r.requester !== '-' ? r.requester : r.createdBy;
                                return <AppTableCell key={fieldKey}><UserCell name={reqPerson !== '-' ? reqPerson : null} emptyLabel="—" /></AppTableCell>;
                              }
                              case "assignee":
                                return <AppTableCell key={fieldKey}><UserCell name={r.assignee !== 'Unassigned' ? r.assignee : null} emptyLabel="Unassigned" /></AppTableCell>;
                              case "taskStatus":
                                return (
                                  <AppTableCell key={fieldKey}>
                                    {r.taskStatus && r.taskStatus !== '—' ? (
                                      <div className="flex flex-wrap gap-1">
                                        {r.taskStatus.split(', ').map((st) => (
                                          <StatusBadge key={st} status={st} />
                                        ))}
                                      </div>
                                    ) : (
                                      <span className="text-muted">—</span>
                                    )}
                                  </AppTableCell>
                                );
                              case "approvalStatus":
                                return (
                                  <AppTableCell key={fieldKey}>
                                    <div className="flex flex-col items-start gap-0.5">
                                      <StatusBadge status={baseStatus(r.approvalStatus)} />
                                      {r.approvalStatus.includes(" · ") && (
                                        <span className="text-[11px] text-muted">{r.approvalStatus.split(" · ")[1]}</span>
                                      )}
                                    </div>
                                  </AppTableCell>
                                );
                              default:
                                return <AppTableCell key={fieldKey} className="text-subtle">—</AppTableCell>;
                            }
                          };

                          return (
                            <AppTableRow
                              key={r.id}
                              data-record-id={r.id}
                              data-highlight={highlightId === r.id || highlightId === r.dbId || undefined}
                              className="cursor-pointer"
                              onClick={() => navigateToRequirement(r.dbId, "tab=details")}
                            >
                              {visibleColumns.map((col) => renderReqCell(col.field_key))}
                              <AppTableCell>
                                <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    className={iconBtn}
                                    title="Print Change Order"
                                    aria-label={`Print ${r.id}`}
                                    onClick={() => setPrintTargetReq(r)}
                                  >
                                    <Printer className="h-4 w-4" aria-hidden />
                                  </button>
                                  <button
                                    type="button"
                                    className={iconBtn}
                                    title="View"
                                    aria-label={`View ${r.id}`}
                                    onClick={() => navigateToRequirement(r.dbId, "mode=view")}
                                  >
                                    <Eye className="h-4 w-4" aria-hidden />
                                  </button>
                                  {canUpdate && (
                                    <button
                                      type="button"
                                      className={iconBtn}
                                      title="Edit"
                                      aria-label={`Edit ${r.id}`}
                                      onClick={() => navigateToRequirement(r.dbId, "tab=details&mode=edit")}
                                    >
                                      <Edit2 className="h-4 w-4" aria-hidden />
                                    </button>
                                  )}
                                  {canDelete && (
                                    <button
                                      type="button"
                                      className={`${iconBtn} hover:bg-danger-soft hover:text-danger-text`}
                                      title="Delete"
                                      aria-label={`Delete ${r.id}`}
                                      onClick={(e) => handleDeleteClick(e, r.dbId)}
                                    >
                                      <Trash2 className="h-4 w-4" aria-hidden />
                                    </button>
                                  )}
                                </div>
                              </AppTableCell>
                            </AppTableRow>
                          );
                        })}
                      </AppTableBody>
                    </AppTable>
                  </AppTableContainer>
                </DndContext>
              </div>
              )}
              {totalReqPages > 1 && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border bg-surface px-3 py-2 text-xs text-muted">
                  <span className="tabular-nums">
                    Showing {(safeReqPage - 1) * REQS_PAGE_SIZE + 1}–{Math.min(safeReqPage * REQS_PAGE_SIZE, visibleReqs.length)} of {visibleReqs.length} requirements
                  </span>
                  <div className="flex items-center gap-2">
                    <AppButton
                      variant="secondary"
                      size="sm"
                      disabled={safeReqPage <= 1}
                      onClick={() => setCurrentPage(Math.max(1, safeReqPage - 1))}
                    >
                      Previous
                    </AppButton>
                    <span className="font-medium text-foreground tabular-nums">
                      Page {safeReqPage} / {totalReqPages}
                    </span>
                    <AppButton
                      variant="secondary"
                      size="sm"
                      disabled={safeReqPage >= totalReqPages}
                      onClick={() => setCurrentPage(Math.min(totalReqPages, safeReqPage + 1))}
                    >
                      Next
                    </AppButton>
                  </div>
                </div>
              )}
            </>
            );
          })()}
        </div>
      </div>

      <DynamicReportBuilder
        isOpen={isColumnsOpen}
        onClose={() => setIsColumnsOpen(false)}
        layout={reqColumnLayout}
        availableFields={reqAvailableFields}
        onSave={saveReqColumnLayout}
        onReset={resetReqColumnLayout}
        reportName="Requirements"
      />

      {printTargetReq && (
        <RequirementPrintModal
          isOpen={!!printTargetReq}
          onClose={() => setPrintTargetReq(null)}
          requirement={printTargetReq}
        />
      )}

      <ConfirmDialog
        open={!!deleteTargetId}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={confirmDelete}
        title={`Delete ${reqs.find(r => r.dbId === deleteTargetId)?.id ?? "this requirement"}?`}
        description="The requirement and its approval history are removed permanently. This can't be undone."
        confirmLabel="Delete requirement"
        cancelLabel="Cancel"
        tone="danger"
      />
    </PageContainer>
  );
}