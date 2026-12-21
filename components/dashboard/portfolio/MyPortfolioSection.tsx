"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Users,
  Calendar,
  Filter,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Layers,
  ArrowRight,
  TrendingUp,
  RefreshCw,
  SlidersHorizontal,
  Flame,
  FileCheck2,
  Ticket,
  FolderKanban,
  CheckSquare,
  ShieldCheck,
  History,
  RotateCcw,
  Sparkles,
  ArrowUpDown
} from "lucide-react";
import { AppCard } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { MultiSelectFilter } from "@/components/ui/MultiSelectFilter";
import { fetchLivePortfolioData, PortfolioItem, PortfolioUser } from "@/lib/actions/portfolioMetrics";
import { PortfolioCharts } from "./PortfolioCharts";
import { PortfolioTables } from "./PortfolioTables";
import { UserComparisonMatrix } from "./UserComparisonMatrix";
import { cn } from "@/lib/utils";
import { computeSafeOnTimeRate, getIstTodayKey, toIstDateKey } from "@/lib/dashboard/kpi-contract";
import { getRecordHref } from "@/lib/dashboard/metric-filters";
import { formatTenantDate } from "@/lib/utils/date-utils";

const SCOPE_OPTIONS = [
  { value: "Tasks", label: "Tasks" },
  { value: "Sub Tasks", label: "Sub Tasks" },
  { value: "Tickets", label: "Tickets" },
  { value: "Requirements", label: "Requirements" },
  { value: "Workspaces", label: "Workspaces" },
];

type DatePreset = "this_week" | "last_week" | "this_month" | "last_month" | "last_30_days" | "custom" | "all";

