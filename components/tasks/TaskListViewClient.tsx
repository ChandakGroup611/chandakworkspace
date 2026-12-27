// TODO(ui-v2): migrate to tokens
"use client";
/* eslint-disable no-restricted-syntax */
import { toast } from 'react-toastify';

import React, { useMemo, useState, useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import SafeHtml from "@/components/ui/SafeHtml";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { AppBadge } from "@/components/ui/AppBadge";
import {
  AppTableContainer,
  AppTable,
  AppTableHeader,
  AppTableBody,
  AppTableRow,
  AppTableHead,
  AppTableCell
} from "@/components/ui/AppTable";
import { Loader2, Eye, Filter, Search, Users, Calendar, CalendarClock, AlertTriangle, ArrowLeft, Download, FileText, FileSpreadsheet, Edit2, Trash2, Paperclip, Shield, Globe, Building2, UserCheck, MoreVertical, GitMerge } from "lucide-react";
import Link from "next/link";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { deleteTask, getTaskStatuses, updateTaskStatusInline, updateTask, getDepartments, executeTaskBatchOperation, createTask, getTaskRecurrenceRules, stopTaskRecurrence } from "@/lib/actions/tasks";
import { classifyTaskStatusBucket, isClosedTaskStatus } from "@/lib/tasks/status-utils";
import { formatRecurrenceDateDisplay, RECURRENCE_PERIOD_LABELS, type RecurrenceFrequency } from "@/lib/tasks/recurrence-dates";
import { fetchTasksByWorkspace, fetchAllTasks, fetchWorkspaces, fetchPriorities } from "@/lib/actions/workspaces";
import { createClient } from "@/utils/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { useRouter, useSearchParams } from "next/navigation";
import { useIsDesktop } from "@/hooks/useMediaQuery";
import { BACK_BUTTON_CLASS } from "@/lib/navigation/list-state";
import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import { ExperienceProvider } from "@/components/theme/ExperienceProvider";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { usePermissions } from "@/hooks/usePermissions";
import { useLocalReportConfig, UIFieldDefinition } from "@/hooks/useLocalReportConfig";
import DynamicReportBuilder from "@/components/reports/DynamicReportBuilder";
import { Settings2, MessageSquare, ExternalLink, Plus, Upload, RotateCcw, LayoutList, Layers, CheckCircle2, RefreshCw } from "lucide-react";
import { HierarchyManager } from "@/lib/services/HierarchyManager";
import { HierarchyStateManager } from "@/lib/services/HierarchyStateManager";
import { ReportKPIBar } from "@/components/ui/ReportKPIBar";
import { MultiSelectFilter } from "@/components/ui/MultiSelectFilter";
import { WorkspaceFilterMultiSelect } from "@/components/workspaces/WorkspaceFilterMultiSelect";
import { buildWorkspaceTreeIndex } from "@/lib/utils/workspace-tree";
import * as Popover from "@radix-ui/react-popover";

const getSafeExternalUrl = (url: string | undefined | null) => {
  if (!url) return '#';
  const str = String(url).trim();
  if (/^(https?|file|ftp|smb|mailto|tel):/i.test(str)) return str;
  return `https://${str}`;
};

import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { getAllReportCustomFields } from "@/lib/actions/workspace_reports";
import dynamic from "next/dynamic";

const TaskCreationWizard = dynamic(() => import("@/components/tasks/TaskCreationWizard"), {
  ssr: false
});
const TaskBoardView = dynamic(() => import("@/components/tasks/TaskBoardView"), {
  ssr: false
});
const TaskTimelineView = dynamic(() => import("@/components/tasks/TaskTimelineView"), {
  ssr: false
});

import { LayoutGrid, List as ListIcon, CalendarDays, ChevronDown, X } from "lucide-react";
import { StatusBadge, PriorityIndicator, DateCell, DueDateCell, UserCell, UserStack, StatTile, StatTileRow } from "@/components/ui/data";
import { daysFromToday, dueState, formatDate as formatDisplayDate } from "@/components/ui/data/format";
import { toISTDateString } from "@/lib/utils/date-utils";
import { extractDateExtension } from "@/lib/utils/date-extension";
import { appendReturnTo, currentBrowserUrl, getSafeReturnTo } from "@/lib/navigation/list-state";
import { getIstDaysRemaining, getIstTodayKey, isRecordDueThisWeekIst } from "@/lib/dashboard/kpi-contract";
import { ConfirmDialog } from "@/components/ui/enterprise/ConfirmDialog";
import { EmptyState } from "@/components/ui/feedback/States";
import { useSavedFilters, SavedFilter } from "@/hooks/useSavedFilters";
import { SavedFiltersDropdown } from "@/components/ui/SavedFiltersDropdown";
import { ResetFiltersButton } from "@/components/ui/ResetFiltersButton";

type Task = any;

interface TaskFilterPayload {
  scope?: "ALL" | "ASSIGNEE" | "ENROLLED";
  hierarchyScope?: "all" | "my_dept" | "my_reports" | "assigned_me";
  selectedDepartmentName?: string;
  selectedDepartmentNames?: string[];
  query?: string;
  columnFilters?: Record<string, string[]>;
  kpiFilter?: string | null;
  selectedWorkspaceId?: string | null;
  selectedWorkspaceIds?: string[];
  selectedSubWorkspaceIds?: string[];
  selectedStatus?: string;
  selectedStatuses?: string[];
  selectedPriority?: string;
  selectedPriorities?: string[];
  selectedAssigneeIds?: string[];
  showEscalatedOnly?: boolean;
  dueQuickFilter?: DuePresetValue;
  dateFrom?: string;
  dateTo?: string;
}

type DuePresetValue = "" | "OVERDUE" | "TODAY" | "THIS_WEEK" | "NEXT7" | "NEXT14" | "EXTENDED" | "NONE";

const DUE_PRESET_LABELS: Record<Exclude<DuePresetValue, "">, string> = {
  OVERDUE: "Overdue",
  TODAY: "Due today",
  THIS_WEEK: "Due this week",
  NEXT7: "Due in next 7 days",
  NEXT14: "Upcoming (14 days)",
  EXTENDED: "Extended dates",
  NONE: "No due date",
};

function matchesDuePreset(t: any, preset: string): boolean {
  const completed = isTaskCompleted(t);
  const state = dueState(t.end_date, { done: completed });
  const days = daysFromToday(t.end_date);
  const isExtended = Boolean(extractDateExtension(t)?.isExtended);
  if (preset === "OVERDUE" || preset === "__OVERDUE__") return state === "overdue";
  if (preset === "TODAY" || preset === "__TODAY__") return state === "today";
  if (preset === "THIS_WEEK" || preset === "__THIS_WEEK__") {
    return isRecordDueThisWeekIst(t.end_date, completed, getIstTodayKey());
  }
  if (preset === "NEXT7" || preset === "__NEXT7__") return !completed && days !== null && days >= 0 && days <= 7;
  if (preset === "NEXT14" || preset === "__NEXT14__") {
    if (completed) return false;
    const rem = getIstDaysRemaining(t.end_date, getIstTodayKey());
    return rem !== null && rem >= 0 && rem <= 14;
  }
  if (preset === "EXTENDED" || preset === "__EXTENDED__") return isExtended;
  if (preset === "NONE" || preset === "__NONE__") return !t.end_date;
  return true;
}

const getSubWorkspaceName = (t: Task) => {
  let subName = '—';
  if ((t as any).sub_workspace_path) {
    subName = String((t as any).sub_workspace_path);
    if (t.workspace?.name && subName.startsWith(t.workspace.name)) {
      subName = subName.replace(t.workspace.name, '').replace(/^[\s-]+/, '');
    }
  } else if (t.sub_workspace) {
    subName = t.sub_workspace.name || t.sub_workspace.code || '—';
    if (t.workspace?.name && subName.startsWith(t.workspace.name)) {
      subName = subName.replace(t.workspace.name, '').replace(/^[\s-]+/, '');
    }
  } else {
    const fullName = t.workspace?.name || t.workspace?.code || '—';
    const parts = fullName.split(' - ');
    if (parts.length > 1) {
      subName = parts.slice(1).join(' - ');
    }
  }
  return subName;
};

export const isTaskCompleted = (t: any): boolean => {
  return Boolean(t && isClosedTaskStatus(t.status));
};

export const isTaskInProgress = (t: any): boolean => {
  if (!t || !t.status) return false;
  return classifyTaskStatusBucket(t.status) === "active";
};

export const isTaskOpen = (t: any): boolean => {
  if (!t || !t.status) return false;
  return classifyTaskStatusBucket(t.status) === "not_started";
};

/** Sentence case for column names coming from the report config ("Created At" → "Created"). */
const HEADER_OVERRIDES: Record<string, string> = { "Created At": "Created", "Updated At": "Updated", "Due Date": "Due", "Watchers & Reviewers": "Watchers & reviewers", "Remarks & Comments": "Remarks" };
function headerLabel(name: string) {
  if (!name) return name;
  if (HEADER_OVERRIDES[name]) return HEADER_OVERRIDES[name];
  return name
    .split(" ")
    .map((w, i) => (i === 0 || /^[A-Z0-9]{2,}$/.test(w) ? w : w.toLowerCase()))
    .join(" ");
}

function DraggableTableHead({ 
  col, 
  isFirst, 
  filterValues, 
  onFilterChange,
  options 
}: { 
  col: any, 
  isFirst?: boolean, 
  filterValues?: string[], 
  onFilterChange?: (vals: string[]) => void,
  options?: {label: string, value: string}[]
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: col.field_id });
  const isActions = col.field_key === "actions";
  // Floors stop saved column configs from squeezing names, badges and dates into "Avinas…".
  const w = isActions ? Math.max(col.column_width || col.default_width || 120, 110) : Math.max(col.column_width || col.default_width || 150, MIN_COL_WIDTH[col.field_key] ?? 0);
  const isTitle = col.field_key === "title_description";
  const style = { 
    transform: CSS.Translate.toString(transform), 
    transition, 
    minWidth: `${w}px`,
    width: `${w}px`,
    opacity: isDragging ? 0.5 : 1,
    position: 'sticky' as any,
    top: 0,
    left: isFirst ? '40px' : undefined,
    right: isActions ? '0px' : undefined,
    zIndex: isDragging ? 50 : (isActions ? 40 : (isFirst ? 30 : 25)),
  };
  return (
    <AppTableHead 
      ref={setNodeRef} 
      style={style} 
      className={cn(
        "select-none bg-sunken border-b border-border text-[12px] font-semibold text-subtle px-3 py-2 cursor-grab active:cursor-grabbing hover:text-foreground transition-colors align-middle group/header relative text-left",
        isActions ? "text-right shadow-[inset_1px_0_0_var(--border-subtle)]" : "",
        ["code", "due_date", "created_at", "updated_at", "status", "priority", "department"].includes(col.field_key) ? "whitespace-nowrap" : ""
      )}
      {...attributes} 
      {...listeners}
    >
      <div className={cn("flex items-center gap-2 w-full", isActions ? "justify-end" : "justify-between")}>
        <span className="truncate flex-1">{isTitle ? "Title" : headerLabel(col.display_name)}</span>
        {col.field_key !== "actions" && options && onFilterChange && (
          <div className="flex-shrink-0 opacity-0 group-hover/header:opacity-100 data-[active=true]:opacity-100 transition-opacity" data-active={filterValues && filterValues.length > 0} onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
            <MultiSelectFilter 
              options={options} 
              selectedValues={filterValues || []} 
              onChange={onFilterChange} 
              iconOnly={true}
            />
          </div>
        )}
      </div>
    </AppTableHead>
  );
}

const MIN_COL_WIDTH: Record<string, number> = { assignee: 180, creator_name: 170, executors: 140, reviewers: 140, status: 170, due_date: 205, created_at: 120, updated_at: 120, start_date: 120, priority: 140, department: 150, workspace: 150, sub_workspace: 150 };
const SEG_ON = "bg-surface text-foreground font-semibold shadow-sm";
const SEG_OFF = "text-muted hover:text-foreground";
const ROW_ICON_BTN = "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring";

const INITIAL_TASK_FIELDS: UIFieldDefinition[] = [
  // Approved Module 1 design (30 Nov 2026): the columns people decide on come first; the rest stay
  // available under the column settings.
  { field_key: "title_description", display_name: "Title", data_type: "custom", is_default: true, default_width: 300 },
  { field_key: "status", display_name: "Status", data_type: "badge", is_default: true, default_width: 150 },
  { field_key: "due_date", display_name: "Due Date", data_type: "date", is_default: true, default_width: 205 },
  { field_key: "assignee", display_name: "Assignee", data_type: "user", is_default: true, default_width: 180 },
  { field_key: "priority", display_name: "Priority", data_type: "badge", is_default: true, default_width: 140 },
  { field_key: "workspace", display_name: "Workspace", data_type: "text", is_default: true, default_width: 160 },
  { field_key: "department", display_name: "Department", data_type: "badge", is_default: true, default_width: 160 },
  { field_key: "actions", display_name: "Actions", data_type: "custom", is_default: true, default_width: 120 },
  { field_key: "code", display_name: "Code", data_type: "text", is_default: false, default_width: 100 },
  { field_key: "sub_workspace", display_name: "Sub-Workspace", data_type: "text", is_default: false, default_width: 160 },
  { field_key: "created_at", display_name: "Created At", data_type: "date", is_default: false, default_width: 130 },
  { field_key: "start_date", display_name: "Start Date", data_type: "date", is_default: false, default_width: 120 },
  { field_key: "duration", display_name: "Duration", data_type: "custom", is_default: false, default_width: 100 },
  { field_key: "progress", display_name: "Checklist Progress", data_type: "custom", is_default: false, default_width: 130 },
  { field_key: "executors", display_name: "Executors", data_type: "custom", is_default: false, default_width: 150 },
  { field_key: "watchers", display_name: "Watchers", data_type: "custom", is_default: false, default_width: 150 },
  { field_key: "reviewers", display_name: "Watchers & Reviewers", data_type: "custom", is_default: false, default_width: 150 },
  { field_key: "attachments", display_name: "Attachments", data_type: "custom", is_default: false, default_width: 100 },
  { field_key: "comments", display_name: "Remarks & Comments", data_type: "custom", is_default: false, default_width: 150 },
  { field_key: "external_link", display_name: "External Link", data_type: "link", is_default: false, default_width: 200 },
  { field_key: "creator_name", display_name: "Creator", data_type: "user", is_default: false, default_width: 150 },
  { field_key: "updated_at", display_name: "Updated At", data_type: "date", is_default: false, default_width: 120 },
];

