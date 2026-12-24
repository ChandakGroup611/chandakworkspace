/* eslint-disable */
"use client";

import React, { useState, useEffect, Profiler, useMemo } from "react";
import dynamic from 'next/dynamic';
import './dashboard.css'; // The extracted and scoped CSS

import { DashboardEngine } from "./engine/DashboardEngine";
import { MyPortfolioSection } from "./portfolio/MyPortfolioSection";
import { useRenderLog } from "@/hooks/use-render-log";
import { onRenderCallback } from "@/utils/performance/profiler-utils";
import { performanceGovernor, DegradationStage } from "@/utils/performance/PerformanceGovernanceEngine";
import { ExperienceProvider } from "@/components/theme/ExperienceProvider";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { Download, Plus, LayoutDashboard, Briefcase, Sparkles, Building2, Users, UserCheck, Printer, UserPlus, Settings2, SlidersHorizontal, Search, ExternalLink, ArrowRight } from "lucide-react";
import { MultiSelectFilter } from "@/components/ui/MultiSelectFilter";
import { ResetFiltersButton } from "@/components/ui/ResetFiltersButton";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { computeOperationalHealth, getDashboardDrilldownHref, getRecordHref } from "@/lib/dashboard/metric-filters";
import { appendReturnTo } from "@/lib/navigation/list-state";
import { getIstTodayKey, isRecordDueThisWeekIst, isRecordDueTodayIst } from "@/lib/dashboard/kpi-contract";
import { formatTenantDate } from "@/lib/utils/date-utils";

type OverviewDrillKey =
  | "total"
  | "open"
  | "not_started"
  | "in_progress"
  | "done"
  | "overdue"
  | "due_today"
  | "due_this_week"
  | "blocked"
  | "pending_approval"
  | "sla_breached"
  | "escalated"
  | "pending_ext"
  | "extended"
  | "data_quality";

const OVERVIEW_DRILL_LABELS: Record<OverviewDrillKey, string> = {
  total: "All items in scope",
  open: "Open items",
  not_started: "Not started",
  in_progress: "In progress",
  done: "Completed / Closed",
  overdue: "Overdue items",
  due_today: "Due today",
  due_this_week: "Due this week",
  blocked: "Blocked / On hold",
  pending_approval: "Pending approval / Review",
  sla_breached: "SLA breached",
  escalated: "Escalated (active)",
  pending_ext: "Pending extension requests",
  extended: "Extended tasks",
  data_quality: "Data quality alerts",
};

function isOverviewItemClosed(m: any): boolean {
  const s = String(m?.status || "").toLowerCase();
  return s.includes("resolv") || s.includes("done") || s.includes("clos") || s.includes("complete");
}

function isOverviewItemBlocked(m: any): boolean {
  const s = String(m?.rawStatus || m?.status || "").toLowerCase();
  return !isOverviewItemClosed(m) && (s.includes("hold") || s.includes("block"));
}

function isOverviewItemNotStarted(m: any): boolean {
  if (isOverviewItemClosed(m)) return false;
  if (m?.lifecycle === "not_started") return true;
  if (m?.lifecycle && m.lifecycle !== "not_started") return false;
  const s = String(m?.rawStatus || m?.status || "").toLowerCase();
  return s === "new" || s === "to do" || s === "open" || s === "assigned" || s === "planning";
}

function matchesOverviewKpi(m: any, key: OverviewDrillKey, todayIst: string): boolean {
  const closed = isOverviewItemClosed(m);
  const dueDate = m?.effectiveDueDate || m?.dueDate;
  switch (key) {
    case "total":
      return true;
    case "done":
      return closed;
    case "open":
      return !closed;
    case "not_started":
      return isOverviewItemNotStarted(m);
    case "in_progress":
      return !closed && !isOverviewItemNotStarted(m);
    case "overdue":
      return !closed && Boolean(m?.isOverdue || m?.slaBreached);
    case "due_today":
      return !closed && isRecordDueTodayIst(dueDate, closed, todayIst);
    case "due_this_week":
      return !closed && isRecordDueThisWeekIst(dueDate, closed, todayIst);
    case "blocked":
      return isOverviewItemBlocked(m);
    case "pending_approval": {
      if (closed) return false;
      const app = String(m?.approvalStatus || "").toUpperCase();
      const s = String(m?.rawStatus || m?.status || "").toLowerCase();
      return app === "PENDING" || s.includes("approval") || s.includes("review") || Number(m?.pendingExtensionCount || 0) > 0;
    }
    case "sla_breached":
      return !closed && Boolean(m?.slaBreached);
    case "escalated":
      return !closed && Boolean(m?.isEscalated);
    case "pending_ext":
      return Number(m?.pendingExtensionCount || 0) > 0;
    case "extended":
      return Number(m?.extensionCount || 0) > 0 || Number(m?.approvedExtensionCount || 0) > 0 || Boolean(m?.isExtended);
    case "data_quality":
      return !closed && (Boolean(m?.isUnassigned) || !m?.userId || m?.user === "Unassigned" || !dueDate);
  }
}

const SCOPE_OPTIONS = [
  { value: "Tickets", label: "Tickets" },
  { value: "Tasks", label: "Tasks" },
  { value: "Sub Tasks", label: "Sub Tasks" },
  { value: "Requirements", label: "Requirements" },
  { value: "Workspaces", label: "Workspaces" },
  { value: "Sub Workspaces", label: "Sub Workspaces" },
];

const STATUS_OPTIONS = [
  { value: "Active", label: "Active (Open/Progress)" },
  { value: "Review", label: "In Review" },
  { value: "Escalated", label: "Escalated/Blocked" },
  { value: "Resolved", label: "Resolved/Done" },
];

type HierarchyScope = "all" | "my_dept" | "my_reports" | "assigned_me" | "enrolled_me";

interface DashboardCommandCenterProps {
  metrics?: any[];
  kpis?: any;
  meta?: {
    currentUser?: {
      id: string;
      name: string;
      role: string;
      departmentId: string | null;
      departmentName: string;
      isSuperAdmin?: boolean;
      isManager?: boolean;
      isDepartmentHead?: boolean;
      directReportIds?: string[];
      subordinateUserIds?: string[];
      managedDepartmentIds?: string[];
      managedDepartments?: Array<{ id: string; name: string; code?: string }>;
    };
    departments?: Array<{ id: string; name: string; code: string }>;
    diagnostics?: {
      missingOwnerCount: number;
      missingDueDateCount: number;
      nullStatusCategoryCount: number;
      activeEscalationsCount: number;
      pendingExtensionsCount: number;
      approvedExtensionsCount: number;
      istDateKey: string;
    } | null;
  } | null;
  dbError?: string | null;
  refreshComponent?: React.ReactNode;
}

