"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Flag,
  Flame,
  Plus,
  RotateCcw,
  Search,
  Upload,
} from "lucide-react";
import { toast } from "react-toastify";
import type {
  TrackerCategoryRow,
  TrackerImpactRow,
  TrackerItemKindRow,
  TrackerItemRow,
  TrackerSiteRow,
  TrackerStatusRow,
  TrackerSubItemRow,
  TrackerTargetModeRow,
  TrackerTeamRow,
  TrackerUserOption,
} from "@/lib/actions/meet/tracker";
import {
  deleteTrackerItemAction,
  exportTrackerExcelAction,
  getTaskTrackerBootstrapAction,
  importTrackerExcelAction,
  saveTrackerSubItemAction,
  updateTrackerWorkflowAction,
} from "@/lib/actions/meet/tracker";
import type { TrackerMailConfig } from "@/lib/meet/tracker-jobs-internal";
import { PageHeader } from "@/components/layout/PageHeader";
import { AppButton } from "@/components/ui/AppButton";
import { AppTabs } from "@/components/ui/AppTabs";
import { MetricStrip, type MetricItem } from "@/components/ui/MetricStrip";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { RedFlagTableView } from "./RedFlagTableView";
import { TrackerBoardView } from "./TrackerBoardView";
import {
  TrackerItemEditorDialog,
  TrackerSubItemEditorDialog,
  TrackerTimelineDialog,
} from "./TrackerTimelineDrawer";
import { TrackerMailSettingsView, TrackerMastersView } from "./TrackerMastersAndMailView";
import { downloadBase64File, isItemClosed, isItemOverdue, todayIsoLocal } from "./tracker-ui-utils";

const filterSelectCls =
  "h-11 md:h-9 w-full sm:w-auto min-w-0 max-w-full rounded-md border border-border bg-surface px-2.5 text-[16px] md:text-[13px] text-foreground focus:border-primary focus:outline-none";

interface TaskTrackerShellProps {
  initialCurrentUserId?: string;
  initialCanManage: boolean;
  initialCanAdmin: boolean;
  initialSites: TrackerSiteRow[];
  initialTeams: TrackerTeamRow[];
  initialCategories: TrackerCategoryRow[];
  initialImpacts: TrackerImpactRow[];
  initialStatuses: TrackerStatusRow[];
  initialTargetModes?: TrackerTargetModeRow[];
  initialItemKinds?: TrackerItemKindRow[];
  initialUsers: TrackerUserOption[];
  initialItems: TrackerItemRow[];
  initialMailConfig: TrackerMailConfig;
  initialItemId?: string;
}

