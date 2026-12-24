"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import {
  Users,
  Calendar,
  AlertTriangle,
  Clock,
  Layers,
  ArrowRight,
  RefreshCw,
  RotateCcw,
  ArrowUpDown,
  Search,
  ShieldAlert,
  CalendarClock,
  CheckCircle2,
  Flame,
  ExternalLink,
} from "lucide-react";
import { AppCard } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { MultiSelectFilter } from "@/components/ui/MultiSelectFilter";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  fetchLivePortfolioData,
  type PortfolioItem,
  type PortfolioUser,
} from "@/lib/actions/portfolioMetrics";
import { PortfolioCharts } from "./PortfolioCharts";
import { PortfolioTables } from "./PortfolioTables";
import { UserComparisonMatrix } from "./UserComparisonMatrix";
import { cn } from "@/lib/utils";
import {
  computeSafeOnTimeRate,
  getIstDaysRemaining,
  getIstTodayKey,
  toIstDateKey,
} from "@/lib/dashboard/kpi-contract";
import { getRecordHref } from "@/lib/dashboard/metric-filters";
import { formatTenantDate } from "@/lib/utils/date-utils";

const SCOPE_OPTIONS = [
  { value: "Tasks", label: "Tasks" },
  { value: "Sub Tasks", label: "Sub Tasks" },
  { value: "Tickets", label: "Tickets" },
  { value: "Requirements", label: "Requirements" },
  { value: "Workspaces", label: "Workspaces" },
];

const PRIORITY_OPTIONS = [
  { value: "Critical", label: "Critical" },
  { value: "High", label: "High" },
  { value: "Medium", label: "Medium" },
  { value: "Low", label: "Low" },
  { value: "Standard", label: "Standard" },
];

type DatePreset =
  | "this_week"
  | "last_week"
  | "this_month"
  | "last_month"
  | "last_30_days"
  | "custom"
  | "all";

type DailyWorkTab =
  | "due_today"
  | "overdue"
  | "completed_today"
  | "awaiting"
  | "upcoming"
  | "updated";

type EscalationFilter = "all" | "escalated" | "resolved" | "none";
type ExtensionFilter = "all" | "pending" | "approved" | "rejected" | "none";

type PortfolioKpiKey =
  | "total"
  | "not_started"
  | "in_progress"
  | "completed"
  | "pending"
  | "overdue"
  | "due_today"
  | "due_this_week"
  | "upcoming_14d"
  | "blocked"
  | "awaiting_action"
  | "escalated"
  | "approved_ext"
  | "pending_ext";

const KPI_LABELS: Record<PortfolioKpiKey, string> = {
  total: "Total assigned workload",
  not_started: "Not started",
  in_progress: "In progress",
  completed: "Completed",
  pending: "Pending",
  overdue: "Overdue",
  due_today: "Due today",
  due_this_week: "Due this week",
  upcoming_14d: "Upcoming (14d)",
  blocked: "Blocked",
  awaiting_action: "Awaiting action",
  escalated: "Escalated",
  approved_ext: "Approved extensions",
  pending_ext: "Pending extension requests",
};

function matchesPortfolioKpi(
  item: PortfolioItem,
  key: PortfolioKpiKey,
  todayIst: string
): boolean {
  const isResolved = item.status === "Resolved";
  switch (key) {
    case "total":
      return true;
    case "completed":
      return isResolved;
    case "pending":
      return !isResolved;
    case "not_started":
      return !isResolved && isNotStartedItem(item);
    case "in_progress":
      return !isResolved && isInProgressItem(item);
    case "overdue":
      return !isResolved && Boolean(item.isOverdue);
    case "due_today":
      return !isResolved && Boolean(item.isDueToday);
    case "due_this_week":
      return !isResolved && Boolean(item.isDueThisWeek);
    case "upcoming_14d": {
      if (isResolved) return false;
      const rem = getIstDaysRemaining(item.effectiveDueDate || item.dueDate, todayIst);
      return rem !== null && rem >= 0 && rem <= 14;
    }
    case "blocked":
      return !isResolved && isBlockedItem(item);
    case "awaiting_action":
      return !isResolved && isAwaitingMyAction(item);
    case "escalated":
      return !isResolved && Boolean(item.isEscalated);
    case "approved_ext":
      return Number(item.approvedExtensionCount || 0) > 0 || Boolean(item.isExtended);
    case "pending_ext":
      return Number(item.pendingExtensionCount || 0) > 0;
  }
}

function isBlockedItem(item: PortfolioItem): boolean {
  const s = String(item.rawStatus || "").toLowerCase();
  return item.status !== "Resolved" && (s.includes("hold") || s.includes("block"));
}

function isAwaitingMyAction(item: PortfolioItem): boolean {
  if (item.status === "Resolved") return false;
  return Boolean(
    item.status === "Review" ||
      item.isEscalated ||
      Number(item.pendingExtensionCount || 0) > 0 ||
      isBlockedItem(item)
  );
}

function isInProgressItem(item: PortfolioItem): boolean {
  if (item.status === "Resolved") return false;
  if (item.lifecycle === "not_started") return false;
  const s = String(item.rawStatus || "").toLowerCase();
  if (!item.lifecycle && (s === "new" || s === "to do" || s === "open" || s === "assigned" || s === "planning")) {
    return false;
  }
  return true;
}

function isNotStartedItem(item: PortfolioItem): boolean {
  if (item.status === "Resolved") return false;
  return !isInProgressItem(item);
}

function relativeTimeLabel(iso?: string | null): string {
  if (!iso) return "—";
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 0) return formatTenantDate(iso);
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return formatTenantDate(iso);
}

