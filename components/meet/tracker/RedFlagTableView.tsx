"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  ExternalLink,
  History,
  ListChecks,
  Plus,
  Trash2,
} from "lucide-react";
import type { TrackerItemRow, TrackerSiteRow, TrackerSubItemRow } from "@/lib/actions/meet/tracker";
import { AppButton } from "@/components/ui/AppButton";
import { AppTable, AppTableBody, AppTableCell, AppTableContainer, AppTableHead, AppTableHeader, AppTableRow } from "@/components/ui/AppTable";
import { StatusBadge } from "@/components/ui/data";
import { EmptyState } from "@/components/ui/feedback/States";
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

export type TrackerLayoutMode = "LIST" | "GROUPED";

interface RedFlagTableViewProps {
  items: TrackerItemRow[];
  sites: TrackerSiteRow[];
  mode: "RED_FLAG" | "READINESS_MILESTONE";
  layoutMode?: TrackerLayoutMode;
  canManage: boolean;
  canAdmin: boolean;
  onOpenTimeline: (item: TrackerItemRow) => void;
  onEditItem: (item: TrackerItemRow) => void;
  onAddSubItem: (item: TrackerItemRow) => void;
  onEditSubItem: (item: TrackerItemRow, sub: TrackerSubItemRow) => void;
  onToggleSubItemStatus: (item: TrackerItemRow, sub: TrackerSubItemRow) => Promise<void>;
  onDeleteItem: (item: TrackerItemRow) => Promise<void>;
}