export function MyPortfolioSection() {
  const router = useRouter();
  // 1. Fetch live portfolio data via TanStack Query
  const { data, isLoading, isFetching, refetch, error } = useQuery({
    queryKey: ["portfolio", "live_metrics"],
    queryFn: async () => {
      const res = await fetchLivePortfolioData();
      if (res.error) throw new Error(res.error);
      return res;
    },
    refetchInterval: 120000,
    staleTime: 60000,
    refetchOnWindowFocus: false,
    refetchIntervalInBackground: false
  });

  const rawItems: PortfolioItem[] = data?.items || [];
  const usersList: PortfolioUser[] = data?.users || [];
  const currentUserId = data?.currentUserId || "";
  const currentUserName = data?.currentUserName || "Current User";
  const canViewTeam = Boolean(data?.canViewTeam);
  const canCompareUsers = Boolean(data?.canCompareUsers);
  const todayIst = data?.istTodayKey || getIstTodayKey();

  // 2. Filter States
  const [datePreset, setDatePreset] = useState<DatePreset>("this_month");
  const [customStartDate, setCustomStartDate] = useState<string>("");
  const [customEndDate, setCustomEndDate] = useState<string>("");

  const [selectedScopes, setSelectedScopes] = useState<string[]>(SCOPE_OPTIONS.map(s => s.value));
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [selectedPriorities, setSelectedPriorities] = useState<string[]>([]);
  const [selectedWorkspaces, setSelectedWorkspaces] = useState<string[]>([]);
  const [dailyTab, setDailyTab] = useState<"due_today" | "overdue" | "completed_today" | "in_progress" | "governance">("due_today");
  const [compareMode, setCompareMode] = useState<boolean>(false);
  const [userInitialized, setUserInitialized] = useState<boolean>(false);

  // Default to selecting the current user initially
  useEffect(() => {
    if (!userInitialized && currentUserId) {
      setSelectedUserIds([currentUserId]);
      setUserInitialized(true);
    }
  }, [currentUserId, userInitialized]);

  // Compute calculated start and end dates based on preset
  const { startDate, endDate } = useMemo(() => {
    const now = new Date();

    if (datePreset === "this_week") {
      const day = now.getDay(); // 0 is Sunday
      const diffToMonday = now.getDate() - day + (day === 0 ? -6 : 1);
      const monday = new Date(now.setDate(diffToMonday));
      monday.setHours(0, 0, 0, 0);
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      sunday.setHours(23, 59, 59, 999);
      return { startDate: monday.toISOString(), endDate: sunday.toISOString() };
    }

    if (datePreset === "last_week") {
      const day = now.getDay();
      const diffToMonday = now.getDate() - day + (day === 0 ? -6 : 1) - 7;
      const lastMonday = new Date(now.setDate(diffToMonday));
      lastMonday.setHours(0, 0, 0, 0);
      const lastSunday = new Date(lastMonday);
      lastSunday.setDate(lastMonday.getDate() + 6);
      lastSunday.setHours(23, 59, 59, 999);
      return { startDate: lastMonday.toISOString(), endDate: lastSunday.toISOString() };
    }

    if (datePreset === "this_month") {
      const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0);
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
      return { startDate: start.toISOString(), endDate: end.toISOString() };
    }

    if (datePreset === "last_month") {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0);
      const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
      return { startDate: start.toISOString(), endDate: end.toISOString() };
    }

    if (datePreset === "last_30_days") {
      const start = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
      return { startDate: start.toISOString(), endDate: new Date().toISOString() };
    }

    if (datePreset === "custom") {
      return {
        startDate: customStartDate ? new Date(`${customStartDate}T00:00:00+05:30`).toISOString() : null,
        endDate: customEndDate ? new Date(`${customEndDate}T23:59:59+05:30`).toISOString() : null
      };
    }

    return { startDate: null, endDate: null }; // "all"
  }, [datePreset, customStartDate, customEndDate]);

  // User Dropdown Options
  const userOptions = useMemo(() => {
    return usersList.map(u => ({
      value: u.id,
      label: u.fullName
    }));
  }, [usersList]);

  // Quick Action: Select Only Me
  const handleSelectMe = () => {
    if (currentUserId) {
      setSelectedUserIds([currentUserId]);
    }
  };

  // Quick Action: Select All Users (only authorized scope)
  const handleSelectAllUsers = () => {
    setSelectedUserIds(usersList.map(u => u.id));
  };

  const workspaceOptions = useMemo(() => {
    const set = new Set<string>();
    rawItems.forEach((i) => { if (i.workspaceName) set.add(i.workspaceName); });
    return Array.from(set).sort().map((w) => ({ value: w, label: w }));
  }, [rawItems]);

  const priorityOptions = [
    { value: "Critical", label: "Critical" },
    { value: "High", label: "High" },
    { value: "Medium", label: "Medium" },
    { value: "Low", label: "Low" },
    { value: "Standard", label: "Standard" },
  ];

  // 3. Filter Items Based on Date Range, Scopes, Users, Priorities, and Workspaces
  const filteredItems = useMemo(() => {
    const sTime = startDate ? new Date(startDate).getTime() : 0;
    const eTime = endDate ? new Date(endDate).getTime() : Number.MAX_SAFE_INTEGER;

    return rawItems.filter(item => {
      if (selectedScopes.length > 0 && !selectedScopes.includes(item.module)) {
        return false;
      }

      if (selectedPriorities.length > 0 && !selectedPriorities.includes(item.priority)) {
        return false;
      }

      if (selectedWorkspaces.length > 0 && (!item.workspaceName || !selectedWorkspaces.includes(item.workspaceName))) {
        return false;
      }

      if (selectedUserIds.length > 0) {
        const matchesUser =
          (item.userId && selectedUserIds.includes(item.userId)) ||
          (item.creatorId && selectedUserIds.includes(item.creatorId));

        if (!matchesUser) return false;
      }

      if (startDate || endDate) {
        const cTime = new Date(item.createdAt).getTime();
        const uTime = new Date(item.updatedAt).getTime();
        const dTime = item.dueDate ? new Date(item.dueDate).getTime() : 0;

        const isCreatedInPeriod = cTime >= sTime && cTime <= eTime;
        const isUpdatedInPeriod = uTime >= sTime && uTime <= eTime;
        const isDueInPeriod = dTime >= sTime && dTime <= eTime;
        const isCurrentlyOverdue = item.isOverdue;

        return isCreatedInPeriod || isUpdatedInPeriod || isDueInPeriod || isCurrentlyOverdue;
      }

      return true;
    });
  }, [rawItems, selectedScopes, selectedPriorities, selectedWorkspaces, selectedUserIds, startDate, endDate]);

  // 4. Point 1 - Segregated KPI Calculations (Strict Live Data)
  const kpis = useMemo(() => {
    const sTime = startDate ? new Date(startDate).getTime() : 0;
    const eTime = endDate ? new Date(endDate).getTime() : Number.MAX_SAFE_INTEGER;

    let createdCount = 0;
    let closedCount = 0;
    let overdueCount = 0;
    let dueNotCompletedCount = 0;
    let activeCount = 0;
    let inReviewCount = 0;
    let onTimeCompletedCount = 0;
    let revisionCount = 0;
    let dueTodayCount = 0;
    let dueThisWeekCount = 0;
    let completedTodayCount = 0;
    let escalatedCount = 0;
    let pendingExtensionsCount = 0;
    let approvedExtensionsCount = 0;

    // Module specific counts for created items
    const createdByModule: Record<string, number> = {
      Tasks: 0,
      "Sub Tasks": 0,
      Tickets: 0,
      Requirements: 0,
      Workspaces: 0
    };

    filteredItems.forEach(item => {
      const cTime = new Date(item.createdAt).getTime();
      const uTime = new Date(item.updatedAt).getTime();
      const isResolved = item.status === "Resolved";
      const isReview = item.status === "Review";

      // Created in period
      if (cTime >= sTime && cTime <= eTime) {
        createdCount++;
        if (createdByModule[item.module] !== undefined) {
          createdByModule[item.module]++;
        }
      }

      // Closed / Resolved in period
      if (isResolved) {
        if (toIstDateKey(item.completedAt || item.updatedAt) === todayIst) {
          completedTodayCount++;
        }
        if (uTime >= sTime && uTime <= eTime) {
          closedCount++;
          if (item.isOnTime) {
            onTimeCompletedCount++;
          }
        }
      } else {
        if (isReview) inReviewCount++;
        else activeCount++;
        if (item.isDueToday) dueTodayCount++;
        if (item.isDueThisWeek) dueThisWeekCount++;
        if (item.isEscalated) escalatedCount++;
      }

      // Overdue
      if (item.isOverdue) {
        overdueCount++;
      }

      // Due But Not Completed in between period
      if (item.dueDate) {
        const dTime = new Date(item.dueDate).getTime();
        if (dTime >= sTime && dTime <= eTime) {
          if (
            (!isResolved && dTime < Date.now()) ||
            (isResolved && item.completedAt && (toIstDateKey(item.completedAt) || "") > (toIstDateKey(item.dueDate) || ""))
          ) {
            dueNotCompletedCount++;
          }
        }
      }

      // Extensions & revisions
      pendingExtensionsCount += Number(item.pendingExtensionCount || 0);
      if (Number(item.approvedExtensionCount || 0) > 0 || item.isExtended) {
        approvedExtensionsCount++;
      }
      if ((item.revisionCount && item.revisionCount > 0) || item.revisedAt || (item.originalDueDate && item.dueDate && item.originalDueDate !== item.dueDate)) {
        revisionCount++;
      }
    });

    const onTimeRate = computeSafeOnTimeRate(onTimeCompletedCount, closedCount);

    return {
      createdCount,
      closedCount,
      completedTodayCount,
      dueTodayCount,
      dueThisWeekCount,
      overdueCount,
      dueNotCompletedCount,
      activeCount,
      inReviewCount,
      onTimeRate,
      escalatedCount,
      pendingExtensionsCount,
      approvedExtensionsCount,
      revisionCount,
      createdByModule
    };
  }, [filteredItems, startDate, endDate, todayIst]);

  const dailyWorkRows = useMemo(() => {
    const base = filteredItems.filter((item) => {
      if (dailyTab === "due_today") return item.status !== "Resolved" && item.isDueToday;
      if (dailyTab === "overdue") return item.isOverdue;
      if (dailyTab === "completed_today") return item.status === "Resolved" && toIstDateKey(item.completedAt || item.updatedAt) === todayIst;
      if (dailyTab === "in_progress") return item.status !== "Resolved";
      return Boolean(item.isEscalated || Number(item.pendingExtensionCount || 0) > 0 || Number(item.approvedExtensionCount || 0) > 0 || item.isExtended);
    });
    return base.slice(0, 20);
  }, [filteredItems, dailyTab, todayIst]);

  const activeUserCount = selectedUserIds.length > 0 ? selectedUserIds.length : usersList.length;

  return (
    <div className="w-full space-y-6 animate-in fade-in duration-150">
      
      {/* SECTION MASTER HEADER & FILTER BAR */}
      <div className="p-5 rounded-lg border border-border shadow-sm theme-card-structural space-y-4">
        
        {/* Top Title & Quick Actions */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            {/* The page title already says "My portfolio": this is the section heading (30 Nov 2026) */}
            <div>
              <h2 className="text-[15px] font-semibold text-foreground">
                User analytics
              </h2>
              <p className="text-[12.5px] text-muted">
                Your own, your team&apos;s and compared workload, with how deadlines were revised over time
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            
            {/* COMPARE MODE TOGGLE BUTTON (only for managers / admins with > 1 authorized user) */}
            {canCompareUsers && (
              <AppButton
                variant={compareMode ? "primary" : "outline"}
                size="sm"
                leftIcon={<ArrowUpDown className="h-4 w-4" />}
                onClick={() => setCompareMode(!compareMode)}
                className={cn(
                  "font-semibold transition-all shadow-sm",
                  compareMode 
                    ? "bg-primary ring-2 ring-ring" 
                    : "border-border hover:border-primary"
                )}
              >
                {compareMode ? "Compare Mode Active" : "Compare Users"}
                {compareMode && (
                  <span className="ml-1.5 px-1.5 py-0.2 bg-sunken text-subtle rounded-full text-[11px]">
                    ON
                  </span>
                )}
              </AppButton>
            )}

            <AppButton
              variant="outline"
              size="sm"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={() => {
                setDatePreset("this_month");
                setCustomStartDate("");
                setCustomEndDate("");
                setSelectedScopes(SCOPE_OPTIONS.map((s) => s.value));
                setSelectedPriorities([]);
                setSelectedWorkspaces([]);
                if (currentUserId) setSelectedUserIds([currentUserId]);
              }}
              className="border-border text-xs"
            >
              Clear filters
            </AppButton>

            {/* LIVE REFRESH BUTTON */}
            <AppButton
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />}
              onClick={() => refetch()}
              className="border-border text-xs"
            >
              Refresh
            </AppButton>

          </div>
        </div>

        <div className="h-px bg-border/50" />

        {/* Granular Filters Bar */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          
          {/* 1. Date Range Preset */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-muted flex items-center gap-1">
              <Calendar className="h-3 w-3 text-accent-soft-text" /> Time window
            </label>
            <select
              value={datePreset}
              onChange={(e) => setDatePreset(e.target.value as DatePreset)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            >
              <option value="this_week">This week (mon - sun)</option>
              <option value="last_week">Last week</option>
              <option value="this_month">This month (current)</option>
              <option value="last_month">Last month</option>
              <option value="last_30_days">Last 30 days rolling</option>
              <option value="custom">Custom date range…</option>
              <option value="all">All time (no constraint)</option>
            </select>
          </div>

          {/* 2. Scope / Entity Filter */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-muted flex items-center gap-1">
              <Layers className="h-3 w-3 text-accent-soft-text" /> Entity scope
            </label>
            <MultiSelectFilter
              options={SCOPE_OPTIONS}
              selectedValues={selectedScopes}
              onChange={setSelectedScopes}
              placeholder="Scope types"
            />
          </div>

          {/* 3. User Selection */}
          <div className="space-y-1.5">
            <div className="flex justify-between items-center">
              <label className="text-[11px] font-semibold text-muted flex items-center gap-1">
                <Users className="h-3 w-3 text-accent-soft-text" /> Selected users
              </label>
              <div className="flex items-center gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={handleSelectMe}
                  className="text-accent-soft-text hover:underline font-semibold"
                >
                  Only me
                </button>
                {canViewTeam && usersList.length > 1 && (
                  <>
                    <span className="text-muted">·</span>
                    <button
                      type="button"
                      onClick={handleSelectAllUsers}
                      className="text-muted hover:text-foreground"
                    >
                      All team ({usersList.length})
                    </button>
                  </>
                )}
              </div>
            </div>
            <MultiSelectFilter
              options={userOptions}
              selectedValues={selectedUserIds}
              onChange={setSelectedUserIds}
              placeholder="Select users"
            />
          </div>

          {/* 4. Active Filter Summary */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-muted flex items-center gap-1">
              <SlidersHorizontal className="h-3 w-3 text-accent-soft-text" /> Filter scope
            </label>
            <div className="p-2 rounded-lg bg-background/60 border border-border text-xs flex items-center justify-between">
              <span className="font-semibold text-foreground truncate max-w-[130px]">
                {filteredItems.length} matching items
              </span>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-accent-soft text-accent-soft-text">
                {activeUserCount} {activeUserCount === 1 ? "User" : "Users"}
              </span>
            </div>
          </div>

        </div>

        {/* Extra Filters: Priority & Workspace */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border/40">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-muted">Priority</label>
            <MultiSelectFilter
              options={priorityOptions}
              selectedValues={selectedPriorities}
              onChange={setSelectedPriorities}
              placeholder="All priorities"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-muted">Workspace</label>
            <MultiSelectFilter
              options={workspaceOptions}
              selectedValues={selectedWorkspaces}
              onChange={setSelectedWorkspaces}
              placeholder="All workspaces"
            />
          </div>
        </div>

        {/* Custom Date Range Pickers (Rendered if 'custom' is active) */}
        {datePreset === "custom" && (
          <div className="pt-3 border-t border-border/40 grid grid-cols-1 sm:grid-cols-2 gap-3 animate-in fade-in duration-300">
            <div>
              <label className="text-[11px] font-semibold text-muted">From date</label>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="w-full mt-1 bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-muted">To date</label>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="w-full mt-1 bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
          </div>
        )}

      </div>

      {/* ERROR WARNING IF ANY */}
      {error && (
        <div className="p-4 rounded-lg bg-danger-soft text-danger-text border border-danger-border text-xs flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>Failed to synchronize live portfolio metrics: {(error as any)?.message || "Unknown error"}</span>
        </div>
      )}

      {/* POINT 4: USER COMPARISON MATRIX (SHOWN WHEN COMPARE MODE IS ACTIVE) */}
      {compareMode && (
        <UserComparisonMatrix
          items={filteredItems}
          users={usersList}
          selectedUserIds={selectedUserIds}
          startDate={startDate}
          endDate={endDate}
        />
      )}

      {/* POINT 1: CLICKABLE SEGREGATED KPI METRIC CARDS (ROUTED DRILL-DOWNS) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        
        {/* KPI 1: CREATED IN PERIOD */}
        <button
          type="button"
          onClick={() => router.push("/workspaces/tasks")}
          className="text-left p-5 rounded-xl border border-border shadow-sm theme-card-structural hover:border-primary/50 relative overflow-hidden flex flex-col justify-between transition-colors cursor-pointer"
        >
          <div className="flex justify-between items-start w-full">
            <div>
              <span className="text-[11px] font-semibold text-muted">Created in period</span>
              <div className="text-3xl font-semibold text-foreground mt-1 tracking-tight tabular-nums">
                {kpis.createdCount}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-accent-soft text-accent-soft-text">
              <Sparkles className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-border/40 w-full flex items-center justify-between text-[11px]">
            <span className="text-muted">{kpis.createdByModule.Tasks} tasks · {kpis.createdByModule["Sub Tasks"]} sub · {kpis.createdByModule.Tickets} tkt</span>
            <ArrowRight className="h-3.5 w-3.5 text-muted" />
          </div>
        </button>

        {/* KPI 2: CLOSED / COMPLETED IN PERIOD */}
        <button
          type="button"
          onClick={() => router.push("/deliverables?slice=on_time&title=Completed")}
          className="text-left p-5 rounded-xl border border-border shadow-sm theme-card-structural hover:border-success-border relative overflow-hidden flex flex-col justify-between transition-colors cursor-pointer"
        >
          <div className="flex justify-between items-start w-full">
            <div>
              <span className="text-[11px] font-semibold text-success-text">Closed / completed</span>
              <div className="text-3xl font-semibold text-success-text mt-1 tracking-tight tabular-nums">
                {kpis.closedCount}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-success-soft text-success-text">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-border/40 w-full flex items-center justify-between text-xs">
            <span className="text-muted flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-success-text" /> On-time rate
            </span>
            <span className="font-semibold text-foreground tabular-nums">
              {kpis.onTimeRate === null ? "—" : `${kpis.onTimeRate}%`}
            </span>
          </div>
        </button>

        {/* KPI 3: OVERDUE TASK COUNT */}
        <button
          type="button"
          onClick={() => router.push("/workspaces/tasks?slice=overdue")}
          className="text-left p-5 rounded-xl border border-border shadow-sm theme-card-structural hover:border-danger-border relative overflow-hidden flex flex-col justify-between transition-colors cursor-pointer"
        >
          <div className="flex justify-between items-start w-full">
            <div>
              <span className="text-[11px] font-semibold text-danger-text">Currently overdue</span>
              <div className="text-3xl font-semibold text-danger-text mt-1 tracking-tight tabular-nums">
                {kpis.overdueCount}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-danger-soft text-danger-text">
              <AlertTriangle className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-border/40 w-full flex items-center justify-between text-xs">
            <span className="text-muted">{kpis.dueTodayCount} due today · {kpis.dueThisWeekCount} this week</span>
            <ArrowRight className="h-3.5 w-3.5 text-danger-text" />
          </div>
        </button>

        {/* KPI 4: ESCALATIONS & EXTENSIONS */}
        <button
          type="button"
          onClick={() => router.push("/workspaces/approvals")}
          className="text-left p-5 rounded-xl border border-border shadow-sm theme-card-structural hover:border-warning-border relative overflow-hidden flex flex-col justify-between transition-colors cursor-pointer"
        >
          <div className="flex justify-between items-start w-full">
            <div>
              <span className="text-[11px] font-semibold text-warning-text">Escalated / ext. pending</span>
              <div className="text-3xl font-semibold text-warning-text mt-1 tracking-tight tabular-nums">
                {kpis.escalatedCount} / {kpis.pendingExtensionsCount}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-warning-soft text-warning-text">
              <Clock className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-border/40 w-full flex items-center justify-between text-xs">
            <span className="text-muted">Approved ext.: <strong className="text-foreground">{kpis.approvedExtensionsCount}</strong></span>
            <ArrowRight className="h-3.5 w-3.5 text-warning-text" />
          </div>
        </button>

      </div>

      {/* MY DAILY WORK CENTRE */}
      <AppCard className="p-4 sm:p-5 border border-border shadow-sm theme-card-structural space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[14px] font-semibold text-foreground">My daily work centre</h3>
            <p className="text-xs text-muted">Live IST ({todayIst}) schedule, overdue risks, escalations, and deadline extensions</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              ["due_today", `Due today (${kpis.dueTodayCount})`],
              ["overdue", `Overdue (${kpis.overdueCount})`],
              ["completed_today", `Completed today (${kpis.completedTodayCount})`],
              ["in_progress", `Open (${kpis.activeCount + kpis.inReviewCount})`],
              ["governance", `Escalations / ext.`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDailyTab(key)}
                className={cn(
                  "rounded-full px-3 py-1 text-[11.5px] font-semibold border transition-colors",
                  dailyTab === key
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-surface text-muted border-border hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          {dailyWorkRows.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted">
              No items in this view for the selected filters.
            </div>
          ) : (
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[11px] text-muted">
                  <th className="py-2 pr-3 font-semibold">Code</th>
                  <th className="py-2 pr-3 font-semibold">Title</th>
                  <th className="py-2 pr-3 font-semibold">Workspace</th>
                  <th className="py-2 pr-3 font-semibold">Priority</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 pr-3 font-semibold">Original / effective due</th>
                  <th className="py-2 pr-3 font-semibold">Days left</th>
                  <th className="py-2 font-semibold">Owner</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {dailyWorkRows.map((row) => (
                  <tr
                    key={`${row.module}-${row.id}`}
                    onClick={() => router.push(getRecordHref(row, "/?view=portfolio"))}
                    className="cursor-pointer hover:bg-surface-hover transition-colors"
                  >
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-muted whitespace-nowrap">{row.code || "—"}</td>
                    <td className="py-2.5 pr-3 font-medium text-foreground max-w-[260px] truncate">{row.title}</td>
                    <td className="py-2.5 pr-3 text-muted whitespace-nowrap">{row.workspaceName || row.module}</td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <AppBadge variant={row.priority === "Critical" ? "danger" : row.priority === "High" ? "warning" : "neutral"}>
                        {row.priority}
                      </AppBadge>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span className="text-foreground">{row.rawStatus}</span>
                      {row.isEscalated && <span className="ml-1.5 rounded bg-danger-soft text-danger-text px-1.5 py-0.5 text-[10px] font-semibold">Escalated</span>}
                      {Number(row.pendingExtensionCount || 0) > 0 && <span className="ml-1.5 rounded bg-warning-soft text-warning-text px-1.5 py-0.5 text-[10px] font-semibold">Ext. pending</span>}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums text-muted">
                      {row.originalDueDate ? formatTenantDate(row.originalDueDate) : "—"}
                      {row.isExtended && row.effectiveDueDate && (
                        <span className="text-foreground font-semibold"> → {formatTenantDate(row.effectiveDueDate)}</span>
                      )}
                    </td>
                    <td className={cn("py-2.5 pr-3 whitespace-nowrap tabular-nums font-semibold", row.isOverdue ? "text-danger-text" : "text-foreground")}>
                      {row.status === "Resolved"
                        ? "Done"
                        : row.daysRemaining === null || row.daysRemaining === undefined
                          ? "—"
                          : row.daysRemaining < 0
                            ? `${Math.abs(row.daysRemaining)}d overdue`
                            : row.daysRemaining === 0
                              ? "Today"
                              : `${row.daysRemaining}d left`}
                    </td>
                    <td className="py-2.5 text-muted whitespace-nowrap">{row.userName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </AppCard>

      {/* POINT 2: VISUAL CHARTS (STATUS-WISE & PRIORITY-WISE MATRIX) */}
      <PortfolioCharts items={filteredItems} />

      {/* POINT 3 & 5: DETAILED TABLES (OVERDUE, DUE NOT COMPLETED & TIMELINE REVISIONS) */}
      <PortfolioTables
        items={filteredItems}
        startDate={startDate}
        endDate={endDate}
      />

    </div>
  );
}