const formatDate = (dateString: string | null | undefined): string => {
  if (!dateString) return "—";
  try {
    const date = new Date(dateString);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${day}-${month}-${year}`;
  } catch {
    return "—";
  }
};

interface TaskListViewClientProps {
  initialTasks: Task[];
  userScope?: any;
  currentUserId?: string | null;
}

export default function TaskListViewClient({ initialTasks, userScope, currentUserId: initialCurrentUserId }: TaskListViewClientProps) {
  const [viewMode, setViewMode] = useState<"list" | "board" | "timeline">("list");
  const [tasks, setTasks] = useState<Task[]>(initialTasks || []);
  const [scope, setScope] = useState<"ALL" | "ASSIGNEE" | "ENROLLED">("ALL");
  const [hierarchyScope, setHierarchyScope] = useState<"all" | "my_dept" | "my_reports" | "assigned_me">("all");
  const [selectedDepartmentName, setSelectedDepartmentName] = useState<string>("ALL");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const { hasPermission, roleCode, loading: permsLoading } = usePermissions();
  const isSuperAdmin = roleCode === "SUPER_ADMIN" || roleCode === "ROLE_SUPER_ADMIN" || userScope?.isSuperAdmin;
  const isManager = userScope?.isManager || (userScope?.subordinateUserIds && userScope.subordinateUserIds.length > 1);
  const managedDepts = userScope?.managedDepartments || [];
  const canDelete = isSuperAdmin || hasPermission("TASKS_DELETE");
  const canUpdate = isSuperAdmin || hasPermission("TASKS_UPDATE");
  const canCreate = isSuperAdmin || hasPermission("TASKS_CREATE");

  const canUpdateRow = (t: Task) => {
    if (isSuperAdmin) return true;
    if (!effectiveUserId) return false;
    return t.assigned_to === effectiveUserId || t.owner_id === effectiveUserId || t.participants?.some((p: any) => p.user_id === effectiveUserId && p.participation_role === 'EXECUTOR');
  };

  const canDeleteRow = (t: Task) => {
    if (isSuperAdmin) return true;
    if (!effectiveUserId) return false;
    return (t.assigned_to === effectiveUserId || t.owner_id === effectiveUserId) && canDelete;
  };

  const [dynamicFields, setDynamicFields] = useState<UIFieldDefinition[]>([]);

  const combinedFields = useMemo(() => {
    return [...INITIAL_TASK_FIELDS, ...dynamicFields];
  }, [dynamicFields]);

  const { layout, availableFields, loading: configLoading, saveLayout, resetToDefault } = useLocalReportConfig('WORKSPACE_TASKS_V2', combinedFields);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [showRecurringModal, setShowRecurringModal] = useState(false);
  const [loadingRecurringRules, setLoadingRecurringRules] = useState(false);
  const [recurringRules, setRecurringRules] = useState<any[]>([]);
  const [stoppingRuleId, setStoppingRuleId] = useState<string | null>(null);
  const loadRecurringRules = async () => {
    setLoadingRecurringRules(true);
    try {
      const res = await getTaskRecurrenceRules();
      if (res?.error) {
        toast.error(res.error);
        return;
      }
      setRecurringRules(res.rules || []);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load recurring schedules");
    } finally {
      setLoadingRecurringRules(false);
    }
  };
  const [showWorkspaceSelector, setShowWorkspaceSelector] = useState(false);
  const [creationWorkspaceId, setCreationWorkspaceId] = useState("");
  const [creationSubWorkspaceId, setCreationSubWorkspaceId] = useState("");
  const visibleColumns = useMemo(() => layout.filter(l => l.is_visible).sort((a, b) => a.display_order - b.display_order), [layout]);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const triggerToast = (msg: string) => {
    setSuccessToast(msg);
    setTimeout(() => setSuccessToast(null), 3000);
  };
  const [hoveredRowId, setHoveredRowId] = useState<string | null>(null);
  
  const [currentUserId, setCurrentUserId] = useState<string | null>(initialCurrentUserId || userScope?.userId || null);
  const effectiveUserId = userScope?.userId || currentUserId || initialCurrentUserId;

  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  
  const searchParams = useSearchParams();
  useEffect(() => {
    if (searchParams?.get("create") === "true") {
      setShowWorkspaceSelector(true);
    }
  }, [searchParams]);

  const [columnFilters, setColumnFilters] = useState<Record<string, string[]>>({});
  const handleColumnFilterChange = (fieldId: string, values: string[]) => {
    setColumnFilters(prev => {
      const next = { ...prev, [fieldId]: values };
      const col = combinedFields.find(c => ((c as any).field_id || c.field_key) === fieldId);
      if (col?.field_key === "workspace") {
        const subWsCol = combinedFields.find(c => c.field_key === "sub_workspace");
        const subWsFieldId = (subWsCol as any)?.field_id || "sub_workspace";
        if (next[subWsFieldId]?.length) {
          if (values.length === 0) {
            // Keep sub_workspace when all workspaces selected
          } else {
            const validSubs = new Set(
              tasks
                .filter(t => values.includes(String(t.workspace?.name || t.workspace?.code || "").trim()))
                .map(t => getSubWorkspaceName(t))
            );
            next[subWsFieldId] = next[subWsFieldId].filter(v => validSubs.has(v));
          }
        }
      }
      return next;
    });
  };

  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);
  const [selectedWorkspaceIds, setSelectedWorkspaceIds] = useState<string[]>([]);
  const [selectedSubWorkspaceIds, setSelectedSubWorkspaceIds] = useState<string[]>([]);
  const [selectedStatus, setSelectedStatus] = useState<string>("");
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [selectedPriority, setSelectedPriority] = useState<string>("");
  const [selectedPriorities, setSelectedPriorities] = useState<string[]>([]);
  const [selectedDepartmentNames, setSelectedDepartmentNames] = useState<string[]>([]);
  const [selectedAssigneeIds, setSelectedAssigneeIds] = useState<string[]>([]);
  const [openDropdown, setOpenDropdown] = useState<'workspace' | 'subworkspace' | 'status' | 'priority' | 'department' | 'assignee' | null>(null);
  const [kpiFilter, setKpiFilter] = useState<string | null>(null);
  const [returnToHref, setReturnToHref] = useState<string | null>(null);
  const [showEscalatedOnly, setShowEscalatedOnly] = useState<boolean>(false);
  const [showSubTasksOnly, setShowSubTasksOnly] = useState<boolean>(false);
  const [dueQuickFilter, setDueQuickFilter] = useState<DuePresetValue>("");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [viewState, setViewState] = useState<any>(null);
  
  const [openMenuTaskId, setOpenMenuTaskId] = useState<string | null>(null);

  useEffect(() => {
    const closeMenu = () => setOpenMenuTaskId(null);
    document.addEventListener("click", closeMenu);
    return () => document.removeEventListener("click", closeMenu);
  }, []);

  const {
    savedFilters,
    activeSavedFilterId,
    saveCurrentFilter,
    updateSavedFilter,
    applySavedFilter,
    deleteSavedFilter,
    setActiveSavedFilterId
  } = useSavedFilters<TaskFilterPayload>("chandak_tasks", effectiveUserId, (payload) => {
    if (payload.scope) setScope(payload.scope);
    if (payload.hierarchyScope) setHierarchyScope(payload.hierarchyScope);
    if (payload.selectedDepartmentName !== undefined) setSelectedDepartmentName(payload.selectedDepartmentName);
    if (payload.selectedDepartmentNames !== undefined) setSelectedDepartmentNames(payload.selectedDepartmentNames);
    if (payload.query !== undefined) setQuery(payload.query);
    if (payload.columnFilters) setColumnFilters(payload.columnFilters);
    if (payload.kpiFilter !== undefined) setKpiFilter(payload.kpiFilter);
    if (payload.selectedWorkspaceId !== undefined) {
      setSelectedWorkspaceId(payload.selectedWorkspaceId || null);
    }
    if (payload.selectedWorkspaceIds !== undefined) {
      setSelectedWorkspaceIds(payload.selectedWorkspaceIds);
    } else if (payload.selectedWorkspaceId) {
      setSelectedWorkspaceIds([payload.selectedWorkspaceId]);
    }
    if (payload.selectedSubWorkspaceIds !== undefined) {
      setSelectedSubWorkspaceIds(payload.selectedSubWorkspaceIds);
    }
    if (payload.selectedStatus !== undefined) setSelectedStatus(payload.selectedStatus);
    if (payload.selectedStatuses !== undefined) {
      setSelectedStatuses(payload.selectedStatuses);
    } else if (payload.selectedStatus) {
      setSelectedStatuses([payload.selectedStatus]);
    }
    if (payload.selectedPriority !== undefined) setSelectedPriority(payload.selectedPriority);
    if (payload.selectedPriorities !== undefined) {
      setSelectedPriorities(payload.selectedPriorities);
    } else if (payload.selectedPriority) {
      setSelectedPriorities([payload.selectedPriority]);
    }
    if (payload.selectedAssigneeIds !== undefined) setSelectedAssigneeIds(payload.selectedAssigneeIds);
    if (payload.showEscalatedOnly !== undefined) setShowEscalatedOnly(Boolean(payload.showEscalatedOnly));
    if (payload.dueQuickFilter !== undefined) setDueQuickFilter(payload.dueQuickFilter || "");
    if (payload.dateFrom !== undefined) setDateFrom(payload.dateFrom);
    if (payload.dateTo !== undefined) setDateTo(payload.dateTo);
  });

  const handleSaveCurrentFilter = () => {
    saveCurrentFilter({
      scope,
      hierarchyScope,
      selectedDepartmentName,
      selectedDepartmentNames,
      query,
      columnFilters,
      kpiFilter,
      selectedWorkspaceId,
      selectedWorkspaceIds,
      selectedSubWorkspaceIds,
      selectedStatus,
      selectedStatuses,
      selectedPriority,
      selectedPriorities,
      selectedAssigneeIds,
      showEscalatedOnly,
      dueQuickFilter,
      dateFrom,
      dateTo
    }, () => triggerToast("Filter saved successfully!"));
  };

  const applyFilter = (f: SavedFilter<TaskFilterPayload>) => {
    applySavedFilter(
      f,
      (payload) => {
        setScope(payload.scope || "ALL");
        setHierarchyScope(payload.hierarchyScope || "all");
        setSelectedDepartmentName(payload.selectedDepartmentName || "ALL");
        setSelectedDepartmentNames(payload.selectedDepartmentNames || []);
        setQuery(payload.query || "");
        setColumnFilters(payload.columnFilters || {});
        setKpiFilter(payload.kpiFilter ?? null);
        setSelectedWorkspaceId(payload.selectedWorkspaceId || null);
        setSelectedWorkspaceIds(payload.selectedWorkspaceIds || (payload.selectedWorkspaceId ? [payload.selectedWorkspaceId] : []));
        setSelectedSubWorkspaceIds(payload.selectedSubWorkspaceIds || []);
        setSelectedStatus(payload.selectedStatus || "");
        setSelectedStatuses(payload.selectedStatuses || (payload.selectedStatus ? [payload.selectedStatus] : []));
        setSelectedPriority(payload.selectedPriority || "");
        setSelectedPriorities(payload.selectedPriorities || (payload.selectedPriority ? [payload.selectedPriority] : []));
        setSelectedAssigneeIds(payload.selectedAssigneeIds || []);
        setShowEscalatedOnly(Boolean(payload.showEscalatedOnly));
        setDueQuickFilter(payload.dueQuickFilter || "");
        setDateFrom(payload.dateFrom || "");
        setDateTo(payload.dateTo || "");
      },
      () => {
        handleResetAllFilters();
      }
    );
  };

  // Global list filter persistence across record navigation & Back to list
  const isFilterHydratedRef = useRef(false);
  useEffect(() => {
    const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
    const safeReturnTo = getSafeReturnTo(params);
    if (safeReturnTo) {
      setReturnToHref(safeReturnTo);
    }

    const typeParam = params.get("type");
    const sliceParam = params.get("slice");
    const dueParam = params.get("due");
    const kpiParam = params.get("kpi");
    const assigneeParam = params.get("assignee");
    const priorityParam = params.get("priority");
    const escalatedParam = params.get("escalated");

    const hasDeepLinkFilter = Boolean(
      typeParam || sliceParam || dueParam || kpiParam || assigneeParam || priorityParam || escalatedParam
    );

    if (hasDeepLinkFilter) {
      // Explicit deep-link (e.g. from Dashboard KPI pill): clear stale session filters
      // so the user sees the EXACT records matching the clicked pill.
      setScope("ALL");
      setHierarchyScope("all");
      setSelectedDepartmentName("ALL");
      setSelectedDepartmentNames([]);
      setQuery("");
      setColumnFilters({});
      setKpiFilter(null);
      setSelectedWorkspaceId(null);
      setSelectedWorkspaceIds([]);
      setSelectedSubWorkspaceIds([]);
      setSelectedStatus("");
      setSelectedStatuses([]);
      setSelectedPriority("");
      setSelectedPriorities([]);
      setSelectedAssigneeIds([]);
      setShowEscalatedOnly(false);
      setShowSubTasksOnly(false);
      setDueQuickFilter("");
      setDateFrom("");
      setDateTo("");
    } else {
      try {
        const raw = window.sessionStorage.getItem("chandak_tasks_list_filter_state_v1");
        if (raw) {
          const p = JSON.parse(raw);
          if (p && typeof p === "object") {
            if (p.scope !== undefined) setScope(p.scope);
            if (p.hierarchyScope !== undefined) setHierarchyScope(p.hierarchyScope);
            if (p.selectedDepartmentName !== undefined) setSelectedDepartmentName(p.selectedDepartmentName);
            if (Array.isArray(p.selectedDepartmentNames)) setSelectedDepartmentNames(p.selectedDepartmentNames);
            if (typeof p.query === "string") setQuery(p.query);
            if (p.columnFilters && typeof p.columnFilters === "object") setColumnFilters(p.columnFilters);
            if (p.kpiFilter !== undefined) setKpiFilter(p.kpiFilter);
            if (p.selectedWorkspaceId !== undefined) setSelectedWorkspaceId(p.selectedWorkspaceId);
            if (Array.isArray(p.selectedWorkspaceIds)) setSelectedWorkspaceIds(p.selectedWorkspaceIds);
            if (Array.isArray(p.selectedSubWorkspaceIds)) setSelectedSubWorkspaceIds(p.selectedSubWorkspaceIds);
            if (typeof p.selectedStatus === "string") setSelectedStatus(p.selectedStatus);
            if (Array.isArray(p.selectedStatuses)) setSelectedStatuses(p.selectedStatuses);
            if (typeof p.selectedPriority === "string") setSelectedPriority(p.selectedPriority);
            if (Array.isArray(p.selectedPriorities)) setSelectedPriorities(p.selectedPriorities);
            if (Array.isArray(p.selectedAssigneeIds)) setSelectedAssigneeIds(p.selectedAssigneeIds);
            if (p.showEscalatedOnly !== undefined) setShowEscalatedOnly(Boolean(p.showEscalatedOnly));
            if (p.showSubTasksOnly !== undefined) setShowSubTasksOnly(Boolean(p.showSubTasksOnly));
            if (typeof p.dueQuickFilter === "string") setDueQuickFilter(p.dueQuickFilter as DuePresetValue);
            if (typeof p.dateFrom === "string") setDateFrom(p.dateFrom);
            if (typeof p.dateTo === "string") setDateTo(p.dateTo);
          }
        }
      } catch { /* ignore */ }
    }

    // Apply explicit URL deep-link filters cleanly while keeping returnTo in the URL
    if (typeof window !== "undefined" && hasDeepLinkFilter) {
      try {
        if (typeParam === "sub_tasks") {
          setShowSubTasksOnly(true);
          params.delete("type");
        }
        if (sliceParam) {
          if (sliceParam === "open") setKpiFilter("Open");
          else if (sliceParam === "in_progress") setKpiFilter("In Progress");
          else if (sliceParam === "completed" || sliceParam === "on_time") setKpiFilter("Completed");
          else if (sliceParam === "overdue") setDueQuickFilter("OVERDUE");
          else if (sliceParam === "due_soon") setDueQuickFilter("NEXT7");
          params.delete("slice");
        }
        if (kpiParam) {
          setKpiFilter(kpiParam);
          params.delete("kpi");
        }
        if (dueParam) {
          const upper = dueParam.toUpperCase() as DuePresetValue;
          if (["OVERDUE", "TODAY", "THIS_WEEK", "NEXT7", "NEXT14", "EXTENDED", "NONE"].includes(upper)) {
            setDueQuickFilter(upper);
          }
          params.delete("due");
        }
        if (assigneeParam) {
          const ids = assigneeParam.split(",").map((s) => s.trim()).filter(Boolean);
          if (ids.length > 0) setSelectedAssigneeIds(ids);
          params.delete("assignee");
        }
        if (priorityParam) {
          const prios = priorityParam.split(",").map((s) => s.trim()).filter(Boolean);
          if (prios.length > 0) setSelectedPriorities(prios);
          params.delete("priority");
        }
        if (escalatedParam === "1" || escalatedParam === "true") {
          setShowEscalatedOnly(true);
          params.delete("escalated");
        }
        window.history.replaceState({}, "", `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`);
      } catch { /* ignore */ }
    }
    isFilterHydratedRef.current = true;
  }, []);

  useEffect(() => {
    if (!isFilterHydratedRef.current) return;
    try {
      window.sessionStorage.setItem(
        "chandak_tasks_list_filter_state_v1",
        JSON.stringify({
          scope,
          hierarchyScope,
          selectedDepartmentName,
          selectedDepartmentNames,
          query,
          columnFilters,
          kpiFilter,
          selectedWorkspaceId,
          selectedWorkspaceIds,
          selectedSubWorkspaceIds,
          selectedStatus,
          selectedStatuses,
          selectedPriority,
          selectedPriorities,
          selectedAssigneeIds,
          showEscalatedOnly,
          showSubTasksOnly,
          dueQuickFilter,
          dateFrom,
          dateTo,
        })
      );
    } catch { /* ignore */ }
  }, [
    scope,
    hierarchyScope,
    selectedDepartmentName,
    selectedDepartmentNames,
    query,
    columnFilters,
    kpiFilter,
    selectedWorkspaceId,
    selectedWorkspaceIds,
    selectedSubWorkspaceIds,
    selectedStatus,
    selectedStatuses,
    selectedPriority,
    selectedPriorities,
    selectedAssigneeIds,
    showEscalatedOnly,
    showSubTasksOnly,
    dueQuickFilter,
    dateFrom,
    dateTo,
  ]);
  const [deleteLoadingId, setDeleteLoadingId] = useState<string | null>(null);

  const [masterStatuses, setMasterStatuses] = useState<any[]>([]);
  const [inlineStatuses, setInlineStatuses] = useState<any[]>([]);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [inlineTask, setInlineTask] = useState<Task | null>(null);
  const [inlineNewStatus, setInlineNewStatus] = useState<string>("");
  const [departmentModalOpen, setDepartmentModalOpen] = useState(false);
  const [inlineNewDepartment, setInlineNewDepartment] = useState<string>("");
  const [inlineRemark, setInlineRemark] = useState<string>("");
  const [inlineLoading, setInlineLoading] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set());
  const [bulkStatusModalOpen, setBulkStatusModalOpen] = useState(false);
  const [bulkOldStatus, setBulkOldStatus] = useState<string>("");
  const [bulkNewStatus, setBulkNewStatus] = useState<string>("");
  const [bulkOldDepartment, setBulkOldDepartment] = useState<string>("");
  const [bulkNewDepartment, setBulkNewDepartment] = useState<string>("");
  const [bulkRemark, setBulkRemark] = useState<string>("");
  const [departments, setDepartments] = useState<any[]>([]);
  const [masterPriorities, setMasterPriorities] = useState<any[]>([]);
  const [masterAssignees, setMasterAssignees] = useState<any[]>([]);


  const activeStatusScopeId = useMemo(() => {
    if (selectedSubWorkspaceIds.length === 1) return selectedSubWorkspaceIds[0];
    if (selectedWorkspaceIds.length === 1) return selectedWorkspaceIds[0];
    if (selectedWorkspaceId) return selectedWorkspaceId;
    return null;
  }, [selectedSubWorkspaceIds, selectedWorkspaceIds, selectedWorkspaceId]);

  useEffect(() => {
    getTaskStatuses(activeStatusScopeId).then(setMasterStatuses).catch(console.error);
  }, [activeStatusScopeId]);

  useEffect(() => {
    getDepartments().then(setDepartments).catch(console.error);
    getAllReportCustomFields().then(setDynamicFields).catch(console.error);
    fetchPriorities().then(setMasterPriorities).catch(console.error);
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      if (data?.user?.id) setCurrentUserId(data.user.id);
    });
    import("@/lib/actions/module-users").then(({ fetchModuleScopedUsersAction }) => {
      fetchModuleScopedUsersAction("TASK_WORKFLOW").then((res) => {
        if (res.success) setMasterAssignees(res.users);
      });
    });
  }, []);

  const uniqueStatuses = useMemo(() => {
    if (masterStatuses.length > 0) return masterStatuses.map(s => s.name);
    return Array.from(new Set(tasks.map((t: any) => t.status?.name).filter(Boolean))) as string[];
  }, [tasks, masterStatuses]);

  const uniquePriorities = useMemo(() => {
    const seen = new Map<string, string>();
    masterPriorities.forEach((p) => {
      const label = String(p.name || p.priority_name || "").trim();
      if (label && !seen.has(label.toUpperCase())) seen.set(label.toUpperCase(), label);
    });
    tasks.forEach((t: any) => {
      const label = String(t.priority?.name || t.priority?.priority_name || "").trim();
      if (label && !seen.has(label.toUpperCase())) seen.set(label.toUpperCase(), label);
    });
    return Array.from(seen.values());
  }, [tasks, masterPriorities]);
  const router = useRouter();

  const [allWorkspaces, setAllWorkspaces] = useState<any[]>([]);
  const wsTree = useMemo(() => buildWorkspaceTreeIndex(allWorkspaces || []), [allWorkspaces]);

  const columnOptions = useMemo(() => {
    const optionsMap: Record<string, {label: string, value: string}[]> = {};
    
    visibleColumns.forEach(col => {
      const key = col.field_key;
      const fieldId = col.field_id || key;
      if (key === "actions") return;

      if (key === "department" && departments.length > 0) {
        optionsMap[fieldId] = [...departments]
          .sort((a, b) => (a.name || "").localeCompare(b.name || ""))
          .map(d => ({ label: d.name, value: d.name }));
        return;
      }
      
      if (key === "status" && masterStatuses.length > 0) {
        optionsMap[fieldId] = [...masterStatuses]
          .sort((a, b) => (a.name || "").localeCompare(b.name || ""))
          .map(s => ({ label: s.name, value: s.name }));
        return;
      }

      if (key === "workspace" && allWorkspaces.length > 0) {
        const roots = allWorkspaces.filter(w => !w.parent_workspace_id);
        const list = roots.length > 0 ? roots : allWorkspaces;
        optionsMap[fieldId] = [...list]
          .sort((a, b) => (a.name || a.code || "").localeCompare(b.name || b.code || ""))
          .map(w => ({ label: w.name || w.code, value: w.name || w.code }));
        return;
      }

      if (key === "priority" && uniquePriorities.length > 0) {
        optionsMap[fieldId] = uniquePriorities.map((label) => ({ label, value: label }));
        return;
      }

      if ((key === "assignee" || key === "creator_name") && masterAssignees.length > 0) {
        const namesSet = new Set<string>();
        masterAssignees.forEach((u) => {
          if (u.full_name) namesSet.add(String(u.full_name).trim());
        });
        // Preserve inactive users who are still assigned to (or created) existing tasks so they remain filterable
        tasks.forEach((t) => {
          if (key === "assignee") {
            const a = Array.isArray(t.assignee) ? t.assignee[0] : t.assignee;
            if (a?.full_name) namesSet.add(String(a.full_name).trim());
          } else {
            if (t.creator?.full_name) namesSet.add(String(t.creator.full_name).trim());
          }
        });
        optionsMap[fieldId] = Array.from(namesSet)
          .sort((a, b) => a.localeCompare(b))
          .map((name) => ({ label: name, value: name }));
        return;
      }

      if (key === "due_date") {
        const dateStrings = new Set<string>();
        tasks.forEach((t) => {
          if (t.end_date) {
            const formatted = formatDisplayDate(t.end_date, "");
            if (formatted) dateStrings.add(formatted);
          }
        });
        optionsMap[fieldId] = [
          { label: "Overdue", value: "__OVERDUE__" },
          { label: "Due today", value: "__TODAY__" },
          { label: "Due in next 7 days", value: "__NEXT7__" },
          { label: "Extended dates", value: "__EXTENDED__" },
          { label: "No due date", value: "__NONE__" },
          ...Array.from(dateStrings)
            .sort((a, b) => a.localeCompare(b))
            .map((d) => ({ label: d, value: d })),
        ];
        return;
      }

      if (key === "sub_workspace") {
        const wsCol = visibleColumns.find(c => c.field_key === "workspace") || combinedFields.find(c => c.field_key === "workspace");
        const wsFieldId = (wsCol as any)?.field_id || "workspace";
        const selectedWsNames = columnFilters[wsFieldId] || [];
        const topWsIds = selectedWorkspaceIds.length > 0 ? selectedWorkspaceIds : (selectedWorkspaceId ? [selectedWorkspaceId] : []);
        const expandedTopIds = topWsIds.length > 0 ? wsTree.expandSelectedIds(topWsIds) : null;

        const scopedTasks = tasks.filter(t => {
          if (selectedWsNames.length > 0) {
            const wsLabel = String(t.workspace?.name || t.workspace?.code || "").trim();
            if (!selectedWsNames.includes(wsLabel)) return false;
          }
          if (expandedTopIds) {
            const ancestors: string[] = Array.isArray((t as any).workspace_ancestor_ids) ? (t as any).workspace_ancestor_ids : [];
            const ok = expandedTopIds.has(t.workspace_id) ||
              (t.workspace?.id && expandedTopIds.has(t.workspace.id)) ||
              (t.sub_workspace?.id && expandedTopIds.has(t.sub_workspace.id)) ||
              ancestors.some(aid => topWsIds.includes(aid));
            if (!ok) return false;
          }
          return true;
        });

        const subVals = new Set<string>();
        scopedTasks.forEach(t => {
          const sn = getSubWorkspaceName(t);
          if (sn) subVals.add(sn);
        });
        optionsMap[fieldId] = Array.from(subVals)
          .sort((a, b) => a.localeCompare(b))
          .map(v => ({ label: v, value: v }));
        return;
      }

      const uniqueVals = new Set<string>();

      tasks.forEach(t => {
        let val = undefined;
        if (key === "department") val = t.department?.name;
        else if (key === "priority") val = t.priority?.name;
        else if (key === "status") val = t.status?.name;
        else if (key === "workspace") val = t.workspace?.name || t.workspace?.code;
        else if (key === "sub_workspace") val = getSubWorkspaceName(t);
        else if (key === "assignee") {
            const a = Array.isArray(t.assignee) ? t.assignee[0] : t.assignee;
            val = a?.full_name;
        }
        else if (key === "creator_name") val = t.creator?.full_name;
        else if (key === "title_description") val = t.title;
        else if (key === "code") val = t.code;
        else if (key === "executors") {
          (t.executors || []).forEach((u: any) => {
            const name = u.full_name || u.name;
            if (name) uniqueVals.add(String(name).trim());
          });
          return;
        }
        else if (key === "reviewers" || key === "watchers") {
          (t.watchers || t.reviewers || t.task_watchers || []).forEach((u: any) => {
            const name = u.full_name || u.name;
            if (name) uniqueVals.add(String(name).trim());
          });
          return;
        }
        else if (t.custom_fields && t.custom_fields[key] !== undefined) val = t.custom_fields[key];
        else val = t[key];

        if (val !== undefined && val !== null && val !== "") {
          if (Array.isArray(val)) {
            val.forEach(item => {
              if (item && typeof item === "object") {
                const name = item.full_name || item.name || item.label;
                if (name) uniqueVals.add(String(name).trim());
              } else if (item !== undefined && item !== null && item !== "") {
                uniqueVals.add(String(item).trim());
              }
            });
          } else if (typeof val === "object") {
            const name = val.full_name || val.name || val.label;
            if (name) uniqueVals.add(String(name).trim());
          } else {
            uniqueVals.add(String(val).trim());
          }
        }
      });

      optionsMap[fieldId] = Array.from(uniqueVals)
        .sort((a, b) => a.localeCompare(b))
        .map(v => ({ label: v, value: v }));
    });

    return optionsMap;
  }, [tasks, visibleColumns, combinedFields, columnFilters, selectedWorkspaceIds, selectedWorkspaceId, wsTree, departments, masterStatuses, allWorkspaces, masterPriorities, masterAssignees]);

  useEffect(() => {
    fetchWorkspaces().then(ws => setAllWorkspaces(ws)).catch(console.error);
  }, []);

  const uniqueWorkspaces = useMemo(() => {
    const map = new Map();
    initialTasks.forEach(t => {
      if (t.workspace) {
        map.set(t.workspace.id || t.workspace_id, t.workspace);
      }
    });
    return Array.from(map.values()) as any[];
  }, [initialTasks]);

  const rootWorkspaces = useMemo(() => {
    return (allWorkspaces || []).filter((w: any) => !w.parent_workspace_id);
  }, [allWorkspaces]);

  const allSubWorkspaces = useMemo(() => {
    const treeOpts = wsTree.buildSubWorkspaceTreeOptions();
    const list: Array<{
      id: string;
      name: string;
      label?: string;
      parent_workspace_id?: string;
      root_workspace_id?: string | null;
      parentName?: string;
      sublabel?: string;
    }> = treeOpts.map(opt => ({
      id: opt.id,
      name: opt.label,
      label: opt.label,
      parent_workspace_id: opt.parentId,
      root_workspace_id: opt.rootId,
      parentName: opt.parentName,
      sublabel: opt.sublabel
    }));
    const seen = new Set<string>(list.map(item => item.id));

    tasks.forEach((t: any) => {
      if (t.sub_workspace && t.sub_workspace.id && !seen.has(t.sub_workspace.id)) {
        seen.add(t.sub_workspace.id);
        list.push({
          id: t.sub_workspace.id,
          name: t.sub_workspace.name || t.sub_workspace.code,
          parent_workspace_id: t.sub_workspace.parent_workspace_id || t.workspace?.id,
          root_workspace_id: t.workspace?.id || null,
          parentName: t.workspace?.name || t.workspace?.code
        });
      }
    });

    return list;
  }, [wsTree, tasks]);

  const workspaceFilterOptions = useMemo(() => {
    const list = rootWorkspaces.length > 0 ? rootWorkspaces : allWorkspaces;
    return list.map((w: any) => ({
      id: w.id,
      label: w.workspace_name || w.name || 'Workspace',
      sublabel: w.workspace_code || w.code ? `(${w.workspace_code || w.code})` : undefined
    }));
  }, [rootWorkspaces, allWorkspaces]);

  const subWorkspaceFilterOptions = useMemo(() => {
    const activeWs = selectedWorkspaceIds.length > 0 ? selectedWorkspaceIds : (selectedWorkspaceId ? [selectedWorkspaceId] : []);
    if (activeWs.length === 0) {
      return allSubWorkspaces.map(sw => ({
        id: sw.id,
        label: sw.label || sw.name,
        sublabel: sw.sublabel || (sw.parentName ? `(${sw.parentName})` : undefined)
      }));
    }
    const treeOpts = wsTree.buildSubWorkspaceTreeOptions(activeWs);
    const seen = new Set<string>(treeOpts.map(o => o.id));
    const extras = allSubWorkspaces.filter(sw => {
      if (seen.has(sw.id)) return false;
      const rootMatch = sw.root_workspace_id && activeWs.includes(sw.root_workspace_id);
      const parentMatch = sw.parent_workspace_id && activeWs.includes(sw.parent_workspace_id);
      return Boolean(rootMatch || parentMatch);
    });

    return [
      ...treeOpts.map(o => ({ id: o.id, label: o.label, sublabel: o.sublabel })),
      ...extras.map(sw => ({
        id: sw.id,
        label: sw.label || sw.name,
        sublabel: sw.sublabel || (sw.parentName ? `(${sw.parentName})` : undefined)
      }))
    ];
  }, [allSubWorkspaces, wsTree, selectedWorkspaceIds, selectedWorkspaceId]);

  const statusFilterOptions = useMemo(() => {
    return uniqueStatuses.map(s => {
      const match = masterStatuses.find(ms => ms.name === s || ms.status_name === s);
      return {
        id: s,
        label: s,
        color: match?.status_color
      };
    });
  }, [uniqueStatuses, masterStatuses]);

  const priorityFilterOptions = useMemo(() => {
    return uniquePriorities.map(p => {
      const match = masterPriorities.find(
        mp => String(mp.name || mp.priority_name || "").trim().toUpperCase() === p.trim().toUpperCase()
      );
      return {
        id: p,
        label: p,
        color: match?.priority_color
      };
    });
  }, [uniquePriorities, masterPriorities]);

  const departmentFilterOptions = useMemo(() => {
    return (departments || []).map(d => ({
      id: d.name,
      label: d.name
    }));
  }, [departments]);

  const assigneeFilterOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string; sublabel?: string }>();
    (masterAssignees || []).forEach((u) => {
      if (u?.id) {
        map.set(u.id, {
          id: u.id,
          label: u.full_name,
          sublabel: u.user_code ? `(${u.user_code})` : undefined,
        });
      }
    });
    // Include inactive assignees who still have existing tasks
    (tasks || []).forEach((t) => {
      const a = Array.isArray(t.assignee) ? t.assignee[0] : t.assignee;
      const aId = a?.id || t.assigned_to;
      if (aId && a?.full_name && !map.has(aId)) {
        map.set(aId, {
          id: aId,
          label: `${a.full_name} (Inactive)`,
          sublabel: a.user_code ? `(${a.user_code})` : undefined,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => (a.label || "").localeCompare(b.label || ""));
  }, [masterAssignees, tasks]);

  const totalActiveFilterCount = useMemo(() => {
    let count = 0;
    count += selectedWorkspaceIds.length > 0 ? selectedWorkspaceIds.length : (selectedWorkspaceId ? 1 : 0);
    count += selectedSubWorkspaceIds.length;
    count += selectedStatuses.length > 0 ? selectedStatuses.length : (selectedStatus ? 1 : 0);
    count += selectedPriorities.length > 0 ? selectedPriorities.length : (selectedPriority ? 1 : 0);
    count += selectedDepartmentNames.length;
    count += selectedAssigneeIds.length;
    if (showEscalatedOnly) count++;
    if (showSubTasksOnly) count++;
    if (dueQuickFilter) count++;
    if (dateFrom || dateTo) count++;
    return count;
  }, [selectedWorkspaceIds, selectedWorkspaceId, selectedSubWorkspaceIds, selectedStatuses, selectedStatus, selectedPriorities, selectedPriority, selectedDepartmentNames, selectedAssigneeIds, showEscalatedOnly, showSubTasksOnly, dueQuickFilter, dateFrom, dateTo]);

  const handleResetAllFilters = () => {
    setSelectedStatus("");
    setSelectedPriority("");
    setSelectedStatuses([]);
    setSelectedPriorities([]);
    setSelectedWorkspaceId(null);
    setSelectedWorkspaceIds([]);
    setSelectedSubWorkspaceIds([]);
    setSelectedDepartmentNames([]);
    setSelectedAssigneeIds([]);
    setShowEscalatedOnly(false);
    setShowSubTasksOnly(false);
    setDueQuickFilter("");
    setDateFrom("");
    setDateTo("");
    setColumnFilters({});
    setScope("ALL");
    setHierarchyScope("all");
    setSelectedDepartmentName("ALL");
    setKpiFilter(null);
    setQuery("");
    setActiveSavedFilterId(null);
    setOpenDropdown(null);
    if (effectiveUserId) {
      localStorage.removeItem(`chandak_tasks_active_id_${effectiveUserId}`);
    }
    try {
      window.sessionStorage.removeItem("chandak_tasks_list_filter_state_v1");
    } catch { /* ignore */ }
    fetchTasksData(null);
  };

  const baseFiltered = useMemo(() => {
    const activeWsIds = selectedWorkspaceIds.length > 0 ? selectedWorkspaceIds : (selectedWorkspaceId ? [selectedWorkspaceId] : []);
    const expandedWsIds = activeWsIds.length > 0 ? wsTree.expandSelectedIds(activeWsIds) : null;
    const expandedSubWsIds = selectedSubWorkspaceIds.length > 0 ? wsTree.expandSelectedIds(selectedSubWorkspaceIds) : null;

    return tasks.filter(t => {
      // 1. Hierarchy & Multi-Department Scope
      if (hierarchyScope === "my_dept") {
        if (selectedDepartmentName !== "ALL") {
          if (t.department?.name !== selectedDepartmentName) return false;
        } else if (managedDepts.length > 0) {
          const deptNames = managedDepts.map((d: any) => d.name);
          if (!deptNames.includes(t.department?.name)) return false;
        } else if (userScope?.primaryDepartmentName) {
          if (t.department?.name !== userScope.primaryDepartmentName) return false;
        }
      } else if (hierarchyScope === "my_reports") {
        const subIds = userScope?.subordinateUserIds || [];
        const assigneeId = (Array.isArray(t.assignee) ? t.assignee[0]?.id : t.assignee?.id) || t.assigned_to;
        if (!subIds.includes(assigneeId) && !subIds.includes(t.created_by)) return false;
      } else if (hierarchyScope === "assigned_me") {
        const myId = effectiveUserId;
        const assigneeId = (Array.isArray(t.assignee) ? t.assignee[0]?.id : t.assignee?.id) || t.assigned_to;
        if (assigneeId !== myId && t.created_by !== myId) return false;
      }

      if (selectedDepartmentName !== "ALL" && hierarchyScope !== "my_dept") {
        if (t.department?.name !== selectedDepartmentName) return false;
      }

      if (selectedDepartmentNames.length > 0 && !selectedDepartmentNames.includes(t.department?.name)) {
        return false;
      }

      if (scope === "ASSIGNEE") {
        const a = Array.isArray(t.assignee) ? t.assignee[0] : t.assignee;
        if (a?.id !== effectiveUserId && t.assigned_to !== effectiveUserId) return false;
      }
      if (scope === "ENROLLED") {
        const a = Array.isArray(t.assignee) ? t.assignee[0] : t.assignee;
        const matchUser = (arr: any) => Array.isArray(arr) && arr.some((u: any) => (u?.id || u?.user_id || u) === effectiveUserId);
        const isPrimary = a?.id === effectiveUserId || t.assigned_to === effectiveUserId || (t as any).owner_id === effectiveUserId || (t as any).created_by === effectiveUserId;
        const isExecutor = matchUser(t.executors) || matchUser((t as any).task_executors);
        const isWatcherOrReviewer = matchUser(t.watchers) || matchUser(t.reviewers) || matchUser((t as any).task_watchers) || matchUser((t as any).task_reviewers);
        const isParticipant = matchUser((t as any).participants) || matchUser((t as any).task_participants);
        if (!isPrimary && !isExecutor && !isWatcherOrReviewer && !isParticipant) return false;
      }

      // Workspace multi-select matching (supports any depth of nested sub-workspaces)
      if (expandedWsIds) {
        const ancestors: string[] = Array.isArray((t as any).workspace_ancestor_ids) ? (t as any).workspace_ancestor_ids : [];
        const matchesWs =
          expandedWsIds.has(t.workspace_id) ||
          (t.workspace?.id && expandedWsIds.has(t.workspace.id)) ||
          (t.sub_workspace?.id && expandedWsIds.has(t.sub_workspace.id)) ||
          ancestors.some(aid => activeWsIds.includes(aid)) ||
          (t.workspace?.parent_workspace_id && expandedWsIds.has(t.workspace.parent_workspace_id));
        if (!matchesWs) return false;
      }

      // Sub-workspace multi-select matching (selecting a parent sub-workspace includes nested descendants)
      if (expandedSubWsIds) {
        const ancestors: string[] = Array.isArray((t as any).workspace_ancestor_ids) ? (t as any).workspace_ancestor_ids : [];
        const matchesSubWs =
          (t.sub_workspace?.id && expandedSubWsIds.has(t.sub_workspace.id)) ||
          expandedSubWsIds.has(t.workspace_id) ||
          ancestors.some(aid => selectedSubWorkspaceIds.includes(aid)) ||
          (t.sub_workspace?.name && selectedSubWorkspaceIds.includes(t.sub_workspace.name)) ||
          selectedSubWorkspaceIds.includes(getSubWorkspaceName(t));
        if (!matchesSubWs) return false;
      }
      
      // Status multi-select matching
      const activeStatuses = selectedStatuses.length > 0 ? selectedStatuses : (selectedStatus ? [selectedStatus] : []);
      if (activeStatuses.length > 0 && !activeStatuses.includes(t.status?.name)) return false;

      // Priority multi-select matching (case-insensitive to align Master & Task priority labels)
      const activePriorities = selectedPriorities.length > 0 ? selectedPriorities : (selectedPriority ? [selectedPriority] : []);
      if (activePriorities.length > 0) {
        const tp = String(t.priority?.name || t.priority?.priority_name || "").trim().toUpperCase();
        if (!activePriorities.some((p) => String(p).trim().toUpperCase() === tp)) return false;
      }

      // Assignee multi-select matching
      if (selectedAssigneeIds.length > 0) {
        const aId = (Array.isArray(t.assignee) ? t.assignee[0]?.id : t.assignee?.id) || t.assigned_to;
        if (!selectedAssigneeIds.includes(aId)) return false;
      }

      if (showSubTasksOnly && !t.parent_task_id) return false;

      if (showEscalatedOnly) {
        const sName = t.status?.name?.toLowerCase() || "";
        const isStatusEscalated = sName.includes("escalat") || sName.includes("block") || Number(t.active_escalations_count || 0) > 0;
        const isResolved = isTaskCompleted(t);
        
        let isOverdue = false;
        if (!isResolved && t.end_date) {
          const dueDate = new Date(t.end_date);
          dueDate.setHours(23, 59, 59, 999);
          if (Date.now() > dueDate.getTime()) {
            isOverdue = true;
          }
        }
        
        if (!isStatusEscalated && !isOverdue) return false;
      }

      if (dueQuickFilter && !matchesDuePreset(t, dueQuickFilter)) {
        return false;
      }

      if (dateFrom || dateTo) {
        const dueStr = toISTDateString(t.end_date);
        if (!dueStr) return false;
        if (dateFrom && dueStr < dateFrom) return false;
        if (dateTo && dueStr > dateTo) return false;
      }

      if (query) {
        const q = query.toLowerCase();
        if (!(
          (t.title || "").toLowerCase().includes(q) ||
          (t.code || "").toLowerCase().includes(q) ||
          (t.description || "").toLowerCase().includes(q) ||
          (t.workspace?.name || "").toLowerCase().includes(q)
        )) return false;
      }

      for (const [fieldId, filterVals] of Object.entries(columnFilters)) {
        if (!filterVals || filterVals.length === 0) continue;
        const col = combinedFields.find(c => (c as any).field_id === fieldId) || combinedFields.find(c => c.field_key === fieldId);
        if (!col) continue;

        const key = col.field_key;
        if (key === "executors") {
          const executorNames = (t.executors || []).map((u: any) => u.full_name || u.name).filter(Boolean);
          if (!filterVals.some(fv => executorNames.includes(fv))) return false;
          continue;
        }
        if (key === "due_date") {
          const formatted = t.end_date ? formatDisplayDate(t.end_date, "") : "";
          const matchesDue = filterVals.some((fv) => {
            if (["__OVERDUE__", "__TODAY__", "__NEXT7__", "__EXTENDED__", "__NONE__"].includes(fv)) {
              return matchesDuePreset(t, fv);
            }
            return formatted !== "" && formatted === fv;
          });
          if (!matchesDue) return false;
          continue;
        }
        if (key === "priority") {
          const tp = String(t.priority?.name || t.priority?.priority_name || "").trim().toUpperCase();
          if (!filterVals.some((fv) => String(fv).trim().toUpperCase() === tp)) return false;
          continue;
        }
        if (key === "reviewers" || key === "watchers") {
          const watcherNames = (t.watchers || t.reviewers || t.task_watchers || []).map((u: any) => u.full_name || u.name).filter(Boolean);
          if (!filterVals.some(fv => watcherNames.includes(fv))) return false;
          continue;
        }

        let val = undefined;
        
        if (key === "department") val = t.department?.name;
        else if (key === "priority") val = t.priority?.name;
        else if (key === "status") val = t.status?.name;
        else if (key === "workspace") val = t.workspace?.name || t.workspace?.code;
        else if (key === "sub_workspace") val = getSubWorkspaceName(t);
        else if (key === "assignee") {
            const a = Array.isArray(t.assignee) ? t.assignee[0] : t.assignee;
            val = a?.full_name;
        }
        else if (key === "creator_name") val = t.creator?.full_name;
        else if (key === "title_description") val = t.title;
        else if (t.custom_fields && t.custom_fields[key] !== undefined) val = t.custom_fields[key];
        else val = t[key];

        if (val === undefined || val === null) return false;
        
        if (Array.isArray(val)) {
          const itemStrings = val.map(item => typeof item === "object" ? (item?.full_name || item?.name || item?.label) : String(item)).filter(Boolean);
          if (!filterVals.some(fv => itemStrings.includes(fv))) return false;
        } else {
          const stringVal = String(val);
          if (!filterVals.includes(stringVal)) return false;
        }
      }

      return true;
    });
  }, [tasks, scope, hierarchyScope, selectedDepartmentName, userScope, managedDepts, query, currentUserId, selectedWorkspaceId, selectedWorkspaceIds, selectedSubWorkspaceIds, wsTree, selectedStatus, selectedStatuses, selectedPriority, selectedPriorities, selectedDepartmentNames, selectedAssigneeIds, showEscalatedOnly, showSubTasksOnly, dueQuickFilter, dateFrom, dateTo, columnFilters, combinedFields]);

  const kpis = useMemo(() => {
    const total = baseFiltered.length;
    const open = baseFiltered.filter(t => isTaskOpen(t)).length;
    const inProgress = baseFiltered.filter(t => isTaskInProgress(t)).length;
    const completed = baseFiltered.filter(t => isTaskCompleted(t)).length;
    const overdue = baseFiltered.filter(t => !isTaskCompleted(t) && dueState(t.end_date, { done: false }) === "overdue").length;
    const extended = baseFiltered.filter(t => Boolean(extractDateExtension(t)?.isExtended)).length;

    return [
      { label: "Total", value: total, tone: "neutral" as const, icon: <LayoutList className="h-5 w-5" />, onClick: () => setKpiFilter(null), isActive: kpiFilter === null },
      { label: "Open", value: open, tone: "info" as const, icon: <Layers className="h-5 w-5" />, onClick: () => setKpiFilter(kpiFilter === 'Open' ? null : 'Open'), isActive: kpiFilter === 'Open' },
      { label: "In progress", value: inProgress, tone: "accent" as const, icon: <Loader2 className="h-5 w-5" />, onClick: () => setKpiFilter(kpiFilter === 'In Progress' ? null : 'In Progress'), isActive: kpiFilter === 'In Progress' },
      { label: "Completed", value: completed, tone: "success" as const, icon: <CheckCircle2 className="h-5 w-5" />, onClick: () => setKpiFilter(kpiFilter === 'Completed' ? null : 'Completed'), isActive: kpiFilter === 'Completed' },
      { label: "Overdue", value: overdue, tone: "danger" as const, icon: <AlertTriangle className="h-5 w-5" />, onClick: () => setKpiFilter(kpiFilter === 'Overdue' ? null : 'Overdue'), isActive: kpiFilter === 'Overdue' },
      { label: "Extended", value: extended, tone: "warning" as const, icon: <CalendarClock className="h-5 w-5" />, onClick: () => setKpiFilter(kpiFilter === 'Extended' ? null : 'Extended'), isActive: kpiFilter === 'Extended' },
    ];
  }, [baseFiltered, kpiFilter]);

  const filtered = useMemo(() => {
    if (!kpiFilter) return baseFiltered;
    return baseFiltered.filter(t => {
      if (kpiFilter === 'Open') return isTaskOpen(t);
      if (kpiFilter === 'In Progress') return isTaskInProgress(t);
      if (kpiFilter === 'Pending') return !isTaskCompleted(t);
      if (kpiFilter === 'Completed') return isTaskCompleted(t);
      if (kpiFilter === 'Overdue') return !isTaskCompleted(t) && dueState(t.end_date, { done: false }) === "overdue";
      if (kpiFilter === 'Extended') return Boolean(extractDateExtension(t)?.isExtended);
      return true;
    });
  }, [baseFiltered, kpiFilter]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const activeCol = layout.find(l => l.field_id === active.id);
      const overCol = layout.find(l => l.field_id === over.id);
      
      if (!activeCol || !overCol) return;

      const newLayout = [...layout];
      newLayout.sort((a, b) => a.display_order - b.display_order);
      
      const oldIndex = newLayout.findIndex(i => i.field_id === active.id);
      const newIndex = newLayout.findIndex(i => i.field_id === over.id);
      
      const reorderedLayout = arrayMove(newLayout, oldIndex, newIndex);
      reorderedLayout.forEach((item, idx) => item.display_order = idx + 1);
      
      await saveLayout(reorderedLayout);
    }
  };

  const fetchTasksData = async (overrideWsId?: string | null) => {
    setLoading(true);
    const currentWsId = overrideWsId !== undefined ? overrideWsId : selectedWorkspaceId;

    try {
      let newTasks: any[] = [];
      if (currentWsId) {
        newTasks = await fetchTasksByWorkspace(currentWsId, true);
      } else {
        newTasks = await fetchAllTasks();
      }

      setTasks(newTasks);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const refresh = async () => {
    await fetchTasksData();
  };

  // Delete asks for confirmation in an in-app dialog (was window.confirm).
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string } | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const handleDeleteTask = (e: React.MouseEvent, taskId: string) => {
    e.stopPropagation();
    const t = tasks.find(x => x.id === taskId);
    setPendingDelete({ id: taskId, title: t?.title || "this task" });
  };

  const performDeleteTask = async (taskId: string) => {
    try {
      setDeleteLoadingId(taskId);
      const res = await deleteTask(taskId);
      if (res?.error) {
        throw new Error(res.error);
      }
      setTasks(prev => prev.filter(t => t.id !== taskId));
      triggerToast("Task deleted");
    } catch (e: any) {
      toast.error("Couldn't delete the task: " + e.message);
    } finally {
      setDeleteLoadingId(null);
    }
  };

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedTaskIds(new Set(filtered.map(t => t.id)));
    } else {
      setSelectedTaskIds(new Set());
    }
  };

  const handleSelectTask = (taskId: string, checked: boolean) => {
    const next = new Set(selectedTaskIds);
    if (checked) next.add(taskId);
    else next.delete(taskId);
    setSelectedTaskIds(next);
  };

  const handleBulkDelete = () => setConfirmBulkDelete(true);

  const performBulkDelete = async () => {
    try {
      setLoading(true);
      const results = await Promise.all(Array.from(selectedTaskIds).map(id => deleteTask(id)));
      const failed = results.find(r => r?.error);
      if (failed) {
        throw new Error(failed.error);
      }
      setTasks(prev => prev.filter(t => !selectedTaskIds.has(t.id)));
      setSelectedTaskIds(new Set());
      triggerToast("Tasks deleted");
    } catch (e: any) {
      toast.error("Couldn't delete the selected tasks: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleBulkStatusSave = async () => {
    if (!bulkNewStatus && !bulkNewDepartment) return;
    try {
      setInlineLoading(true);
      const stMaster = masterStatuses.find(s => s.id === bulkNewStatus);
      const mappedStatus = stMaster ? { name: stMaster.name, code: stMaster.code, status_color: stMaster.color } : undefined;
      const deptMaster = departments.find(d => d.id === bulkNewDepartment);

      await Promise.all(Array.from(selectedTaskIds).map(id => {
        const t = tasks.find(x => x.id === id);
        if (!t) return Promise.resolve(null);
        
        let newStatus = bulkNewStatus || undefined;
        let newDept = bulkNewDepartment || undefined;

        if (bulkOldStatus && t.status_id !== bulkOldStatus) {
           newStatus = undefined;
        }
        if (bulkOldDepartment && t.department_id !== bulkOldDepartment) {
           newDept = undefined;
        }

        if (!newStatus && !newDept) {
           return Promise.resolve(null);
        }

        return executeTaskBatchOperation({
          taskId: id,
          statusChanges: newStatus,
          departmentChange: newDept ? { 
            old_id: t.department_id, 
            new_id: newDept,
            old_name: t.department?.name,
            new_name: deptMaster?.name
          } : undefined,
          remarks: bulkRemark || "Bulk Update"
        });
      }));
      
      setTasks(prev => prev.map(t => {
        if (selectedTaskIds.has(t.id)) {
          let newStatus = bulkNewStatus || undefined;
          let newDept = bulkNewDepartment || undefined;
          if (bulkOldStatus && t.status_id !== bulkOldStatus) newStatus = undefined;
          if (bulkOldDepartment && t.department_id !== bulkOldDepartment) newDept = undefined;
          
          return {
            ...t,
            ...(newStatus ? { status_id: newStatus, status: mappedStatus } : {}),
            ...(newDept ? { department_id: newDept, department: deptMaster } : {})
          };
        }
        return t;
      }));
      setSelectedTaskIds(new Set());
      setBulkStatusModalOpen(false);
      triggerToast(`Successfully updated tasks.`);
    } catch (e: any) {
      toast.error("Bulk update failed: " + e.message);
    } finally {
      setInlineLoading(false);
    }
  };

  const handleStatusClick = (e: React.MouseEvent, task: any) => {
    e.stopPropagation();
    e.preventDefault();
    setInlineTask(task);
    setInlineNewStatus("");
    setInlineRemark("");
    setInlineStatuses(masterStatuses);
    setStatusModalOpen(true);
    if (task?.workspace_id) {
      getTaskStatuses(task.workspace_id).then((list) => {
        if (list && list.length > 0) setInlineStatuses(list);
      }).catch(console.error);
    }
  };

  const handleDepartmentClick = (e: React.MouseEvent, task: any) => {
    e.stopPropagation();
    e.preventDefault();
    setInlineTask(task);
    setInlineNewDepartment(task.department_id || "");
    setInlineRemark("");
    setDepartmentModalOpen(true);
  };

  const isOwner = inlineTask?.assigned_to === effectiveUserId;
  const isExecutive = inlineTask?.participants?.some((p: any) => p.user_id === effectiveUserId && p.participation_role === 'EXECUTOR');
  const canChangeFields = isOwner || isSuperAdmin || isExecutive;

  const inlineSavingRef = useRef(false);

  const handleStatusSave = async () => {
    if (!inlineTask || inlineSavingRef.current) return;
    if (canChangeFields && !inlineNewStatus) {
      toast.warning("Status selection is mandatory. Please select a status.");
      return;
    }
    // Remark is optional when changing status; it is only needed when the user can just add a remark.
    if (!canChangeFields && (!inlineRemark || inlineRemark.trim().length === 0)) {
      toast.warning("Write a remark to add.");
      return;
    }

    inlineSavingRef.current = true;
    setInlineLoading(true);
    try {
      const { error } = await updateTaskStatusInline(inlineTask.id, inlineNewStatus, inlineRemark);
      if (error) {
        toast.error("Failed to update: " + error);
        return;
      }

      const statusPool = inlineStatuses.length > 0 ? inlineStatuses : masterStatuses;
      const stMaster = statusPool.find(s => s.id === inlineNewStatus);
      const mappedStatus = stMaster
        ? {
            name: stMaster.name,
            code: stMaster.code,
            status_color: stMaster.color,
            is_closed: stMaster.is_closed,
            is_terminal: stMaster.is_terminal,
            is_reopen: stMaster.is_reopen,
            status_category: stMaster.status_category,
          }
        : undefined;

      setTasks(prev => prev.map(t => t.id === inlineTask.id ? { ...t, status_id: inlineNewStatus, status: mappedStatus || t.status } : t));
      setStatusModalOpen(false);
      triggerToast(`Status updated successfully.`);
    } catch (error: any) {
      if (error.message && error.message.includes("was not found on the server")) {
         window.dispatchEvent(new Event("cw:new-version-available"));
         toast.info("A new version is available. Click Refresh now when ready.");
         return;
      }
      toast.error("Failed to update: " + error.message);
    } finally {
      inlineSavingRef.current = false;
      setInlineLoading(false);
    }
  };

  const handleDepartmentSave = async () => {
    if (!inlineTask) return;
    // Remark is optional; there must be either a department change or a remark to save.
    if (inlineNewDepartment === inlineTask.department_id && (!inlineRemark || inlineRemark.trim().length === 0)) {
      toast.info("There's nothing to save yet.");
      return;
    }

    setInlineLoading(true);
    try {
      const deptMaster = departments.find(d => d.id === inlineNewDepartment);
      
      let newDept = inlineNewDepartment || undefined;
      if (inlineNewDepartment === inlineTask.department_id) {
         newDept = undefined;
      }

      const res = await executeTaskBatchOperation({
        taskId: inlineTask.id,
        departmentChange: newDept ? { 
          old_id: inlineTask.department_id, 
          new_id: newDept,
          old_name: inlineTask.department?.name,
          new_name: deptMaster?.name
        } : undefined,
        remarks: inlineRemark?.trim() ? inlineRemark : undefined
      });

      if (res?.error) throw new Error(res.error);

      setTasks(prev => prev.map(t => t.id === inlineTask.id ? { 
        ...t, 
        ...(newDept ? { department_id: newDept, department: deptMaster } : {}) 
      } : t));

      setDepartmentModalOpen(false);
      triggerToast(`Department updated successfully.`);
    } catch (error: any) {
      if (error.message && error.message.includes("was not found on the server")) {
         window.dispatchEvent(new Event("cw:new-version-available"));
         toast.info("A new version is available. Click Refresh now when ready.");
         return;
      }
      toast.error("Failed to update: " + error.message);
    } finally {
      setInlineLoading(false);
    }
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const wsId = params.get("workspaceId");
      if (wsId) {
        setSelectedWorkspaceId(wsId);
      }
    }
  }, []);

  const getExportCellValue = (col: any, t: any) => {
    switch(col.field_key) {
      case "code": return t.code || `TSK-${t.id.substring(0,4).toUpperCase()}`;
      case "title_description": return t.title || "—";
      case "workspace": {
        const wsName = t.workspace?.name || t.workspace?.code || "—";
        return wsName.split(' - ')[0];
      }
      case "sub_workspace": {
        return getSubWorkspaceName(t);
      }
      case "department": return t.department?.name || "—";
      case "priority": return t.priority?.name || "—";
      case "due_date": {
        if (!t.end_date) return "—";
        const ext = extractDateExtension(t);
        return ext?.isExtended && ext.originalEndDate
          ? `${formatDate(t.end_date)} (Extended +${ext.extendedDays}d from ${formatDate(ext.originalEndDate)})`
          : formatDate(t.end_date);
      }
      case "status": return t.status?.name || "—";
      case "start_date": return formatDate(t.start_date);
      case "duration": {
        if (!t.start_date || !t.end_date) return "—";
        const diff = Math.ceil((new Date(t.end_date).getTime() - new Date(t.start_date).getTime()) / (1000 * 60 * 60 * 24));
        const days = Math.max(1, diff);
        return `${days} day(s)`;
      }
      case "progress": return `${t.progress_percentage || 0}%`;
      case "executors": return t.executors?.map((u: any) => u.full_name || u.name).join(", ") || "—";
      case "reviewers":
      case "watchers": return (t.watchers || t.reviewers || t.task_watchers)?.map((u: any) => u.full_name || u.name).join(", ") || "—";
      case "attachments": return t.attachmentCount ? `${t.attachmentCount} file(s)` : "—";
      case "comments": return t.commentCount ? `${t.commentCount} remark(s)` : "—";
      case "external_link": return t.custom_fields?.link_url || "—";
      case "creator_name": return t.creator?.full_name || "—";
      case "assignee": 
        const a = Array.isArray(t.assignee) ? t.assignee[0] : t.assignee;
        return a?.full_name || "Unassigned";
      case "created_at": return formatDate(t.created_at);
      case "updated_at": return formatDate(t.updated_at);
      default: {
        let val = undefined;
        if (t.custom_fields && t.custom_fields[col.field_key] !== undefined) {
          val = t.custom_fields[col.field_key];
        } else if (t[col.field_key] !== undefined) {
          val = t[col.field_key];
        }
        
        if (val !== undefined && val !== null) {
          if (col.data_type === "boolean") return val ? "Yes" : "No";
          if (col.data_type === "date") return formatDate(val);
          if (Array.isArray(val)) {
            return val.map((v: any) => typeof v === "object" ? (v?.full_name || v?.name || v?.label || JSON.stringify(v)) : String(v)).join(", ");
          }
          if (typeof val === "object") {
            return val.full_name || val.name || val.label || JSON.stringify(val);
          }
          return val;
        }
        return "—";
      }
    }
  };

  const exportToExcel = async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Tasks");

    const exportCols = visibleColumns.filter(c => c.field_key !== "actions");

    worksheet.columns = exportCols.map(col => ({
      header: col.display_name,
      key: col.field_key,
      width: col.field_key === "title_description" ? 40 : 20,
    }));

    worksheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    worksheet.getRow(1).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF4F46E5" },
    };
    worksheet.getRow(1).alignment = { vertical: "middle", horizontal: "center" };

    filtered.forEach((t) => {
      const row: any = {};
      exportCols.forEach(col => {
        row[col.field_key] = getExportCellValue(col, t);
      });
      worksheet.addRow(row);
    });

    const buffer = await workbook.xlsx.writeBuffer();
    saveAs(new Blob([buffer]), "Workspace_Tasks_Export.xlsx");
  };

  const exportToPDF = () => {
    const doc = new jsPDF("landscape");
    doc.text("All Workspace Tasks", 14, 15);
    
    const exportCols = visibleColumns.filter(c => c.field_key !== "actions");
    const tableData = filtered.map(t => exportCols.map(col => getExportCellValue(col, t)));

    autoTable(doc, {
      head: [exportCols.map(col => col.display_name)],
      body: tableData,
      startY: 20,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [79, 70, 229] },
      alternateRowStyles: { fillColor: [243, 244, 246] }
    });

    doc.save("Workspace_Tasks_Export.pdf");
  };

  const isDesktop = useIsDesktop();
  const [mobileVisibleCount, setMobileVisibleCount] = useState(50);
  const [desktopPage, setDesktopPage] = useState(1);
  const [desktopPageSize, setDesktopPageSize] = useState(50);
  const totalDesktopPages = Math.max(1, Math.ceil(filtered.length / desktopPageSize));
  const safeDesktopPage = Math.min(desktopPage, totalDesktopPages);
  const pagedDesktopTasks = useMemo(() => {
    const start = (safeDesktopPage - 1) * desktopPageSize;
    return filtered.slice(start, start + desktopPageSize);
  }, [filtered, safeDesktopPage, desktopPageSize]);

  if (permsLoading) {
    return (
      <div className="py-12 flex justify-center">
        <ChandakLoader size="md" title="Verifying permissions…" subtitle="Loading tasks" />
      </div>
    );
  }

  if (!hasPermission("TASKS_VIEW")) {
    return (
      <div className="flex flex-col items-center justify-center space-y-4 py-12">
        <div className="rounded-full bg-warning-soft p-3 text-warning-text">
          <Shield className="h-6 w-6" aria-hidden />
        </div>
        <h2 className="text-[15px] font-semibold text-heading">You don't have access to workspace tasks</h2>
        <p className="text-[13px] text-muted">Ask your administrator to grant Tasks view access in RBAC access policies.</p>
      </div>
    );
  }

  return (
    <ExperienceProvider mode="operational">
      <div className="space-y-4">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (returnToHref) {
                  router.push(returnToHref);
                  return;
                }
                const wsTarget = selectedWorkspaceId ? `?workspace=${selectedWorkspaceId}&restoreHierarchy=true` : '?restoreHierarchy=true';
                router.push(`/workspaces${wsTarget}`);
              }}
              className={cn(BACK_BUTTON_CLASS, "shrink-0")}
              title={returnToHref ? "Return to the dashboard" : "Return to the workspace hierarchy at the current level"}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden />
              {returnToHref && (returnToHref === "/" || returnToHref.startsWith("/?")) ? "Back to dashboard" : returnToHref ? "Back" : "Back to hierarchy"}
            </button>
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
              <h1 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.01em] text-heading leading-tight">Workspace tasks</h1>
              <span className="inline-flex items-center gap-1.5 text-[13px] text-muted">
                <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden />
                {selectedWorkspaceId ? allWorkspaces.find(w => w.id === selectedWorkspaceId)?.workspace_name || allWorkspaces.find(w => w.id === selectedWorkspaceId)?.name || 'Selected workspace' : 'All workspaces'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap sm:shrink-0 items-center gap-2">
            <AppButton
              type="button"
              variant="secondary"
              size="md"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              className="flex-1 sm:flex-initial"
              onClick={() => {
                setShowRecurringModal(true);
                void loadRecurringRules();
              }}
            >
              Recurring schedules
            </AppButton>
            {canCreate && (
              <AppButton size="md" onClick={() => {
                let initialWs = selectedWorkspaceId || "";
                let initialSubWs = "";
                const selectedWsObj = allWorkspaces.find(w => w.id === selectedWorkspaceId);
                if (selectedWsObj && selectedWsObj.parent_workspace_id) {
                  initialWs = selectedWsObj.parent_workspace_id;
                  initialSubWs = selectedWsObj.id;
                }
                setCreationWorkspaceId(initialWs);
                setCreationSubWorkspaceId(initialSubWs);
                setShowWorkspaceSelector(true);
              }} leftIcon={<Plus className="h-4 w-4" />} className="flex-1 sm:flex-initial">
                New task
              </AppButton>
            )}
          </div>
        </header>

        {/* Full-width clickable KPI & quick-filter strip */}
        <StatTileRow className="grid grid-cols-2 gap-2.5 sm:grid sm:grid-cols-3 lg:grid-cols-6">
          {kpis.map((k) => (
            <StatTile
              key={k.label}
              label={k.label}
              value={k.value}
              icon={k.icon}
              tone={k.tone}
              selected={k.isActive}
              onSelect={k.onClick}
              className="min-w-0 w-full"
            />
          ))}
        </StatTileRow>

        {/* Toolbar card: structured 3-band layout (Scope/View, Quick Filters Grid, Tools) */}
        <div className="theme-card-structural flex flex-col gap-3 p-3.5">
          {/* Band 1: Scope, involvement, view & saved presets */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 w-full">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="text-[12px] font-medium text-muted">Scope</span>
              <div className="inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-lg border border-border bg-sunken p-0.5" role="radiogroup" aria-label="Scope">
                {(isSuperAdmin || !isManager) && (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={hierarchyScope === "all" && selectedDepartmentName === "ALL"}
                    onClick={() => { setHierarchyScope("all"); setSelectedDepartmentName("ALL"); }}
                    className={cn("inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] font-medium transition-colors", hierarchyScope === "all" && selectedDepartmentName === "ALL" ? SEG_ON : SEG_OFF)}
                  >
                    <Globe className="h-3.5 w-3.5" aria-hidden /> Entire organisation
                  </button>
                )}
                {isManager && (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={hierarchyScope === "my_reports"}
                    onClick={() => { setHierarchyScope("my_reports"); setSelectedDepartmentName("ALL"); }}
                    className={cn("inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] font-medium transition-colors", hierarchyScope === "my_reports" ? SEG_ON : SEG_OFF)}
                  >
                    <Users className="h-3.5 w-3.5" aria-hidden /> My reporting tree
                    <span className="rounded bg-sunken px-1 text-[11.5px] text-muted tabular">{userScope?.subordinateUserIds?.length || 0}</span>
                  </button>
                )}
                {(managedDepts.length > 0 || userScope?.primaryDepartmentName) && (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={hierarchyScope === "my_dept"}
                    onClick={() => { setHierarchyScope("my_dept"); setSelectedDepartmentName("ALL"); }}
                    className={cn("inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] font-medium transition-colors", hierarchyScope === "my_dept" ? SEG_ON : SEG_OFF)}
                  >
                    <Building2 className="h-3.5 w-3.5" aria-hidden />
                    {managedDepts.length > 1 ? "My departments" : `My department${userScope?.primaryDepartmentName ? ` · ${userScope.primaryDepartmentName}` : ""}`}
                  </button>
                )}
                <button
                  type="button"
                  role="radio"
                  aria-checked={hierarchyScope === "assigned_me"}
                  onClick={() => { setHierarchyScope("assigned_me"); setSelectedDepartmentName("ALL"); }}
                  className={cn("inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] font-medium transition-colors", hierarchyScope === "assigned_me" ? SEG_ON : SEG_OFF)}
                >
                  <UserCheck className="h-3.5 w-3.5" aria-hidden /> Assigned to me
                </button>
              </div>

              {managedDepts.length > 1 && hierarchyScope === "my_dept" && (
                <label className="relative inline-flex items-center">
                  <span className="sr-only">Department</span>
                  <select
                    value={selectedDepartmentName}
                    onChange={(e) => { setSelectedDepartmentName(e.target.value); setHierarchyScope("my_dept"); }}
                    className="h-9 appearance-none rounded-md border border-input bg-surface pl-3 pr-8 text-[13px]"
                  >
                    <option value="ALL">All my departments ({managedDepts.length})</option>
                    {managedDepts.map((d: any) => (
                      <option key={d.id} value={d.name}>{d.name}</option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 h-4 w-4 text-muted" aria-hidden />
                </label>
              )}

              {/* Involvement + saved filter tabs */}
              <div className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-border bg-sunken p-0.5 no-scrollbar" role="radiogroup" aria-label="Show">
                {(["ALL","ASSIGNEE","ENROLLED"] as const).map(sc => (
                  <button
                    key={sc}
                    type="button"
                    role="radio"
                    aria-checked={!activeSavedFilterId && scope === sc}
                    onClick={() => setScope(sc)}
                    className={cn("inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-md px-3 text-[13px] font-medium transition-colors", !activeSavedFilterId && scope === sc ? SEG_ON : SEG_OFF)}
                  >
                    {sc === "ALL" ? "All tasks" : sc === "ASSIGNEE" ? "I'm the assignee" : "I'm enrolled"}
                  </button>
                ))}

                {savedFilters.length > 0 && <div className="mx-1 h-4 w-px shrink-0 bg-border-active" aria-hidden />}

                {savedFilters.map(f => (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={activeSavedFilterId === f.id}
                    onClick={() => applyFilter(f)}
                    className={cn("inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-md px-3 text-[13px] font-medium transition-colors", activeSavedFilterId === f.id ? "bg-accent-soft text-accent-soft-text font-semibold" : SEG_OFF)}
                  >
                    {f.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 ml-auto shrink-0">
              {/* View Toggles */}
              <div className="inline-flex shrink-0 gap-0.5 rounded-lg border border-border bg-sunken p-0.5" role="radiogroup" aria-label="View">
                <button type="button" role="radio" aria-checked={viewMode === "list"} aria-label="List view" title="List view"
                  onClick={() => setViewMode("list")}
                  className={cn("inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors", viewMode === "list" ? SEG_ON : SEG_OFF)}
                >
                  <ListIcon className="h-4 w-4" aria-hidden />
                </button>
                <button type="button" role="radio" aria-checked={viewMode === "board"} aria-label="Board view" title="Board view"
                  onClick={() => setViewMode("board")}
                  className={cn("inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors", viewMode === "board" ? SEG_ON : SEG_OFF)}
                >
                  <LayoutGrid className="h-4 w-4" aria-hidden />
                </button>
                <button type="button" role="radio" aria-checked={viewMode === "timeline"} aria-label="Timeline view" title="Timeline view"
                  onClick={() => setViewMode("timeline")}
                  className={cn("inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors", viewMode === "timeline" ? SEG_ON : SEG_OFF)}
                >
                  <CalendarDays className="h-4 w-4" aria-hidden />
                </button>
              </div>

              {/* Saved Filters */}
              <SavedFiltersDropdown
                savedFilters={savedFilters}
                activeSavedFilterId={activeSavedFilterId}
                onSaveCurrent={handleSaveCurrentFilter}
                onApplyFilter={applyFilter}
                onDeleteFilter={deleteSavedFilter}
                onUpdateFilter={updateSavedFilter}
                currentPayload={{
                  scope,
                  hierarchyScope,
                  selectedDepartmentName,
                  selectedDepartmentNames,
                  query,
                  columnFilters,
                  kpiFilter,
                  selectedWorkspaceId,
                  selectedWorkspaceIds,
                  selectedSubWorkspaceIds,
                  selectedStatus,
                  selectedStatuses,
                  selectedPriority,
                  selectedPriorities,
                  selectedAssigneeIds,
                  showEscalatedOnly,
                  dueQuickFilter,
                  dateFrom,
                  dateTo
                }}
              />
            </div>
          </div>

          {/* Band 2: Full-width aligned quick filters grid (Search, Workspace, Sub-workspace, Due status) */}
          <div className="grid w-full grid-cols-1 gap-2.5 border-t border-border pt-2.5 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
            <label className="flex flex-col gap-1 sm:col-span-2 lg:col-span-4">
              <span className="text-[11.5px] font-medium text-muted">Search</span>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
                <input
                  type="search"
                  aria-label="Search tasks"
                  placeholder="Title, code or assignee"
                  value={query}
                  onChange={(e: any) => setQuery(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-surface pl-9 pr-3 text-[13px] text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            </label>

            <label className="flex flex-col gap-1 lg:col-span-3">
              <span className="text-[11.5px] font-medium text-muted">Workspace</span>
              <select
                aria-label="Filter by workspace"
                value={selectedWorkspaceIds.length === 1 ? selectedWorkspaceIds[0] : (selectedWorkspaceIds.length > 1 ? "__MULTI__" : (selectedWorkspaceId || ""))}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "__MULTI__") return;
                  if (!val) {
                    setSelectedWorkspaceIds([]);
                    setSelectedWorkspaceId(null);
                    setSelectedSubWorkspaceIds([]);
                  } else {
                    setSelectedWorkspaceIds([val]);
                    setSelectedWorkspaceId(val);
                    setSelectedSubWorkspaceIds(prev => prev.filter(swId => {
                      const sw = allSubWorkspaces.find(s => s.id === swId);
                      const rootMatch = sw?.root_workspace_id === val;
                      const parentMatch = sw?.parent_workspace_id === val;
                      return Boolean(rootMatch || parentMatch);
                    }));
                  }
                }}
                className="h-9 w-full rounded-md border border-input bg-surface px-2.5 text-[13px] text-foreground focus:border-primary focus:outline-none"
              >
                <option value="">All workspaces</option>
                {selectedWorkspaceIds.length > 1 && (
                  <option value="__MULTI__">{selectedWorkspaceIds.length} workspaces selected</option>
                )}
                {workspaceFilterOptions.map((w) => (
                  <option key={w.id} value={w.id}>{w.label}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 lg:col-span-3">
              <span className="text-[11.5px] font-medium text-muted">Sub-workspace</span>
              <select
                aria-label="Filter by sub-workspace"
                disabled={subWorkspaceFilterOptions.length === 0}
                value={selectedSubWorkspaceIds.length === 1 ? selectedSubWorkspaceIds[0] : (selectedSubWorkspaceIds.length > 1 ? "__MULTI__" : "")}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "__MULTI__") return;
                  setSelectedSubWorkspaceIds(val ? [val] : []);
                }}
                className="h-9 w-full rounded-md border border-input bg-surface px-2.5 text-[13px] text-foreground focus:border-primary focus:outline-none disabled:opacity-60"
              >
                <option value="">
                  {subWorkspaceFilterOptions.length === 0 ? "No sub-workspaces" : "All sub-workspaces"}
                </option>
                {selectedSubWorkspaceIds.length > 1 && (
                  <option value="__MULTI__">{selectedSubWorkspaceIds.length} sub-workspaces selected</option>
                )}
                {subWorkspaceFilterOptions.map((sw) => (
                  <option key={sw.id} value={sw.id}>{sw.label}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 sm:col-span-2 lg:col-span-2">
              <span className="text-[11.5px] font-medium text-muted">Due status</span>
              <select
                aria-label="Filter by due status"
                value={dueQuickFilter}
                onChange={(e) => setDueQuickFilter(e.target.value as DuePresetValue)}
                className="h-9 w-full rounded-md border border-input bg-surface px-2.5 text-[13px] text-foreground focus:border-primary focus:outline-none"
              >
                <option value="">All due dates</option>
                <option value="OVERDUE">Overdue</option>
                <option value="TODAY">Due today</option>
                <option value="THIS_WEEK">Due this week</option>
                <option value="NEXT7">Next 7 days</option>
                <option value="NEXT14">Upcoming (14 days)</option>
                <option value="EXTENDED">Extended dates</option>
                <option value="NONE">No due date</option>
              </select>
            </label>
          </div>

          {/* Band 3: Filter toggles on left, Import / Export / Columns flush right */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 w-full">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowSubTasksOnly((prev) => !prev)}
                aria-pressed={showSubTasksOnly}
                className={cn(
                  "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors",
                  showSubTasksOnly
                    ? "border-primary/40 bg-accent-soft text-accent-soft-text font-semibold"
                    : "border-border bg-surface text-muted hover:text-foreground hover:bg-surface-hover"
                )}
              >
                <GitMerge className="h-3.5 w-3.5" aria-hidden />
                <span>Sub tasks</span>
                {showSubTasksOnly && <X className="h-3 w-3" aria-hidden />}
              </button>

              <Popover.Root>
                <Popover.Trigger asChild>
                  <AppButton variant="secondary" size="sm" className="shrink-0" leftIcon={<Filter className="h-3.5 w-3.5" />}>
                    Filters
                    {totalActiveFilterCount > 0 ? (
                      <span className="rounded bg-primary px-1.5 text-[11px] leading-[18px] text-primary-foreground tabular">
                        {totalActiveFilterCount}
                      </span>
                    ) : null}
                  </AppButton>
                </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  side="bottom"
                  align="end"
                  sideOffset={8}
                  collisionPadding={{ top: 76, bottom: 16, left: 12, right: 12 }}
                  avoidCollisions={true}
                  className="z-[var(--z-popover)] flex w-[min(24rem,calc(100vw-24px))] max-h-[min(560px,calc(var(--radix-popover-content-available-height)-12px))] flex-col overflow-hidden rounded-[10px] border border-border bg-elevated text-foreground shadow-lg outline-none"
                >
                  <div className="flex shrink-0 items-center justify-between border-b border-border bg-elevated px-4 py-2.5">
                    <h4 className="text-[14px] font-semibold text-heading">Filters</h4>
                    <AppButton variant="ghost" size="sm" onClick={handleResetAllFilters} className="flex items-center gap-1 text-[12.5px] font-medium text-accent-soft-text">
                      <RotateCcw className="h-3 w-3" aria-hidden /> Reset all
                    </AppButton>
                  </div>
                  
                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {/* Workspace Multi-Select */}
                    <WorkspaceFilterMultiSelect
                      label="Workspace"
                      placeholder="All workspaces"
                      options={workspaceFilterOptions}
                      selectedIds={selectedWorkspaceIds.length > 0 ? selectedWorkspaceIds : (selectedWorkspaceId ? [selectedWorkspaceId] : [])}
                      onChange={(ids) => {
                        setSelectedWorkspaceIds(ids);
                        setSelectedWorkspaceId(ids.length === 1 ? ids[0] : null);
                        if (ids.length > 0) {
                          setSelectedSubWorkspaceIds(prev => prev.filter(swId => {
                            const sw = allSubWorkspaces.find(s => s.id === swId);
                            const rootMatch = sw?.root_workspace_id && ids.includes(sw.root_workspace_id);
                            const parentMatch = sw?.parent_workspace_id && ids.includes(sw.parent_workspace_id);
                            return Boolean(rootMatch || parentMatch);
                          }));
                        }
                      }}
                      isOpen={openDropdown === 'workspace'}
                      onToggle={() => setOpenDropdown(prev => prev === 'workspace' ? null : 'workspace')}
                      onClose={() => setOpenDropdown(null)}
                    />

                    {/* Sub-workspace Multi-Select (always visible & synced to Workspace) */}
                    {subWorkspaceFilterOptions.length > 0 ? (
                      <WorkspaceFilterMultiSelect
                        label="Sub-workspace"
                        placeholder="All sub-workspaces"
                        options={subWorkspaceFilterOptions}
                        selectedIds={selectedSubWorkspaceIds}
                        onChange={(ids) => setSelectedSubWorkspaceIds(ids)}
                        isOpen={openDropdown === 'subworkspace'}
                        onToggle={() => setOpenDropdown(prev => prev === 'subworkspace' ? null : 'subworkspace')}
                        onClose={() => setOpenDropdown(null)}
                      />
                    ) : (
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-foreground">Sub-workspace</label>
                        <div className="flex h-9 items-center rounded-md border border-border bg-sunken px-3 text-xs text-muted">
                          No sub-workspaces for selected workspace
                        </div>
                      </div>
                    )}

                    {/* Status Multi-Select */}
                    <WorkspaceFilterMultiSelect
                      label="Status"
                      placeholder="All statuses"
                      options={statusFilterOptions}
                      selectedIds={selectedStatuses.length > 0 ? selectedStatuses : (selectedStatus ? [selectedStatus] : [])}
                      onChange={(ids) => {
                        setSelectedStatuses(ids);
                        setSelectedStatus(ids.length === 1 ? ids[0] : "");
                      }}
                      isOpen={openDropdown === 'status'}
                      onToggle={() => setOpenDropdown(prev => prev === 'status' ? null : 'status')}
                      onClose={() => setOpenDropdown(null)}
                    />

                    {/* Priority Multi-Select */}
                    <WorkspaceFilterMultiSelect
                      label="Priority"
                      placeholder="All priorities"
                      options={priorityFilterOptions}
                      selectedIds={selectedPriorities.length > 0 ? selectedPriorities : (selectedPriority ? [selectedPriority] : [])}
                      onChange={(ids) => {
                        setSelectedPriorities(ids);
                        setSelectedPriority(ids.length === 1 ? ids[0] : "");
                      }}
                      isOpen={openDropdown === 'priority'}
                      onToggle={() => setOpenDropdown(prev => prev === 'priority' ? null : 'priority')}
                      onClose={() => setOpenDropdown(null)}
                    />

                    {/* Department Multi-Select */}
                    {departmentFilterOptions.length > 0 && (
                      <WorkspaceFilterMultiSelect
                        label="Department"
                        placeholder="All departments"
                        options={departmentFilterOptions}
                        selectedIds={selectedDepartmentNames}
                        onChange={(ids) => setSelectedDepartmentNames(ids)}
                        isOpen={openDropdown === 'department'}
                        onToggle={() => setOpenDropdown(prev => prev === 'department' ? null : 'department')}
                        onClose={() => setOpenDropdown(null)}
                      />
                    )}

                    {/* Assignee Multi-Select */}
                    {assigneeFilterOptions.length > 0 && (
                      <WorkspaceFilterMultiSelect
                        label="Assignee"
                        placeholder="All assignees"
                        options={assigneeFilterOptions}
                        selectedIds={selectedAssigneeIds}
                        onChange={(ids) => setSelectedAssigneeIds(ids)}
                        isOpen={openDropdown === 'assignee'}
                        onToggle={() => setOpenDropdown(prev => prev === 'assignee' ? null : 'assignee')}
                        onClose={() => setOpenDropdown(null)}
                      />
                    )}

                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="filter-due-preset" className="text-[13px] font-medium text-subtle">Due status</label>
                      <select
                        id="filter-due-preset"
                        value={dueQuickFilter}
                        onChange={e => setDueQuickFilter(e.target.value as DuePresetValue)}
                        className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13.5px] text-foreground"
                      >
                        <option value="">All due dates</option>
                        <option value="OVERDUE">Overdue</option>
                        <option value="TODAY">Due today</option>
                        <option value="THIS_WEEK">Due this week</option>
                        <option value="NEXT7">Due in next 7 days</option>
                        <option value="NEXT14">Upcoming (14 days)</option>
                        <option value="EXTENDED">Extended dates</option>
                        <option value="NONE">No due date</option>
                      </select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="text-[13px] font-medium text-subtle">Due between</label>
                      <div className="flex items-center gap-2">
                        <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="h-9 w-full px-2 text-[13.5px] rounded-md border border-border bg-surface text-foreground" />
                        <span className="text-muted text-xs">to</span>
                        <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="h-9 w-full px-2 text-[13.5px] rounded-md border border-border bg-surface text-foreground" />
                      </div>
                    </div>

                    <label className="flex cursor-pointer items-center gap-2 rounded-md p-1 text-[13.5px] text-foreground">
                      <input type="checkbox" checked={showEscalatedOnly} onChange={e => setShowEscalatedOnly(e.target.checked)} className="h-4 w-4 rounded border-border" />
                      Escalated tasks only
                    </label>
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>

              <ResetFiltersButton
                hasFilters={Boolean(
                  totalActiveFilterCount > 0 ||
                  query ||
                  kpiFilter ||
                  scope !== "ALL" ||
                  hierarchyScope !== "all" ||
                  selectedDepartmentName !== "ALL" ||
                  Object.values(columnFilters).some(Boolean)
                )}
                onReset={handleResetAllFilters}
              />

              {filtered.length !== kpis[0]?.value && (
                <span className="text-[12px] font-medium text-muted tabular">
                  Showing {filtered.length} of {kpis[0]?.value ?? filtered.length}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 ml-auto">
              <AppButton
                variant="ghost"
                size="sm"
                onClick={() => router.push("/migration")}
                className="shrink-0"
                title="Import tasks from Excel"
                aria-label="Import tasks from Excel"
                leftIcon={<FileSpreadsheet className="h-4 w-4" />}
              >
                <span className="hidden sm:inline">Import</span>
              </AppButton>

              <Popover.Root>
                <Popover.Trigger asChild>
                  <AppButton variant="ghost" size="sm" className="shrink-0" aria-label="Export tasks" leftIcon={<Download className="h-4 w-4" />}>
                    <span className="hidden sm:inline">Export</span>
                    <ChevronDown className="h-3.5 w-3.5 opacity-70" aria-hidden />
                  </AppButton>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content align="end" sideOffset={8} className="z-[var(--z-popover)] min-w-[170px] rounded-[10px] border border-border bg-elevated p-1 text-foreground shadow-lg">
                    <button type="button" onClick={exportToExcel} className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] hover:bg-surface-hover">
                      <FileSpreadsheet className="h-4 w-4 text-muted" aria-hidden /> Excel (.xlsx)
                    </button>
                    <button type="button" onClick={exportToPDF} className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] hover:bg-surface-hover">
                      <FileText className="h-4 w-4 text-muted" aria-hidden /> PDF
                    </button>
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>

              <AppButton
                variant="ghost"
                size="icon"
                onClick={() => setIsConfigOpen(true)}
                className="h-8 w-8 shrink-0"
                title="Choose columns"
                aria-label="Choose columns"
              >
                <Settings2 className="h-4 w-4" />
              </AppButton>
            </div>
          </div>
        </div>

        {/* Active Filter Chips Bar */}
        {totalActiveFilterCount > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 bg-surface/60 rounded-lg border border-border text-xs">
            <span className="text-[11px] font-semibold text-muted mr-1">Active filters:</span>
            
            {/* Workspaces */}
            {(selectedWorkspaceIds.length > 0 ? selectedWorkspaceIds : (selectedWorkspaceId ? [selectedWorkspaceId] : [])).map(id => {
              const ws = allWorkspaces.find((w: any) => w.id === id);
              return (
                <span key={id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-accent-soft text-accent-soft-text border border-border">
                  Workspace: {ws?.workspace_name || ws?.name || id}
                  <button type="button" aria-label={`Remove workspace ${ws?.workspace_name || ws?.name || id}`} onClick={() => { setSelectedWorkspaceIds(prev => prev.filter(x => x !== id)); setSelectedWorkspaceId(null); }} className="hover:text-danger">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}

            {/* Sub-workspaces */}
            {selectedSubWorkspaceIds.map(id => {
              const sw = allSubWorkspaces.find(s => s.id === id);
              return (
                <span key={id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-accent-soft text-accent-soft-text border border-border">
                  Sub-workspace: {sw?.name || id}
                  <button type="button" aria-label={`Remove sub-workspace ${sw?.name || id}`} onClick={() => setSelectedSubWorkspaceIds(prev => prev.filter(x => x !== id))} className="hover:text-danger">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}

            {/* Statuses */}
            {(selectedStatuses.length > 0 ? selectedStatuses : (selectedStatus ? [selectedStatus] : [])).map(s => (
              <span key={s} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-surface text-foreground border border-border">
                Status: {s}
                <button type="button" aria-label={`Remove status ${s}`} onClick={() => { setSelectedStatuses(prev => prev.filter(x => x !== s)); setSelectedStatus(""); }} className="hover:text-danger">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}

            {/* Priorities */}
            {(selectedPriorities.length > 0 ? selectedPriorities : (selectedPriority ? [selectedPriority] : [])).map(p => (
              <span key={p} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-surface text-foreground border border-border">
                Priority: {p}
                <button type="button" aria-label={`Remove priority ${p}`} onClick={() => { setSelectedPriorities(prev => prev.filter(x => x !== p)); setSelectedPriority(""); }} className="hover:text-danger">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}

            {/* Departments */}
            {selectedDepartmentNames.map(d => (
              <span key={d} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-surface text-foreground border border-border">
                Dept: {d}
                <button type="button" aria-label={`Remove department ${d}`} onClick={() => setSelectedDepartmentNames(prev => prev.filter(x => x !== d))} className="hover:text-danger">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}

            {/* Assignees */}
            {selectedAssigneeIds.map(id => {
              const u = masterAssignees.find((a: any) => a.id === id);
              return (
                <span key={id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-surface text-foreground border border-border">
                  Assignee: {u?.full_name || id}
                  <button type="button" aria-label={`Remove assignee ${u?.full_name || id}`} onClick={() => setSelectedAssigneeIds(prev => prev.filter(x => x !== id))} className="hover:text-danger">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}

            {/* Escalated */}
            {showEscalatedOnly && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-danger-soft text-danger-text border border-danger-border">
                Escalated only
                <button type="button" aria-label="Remove escalated filter" onClick={() => setShowEscalatedOnly(false)} className="hover:text-danger">
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}

            {/* Due quick preset */}
            {dueQuickFilter && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-surface text-foreground border border-border">
                Due: {DUE_PRESET_LABELS[dueQuickFilter]}
                <button type="button" aria-label="Remove due status filter" onClick={() => setDueQuickFilter("")} className="hover:text-danger">
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}

            {/* Date Range */}
            {(dateFrom || dateTo) && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-surface text-foreground border border-border">
                Due: {dateFrom || "…"} to {dateTo || "…"}
                <button type="button" aria-label="Remove due date filter" onClick={() => { setDateFrom(""); setDateTo(""); }} className="hover:text-danger">
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}

            <button
              type="button"
              onClick={handleResetAllFilters}
              className="text-xs text-accent-soft-text hover:underline font-medium ml-auto"
            >
              Reset all
            </button>
          </div>
        )}

        <DynamicReportBuilder 
          isOpen={isConfigOpen} 
          onClose={() => setIsConfigOpen(false)} 
          layout={layout} 
          availableFields={availableFields} 
          onSave={saveLayout} 
          onReset={resetToDefault} 
          reportName="Workspace Tasks"
        />

        {successToast && (
          <div role="status" className="fixed bottom-6 right-6 z-[var(--z-toast)] flex items-center gap-2 rounded-[10px] border border-border border-l-[3px] border-l-success bg-elevated px-4 py-3 text-foreground shadow-lg">
            <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
            <span className="text-[13.5px]">{successToast}</span>
          </div>
        )}

      {viewMode === "list" ? (
        !isDesktop ? (
          /* Mobile / Tablet Card View (<1024px) */
          <div className="space-y-3">
            {filtered.length === 0 ? (
              <div className="theme-card-structural">
                <EmptyState kind="no-results" compact title="No tasks match these filters" description="Clear filters or switch the scope to Entire organisation." />
              </div>
            ) : (
              <>
              {filtered.slice(0, mobileVisibleCount).map((task) => {
                const isSelected = selectedTaskIds.has(task.id);
                const subName = getSubWorkspaceName(task);
                const wsName = (task.workspace?.name || task.workspace?.code || '—').split(' - ')[0];
                const isMenuOpen = openMenuTaskId === task.id;

                return ( // ui-audit-ignore-next-line mobile card: whole card opens the task, title is also a link
                  <div 
                    key={task.id}
                    data-state={isSelected ? "selected" : undefined}
                    className={cn(
                      "theme-card-structural relative cursor-pointer select-none space-y-3 p-4 transition-[border-color,box-shadow] hover:border-border-active hover:shadow-md",
                      isSelected && "border-primary ring-1 ring-primary"
                    )}
                    onClick={() => router.push(appendReturnTo(`/tasks/${task.id}`, currentBrowserUrl()))}
                  >
                    {/* Top Row: Checkbox, Code, Status & Priority Badges, 3-Dots Menu */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <div onClick={(e) => e.stopPropagation()}>
                          <input 
                            type="checkbox" 
                            checked={isSelected}
                            onChange={(e) => handleSelectTask(task.id, e.target.checked)}
                            className="rounded border-border text-theme-icon focus:ring-theme-btn-primary w-4 h-4 block"
                          />
                        </div>
                        <span className="shrink-0 font-mono text-[12px] font-medium text-accent-soft-text">
                          {task.code || `TSK-${task.id.substring(0,4).toUpperCase()}`}
                        </span>
                        {task.priority?.name && <PriorityIndicator priority={task.priority.name} className="text-[12.5px]" />}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0" onClick={(e) => e.stopPropagation()}>
                        <StatusBadge status={task.status?.name || "Open"} size="sm" />

                        {/* 3-Dots Action Popover */}
                        <div className="relative" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuTaskId(isMenuOpen ? null : task.id);
                            }}
                            aria-label={`Actions for ${task.title || "task"}`}
                            aria-expanded={isMenuOpen}
                            className="flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
                          >
                            <MoreVertical className="h-4 w-4" aria-hidden />
                          </button>
                          {isMenuOpen && (
                            <div className="absolute right-0 top-8 z-[var(--z-popover)] w-40 space-y-0.5 rounded-[10px] border border-border bg-elevated p-1 shadow-lg">
                              <Link
                                href={`/tasks/${task.id}?mode=view`}
                                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] text-foreground hover:bg-surface-hover"
                                onClick={() => setOpenMenuTaskId(null)}
                              >
                                <Eye className="h-3.5 w-3.5 text-muted" aria-hidden />
                                <span>View</span>
                              </Link>
                              {canUpdateRow(task) && (
                                <Link
                                  href={`/tasks/${task.id}`}
                                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] text-foreground hover:bg-surface-hover"
                                  onClick={() => setOpenMenuTaskId(null)}
                                >
                                  <Edit2 className="h-3.5 w-3.5 text-muted" aria-hidden />
                                  <span>Edit</span>
                                </Link>
                              )}
                              {canDeleteRow(task) && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    setOpenMenuTaskId(null);
                                    handleDeleteTask(e, task.id);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] text-danger-text hover:bg-danger-soft"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>Delete</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Title & Attachment */}
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <AppBadge size="sm" variant={task.parent_task_id ? "accent" : "neutral"}>
                          {task.parent_task_id ? "Subtask" : "Main task"}
                        </AppBadge>
                        {Number(task.active_escalations_count || 0) > 0 && (
                          <AppBadge size="sm" variant="danger">Escalated</AppBadge>
                        )}
                      </div>
                      <h3 className="line-clamp-2 text-[14px] font-semibold text-foreground">
                        {task.title || 'Untitled task'}
                      </h3>
                      {task.parent_task_id && (
                        <Link
                          href={appendReturnTo(`/tasks/${task.parent_task_id}`, currentBrowserUrl())}
                          onClick={(e) => e.stopPropagation()}
                          className="mt-1 inline-block text-[11.5px] font-medium text-accent-soft-text hover:underline"
                        >
                          ↳ Parent: {task.parent_task?.code ? `${task.parent_task.code} · ` : ""}{task.parent_task?.title || "Open parent task"}
                        </Link>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted">
                        <span className="max-w-[140px] truncate text-subtle">{wsName}</span>
                        {subName !== '—' && (
                          <>
                            <span>›</span>
                            <span className="truncate max-w-[120px]">{subName}</span>
                          </>
                        )}
                        {task.attachmentCount > 0 && (
                          <span className="inline-flex items-center gap-1 rounded bg-sunken px-1.5 text-subtle tabular" title={`${task.attachmentCount} attachment(s)`}>
                            <Paperclip className="h-3 w-3" aria-hidden /> {task.attachmentCount}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Progress Bar (if exists) */}
                    {task.custom_fields?.progress_percentage !== undefined && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[12px] text-muted">
                          <span>Progress</span>
                          <span>{task.custom_fields.progress_percentage}%</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-sunken">
                          <div className="h-full rounded-full bg-success" style={{ width: `${task.custom_fields.progress_percentage}%` }} />
                        </div>
                      </div>
                    )}

                    {/* Bottom row: assignee, department, due date */}
                    <div className="flex items-center justify-between gap-2 border-t border-border pt-2 text-[12.5px]">
                      <div className="flex min-w-0 items-center gap-2">
                        {(() => {
                          const a = Array.isArray(task.assignee) ? task.assignee[0] : task.assignee;
                          return <UserCell name={a?.full_name} photo={a?.profile_photo} />;
                        })()}
                        {task.department?.name && (
                          <span className="max-w-[110px] truncate rounded bg-sunken px-1.5 text-[12px] text-subtle">{task.department.name}</span>
                        )}
                      </div>
                      <DueDateCell value={task.end_date} done={isTaskCompleted(task)} extension={extractDateExtension(task)} className="shrink-0 text-right" />
                    </div>
                  </div>
                );
              })}
              {filtered.length > mobileVisibleCount && (
                <div className="flex justify-center pt-1">
                  <AppButton
                    variant="secondary"
                    size="sm"
                    onClick={() => setMobileVisibleCount((c) => c + 50)}
                  >
                    Show more ({filtered.length - mobileVisibleCount} remaining)
                  </AppButton>
                </div>
              )}
              </>
            )}
          </div>
        ) : (
          /* Desktop Table View (>=1024px) */
          <div className="space-y-3">
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <AppTableContainer>
                <AppTable className="w-full min-w-max border-separate border-spacing-0 table-fixed">
                  <AppTableHeader className="sticky top-0 z-[var(--z-sticky)] bg-sunken">
                    <AppTableRow>
                      <AppTableHead className="sticky left-0 top-0 z-[calc(var(--z-sticky)+2)] w-[40px] min-w-[40px] max-w-[40px] bg-sunken p-0 text-center">
                        <input 
                          type="checkbox" 
                          checked={filtered.length > 0 && selectedTaskIds.size === filtered.length}
                          ref={input => {
                            if (input) {
                              input.indeterminate = selectedTaskIds.size > 0 && selectedTaskIds.size < filtered.length;
                            }
                          }}
                          onChange={handleSelectAll}
                          aria-label="Select all tasks"
                          className="mx-auto block h-4 w-4"
                        />
                      </AppTableHead>
                      <SortableContext items={visibleColumns.map(c => c.field_id)} strategy={horizontalListSortingStrategy}>
                        {visibleColumns.map((col, index) => (
                          <DraggableTableHead 
                            key={col.field_id} 
                            col={col} 
                            isFirst={index === 0} 
                            filterValues={columnFilters[col.field_id || col.field_key] || []}
                            onFilterChange={(vals) => handleColumnFilterChange(col.field_id || col.field_key, vals)}
                            options={columnOptions[col.field_id || col.field_key]}
                          />
                        ))}
                      </SortableContext>
                    </AppTableRow>
                  </AppTableHeader>
                  <AppTableBody>
                  {pagedDesktopTasks.map((task) => {
                    return (
                      <AppTableRow
                        key={task.id}
                        data-state={selectedTaskIds.has(task.id) ? "selected" : undefined}
                        onClick={() => router.push(appendReturnTo(`/tasks/${task.id}`, currentBrowserUrl()))}
                        className="cursor-pointer"
                      >
                        <AppTableCell className="sticky left-0 z-[2] w-[40px] min-w-[40px] max-w-[40px] bg-surface p-0 text-center group-hover:bg-surface-hover group-data-[state=selected]:bg-selected" onClick={(e) => e.stopPropagation()}>
                          <input 
                            type="checkbox" 
                            checked={selectedTaskIds.has(task.id)}
                            onChange={(e) => handleSelectTask(task.id, e.target.checked)}
                            aria-label={`Select ${task.title || "task"}`}
                            className="mx-auto block h-4 w-4"
                          />
                        </AppTableCell>
                        {visibleColumns.map((col, index) => {
                          const renderCell = () => {
                            switch(col.field_key) {
                            case "code": return (
                              <AppTableCell className="whitespace-nowrap font-mono text-[12.5px] font-medium text-accent-soft-text">{task.code || `TSK-${task.id.substring(0,4).toUpperCase()}`}</AppTableCell>
                            );
                            case "title_description": return (
                              <AppTableCell className="text-left">
                                <div className="flex items-start gap-2 max-w-[340px] md:max-w-none">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <AppBadge size="sm" variant={task.parent_task_id ? "accent" : "neutral"}>
                                        {task.parent_task_id ? "Subtask" : "Main task"}
                                      </AppBadge>
                                      {Number(task.active_escalations_count || 0) > 0 && (
                                        <AppBadge size="sm" variant="danger">Escalated</AppBadge>
                                      )}
                                      {Number(task.pending_extensions_count || 0) > 0 && (
                                        <AppBadge size="sm" variant="warning">Ext. pending</AppBadge>
                                      )}
                                    </div>
                                    <div className="mt-0.5 whitespace-normal break-words text-[13.5px] font-medium leading-snug text-foreground" title={task.title || ''}>{task.title || '—'}</div>
                                    {task.parent_task_id && (
                                        <Link
                                          href={appendReturnTo(`/tasks/${task.parent_task_id}`, currentBrowserUrl())}
                                          onClick={(e) => e.stopPropagation()}
                                        className="mt-0.5 inline-block text-[11.5px] font-medium text-accent-soft-text hover:underline"
                                      >
                                        ↳ Parent: {task.parent_task?.code ? `${task.parent_task.code} · ` : ""}{task.parent_task?.title || "Open parent task"}
                                      </Link>
                                    )}
                                  </div>
                                  {task.attachmentCount > 0 && (
                                    <div className="flex shrink-0 items-center justify-center rounded px-1 py-0.5 text-muted" title={`${task.attachmentCount} attachment(s)`}>
                                      <Paperclip className="h-3.5 w-3.5" aria-label={`${task.attachmentCount} attachment(s)`} />
                                    </div>
                                  )}
                                </div>
                                {task.custom_fields?.progress_percentage !== undefined && (
                                  <div className="mt-1.5 flex items-center gap-2">
                                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-sunken">
                                      <div className="h-full rounded-full bg-success" style={{ width: `${task.custom_fields.progress_percentage}%` }}></div>
                                    </div>
                                    <span className="text-[11.5px] text-muted tabular">{task.custom_fields.progress_percentage}%</span>
                                  </div>
                                )}
                              </AppTableCell>
                            );
                            case "workspace": {
                              const wsName = task.workspace?.name || task.workspace?.code || '—';
                              const parts = wsName.split(' - ');
                              const mainWorkspace = parts[0];
                              return (
                                <AppTableCell className="px-3 text-subtle" title={mainWorkspace}>
                                  <div className="max-w-[160px] truncate">{mainWorkspace}</div>
                                </AppTableCell>
                              );
                            }
                            case "sub_workspace": {
                              const finalSubName = getSubWorkspaceName(task);
                              return (
                                <AppTableCell className="px-3 text-subtle" title={finalSubName}>
                                  <div className="max-w-[160px] truncate">{finalSubName}</div>
                                </AppTableCell>
                              );
                            }
                            case "department": return (
                              <AppTableCell className="whitespace-nowrap px-3">
                                <Popover.Root>
                                  <Popover.Trigger asChild disabled={!canUpdateRow(task)}>
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); }}
                                      disabled={!canUpdateRow(task)}
                                      aria-label={canUpdateRow(task) ? `Change department, currently ${task.department?.name || "none"}` : undefined}
                                      title={canUpdateRow(task) ? "Change department" : undefined}
                                      className="group/cell -mx-1.5 inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-left enabled:hover:bg-sunken disabled:cursor-default"
                                    >
                                      <span className={cn("truncate", task.department?.name ? "text-subtle" : "text-muted")}>{task.department?.name || '—'}</span>
                                      {canUpdateRow(task) && <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted opacity-0 transition-opacity group-hover/cell:opacity-100 group-focus-visible/cell:opacity-100" aria-hidden />}
                                    </button>
                                  </Popover.Trigger>
                                  {canUpdateRow(task) && (
                                    <Popover.Portal>
                                      <Popover.Content align="start" sideOffset={4} className="z-[var(--z-popover)] flex w-56 flex-col gap-1 rounded-[10px] border border-border bg-elevated p-1.5 text-foreground shadow-lg outline-none" onClick={(e) => e.stopPropagation()}>
                                        <div className="theme-label mb-0.5 border-b border-border px-2 pb-1.5 pt-1">Change department</div>
                                        <div className="max-h-60 overflow-y-auto pr-1">
                                          {departments.map(d => (
                                            <AppButton 
                                              key={d.id}
                                              variant="ghost"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                if (d.id === task.department_id) return;
                                                setInlineTask(task);
                                                setInlineNewDepartment(d.id);
                                                setInlineRemark("");
                                                setDepartmentModalOpen(true);
                                              }}
                                              className={cn("flex h-auto w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[13px]", d.id === task.department_id ? "bg-accent-soft font-semibold text-accent-soft-text" : "text-foreground hover:bg-surface-hover")}
                                            >
                                              <span className="truncate">{d.name}</span>
                                              {d.id === task.department_id && <CheckCircle2 className="h-3.5 w-3.5" aria-label="Current" />}
                                            </AppButton>
                                          ))}
                                        </div>
                                      </Popover.Content>
                                    </Popover.Portal>
                                  )}
                                </Popover.Root>
                              </AppTableCell>
                            );
                            case "priority": return (
                              <AppTableCell className="overflow-hidden px-3">
                                <Popover.Root>
                                  <Popover.Trigger asChild disabled={!canUpdateRow(task)}>
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); }}
                                      disabled={!canUpdateRow(task)}
                                      aria-label={canUpdateRow(task) ? `Change priority, currently ${task.priority?.name || "none"}` : undefined}
                                      title={canUpdateRow(task) ? "Change priority" : undefined}
                                      className="group/cell -mx-1.5 inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-left enabled:hover:bg-sunken disabled:cursor-default"
                                    >
                                      <PriorityIndicator priority={task.priority?.name} color={task.priority?.priority_color} />
                                      {canUpdateRow(task) && masterPriorities.length > 0 && <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted opacity-0 transition-opacity group-hover/cell:opacity-100 group-focus-visible/cell:opacity-100" aria-hidden />}
                                    </button>
                                  </Popover.Trigger>
                                  {canUpdateRow(task) && masterPriorities.length > 0 && (
                                    <Popover.Portal>
                                      <Popover.Content align="start" sideOffset={4} className="z-[var(--z-popover)] flex w-52 flex-col gap-1 rounded-[10px] border border-border bg-elevated p-1.5 text-foreground shadow-lg outline-none" onClick={(e) => e.stopPropagation()}>
                                        <div className="theme-label mb-0.5 border-b border-border px-2 pb-1.5 pt-1">Change priority</div>
                                        <div className="max-h-60 overflow-y-auto pr-1">
                                          {masterPriorities.map((p: any) => {
                                            const pName = p.name || p.priority_name;
                                            const isCurr = p.id === task.priority_id;
                                            return (
                                              <AppButton
                                                key={p.id}
                                                variant="ghost"
                                                onClick={async (e) => {
                                                  e.stopPropagation();
                                                  if (isCurr) return;
                                                  try {
                                                    const res = await updateTask(task.id, { priority_id: p.id });
                                                    if (res?.error) {
                                                      toast.error(res.error);
                                                      return;
                                                    }
                                                    setTasks((prev) =>
                                                      prev.map((t) =>
                                                        t.id === task.id
                                                          ? { ...t, priority_id: p.id, priority: { id: p.id, name: pName, code: p.code, priority_color: p.priority_color } }
                                                          : t
                                                      )
                                                    );
                                                    triggerToast("Priority updated");
                                                  } catch (err: any) {
                                                    toast.error(err?.message || "Failed to update priority");
                                                  }
                                                }}
                                                className={cn("flex h-auto w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[13px]", isCurr ? "bg-accent-soft font-semibold text-accent-soft-text" : "text-foreground hover:bg-surface-hover")}
                                              >
                                                <PriorityIndicator priority={pName} color={p.priority_color} />
                                                {isCurr && <CheckCircle2 className="h-3.5 w-3.5" aria-label="Current" />}
                                              </AppButton>
                                            );
                                          })}
                                        </div>
                                      </Popover.Content>
                                    </Popover.Portal>
                                  )}
                                </Popover.Root>
                              </AppTableCell>
                            );
                            case "due_date": return (
                              <AppTableCell className="overflow-visible px-3"><DueDateCell value={task.end_date} done={isTaskCompleted(task)} extension={extractDateExtension(task)} /></AppTableCell>
                            );
                            case "status": return (
                              <AppTableCell className="px-3">
                                <div className="flex min-w-0 items-center">
                                  <Popover.Root>
                                    <Popover.Trigger asChild disabled={!canUpdateRow(task)}>
                                      <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); }}
                                        disabled={!canUpdateRow(task)}
                                        aria-label={canUpdateRow(task) ? `Change status, currently ${task.status?.name || "none"}` : undefined}
                                        title={canUpdateRow(task) ? "Change status" : undefined}
                                        className="group/cell -mx-1 inline-flex max-w-full items-center gap-1 rounded-md px-1 py-0.5 enabled:hover:bg-sunken disabled:cursor-default"
                                      >
                                        <StatusBadge status={task.status?.name || null} className="max-w-full truncate" />
                                        {canUpdateRow(task) && <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted opacity-0 transition-opacity group-hover/cell:opacity-100 group-focus-visible/cell:opacity-100" aria-hidden />}
                                      </button>
                                    </Popover.Trigger>
                                  {canUpdateRow(task) && (
                                    <Popover.Portal>
                                      <Popover.Content align="start" sideOffset={4} className="z-[var(--z-popover)] flex w-56 flex-col gap-1 rounded-[10px] border border-border bg-elevated p-1.5 text-foreground shadow-lg outline-none" onClick={(e) => e.stopPropagation()}>
                                        <div className="mb-0.5 flex items-center justify-between border-b border-border px-2 pb-1.5 pt-1">
                                          <span className="theme-label">Change status</span>
                                          <Link href={`/tasks/${task.id}`} className="text-[12px] font-medium text-accent-soft-text hover:underline">Open task</Link>
                                        </div>
                                        <div className="max-h-60 overflow-y-auto pr-1">
                                          {masterStatuses.map(s => (
                                            <AppButton 
                                              variant="ghost" 
                                              key={s.id}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                if (s.id === task.status_id) return;
                                                setInlineTask(task);
                                                setInlineNewStatus(s.id);
                                                setInlineRemark("");
                                                setStatusModalOpen(true);
                                              }}
                                              className={cn("flex h-auto w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[13px]", s.id === task.status_id ? "bg-accent-soft font-semibold text-accent-soft-text" : "text-foreground hover:bg-surface-hover")}
                                            >
                                              <StatusBadge status={s.name} size="sm" />
                                              {s.id === task.status_id && <CheckCircle2 className="h-3.5 w-3.5" aria-label="Current" />}
                                            </AppButton>
                                          ))}
                                        </div>
                                      </Popover.Content>
                                    </Popover.Portal>
                                  )}
                                </Popover.Root>
                              </div>
                            </AppTableCell>
                          );
                          case "assignee": return (
                            <AppTableCell className="px-3">
                              {(() => {
                                const a = Array.isArray(task.assignee) ? task.assignee[0] : task.assignee;
                                return (
                                  <UserCell
                                    name={a?.full_name}
                                    photo={a?.profile_photo}
                                    subtitle={a?.is_active === false ? "Inactive user" : undefined}
                                    emptyLabel={(task.executors?.length || 0) > 0 ? "Unassigned (No owner)" : "Unassigned"}
                                  />
                                );
                              })()}
                            </AppTableCell>
                          );
                          case "creator_name": return (
                            <AppTableCell className="px-3"><UserCell name={task.creator?.full_name} emptyLabel="—" /></AppTableCell>
                          );
                          case "start_date": return (
                            <AppTableCell className="whitespace-nowrap px-3"><DateCell value={task.start_date} /></AppTableCell>
                          );
                          case "duration": {
                            let text = "—";
                            if (task.start_date && task.end_date) {
                              const diff = Math.ceil((new Date(task.end_date).getTime() - new Date(task.start_date).getTime()) / (1000 * 60 * 60 * 24));
                              text = `${diff} ${diff === 1 ? "day" : "days"}`;
                            }
                            return <AppTableCell className="px-3 text-subtle tabular">{text}</AppTableCell>;
                          }
                          case "progress": return (
                            <AppTableCell className="w-[120px]">
                              {task.progress_percentage !== undefined ? (
                                <div className="flex items-center gap-2">
                                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-sunken">
                                    <div className="h-full rounded-full bg-success" style={{ width: `${task.progress_percentage}%` }}></div>
                                  </div>
                                  <span className="w-8 text-right text-[11.5px] text-muted tabular">{task.progress_percentage}%</span>
                                </div>
                              ) : "—"}
                            </AppTableCell>
                          );
                          case "executors": return (
                            <AppTableCell className="px-3">
                              <UserStack users={(task.executors || []).map((u: any) => ({ name: u.full_name || u.name, photo: u.profile_photo }))} />
                            </AppTableCell>
                          );
                          case "reviewers":
                          case "watchers": return (
                            <AppTableCell className="px-3">
                              <UserStack users={(task.watchers || task.reviewers || task.task_watchers || []).map((u: any) => ({ name: u.full_name || u.name, photo: u.profile_photo }))} />
                            </AppTableCell>
                          );
                          case "attachments": return (
                            <AppTableCell className="px-3">
                              {task.attachmentCount > 0 ? (
                                <div className="inline-flex items-center gap-1.5 text-[12.5px] text-subtle tabular">
                                  <Paperclip className="h-3.5 w-3.5 text-muted" aria-hidden />
                                  {task.attachmentCount}
                                </div>
                              ) : <span className="text-muted text-xs">—</span>}
                            </AppTableCell>
                          );
                          case "comments": return (
                            <AppTableCell className="px-3">
                              {task.commentCount > 0 ? (
                                <div className="inline-flex items-center gap-1.5 text-[12.5px] text-subtle tabular">
                                  <MessageSquare className="h-3.5 w-3.5 text-muted" aria-hidden />
                                  {task.commentCount}
                                </div>
                              ) : <span className="text-muted text-xs">—</span>}
                            </AppTableCell>
                          );
                          case "external_link": return (
                            <AppTableCell >
                              {task.custom_fields?.link_url ? (
                                <a href={getSafeExternalUrl(task.custom_fields.link_url)} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-[200px] items-center gap-1 truncate text-accent-soft-text hover:underline" onClick={(e) => e.stopPropagation()}>
                                  <ExternalLink className="h-3 w-3 flex-shrink-0" />
                                  <span className="truncate">{task.custom_fields.link_url}</span>
                                </a>
                              ) : <span className="text-muted">—</span>}
                            </AppTableCell>
                          );
                          case "created_at": return (
                            <AppTableCell className="whitespace-nowrap px-3"><DateCell value={task.created_at} /></AppTableCell>
                          );
                          case "updated_at": return (
                            <AppTableCell className="whitespace-nowrap px-3"><DateCell value={task.updated_at} /></AppTableCell>
                          );
                          case "actions": return (
                            <AppTableCell className="px-2">
                              <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
                                <Link
                                  href={`/tasks/${task.id}?mode=view`}
                                  className={ROW_ICON_BTN}
                                  title="View"
                                  aria-label={`View ${task.title || "task"}`}
                                >
                                  <Eye className="h-4 w-4" aria-hidden />
                                </Link>
                                {canUpdateRow(task) && (
                                  <Link
                                    href={`/tasks/${task.id}`}
                                    className={ROW_ICON_BTN}
                                    title="Edit"
                                    aria-label={`Edit ${task.title || "task"}`}
                                  >
                                    <Edit2 className="h-4 w-4" aria-hidden />
                                  </Link>
                                )}
                                {canDeleteRow(task) && (
                                  <button
                                    type="button"
                                    onClick={(e) => handleDeleteTask(e, task.id)}
                                    disabled={deleteLoadingId === task.id}
                                    className={cn(ROW_ICON_BTN, "hover:bg-danger-soft hover:text-danger-text disabled:opacity-50")}
                                    title="Delete"
                                    aria-label={`Delete ${task.title || "task"}`}
                                  >
                                    {deleteLoadingId === task.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Trash2 className="h-4 w-4" aria-hidden />}
                                  </button>
                                )}
                              </div>
                            </AppTableCell>
                          );
                          default: {
                            let val = undefined;
                            if (col.field_key === "watchers") {
                              val = (task.watchers || task.reviewers || task.task_watchers || []).map((u: any) => u.full_name || u.name).filter(Boolean).join(", ");
                            } else if (col.field_key === "executors") {
                              val = (task.executors || []).map((u: any) => u.full_name || u.name).filter(Boolean).join(", ");
                            } else if (task.custom_fields && task.custom_fields[col.field_key] !== undefined) {
                              val = task.custom_fields[col.field_key];
                            } else if (task[col.field_key] !== undefined) {
                              val = task[col.field_key];
                            }
                            
                            if (val === undefined || val === null || val === "") val = "—";
                            else if (col.data_type === "boolean") val = val ? "Yes" : "No";
                            else if (col.data_type === "date") val = formatDate(val);
                            else if (Array.isArray(val)) {
                              val = val.map((v: any) => typeof v === "object" ? (v?.full_name || v?.name || v?.label || JSON.stringify(v)) : String(v)).join(", ");
                            }
                            else if (typeof val === "object") {
                              val = val.full_name || val.name || val.label || JSON.stringify(val);
                            }
                            
                            return (
                              <AppTableCell className="px-3 text-subtle">
                                <div className="max-w-[200px] truncate" title={String(val)}>
                                  {col.data_type === "link" && val !== "—" ? (
                                    <a href={getSafeExternalUrl(val)} target="_blank" rel="noreferrer" className="text-accent-soft-text hover:underline" onClick={(e) => e.stopPropagation()}>{val}</a>
                                  ) : col.data_type === "badge" && val !== "—" ? (
                                    <AppBadge variant="neutral">{val}</AppBadge>
                                  ) : (
                                    String(val)
                                  )}
                                </div>
                              </AppTableCell>
                            );
                          }
                        }
                        };
                        const cellNode = renderCell() as React.ReactElement<any>;
                        const isFirst = index === 0;
                        const isActions = col.field_key === "actions";
                        return React.cloneElement(cellNode, {
                          key: col.field_id,
                          className: cn(
                            cellNode.props.className, 
                            isFirst ? "sticky left-[40px] z-[2] bg-surface group-hover:bg-surface-hover group-data-[state=selected]:bg-selected" : "",
                            isActions ? "sticky right-0 z-[2] bg-surface shadow-[inset_1px_0_0_var(--border-subtle)] group-hover:bg-surface-hover group-data-[state=selected]:bg-selected" : ""
                          ),
                        });
                      })}
                    </AppTableRow>
                  );
                })}
              </AppTableBody>
            </AppTable>
          </AppTableContainer>
        </DndContext>
        {filtered.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted">
            <div className="flex flex-wrap items-center gap-2">
              <span className="tabular-nums">
                Showing {(safeDesktopPage - 1) * desktopPageSize + 1}–{Math.min(safeDesktopPage * desktopPageSize, filtered.length)} of {filtered.length} tasks
              </span>
              <label className="inline-flex items-center gap-1.5">
                Rows:
                <select
                  value={desktopPageSize}
                  onChange={(e) => {
                    setDesktopPageSize(Number(e.target.value));
                    setDesktopPage(1);
                  }}
                  className="h-7 rounded border border-border bg-surface px-1.5 text-xs text-foreground"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={200}>200</option>
                </select>
              </label>
            </div>
            {totalDesktopPages > 1 && (
              <div className="flex items-center gap-2">
                <AppButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={safeDesktopPage <= 1}
                  onClick={() => setDesktopPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </AppButton>
                <span className="font-medium text-foreground tabular-nums">
                  Page {safeDesktopPage} / {totalDesktopPages}
                </span>
                <AppButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={safeDesktopPage >= totalDesktopPages}
                  onClick={() => setDesktopPage((p) => Math.min(totalDesktopPages, p + 1))}
                >
                  Next
                </AppButton>
              </div>
            )}
          </div>
        )}
      </div>
        )
  ) : viewMode === "board" ? (
    <div className="h-[calc(100vh-200px)]">
      <TaskBoardView 
        tasks={filtered} 
        statuses={masterStatuses} 
        canUpdateTask={canUpdateRow}
        onStatusChange={async (taskId, newStatusId) => {
          const t = filtered.find(x => x.id === taskId) || tasks.find(x => x.id === taskId);
          if (!t) return;
          if (!canUpdateRow(t)) {
            toast.error("You aren't allowed to update this task.");
            return;
          }
          setInlineTask(t);
          setInlineNewStatus(newStatusId);
          setInlineRemark("");
          setStatusModalOpen(true);
        }}
        onTaskClick={(task) => {
          setSelectedTask(task);
        }}
      />
    </div>
  ) : (
    <div className="h-[calc(100vh-200px)]">
      <TaskTimelineView 
        tasks={filtered}
        onTaskClick={(task) => {
          setSelectedTask(task);
        }}
      />
    </div>
  )}

        {filtered.length === 0 && !loading && viewMode !== "list" && (
          <EmptyState kind="no-results" title="No tasks match these filters" description="Clear filters or switch the scope to Entire organisation." />
        )}
        

      {/* Side Drawer Component */}
      {selectedTask && (
        <>
          {/* ui-audit-ignore-next-line backdrop: click-outside closes the drawer; Close button is the keyboard path */}
          <div className="fixed inset-0 z-[var(--z-overlay)] bg-[var(--overlay)]" onClick={() => setSelectedTask(null)} aria-hidden />
          <div role="dialog" aria-modal="true" aria-label={selectedTask.title || "Task"} className="fixed inset-y-0 right-0 z-[var(--z-modal)] flex w-full flex-col border-l border-border bg-elevated text-foreground shadow-lg md:w-[460px]">
            <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <div className="font-mono text-[12px] font-medium text-accent-soft-text">{selectedTask.code}</div>
                <h2 className="mt-0.5 truncate text-[16px] font-semibold text-heading">{selectedTask.title}</h2>
                <div className="mt-0.5 text-[12.5px] text-muted">{selectedTask.workspace?.name}</div>
              </div>
              <AppButton variant="ghost" size="icon" onClick={() => setSelectedTask(null)} className="shrink-0" aria-label="Close"><X className="h-4 w-4" aria-hidden /></AppButton>
            </div>
            
            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              <div className="space-y-2">
                <h4 className="theme-label">Description</h4>
                <div className="rounded-lg border border-primary/25 border-l-4 border-l-primary bg-accent-soft/40 p-3.5 text-[15px] font-medium text-foreground leading-relaxed">
                  <SafeHtml html={selectedTask.description || 'No description added.'} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="flex flex-col rounded-md border border-border bg-surface p-3">
                  <span className="mb-1 text-[12.5px] text-muted">Priority</span>
                  <PriorityIndicator priority={selectedTask.priority?.name} />
                </div>
                <div className="flex flex-col rounded-md border border-border bg-surface p-3">
                  <span className="mb-1 text-[12.5px] text-muted">Department</span>
                  <div className="truncate text-[13.5px] text-foreground">{selectedTask.department?.name || '—'}</div>
                </div>
                <div className="flex flex-col rounded-md border border-border bg-surface p-3">
                  <span className="mb-1 text-[12.5px] text-muted">Status</span>
                  <div><StatusBadge status={selectedTask.status?.name || null} /></div>
                </div>
                <div className="flex flex-col rounded-md border border-border bg-surface p-3">
                  <span className="mb-1 text-[12.5px] text-muted">Due</span>
                  <DueDateCell value={selectedTask.end_date} done={isTaskCompleted(selectedTask)} extension={extractDateExtension(selectedTask)} />
                </div>
              </div>
              
              {/* Checklists and Custom Fields */}
              {selectedTask.custom_fields && Object.keys(selectedTask.custom_fields).length > 0 && (
                <div className="space-y-3 border-t border-border pt-4">
                  <h4 className="theme-label mb-2">Checklist and details</h4>
                  
                  {selectedTask.custom_fields.checklist && Array.isArray(selectedTask.custom_fields.checklist) && (
                    <div className="space-y-2 mb-4">
                      {selectedTask.custom_fields.checklist.map((item: any, idx: number) => (
                        <div key={idx} className="flex items-start gap-2 rounded-md border border-border bg-surface p-2">
                          <input type="checkbox" checked={item.completed} readOnly aria-label={item.title} className="mt-0.5 h-4 w-4 shrink-0" />
                          <span className={`text-[13px] ${item.completed ? 'line-through text-muted' : 'text-foreground '}`}>{item.title}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid gap-3">
                    {Object.entries(selectedTask.custom_fields).filter(([k]) => k !== 'checklist' && k !== 'progress_percentage').map(([key, value]) => (
                      <div key={key} className="flex flex-col gap-1">
                        <span className="text-[12.5px] text-muted">{(() => { const t = key.replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); })()}</span>
                        <div className="text-[13px] text-foreground ">
                          {typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 border-t border-border px-5 py-3">
              <Link href={`/tasks/${selectedTask.id}`} className="w-full flex-1">
                <AppButton variant="primary" className="w-full">Open task</AppButton>
              </Link>
            </div>
          </div>
        </>
      )}
    </div>

      {/* Floating Action Bar for Bulk Actions */}
      {selectedTaskIds.size > 0 && (
        <div role="region" aria-label="Bulk actions" className="fixed bottom-[calc(80px+env(safe-area-inset-bottom))] left-1/2 z-[var(--z-toast)] flex -translate-x-1/2 items-center gap-4 rounded-[10px] border border-border bg-elevated px-4 py-2.5 shadow-lg md:bottom-6">
          <div className="flex items-center gap-2 text-[13.5px]">
            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-accent-soft px-1.5 text-[12px] font-semibold text-accent-soft-text tabular">
              {selectedTaskIds.size}
            </span>
            <span className="text-subtle">selected</span>
          </div>
          <div className="h-6 w-px bg-border" aria-hidden></div>
          <div className="flex items-center gap-2">
            {canUpdate && (
              <AppButton variant="secondary" size="sm" onClick={() => setBulkStatusModalOpen(true)}>Update</AppButton>
            )}
            {canDelete && (
              <AppButton variant="secondary" size="sm" onClick={handleBulkDelete} className="text-danger-text hover:bg-danger-soft">Delete</AppButton>
            )}
            <AppButton variant="ghost" size="sm" onClick={() => setSelectedTaskIds(new Set())}>Clear selection</AppButton>
          </div>
        </div>
      )}

      {/* Bulk Status Update Modal */}
      <Dialog open={bulkStatusModalOpen} onOpenChange={setBulkStatusModalOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>Update {selectedTaskIds.size} tasks</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="text-[13px] text-muted">Only the fields you change are updated.</div>
            
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <label className="text-[13px] font-medium text-subtle">Current status</label>
                <select
                  value={bulkOldStatus}
                  onChange={(e) => setBulkOldStatus(e.target.value)}
                  className="h-9 w-full px-3 text-[13.5px]"
                >
                  <option value="">Any status</option>
                  {(inlineStatuses.length > 0 ? inlineStatuses : masterStatuses).map((st) => (
                    <option key={st.id} value={st.id}>{st.name}</option>
                  ))}
                </select>
              </div>

              <div className="grid gap-2">
                <label className="text-[13px] font-medium text-subtle">New status</label>
                <select
                  value={bulkNewStatus}
                  onChange={(e) => setBulkNewStatus(e.target.value)}
                  className="h-9 w-full px-3 text-[13.5px]"
                >
                  <option value="">Leave unchanged</option>
                  {(inlineStatuses.length > 0 ? inlineStatuses : masterStatuses).map((st) => (
                    <option key={st.id} value={st.id}>{st.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <label className="text-[13px] font-medium text-subtle">Current department</label>
                <select
                  value={bulkOldDepartment}
                  onChange={(e) => setBulkOldDepartment(e.target.value)}
                  className="h-9 w-full px-3 text-[13.5px]"
                >
                  <option value="">Any department</option>
                  {departments.map((dep) => (
                    <option key={dep.id} value={dep.id}>{dep.name}</option>
                  ))}
                </select>
              </div>

              <div className="grid gap-2">
                <label className="text-[13px] font-medium text-subtle">New department</label>
                <select
                  value={bulkNewDepartment}
                  onChange={(e) => setBulkNewDepartment(e.target.value)}
                  className="h-9 w-full px-3 text-[13.5px]"
                >
                  <option value="">Leave unchanged</option>
                  {departments.map((dep) => (
                    <option key={dep.id} value={dep.id}>{dep.name}</option>
                  ))}
                </select>
              </div>
            </div>
            
            <div className="grid gap-2">
              <label className="text-[13px] font-medium text-subtle">Remark (optional)</label>
              <textarea
                value={bulkRemark}
                onChange={(e) => setBulkRemark(e.target.value)}
                placeholder="Why are you updating these tasks?"
                className="min-h-[88px] w-full resize-y px-3 py-2 text-[13.5px]"
              />
            </div>
            <div className="rounded-md border border-warning-border bg-warning-soft px-3 py-2 text-[12.5px] text-warning-text">Tasks you don't own are skipped unless you're a Super Admin.</div>
          </div>
          <DialogFooter>
            <AppButton variant="ghost" onClick={() => setBulkStatusModalOpen(false)}>Cancel</AppButton>
            <AppButton 
              variant="primary" 
              onClick={handleBulkStatusSave}
              disabled={inlineLoading || (!bulkNewStatus && !bulkNewDepartment)}
            >
              {inlineLoading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              Update tasks
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Inline Status Update Modal */}
      <Dialog open={statusModalOpen} onOpenChange={setStatusModalOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>Change status</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="text-[13.5px] text-foreground"><span className="text-muted">Task:</span> {inlineTask?.title || '—'}</div>
            
            {canChangeFields ? (
              <div className="grid gap-2">
                <label className="text-[13px] font-medium text-subtle">
                  New status <span className="text-danger-text" aria-hidden>*</span>
                </label>
                <select
                  value={inlineNewStatus}
                  onChange={(e) => setInlineNewStatus(e.target.value)}
                  className="h-9 w-full px-3 text-[13.5px]"
                >
                  <option value="" disabled>Select a status</option>
                  {(inlineStatuses.length > 0 ? inlineStatuses : masterStatuses).map((st) => (
                    <option key={st.id} value={st.id}>{st.name}</option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="rounded-md border border-warning-border bg-warning-soft px-3 py-2 text-[12.5px] text-warning-text">
                You're not the assignee of this task, so you can only add a remark.
              </div>
            )}
            
            <div className="grid gap-2">
              <label className="text-[13px] font-medium text-subtle">Remark <span className="font-normal text-muted">(optional)</span></label>
              <textarea
                value={inlineRemark}
                onChange={(e) => setInlineRemark(e.target.value)}
                placeholder="Why are you updating this task?"
                className="min-h-[88px] w-full resize-y px-3 py-2 text-[13.5px]"
              />
            </div>
          </div>
          <DialogFooter>
            <AppButton variant="ghost" onClick={() => setStatusModalOpen(false)}>Cancel</AppButton>
            <AppButton 
              variant="primary" 
              onClick={handleStatusSave}
              disabled={inlineLoading || (canChangeFields ? !inlineNewStatus : !inlineRemark.trim())}
            >
              {inlineLoading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              {canChangeFields ? "Change status" : "Add remark"}
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Inline Department Update Modal */}
      <Dialog open={departmentModalOpen} onOpenChange={setDepartmentModalOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>Change department</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="text-[13.5px] text-foreground"><span className="text-muted">Task:</span> {inlineTask?.title || '—'}</div>
            
            {canChangeFields ? (
              <div className="grid gap-2">
                <label className="text-[13px] font-medium text-subtle">New department</label>
                <select
                  value={inlineNewDepartment}
                  onChange={(e) => setInlineNewDepartment(e.target.value)}
                  className="h-9 w-full px-3 text-[13.5px]"
                >
                  <option value="">No department</option>
                  {departments.map((dep) => (
                    <option key={dep.id} value={dep.id}>{dep.name}</option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="rounded-md border border-warning-border bg-warning-soft px-3 py-2 text-[12.5px] text-warning-text">
                You're not the assignee of this task, so you can only add a remark.
              </div>
            )}
            
            <div className="grid gap-2">
              <label className="text-[13px] font-medium text-subtle">Remark <span className="font-normal text-muted">(optional)</span></label>
              <textarea
                value={inlineRemark}
                onChange={(e) => setInlineRemark(e.target.value)}
                placeholder="Why are you updating this task?"
                className="min-h-[88px] w-full resize-y px-3 py-2 text-[13.5px]"
              />
            </div>
          </div>
          <DialogFooter>
            <AppButton variant="ghost" onClick={() => setDepartmentModalOpen(false)}>Cancel</AppButton>
            <AppButton 
              variant="primary" 
              onClick={handleDepartmentSave}
              disabled={inlineLoading || (!inlineRemark.trim() && inlineNewDepartment === inlineTask?.department_id)}
            >
              {inlineLoading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              {canChangeFields && inlineNewDepartment !== inlineTask?.department_id ? "Change department" : "Add remark"}
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showWorkspaceSelector} onOpenChange={setShowWorkspaceSelector}>
        <DialogContent className="overflow-hidden p-0 sm:max-w-md">
          <DialogHeader className="border-b border-border px-6 py-4">
            <DialogTitle>Where should the task go?</DialogTitle>
          </DialogHeader>
          <div className="p-6 space-y-4">
            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-subtle">Workspace <span className="text-danger-text" aria-hidden>*</span></label>
              <select
                value={creationWorkspaceId}
                onChange={(e) => {
                  setCreationWorkspaceId(e.target.value);
                  setCreationSubWorkspaceId("");
                }}
                className="h-9 w-full px-3 text-[13.5px]"
              >
                <option value="">Select a workspace</option>
                {allWorkspaces.filter(w => !w.parent_workspace_id).map(w => (
                  <option key={w.id} value={w.id}>{w.workspace_name || w.name}</option>
                ))}
              </select>
            </div>
            
            {creationWorkspaceId && (
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-subtle">Sub-workspace (optional)</label>
                <select
                  value={creationSubWorkspaceId}
                  onChange={(e) => setCreationSubWorkspaceId(e.target.value)}
                  className="h-9 w-full px-3 text-[13.5px]"
                >
                  <option value="">None</option>
                  {wsTree.buildSubWorkspaceTreeOptions([creationWorkspaceId]).map(sw => (
                    <option key={sw.id} value={sw.id}>{sw.label}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <DialogFooter className="border-t border-border px-6 py-3">
            <AppButton variant="ghost" onClick={() => setShowWorkspaceSelector(false)}>Cancel</AppButton>
            <AppButton 
              variant="primary" 
              disabled={!creationWorkspaceId} 
              onClick={() => {
                setShowWorkspaceSelector(false);
                setIsCreatingTask(true);
              }}
            >
              Continue
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        tone="danger"
        title={`Delete “${pendingDelete?.title ?? ""}”?`}
        description="The task, its checklist and remarks are removed. This can't be undone from here."
        confirmLabel="Delete task"
        onConfirm={async () => { if (pendingDelete) await performDeleteTask(pendingDelete.id); }}
      />
      <ConfirmDialog
        open={confirmBulkDelete}
        onClose={() => setConfirmBulkDelete(false)}
        tone="danger"
        title={`Delete ${selectedTaskIds.size} ${selectedTaskIds.size === 1 ? "task" : "tasks"}?`}
        description="Selected tasks, their checklists and remarks are removed. This can't be undone from here."
        confirmLabel={`Delete ${selectedTaskIds.size === 1 ? "task" : "tasks"}`}
        onConfirm={performBulkDelete}
      />

      {showRecurringModal && (
        <Dialog open={showRecurringModal} onOpenChange={setShowRecurringModal}>
          <DialogContent className="max-w-3xl max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden">
            <DialogHeader>
              <DialogTitle>Recurring task schedules</DialogTitle>
            </DialogHeader>

            <div className="flex-1 overflow-y-auto py-2 space-y-2.5">
              {loadingRecurringRules ? (
                <div className="flex items-center justify-center py-10 text-xs text-muted gap-2">
                  <ChandakLoader size="sm" subtitle="Loading recurring schedules…" />
                </div>
              ) : recurringRules.length === 0 ? (
                <p className="py-10 text-center text-xs text-muted">
                  No recurring task or sub-task schedules yet.
                </p>
              ) : (
                recurringRules.map((rule) => {
                  const freqLabel =
                    RECURRENCE_PERIOD_LABELS[rule.frequency as RecurrenceFrequency] || rule.frequency;
                  const statusLabel = rule.is_active
                    ? "Active"
                    : rule.stopped_at
                      ? "Stopped"
                      : "Completed";
                  return (
                    <div
                      key={rule.id}
                      className="rounded-lg border border-border bg-elevated/35 p-3 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-foreground break-words">
                              {rule.subject}
                            </span>
                            <AppBadge size="sm" variant={rule.parent_task_id ? "neutral" : "accent"}>
                              {rule.parent_task_id ? "Sub-task" : "Task"}
                            </AppBadge>
                            <AppBadge size="sm" variant="info">
                              {freqLabel}
                            </AppBadge>
                            <AppBadge
                              size="sm"
                              variant={
                                rule.is_active ? "success" : rule.stopped_at ? "warning" : "neutral"
                              }
                            >
                              {statusLabel}
                            </AppBadge>
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-subtle">
                            <span>{rule.workspace_name}</span>
                            {rule.parent_task_subject && (
                              <span>Parent: {rule.parent_task_subject}</span>
                            )}
                            {rule.assigned_to_name && (
                              <span>Assignee: {rule.assigned_to_name}</span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {rule.source_task_id && (
                            <Link
                              href={`/tasks/${rule.source_task_id}`}
                              onClick={() => setShowRecurringModal(false)}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground hover:bg-surface-hover"
                            >
                              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                              Open task
                            </Link>
                          )}
                          {rule.is_active && rule.canStop && (
                            <AppButton
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={stoppingRuleId === rule.id}
                              onClick={async () => {
                                setStoppingRuleId(rule.id);
                                try {
                                  const res = await stopTaskRecurrence(rule.id);
                                  if (res?.error) {
                                    toast.error(res.error);
                                    return;
                                  }
                                  toast.success("Recurring schedule stopped");
                                  await loadRecurringRules();
                                } finally {
                                  setStoppingRuleId(null);
                                }
                              }}
                            >
                              {stoppingRuleId === rule.id ? "Stopping…" : "Stop"}
                            </AppButton>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border/50 pt-1.5 text-[11px] text-muted tabular-nums">
                        <span>
                          Window: {formatRecurrenceDateDisplay(rule.start_date)} –{" "}
                          {formatRecurrenceDateDisplay(rule.end_date)}
                        </span>
                        {rule.is_active && rule.next_run_date && (
                          <span className="text-foreground font-medium">
                            Next run: {formatRecurrenceDateDisplay(rule.next_run_date)}
                          </span>
                        )}
                        <span>Created: {rule.occurrences_created}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <DialogFooter className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
              <AppButton
                type="button"
                size="sm"
                variant="ghost"
                disabled={loadingRecurringRules}
                onClick={loadRecurringRules}
                leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${loadingRecurringRules ? "animate-spin" : ""}`} />}
              >
                Refresh
              </AppButton>
              <AppButton
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setShowRecurringModal(false)}
              >
                Close
              </AppButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {isCreatingTask && (
        <TaskCreationWizard 
          workspaceId={creationSubWorkspaceId || creationWorkspaceId || ""} 
          onClose={() => setIsCreatingTask(false)}
          onSuccess={async (data) => {
            try {
              const res = await createTask({ ...data, workspace_id: creationSubWorkspaceId || creationWorkspaceId });
              if (res && (res as any).error) {
                toast.error((res as any).error);
                return;
              }
              setIsCreatingTask(false);
              if ((res as any)?.scheduledOnly) {
                toast.success((res as any).message || "Recurring task scheduled");
                return;
              }
              toast.success("Task created successfully");
              // Force refresh of tasks after creating
              fetchTasksData(selectedWorkspaceId);
            } catch (e: any) {
              console.error("[TaskListViewClient] Error creating task:", e);
              if (e.message && e.message.includes("was not found on the server")) {
                 window.dispatchEvent(new Event("cw:new-version-available"));
                 toast.info("A new version is available. Click Refresh now when ready.");
                 return;
              }
              toast.error(e.message || "Failed to create task");
            }
          }}
        />
      )}
    </ExperienceProvider>
  );
}