function TargetStack({ item, todayIso }: { item: TrackerItemRow; todayIso: string }) {
  const overdue = isItemOverdue(item, todayIso);
  const closed = isItemClosed(item);
  const modeLabel = getTargetModeLabel(item.targetMode);

  return (
    <div className="space-y-1 text-[12px]">
      {item.revisedDates.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {item.revisedDates.map((d, idx) => (
            <span
              key={`${d}-${idx}`}
              title={`Prior target #${idx + 1}`}
              className="line-through text-muted tabular-nums"
            >
              {fmtShortDate(d)}
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {item.targetMode === "DATE" && item.currentTargetDate ? (
          <span
            className={cn(
              "font-medium tabular-nums",
              closed ? "text-success-text" : overdue ? "font-semibold text-danger-text" : "text-foreground"
            )}
          >
            {fmtShortDate(item.currentTargetDate)}
          </span>
        ) : (
          <span className="inline-flex items-center rounded border border-border bg-sunken px-1.5 py-0.5 text-[11px] font-medium text-subtle">
            {modeLabel || "TBD"}
          </span>
        )}
        {item.targetRevisionsCount > 0 && (
          <span className="inline-flex items-center rounded border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[10.5px] font-medium text-warning-text tabular-nums">
            Rev ×{item.targetRevisionsCount}
          </span>
        )}
        {overdue && !closed && (
          <span className="inline-flex items-center gap-0.5 rounded border border-danger-border bg-danger-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-danger-text tabular-nums">
            <AlertCircle className="h-3 w-3" aria-hidden />
            +{Math.abs(diffDays(item.currentTargetDate, todayIso) ?? 0)}d
          </span>
        )}
      </div>
    </div>
  );
}

function SubItemsExpandedPanel({
  item,
  todayIso,
  canManage,
  onAddSubItem,
  onEditSubItem,
  onToggleSubItemStatus,
}: {
  item: TrackerItemRow;
  todayIso: string;
  canManage: boolean;
  onAddSubItem: (item: TrackerItemRow) => void;
  onEditSubItem: (item: TrackerItemRow, sub: TrackerSubItemRow) => void;
  onToggleSubItemStatus: (item: TrackerItemRow, sub: TrackerSubItemRow) => Promise<void>;
}) {
  return (
    <div className="space-y-2 rounded-lg border border-border bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[12px] font-semibold text-heading">
          Numbered Sub-Items ({item.subItems.filter((s) => s.statusCode === "COMPLETED").length}/{item.subItems.length} completed)
        </div>
        {canManage && (
          <AppButton
            type="button"
            size="sm"
            variant="secondary"
            leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden />}
            onClick={() => onAddSubItem(item)}
          >
            Add Sub-Item
          </AppButton>
        )}
      </div>

      <div className="divide-y divide-border">
        {item.subItems.map((sub) => {
          const done = sub.statusCode === "COMPLETED";
          const subOverdue = !done && !!sub.currentTargetDate && sub.currentTargetDate.slice(0, 10) < todayIso;
          return (
            <div key={sub.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[12.5px]">
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                {canManage ? (
                  <AppButton
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    title={done ? "Reopen Sub-Item" : "Mark Completed"}
                    onClick={() => onToggleSubItemStatus(item, sub)}
                    className={cn("mt-0.5 h-6 w-6", done ? "text-success-text" : "text-muted")}
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden />
                  </AppButton>
                ) : (
                  <span className="mt-1 font-mono text-[11.5px] text-muted">{sub.seqNo}.</span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[11.5px] text-muted">#{sub.seqNo}</span>
                    {sub.wingGroup && (
                      <span className="rounded border border-border bg-sunken px-1.5 py-0.5 text-[10.5px] font-medium text-subtle">
                        {sub.wingGroup}
                      </span>
                    )}
                    <span className={cn("font-medium", done ? "line-through text-muted" : "text-foreground")}>
                      {sub.title}
                    </span>
                  </div>
                  {(sub.ownerName || sub.remarks) && (
                    <div className="mt-0.5 text-[11.5px] text-muted">
                      {sub.ownerName ? `Owner: ${sub.ownerName}` : ""}
                      {sub.ownerName && sub.remarks ? " · " : ""}
                      {sub.remarks || ""}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[12px] tabular-nums">
                {sub.revisedDatesHistory.map((r, i) => (
                  <span key={`${r.date}-${i}`} className="line-through text-muted">
                    {fmtShortDate(r.date)}
                  </span>
                ))}
                <span
                  className={cn(
                    "font-medium",
                    done ? "text-success-text" : subOverdue ? "text-danger-text" : "text-foreground"
                  )}
                >
                  {fmtShortDate(sub.currentTargetDate)}
                </span>
                {canManage && (
                  <AppButton
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => onEditSubItem(item, sub)}
                    title="Edit Sub-Item"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden />
                  </AppButton>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RowActions({
  item,
  canManage,
  canAdmin,
  onOpenTimeline,
  onEditItem,
  onDeleteItem,
}: {
  item: TrackerItemRow;
  canManage: boolean;
  canAdmin: boolean;
  onOpenTimeline: (item: TrackerItemRow) => void;
  onEditItem: (item: TrackerItemRow) => void;
  onDeleteItem: (item: TrackerItemRow) => Promise<void>;
}) {
  return (
    <div className="flex flex-wrap justify-end gap-1">
      <Link
        href={`/meet/tracker/${item.id}`}
        title="Open Tracker Record Workspace"
        onClick={(e) => e.stopPropagation()}
        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border-active bg-surface text-foreground hover:bg-surface-hover"
      >
        <ExternalLink className="h-3.5 w-3.5" aria-hidden />
      </Link>
      <AppButton
        type="button"
        variant="outline"
        size="icon-sm"
        title="Timeline & Revisions"
        onClick={(e) => {
          e.stopPropagation();
          onOpenTimeline(item);
        }}
      >
        <History className="h-3.5 w-3.5" aria-hidden />
      </AppButton>
      {canManage && (
        <AppButton
          type="button"
          variant="outline"
          size="icon-sm"
          title="Edit Tracker Item"
          onClick={(e) => {
            e.stopPropagation();
            onEditItem(item);
          }}
        >
          <Edit3 className="h-3.5 w-3.5" aria-hidden />
        </AppButton>
      )}
      {canAdmin && (
        <AppButton
          type="button"
          variant="ghost"
          size="icon-sm"
          title="Delete Item"
          className="text-danger-text hover:bg-danger-soft"
          onClick={(e) => {
            e.stopPropagation();
            onDeleteItem(item);
          }}
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden />
        </AppButton>
      )}
    </div>
  );
}

function MobileItemCard({
  item,
  todayIso,
  showSiteLabel,
  subsExpanded,
  canManage,
  canAdmin,
  onToggleSubRow,
  onToggleSubItemStatus,
  onOpenTimeline,
  onEditItem,
  onDeleteItem,
}: {
  item: TrackerItemRow;
  todayIso: string;
  showSiteLabel: boolean;
  subsExpanded: boolean;
  canManage: boolean;
  canAdmin: boolean;
  onToggleSubRow: (itemId: string) => void;
  onToggleSubItemStatus: (item: TrackerItemRow, sub: TrackerSubItemRow) => Promise<void>;
  onOpenTimeline: (item: TrackerItemRow) => void;
  onEditItem: (item: TrackerItemRow) => void;
  onDeleteItem: (item: TrackerItemRow) => Promise<void>;
}) {
  const impact = getImpactBadgeTone(item.impactCode, item.statusCode);
  const status = getStatusBadgeTone(item.statusCode);
  const hasSubs = item.subItems.length > 0;

  return (
    <div className="min-w-0 space-y-2.5 p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
          <Link
            href={`/meet/tracker/${item.id}`}
            className="font-mono font-semibold text-primary hover:underline"
          >
            {item.code}
          </Link>
          {showSiteLabel && (
            <span className="rounded border border-border bg-surface px-1.5 py-0.5 font-medium text-foreground">
              {item.siteName}
            </span>
          )}
          {item.wingLabel && (
            <span className="rounded border border-border bg-sunken px-1.5 py-0.5 font-medium text-subtle">
              {item.wingLabel}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={cn("inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium", impact.pillClass)}>
            <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
            {impact.label}
          </span>
          <StatusBadge status={status.label} />
        </div>
      </div>

      <Link
        href={`/meet/tracker/${item.id}`}
        className="block break-words text-[14px] font-medium leading-snug text-heading hover:text-primary hover:underline"
      >
        {item.title}
      </Link>

      <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-sunken/50 p-2.5 text-[12px] sm:grid-cols-2">
        <div className="min-w-0">
          <div className="text-[11px] text-muted">Action By</div>
          <div className="break-words font-medium text-foreground">{item.actionByLabel || "Unassigned"}</div>
          {item.ownerName && <div className="break-words text-[11px] text-muted">{item.ownerName}</div>}
        </div>
        <div className="min-w-0">
          <div className="text-[11px] text-muted">Target Date</div>
          <TargetStack item={item} todayIso={todayIso} />
        </div>
      </div>

      {item.latestRemarks && (
        <div className="break-words text-[12.5px] text-subtle">
          <span className="font-medium text-foreground">Remarks: </span>
          {item.latestRemarks}
        </div>
      )}

      {hasSubs && (
        <div className="min-w-0 rounded-lg border border-border bg-sunken/40 p-2.5">
          <AppButton
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onToggleSubRow(item.id)}
            className="h-auto min-h-11 w-full justify-between whitespace-normal px-1 text-left text-[12.5px] font-medium text-accent-soft-text"
          >
            <span className="flex items-center gap-1.5">
              <ListChecks className="h-4 w-4" aria-hidden />
              {item.subItems.length} Sub-Items ({item.progressPercent}% done)
            </span>
            {subsExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </AppButton>
          {subsExpanded && (
            <div className="mt-2 space-y-2 border-t border-border pt-2">
              {item.subItems.map((sub) => (
                <div key={sub.id} className="flex items-start justify-between gap-2 text-[12px]">
                  <div className="min-w-0 flex-1">
                    <span className="font-mono text-muted">#{sub.seqNo} </span>
                    <span className={sub.statusCode === "COMPLETED" ? "line-through text-muted" : "text-foreground"}>
                      {sub.title}
                    </span>
                    <div className="text-[11px] text-muted">
                      {fmtShortDate(sub.currentTargetDate)} {sub.ownerName ? `· ${sub.ownerName}` : ""}
                    </div>
                  </div>
                  {canManage && (
                    <AppButton
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-11 px-2.5"
                      onClick={() => onToggleSubItemStatus(item, sub)}
                    >
                      {sub.statusCode === "COMPLETED" ? "Reopen" : "Done"}
                    </AppButton>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Link
          href={`/meet/tracker/${item.id}`}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md border border-primary/30 bg-accent-soft px-3 text-[13px] font-medium text-accent-soft-text"
        >
          <ExternalLink className="h-4 w-4" aria-hidden />
          Open
        </Link>
        <AppButton
          type="button"
          variant="outline"
          size="md"
          className="min-h-11 flex-1"
          leftIcon={<Clock className="h-4 w-4" aria-hidden />}
          onClick={() => onOpenTimeline(item)}
        >
          Timeline
        </AppButton>
        {canManage && (
          <AppButton
            type="button"
            variant="secondary"
            size="md"
            className="min-h-11 flex-1"
            leftIcon={<Edit3 className="h-4 w-4" aria-hidden />}
            onClick={() => onEditItem(item)}
          >
            Edit
          </AppButton>
        )}
        {canAdmin && (
          <AppButton
            type="button"
            variant="ghost"
            size="md"
            className="min-h-11 text-danger-text"
            onClick={() => onDeleteItem(item)}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </AppButton>
        )}
      </div>
    </div>
  );
}

export function RedFlagTableView({
  items,
  sites,
  mode,
  layoutMode = "LIST",
  canManage,
  canAdmin,
  onOpenTimeline,
  onEditItem,
  onAddSubItem,
  onEditSubItem,
  onToggleSubItemStatus,
  onDeleteItem,
}: RedFlagTableViewProps) {
  const router = useRouter();
  const [collapsedSites, setCollapsedSites] = useState<Record<string, boolean>>({});
  const [expandedSubRows, setExpandedSubRows] = useState<Record<string, boolean>>({});
  const todayIso = todayIsoLocal();

  const siteMap = useMemo(() => {
    const map = new Map<string, TrackerSiteRow>();
    sites.forEach((s) => map.set(s.id, s));
    return map;
  }, [sites]);

  const groupedSites = useMemo(() => {
    const bucket = new Map<string, { siteName: string; siteOrder: number; headName: string | null; siteType: string; rows: TrackerItemRow[] }>();
    for (const item of items) {
      const site = siteMap.get(item.siteId);
      const existing = bucket.get(item.siteId);
      if (existing) {
        existing.rows.push(item);
      } else {
        bucket.set(item.siteId, {
          siteName: site?.name || item.siteName,
          siteOrder: site?.sortOrder ?? 999,
          headName: site?.siteHeadName || null,
          siteType: site?.siteType || "PROJECT",
          rows: [item],
        });
      }
    }
    return [...bucket.entries()]
      .sort((a, b) => a[1].siteOrder - b[1].siteOrder)
      .map(([siteId, data]) => ({ siteId, ...data }));
  }, [items, siteMap]);

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-surface p-8">
        <EmptyState
          title={mode === "RED_FLAG" ? "No Red Flags match these filters" : "No Readiness Milestones match these filters"}
          description="Try clearing a site or impact filter, or raise a new tracker item."
        />
      </div>
    );
  }

  const toggleSite = (siteId: string) =>
    setCollapsedSites((prev) => ({ ...prev, [siteId]: !prev[siteId] }));

  const toggleSubRow = (itemId: string) =>
    setExpandedSubRows((prev) => ({ ...prev, [itemId]: !prev[itemId] }));

  /* ================================================================
   * FLAT LIST MODE (Deliverables / Workspace Task List table style)
   * ============================================================== */
  if (layoutMode === "LIST") {
    return (
      <section className="w-full min-w-0 overflow-hidden rounded-xl border border-border bg-surface">
        <div className="hidden w-full min-w-0 md:block">
          <AppTableContainer className="w-full max-w-full overflow-x-auto">
            <AppTable>
              <AppTableHeader>
                <AppTableRow>
                  <AppTableHead className="w-32">Code</AppTableHead>
                  <AppTableHead className="min-w-[260px]">
                    {mode === "RED_FLAG" ? "Title" : "Milestone"}
                  </AppTableHead>
                  <AppTableHead className="w-36">Site / Track</AppTableHead>
                  <AppTableHead className="w-36">Action Team</AppTableHead>
                  <AppTableHead className="w-36">Owner</AppTableHead>
                  <AppTableHead className="w-24">Impact</AppTableHead>
                  <AppTableHead className="w-32">Target</AppTableHead>
                  <AppTableHead className="w-28">Status</AppTableHead>
                  <AppTableHead className="w-32 text-right">Actions</AppTableHead>
                </AppTableRow>
              </AppTableHeader>
              <AppTableBody>
                {items.map((item) => {
                  const impact = getImpactBadgeTone(item.impactCode, item.statusCode);
                  const status = getStatusBadgeTone(item.statusCode);
                  const hasSubs = item.subItems.length > 0;
                  const subsExpanded = !!expandedSubRows[item.id];

                  return (
                    <React.Fragment key={item.id}>
                      <AppTableRow
                        onClick={() => router.push(`/meet/tracker/${item.id}`)}
                        className="cursor-pointer transition-colors hover:bg-surface-hover/60"
                      >
                        <AppTableCell className="whitespace-nowrap">
                          <Link
                            href={`/meet/tracker/${item.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-mono text-[12px] font-semibold text-primary hover:underline"
                          >
                            {item.code}
                          </Link>
                        </AppTableCell>

                        <AppTableCell>
                          <div className="space-y-1">
                            <Link
                              href={`/meet/tracker/${item.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="block whitespace-normal text-left text-[13.5px] font-medium text-heading hover:text-primary hover:underline"
                            >
                              {item.title}
                            </Link>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                              {item.wingLabel && (
                                <span className="rounded border border-border bg-sunken px-1.5 py-0.5 font-medium text-subtle">
                                  {item.wingLabel}
                                </span>
                              )}
                              {hasSubs && (
                                <AppButton
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleSubRow(item.id);
                                  }}
                                  className="h-5 gap-1 px-1.5 text-[11px] text-accent-soft-text"
                                >
                                  <ListChecks className="h-3 w-3" aria-hidden />
                                  {item.subItems.length} sub-items ({item.progressPercent}%)
                                </AppButton>
                              )}
                            </div>
                          </div>
                        </AppTableCell>

                        <AppTableCell className="text-[12.5px]">
                          <span className="inline-flex items-center rounded-md border border-border bg-sunken/70 px-2 py-0.5 text-[11.5px] font-medium text-foreground">
                            {item.siteName}
                          </span>
                        </AppTableCell>

                        <AppTableCell className="text-[12.5px] text-subtle">
                          {item.actionByLabel || "—"}
                        </AppTableCell>

                        <AppTableCell className="text-[12.5px] text-foreground">
                          <div className="truncate max-w-[140px]" title={item.ownerName || undefined}>
                            {item.ownerName || <span className="text-muted">Unassigned</span>}
                          </div>
                        </AppTableCell>

                        <AppTableCell>
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
                              impact.pillClass
                            )}
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
                            {impact.label}
                          </span>
                        </AppTableCell>

                        <AppTableCell>
                          <TargetStack item={item} todayIso={todayIso} />
                        </AppTableCell>

                        <AppTableCell>
                          <StatusBadge status={status.label} />
                        </AppTableCell>

                        <AppTableCell className="text-right">
                          <RowActions
                            item={item}
                            canManage={canManage}
                            canAdmin={canAdmin}
                            onOpenTimeline={onOpenTimeline}
                            onEditItem={onEditItem}
                            onDeleteItem={onDeleteItem}
                          />
                        </AppTableCell>
                      </AppTableRow>

                      {hasSubs && subsExpanded && (
                        <AppTableRow className="bg-sunken/40">
                          <AppTableCell colSpan={9} className="px-6 py-3">
                            <SubItemsExpandedPanel
                              item={item}
                              todayIso={todayIso}
                              canManage={canManage}
                              onAddSubItem={onAddSubItem}
                              onEditSubItem={onEditSubItem}
                              onToggleSubItemStatus={onToggleSubItemStatus}
                            />
                          </AppTableCell>
                        </AppTableRow>
                      )}
                    </React.Fragment>
                  );
                })}
              </AppTableBody>
            </AppTable>
          </AppTableContainer>
        </div>

        <div className="w-full min-w-0 divide-y divide-border md:hidden">
          {items.map((item) => (
            <MobileItemCard
              key={item.id}
              item={item}
              todayIso={todayIso}
              showSiteLabel
              subsExpanded={!!expandedSubRows[item.id]}
              canManage={canManage}
              canAdmin={canAdmin}
              onToggleSubRow={toggleSubRow}
              onToggleSubItemStatus={onToggleSubItemStatus}
              onOpenTimeline={onOpenTimeline}
              onEditItem={onEditItem}
              onDeleteItem={onDeleteItem}
            />
          ))}
        </div>
      </section>
    );
  }

  /* ================================================================
   * SITE GROUPED MODE (Existing collapsible site cards + remarks)
   * ============================================================== */
  return (
    <div className="w-full min-w-0 space-y-4">
      {groupedSites.map((group) => {
        const collapsed = !!collapsedSites[group.siteId];
        const openCount = group.rows.filter((r) => !isItemClosed(r)).length;
        const highCount = group.rows.filter((r) => !isItemClosed(r) && r.impactCode === "HIGH").length;
        const overdueCount = group.rows.filter((r) => isItemOverdue(r, todayIso)).length;

        return (
          <section key={group.siteId} className="w-full min-w-0 overflow-hidden rounded-xl border border-border bg-surface">
            {/* Site Group Header */}
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-sunken/70 px-3.5 py-2.5">
              <AppButton
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => toggleSite(group.siteId)}
                className="h-auto min-h-11 sm:min-h-8 max-w-full whitespace-normal gap-2 px-1.5 text-left font-semibold text-heading"
              >
                {collapsed ? (
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                )}
                <span className="break-words text-[14px] font-semibold text-heading">{group.siteName}</span>
                {group.siteType === "CROSS_SITE" && (
                  <span className="rounded border border-border bg-surface px-1.5 py-0.5 text-[11px] font-medium text-subtle">
                    Cross-Site Track
                  </span>
                )}
              </AppButton>

              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                {group.headName && (
                  <span className="text-muted">
                    Site Head: <span className="font-medium text-foreground">{group.headName}</span>
                  </span>
                )}
                <span className="rounded-md border border-border bg-surface px-2 py-0.5 font-medium text-foreground tabular-nums">
                  {openCount} Open / {group.rows.length} Total
                </span>
                {highCount > 0 && (
                  <span className="rounded-md border border-danger-border bg-danger-soft px-2 py-0.5 font-medium text-danger-text tabular-nums">
                    {highCount} High
                  </span>
                )}
                {overdueCount > 0 && (
                  <span className="rounded-md border border-warning-border bg-warning-soft px-2 py-0.5 font-medium text-warning-text tabular-nums">
                    {overdueCount} Overdue
                  </span>
                )}
              </div>
            </div>

            {!collapsed && (
              <>
                <div className="hidden w-full min-w-0 md:block">
                  <AppTableContainer className="w-full max-w-full overflow-x-auto">
                    <AppTable>
                      <AppTableHeader>
                        <AppTableRow>
                          <AppTableHead className="w-16">S.I.</AppTableHead>
                          <AppTableHead className="min-w-[280px]">
                            {mode === "RED_FLAG" ? "Critical Red Flag & Sub-Items" : "Milestone / Deliverable"}
                          </AppTableHead>
                          <AppTableHead className="w-40">Action By &amp; Owner</AppTableHead>
                          <AppTableHead className="w-28">Impact</AppTableHead>
                          <AppTableHead className="w-24">Raised / Age</AppTableHead>
                          <AppTableHead className="w-36">Target Date Stack</AppTableHead>
                          <AppTableHead className="min-w-[200px]">Latest Remarks</AppTableHead>
                          <AppTableHead className="w-32 text-right">Actions</AppTableHead>
                        </AppTableRow>
                      </AppTableHeader>
                      <AppTableBody>
                        {group.rows.map((item) => {
                          const impact = getImpactBadgeTone(item.impactCode, item.statusCode);
                          const status = getStatusBadgeTone(item.statusCode);
                          const hasSubs = item.subItems.length > 0;
                          const subsExpanded = !!expandedSubRows[item.id];
                          const ageDays = diffDays(item.raisedOn, todayIso);

                          return (
                            <React.Fragment key={item.id}>
                              <AppTableRow
                                key={item.id}
                                onClick={() => router.push(`/meet/tracker/${item.id}`)}
                                className="cursor-pointer align-top transition-colors hover:bg-surface-hover/60"
                              >
                                <AppTableCell className="font-mono text-[12px] text-muted tabular-nums">
                                  <div>{item.serialNo}</div>
                                  <Link
                                    href={`/meet/tracker/${item.id}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="text-[10.5px] font-semibold text-primary hover:underline"
                                  >
                                    {item.code}
                                  </Link>
                                </AppTableCell>

                                <AppTableCell>
                                  <div className="space-y-1.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {item.wingLabel && (
                                        <span className="inline-flex items-center rounded border border-border bg-sunken px-1.5 py-0.5 text-[11px] font-medium text-subtle">
                                          {item.wingLabel}
                                        </span>
                                      )}
                                      {item.categoryName && (
                                        <span className="inline-flex items-center rounded border border-border bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                                          {item.categoryName}
                                        </span>
                                      )}
                                    </div>
                                    <Link
                                      href={`/meet/tracker/${item.id}`}
                                      onClick={(e) => e.stopPropagation()}
                                      className="block whitespace-normal text-left text-[13.5px] font-medium text-heading hover:text-primary hover:underline"
                                    >
                                      {item.title}
                                    </Link>
                                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                      {hasSubs && (
                                        <AppButton
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            toggleSubRow(item.id);
                                          }}
                                          className="h-6 gap-1 px-1.5 text-[11.5px] text-accent-soft-text"
                                        >
                                          <ListChecks className="h-3.5 w-3.5" aria-hidden />
                                          {subsExpanded ? "Hide" : "Show"} {item.subItems.length} sub-items ({item.progressPercent}%)
                                        </AppButton>
                                      )}
                                      {canManage && mode === "RED_FLAG" && (
                                        <AppButton
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onAddSubItem(item);
                                          }}
                                          className="h-6 gap-1 px-1.5 text-[11.5px] text-muted hover:text-foreground"
                                        >
                                          <Plus className="h-3 w-3" aria-hidden />
                                          Sub-item
                                        </AppButton>
                                      )}
                                    </div>
                                  </div>
                                </AppTableCell>

                                <AppTableCell>
                                  <div className="space-y-1 text-[12.5px]">
                                    <div className="font-medium text-foreground">{item.actionByLabel || "Unassigned"}</div>
                                    {item.ownerName && (
                                      <div className="text-[11.5px] text-muted">Lead: {item.ownerName}</div>
                                    )}
                                    {item.secondaryOwnerName && (
                                      <div className="text-[11px] text-muted">+ {item.secondaryOwnerName}</div>
                                    )}
                                  </div>
                                </AppTableCell>

                                <AppTableCell>
                                  <div className="space-y-1">
                                    <span
                                      className={cn(
                                        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11.5px] font-medium",
                                        impact.pillClass
                                      )}
                                    >
                                      <span className="h-2 w-2 rounded-full bg-current" aria-hidden />
                                      {impact.label}
                                    </span>
                                    <div>
                                      <StatusBadge status={status.label} />
                                    </div>
                                  </div>
                                </AppTableCell>

                                <AppTableCell className="text-[12px] tabular-nums">
                                  <div className="text-foreground">{fmtShortDate(item.raisedOn)}</div>
                                  {ageDays !== null && !isItemClosed(item) && (
                                    <div className="text-[11px] text-muted">{ageDays}d open</div>
                                  )}
                                </AppTableCell>

                                <AppTableCell>
                                  <TargetStack item={item} todayIso={todayIso} />
                                </AppTableCell>

                                <AppTableCell className="text-[12.5px] text-subtle">
                                  <p className="line-clamp-3 whitespace-pre-wrap">{item.latestRemarks || "—"}</p>
                                  {item.remarksAsOf && (
                                    <div className="mt-1 text-[10.5px] text-muted">As of {fmtShortDate(item.remarksAsOf)}</div>
                                  )}
                                </AppTableCell>

                                <AppTableCell className="text-right">
                                  <RowActions
                                    item={item}
                                    canManage={canManage}
                                    canAdmin={canAdmin}
                                    onOpenTimeline={onOpenTimeline}
                                    onEditItem={onEditItem}
                                    onDeleteItem={onDeleteItem}
                                  />
                                </AppTableCell>
                              </AppTableRow>

                              {hasSubs && subsExpanded && (
                                <AppTableRow className="bg-sunken/40">
                                  <AppTableCell colSpan={8} className="px-6 py-3">
                                    <SubItemsExpandedPanel
                                      item={item}
                                      todayIso={todayIso}
                                      canManage={canManage}
                                      onAddSubItem={onAddSubItem}
                                      onEditSubItem={onEditSubItem}
                                      onToggleSubItemStatus={onToggleSubItemStatus}
                                    />
                                  </AppTableCell>
                                </AppTableRow>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </AppTableBody>
                    </AppTable>
                  </AppTableContainer>
                </div>

                <div className="w-full min-w-0 divide-y divide-border md:hidden">
                  {group.rows.map((item) => (
                    <MobileItemCard
                      key={item.id}
                      item={item}
                      todayIso={todayIso}
                      showSiteLabel={false}
                      subsExpanded={!!expandedSubRows[item.id]}
                      canManage={canManage}
                      canAdmin={canAdmin}
                      onToggleSubRow={toggleSubRow}
                      onToggleSubItemStatus={onToggleSubItemStatus}
                      onOpenTimeline={onOpenTimeline}
                      onEditItem={onEditItem}
                      onDeleteItem={onDeleteItem}
                    />
                  ))}
                </div>
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