export function MyPortfolioSection() {
  const router = useRouter();

  const forceFreshRef = React.useRef(false);
  const { data, isLoading, isFetching, refetch, error } = useQuery({
    queryKey: ["portfolio", "live_metrics"],
    queryFn: async () => {
      const fresh = forceFreshRef.current;
      forceFreshRef.current = false;
      // Use GET API route so My Portfolio never waits in Next.js's serial Server Action queue
      const res = await fetch(fresh ? "/api/dashboard/portfolio?fresh=1" : "/api/dashboard/portfolio", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || json.error) throw new Error(json.error || `HTTP ${res.status}`);
      return json;
    },
    refetchInterval: 120000,
    staleTime: 60000,
    refetchOnWindowFocus: false,
    refetchIntervalInBackground: false,
  });

  const rawItems: PortfolioItem[] = data?.items || [];
  const usersList: PortfolioUser[] = data?.users || [];
  const currentUserId = data?.currentUserId || "";
  const currentUserName = data?.currentUserName || "Current User";
  const canViewTeam = Boolean(data?.canViewTeam);
  const canCompareUsers = Boolean(data?.canCompareUsers);
  const todayIst = data?.istTodayKey || getIstTodayKey();

  // Filter States
  const [datePreset, setDatePreset] = useState<DatePreset>("this_month");
  const [customStartDate, setCustomStartDate] = useState<string>("");
  const [customEndDate, setCustomEndDate] = useState<string>("");
  const [selectedScopes, setSelectedScopes] = useState<string[]>(SCOPE_OPTIONS.map((s) => s.value));
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [selectedPriorities, setSelectedPriorities] = useState<string[]>([]);
  const [selectedWorkspaces, setSelectedWorkspaces] = useState<string[]>([]);
  const [escalationFilter, setEscalationFilter] = useState<EscalationFilter>("all");
  const [extensionFilter, setExtensionFilter] = useState<ExtensionFilter>("all");
  const [dailyTab, setDailyTab] = useState<DailyWorkTab>("due_today");
  const [dailySearch, setDailySearch] = useState<string>("");
  const [compareMode, setCompareMode] = useState<boolean>(false);
  const [userInitialized, setUserInitialized] = useState<boolean>(false);
  const [drillKpi, setDrillKpi] = useState<PortfolioKpiKey | null>(null);
  const [drillSearch, setDrillSearch] = useState<string>("");

  useEffect(() => {
    if (!userInitialized && currentUserId) {
      setSelectedUserIds([currentUserId]);
      setUserInitialized(true);
    }
  }, [currentUserId, userInitialized]);

  const { startDate, endDate } = useMemo(() => {
    const now = new Date();
    if (datePreset === "this_week") {
      const copy = new Date(now);
      const day = copy.getDay();
      const diffToMonday = copy.getDate() - day + (day === 0 ? -6 : 1);
      const monday = new Date(copy.setDate(diffToMonday));
      monday.setHours(0, 0, 0, 0);
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      sunday.setHours(23, 59, 59, 999);
      return { startDate: monday.toISOString(), endDate: sunday.toISOString() };
    }
    if (datePreset === "last_week") {
      const copy = new Date(now);
      const day = copy.getDay();
      const diffToMonday = copy.getDate() - day + (day === 0 ? -6 : 1) - 7;
      const lastMonday = new Date(copy.setDate(diffToMonday));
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
      return { startDate: start.toISOString(), endDate: now.toISOString() };
    }
    if (datePreset === "custom") {
      return {
        startDate: customStartDate ? new Date(`${customStartDate}T00:00:00+05:30`).toISOString() : null,
        endDate: customEndDate ? new Date(`${customEndDate}T23:59:59+05:30`).toISOString() : null,
      };
    }
    return { startDate: null, endDate: null };
  }, [datePreset, customStartDate, customEndDate]);

  const userOptions = useMemo(
    () => usersList.map((u) => ({ value: u.id, label: u.fullName })),
    [usersList]
  );

  const workspaceOptions = useMemo(() => {
    const set = new Set<string>();
    rawItems.forEach((i) => {
      if (i.workspaceName) set.add(i.workspaceName);
    });
    return Array.from(set)
      .sort((a, b) => a.localeCompare(b))
      .map((w) => ({ value: w, label: w }));
  }, [rawItems]);

  const handleResetFilters = () => {
    setDatePreset("this_month");
    setCustomStartDate("");
    setCustomEndDate("");
    setSelectedScopes(SCOPE_OPTIONS.map((s) => s.value));
    setSelectedPriorities([]);
    setSelectedWorkspaces([]);
    setEscalationFilter("all");
    setExtensionFilter("all");
    setDailySearch("");
    if (currentUserId) setSelectedUserIds([currentUserId]);
  };

  // Filtered items matching ALL active filters
  const filteredItems = useMemo(() => {
    const sTime = startDate ? new Date(startDate).getTime() : 0;
    const eTime = endDate ? new Date(endDate).getTime() : Number.MAX_SAFE_INTEGER;

    return rawItems.filter((item) => {
      if (selectedScopes.length > 0 && !selectedScopes.includes(item.module)) return false;
      if (selectedPriorities.length > 0 && !selectedPriorities.includes(item.priority)) return false;
      if (
        selectedWorkspaces.length > 0 &&
        (!item.workspaceName || !selectedWorkspaces.includes(item.workspaceName))
      ) {
        return false;
      }

      if (selectedUserIds.length > 0) {
        const matchesUser =
          (item.userId && selectedUserIds.includes(item.userId)) ||
          (item.creatorId && selectedUserIds.includes(item.creatorId));
        if (!matchesUser) return false;
      }

      if (escalationFilter === "escalated" && !item.isEscalated) return false;
      if (escalationFilter === "resolved" && String(item.escalationStatus || "").toLowerCase() !== "resolved") return false;
      if (escalationFilter === "none" && (item.isEscalated || item.escalationStatus)) return false;

      if (extensionFilter === "pending" && Number(item.pendingExtensionCount || 0) === 0) return false;
      if (extensionFilter === "approved" && Number(item.approvedExtensionCount || 0) === 0 && !item.isExtended) return false;
      if (extensionFilter === "rejected" && Number(item.rejectedExtensionCount || 0) === 0) return false;
      if (
        extensionFilter === "none" &&
        (Number(item.pendingExtensionCount || 0) > 0 ||
          Number(item.approvedExtensionCount || 0) > 0 ||
          Number(item.rejectedExtensionCount || 0) > 0 ||
          item.isExtended)
      ) {
        return false;
      }

      if (startDate || endDate) {
        const cTime = new Date(item.createdAt).getTime();
        const uTime = new Date(item.updatedAt).getTime();
        const dTime = item.dueDate ? new Date(item.dueDate).getTime() : 0;
        const isRelevant =
          (cTime >= sTime && cTime <= eTime) ||
          (uTime >= sTime && uTime <= eTime) ||
          (dTime >= sTime && dTime <= eTime) ||
          item.isOverdue ||
          item.isDueToday ||
          Number(item.pendingExtensionCount || 0) > 0 ||
          Boolean(item.isEscalated);
        if (!isRelevant) return false;
      }

      return true;
    });
  }, [
    rawItems,
    selectedScopes,
    selectedPriorities,
    selectedWorkspaces,
    selectedUserIds,
    escalationFilter,
    extensionFilter,
    startDate,
    endDate,
  ]);

  // Complete 14 Personal KPIs + Performance Metrics
  const stats = useMemo(() => {
    const sTime = startDate ? new Date(startDate).getTime() : 0;
    const eTime = endDate ? new Date(endDate).getTime() : Number.MAX_SAFE_INTEGER;

    let notStarted = 0;
    let inProgress = 0;
    let completed = 0;
    let completedInPeriod = 0;
    let completedToday = 0;
    let onTimeCompleted = 0;
    let delayedCompleted = 0;
    let completionDaysSum = 0;
    let completionDaysCount = 0;
    let pending = 0;
    let overdue = 0;
    let dueToday = 0;
    let dueThisWeek = 0;
    let upcoming14d = 0;
    let blocked = 0;
    let awaitingAction = 0;
    let escalated = 0;
    let approvedExtTasks = 0;
    let pendingExtRequests = 0;

    filteredItems.forEach((item) => {
      const isResolved = item.status === "Resolved";

      if (isResolved) {
        completed++;
        const compIso = item.completedAt || item.updatedAt;
        const compKey = toIstDateKey(compIso);
        if (compKey === todayIst) completedToday++;

        const compTime = new Date(compIso).getTime();
        if (compTime >= sTime && compTime <= eTime) {
          completedInPeriod++;
          if (item.isOnTime) onTimeCompleted++;
          else delayedCompleted++;
        }

        const startMs = new Date(item.createdAt).getTime();
        if (!Number.isNaN(startMs) && !Number.isNaN(compTime) && compTime >= startMs) {
          completionDaysSum += (compTime - startMs) / (1000 * 3600 * 24);
          completionDaysCount++;
        }
      } else {
        pending++;
        if (isNotStartedItem(item)) notStarted++;
        else inProgress++;

        if (item.isOverdue) overdue++;
        if (item.isDueToday) dueToday++;
        if (item.isDueThisWeek) dueThisWeek++;

        const rem = getIstDaysRemaining(item.effectiveDueDate || item.dueDate, todayIst);
        if (rem !== null && rem >= 0 && rem <= 14) upcoming14d++;

        if (isBlockedItem(item)) blocked++;
        if (isAwaitingMyAction(item)) awaitingAction++;
        if (item.isEscalated) escalated++;
      }

      if (Number(item.approvedExtensionCount || 0) > 0 || item.isExtended) approvedExtTasks++;
      pendingExtRequests += Number(item.pendingExtensionCount || 0);
    });

    const onTimeRate = computeSafeOnTimeRate(onTimeCompleted, completedInPeriod);
    const avgCompletionDays =
      completionDaysCount > 0 ? Math.round((completionDaysSum / completionDaysCount) * 10) / 10 : null;

    // Weekly trend (last 4 rolling weeks of completions in IST)
    const nowMs = Date.now();
    const weekBuckets = [
      { name: "W-3", onTime: 0, delayed: 0 },
      { name: "W-2", onTime: 0, delayed: 0 },
      { name: "W-1", onTime: 0, delayed: 0 },
      { name: "This Wk", onTime: 0, delayed: 0 },
    ];
    filteredItems.forEach((item) => {
      if (item.status !== "Resolved") return;
      const compMs = new Date(item.completedAt || item.updatedAt).getTime();
      if (Number.isNaN(compMs)) return;
      const daysAgo = Math.floor((nowMs - compMs) / (1000 * 3600 * 24));
      if (daysAgo < 0 || daysAgo >= 28) return;
      const idx = 3 - Math.floor(daysAgo / 7);
      if (idx >= 0 && idx <= 3) {
        if (item.isOnTime) weekBuckets[idx].onTime++;
        else weekBuckets[idx].delayed++;
      }
    });

    return {
      total: filteredItems.length,
      notStarted,
      inProgress,
      completed,
      completedInPeriod,
      completedToday,
      onTimeCompleted,
      delayedCompleted,
      onTimeRate,
      avgCompletionDays,
      pending,
      overdue,
      dueToday,
      dueThisWeek,
      upcoming14d,
      blocked,
      awaitingAction,
      escalated,
      approvedExtTasks,
      pendingExtRequests,
      weekBuckets,
    };
  }, [filteredItems, startDate, endDate, todayIst]);

  // Actionable Daily Work rows
  const dailyRows = useMemo(() => {
    const q = dailySearch.trim().toLowerCase();
    const base = filteredItems.filter((item) => {
      if (dailyTab === "due_today" && !(item.status !== "Resolved" && item.isDueToday)) return false;
      if (dailyTab === "overdue" && !item.isOverdue) return false;
      if (
        dailyTab === "completed_today" &&
        !(item.status === "Resolved" && toIstDateKey(item.completedAt || item.updatedAt) === todayIst)
      ) {
        return false;
      }
      if (dailyTab === "awaiting" && !isAwaitingMyAction(item)) return false;
      if (dailyTab === "upcoming") {
        const rem = getIstDaysRemaining(item.effectiveDueDate || item.dueDate, todayIst);
        if (item.status === "Resolved" || rem === null || rem < 0 || rem > 14) return false;
      }
      if (q) {
        const hay = `${item.code || ""} ${item.title} ${item.workspaceName || ""} ${item.userName} ${item.rawStatus}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (dailyTab === "updated") {
      return [...base]
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, 25);
    }
    return [...base]
      .sort((a, b) => {
        const aRem = a.daysRemaining ?? 9999;
        const bRem = b.daysRemaining ?? 9999;
        return aRem - bRem;
      })
      .slice(0, 25);
  }, [filteredItems, dailyTab, dailySearch, todayIst]);

  // Personal Action Centre rows (urgent items needing action)
  const actionItems = useMemo(() => {
    return filteredItems
      .filter(
        (item) =>
          item.status !== "Resolved" &&
          (item.isEscalated ||
            Number(item.pendingExtensionCount || 0) > 0 ||
            isBlockedItem(item) ||
            item.status === "Review")
      )
      .sort((a, b) => {
        const score = (x: PortfolioItem) =>
          (x.isEscalated ? 100 : 0) +
          (Number(x.pendingExtensionCount || 0) > 0 ? 80 : 0) +
          (isBlockedItem(x) ? 60 : 0) +
          (x.isOverdue ? 40 : 0);
        return score(b) - score(a);
      })
      .slice(0, 6);
  }, [filteredItems]);

  // Escalations & Date Extensions rows
  const governanceRows = useMemo(() => {
    return filteredItems
      .filter(
        (item) =>
          item.isEscalated ||
          Boolean(item.escalationStatus) ||
          Number(item.pendingExtensionCount || 0) > 0 ||
          Number(item.approvedExtensionCount || 0) > 0 ||
          Number(item.rejectedExtensionCount || 0) > 0 ||
          item.isExtended
      )
      .slice(0, 6);
  }, [filteredItems]);

  const pct = (n: number) => (stats.total > 0 ? `${Math.round((n / stats.total) * 100)}%` : "0%");
  const openTrackCount = Math.max(0, stats.pending - stats.overdue);

  const route = (href: string) => router.push(href);

  const buildTasksDrillHref = (extra: Record<string, string>) => {
    const qs = new URLSearchParams();
    Object.entries(extra).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    if (selectedUserIds.length > 0 && selectedUserIds.length < Math.max(2, usersList.length)) {
      qs.set("assignee", selectedUserIds.join(","));
    }
    if (selectedPriorities.length > 0) {
      qs.set("priority", selectedPriorities.join(","));
    }
    qs.set("returnTo", "/");
    return `/workspaces/tasks?${qs.toString()}`;
  };

  const buildDeliverablesDrillHref = (slice: string, title: string) => {
    const qs = new URLSearchParams({ slice, title, returnTo: "/" });
    return `/deliverables?${qs.toString()}`;
  };

  // Exact reconciled drill-down records using the SAME predicate as KPI counters
  const drillRows = useMemo(() => {
    if (!drillKpi) return [];
    const q = drillSearch.trim().toLowerCase();
    return filteredItems
      .filter((item) => matchesPortfolioKpi(item, drillKpi, todayIst))
      .filter((item) => {
        if (!q) return true;
        const hay = `${item.module} ${item.code || ""} ${item.title} ${item.workspaceName || ""} ${item.userName} ${item.rawStatus} ${item.priority}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        const aRem = a.daysRemaining ?? 9999;
        const bRem = b.daysRemaining ?? 9999;
        return aRem - bRem;
      });
  }, [drillKpi, drillSearch, filteredItems, todayIst]);

  const drillEntityCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of drillRows) {
      map.set(r.module, (map.get(r.module) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [drillRows]);

  const drillExternalLink = useMemo(() => {
    if (!drillKpi) return null;
    if (drillKpi === "pending_ext") {
      return { label: "Open Approvals", href: "/workspaces/approvals?returnTo=%2F" };
    }
    const map: Partial<Record<PortfolioKpiKey, Record<string, string>>> = {
      not_started: { kpi: "Open" },
      in_progress: { kpi: "In Progress" },
      completed: { kpi: "Completed" },
      pending: { kpi: "Pending" },
      overdue: { due: "OVERDUE" },
      due_today: { due: "TODAY" },
      due_this_week: { due: "THIS_WEEK" },
      upcoming_14d: { due: "NEXT14" },
      blocked: { escalated: "1" },
      escalated: { escalated: "1" },
      approved_ext: { due: "EXTENDED" },
    };
    const params = map[drillKpi];
    if (params) {
      return { label: "Open Workspace tasks", href: buildTasksDrillHref(params) };
    }
    if (drillKpi === "awaiting_action") {
      return { label: "Open Deliverables", href: buildDeliverablesDrillHref("pending_approval", "Awaiting action") };
    }
    return { label: "Open Workspace tasks", href: buildTasksDrillHref({}) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drillKpi, selectedUserIds, selectedPriorities, usersList.length]);

  return (
    <div className="w-full space-y-4 animate-in fade-in duration-150">
      {/* 1. COMPACT FILTER RIBBON */}
      <div className="rounded-xl border border-border bg-surface p-3 sm:p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[14.5px] font-semibold text-foreground">
              Personal daily command centre
            </h2>
            <p className="text-[11.5px] text-muted">
              Business date: {formatTenantDate(todayIst)} (IST) · Click any KPI or row to drill into its record
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canCompareUsers && (
              <AppButton
                variant={compareMode ? "primary" : "outline"}
                size="sm"
                leftIcon={<ArrowUpDown className="h-3.5 w-3.5" />}
                onClick={() => setCompareMode((p) => !p)}
              >
                {compareMode ? "Compare: On" : "Compare users"}
              </AppButton>
            )}
            <AppButton
              variant="outline"
              size="sm"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={handleResetFilters}
            >
              Reset filters
            </AppButton>
            <AppButton
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />}
              onClick={() => {
                forceFreshRef.current = true;
                refetch();
              }}
            >
              Refresh
            </AppButton>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5 pt-2 border-t border-border/60">
          <div>
            <label className="text-[11px] font-medium text-muted flex items-center gap-1 mb-1">
              <Calendar className="h-3 w-3" /> Time window
            </label>
            <select
              value={datePreset}
              onChange={(e) => setDatePreset(e.target.value as DatePreset)}
              className="w-full h-9 rounded-lg border border-border bg-sunken/60 px-2.5 text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            >
              <option value="this_month">This month</option>
              <option value="this_week">This week</option>
              <option value="last_week">Last week</option>
              <option value="last_month">Last month</option>
              <option value="last_30_days">Last 30 days</option>
              <option value="custom">Custom range…</option>
              <option value="all">All time</option>
            </select>
          </div>

          <div>
            <label className="text-[11px] font-medium text-muted flex items-center gap-1 mb-1">
              <Layers className="h-3 w-3" /> Entity scope
            </label>
            <MultiSelectFilter
              options={SCOPE_OPTIONS}
              selectedValues={selectedScopes}
              onChange={setSelectedScopes}
              placeholder="All scopes"
            />
          </div>

          <div>
            <label className="text-[11px] font-medium text-muted mb-1 block">Workspace</label>
            <MultiSelectFilter
              options={workspaceOptions}
              selectedValues={selectedWorkspaces}
              onChange={setSelectedWorkspaces}
              placeholder="All workspaces"
            />
          </div>

          <div>
            <label className="text-[11px] font-medium text-muted mb-1 block">Priority</label>
            <MultiSelectFilter
              options={PRIORITY_OPTIONS}
              selectedValues={selectedPriorities}
              onChange={setSelectedPriorities}
              placeholder="All priorities"
            />
          </div>

          <div>
            <label className="text-[11px] font-medium text-muted mb-1 block">Escalation</label>
            <select
              value={escalationFilter}
              onChange={(e) => setEscalationFilter(e.target.value as EscalationFilter)}
              className="w-full h-9 rounded-lg border border-border bg-sunken/60 px-2.5 text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            >
              <option value="all">All</option>
              <option value="escalated">Active escalated</option>
              <option value="resolved">Resolved escalation</option>
              <option value="none">Not escalated</option>
            </select>
          </div>

          <div>
            <label className="text-[11px] font-medium text-muted mb-1 block">Extension</label>
            <select
              value={extensionFilter}
              onChange={(e) => setExtensionFilter(e.target.value as ExtensionFilter)}
              className="w-full h-9 rounded-lg border border-border bg-sunken/60 px-2.5 text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            >
              <option value="all">All</option>
              <option value="pending">Pending approval</option>
              <option value="approved">Approved extended</option>
              <option value="rejected">Rejected</option>
              <option value="none">No extension</option>
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-medium text-muted flex items-center gap-1">
                <Users className="h-3 w-3" /> User
              </label>
              <span className="flex items-center gap-1 text-[10.5px]">
                <AppButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-auto p-0 text-[10.5px] font-semibold text-accent-soft-text"
                  onClick={() => currentUserId && setSelectedUserIds([currentUserId])}
                >
                  Me
                </AppButton>
                {canViewTeam && usersList.length > 1 && (
                  <>
                    <span className="text-muted">·</span>
                    <AppButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-auto p-0 text-[10.5px] text-muted hover:text-foreground"
                      onClick={() => setSelectedUserIds(usersList.map((u) => u.id))}
                    >
                      All ({usersList.length})
                    </AppButton>
                  </>
                )}
              </span>
            </div>
            <MultiSelectFilter
              options={userOptions}
              selectedValues={selectedUserIds}
              onChange={setSelectedUserIds}
              placeholder="Select user"
            />
          </div>
        </div>

        {datePreset === "custom" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border/60">
            <div>
              <label className="text-[11px] font-medium text-muted block mb-1">From date</label>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs text-foreground"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-muted block mb-1">To date</label>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs text-foreground"
              />
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-danger-soft text-danger-text border border-danger-border text-xs flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>Failed to load portfolio metrics: {(error as any)?.message || "Unknown error"}</span>
        </div>
      )}

      {/* 2. HERO + ALL 14 PERSONAL KPIs (100% RECONCILED INSTANT DRILL-DOWN) */}
      <section aria-label="Personal portfolio summary" className="app-hero rounded-2xl p-4 sm:p-5 text-white grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-5 items-center">
        <button
          type="button"
          onClick={() => {
            setDrillSearch("");
            setDrillKpi("total");
          }}
          className="text-left rounded-xl p-1 -m-1 transition-all hover:brightness-110 cursor-pointer"
          title="Click to inspect all matching records across Tasks, Tickets, Requirements & Workspaces"
        >
          <span className="text-[12px] app-hero-muted">Total assigned workload</span>
          <div className="text-[38px] font-extrabold leading-tight tracking-[-0.03em] tabular-nums mt-0.5">
            {isLoading ? "…" : stats.total}
          </div>
          <p className="text-[12px] app-hero-muted mt-1">
            {stats.pending} open · {stats.completed} completed · On-time:{" "}
            <strong className="text-white">{stats.onTimeRate === null ? "—" : `${stats.onTimeRate}%`}</strong>
          </p>
          <div className="mt-3 flex h-2 overflow-hidden rounded-full app-hero-box">
            <span className="h-full bg-success" style={{ width: pct(stats.completed) }} />
            <span className="h-full bg-chart-1" style={{ width: pct(openTrackCount) }} />
            <span className="h-full bg-danger-solid" style={{ width: pct(stats.overdue) }} />
          </div>
          <div className="mt-2 flex flex-wrap gap-3 text-[10.5px] app-hero-muted">
            <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-success" />Done</span>
            <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-chart-1" />On track</span>
            <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-danger-solid" />Overdue</span>
          </div>
        </button>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2">
          {([
            { key: "not_started", label: "Not started", val: stats.notStarted, tone: "" },
            { key: "in_progress", label: "In progress", val: stats.inProgress, tone: "" },
            { key: "completed", label: "Completed", val: stats.completed, tone: "border border-success/50" },
            { key: "pending", label: "Pending", val: stats.pending, tone: "" },
            { key: "overdue", label: "Overdue", val: stats.overdue, tone: "border border-danger/60" },
            { key: "due_today", label: "Due today", val: stats.dueToday, tone: "border border-warning/60" },
            { key: "due_this_week", label: "Due this week", val: stats.dueThisWeek, tone: "" },
            { key: "upcoming_14d", label: "Upcoming (14d)", val: stats.upcoming14d, tone: "" },
            { key: "blocked", label: "Blocked", val: stats.blocked, tone: stats.blocked > 0 ? "border border-danger/50" : "" },
            { key: "awaiting_action", label: "Awaiting action", val: stats.awaitingAction, tone: stats.awaitingAction > 0 ? "border border-warning/50" : "" },
            { key: "escalated", label: "Escalated", val: stats.escalated, tone: stats.escalated > 0 ? "border border-danger/60" : "" },
            { key: "approved_ext", label: "Approved ext.", val: stats.approvedExtTasks, tone: "" },
            { key: "pending_ext", label: "Pending ext. req.", val: stats.pendingExtRequests, tone: stats.pendingExtRequests > 0 ? "border border-warning/60" : "" },
          ] as const).map((k) => (
            <button
              key={k.key}
              type="button"
              onClick={() => {
                setDrillSearch("");
                setDrillKpi(k.key);
              }}
              className={cn(
                "app-hero-box rounded-xl px-3 py-2 text-left transition-all hover:brightness-110 cursor-pointer",
                k.tone
              )}
            >
              <span className="text-[11px] app-hero-muted block truncate">{k.label}</span>
              <span className="text-[19px] font-bold tabular-nums block mt-0.5">{k.val}</span>
            </button>
          ))}
        </div>
      </section>

      {compareMode && canCompareUsers && (
        <UserComparisonMatrix
          items={filteredItems}
          users={usersList}
          selectedUserIds={selectedUserIds}
          startDate={startDate}
          endDate={endDate}
        />
      )}

      {/* 3. MAIN SPLIT: MY DAILY WORK CENTRE + ACTION CENTRE & GOVERNANCE */}
      <div className="grid grid-cols-1 xl:grid-cols-[1.75fr_1fr] gap-4 items-start">
        {/* MY DAILY WORK CENTRE */}
        <AppCard className="p-0 border border-border overflow-hidden shadow-sm">
          <div className="p-4 border-b border-border flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h3 className="text-[14px] font-semibold text-foreground">My daily work centre</h3>
              <p className="text-[11.5px] text-muted">Click any row to open the task, ticket, or requirement directly</p>
            </div>
            <div className="relative min-w-[200px] flex-1 sm:flex-none sm:w-60">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted" />
              <input
                type="search"
                value={dailySearch}
                onChange={(e) => setDailySearch(e.target.value)}
                placeholder="Search code, title, workspace…"
                className="w-full h-8 rounded-lg border border-border bg-sunken/60 pl-8 pr-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
          </div>

          <div className="px-4 py-2.5 border-b border-border bg-sunken/30 flex flex-wrap items-center gap-1.5">
            {([
              ["due_today", `Due today (${stats.dueToday})`],
              ["overdue", `Overdue (${stats.overdue})`],
              ["completed_today", `Completed today (${stats.completedToday})`],
              ["awaiting", `Awaiting action (${stats.awaitingAction})`],
              ["upcoming", `Upcoming (${stats.upcoming14d})`],
              ["updated", "Recently updated"],
            ] as const).map(([key, label]) => (
              <AppButton
                key={key}
                type="button"
                size="sm"
                variant={dailyTab === key ? "primary" : "outline"}
                onClick={() => setDailyTab(key)}
                className="h-7 px-2.5 rounded-full text-[11.5px]"
              >
                {label}
              </AppButton>
            ))}
          </div>

          <div className="overflow-x-auto">
            {dailyRows.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted">
                No matching items for this view and filter combination.
              </div>
            ) : (
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-sunken/30 text-[11px] text-muted">
                    <th className="py-2.5 px-3 font-semibold">Task #</th>
                    <th className="py-2.5 px-3 font-semibold">Title &amp; flags</th>
                    <th className="py-2.5 px-3 font-semibold">Workspace</th>
                    <th className="py-2.5 px-3 font-semibold">Priority</th>
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    <th className="py-2.5 px-3 font-semibold">Assigned</th>
                    <th className="py-2.5 px-3 font-semibold">Original → Effective due</th>
                    <th className="py-2.5 px-3 font-semibold">Remaining</th>
                    <th className="py-2.5 px-3 font-semibold">Owner &amp; activity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {dailyRows.map((row) => (
                    <tr
                      key={`${row.module}-${row.id}`}
                      onClick={() => route(getRecordHref(row, "/?view=portfolio"))}
                      className="cursor-pointer hover:bg-surface-hover transition-colors"
                    >
                      <td className="py-2.5 px-3 font-mono text-[11px] text-muted whitespace-nowrap">
                        {row.code || "—"}
                      </td>
                      <td className="py-2.5 px-3 max-w-[260px]">
                        <span className="font-medium text-foreground block truncate">{row.title}</span>
                        <div className="flex flex-wrap gap-1 mt-0.5">
                          {row.isEscalated && (
                            <span className="rounded bg-danger-soft text-danger-text px-1.5 py-0.5 text-[10px] font-semibold">
                              Escalated
                            </span>
                          )}
                          {Number(row.pendingExtensionCount || 0) > 0 && (
                            <span className="rounded bg-warning-soft text-warning-text px-1.5 py-0.5 text-[10px] font-semibold">
                              Ext. pending
                            </span>
                          )}
                          {isBlockedItem(row) && (
                            <span className="rounded bg-danger-soft text-danger-text px-1.5 py-0.5 text-[10px] font-semibold">
                              Blocked
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-muted whitespace-nowrap">
                        {row.workspaceName || row.module}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <AppBadge
                          variant={
                            row.priority === "Critical"
                              ? "danger"
                              : row.priority === "High"
                                ? "warning"
                                : "neutral"
                          }
                        >
                          {row.priority}
                        </AppBadge>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-foreground">{row.rawStatus}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-muted tabular-nums">
                        {formatTenantDate(row.createdAt)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap tabular-nums text-muted">
                        {row.originalDueDate ? formatTenantDate(row.originalDueDate) : "—"}
                        {row.isExtended && row.effectiveDueDate && (
                          <span className="text-foreground font-semibold">
                            {" "}→ {formatTenantDate(row.effectiveDueDate)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {row.status === "Resolved" ? (
                          <AppBadge variant="success">Done</AppBadge>
                        ) : row.daysRemaining === null || row.daysRemaining === undefined ? (
                          <span className="text-muted">—</span>
                        ) : row.daysRemaining < 0 ? (
                          <AppBadge variant="danger">{Math.abs(row.daysRemaining)}d overdue</AppBadge>
                        ) : row.daysRemaining === 0 ? (
                          <AppBadge variant="warning">Today</AppBadge>
                        ) : (
                          <AppBadge variant="info">{row.daysRemaining}d left</AppBadge>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-muted">
                        <span className="text-foreground">{row.userName}</span> · {relativeTimeLabel(row.updatedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </AppCard>

        {/* RIGHT COLUMN: PERSONAL ACTION CENTRE + ESCALATIONS & EXTENSIONS */}
        <div className="space-y-4">
          <AppCard className="p-0 border border-border overflow-hidden shadow-sm">
            <div className="p-4 border-b border-border flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-semibold text-foreground flex items-center gap-1.5">
                  <Flame className="h-4 w-4 text-danger-text" /> Personal action centre
                </h3>
                <p className="text-[11.5px] text-muted">Approvals, escalations &amp; blocked items needing action</p>
              </div>
              <AppBadge variant={actionItems.length > 0 ? "danger" : "success"}>
                {actionItems.length} urgent
              </AppBadge>
            </div>
            <div className="p-3 space-y-2">
              {actionItems.length === 0 ? (
                <div className="py-6 text-center text-xs text-muted flex flex-col items-center gap-1.5">
                  <CheckCircle2 className="h-5 w-5 text-success-text" />
                  No urgent pending actions right now.
                </div>
              ) : (
                actionItems.map((item) => {
                  const tag = item.isEscalated
                    ? "Escalation"
                    : Number(item.pendingExtensionCount || 0) > 0
                      ? "Approve ext."
                      : isBlockedItem(item)
                        ? "Blocked"
                        : "Review";
                  return (
                    <button
                      key={`act-${item.id}`}
                      type="button"
                      onClick={() => route(getRecordHref(item, "/?view=portfolio"))}
                      className="w-full text-left rounded-lg border border-border bg-surface hover:bg-surface-hover p-3 flex items-start justify-between gap-2.5 transition-colors"
                    >
                      <div className="min-w-0">
                        <span className="text-[12.5px] font-semibold text-foreground block truncate">
                          {item.code ? `${item.code} · ` : ""}
                          {item.title}
                        </span>
                        <span className="text-[11px] text-muted block mt-0.5 truncate">
                          {item.workspaceName || item.module} · {item.rawStatus}
                          {item.escalationReason ? ` · ${item.escalationReason}` : ""}
                        </span>
                      </div>
                      <AppBadge variant={tag === "Escalation" || tag === "Blocked" ? "danger" : "warning"}>
                        {tag}
                      </AppBadge>
                    </button>
                  );
                })
              )}
            </div>
          </AppCard>

          <AppCard className="p-0 border border-border overflow-hidden shadow-sm">
            <div className="p-4 border-b border-border flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-semibold text-foreground flex items-center gap-1.5">
                  <CalendarClock className="h-4 w-4 text-accent-soft-text" /> Escalations &amp; extensions
                </h3>
                <p className="text-[11.5px] text-muted">Original deadline preserved · Distinct task counts</p>
              </div>
              <AppButton
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => route("/workspaces/approvals")}
                rightIcon={<ArrowRight className="h-3 w-3" />}
              >
                Approvals
              </AppButton>
            </div>
            <div className="p-3 space-y-2">
              {governanceRows.length === 0 ? (
                <div className="py-6 text-center text-xs text-muted flex flex-col items-center gap-1.5">
                  <ShieldAlert className="h-5 w-5 text-muted/60" />
                  No escalations or extension requests in scope.
                </div>
              ) : (
                governanceRows.map((item) => (
                  <button
                    key={`gov-${item.id}`}
                    type="button"
                    onClick={() => route(getRecordHref(item, "/?view=portfolio"))}
                    className="w-full text-left rounded-lg border border-border bg-surface hover:bg-surface-hover p-3 flex items-start justify-between gap-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <span className="text-[12px] font-semibold text-foreground block truncate">
                        {item.code || item.module} · {item.title}
                      </span>
                      <span className="text-[11px] text-muted block mt-0.5">
                        Orig: {item.originalDueDate ? formatTenantDate(item.originalDueDate) : "—"}
                        {item.requestedDueDate ? ` → Req: ${formatTenantDate(item.requestedDueDate)}` : ""}
                        {item.approvedDueDate ? ` · Appr: ${formatTenantDate(item.approvedDueDate)}` : ""}
                        {item.revisionCount && item.revisionCount > 1 ? ` · ${item.revisionCount}×` : ""}
                      </span>
                    </div>
                    <AppBadge
                      variant={
                        item.isEscalated
                          ? "danger"
                          : item.extensionStatus === "Pending"
                            ? "warning"
                            : item.extensionStatus === "Approved"
                              ? "success"
                              : "neutral"
                      }
                    >
                      {item.isEscalated
                        ? item.escalationLevel || "Escalated"
                        : item.extensionStatus || "Extended"}
                    </AppBadge>
                  </button>
                ))
              )}
            </div>
          </AppCard>
        </div>
      </div>

      {/* 4. PERSONAL PERFORMANCE & TREND */}
      <AppCard className="p-0 border border-border overflow-hidden shadow-sm">
        <div className="p-4 border-b border-border">
          <h3 className="text-[14px] font-semibold text-foreground">Personal performance</h3>
          <p className="text-[11.5px] text-muted">
            Current open workload separated from historical completed performance
          </p>
        </div>
        <div className="p-4 grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-border bg-sunken/30 p-3">
              <span className="text-[11px] font-medium text-muted block">Completed (period)</span>
              <span className="text-2xl font-bold text-success-text tabular-nums block mt-0.5">{stats.completedInPeriod}</span>
              <span className="text-[10.5px] text-muted">Closed in window</span>
            </div>
            <div className="rounded-xl border border-border bg-sunken/30 p-3">
              <span className="text-[11px] font-medium text-muted block">On-time completed</span>
              <span className="text-2xl font-bold text-foreground tabular-nums block mt-0.5">{stats.onTimeCompleted}</span>
              <span className="text-[10.5px] text-muted">≤ Effective due</span>
            </div>
            <div className="rounded-xl border border-border bg-sunken/30 p-3">
              <span className="text-[11px] font-medium text-muted block">Delayed completed</span>
              <span className="text-2xl font-bold text-danger-text tabular-nums block mt-0.5">{stats.delayedCompleted}</span>
              <span className="text-[10.5px] text-muted">&gt; Effective due</span>
            </div>
            <div className="rounded-xl border border-border bg-sunken/30 p-3">
              <span className="text-[11px] font-medium text-muted block">On-time rate</span>
              <span className="text-2xl font-bold text-foreground tabular-nums block mt-0.5">
                {stats.onTimeRate === null ? "—" : `${stats.onTimeRate}%`}
              </span>
              <span className="text-[10.5px] text-muted">— when 0 closed</span>
            </div>
            <div className="rounded-xl border border-border bg-sunken/30 p-3">
              <span className="text-[11px] font-medium text-muted block">Avg completion time</span>
              <span className="text-2xl font-bold text-foreground tabular-nums block mt-0.5">
                {stats.avgCompletionDays === null ? "—" : `${stats.avgCompletionDays}d`}
              </span>
              <span className="text-[10.5px] text-muted">Created → Closed</span>
            </div>
            <div className="rounded-xl border border-border bg-sunken/30 p-3">
              <span className="text-[11px] font-medium text-muted block">Current open / overdue</span>
              <span className="text-2xl font-bold text-foreground tabular-nums block mt-0.5">
                {stats.pending} / {stats.overdue}
              </span>
              <span className="text-[10.5px] text-muted">Live workload</span>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-sunken/20 p-3 min-h-[180px]">
            <span className="text-[12px] font-semibold text-foreground block mb-2">
              4-week completion trend (On-time vs delayed)
            </span>
            <div className="h-[145px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.weekBuckets} margin={{ top: 4, right: 6, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: "var(--muted)" }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--muted)" }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      background: "var(--surface)",
                      border: "1px solid var(--border)",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar dataKey="onTime" name="On-time" fill="var(--success)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="delayed" name="Delayed" fill="var(--danger)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </AppCard>

      {/* 5. DETAILED BREAKDOWN CHARTS & REVISION TABLES */}
      <PortfolioCharts items={filteredItems} />
      <PortfolioTables items={filteredItems} startDate={startDate} endDate={endDate} />

      {/* 6. CROSS-ENTITY KPI DRILL-DOWN DIALOG (EXACT 100% COUNT MATCH) */}
      <Dialog open={drillKpi !== null} onOpenChange={(open) => !open && setDrillKpi(null)}>
        <DialogContent className="max-w-4xl w-[calc(100vw-2rem)] p-0 overflow-hidden">
          <DialogHeader className="px-4 sm:px-6 pt-5 pb-3 border-b border-border">
            <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
              <DialogTitle className="text-[16px] font-semibold text-foreground flex items-center gap-2">
                <span>{drillKpi ? KPI_LABELS[drillKpi] : ""}</span>
                <AppBadge variant="info">{drillRows.length} {drillRows.length === 1 ? "record" : "records"}</AppBadge>
              </DialogTitle>
              <div className="flex flex-wrap items-center gap-1.5">
                {drillEntityCounts.map(([mod, count]) => (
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
                value={drillSearch}
                onChange={(e) => setDrillSearch(e.target.value)}
                placeholder="Filter these records by code, title, entity, workspace, status…"
                className="w-full h-9 rounded-lg border border-border bg-sunken/50 pl-8 pr-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
          </DialogHeader>

          <div className="overflow-x-auto max-h-[55vh] overflow-y-auto">
            {drillRows.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted">
                No matching records for this KPI under the active filters.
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
                  {drillRows.map((row) => {
                    const effDue = row.effectiveDueDate || row.dueDate;
                    return (
                      <tr
                        key={`${row.module}-${row.id}`}
                        onClick={() => {
                          setDrillKpi(null);
                          route(getRecordHref(row, "/?view=portfolio"));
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
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="text-foreground font-medium">{row.rawStatus}</span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-subtle">
                          {row.priority || "—"}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-subtle">
                          {row.userName || "Unassigned"}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className={cn("font-medium", row.isOverdue && "text-danger-text")}>
                            {effDue ? formatTenantDate(effDue) : "—"}
                          </div>
                          {row.isOverdue && (
                            <span className="text-[10.5px] text-danger-text">{row.overdueDays}d overdue</span>
                          )}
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
              Matches active My Portfolio filters ({datePreset.replace(/_/g, " ")} · {selectedScopes.length === SCOPE_OPTIONS.length ? "all scopes" : selectedScopes.join(", ")}).
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {drillExternalLink && (
                <AppButton
                  variant="outline"
                  size="sm"
                  rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setDrillKpi(null);
                    route(drillExternalLink.href);
                  }}
                >
                  {drillExternalLink.label}
                </AppButton>
              )}
              <AppButton variant="primary" size="sm" onClick={() => setDrillKpi(null)}>
                Close
              </AppButton>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