export function TaskTrackerShell({
  initialCurrentUserId = "",
  initialCanManage,
  initialCanAdmin,
  initialSites,
  initialTeams,
  initialCategories,
  initialImpacts,
  initialStatuses,
  initialTargetModes = [],
  initialItemKinds = [],
  initialUsers,
  initialItems,
  initialMailConfig,
  initialItemId,
}: TaskTrackerShellProps) {
  const [currentUserId, setCurrentUserId] = useState(initialCurrentUserId);
  const [canManage, setCanManage] = useState(initialCanManage);
  const [canAdmin, setCanAdmin] = useState(initialCanAdmin);
  const [sites, setSites] = useState(initialSites);
  const [teams, setTeams] = useState(initialTeams);
  const [categories, setCategories] = useState(initialCategories);
  const [impacts, setImpacts] = useState(initialImpacts);
  const [statuses, setStatuses] = useState(initialStatuses);
  const [targetModes, setTargetModes] = useState(initialTargetModes);
  const [itemKinds, setItemKinds] = useState(initialItemKinds);
  const [users, setUsers] = useState(initialUsers);
  const [items, setItems] = useState(initialItems);
  const [mailConfig, setMailConfig] = useState(initialMailConfig);

  const [activeTab, setActiveTab] = useState<"RED_FLAGS" | "MILESTONES" | "MASTERS" | "MAIL">("RED_FLAGS");
  const [viewStyle, setViewStyle] = useState<"LIST" | "GROUPED" | "BOARD">("LIST");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("meet_tracker_view_style");
      if (saved === "LIST" || saved === "GROUPED" || saved === "BOARD") {
        setViewStyle(saved);
      }
    } catch {
      // Ignore storage access issues
    }
  }, []);

  const handleViewStyleChange = (next: string) => {
    const val = next === "GROUPED" || next === "BOARD" ? next : "LIST";
    setViewStyle(val);
    try {
      window.localStorage.setItem("meet_tracker_view_style", val);
    } catch {
      // Ignore storage access issues
    }
  };
  const [siteFilter, setSiteFilter] = useState("");
  const [teamFilter, setTeamFilter] = useState("");
  const [impactFilter, setImpactFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "OPEN" | "OVERDUE" | "REVISED" | "CLOSED">("ALL");

  const [timelineItem, setTimelineItem] = useState<TrackerItemRow | null>(() =>
    initialItemId ? initialItems.find((i) => i.id === initialItemId) || null : null
  );
  const [editorState, setEditorState] = useState<{
    open: boolean;
    item: TrackerItemRow | null;
    kind: "RED_FLAG" | "READINESS_MILESTONE";
  }>({ open: false, item: null, kind: "RED_FLAG" });
  const [subEditorState, setSubEditorState] = useState<{
    open: boolean;
    parent: TrackerItemRow | null;
    sub: TrackerSubItemRow | null;
  }>({ open: false, parent: null, sub: null });

  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const todayIso = useMemo(() => todayIsoLocal(), []);

  const refreshData = async () => {
    const res = await getTaskTrackerBootstrapAction();
    if (!res.success) {
      toast.error(res.error || "Could not refresh Task Tracker.");
      return;
    }
    if (res.currentUserId) setCurrentUserId(res.currentUserId);
    setCanManage(!!res.canManage);
    setCanAdmin(!!res.canAdmin);
    if (res.sites) setSites(res.sites);
    if (res.teams) setTeams(res.teams);
    if (res.categories) setCategories(res.categories);
    if (res.impacts) setImpacts(res.impacts);
    if (res.statuses) setStatuses(res.statuses);
    if (res.targetModes) setTargetModes(res.targetModes);
    if (res.itemKinds) setItemKinds(res.itemKinds);
    if (res.users) setUsers(res.users);
    if (res.items) {
      setItems(res.items);
      if (timelineItem) {
        const updated = res.items.find((x) => x.id === timelineItem.id) || null;
        setTimelineItem(updated);
      }
    }
    if (res.mailConfig) setMailConfig(res.mailConfig);
  };

  const redFlagsAll = useMemo(() => items.filter((i) => i.itemKind === "RED_FLAG"), [items]);
  const milestonesAll = useMemo(() => items.filter((i) => i.itemKind === "READINESS_MILESTONE"), [items]);

  const activeKindItems = activeTab === "MILESTONES" ? milestonesAll : redFlagsAll;

  const kpis = useMemo(() => {
    const source = activeTab === "MILESTONES" ? milestonesAll : redFlagsAll;
    const open = source.filter((i) => !isItemClosed(i));
    const high = open.filter((i) => i.impactCode === "HIGH");
    const overdue = open.filter((i) => isItemOverdue(i, todayIso));
    const revised = open.filter((i) => i.targetRevisionsCount > 0);
    const closed = source.filter((i) => isItemClosed(i));
    return { open: open.length, high: high.length, overdue: overdue.length, revised: revised.length, closed: closed.length };
  }, [activeTab, redFlagsAll, milestonesAll, todayIso]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeKindItems.filter((item) => {
      if (siteFilter && item.siteId !== siteFilter) return false;
      if (teamFilter && item.primaryTeamId !== teamFilter && item.secondaryTeamId !== teamFilter) return false;
      if (impactFilter && item.impactCode !== impactFilter) return false;
      if (statusFilter === "OPEN" && isItemClosed(item)) return false;
      if (statusFilter === "CLOSED" && !isItemClosed(item)) return false;
      if (statusFilter === "OVERDUE" && !isItemOverdue(item, todayIso)) return false;
      if (statusFilter === "REVISED" && item.targetRevisionsCount === 0) return false;

      if (q) {
        const haystack = [
          item.code,
          item.siteName,
          item.wingLabel,
          item.title,
          item.actionByLabel,
          item.ownerName,
          item.latestRemarks,
          ...item.subItems.map((s) => `${s.wingGroup || ""} ${s.title}`),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [activeKindItems, siteFilter, teamFilter, impactFilter, statusFilter, searchQuery, todayIso]);

  const metricItems: MetricItem[] = [
    {
      id: "open",
      label: activeTab === "MILESTONES" ? "Pending Milestones" : "Open Red Flags",
      value: kpis.open,
      tone: "accent",
      icon: <Flag className="h-4 w-4" aria-hidden />,
      active: statusFilter === "OPEN",
      onClick: () => setStatusFilter((s) => (s === "OPEN" ? "ALL" : "OPEN")),
    },
    {
      id: "high",
      label: "High Impact",
      value: kpis.high,
      tone: "danger",
      icon: <Flame className="h-4 w-4" aria-hidden />,
      active: impactFilter === "HIGH",
      onClick: () => setImpactFilter((f) => (f === "HIGH" ? "" : "HIGH")),
    },
    {
      id: "overdue",
      label: "Overdue",
      value: kpis.overdue,
      tone: "warning",
      icon: <AlertTriangle className="h-4 w-4" aria-hidden />,
      active: statusFilter === "OVERDUE",
      onClick: () => setStatusFilter((s) => (s === "OVERDUE" ? "ALL" : "OVERDUE")),
    },
    {
      id: "revised",
      label: "Target Revised",
      value: kpis.revised,
      tone: "info",
      icon: <CalendarClock className="h-4 w-4" aria-hidden />,
      active: statusFilter === "REVISED",
      onClick: () => setStatusFilter((s) => (s === "REVISED" ? "ALL" : "REVISED")),
    },
    {
      id: "closed",
      label: "Closed",
      value: kpis.closed,
      tone: "success",
      icon: <CheckCircle2 className="h-4 w-4" aria-hidden />,
      active: statusFilter === "CLOSED",
      onClick: () => setStatusFilter((s) => (s === "CLOSED" ? "ALL" : "CLOSED")),
    },
  ];

  const handleToggleSubStatus = async (item: TrackerItemRow, sub: TrackerSubItemRow) => {
    const nextStatus = sub.statusCode === "COMPLETED" ? "OPEN" : "COMPLETED";
    const res = await saveTrackerSubItemAction({
      id: sub.id,
      itemId: item.id,
      wingGroup: sub.wingGroup,
      title: sub.title,
      ownerId: sub.ownerId,
      teamId: sub.teamId,
      currentTargetDate: sub.currentTargetDate,
      statusCode: nextStatus,
      remarks: sub.remarks,
    });
    if (!res.success) {
      toast.error(res.error || "Could not update sub-item.");
      return;
    }
    toast.success(nextStatus === "COMPLETED" ? `Sub-item #${sub.seqNo} completed` : `Sub-item #${sub.seqNo} reopened`);
    await refreshData();
  };

  const handleMoveBoardStatus = async (item: TrackerItemRow, nextStatusCode: string) => {
    const previousStatus = item.statusCode;
    setItems((prev) =>
      prev.map((row) => (row.id === item.id ? { ...row, statusCode: nextStatusCode } : row))
    );
    const res = await updateTrackerWorkflowAction({
      itemId: item.id,
      statusCode: nextStatusCode,
    });
    if (!res.success) {
      setItems((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, statusCode: previousStatus } : row))
      );
      toast.error(res.error || "Could not move status.");
      return;
    }
    toast.success(`${item.code} moved to ${nextStatusCode.replace(/_/g, " ")}`);
    await refreshData();
  };

  const handleDeleteItem = async (item: TrackerItemRow) => {
    const ok = await confirmAction({
      title: `Delete ${item.code}?`,
      description: `Move "${item.title.slice(0, 80)}" to deleted archive.`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    const res = await deleteTrackerItemAction(item.id);
    if (!res.success) {
      toast.error(res.error || "Could not delete item.");
      return;
    }
    toast.success(`${item.code} deleted`);
    await refreshData();
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await exportTrackerExcelAction();
      if (!res.success || !res.base64 || !res.fileName) {
        toast.error(res.error || "Export failed.");
        return;
      }
      downloadBase64File(
        res.base64,
        res.fileName,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      toast.success(`Exported ${res.fileName}`);
    } finally {
      setExporting(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const ok = await confirmAction({
      title: "Import Red Flags Workbook?",
      description: `Parse "${file.name}" and upsert matching site items, readiness milestones, and sub-items.`,
      confirmLabel: "Import Workbook",
    });
    if (!ok) return;

    setImporting(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      const res = await importTrackerExcelAction(fd);
      if (!res.success) {
        toast.error(res.error || "Import failed.");
        return;
      }
      toast.success(
        `Imported ${res.insertedFlags ?? 0} Red Flags, ${res.insertedMilestones ?? 0} Milestones, ${res.insertedSubItems ?? 0} Sub-Items`
      );
      await refreshData();
    } finally {
      setImporting(false);
    }
  };

  const hasFilters = !!(searchQuery || siteFilter || teamFilter || impactFilter || statusFilter !== "ALL");

  return (
    <div className="w-full min-w-0 space-y-4">
      <PageHeader
        title="Task Tracker"
        description="Site-wise Critical Red Flags, Project Readiness Milestones, Target Date Revision Audit, and Automated Leadership Digests."
        icon={<Flag className="h-5 w-5" aria-hidden />}
        breadcrumbs={[
          { label: "Chandak Meet", href: "/meet" },
          { label: "Task Tracker" },
        ]}
        actions={
          <>
            <input
              ref={fileInputRef}
              id="tracker-import-xlsx"
              name="tracker_import_xlsx"
              aria-label="Import Red Flags Excel workbook"
              type="file"
              accept=".xlsx,.xls"
              onChange={handleImportFile}
              className="hidden"
            />
            <Link
              href="/meet/tracker/report"
              className="inline-flex min-h-11 md:min-h-[var(--control-h,36px)] items-center gap-1.5 rounded-md border border-border-active bg-surface px-3 text-[13.5px] font-medium text-foreground hover:bg-surface-hover"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden />
              Detailed Report
            </Link>
            <AppButton
              type="button"
              variant="outline"
              size="md"
              isLoading={exporting}
              leftIcon={<Download className="h-4 w-4" aria-hidden />}
              onClick={handleExport}
              className="min-h-11 md:min-h-9"
            >
              Export Excel
            </AppButton>
            {canAdmin && (
              <AppButton
                type="button"
                variant="outline"
                size="md"
                isLoading={importing}
                leftIcon={<Upload className="h-4 w-4" aria-hidden />}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-11 md:min-h-9"
              >
                Import .xlsx
              </AppButton>
            )}
            {canManage && (
              <AppButton
                type="button"
                size="md"
                leftIcon={<Plus className="h-4 w-4" aria-hidden />}
                onClick={() =>
                  setEditorState({
                    open: true,
                    item: null,
                    kind: activeTab === "MILESTONES" ? "READINESS_MILESTONE" : "RED_FLAG",
                  })
                }
                className="min-h-11 md:min-h-9"
              >
                {activeTab === "MILESTONES" ? "New Milestone" : "New Red Flag"}
              </AppButton>
            )}
          </>
        }
      />

      {/* Module Sub-Tabs */}
      <AppTabs
        variant="underline"
        aria-label="Task Tracker sections"
        className="w-full min-w-0 overflow-y-hidden"
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as typeof activeTab)}
        items={[
          { id: "RED_FLAGS", label: "Critical Red Flags", count: redFlagsAll.length },
          { id: "MILESTONES", label: "Project Readiness Milestones", count: milestonesAll.length },
          { id: "MASTERS", label: "Sites, Teams & SLA Masters" },
          { id: "MAIL", label: "Weekly Digest & Mail Rules" },
        ]}
      />

      {(activeTab === "RED_FLAGS" || activeTab === "MILESTONES") && (
        <>
          <MetricStrip items={metricItems} columns={5} />

          {/* Responsive Filter Toolbar */}
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-3">
            <div className="relative w-full min-w-0 sm:min-w-[200px] sm:flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <input
                id="tracker-filter-search"
                name="q"
                aria-label="Search tracker items"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search site, red flag, owner, remarks..."
                className="h-11 md:h-[var(--control-h,36px)] w-full rounded-md border border-border bg-surface pl-9 pr-3 text-[16px] md:text-[13px] text-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <select
              id="tracker-filter-site"
              name="site"
              aria-label="Filter by Site"
              value={siteFilter}
              onChange={(e) => setSiteFilter(e.target.value)}
              className={filterSelectCls}
            >
              <option value="">All Sites &amp; Tracks</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>

            <select
              id="tracker-filter-team"
              name="team"
              aria-label="Filter by Action Team"
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
              className={filterSelectCls}
            >
              <option value="">All Teams</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>

            <select
              id="tracker-filter-impact"
              name="impact"
              aria-label="Filter by Impact"
              value={impactFilter}
              onChange={(e) => setImpactFilter(e.target.value)}
              className={filterSelectCls}
            >
              <option value="">All Impacts</option>
              {impacts.map((imp) => (
                <option key={imp.id} value={imp.code}>{imp.name}</option>
              ))}
            </select>

            {hasFilters && (
              <AppButton
                type="button"
                variant="ghost"
                size="sm"
                leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden />}
                onClick={() => {
                  setSearchQuery("");
                  setSiteFilter("");
                  setTeamFilter("");
                  setImpactFilter("");
                  setStatusFilter("ALL");
                }}
                className="min-h-11 md:min-h-9"
              >
                Reset
              </AppButton>
            )}

            <div className="ml-auto flex shrink-0 items-center">
              <AppTabs
                variant="segmented"
                aria-label="Tracker display view"
                value={viewStyle}
                onValueChange={handleViewStyleChange}
                items={[
                  { id: "LIST", label: "List" },
                  { id: "GROUPED", label: "Site Grouped" },
                  { id: "BOARD", label: "Board" },
                ]}
              />
            </div>
          </div>

          {viewStyle === "BOARD" ? (
            <TrackerBoardView
              items={filteredItems}
              statuses={statuses}
              mode={activeTab === "MILESTONES" ? "READINESS_MILESTONE" : "RED_FLAG"}
              canManage={canManage}
              currentUserId={currentUserId}
              onMoveStatus={handleMoveBoardStatus}
              onOpenTimeline={(item) => setTimelineItem(item)}
            />
          ) : (
            <RedFlagTableView
              items={filteredItems}
              sites={sites}
              mode={activeTab === "MILESTONES" ? "READINESS_MILESTONE" : "RED_FLAG"}
              layoutMode={viewStyle}
              canManage={canManage}
              canAdmin={canAdmin}
              onOpenTimeline={(item) => setTimelineItem(item)}
              onEditItem={(item) => setEditorState({ open: true, item, kind: item.itemKind })}
              onAddSubItem={(item) => setSubEditorState({ open: true, parent: item, sub: null })}
              onEditSubItem={(item, sub) => setSubEditorState({ open: true, parent: item, sub })}
              onToggleSubItemStatus={handleToggleSubStatus}
              onDeleteItem={handleDeleteItem}
            />
          )}
        </>
      )}

      {activeTab === "MASTERS" && (
        <TrackerMastersView
          canAdmin={canAdmin}
          sites={sites}
          teams={teams}
          categories={categories}
          impacts={impacts}
          statuses={statuses}
          targetModes={targetModes}
          itemKinds={itemKinds}
          users={users}
          onRefresh={refreshData}
        />
      )}

      {activeTab === "MAIL" && (
        <TrackerMailSettingsView
          canAdmin={canAdmin}
          config={mailConfig}
          users={users}
          onRefresh={refreshData}
        />
      )}

      <TrackerTimelineDialog
        item={timelineItem}
        open={!!timelineItem}
        onOpenChange={(open) => {
          if (!open) setTimelineItem(null);
        }}
        canManage={canManage}
        onEditItem={(item) => setEditorState({ open: true, item, kind: item.itemKind })}
        onAddSubItem={(item) => setSubEditorState({ open: true, parent: item, sub: null })}
        onRefresh={refreshData}
      />

      <TrackerItemEditorDialog
        open={editorState.open}
        onOpenChange={(open) => setEditorState((prev) => ({ ...prev, open }))}
        editingItem={editorState.item}
        defaultKind={editorState.kind}
        sites={sites}
        teams={teams}
        categories={categories}
        impacts={impacts}
        statuses={statuses}
        targetModes={targetModes}
        itemKinds={itemKinds}
        users={users}
        onSaved={refreshData}
      />

      <TrackerSubItemEditorDialog
        open={subEditorState.open}
        onOpenChange={(open) => setSubEditorState((prev) => ({ ...prev, open }))}
        parentItem={subEditorState.parent}
        editingSub={subEditorState.sub}
        sites={sites}
        teams={teams}
        statuses={statuses}
        users={users}
        onSaved={refreshData}
      />
    </div>
  );
}
