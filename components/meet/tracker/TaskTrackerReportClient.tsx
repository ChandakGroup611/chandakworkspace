"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Columns3,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Flag,
  Flame,
  Layers,
  ListChecks,
  RefreshCw,
  Search,
} from "lucide-react";
import { toast } from "react-toastify";
import type {
  TrackerCategoryRow,
  TrackerImpactRow,
  TrackerItemRow,
  TrackerSiteRow,
  TrackerStatusRow,
  TrackerTeamRow,
  TrackerUserOption,
} from "@/lib/actions/meet/tracker";
import { getTaskTrackerBootstrapAction } from "@/lib/actions/meet/tracker";
import { PageHeader } from "@/components/layout/PageHeader";
import { AppButton } from "@/components/ui/AppButton";
import {
  AppTable,
  AppTableBody,
  AppTableCell,
  AppTableContainer,
  AppTableHead,
  AppTableHeader,
  AppTableRow,
} from "@/components/ui/AppTable";
import { EmptyState } from "@/components/ui/feedback/States";
import { ReportKPIBar, type ReportKPI } from "@/components/ui/ReportKPIBar";
import { ResetFiltersButton } from "@/components/ui/ResetFiltersButton";
import { cn } from "@/lib/utils";
import {
  diffDays,
  fmtShortDate,
  getImpactBadgeTone,
  getStatusBadgeTone,
  getTargetModeLabel,
  isItemClosed,
  isItemOverdue,
  todayIsoLocal,
} from "./tracker-ui-utils";

type ReportViewMode = "ALL" | "RED_FLAG" | "READINESS_MILESTONE" | "SUB_ITEMS";
type ReportScope = "ALL" | "ASSIGNED_TO_ME" | "OPEN_ONLY" | "OVERDUE_OR_SLIPPED";

interface FlatReportRow {
  rowKey: string;
  itemId: string;
  code: string;
  kindLabel: string;
  siteId: string;
  siteName: string;
  wingLabel: string;
  title: string;
  categoryId: string;
  categoryName: string;
  primaryTeamId: string;
  secondaryTeamId: string;
  actionByLabel: string;
  ownerId: string;
  ownerName: string;
  secondaryOwnerName: string;
  impactCode: string;
  statusCode: string;
  raisedOn: string;
  ageingDays: number | null;
  originalTargetDate: string;
  priorDates: string;
  currentTargetDate: string;
  targetDisplay: string;
  revisionsCount: number;
  slippageDays: number | null;
  progressPercent: number;
  subItemsCount: number;
  latestRemarks: string;
  isClosed: boolean;
  isOverdue: boolean;
}

interface ColumnDef {
  key: keyof FlatReportRow;
  label: string;
  defaultVisible: boolean;
  sticky?: boolean;
  alignRight?: boolean;
  minWidth?: string;
}

const REPORT_COLUMNS: ColumnDef[] = [
  { key: "code", label: "Code", defaultVisible: true, sticky: true, minWidth: "105px" },
  { key: "kindLabel", label: "Type", defaultVisible: true, minWidth: "110px" },
  { key: "siteName", label: "Site / Track", defaultVisible: true, minWidth: "170px" },
  { key: "wingLabel", label: "Wing / Tag", defaultVisible: true, minWidth: "120px" },
  { key: "title", label: "Issue / Deliverable", defaultVisible: true, minWidth: "260px" },
  { key: "categoryName", label: "Category", defaultVisible: false, minWidth: "130px" },
  { key: "actionByLabel", label: "Action By", defaultVisible: true, minWidth: "150px" },
  { key: "ownerName", label: "Owner", defaultVisible: true, minWidth: "145px" },
  { key: "secondaryOwnerName", label: "Co-Owner", defaultVisible: false, minWidth: "140px" },
  { key: "impactCode", label: "Impact", defaultVisible: true, minWidth: "115px" },
  { key: "statusCode", label: "Status", defaultVisible: true, minWidth: "115px" },
  { key: "raisedOn", label: "Raised On", defaultVisible: true, minWidth: "110px" },
  { key: "ageingDays", label: "Age (d)", defaultVisible: true, alignRight: true, minWidth: "85px" },
  { key: "originalTargetDate", label: "Original Target", defaultVisible: false, minWidth: "120px" },
  { key: "priorDates", label: "Prior Dates", defaultVisible: true, minWidth: "140px" },
  { key: "targetDisplay", label: "Current Target", defaultVisible: true, minWidth: "125px" },
  { key: "revisionsCount", label: "Revisions", defaultVisible: true, alignRight: true, minWidth: "90px" },
  { key: "slippageDays", label: "Slippage (d)", defaultVisible: true, alignRight: true, minWidth: "100px" },
  { key: "progressPercent", label: "Progress %", defaultVisible: true, alignRight: true, minWidth: "95px" },
  { key: "subItemsCount", label: "Sub-Items", defaultVisible: false, alignRight: true, minWidth: "95px" },
  { key: "latestRemarks", label: "Latest Remarks", defaultVisible: true, minWidth: "240px" },
];