export default function DashboardCommandCenter({ metrics = [], kpis, meta, dbError, refreshComponent }: DashboardCommandCenterProps) {
  useRenderLog("DashboardCommandCenter", { metricsLength: metrics.length, dbError });
  const searchParams = useSearchParams();
  const router = useRouter();

  const [mounted, setMounted] = useState(false);
  const initialView = searchParams.get("view") === "overview" ? "overview" : "portfolio";
  const [activeView, setActiveView] = useState<"overview" | "portfolio">(initialView);

  // Synchronize activeView immediately when query parameter changes (default: portfolio)
  useEffect(() => {
    const viewParam = searchParams.get("view");
    if (viewParam === "overview") {
      setActiveView("overview");
    } else {
      setActiveView("portfolio");
    }
  }, [searchParams]);

  // Hierarchy & Department filter state (persisted across drill-down & Back to Dashboard, cleared on module switch)
  const [hierarchyScope, setHierarchyScope] = useState<HierarchyScope>("all");
  const [selectedDepartmentNames, setSelectedDepartmentNames] = useState<string[]>([]);
  const isDashboardFilterHydratedRef = React.useRef(false);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem("chandak_dashboard_filter_state_v1");
      if (raw) {
        const p = JSON.parse(raw);
        if (p && typeof p === "object") {
          if (p.hierarchyScope) setHierarchyScope(p.hierarchyScope);
          if (Array.isArray(p.selectedDepartmentNames)) setSelectedDepartmentNames(p.selectedDepartmentNames);
        }
      }
    } catch { /* ignore */ }
    isDashboardFilterHydratedRef.current = true;
  }, []);

  useEffect(() => {
    if (!isDashboardFilterHydratedRef.current) return;
    try {
      window.sessionStorage.setItem(
        "chandak_dashboard_filter_state_v1",
        JSON.stringify({ hierarchyScope, selectedDepartmentNames })
      );
    } catch { /* ignore */ }
  }, [hierarchyScope, selectedDepartmentNames]);

  const [globalScopes, setGlobalScopes] = useState<string[]>(SCOPE_OPTIONS.map(o => o.value));
  const [globalStatuses, setGlobalStatuses] = useState<string[]>(STATUS_OPTIONS.map(o => o.value));
  const [globalUsers, setGlobalUsers] = useState<string[]>([]);
  const [globalWorkspaces, setGlobalWorkspaces] = useState<string[]>([]);
  const [globalSubWorkspaces, setGlobalSubWorkspaces] = useState<string[]>([]);
  const [usersInitialized, setUsersInitialized] = useState(false);
  
  const [degradationStage, setDegradationStage] = useState<DegradationStage>(DegradationStage.STAGE_0_NORMAL);

  const [newMetricOpen, setNewMetricOpen] = useState(false);
  const [isCustomizeOpen, setIsCustomizeOpen] = useState(false);
  const [overviewDrill, setOverviewDrill] = useState<{ title: string; items: any[]; footerHref?: string; footerLabel?: string } | null>(null);
  const [overviewDrillSearch, setOverviewDrillSearch] = useState("");
  const [allDashboardCollapsed, setAllDashboardCollapsed] = useState(false);
  // App feel (approved 1 Dec 2026): filters beyond the scope chips open in a sheet on phones and tablets
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [greeting, setGreeting] = useState<string | null>(null);
  useEffect(() => {
    const h = new Date().getHours();
    setGreeting(h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening");
  }, []);
  const newMetricRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (newMetricRef.current && !newMetricRef.current.contains(event.target as Node)) {
        setNewMetricOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  useEffect(() => {
    setMounted(true);
    performanceGovernor.setRoute('Dashboard');
    const unsubscribe = performanceGovernor.subscribeToStageChanges((stage) => {
      setDegradationStage(stage);
    });
    return () => { unsubscribe(); };
  }, []);

  // Get unique users for the dropdown
  const uniqueUsers = useMemo(() => {
    return Array.from(new Set(metrics.filter(m => m.user && m.user !== 'System').map(m => String(m.user))));
  }, [metrics]);

  const userOptions = useMemo(() => {
    return uniqueUsers.map(u => ({ value: u, label: u }));
  }, [uniqueUsers]);

  // Get unique workspaces for multi-select
  const workspaceOptions = useMemo(() => {
    const wsSet = new Set<string>();
    metrics.forEach(m => {
      if (m.workspaceName) wsSet.add(String(m.workspaceName));
    });
    return Array.from(wsSet).sort().map(w => ({ value: w, label: w }));
  }, [metrics]);

  // Get unique sub-workspaces for multi-select (context-filtered if workspaces are selected)
  const subWorkspaceOptions = useMemo(() => {
    const swSet = new Set<string>();
    metrics.forEach(m => {
      if (globalWorkspaces.length > 0 && m.workspaceName && !globalWorkspaces.includes(m.workspaceName)) {
        return;
      }
      if (m.subWorkspaceName) swSet.add(String(m.subWorkspaceName));
    });
    return Array.from(swSet).sort().map(sw => ({ value: sw, label: sw }));
  }, [metrics, globalWorkspaces]);

  // Initialize globalUsers when uniqueUsers are first loaded
  useEffect(() => {
    if (!usersInitialized && uniqueUsers.length > 0) {
      setGlobalUsers(uniqueUsers);
      setUsersInitialized(true);
    }
  }, [uniqueUsers, usersInitialized]);

  const currentUser = meta?.currentUser;
  const isSuperAdmin = currentUser?.isSuperAdmin;
  const isManager = currentUser?.isManager || (currentUser?.subordinateUserIds && currentUser.subordinateUserIds.length > 1);
  const managedDepts = currentUser?.managedDepartments || [];

  const departmentFilterOptions = useMemo(() => {
    const source = isSuperAdmin
      ? (meta?.departments || [])
      : managedDepts.length > 0
      ? managedDepts
      : (meta?.departments || []);
    const names = new Set<string>();
    source.forEach((d: any) => {
      if (d?.name) names.add(String(d.name));
    });
    metrics.forEach((m) => {
      if (m.departmentName) names.add(String(m.departmentName));
    });
    return Array.from(names)
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ value: name, label: name }));
  }, [isSuperAdmin, meta?.departments, managedDepts, metrics]);

  // Automatically enforce user scope: non-super-admins cannot default to or remain on "all"
  useEffect(() => {
    if (currentUser && !isSuperAdmin && hierarchyScope === "all") {
      setHierarchyScope(isManager ? "my_reports" : (currentUser.departmentName ? "my_dept" : "assigned_me"));
    }
  }, [currentUser, isSuperAdmin, isManager, hierarchyScope]);

  // Filter metrics based on hierarchy & global filters memoized
  const filteredMetrics = useMemo(() => {
    const isAllUsersSelected = !usersInitialized || globalUsers.length === 0 || globalUsers.length >= uniqueUsers.filter(u => u !== 'Unassigned').length;

    return metrics.filter(m => {
      // 0. Super Admin Enforcement: Non-super-admins cannot view 'all' (entire organisation)
      if (!isSuperAdmin && hierarchyScope === "all") {
        if (currentUser?.id && m.userId !== currentUser.id && m.assigneeId !== currentUser.id) return false;
      }

      // 1. Hierarchy & Department Filtering
      if (hierarchyScope === "my_dept") {
        if (selectedDepartmentNames.length > 0) {
          if (!selectedDepartmentNames.includes(m.departmentName)) return false;
        } else {
          // If viewing all managed departments (e.g. CFO managing Finance + Accounts)
          if (managedDepts.length > 0) {
            const managedNames = managedDepts.map((d: any) => d.name);
            if (!managedNames.includes(m.departmentName)) return false;
          } else if (currentUser?.departmentName) {
            if (m.departmentName !== currentUser.departmentName) return false;
          }
        }
      } else if (hierarchyScope === "my_reports") {
        // Reporting line (all subordinates in manager tree)
        const subIds = currentUser?.subordinateUserIds || currentUser?.directReportIds || [];
        if (!subIds.includes(m.userId)) return false;
      } else if (hierarchyScope === "assigned_me" && currentUser?.id) {
        if (m.userId !== currentUser.id) return false;
      } else if (hierarchyScope === "enrolled_me") {
        if (!m.isEnrolled) return false;
      }

      // 2. Specific Multi-Department Filter (when set under any scope)
      if (selectedDepartmentNames.length > 0 && hierarchyScope !== "my_dept") {
        if (!selectedDepartmentNames.includes(m.departmentName)) return false;
      }

      // 3. Workspace & Sub-workspace Matching
      if (globalWorkspaces.length > 0) {
        if (!m.workspaceName || !globalWorkspaces.includes(m.workspaceName)) return false;
      }
      if (globalSubWorkspaces.length > 0) {
        if (!m.subWorkspaceName || !globalSubWorkspaces.includes(m.subWorkspaceName)) return false;
      }

      // 4. Scope Matching
      const scopeMatch = globalScopes.includes(m.module);
      if (!scopeMatch) return false;
      
      // 5. User Matching
      let userMatch = false;
      if (m.user === 'System') {
        userMatch = true;
      } else if (m.user === 'Unassigned') {
        userMatch = isAllUsersSelected || globalUsers.includes('Unassigned');
      } else {
        userMatch = isAllUsersSelected || globalUsers.includes(String(m.user));
      }
      if (!userMatch) return false;
      
      // 6. Status Matching
      let statusMatch = false;
      const sLower = String(m.status).toLowerCase();
      const isResolved = sLower.includes('resolv') || sLower.includes('done') || sLower.includes('clos') || sLower.includes('complete');
      const isEscalated = sLower.includes('escalat') || sLower.includes('block');
      const isReview = sLower.includes('review') || sLower.includes('qa') || sLower.includes('approval') || sLower.includes('pending');
      const isActive = !isResolved && !isEscalated && !isReview;

      if (globalStatuses.includes("Active") && isActive) statusMatch = true;
      if (globalStatuses.includes("Resolved") && isResolved) statusMatch = true;
      if (globalStatuses.includes("Escalated") && isEscalated) statusMatch = true;
      if (globalStatuses.includes("Review") && isReview) statusMatch = true;

      return statusMatch;
    });
  }, [metrics, hierarchyScope, selectedDepartmentNames, currentUser, managedDepts, globalWorkspaces, globalSubWorkspaces, globalScopes, globalUsers, globalStatuses, usersInitialized, uniqueUsers]);

  // Dynamic KPIs calculated strictly from filteredMetrics for full segregation
  const dynamicKpis = useMemo(() => {
    let wsTotal = 0, wsResolved = 0;
    let subWsTotal = 0, subWsResolved = 0;
    let tasksTotal = 0, tasksResolved = 0, tasksUpcoming = 0;
    let subTasksTotal = 0, subTasksResolved = 0;
    let reqsTotal = 0, reqsResolved = 0, reqsUpcoming = 0;
    let ticketsTotal = 0, ticketsResolved = 0, ticketsUpcoming = 0;
    
    let healthy = 0, warning = 0, breached = 0;
    let totalEscalated = 0, totalOverdue = 0, totalActive = 0, totalReview = 0;
    
    // For Status-wise Comparison Monthly
    const monthlyData: Record<string, { active: number, review: number, escalated: number, resolved: number }> = {};
    
    // Initialize last 6 months
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthStr = d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
      monthlyData[monthStr] = { active: 0, review: 0, escalated: 0, resolved: 0 };
    }

    filteredMetrics.forEach(m => {
      const sLower = String(m.status).toLowerCase();
      const isResolved = sLower.includes('resolv') || sLower.includes('done') || sLower.includes('clos') || sLower.includes('complete');
      const isEscalated = sLower.includes('escalat') || sLower.includes('block');
      const isReview = sLower.includes('review') || sLower.includes('pending') || sLower.includes('approval');
      const isActive = !isResolved && !isEscalated && !isReview;

      if (isActive) totalActive++;
      if (isEscalated) totalEscalated++;
      if (isReview) totalReview++;
      if (m.isOverdue || m.slaBreached) totalOverdue++;
      
      // Monthly Bucket
      if (m.createdAt) {
        const d = new Date(m.createdAt);
        const monthStr = d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
        if (monthlyData[monthStr]) {
          if (isResolved) monthlyData[monthStr].resolved++;
          else if (isEscalated) monthlyData[monthStr].escalated++;
          else if (isReview) monthlyData[monthStr].review++;
          else monthlyData[monthStr].active++;
        }
      }

      const dueEndIstMs = m.dueDate
        ? new Date(`${String(m.dueDate).slice(0, 10)}T23:59:59+05:30`).getTime()
        : NaN;
      const istTodayStartMs = new Date(`${new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00+05:30`).getTime();
      const isUpcoming = Boolean(m.dueDate) && !isResolved && !Number.isNaN(dueEndIstMs) &&
        dueEndIstMs >= istTodayStartMs &&
        (dueEndIstMs - istTodayStartMs) <= 4 * 24 * 3600 * 1000;

      // Unified SLA rollup across all actionable modules
      if (isResolved) {
        healthy++;
      } else if (isEscalated || m.isOverdue) {
        breached++;
      } else if (!Number.isNaN(dueEndIstMs) && dueEndIstMs - Date.now() <= 3 * 24 * 3600 * 1000) {
        warning++;
      } else {
        healthy++;
      }

      if (m.module === 'Workspaces') {
        wsTotal++;
        if (isResolved) wsResolved++;
      } else if (m.module === 'Sub Workspaces') {
        subWsTotal++;
        if (isResolved) subWsResolved++;
      } else if (m.module === 'Tasks') {
        tasksTotal++;
        if (isResolved) tasksResolved++;
        if (isUpcoming) tasksUpcoming++;
      } else if (m.module === 'Sub Tasks') {
        subTasksTotal++;
        if (isResolved) subTasksResolved++;
      } else if (m.module === 'Requirements') {
        reqsTotal++;
        if (isResolved) reqsResolved++;
        if (isUpcoming) reqsUpcoming++;
      } else if (m.module === 'Tickets') {
        ticketsTotal++;
        if (isResolved) ticketsResolved++;
        if (isUpcoming) ticketsUpcoming++;
      }
    });

    const activeItems = totalActive + totalEscalated + totalReview;
    const escalationRate = activeItems > 0 ? (totalEscalated / activeItems) * 100 : 0;
    const overdueRate = activeItems > 0 ? (totalOverdue / activeItems) * 100 : 0;
    const resolutionVelocity = (wsResolved + tasksResolved + reqsResolved + ticketsResolved) / Math.max(1, (wsTotal + tasksTotal + reqsTotal + ticketsTotal));

    return {
      workspaces: { total: wsTotal, resolved: wsResolved },
      sub_workspaces: { total: subWsTotal, resolved: subWsResolved },
      tasks: { total: tasksTotal, resolved: tasksResolved, upcoming_due: tasksUpcoming },
      sub_tasks: { total: subTasksTotal, resolved: subTasksResolved },
      requirements: { total: reqsTotal, resolved: reqsResolved, upcoming_due: reqsUpcoming },
      tickets: { total: ticketsTotal, resolved: ticketsResolved, upcoming_due: ticketsUpcoming },
      sla: { escalated_or_breached: breached, healthy, warning, breached },
      workload: {
        active_tasks: tasksTotal - tasksResolved,
        active_tickets: ticketsTotal - ticketsResolved,
        active_requirements: reqsTotal - reqsResolved
      },
      risk: {
        escalationRate,
        overdueRate,
        velocity: resolutionVelocity * 100
      },
      monthlyTrends: Object.keys(monthlyData).map(month => ({
        month,
        ...monthlyData[month]
      }))
    };
  }, [filteredMetrics]);

  const handlePrintSnapshot = () => {
    window.print();
  };

  const overviewDrillFiltered = useMemo(() => {
    if (!overviewDrill) return [];
    const q = overviewDrillSearch.trim().toLowerCase();
    if (!q) return overviewDrill.items;
    return overviewDrill.items.filter((m) => {
      const hay = `${m.module || ""} ${m.code || ""} ${m.title || ""} ${m.workspaceName || ""} ${m.user || ""} ${m.rawStatus || m.status || ""} ${m.priority || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [overviewDrill, overviewDrillSearch]);

  const overviewDrillEntities = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of overviewDrillFiltered) {
      const mod = String(r.module || "Item");
      map.set(mod, (map.get(mod) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [overviewDrillFiltered]);

  if (!mounted) {
    return <div style={{ padding: '2rem', color: 'var(--text-muted)', fontFamily: 'monospace' }}>Loading the command center…</div>;
  }

  // Filters beyond the scope chips (1 Dec 2026): inline on laptops, in the Filters sheet on phones and tablets
  const advancedFilterControls = (
    <>
      {(managedDepts.length > 1 || isSuperAdmin) && departmentFilterOptions.length > 0 && (
        <MultiSelectFilter
          placeholder="Departments"
          options={departmentFilterOptions}
          selectedValues={selectedDepartmentNames}
          onChange={(vals) => {
            setSelectedDepartmentNames(vals);
          }}
        />
      )}
              {/* Workspace, scope, status and user filters sit in this same bar (30 Nov 2026): one filter row */}
              {workspaceOptions.length > 0 && (
                <MultiSelectFilter
                  options={workspaceOptions}
                  selectedValues={globalWorkspaces}
                  onChange={(vals) => {
                    setGlobalWorkspaces(vals);
                    if (vals.length > 0) {
                      setGlobalSubWorkspaces(prev => prev.filter(sw => {
                        const match = metrics.find(m => m.subWorkspaceName === sw);
                        return match?.workspaceName && vals.includes(match.workspaceName);
                      }));
                    }
                  }}
                  placeholder="Workspaces"
                />
              )}

              {subWorkspaceOptions.length > 0 && (
                <MultiSelectFilter
                  options={subWorkspaceOptions}
                  selectedValues={globalSubWorkspaces}
                  onChange={setGlobalSubWorkspaces}
                  placeholder="Sub-workspaces"
                />
              )}

              <MultiSelectFilter
                options={SCOPE_OPTIONS}
                selectedValues={globalScopes}
                onChange={setGlobalScopes}
                placeholder="Scopes"
              />

              <MultiSelectFilter
                options={STATUS_OPTIONS}
                selectedValues={globalStatuses}
                onChange={setGlobalStatuses}
                placeholder="Statuses"
              />

              <MultiSelectFilter
                options={userOptions}
                selectedValues={globalUsers}
                onChange={setGlobalUsers}
                placeholder="Users"
              />

              <ResetFiltersButton
                hasFilters={Boolean(
                  selectedDepartmentNames.length > 0 ||
                  globalWorkspaces.length > 0 ||
                  globalSubWorkspaces.length > 0 ||
                  globalScopes.length < SCOPE_OPTIONS.length ||
                  globalStatuses.length < STATUS_OPTIONS.length ||
                  (usersInitialized && globalUsers.length < uniqueUsers.length) ||
                  (isSuperAdmin && hierarchyScope !== "all")
                )}
                onReset={() => {
                  setSelectedDepartmentNames([]);
                  setGlobalWorkspaces([]);
                  setGlobalSubWorkspaces([]);
                  setGlobalScopes(SCOPE_OPTIONS.map(o => o.value));
                  setGlobalStatuses(STATUS_OPTIONS.map(o => o.value));
                  setGlobalUsers(uniqueUsers);
                  setHierarchyScope(
                    isSuperAdmin
                      ? "all"
                      : isManager
                      ? "my_reports"
                      : currentUser?.departmentName
                      ? "my_dept"
                      : "assigned_me"
                  );
                  try {
                    window.sessionStorage.removeItem("chandak_dashboard_filter_state_v1");
                  } catch { /* ignore */ }
                }}
              />
    </>
  );
  const layoutControls = (
    <>
              <AppButton
                variant="outline"
                size="sm"
                leftIcon={<Settings2 className="h-3.5 w-3.5" />}
                onClick={() => setIsCustomizeOpen(true)}
                className="theme-card-structural hover:bg-background/80 whitespace-nowrap text-xs shrink-0 h-8 px-2.5"
              >
                Customise
              </AppButton>
              <AppButton
                variant="ghost"
                size="sm"
                onClick={() => setAllDashboardCollapsed((prev) => !prev)}
                className="text-xs text-muted-foreground hover:text-foreground h-8 px-2.5 rounded-lg border border-border/60 whitespace-nowrap shrink-0"
              >
                {allDashboardCollapsed ? "Expand All Sections" : "Minimize All Sections"}
              </AppButton>
                </>
  );
  const activeFilterCount =
    (selectedDepartmentNames.length > 0 ? 1 : 0) + (globalWorkspaces.length > 0 ? 1 : 0) + (globalSubWorkspaces.length > 0 ? 1 : 0) +
    (globalScopes.length > 0 && globalScopes.length < SCOPE_OPTIONS.length ? 1 : 0) +
    (globalStatuses.length > 0 && globalStatuses.length < STATUS_OPTIONS.length ? 1 : 0) + (globalUsers.length > 0 && globalUsers.length < userOptions.length ? 1 : 0);

  // Hero tile on Home (1 Dec 2026): the same counts as the "Operational health" cards below
  const todayIst = meta?.diagnostics?.istDateKey || getIstTodayKey();
  const heroHealth = computeOperationalHealth(filteredMetrics || []);
  const heroTotal = (filteredMetrics || []).length;
  const heroDone = Math.max(0, heroTotal - heroHealth.open);
  const heroOnTrack = Math.max(0, heroHealth.open - heroHealth.overdue);
  const heroPct = (n: number) => (heroTotal > 0 ? `${(n / heroTotal) * 100}%` : "0%");
  const openSlice = (slice: string, title: string) =>
    router.push(
      appendReturnTo(
        getDashboardDrilldownHref({ slice, title }, typeof window !== "undefined" ? window.location.pathname : null),
        "/?view=overview"
      )
    );

  const openOverviewKpi = (key: OverviewDrillKey, footerHref?: string, footerLabel?: string) => {
    const items = (filteredMetrics || []).filter((m) => matchesOverviewKpi(m, key, todayIst));
    setOverviewDrillSearch("");
    setOverviewDrill({ title: OVERVIEW_DRILL_LABELS[key], items, footerHref, footerLabel });
  };

  return (
    <ExperienceProvider mode="executive">
      <Profiler id="DashboardCommandCenter" onRender={onRenderCallback}>
      <div className="dash-theme">
        <main className="main" style={{ width: '100%', minHeight: '100vh' }}>
        
        {/* TOPBAR */}
        <div className="topbar">
          {/* TITLE */}
          <div className="flex flex-col shrink-0">
            {greeting && (
              <span className="text-[13px] text-muted">{greeting}{currentUser?.name ? `, ${String(currentUser.name).split(" ")[0]}` : ""}</span>
            )}
            <h1 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.01em] text-heading topbar-title whitespace-nowrap">
              {activeView === "portfolio" ? "My portfolio" : "Command center"}
            </h1>
          </div>

          {/* VIEW SWITCHER, SNAPSHOT, NEW ITEM, LIVE BADGE */}
          <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
            <div className="flex items-center gap-1 p-1 bg-sunken rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActiveView("portfolio");
                  router.replace("/?view=portfolio");
                }}
                className={cn(
                  "flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0",
                  activeView === "portfolio"
                    ? "bg-surface text-foreground shadow-xs ring-1 ring-border"
                    : "text-muted hover:text-foreground hover:bg-surface"
                )}
              >
                <Briefcase className="h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-nowrap">My portfolio</span>
                <span className={cn(
                  "px-1.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0",
                  "bg-accent-soft text-accent-soft-text"
                )}>
                  Default
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveView("overview");
                  router.replace("/?view=overview");
                }}
                className={cn(
                  "flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0",
                  activeView === "overview"
                    ? "bg-surface text-foreground shadow-xs ring-1 ring-border"
                    : "text-muted hover:text-foreground hover:bg-surface"
                )}
              >
                <LayoutDashboard className="h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-nowrap">Overview</span>
              </button>
            </div>

            {activeView === "overview" && (
                <AppButton
                  variant="outline"
                  size="sm"
                  onClick={handlePrintSnapshot}
                  leftIcon={<Printer className="h-3.5 w-3.5 shrink-0" />}
                  className="theme-card-structural hidden lg:inline-flex text-xs shrink-0"
                  title="Print executive snapshot"
                >
                  Snapshot
                </AppButton>
            )}

            {/* + New Item Button */}
            <div className="relative shrink-0" ref={newMetricRef}>
              <AppButton 
                variant="primary" 
                size="sm" 
                leftIcon={<Plus className="h-3.5 w-3.5 shrink-0" />} 
                onClick={() => setNewMetricOpen(!newMetricOpen)}
                className="text-xs font-semibold shadow-xs whitespace-nowrap shrink-0"
              >
                New item
              </AppButton>
              {newMetricOpen && (
                <div className="absolute left-0 sm:right-0 sm:left-auto mt-2 w-48 rounded-lg shadow-lg theme-card-structural border border-border z-50 py-1 animate-in fade-in zoom-in-95 duration-150">
                  <div className="py-1" role="menu" aria-orientation="vertical">
                    <a href="/workspaces?create=true" className="block px-4 py-2 text-xs font-semibold text-foreground hover:bg-accent-soft transition-colors" role="menuitem">New workspace</a>
                    <a href="/workspaces/tasks?create=true" className="block px-4 py-2 text-xs font-semibold text-foreground hover:bg-accent-soft transition-colors" role="menuitem">New task</a>
                    <a href="/tickets?create=true" className="block px-4 py-2 text-xs font-semibold text-foreground hover:bg-accent-soft transition-colors" role="menuitem">New ticket</a>
                    <a href="/requirements?create=true" className="block px-4 py-2 text-xs font-semibold text-foreground hover:bg-accent-soft transition-colors" role="menuitem">New requirement</a>
                    <div className="border-t border-border my-1"></div>
                    <a href="/masters?create=true" className="block px-4 py-2 text-xs font-semibold text-foreground hover:bg-accent-soft transition-colors" role="menuitem">Master configuration</a>
                  </div>
                </div>
              )}
            </div>

            {/* Live Indicator */}
            {refreshComponent && (
              <div className="shrink-0">
                {refreshComponent}
              </div>
            )}
          </div>

        </div>

        {/* HIERARCHY & DEPARTMENT FILTER BAR (Overview Mode) */}
        {activeView === "overview" && (
          <div className="px-3 sm:px-6 py-2.5 bg-surface/40 border-b border-border flex items-center gap-2 text-xs lg:flex-wrap lg:justify-between">
            <div data-fit-skip className="hide-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto lg:flex-none lg:flex-wrap lg:overflow-visible [&_button]:shrink-0 [&_button]:rounded-full">
              {/* Reporting Line (for CFO / Managers / Team Leads) */}
              {isManager && (
                <button
                  type="button"
                  onClick={() => {
                    setHierarchyScope((prev) => (prev === "my_reports" && isSuperAdmin ? "all" : "my_reports"));
                  }}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap",
                    hierarchyScope === "my_reports"
                      ? "bg-accent-soft text-accent-soft-text font-semibold ring-1 ring-inset ring-primary/25"
                      : "bg-surface text-subtle hover:text-foreground hover:bg-surface-hover border border-border"
                  )}
                >
                  <Users className="w-3.5 h-3.5" />
                  My reporting tree ({currentUser?.subordinateUserIds?.length || 0} Members)
                </button>
              )}

              {/* Department(s) Scope & Multi-Department Filter */}
              {(managedDepts.length > 0 || currentUser?.departmentName || isSuperAdmin) && (
                <div className="flex flex-nowrap items-center gap-1.5 lg:flex-wrap">
                  {(managedDepts.length > 0 || currentUser?.departmentName) && (
                    <button
                      type="button"
                      onClick={() => {
                        setHierarchyScope((prev) => (prev === "my_dept" && isSuperAdmin ? "all" : "my_dept"));
                        setSelectedDepartmentNames([]);
                      }}
                      className={cn(
                        "flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap border",
                        hierarchyScope === "my_dept" && selectedDepartmentNames.length === 0
                          ? "bg-accent-soft text-accent-soft-text font-semibold border-primary/25"
                          : "bg-surface text-subtle hover:text-foreground hover:bg-surface-hover border-border"
                      )}
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      {managedDepts.length > 1
                        ? `All My Depts (${managedDepts.length})`
                        : `My Dept (${currentUser?.departmentName || "General"})`}
                    </button>
                  )}

                </div>
              )}

              {/* Personal Assigned Scope */}
              <button
                type="button"
                onClick={() => {
                  setHierarchyScope((prev) => (prev === "assigned_me" && isSuperAdmin ? "all" : "assigned_me"));
                }}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap",
                  hierarchyScope === "assigned_me"
                    ? "bg-accent-soft text-accent-soft-text font-semibold ring-1 ring-inset ring-primary/25"
                    : "bg-surface text-subtle hover:text-foreground hover:bg-surface-hover border border-border"
                )}
              >
                <UserCheck className="w-3.5 h-3.5" />
                Assigned to me
              </button>

              {/* Personal Enrolled Scope */}
              <button
                type="button"
                onClick={() => {
                  setHierarchyScope((prev) => (prev === "enrolled_me" && isSuperAdmin ? "all" : "enrolled_me"));
                }}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap",
                  hierarchyScope === "enrolled_me"
                    ? "bg-accent-soft text-accent-soft-text font-semibold ring-1 ring-inset ring-primary/25"
                    : "bg-surface text-subtle hover:text-foreground hover:bg-surface-hover border border-border"
                )}
              >
                <UserPlus className="w-3.5 h-3.5" />
                Enrolled me
              </button>

            </div>

            {/* Laptops: the other filters and Customise stay in this bar. Phones and tablets: in the Filters sheet. */}
            <div className="hidden lg:flex lg:flex-wrap lg:items-center lg:gap-1.5">
              {advancedFilterControls}
            </div>
            <div className="hidden lg:ml-auto lg:flex lg:items-center lg:gap-2 lg:shrink-0">
              {layoutControls}
            </div>
            <button
              type="button"
              onClick={() => setFiltersOpen(true)}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-xs font-semibold text-foreground hover:bg-surface-hover lg:hidden"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden /> Filters
              {activeFilterCount > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] leading-4 text-primary-foreground tabular-nums">{activeFilterCount}</span>}
            </button>
          </div>
        )}

        <div className="content">
          
          {dbError && (
            <div style={{ marginBottom: '20px', padding: '12px', background: 'var(--danger-soft)', color: 'var(--danger-text)', border: '1px solid var(--danger-border)', borderRadius: '8px', fontSize: '12px' }}>
              Data sync warning: {dbError}
            </div>
          )}

          {activeView === "portfolio" ? (
            <div className="mb-8">
              <MyPortfolioSection />
            </div>
          ) : (
            dynamicKpis && (
              <div className="mb-6">
                {heroTotal > 0 && (() => {
                  const kpiCount = (k: OverviewDrillKey) => filteredMetrics.filter((m) => matchesOverviewKpi(m, k, todayIst)).length;
                  const notStartedCnt = kpiCount("not_started");
                  const inProgressCnt = kpiCount("in_progress");
                  const dueTodayCnt = kpiCount("due_today");
                  const dueWeekCnt = kpiCount("due_this_week");
                  const blockedCnt = kpiCount("blocked");
                  const pendingAppCnt = kpiCount("pending_approval");
                  const slaBreachedCnt = kpiCount("sla_breached");
                  const escCnt = kpiCount("escalated");
                  const extCnt = kpiCount("extended");
                  const pendExtItems = kpiCount("pending_ext");
                  const dqCnt = kpiCount("data_quality");

                  return (
                    <section aria-label="Operational health" className="app-hero mb-4 overflow-hidden rounded-[20px] p-4 text-white sm:p-5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[13px] font-medium app-hero-muted">Operational health</span>
                        <span className="rounded-full app-hero-box px-2.5 py-0.5 text-[11.5px] font-semibold">On time {heroHealth.onTimeRate}%</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => openOverviewKpi("total", "/workspaces/tasks?returnTo=%2F%3Fview%3Doverview", "Open Workspace tasks")}
                        className="mt-1.5 flex flex-wrap items-end gap-x-3 gap-y-1 text-left hover:opacity-90 cursor-pointer"
                        title="Click to view all items in scope"
                      >
                        <span className="text-[40px] font-extrabold leading-none tracking-[-0.03em] tabular-nums">{heroTotal}</span>
                        <span className="pb-1 text-[13.5px] app-hero-muted">items in your scope</span>
                      </button>
                      <div className="mt-3.5 flex h-2.5 overflow-hidden rounded-full app-hero-box" role="img" aria-label={`${heroOnTrack} open on track, ${heroHealth.overdue} overdue, ${heroDone} done`}>
                        <span className="h-full bg-chart-1" style={{ width: heroPct(heroOnTrack) }} />
                        <span className="h-full bg-danger-solid" style={{ width: heroPct(heroHealth.overdue) }} />
                        <span className="h-full bg-success" style={{ width: heroPct(heroDone) }} />
                      </div>
                      <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2 text-left">
                        {([
                          { k: "open", label: "Open", val: heroHealth.open, dot: "bg-chart-1", href: "/workspaces/tasks?kpi=Pending&returnTo=%2F%3Fview%3Doverview", fl: "Open Workspace tasks" },
                          { k: "not_started", label: "Not started", val: notStartedCnt, dot: "", href: "/workspaces/tasks?kpi=Open&returnTo=%2F%3Fview%3Doverview", fl: "Open Workspace tasks" },
                          { k: "in_progress", label: "In progress", val: inProgressCnt, dot: "", href: "/workspaces/tasks?kpi=In+Progress&returnTo=%2F%3Fview%3Doverview", fl: "Open Workspace tasks" },
                          { k: "done", label: "Done", val: heroDone, dot: "bg-success", href: "/workspaces/tasks?kpi=Completed&returnTo=%2F%3Fview%3Doverview", fl: "Open Workspace tasks" },
                          { k: "overdue", label: "Overdue", val: heroHealth.overdue, dot: "bg-danger-solid", href: "/workspaces/tasks?due=OVERDUE&returnTo=%2F%3Fview%3Doverview", fl: "Open Workspace tasks" },
                          { k: "due_today", label: "Due today", val: dueTodayCnt, dot: "", href: "/workspaces/tasks?due=TODAY&returnTo=%2F%3Fview%3Doverview", fl: "Open Workspace tasks" },
                          { k: "due_this_week", label: "Due this week", val: dueWeekCnt, dot: "", href: "/workspaces/tasks?due=THIS_WEEK&returnTo=%2F%3Fview%3Doverview", fl: "Open Workspace tasks" },
                          { k: "blocked", label: "Blocked", val: blockedCnt, dot: "", href: "/workspaces/tasks?escalated=1&returnTo=%2F%3Fview%3Doverview", fl: "Open Workspace tasks" },
                          { k: "pending_approval", label: "Pending approval", val: pendingAppCnt, dot: "", href: "/workspaces/approvals?returnTo=%2F%3Fview%3Doverview", fl: "Open Approvals" },
                          { k: "sla_breached", label: "SLA breached", val: slaBreachedCnt, dot: "", href: "/workspaces/tasks?due=OVERDUE&returnTo=%2F%3Fview%3Doverview", fl: "Open Workspace tasks" },
                        ] as const).map((tile) => (
                          <button
                            key={tile.k}
                            type="button"
                            onClick={() => openOverviewKpi(tile.k, tile.href, tile.fl)}
                            className="rounded-xl app-hero-box px-3 py-2 text-left hover:brightness-110 transition-all cursor-pointer"
                          >
                            <span className="flex items-center gap-1.5 text-[11px] app-hero-muted truncate">
                              {tile.dot && <span aria-hidden className={cn("h-2 w-2 rounded-full shrink-0", tile.dot)} />}
                              {tile.label}
                            </span>
                            <span className="block text-[18px] font-bold tabular-nums">{tile.val}</span>
                          </button>
                        ))}
                      </div>
                      <div className="mt-2 grid grid-cols-2 lg:grid-cols-4 gap-2 text-left">
                        <button type="button" onClick={() => openOverviewKpi("escalated", "/workspaces/tasks?escalated=1&returnTo=%2F%3Fview%3Doverview", "Open Workspace tasks")} className="rounded-xl app-hero-box border border-danger/50 px-3 py-2 text-left hover:brightness-110 cursor-pointer">
                          <span className="text-[11px] app-hero-muted block">Escalated (active)</span>
                          <span className="text-[17px] font-bold tabular-nums">{escCnt}</span>
                        </button>
                        <button type="button" onClick={() => openOverviewKpi("pending_ext", "/workspaces/approvals?returnTo=%2F%3Fview%3Doverview", "Open Approvals")} className="rounded-xl app-hero-box border border-warning/50 px-3 py-2 text-left hover:brightness-110 cursor-pointer">
                          <span className="text-[11px] app-hero-muted block">Pending extensions</span>
                          <span className="text-[17px] font-bold tabular-nums">{pendExtItems}</span>
                        </button>
                        <button type="button" onClick={() => openOverviewKpi("extended", "/workspaces/tasks?due=EXTENDED&returnTo=%2F%3Fview%3Doverview", "Open Workspace tasks")} className="rounded-xl app-hero-box px-3 py-2 text-left hover:brightness-110 cursor-pointer">
                          <span className="text-[11px] app-hero-muted block">Extended tasks</span>
                          <span className="text-[17px] font-bold tabular-nums">{extCnt}</span>
                        </button>
                        <button type="button" onClick={() => openOverviewKpi("data_quality", "/deliverables?slice=unassigned&title=Data+quality&returnTo=%2F%3Fview%3Doverview", "Open Deliverables")} className="rounded-xl app-hero-box px-3 py-2 text-left hover:brightness-110 cursor-pointer">
                          <span className="text-[11px] app-hero-muted block">Data quality alerts</span>
                          <span className="text-[17px] font-bold tabular-nums">{dqCnt}</span>
                        </button>
                      </div>
                    </section>
                  );
                })()}

                {/* Overview: Team Workload, Workspace Health & Management Attention Centre */}
                {(() => {
                  const rootTasks = filteredMetrics.filter((m) => m.module === "Tasks");

                  // Team / Employee workload (root tasks only — zero subtask double-counting)
                  const empMap = new Map<string, { name: string; dept: string; total: number; done: number; open: number; overdue: number; escalated: number }>();
                  for (const m of rootTasks) {
                    const key = m.userId || "unassigned";
                    const cur = empMap.get(key) || {
                      name: m.user || "Unassigned",
                      dept: m.departmentName || "General",
                      total: 0,
                      done: 0,
                      open: 0,
                      overdue: 0,
                      escalated: 0,
                    };
                    cur.total++;
                    if (m.status === "Resolved") cur.done++;
                    else {
                      cur.open++;
                      if (m.isOverdue) cur.overdue++;
                      if (m.isEscalated) cur.escalated++;
                    }
                    empMap.set(key, cur);
                  }
                  const teamRows = Array.from(empMap.values())
                    .sort((a, b) => b.overdue - a.overdue || b.open - a.open)
                    .slice(0, 8);

                  // Workspace / Project delivery health (root tasks only)
                  const wsMap = new Map<string, { name: string; total: number; done: number; open: number; overdue: number; escalated: number; extended: number }>();
                  for (const m of rootTasks) {
                    const key = m.workspaceName || "General";
                    const cur = wsMap.get(key) || { name: key, total: 0, done: 0, open: 0, overdue: 0, escalated: 0, extended: 0 };
                    cur.total++;
                    if (m.status === "Resolved") cur.done++;
                    else {
                      cur.open++;
                      if (m.isOverdue) cur.overdue++;
                      if (m.isEscalated) cur.escalated++;
                    }
                    if (Number(m.extensionCount || 0) > 0 || m.isExtended) cur.extended++;
                    wsMap.set(key, cur);
                  }
                  const wsRows = Array.from(wsMap.values())
                    .sort((a, b) => b.overdue - a.overdue || b.total - a.total)
                    .slice(0, 8);

                  // Management Attention Centre (prioritized operational risks)
                  const attentionRows = filteredMetrics
                    .filter((m) => m.status !== "Resolved" && (m.isEscalated || m.isOverdue || Number(m.pendingExtensionCount || 0) > 0 || Number(m.extensionCount || 0) >= 2 || m.isUnassigned))
                    .sort((a, b) => {
                      const s = (x: any) =>
                        (x.isEscalated ? 100 : 0) +
                        (Number(x.pendingExtensionCount || 0) > 0 ? 75 : 0) +
                        (String(x.priority || "").toLowerCase() === "critical" ? 60 : 0) +
                        (x.isOverdue ? 40 : 0) +
                        (Number(x.extensionCount || 0) >= 2 ? 30 : 0);
                      return s(b) - s(a);
                    })
                    .slice(0, 8);

                  return (
                    <div className="mb-4 grid grid-cols-1 xl:grid-cols-2 gap-4">
                      {/* Workspace & Project Delivery Health */}
                      <section className="rounded-xl border border-border bg-surface overflow-hidden shadow-xs">
                        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2">
                          <div>
                            <h3 className="text-[13.5px] font-semibold text-foreground">Workspace delivery health</h3>
                            <p className="text-[11px] text-muted">Root tasks only (zero subtask double-counting)</p>
                          </div>
                          <span className="text-[11px] text-muted tabular-nums">{wsRows.length} workspaces</span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[480px] text-left text-xs">
                            <thead>
                              <tr className="border-b border-border bg-sunken/30 text-[11px] text-muted">
                                <th className="py-2 px-3 font-semibold">Workspace</th>
                                <th className="py-2 px-2 font-semibold text-right">Done / Total</th>
                                <th className="py-2 px-2 font-semibold text-right">Overdue</th>
                                <th className="py-2 px-2 font-semibold text-right">Ext.</th>
                                <th className="py-2 px-3 font-semibold text-right">Health</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/60">
                              {wsRows.length === 0 ? (
                                <tr><td colSpan={5} className="py-6 text-center text-muted">No workspace tasks in scope.</td></tr>
                              ) : wsRows.map((w) => {
                                const pctDone = w.total > 0 ? Math.round((w.done / w.total) * 100) : 0;
                                const overdueRatio = w.open > 0 ? w.overdue / w.open : 0;
                                const health = w.escalated > 0 || overdueRatio >= 0.5 ? "Critical" : w.overdue > 0 ? "At risk" : "Healthy";
                                return (
                                  <tr
                                    key={w.name}
                                    onClick={() => {
                                      const items = rootTasks.filter((m) => (m.workspaceName || "General") === w.name);
                                      setOverviewDrillSearch("");
                                      setOverviewDrill({
                                        title: `Workspace: ${w.name}`,
                                        items,
                                        footerHref: "/workspaces/tasks?returnTo=%2F%3Fview%3Doverview",
                                        footerLabel: "Open Workspace tasks",
                                      });
                                    }}
                                    className="cursor-pointer hover:bg-surface-hover transition-colors"
                                  >
                                    <td className="py-2 px-3 font-medium text-foreground max-w-[180px] truncate">{w.name}</td>
                                    <td className="py-2 px-2 text-right tabular-nums text-muted">
                                      <span className="text-foreground font-semibold">{w.done}</span>/{w.total} ({pctDone}%)
                                    </td>
                                    <td className={cn("py-2 px-2 text-right tabular-nums font-semibold", w.overdue > 0 ? "text-danger-text" : "text-muted")}>
                                      {w.overdue}
                                    </td>
                                    <td className="py-2 px-2 text-right tabular-nums text-muted">{w.extended}</td>
                                    <td className="py-2 px-3 text-right">
                                      <AppBadge variant={health === "Critical" ? "danger" : health === "At risk" ? "warning" : "success"}>
                                        {health}
                                      </AppBadge>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </section>

                      {/* Team & Employee Workload */}
                      <section className="rounded-xl border border-border bg-surface overflow-hidden shadow-xs">
                        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2">
                          <div>
                            <h3 className="text-[13.5px] font-semibold text-foreground">Team workload distribution</h3>
                            <p className="text-[11px] text-muted">Top members by overdue &amp; open root tasks</p>
                          </div>
                          <span className="text-[11px] text-muted tabular-nums">{teamRows.length} members</span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[480px] text-left text-xs">
                            <thead>
                              <tr className="border-b border-border bg-sunken/30 text-[11px] text-muted">
                                <th className="py-2 px-3 font-semibold">Employee</th>
                                <th className="py-2 px-2 font-semibold text-right">Open</th>
                                <th className="py-2 px-2 font-semibold text-right">Done</th>
                                <th className="py-2 px-2 font-semibold text-right">Overdue</th>
                                <th className="py-2 px-3 font-semibold text-right">Rate</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/60">
                              {teamRows.length === 0 ? (
                                <tr><td colSpan={5} className="py-6 text-center text-muted">No assigned tasks in scope.</td></tr>
                              ) : teamRows.map((e) => {
                                const rate = e.total > 0 ? Math.round((e.done / e.total) * 100) : 0;
                                return (
                                  <tr
                                    key={e.name}
                                    onClick={() => {
                                      const items = rootTasks.filter((m) => (m.user || "Unassigned") === e.name);
                                      setOverviewDrillSearch("");
                                      setOverviewDrill({
                                        title: `${e.name} — root tasks`,
                                        items,
                                        footerHref: "/workspaces/tasks?returnTo=%2F%3Fview%3Doverview",
                                        footerLabel: "Open Workspace tasks",
                                      });
                                    }}
                                    className="cursor-pointer hover:bg-surface-hover transition-colors"
                                  >
                                    <td className="py-2 px-3 max-w-[190px]">
                                      <span className="font-medium text-foreground block truncate">{e.name}</span>
                                      <span className="text-[10.5px] text-muted block truncate">{e.dept}</span>
                                    </td>
                                    <td className="py-2 px-2 text-right tabular-nums text-foreground font-semibold">{e.open}</td>
                                    <td className="py-2 px-2 text-right tabular-nums text-success-text">{e.done}</td>
                                    <td className={cn("py-2 px-2 text-right tabular-nums font-semibold", e.overdue > 0 ? "text-danger-text" : "text-muted")}>
                                      {e.overdue}
                                    </td>
                                    <td className="py-2 px-3 text-right tabular-nums text-muted">{rate}%</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </section>

                      {/* Management Attention Centre */}
                      <section className="xl:col-span-2 rounded-xl border border-border bg-surface overflow-hidden shadow-xs">
                        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2">
                          <div>
                            <h3 className="text-[13.5px] font-semibold text-foreground">Management attention centre</h3>
                            <p className="text-[11px] text-muted">Prioritized operational risks (escalated, pending extensions, critical overdue, unassigned)</p>
                          </div>
                          <AppBadge variant={attentionRows.length > 0 ? "danger" : "success"}>
                            {attentionRows.length} items
                          </AppBadge>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[680px] text-left text-xs">
                            <thead>
                              <tr className="border-b border-border bg-sunken/30 text-[11px] text-muted">
                                <th className="py-2 px-3 font-semibold">Code</th>
                                <th className="py-2 px-3 font-semibold">Title</th>
                                <th className="py-2 px-3 font-semibold">Workspace</th>
                                <th className="py-2 px-3 font-semibold">Owner</th>
                                <th className="py-2 px-3 font-semibold">Risk</th>
                                <th className="py-2 px-3 font-semibold text-right">Due status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/60">
                              {attentionRows.length === 0 ? (
                                <tr><td colSpan={6} className="py-6 text-center text-muted">No critical risks in current scope.</td></tr>
                              ) : attentionRows.map((row) => {
                                const riskLabel = row.isEscalated
                                  ? "Escalated"
                                  : Number(row.pendingExtensionCount || 0) > 0
                                    ? "Pending ext."
                                    : row.isUnassigned
                                      ? "Unassigned"
                                      : Number(row.extensionCount || 0) >= 2
                                        ? `Extended ${row.extensionCount}×`
                                        : "Overdue";
                                return (
                                  <tr
                                    key={`attn-${row.module}-${row.id}`}
                                    onClick={() => router.push(getRecordHref(row, "/?view=overview"))}
                                    className="cursor-pointer hover:bg-surface-hover transition-colors"
                                  >
                                    <td className="py-2 px-3 font-mono text-[11px] text-muted whitespace-nowrap">{row.code || "—"}</td>
                                    <td className="py-2 px-3 font-medium text-foreground max-w-[260px] truncate">{row.title}</td>
                                    <td className="py-2 px-3 text-muted whitespace-nowrap">{row.workspaceName || row.module}</td>
                                    <td className="py-2 px-3 text-muted whitespace-nowrap">{row.user || "Unassigned"}</td>
                                    <td className="py-2 px-3 whitespace-nowrap">
                                      <AppBadge variant={riskLabel === "Escalated" || riskLabel === "Overdue" ? "danger" : "warning"}>
                                        {riskLabel}
                                      </AppBadge>
                                    </td>
                                    <td className="py-2 px-3 text-right whitespace-nowrap tabular-nums text-muted">
                                      {row.daysRemaining === null || row.daysRemaining === undefined
                                        ? "—"
                                        : row.daysRemaining < 0
                                          ? `${Math.abs(row.daysRemaining)}d overdue`
                                          : row.daysRemaining === 0
                                            ? "Today"
                                            : `${row.daysRemaining}d left`}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    </div>
                  );
                })()}
                <DashboardEngine
                  metrics={filteredMetrics}
                  kpis={dynamicKpis}
                  isCustomizeOpen={isCustomizeOpen}
                  onCustomizeOpenChange={setIsCustomizeOpen}
                  allCollapsed={allDashboardCollapsed}
                />
              </div>
            )
          )}

          {degradationStage >= DegradationStage.STAGE_3_SEVERE && (
            <div style={{ padding: '20px', background: 'var(--warning-soft)', color: 'var(--warning-text)', borderRadius: '8px', textAlign: 'center', marginTop: '20px', fontSize: '12px', border: '1px solid var(--warning-border)' }}>
              <strong>Stage 3 Auto-Governance Active:</strong> Non-essential charts and activity feeds have been paused to protect core system stability.
            </div>
          )}

          {/* FOOTER */}
          <div style={{ marginTop: '20px', padding: '14px 0', borderTop: '0.5px solid var(--border)', display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ fontSize: '11px', color: 'var(--text3)', fontFamily: 'var(--mono)' }}>Chandak Workspace</div>
            <div style={{ fontSize: '11px', color: 'var(--text3)', fontFamily: 'var(--mono)' }}>Live sync (2m) · IST</div>
            <div style={{ flex: 1 }}></div>
            <div style={{ fontSize: '11px', color: 'var(--text3)', fontFamily: 'var(--mono)' }}>
              Active items in scope: <span style={{ color: 'var(--amber)', fontWeight: 600 }}>{filteredMetrics.length}</span>
            </div>
          </div>

        </div>
        </main>
        <BottomSheet
          open={filtersOpen}
          onOpenChange={setFiltersOpen}
          title="Filters"
          footer={
            <AppButton variant="primary" className="h-12 w-full text-[15px] font-semibold" onClick={() => setFiltersOpen(false)}>
              Show {(filteredMetrics || []).length} items
            </AppButton>
          }
        >
          <div className="flex flex-col gap-5 text-xs">
            <div className="flex flex-col gap-2">
              <span className="text-[12px] font-semibold text-muted">Narrow down</span>
              <div className="flex flex-wrap items-center gap-2">{advancedFilterControls}</div>
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-[12px] font-semibold text-muted">Layout</span>
              <div className="flex flex-wrap items-center gap-2">{layoutControls}</div>
            </div>
          </div>
        </BottomSheet>

        {/* Overview Instant Cross-Entity KPI Drill-Down Dialog */}
        <Dialog open={overviewDrill !== null} onOpenChange={(open) => !open && setOverviewDrill(null)}>
          <DialogContent className="max-w-4xl w-[calc(100vw-2rem)] p-0 overflow-hidden">
            <DialogHeader className="px-4 sm:px-6 pt-5 pb-3 border-b border-border">
              <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
                <DialogTitle className="text-[16px] font-semibold text-foreground flex items-center gap-2">
                  <span>{overviewDrill?.title || ""}</span>
                  <AppBadge variant="info">
                    {overviewDrillFiltered.length} {overviewDrillFiltered.length === 1 ? "record" : "records"}
                  </AppBadge>
                </DialogTitle>
                <div className="flex flex-wrap items-center gap-1.5">
                  {overviewDrillEntities.map(([mod, count]) => (
                    <span
                      key={mod}
                      className="inline-flex items-center rounded-full border border-border bg-sunken/60 px-2.5 py-0.5 text-[11px] font-medium text-subtle"
                    >
                      {mod}: {count}
                    </span>
                  ))}
                </div>
              </div>
              <div className="relative mt-2">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted" />
                <input
                  type="search"
                  value={overviewDrillSearch}
                  onChange={(e) => setOverviewDrillSearch(e.target.value)}
                  placeholder="Filter by code, title, entity, workspace, status, owner…"
                  className="w-full h-9 rounded-lg border border-border bg-sunken/50 pl-8 pr-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
            </DialogHeader>

            <div className="overflow-x-auto max-h-[55vh] overflow-y-auto">
              {overviewDrillFiltered.length === 0 ? (
                <div className="py-12 text-center text-xs text-muted">
                  No matching records under the active Overview filters.
                </div>
              ) : (
                <table className="w-full min-w-[700px] text-left text-xs">
                  <thead className="sticky top-0 bg-sunken border-b border-border text-[11px] text-muted">
                    <tr>
                      <th className="py-2 px-3 font-medium">Entity</th>
                      <th className="py-2 px-3 font-medium">Code & Title</th>
                      <th className="py-2 px-3 font-medium">Status</th>
                      <th className="py-2 px-3 font-medium">Priority</th>
                      <th className="py-2 px-3 font-medium">Owner</th>
                      <th className="py-2 px-3 font-medium">Due date</th>
                      <th className="py-2 px-3 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {overviewDrillFiltered.map((row) => {
                      const effDue = row.effectiveDueDate || row.dueDate;
                      return (
                        <tr
                          key={`${row.module}-${row.id}`}
                          onClick={() => {
                            setOverviewDrill(null);
                            router.push(getRecordHref(row, "/?view=overview"));
                          }}
                          className="hover:bg-surface-hover transition-colors cursor-pointer"
                        >
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center rounded-md border border-border bg-sunken/50 px-2 py-0.5 text-[10.5px] font-medium text-subtle">
                              {row.module}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 max-w-[260px]">
                            <div className="font-semibold text-foreground truncate">{row.title}</div>
                            <div className="text-[10.5px] text-muted truncate">
                              {row.code || "—"} {row.workspaceName ? `· ${row.workspaceName}` : ""}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-medium text-foreground">
                            {row.rawStatus || row.status}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-subtle">
                            {row.priority || "—"}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-subtle">
                            {row.user || "Unassigned"}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className={cn("font-medium", row.isOverdue && "text-danger-text")}>
                              {effDue ? formatTenantDate(effDue) : "—"}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-right">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent-soft-text">
                              Open <ExternalLink className="h-3 w-3" />
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            <DialogFooter className="px-4 sm:px-6 py-3 border-t border-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="text-[11px] text-muted">
                Exact reconciled count matching active Overview filters.
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {overviewDrill?.footerHref && (
                  <AppButton
                    variant="outline"
                    size="sm"
                    rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                    onClick={() => {
                      const href = overviewDrill.footerHref!;
                      setOverviewDrill(null);
                      router.push(href);
                    }}
                  >
                    {overviewDrill.footerLabel || "Open list"}
                  </AppButton>
                )}
                <AppButton variant="primary" size="sm" onClick={() => setOverviewDrill(null)}>
                  Close
                </AppButton>
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      </Profiler>
    </ExperienceProvider>
  );
}
