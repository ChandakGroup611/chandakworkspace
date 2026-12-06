"use client";

import React, { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ListChecks, ArrowUpRight } from "lucide-react";
import {
  AppTable,
  AppTableHeader,
  AppTableRow,
  AppTableHead,
  AppTableBody,
  AppTableCell,
  AppTableContainer,
} from "@/components/ui/AppTable";
import { AppBadge } from "@/components/ui/AppBadge";
import { BaseWidget } from "./BaseWidget";
import { formatDate } from "@/components/ui/data";
import {
  DashboardSliceKey,
  getDashboardDrilldownHref,
  getDaysUntilDue,
  getRecordHref,
  getRequiredPermissionForRecord,
  isItemResolved,
  matchesDashboardSlice,
} from "@/lib/dashboard/metric-filters";
import { usePermissions } from "@/hooks/usePermissions";
import { currentBrowserUrl } from "@/lib/navigation/list-state";
import { toast } from "react-toastify";

interface DataTableWidgetProps {
  metrics?: any[];
  onOpenList?: () => void;
}

const ACTION_TABS: Array<{ key: DashboardSliceKey; label: string }> = [
  { key: "overdue", label: "Overdue" },
  { key: "due_soon", label: "Due Soon (0–3d)" },
  { key: "pending_approval", label: "Pending Approval" },
  { key: "unassigned", label: "Unassigned" },
  { key: "stalled", label: "Stalled (7d+)" },
  { key: "recent", label: "Recent" },
];

export function DataTableWidget({ metrics = [] }: DataTableWidgetProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { hasPermission, hasAnyPermission } = usePermissions();
  const [activeTab, setActiveTab] = useState<DashboardSliceKey>("overdue");

  const handleOpenRecord = (m: any) => {
    const reqPerm = getRequiredPermissionForRecord(m);
    const allowed = !reqPerm
      ? true
      : Array.isArray(reqPerm)
      ? hasAnyPermission(reqPerm)
      : hasPermission(reqPerm);
    if (!allowed) {
      toast.info(`You do not have permission to view ${m.module || "this transaction"}.`);
      return;
    }
    router.push(getRecordHref(m, currentBrowserUrl()));
  };

  const tabCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const tab of ACTION_TABS) {
      counts[tab.key] =
        tab.key === "recent"
          ? metrics.filter((m) => m.id && m.module !== "Workspaces").length
          : metrics.filter((m) => m.id && matchesDashboardSlice(m, tab.key)).length;
    }
    return counts;
  }, [metrics]);

  const shownItems = useMemo(() => {
    const base =
      activeTab === "recent"
        ? metrics.filter((m) => m.id && m.module !== "Workspaces")
        : metrics.filter((m) => m.id && matchesDashboardSlice(m, activeTab));
    return base.slice(0, 10);
  }, [metrics, activeTab]);

  return (
    <BaseWidget
      id="recent-items"
      title="Action queue"
      subtitle="Prioritized deliverables requiring attention across modules"
      icon={<ListChecks className="w-5 h-5 text-accent-soft-text" />}
      badge={
        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-accent-soft text-accent-soft-text border border-border-active shrink-0">
          {tabCounts[activeTab] || 0} Items
        </span>
      }
      collapsible={true}
      noPadding
      headerRight={
        <button
          type="button"
          onClick={() => router.push(getDashboardDrilldownHref({ slice: activeTab }, pathname))}
          className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-semibold cursor-pointer"
        >
          View full table <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      }
    >
      {/* Responsive Action Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-b border-border bg-surface/40">
        {ACTION_TABS.map((t) => {
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`min-h-9 sm:min-h-7 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1.5 ${
                active
                  ? "bg-accent-soft text-accent-soft-text font-semibold border border-primary/25"
                  : "bg-surface text-muted hover:text-foreground border border-border"
              }`}
            >
              <span>{t.label}</span>
              <span className="rounded-full bg-background/80 px-1.5 text-[11px] font-semibold tabular-nums">
                {tabCounts[t.key] ?? 0}
              </span>
            </button>
          );
        })}
      </div>

      <AppTableContainer className="border-0 rounded-none shadow-none">
        <AppTable cardsOnPhone className="border-b-0">
          <AppTableHeader>
            <AppTableRow className="border-b border-border">
              <AppTableHead className="text-xs text-muted-foreground">Code</AppTableHead>
              <AppTableHead className="text-xs text-muted-foreground">Title</AppTableHead>
              <AppTableHead className="text-xs text-muted-foreground">Module</AppTableHead>
              <AppTableHead className="text-xs text-muted-foreground">Department</AppTableHead>
              <AppTableHead className="text-xs text-muted-foreground">Assignee</AppTableHead>
              <AppTableHead className="text-xs text-muted-foreground">Status</AppTableHead>
              <AppTableHead className="text-xs text-muted-foreground">Due date</AppTableHead>
              <AppTableHead className="text-xs text-muted-foreground text-right">Ageing</AppTableHead>
            </AppTableRow>
          </AppTableHeader>
          <AppTableBody>
            {shownItems.length > 0 ? (
              shownItems.map((m, i) => {
                const resolved = isItemResolved(m);
                const diff = getDaysUntilDue(m.dueDate);
                return (
                  <AppTableRow
                    key={`${m.module}-${m.id}-${i}`}
                    onClick={() => handleOpenRecord(m)}
                    className="cursor-pointer hover:bg-surface-hover/60 transition-colors"
                  >
                    <AppTableCell className="font-mono text-xs font-semibold text-primary whitespace-nowrap">
                      {m.code || "—"}
                    </AppTableCell>
                    <AppTableCell className="text-xs font-medium text-foreground max-w-[240px] truncate">
                      {m.title}
                    </AppTableCell>
                    <AppTableCell>
                      <AppBadge variant="neutral" className="text-[11px]">
                        {m.module}
                      </AppBadge>
                    </AppTableCell>
                    <AppTableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {m.departmentName || "General"}
                    </AppTableCell>
                    <AppTableCell className="text-xs text-foreground whitespace-nowrap">
                      {m.user || "Unassigned"}
                    </AppTableCell>
                    <AppTableCell>
                      <AppBadge
                        variant={
                          // red only for a real SLA breach; lateness already shows in red on the due date
                          resolved
                            ? "success"
                            : m.slaBreached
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
                  </AppTableRow>
                );
              })
            ) : (
              <AppTableRow>
                <AppTableCell colSpan={8} className="text-center py-8 text-xs text-muted-foreground">
                  No deliverables in this queue.
                </AppTableCell>
              </AppTableRow>
            )}
          </AppTableBody>
        </AppTable>
      </AppTableContainer>
    </BaseWidget>
  );
}