const filterSelectCls =
  "h-11 md:h-9 w-full sm:w-auto min-w-0 max-w-full rounded-md border border-border bg-surface px-2.5 text-[16px] md:text-[13px] text-foreground focus:border-primary focus:outline-none";

interface TaskTrackerReportClientProps {
  currentUserId: string;
  initialItems: TrackerItemRow[];
  initialSites: TrackerSiteRow[];
  initialTeams: TrackerTeamRow[];
  initialCategories: TrackerCategoryRow[];
  initialImpacts: TrackerImpactRow[];
  initialStatuses: TrackerStatusRow[];
  initialUsers: TrackerUserOption[];
}

export function TaskTrackerReportClient({
  currentUserId,
  initialItems,
  initialSites,
  initialTeams,
  initialCategories,
  initialImpacts,
  initialStatuses,
  initialUsers,
}: TaskTrackerReportClientProps) {
  const router = useRouter();
  const [items, setItems] = useState<TrackerItemRow[]>(initialItems);
  const [refreshing, setRefreshing] = useState(false);

  // Report controls mirroring Workspace Task Report
  const [viewMode, setViewMode] = useState<ReportViewMode>("ALL");
  const [scope, setScope] = useState<ReportScope>("ALL");
  const [query, setQuery] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [siteFilter, setSiteFilter] = useState("");
  const [teamFilter, setTeamFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [impactFilter, setImpactFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [ownerFilter, setOwnerFilter] = useState("");
  const [colFilters, setColFilters] = useState<Record<string, string>>({});
  const [showColPicker, setShowColPicker] = useState(false);
  const [visibleKeys, setVisibleKeys] = useState<string[]>(() =>
    REPORT_COLUMNS.filter((c) => c.defaultVisible).map((c) => String(c.key))
  );

  const todayIso = useMemo(() => todayIsoLocal(), []);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await getTaskTrackerBootstrapAction();
      if (!res.success || !res.items) {
        toast.error(res.error || "Could not refresh report.");
        return;
      }
      setItems(res.items);
      toast.success("Report refreshed");
    } finally {
      setRefreshing(false);
    }
  };

  // Flatten items (or sub-items when SUB_ITEMS entity mode selected)
  const rawRows: FlatReportRow[] = useMemo(() => {
    if (viewMode === "SUB_ITEMS") {
      const out: FlatReportRow[] = [];
      for (const item of items) {
        if (item.subItems.length === 0) continue;
        for (const sub of item.subItems) {
          const subClosed = sub.statusCode === "COMPLETED" || sub.statusCode === "CLOSED" || isItemClosed(item);
          const subOverdue = !subClosed && !!sub.currentTargetDate && sub.currentTargetDate.slice(0, 10) < todayIso;
          const slip =
            sub.originalTargetDate && sub.currentTargetDate
              ? diffDays(sub.originalTargetDate, sub.currentTargetDate)
              : null;
          out.push({
            rowKey: `${item.id}-${sub.id}`,
            itemId: item.id,
            code: `${item.code}.${sub.seqNo}`,
            kindLabel: "Sub-Item",
            siteId: item.siteId,
            siteName: item.siteName,
            wingLabel: sub.wingGroup || item.wingLabel || "—",
            title: `${sub.title} (Parent: ${item.title})`,
            categoryId: item.categoryId || "",
            categoryName: item.categoryName || "General",
            primaryTeamId: sub.teamId || item.primaryTeamId || "",
            secondaryTeamId: item.secondaryTeamId || "",
            actionByLabel: item.actionByLabel || "Unassigned",
            ownerId: sub.ownerId || item.ownerId || "",
            ownerName: sub.ownerName || item.ownerName || "Unassigned",
            secondaryOwnerName: item.secondaryOwnerName || "—",
            impactCode: item.impactCode,
            statusCode: sub.statusCode,
            raisedOn: sub.raisedOn || item.raisedOn || "",
            ageingDays: subClosed ? 0 : diffDays(sub.raisedOn || item.raisedOn, todayIso),
            originalTargetDate: sub.originalTargetDate || "",
            priorDates: sub.revisedDatesHistory.map((r) => fmtShortDate(r.date)).join(", "),
            currentTargetDate: sub.currentTargetDate || "",
            targetDisplay: sub.currentTargetDate ? fmtShortDate(sub.currentTargetDate) : "TBD",
            revisionsCount: sub.revisedDatesHistory.length,
            slippageDays: slip,
            progressPercent: subClosed ? 100 : 0,
            subItemsCount: 0,
            latestRemarks: sub.remarks || item.latestRemarks || "",
            isClosed: subClosed,
            isOverdue: subOverdue,
          });
        }
      }
      return out;
    }

    return items
      .filter((item) => viewMode === "ALL" || item.itemKind === viewMode)
      .map((item) => {
        const closed = isItemClosed(item);
        const overdue = isItemOverdue(item, todayIso);
        const slip =
          item.originalTargetDate && item.currentTargetDate
            ? diffDays(item.originalTargetDate, item.currentTargetDate)
            : null;
        return {
          rowKey: item.id,
          itemId: item.id,
          code: item.code,
          kindLabel: item.itemKind === "READINESS_MILESTONE" ? "Milestone" : "Red Flag",
          siteId: item.siteId,
          siteName: item.siteName,
          wingLabel: item.wingLabel || "—",
          title: item.title,
          categoryId: item.categoryId || "",
          categoryName: item.categoryName || "General",
          primaryTeamId: item.primaryTeamId || "",
          secondaryTeamId: item.secondaryTeamId || "",
          actionByLabel: item.actionByLabel || "Unassigned",
          ownerId: item.ownerId || "",
          ownerName: item.ownerName || "Unassigned",
          secondaryOwnerName: item.secondaryOwnerName || "—",
          impactCode: item.impactCode,
          statusCode: item.statusCode,
          raisedOn: item.raisedOn || "",
          ageingDays: closed ? 0 : diffDays(item.raisedOn, todayIso),
          originalTargetDate: item.originalTargetDate || "",
          priorDates: item.revisedDates.map((d) => fmtShortDate(d)).join(", "),
          currentTargetDate: item.currentTargetDate || "",
          targetDisplay:
            item.targetMode === "DATE" && item.currentTargetDate
              ? fmtShortDate(item.currentTargetDate)
              : getTargetModeLabel(item.targetMode) || "TBD",
          revisionsCount: item.targetRevisionsCount,
          slippageDays: slip,
          progressPercent: item.progressPercent,
          subItemsCount: item.subItems.length,
          latestRemarks: item.latestRemarks || "",
          isClosed: closed,
          isOverdue: overdue,
        };
      });
  }, [items, viewMode, todayIso]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rawRows.filter((r) => {
      if (scope === "ASSIGNED_TO_ME" && r.ownerId !== currentUserId) return false;
      if (scope === "OPEN_ONLY" && r.isClosed) return false;
      if (scope === "OVERDUE_OR_SLIPPED" && !r.isOverdue && r.revisionsCount === 0) return false;

      if (siteFilter && r.siteId !== siteFilter) return false;
      if (teamFilter && r.primaryTeamId !== teamFilter && r.secondaryTeamId !== teamFilter) return false;
      if (categoryFilter && r.categoryId !== categoryFilter) return false;
      if (impactFilter && r.impactCode !== impactFilter) return false;
      if (statusFilter && r.statusCode !== statusFilter) return false;
      if (ownerFilter && r.ownerId !== ownerFilter) return false;

      if (dateFrom && r.raisedOn && r.raisedOn.slice(0, 10) < dateFrom) return false;
      if (dateTo && r.raisedOn && r.raisedOn.slice(0, 10) > dateTo) return false;

      if (q) {
        const hay = [
          r.code,
          r.siteName,
          r.wingLabel,
          r.title,
          r.actionByLabel,
          r.ownerName,
          r.categoryName,
          r.latestRemarks,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      for (const [k, v] of Object.entries(colFilters)) {
        const term = v.trim().toLowerCase();
        if (!term) continue;
        const cellVal = String((r as any)[k] ?? "").toLowerCase();
        if (!cellVal.includes(term)) return false;
      }
      return true;
    });
  }, [
    rawRows,
    scope,
    currentUserId,
    siteFilter,
    teamFilter,
    categoryFilter,
    impactFilter,
    statusFilter,
    ownerFilter,
    dateFrom,
    dateTo,
    query,
    colFilters,
  ]);

  const activeColumns = useMemo(
    () => REPORT_COLUMNS.filter((c) => visibleKeys.includes(String(c.key))),
    [visibleKeys]
  );

  const hasFilters = Boolean(
    query ||
      dateFrom ||
      dateTo ||
      siteFilter ||
      teamFilter ||
      categoryFilter ||
      impactFilter ||
      statusFilter ||
      ownerFilter ||
      scope !== "ALL" ||
      Object.values(colFilters).some((v) => v.trim())
  );

  const resetAll = () => {
    setScope("ALL");
    setQuery("");
    setDateFrom("");
    setDateTo("");
    setSiteFilter("");
    setTeamFilter("");
    setCategoryFilter("");
    setImpactFilter("");
    setStatusFilter("");
    setOwnerFilter("");
    setColFilters({});
  };

  const kpis: ReportKPI[] = useMemo(() => {
    const open = filtered.filter((r) => !r.isClosed);
    const high = open.filter((r) => r.impactCode === "HIGH");
    const overdue = open.filter((r) => r.isOverdue);
    const slipped = filtered.filter((r) => r.revisionsCount > 0);
    const closed = filtered.filter((r) => r.isClosed);
    return [
      {
        label: "Total Matching",
        value: filtered.length,
        icon: <Layers className="h-4 w-4" aria-hidden />,
        iconBgClass: "bg-accent-soft",
        iconColorClass: "text-accent-soft-text",
        isActive: scope === "ALL",
        onClick: () => setScope("ALL"),
      },
      {
        label: "Open / Active",
        value: open.length,
        icon: <Flag className="h-4 w-4" aria-hidden />,
        iconBgClass: "bg-info-soft",
        iconColorClass: "text-info-text",
        isActive: scope === "OPEN_ONLY",
        onClick: () => setScope((s) => (s === "OPEN_ONLY" ? "ALL" : "OPEN_ONLY")),
      },
      {
        label: "High Impact",
        value: high.length,
        icon: <Flame className="h-4 w-4" aria-hidden />,
        iconBgClass: "bg-danger-soft",
        iconColorClass: "text-danger-text",
        isActive: impactFilter === "HIGH",
        onClick: () => setImpactFilter((f) => (f === "HIGH" ? "" : "HIGH")),
      },
      {
        label: "Overdue / Slipped",
        value: `${overdue.length} / ${slipped.length}`,
        icon: <AlertTriangle className="h-4 w-4" aria-hidden />,
        iconBgClass: "bg-warning-soft",
        iconColorClass: "text-warning-text",
        isActive: scope === "OVERDUE_OR_SLIPPED",
        onClick: () => setScope((s) => (s === "OVERDUE_OR_SLIPPED" ? "ALL" : "OVERDUE_OR_SLIPPED")),
      },
      {
        label: "Closed / Done",
        value: closed.length,
        icon: <CheckCircle2 className="h-4 w-4" aria-hidden />,
        iconBgClass: "bg-success-soft",
        iconColorClass: "text-success-text",
        isActive: statusFilter === "CLOSED",
        onClick: () => setStatusFilter((s) => (s === "CLOSED" ? "" : "CLOSED")),
      },
    ];
  }, [filtered, scope, impactFilter, statusFilter]);

  const getExportVal = (col: ColumnDef, r: FlatReportRow): string | number => {
    switch (col.key) {
      case "raisedOn":
        return fmtShortDate(r.raisedOn);
      case "originalTargetDate":
        return fmtShortDate(r.originalTargetDate);
      case "slippageDays":
        return r.slippageDays !== null ? `${r.slippageDays}d` : "—";
      case "ageingDays":
        return r.ageingDays !== null ? `${r.ageingDays}d` : "—";
      case "progressPercent":
        return `${r.progressPercent}%`;
      default:
        return (r as any)[col.key] ?? "—";
    }
  };

  const exportExcel = async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Task Tracker Report");
    ws.columns = activeColumns.map((col) => ({
      header: col.label,
      key: String(col.key),
      width: col.key === "title" || col.key === "latestRemarks" ? 36 : 18,
    }));
    ws.getRow(1).eachCell((c) => {
      c.font = { bold: true };
    });
    for (const r of filtered) {
      const obj: Record<string, any> = {};
      for (const col of activeColumns) obj[String(col.key)] = getExportVal(col, r);
      ws.addRow(obj);
    }
    const buf = await wb.xlsx.writeBuffer();
    saveAs(new Blob([buf]), `Chandak_Meet_Task_Tracker_Report_${todayIso}.xlsx`);
    toast.success(`Exported ${filtered.length} rows to Excel`);
  };

  const exportCSV = () => {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = activeColumns.map((c) => esc(c.label)).join(",");
    const lines = filtered.map((r) => activeColumns.map((c) => esc(getExportVal(c, r))).join(","));
    const csv = [header, ...lines].join("\r\n");
    saveAs(new Blob([csv], { type: "text/csv;charset=utf-8;" }), `Chandak_Meet_Task_Tracker_Report_${todayIso}.csv`);
    toast.success(`Exported ${filtered.length} rows to CSV`);
  };

  const exportPDF = () => {
    const doc = new jsPDF("landscape");
    doc.text(`Chandak Meet - Task Tracker Report (${todayIso})`, 14, 14);
    autoTable(doc, {
      head: [activeColumns.map((c) => c.label)],
      body: filtered.map((r) => activeColumns.map((c) => String(getExportVal(c, r)))),
      startY: 20,
      styles: { fontSize: 7.5 },
      headStyles: { fillColor: [30, 41, 59] },
    });
    doc.save(`Chandak_Meet_Task_Tracker_Report_${todayIso}.pdf`);
    toast.success("PDF report downloaded");
  };

  const toggleColumn = (key: string) => {
    setVisibleKeys((prev) =>
      prev.includes(key)
        ? prev.length > 1
          ? prev.filter((k) => k !== key)
          : prev
        : [...prev, key]
    );
  };

  return (
    <div className="w-full min-w-0 space-y-4">
      <PageHeader
        title="Task Tracker Report"
        description="Detailed Red Flags, Readiness Milestones, Target Date Slippage, Ageing, and Ownership Audit Report."
        icon={<FileSpreadsheet className="h-5 w-5" aria-hidden />}
        breadcrumbs={[
          { label: "Chandak Meet", href: "/meet" },
          { label: "Task Tracker", href: "/meet/tracker" },
          { label: "Detailed Report" },
        ]}
        actions={
          <>
            <Link
              href="/meet/tracker"
              className="inline-flex min-h-11 md:min-h-[var(--control-h,36px)] items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium text-foreground hover:bg-surface-hover"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden />
              Back to Tracker
            </Link>
            <AppButton
              type="button"
              variant="outline"
              size="md"
              isLoading={refreshing}
              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden />}
              onClick={handleRefresh}
              className="min-h-11 md:min-h-9"
            >
              Refresh
            </AppButton>
            <AppButton
              type="button"
              variant="outline"
              size="md"
              leftIcon={<Download className="h-4 w-4" aria-hidden />}
              onClick={exportCSV}
              className="min-h-11 md:min-h-9"
            >
              CSV
            </AppButton>
            <AppButton
              type="button"
              variant="outline"
              size="md"
              leftIcon={<FileText className="h-4 w-4" aria-hidden />}
              onClick={exportPDF}
              className="min-h-11 md:min-h-9"
            >
              PDF
            </AppButton>
            <AppButton
              type="button"
              variant="primary"
              size="md"
              leftIcon={<FileSpreadsheet className="h-4 w-4" aria-hidden />}
              onClick={exportExcel}
              className="min-h-11 md:min-h-9"
            >
              Export Excel
            </AppButton>
          </>
        }
      />

      {/* Row 1: Entity Type Tabs & Scope Switch (matching Workspace Task Report) */}
      <div className="flex w-full min-w-0 flex-col gap-3 border-b border-border pb-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "ALL" as const, label: "All Records", icon: Layers },
            { id: "RED_FLAG" as const, label: "Critical Red Flags", icon: Flag },
            { id: "READINESS_MILESTONE" as const, label: "Readiness Milestones", icon: CalendarClock },
            { id: "SUB_ITEMS" as const, label: "Sub-Items Breakdown", icon: ListChecks },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = viewMode === tab.id;
            return (
              <AppButton
                key={tab.id}
                type="button"
                variant={active ? "secondary" : "ghost"}
                size="sm"
                leftIcon={<Icon className="h-3.5 w-3.5" aria-hidden />}
                onClick={() => setViewMode(tab.id)}
                className={cn(
                  "min-h-10 sm:min-h-8",
                  active && "border-primary bg-accent-soft text-accent-soft-text"
                )}
              >
                {tab.label}
              </AppButton>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-elevated p-1">
          {(["ALL", "ASSIGNED_TO_ME", "OPEN_ONLY", "OVERDUE_OR_SLIPPED"] as ReportScope[]).map((sc) => (
            <AppButton
              key={sc}
              type="button"
              size="sm"
              variant={scope === sc ? "secondary" : "ghost"}
              onClick={() => setScope(sc)}
              className={cn(
                "min-h-9 sm:min-h-7 text-[12px]",
                scope === sc && "bg-surface text-accent-soft-text shadow-xs"
              )}
            >
              {sc === "ALL"
                ? "All Scope"
                : sc === "ASSIGNED_TO_ME"
                ? "Assigned To Me"
                : sc === "OPEN_ONLY"
                ? "Open Only"
                : "Overdue & Slipped"}
            </AppButton>
          ))}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <ReportKPIBar kpis={kpis} />

      {/* Row 2: Search, Date Range, Master Dropdown Filters & Columns Toggle */}
      <div className="w-full min-w-0 space-y-2.5 rounded-xl border border-border bg-surface p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full min-w-0 sm:min-w-[220px] sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            <input
              id="report-search"
              name="q"
              aria-label="Search report"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search code, site, deliverable, owner, remarks..."
              className="h-11 md:h-[var(--control-h,36px)] w-full rounded-md border border-border bg-surface pl-9 pr-3 text-[16px] md:text-[13px] text-foreground focus:border-primary focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-sunken/40 px-2.5 py-1.5 text-[12px]">
            <span className="font-medium text-muted">Raised:</span>
            <input
              id="report-date-from"
              name="dateFrom"
              aria-label="Raised from date"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="h-[var(--control-h,36px)] sm:h-7 rounded border border-border bg-surface px-2 text-[14px] sm:text-[12px] text-foreground"
            />
            <span className="text-muted">to</span>
            <input
              id="report-date-to"
              name="dateTo"
              aria-label="Raised to date"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="h-[var(--control-h,36px)] sm:h-7 rounded border border-border bg-surface px-2 text-[14px] sm:text-[12px] text-foreground"
            />
          </div>

          <AppButton
            type="button"
            variant={showColPicker ? "secondary" : "outline"}
            size="md"
            leftIcon={<Columns3 className="h-4 w-4" aria-hidden />}
            onClick={() => setShowColPicker((p) => !p)}
            className="min-h-11 md:min-h-9"
          >
            Columns ({activeColumns.length})
          </AppButton>

          <ResetFiltersButton hasFilters={hasFilters} onReset={resetAll} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select id="report-site" name="site" aria-label="Filter by Site" value={siteFilter} onChange={(e) => setSiteFilter(e.target.value)} className={filterSelectCls}>
            <option value="">All Sites &amp; Tracks</option>
            {initialSites.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          <select id="report-team" name="team" aria-label="Filter by Team" value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)} className={filterSelectCls}>
            <option value="">All Teams</option>
            {initialTeams.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>

          <select id="report-category" name="category" aria-label="Filter by Category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className={filterSelectCls}>
            <option value="">All Categories</option>
            {initialCategories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <select id="report-impact" name="impact" aria-label="Filter by Impact" value={impactFilter} onChange={(e) => setImpactFilter(e.target.value)} className={filterSelectCls}>
            <option value="">All Impacts</option>
            {initialImpacts.map((imp) => (
              <option key={imp.id} value={imp.code}>{imp.name}</option>
            ))}
          </select>

          <select id="report-status" name="status" aria-label="Filter by Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={filterSelectCls}>
            <option value="">All Statuses</option>
            {initialStatuses.map((st) => (
              <option key={st.id} value={st.code}>{st.name}</option>
            ))}
          </select>

          <select id="report-owner" name="owner" aria-label="Filter by Owner" value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)} className={filterSelectCls}>
            <option value="">All Owners</option>
            {initialUsers.map((u) => (
              <option key={u.id} value={u.id}>{u.fullName}</option>
            ))}
          </select>
        </div>

        {/* Inline Column Visibility Picker (phone-safe, zero portal bugs) */}
        {showColPicker && (
          <div className="flex flex-wrap gap-2 rounded-lg border border-border bg-sunken/40 p-3">
            {REPORT_COLUMNS.map((col) => {
              const checked = visibleKeys.includes(String(col.key));
              return (
                <label
                  key={String(col.key)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-[12px] text-foreground"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleColumn(String(col.key))}
                    className="h-3.5 w-3.5"
                  />
                  {col.label}
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Detailed Report Table (Desktop/Tablet scroll inside card + Phone Cards) */}
      <div className="w-full min-w-0 overflow-hidden rounded-xl border border-border bg-surface">
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              kind="no-results"
              title="No Task Tracker records match these filters"
              description="Try clearing a filter or changing the report scope."
              action={hasFilters ? <ResetFiltersButton hasFilters={hasFilters} onReset={resetAll} alwaysShow /> : undefined}
            />
          </div>
        ) : (
          <AppTableContainer className="w-full max-w-full overflow-x-auto" maxHeight="70vh">
            <AppTable cardsOnPhone zebra>
              <AppTableHeader>
                <AppTableRow>
                  {activeColumns.map((col) => (
                    <AppTableHead
                      key={String(col.key)}
                      style={{ minWidth: col.minWidth }}
                      className={cn(
                        "align-top",
                        col.sticky && "sticky left-0 z-[30] bg-elevated shadow-[4px_0_8px_rgba(0,0,0,0.06)]",
                        col.alignRight && "text-right"
                      )}
                    >
                      <div className="space-y-1.5 py-1">
                        <div>{col.label}</div>
                        <input
                          type="text"
                          aria-label={`Filter column ${col.label}`}
                          value={colFilters[String(col.key)] || ""}
                          onChange={(e) =>
                            setColFilters((prev) => ({ ...prev, [String(col.key)]: e.target.value }))
                          }
                          placeholder={`Filter ${col.label}...`}
                          className="h-7 w-full rounded border border-border bg-surface px-2 text-[11px] font-normal text-foreground placeholder:text-muted focus:border-primary focus:outline-none"
                        />
                      </div>
                    </AppTableHead>
                  ))}
                  <AppTableHead className="w-12 text-right">Open</AppTableHead>
                </AppTableRow>
              </AppTableHeader>

              <AppTableBody>
                {filtered.map((row) => {
                  const impTone = getImpactBadgeTone(row.impactCode, row.statusCode);
                  const stTone = getStatusBadgeTone(row.statusCode);

                  return (
                    <AppTableRow
                      key={row.rowKey}
                      onClick={() => router.push(`/meet/tracker/${row.itemId}`)}
                      className="cursor-pointer transition-colors hover:bg-surface-hover/70"
                    >
                      {activeColumns.map((col) => {
                        const key = col.key;
                        if (key === "code") {
                          return (
                            <AppTableCell
                              key={String(key)}
                              className="sticky left-0 z-[10] bg-surface font-mono text-[12px] font-semibold text-primary whitespace-nowrap shadow-[4px_0_8px_rgba(0,0,0,0.04)]"
                            >
                              <Link href={`/meet/tracker/${row.itemId}`} onClick={(e) => e.stopPropagation()} className="hover:underline">
                                {row.code}
                              </Link>
                            </AppTableCell>
                          );
                        }
                        if (key === "impactCode") {
                          return (
                            <AppTableCell key={String(key)}>
                              <span className={cn("inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap", impTone.pillClass)}>
                                <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
                                {impTone.label}
                              </span>
                            </AppTableCell>
                          );
                        }
                        if (key === "statusCode") {
                          return (
                            <AppTableCell key={String(key)}>
                              <span className={cn("inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap", stTone.pillClass)}>
                                {stTone.label}
                              </span>
                            </AppTableCell>
                          );
                        }
                        if (key === "priorDates") {
                          return (
                            <AppTableCell key={String(key)} className="text-[12px] text-muted line-through tabular-nums">
                              {row.priorDates || "—"}
                            </AppTableCell>
                          );
                        }
                        if (key === "targetDisplay") {
                          return (
                            <AppTableCell
                              key={String(key)}
                              className={cn(
                                "text-[12px] font-medium whitespace-nowrap tabular-nums",
                                row.isClosed ? "text-success-text" : row.isOverdue ? "text-danger-text font-semibold" : "text-foreground"
                              )}
                            >
                              {row.targetDisplay}
                            </AppTableCell>
                          );
                        }
                        if (key === "raisedOn" || key === "originalTargetDate") {
                          return (
                            <AppTableCell key={String(key)} className="text-[12px] text-subtle whitespace-nowrap tabular-nums">
                              {fmtShortDate(row[key] as string)}
                            </AppTableCell>
                          );
                        }
                        if (key === "slippageDays") {
                          return (
                            <AppTableCell
                              key={String(key)}
                              className={cn(
                                "text-right text-[12px] font-medium tabular-nums whitespace-nowrap",
                                (row.slippageDays || 0) > 0 ? "text-warning-text" : "text-muted"
                              )}
                            >
                              {row.slippageDays !== null ? `${row.slippageDays > 0 ? `+${row.slippageDays}` : row.slippageDays}d` : "—"}
                            </AppTableCell>
                          );
                        }
                        if (key === "ageingDays") {
                          return (
                            <AppTableCell key={String(key)} className="text-right text-[12px] text-foreground tabular-nums whitespace-nowrap">
                              {row.ageingDays !== null ? `${row.ageingDays}d` : "—"}
                            </AppTableCell>
                          );
                        }
                        if (key === "progressPercent") {
                          return (
                            <AppTableCell key={String(key)} className="text-right text-[12px] font-medium tabular-nums whitespace-nowrap">
                              {row.progressPercent}%
                            </AppTableCell>
                          );
                        }
                        if (key === "revisionsCount" || key === "subItemsCount") {
                          return (
                            <AppTableCell key={String(key)} className="text-right text-[12px] tabular-nums">
                              {row[key]}
                            </AppTableCell>
                          );
                        }
                        if (key === "latestRemarks" || key === "title") {
                          return (
                            <AppTableCell key={String(key)} className="text-[12.5px] text-foreground">
                              <div className="line-clamp-2 break-words">{row[key] || "—"}</div>
                            </AppTableCell>
                          );
                        }
                        return (
                          <AppTableCell key={String(key)} className="text-[12.5px] text-foreground">
                            {String(row[key] || "—")}
                          </AppTableCell>
                        );
                      })}
                      <AppTableCell className="text-right">
                        <Link
                          href={`/meet/tracker/${row.itemId}`}
                          onClick={(e) => e.stopPropagation()}
                          title={`Open ${row.code}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-primary"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                        </Link>
                      </AppTableCell>
                    </AppTableRow>
                  );
                })}
              </AppTableBody>
            </AppTable>
          </AppTableContainer>
        )}
      </div>
    </div>
  );
}
