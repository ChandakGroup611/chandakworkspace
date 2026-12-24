"use client";

import React, { useMemo, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Download, Search, ExternalLink, Layers, Activity, AlertTriangle, CheckCircle2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import {
  AppTable,
  AppTableBody,
  AppTableCell,
  AppTableContainer,
  AppTableHead,
  AppTableHeader,
  AppTableRow,
} from "@/components/ui/AppTable";
import { MultiSelectFilter } from "@/components/ui/MultiSelectFilter";
import { ResetFiltersButton } from "@/components/ui/ResetFiltersButton";
import { EmptyState } from "@/components/ui/feedback/States";
import { formatDate } from "@/components/ui/data";
import { usePersistentFilters } from "@/hooks/usePersistentFilters";
import {
  DashboardSliceKey,
  getDaysUntilDue,
  getModuleListHref,
  getRecordHref,
  getRequiredPermissionForRecord,
  isItemResolved,
  matchesDashboardSlice,
} from "@/lib/dashboard/metric-filters";
import { usePermissions } from "@/hooks/usePermissions";
import { currentBrowserUrl } from "@/lib/navigation/list-state";
import { toast } from "react-toastify";
import { todayIST } from "@/lib/utils/date-utils";

const SLICE_LABELS: Record<DashboardSliceKey, string> = {
  all: "All deliverables",
  open: "Open and active deliverables",
  overdue: "Overdue and SLA breached",
  due_soon: "Due today and next 3 days",
  pending_approval: "Pending approval and review",
  unassigned: "Unassigned deliverables",
  stalled: "Stalled items (7+ days unchanged)",
  on_time: "Resolved on time",
  recent: "Recent deliverables",
};

interface DashboardDetailsFilterState {
  query: string;
  modules: string[];
  statuses: string[];
  departments: string[];
  assignees: string[];
  slice: DashboardSliceKey;
}

export default function DashboardDetailsClient({
  initialMetrics,
  backHref = "/",
  backLabel = "Back to Workspace",
}: {
  initialMetrics: any[];
  backHref?: string;
  backLabel?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { hasPermission, hasAnyPermission } = usePermissions();

  const urlSlice = (searchParams.get("slice") as DashboardSliceKey) || "all";
  const urlModule = searchParams.get("module") || "";
  const urlDepartment = searchParams.get("department") || "";
  const urlUser = searchParams.get("user") || "";
  const urlTitle = searchParams.get("title") || "";

  const defaultState: DashboardDetailsFilterState = {
    query: "",
    modules: urlModule ? [urlModule] : [],
    statuses: [],
    departments: urlDepartment ? [urlDepartment] : [],
    assignees: urlUser ? [urlUser] : [],
    slice: urlSlice,
  };

  const { filters, setFilters, updateFilter, resetFilters } = usePersistentFilters<DashboardDetailsFilterState>(
    "chandak_dashboard_details_filter_v1",
    defaultState
  );

  // If navigated with explicit query params, apply them as the active slice
  useEffect(() => {
    if (urlSlice !== "all" || urlModule || urlDepartment || urlUser) {
      setFilters({
        query: "",
        modules: urlModule ? [urlModule] : [],
        statuses: [],
        departments: urlDepartment ? [urlDepartment] : [],
        assignees: urlUser ? [urlUser] : [],
        slice: urlSlice,
      });
    }
  }, [urlSlice, urlModule, urlDepartment, urlUser, setFilters]);

  const moduleOptions = useMemo(() => {
    const s = new Set<string>();
    initialMetrics.forEach((m) => m.module && s.add(String(m.module)));
    return Array.from(s).sort().map((v) => ({ label: v, value: v }));
  }, [initialMetrics]);

  const statusOptions = useMemo(() => {
    const s = new Set<string>();
    initialMetrics.forEach((m) => m.status && s.add(String(m.status)));
    return Array.from(s).sort().map((v) => ({ label: v, value: v }));
  }, [initialMetrics]);

  const departmentOptions = useMemo(() => {
    const s = new Set<string>();
    initialMetrics.forEach((m) => m.departmentName && s.add(String(m.departmentName)));
    return Array.from(s).sort().map((v) => ({ label: v, value: v }));
  }, [initialMetrics]);

  const assigneeOptions = useMemo(() => {
    const s = new Set<string>();
    initialMetrics.forEach((m) => m.user && s.add(String(m.user)));
    return Array.from(s).sort().map((v) => ({ label: v, value: v }));
  }, [initialMetrics]);

  const filtered = useMemo(() => {
    const q = filters.query.trim().toLowerCase();
    return initialMetrics.filter((m) => {
      if (!matchesDashboardSlice(m, filters.slice)) return false;
      if (filters.modules.length > 0 && !filters.modules.includes(String(m.module))) return false;
      if (filters.statuses.length > 0 && !filters.statuses.includes(String(m.status))) return false;
      if (filters.departments.length > 0 && !filters.departments.includes(String(m.departmentName || "General"))) return false;
      if (filters.assignees.length > 0 && !filters.assignees.includes(String(m.user || "Unassigned"))) return false;
      if (q) {
        const hay = `${m.code || ""} ${m.title || ""} ${m.module || ""} ${m.departmentName || ""} ${m.user || ""} ${m.workspaceName || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [initialMetrics, filters]);

  const hasFilters = Boolean(
    filters.query ||
      filters.modules.length > 0 ||
      filters.statuses.length > 0 ||
      filters.departments.length > 0 ||
      filters.assignees.length > 0 ||
      filters.slice !== "all"
  );

  const overdueCount = useMemo(
    () => filtered.filter((m) => !isItemResolved(m) && (m.isOverdue || m.slaBreached)).length,
    [filtered]
  );
  const completedCount = useMemo(() => filtered.filter((m) => isItemResolved(m)).length, [filtered]);

  const handleExportCSV = () => {
    const headers = ["Code", "Title", "Module", "Workspace", "Department", "Assignee", "Priority", "Status", "Due Date", "Ageing (Days)"];
    const rows = filtered.map((m) => [
      m.code || "",
      `"${String(m.title || "").replace(/"/g, '""')}"`,
      m.module || "",
      `"${String(m.workspaceName || "").replace(/"/g, '""')}"`,
      m.departmentName || "",
      m.user || "Unassigned",
      m.priority || "Standard",
      m.status || "",
      m.dueDate ? String(m.dueDate).split("T")[0] : "",
      m.daysInStatus ?? 0,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `All_deliverables_${todayIST()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const pageTitle = urlTitle || SLICE_LABELS[filters.slice] || "All deliverables";

  // Show a page at a time (shared standard §1.2): 25 on phones, 50 on laptops; filters start over.
  const step = typeof window !== "undefined" && window.innerWidth < 640 ? 25 : 50;
  const [limit, setLimit] = useState(50);
  const filterKey = JSON.stringify([filters.slice, filters.query, filters.modules, filters.statuses, filters.departments, filters.assignees]);
  useEffect(() => {
    setLimit(step);
  }, [step, filterKey]);
  const shown = filtered.slice(0, limit);
  const sentence = (v?: string | null) => {
    const t = String(v || "").replace(/_/g, " ").trim();
    if (!t) return "";
    return t === t.toUpperCase() ? t[0] + t.slice(1).toLowerCase() : t;
  };
  useEffect(() => {
    if (typeof document !== "undefined") document.title = `${pageTitle} · Chandak Workspace`;
  }, [pageTitle]);
  const singleModuleHref = filters.modules.length === 1 ? getModuleListHref(filters.modules[0], filters.slice) : null;

  return (
    <div className="w-full space-y-4">
      {/* Header with Back Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <AppButton
            variant="outline"
            size="sm"
            onClick={() => router.push(backHref)}
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            className="min-h-11 sm:min-h-8 shrink-0"
          >
            {backLabel}
          </AppButton>
          <div className="min-w-0">
            <h1 className="text-[18px] sm:text-[22px] font-semibold tracking-[-0.01em] text-heading truncate">
              {pageTitle}
            </h1>
            <p className="text-[13px] text-muted">
              Every deliverable across modules, departments and assignees
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {singleModuleHref && (
            <AppButton
              variant="primary"
              size="sm"
              onClick={() => router.push(singleModuleHref)}
              rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
              className="min-h-11 sm:min-h-8 shrink-0"
            >
              Open in {filters.modules[0]}
            </AppButton>
          )}
          <AppButton
            variant="outline"
            size="sm"
            onClick={handleExportCSV}
            disabled={filtered.length === 0}
            leftIcon={<Download className="h-4 w-4" />}
            className="min-h-11 sm:min-h-8 shrink-0"
          >
            Export CSV
          </AppButton>
        </div>
      </div>

      {/* Full-Width Equal Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 w-full">
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-muted">Shown</div>
            <div className="text-2xl font-semibold text-foreground tabular-nums mt-0.5">{filtered.length}</div>
          </div>
          <div className="p-2 rounded-lg bg-accent-soft text-accent-soft-text shrink-0">
            <Layers className="h-4 w-4" />
          </div>
        </div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-muted">Open</div>
            <div className="text-2xl font-semibold text-foreground tabular-nums mt-0.5">{filtered.length - completedCount}</div>
          </div>
          <div className="p-2 rounded-lg bg-info-soft text-info-text shrink-0">
            <Activity className="h-4 w-4" />
          </div>
        </div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-muted">Overdue or breached</div>
            <div className={`text-2xl font-semibold tabular-nums mt-0.5 ${overdueCount > 0 ? "text-danger-text" : "text-foreground"}`}>{overdueCount}</div>
          </div>
          <div className={`p-2 rounded-lg shrink-0 ${overdueCount > 0 ? "bg-danger-soft text-danger-text" : "bg-sunken text-muted"}`}>
            <AlertTriangle className="h-4 w-4" />
          </div>
        </div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-muted">Completed</div>
            <div className="text-2xl font-semibold text-success-text tabular-nums mt-0.5">{completedCount}</div>
          </div>
          <div className="p-2 rounded-lg bg-success-soft text-success-text shrink-0">
            <CheckCircle2 className="h-4 w-4" />
          </div>
        </div>
      </div>

      {/* Structured Slice Pills + Filter Toolbar */}
      <div className="w-full rounded-xl border border-border bg-surface p-3.5 shadow-xs space-y-3">
        <div className="flex items-center gap-1 rounded-lg bg-sunken p-1 border border-border/60 w-full overflow-x-auto [&>*]:shrink-0">
          {(Object.keys(SLICE_LABELS) as DashboardSliceKey[]).map((key) => {
            const active = filters.slice === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => updateFilter("slice", key)}
                className={`min-h-9 sm:min-h-8 px-3 py-1 rounded-md text-xs transition-all whitespace-nowrap ${
                  active
                    ? "bg-surface text-foreground font-semibold shadow-xs ring-1 ring-border"
                    : "text-muted hover:text-foreground hover:bg-surface/50 font-medium"
                }`}
              >
                {key === "all"
                  ? "All"
                  : key === "open"
                  ? "Open"
                  : key === "overdue"
                  ? "Overdue"
                  : key === "due_soon"
                  ? "Due soon (0–3 days)"
                  : key === "pending_approval"
                  ? "Pending approval"
                  : key === "unassigned"
                  ? "Unassigned"
                  : key === "stalled"
                  ? "Stalled (7+ days)"
                  : key === "on_time"
                  ? "On time"
                  : "Recent"}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="relative w-full lg:w-72 shrink-0">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted" />
            <input
              type="search"
              value={filters.query}
              onChange={(e) => updateFilter("query", e.target.value)}
              placeholder="Search code, title, assignee…"
              className="h-10 sm:h-9 w-full rounded-md border border-border bg-surface pl-8 pr-3 text-[13px] text-foreground focus:border-primary focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <MultiSelectFilter
              placeholder="Module"
              options={moduleOptions}
              selectedValues={filters.modules}
              onChange={(vals) => updateFilter("modules", vals)}
            />
            <MultiSelectFilter
              placeholder="Status"
              options={statusOptions}
              selectedValues={filters.statuses}
              onChange={(vals) => updateFilter("statuses", vals)}
            />
            <MultiSelectFilter
              placeholder="Department"
              options={departmentOptions}
              selectedValues={filters.departments}
              onChange={(vals) => updateFilter("departments", vals)}
            />
            <MultiSelectFilter
              placeholder="Assignee"
              options={assigneeOptions}
              selectedValues={filters.assignees}
              onChange={(vals) => updateFilter("assignees", vals)}
            />

            <ResetFiltersButton hasFilters={hasFilters} onReset={resetFilters} />
          </div>
        </div>
      </div>

      {/* Phones (board 21): one compact card per deliverable */}
      {filtered.length > 0 && (
        <div className="sm:hidden space-y-2">
          {shown.map((m, idx) => {
            const diff = getDaysUntilDue(m.dueDate);
            const resolved = isItemResolved(m);
            const href = getRecordHref(m, currentBrowserUrl());
            const reqPerm = getRequiredPermissionForRecord(m);
            const canOpen = !reqPerm ? true : Array.isArray(reqPerm) ? hasAnyPermission(reqPerm) : hasPermission(reqPerm);
            return (
              <button
                key={`card-${m.module}-${m.id}-${idx}`}
                type="button"
                onClick={() => {
                  if (!canOpen) {
                    toast.info(`You do not have permission to view ${m.module || "this transaction"}.`);
                    return;
                  }
                  router.push(href);
                }}
                className="w-full text-left rounded-xl border border-border bg-surface px-3.5 py-3 shadow-xs space-y-1"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-primary truncate">{m.code || "—"}</span>
                  <AppBadge
                    variant={resolved ? "success" : m.isOverdue || m.slaBreached ? "danger" : String(m.status).toLowerCase().includes("review") ? "warning" : "info"}
                    className="text-xs shrink-0"
                  >
                    {m.status}
                  </AppBadge>
                </span>
                <span className="block text-[14px] font-semibold text-foreground leading-snug line-clamp-2">{m.title}</span>
                <span className="block text-[12.5px] text-muted-foreground">
                  {[
                    m.user || "Unassigned",
                    m.workspaceName || m.module,
                  ].filter(Boolean).join(" · ")}
                  {" · "}
                  <span className={m.dueDate && !resolved && diff !== null && diff < 0 ? "text-danger-text font-semibold" : ""}>
                    {m.dueDate ? `due ${formatDate(m.dueDate)}` : "no due date"}
                  </span>
                  {m.priority ? ` · ${sentence(m.priority)}` : ""}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Laptops: the table */}
      <AppTableContainer className={filtered.length > 0 ? "hidden sm:block" : undefined}>
        {filtered.length === 0 ? (
          <div className="p-8">
            <EmptyState
              kind="no-results"
              title="No deliverables match these filters"
              description="Try adjusting your view or clearing filters."
              action={
                hasFilters ? (
                  <ResetFiltersButton hasFilters={hasFilters} onReset={resetFilters} alwaysShow />
                ) : undefined
              }
            />
          </div>
        ) : (
          <AppTable>
            <AppTableHeader>
              <AppTableRow>
                <AppTableHead>Code</AppTableHead>
                <AppTableHead>Title</AppTableHead>
                <AppTableHead>Module</AppTableHead>
                <AppTableHead>Workspace</AppTableHead>
                <AppTableHead>Department</AppTableHead>
                <AppTableHead>Assignee</AppTableHead>
                <AppTableHead>Priority</AppTableHead>
                <AppTableHead>Status</AppTableHead>
                <AppTableHead>Due date</AppTableHead>
                <AppTableHead className="text-right">Ageing</AppTableHead>
                <AppTableHead className="text-right">Open</AppTableHead>
              </AppTableRow>
            </AppTableHeader>
            <AppTableBody>
              {shown.map((m, idx) => {
                const diff = getDaysUntilDue(m.dueDate);
                const resolved = isItemResolved(m);
                const href = getRecordHref(m, currentBrowserUrl());
                const reqPerm = getRequiredPermissionForRecord(m);
                const canOpen = !reqPerm ? true : Array.isArray(reqPerm) ? hasAnyPermission(reqPerm) : hasPermission(reqPerm);
                return (
                  <AppTableRow
                    key={`${m.module}-${m.id}-${idx}`}
                    onClick={() => {
                      if (!canOpen) {
                        toast.info(`You do not have permission to view ${m.module || "this transaction"}.`);
                        return;
                      }
                      router.push(href);
                    }}
                    className="cursor-pointer hover:bg-surface-hover/60 transition-colors"
                  >
                    <AppTableCell className="font-mono text-xs font-semibold text-primary whitespace-nowrap">
                      {m.code || "—"}
                    </AppTableCell>
                    <AppTableCell className="text-xs font-medium text-foreground max-w-[260px] truncate">
                      {m.title}
                    </AppTableCell>
                    <AppTableCell>
                      <AppBadge variant="neutral" className="text-xs">
                        {m.module}
                      </AppBadge>
                    </AppTableCell>
                    <AppTableCell className="text-xs text-muted-foreground max-w-[160px] truncate">
                      {m.workspaceName || "—"}
                    </AppTableCell>
                    <AppTableCell className="text-xs text-foreground whitespace-nowrap">
                      {m.departmentName || "General"}
                    </AppTableCell>
                    <AppTableCell className="text-xs text-foreground whitespace-nowrap">
                      {m.user || "Unassigned"}
                    </AppTableCell>
                    <AppTableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {sentence(m.priority) || "Standard"}
                    </AppTableCell>
                    <AppTableCell>
                      <AppBadge
                        variant={
                          resolved
                            ? "success"
                            : m.isOverdue || m.slaBreached
                            ? "danger"
                            : String(m.status).toLowerCase().includes("review")
                            ? "warning"
                            : "info"
                        }
                        className="text-xs"
                      >
                        {m.status}
                      </AppBadge>
                    </AppTableCell>
                    <AppTableCell className="text-xs whitespace-nowrap">
                      {m.dueDate ? (
                        <span className={!resolved && diff !== null && diff < 0 ? "text-danger-text font-semibold" : "text-muted-foreground"}>
                          {formatDate(m.dueDate)}
                        </span>
                      ) : (
                        "—"
                      )}
                    </AppTableCell>
                    <AppTableCell className="text-right font-mono text-xs tabular-nums">
                      {m.daysInStatus ?? 0}d
                    </AppTableCell>
                    <AppTableCell className="text-right">
                      <ExternalLink className="inline h-3.5 w-3.5 text-muted hover:text-primary" />
                    </AppTableCell>
                  </AppTableRow>
                );
              })}
            </AppTableBody>
          </AppTable>
        )}
      </AppTableContainer>

      {filtered.length > shown.length && (
        <div className="flex flex-col items-center gap-1 pb-2">
          <AppButton variant="outline" size="sm" onClick={() => setLimit((l) => l + step)} className="min-h-11 sm:min-h-9">
            Show {Math.min(step, filtered.length - shown.length)} more
          </AppButton>
          <span className="text-xs text-muted">
            {shown.length} of {filtered.length}
          </span>
        </div>
      )}
    </div>
  );
}
