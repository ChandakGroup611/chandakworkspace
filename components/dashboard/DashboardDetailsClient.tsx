"use client";

import React, { useMemo, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Download, Search, ExternalLink } from "lucide-react";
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
import { ReportKPIBar } from "@/components/ui/ReportKPIBar";
import { EmptyState } from "@/components/ui/feedback/States";
import { formatDate } from "@/components/ui/data";
import { usePersistentFilters } from "@/hooks/usePersistentFilters";
import {
  DashboardSliceKey,
  getDaysUntilDue,
  getRecordHref,
  isItemResolved,
  matchesDashboardSlice,
} from "@/lib/dashboard/metric-filters";

const SLICE_LABELS: Record<DashboardSliceKey, string> = {
  all: "All Deliverables",
  open: "Open & Active Deliverables",
  overdue: "Overdue & SLA Breached",
  due_soon: "Due Today & Next 3 Days",
  pending_approval: "Pending Approval & Review",
  unassigned: "Unassigned Deliverables",
  stalled: "Stalled Items (7+ Days Unchanged)",
  on_time: "On-Time Resolved Deliverables",
  recent: "Recent Deliverables",
};

interface DashboardDetailsFilterState {
  query: string;
  modules: string[];
  statuses: string[];
  departments: string[];
  assignees: string[];
  slice: DashboardSliceKey;
}

export default function DashboardDetailsClient({ initialMetrics }: { initialMetrics: any[] }) {
  const router = useRouter();
  const searchParams = useSearchParams();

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
    a.download = `Dashboard_Details_${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const pageTitle = urlTitle || SLICE_LABELS[filters.slice] || "Dashboard Deliverables";

  return (
    <div className="space-y-4">
      {/* Header with Back to Dashboard Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <AppButton
            variant="outline"
            size="sm"
            onClick={() => router.push("/")}
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            className="min-h-11 sm:min-h-8 shrink-0"
          >
            Back to Dashboard
          </AppButton>
          <div className="min-w-0">
            <h1 className="text-[18px] sm:text-[22px] font-semibold tracking-[-0.01em] text-heading truncate">
              {pageTitle}
            </h1>
            <p className="text-xs text-muted">
              Detailed operational breakdown across modules, departments, and assignees
            </p>
          </div>
        </div>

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

      {/* Summary KPIs */}
      <ReportKPIBar
        kpis={[
          { label: "Total Shown", value: filtered.length },
          { label: "Open / Active", value: filtered.length - completedCount },
          { label: "Overdue / Breached", value: overdueCount },
          { label: "Completed", value: completedCount },
        ]}
      />

      {/* Slice Switcher + Filters Bar */}
      <div className="theme-card-structural rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(Object.keys(SLICE_LABELS) as DashboardSliceKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => updateFilter("slice", key)}
              className={`min-h-9 sm:min-h-7 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                filters.slice === key
                  ? "bg-accent-soft text-accent-soft-text font-semibold border border-primary/25"
                  : "bg-surface text-muted hover:text-foreground border border-border"
              }`}
            >
              {key === "all"
                ? "All"
                : key === "open"
                ? "Open"
                : key === "overdue"
                ? "Overdue"
                : key === "due_soon"
                ? "Due Soon (0–3d)"
                : key === "pending_approval"
                ? "Pending Approval"
                : key === "unassigned"
                ? "Unassigned"
                : key === "stalled"
                ? "Stalled (7d+)"
                : key === "on_time"
                ? "On-Time"
                : "Recent"}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/50">
          <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted" />
            <input
              type="search"
              value={filters.query}
              onChange={(e) => updateFilter("query", e.target.value)}
              placeholder="Search code, title, assignee…"
              className="h-9 w-full rounded-md border border-border bg-surface pl-8 pr-3 text-xs text-foreground focus:border-primary focus:outline-none"
            />
          </div>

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

      {/* Detailed Responsive Table */}
      <AppTableContainer>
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
          <AppTable cardsOnPhone>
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
                <AppTableHead>Due Date</AppTableHead>
                <AppTableHead className="text-right">Ageing</AppTableHead>
                <AppTableHead className="text-right">Open</AppTableHead>
              </AppTableRow>
            </AppTableHeader>
            <AppTableBody>
              {filtered.map((m, idx) => {
                const diff = getDaysUntilDue(m.dueDate);
                const resolved = isItemResolved(m);
                const href = getRecordHref(m);
                return (
                  <AppTableRow
                    key={`${m.module}-${m.id}-${idx}`}
                    onClick={() => router.push(href)}
                    className="cursor-pointer hover:bg-surface-hover/60 transition-colors"
                  >
                    <AppTableCell className="font-mono text-xs font-semibold text-primary whitespace-nowrap">
                      {m.code || "—"}
                    </AppTableCell>
                    <AppTableCell className="text-xs font-medium text-foreground max-w-[260px] truncate">
                      {m.title}
                    </AppTableCell>
                    <AppTableCell>
                      <AppBadge variant="neutral" className="text-[11px]">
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
                      {m.priority || "Standard"}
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
                        className="text-[11px]"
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
    </div>
  );
}
