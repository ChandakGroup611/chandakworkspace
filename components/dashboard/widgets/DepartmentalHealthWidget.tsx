"use client";

import React, { useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Building2, ArrowUpRight } from "lucide-react";
import { BaseWidget } from "./BaseWidget";
import {
  AppTable,
  AppTableBody,
  AppTableCell,
  AppTableContainer,
  AppTableHead,
  AppTableHeader,
  AppTableRow,
} from "@/components/ui/AppTable";
import { AppBadge } from "@/components/ui/AppBadge";
import { DrillDownFilter } from "./MetricsListModal";
import { getDashboardDrilldownHref, isItemResolved } from "@/lib/dashboard/metric-filters";

interface DepartmentalHealthWidgetProps {
  metrics?: any[];
  onDrillDown?: (filter: DrillDownFilter) => void;
}

export function DepartmentalHealthWidget({ metrics = [] }: DepartmentalHealthWidgetProps) {
  const router = useRouter();
  const pathname = usePathname();

  const departmentStats = useMemo(() => {
    const deptMap: Record<string, {
      name: string;
      total: number;
      active: number;
      resolved: number;
      breached: number;
      uniqueUsers: Set<string>;
    }> = {};

    metrics.forEach((m) => {
      const dept = m.departmentName || "General";
      if (!deptMap[dept]) {
        deptMap[dept] = {
          name: dept,
          total: 0,
          active: 0,
          resolved: 0,
          breached: 0,
          uniqueUsers: new Set(),
        };
      }

      deptMap[dept].total++;
      if (m.user && m.user !== "Unassigned" && m.user !== "System") {
        deptMap[dept].uniqueUsers.add(m.user);
      }

      if (isItemResolved(m)) {
        deptMap[dept].resolved++;
      } else {
        deptMap[dept].active++;
        if (m.isOverdue || m.slaBreached) deptMap[dept].breached++;
      }
    });

    return Object.values(deptMap)
      .map((d) => {
        const velocity = d.total > 0 ? Math.round((d.resolved / d.total) * 100) : 0;
        const breachRate = d.active > 0 ? Math.round((d.breached / d.active) * 100) : 0;
        let health: "healthy" | "warning" | "critical" = "healthy";
        if (breachRate > 25 || d.breached >= 5) health = "critical";
        else if (breachRate > 10 || d.breached >= 2) health = "warning";

        return {
          ...d,
          userCount: d.uniqueUsers.size,
          velocity,
          health,
        };
      })
      .sort((a, b) => b.active - a.active);
  }, [metrics]);

  return (
    <BaseWidget
      id="departmental-health"
      title="Department status matrix"
      subtitle="Click any department row to open its detailed deliverables table"
      icon={<Building2 className="w-5 h-5 text-info-text" />}
      badge={
        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-info-soft text-info-text border border-info-border shrink-0">
          {departmentStats.length} Departments
        </span>
      }
      collapsible={true}
      noPadding
    >
      <AppTableContainer className="border-0 rounded-none shadow-none">
        <AppTable cardsOnPhone className="border-b-0">
          <AppTableHeader>
            <AppTableRow className="border-b border-border">
              <AppTableHead className="text-xs text-muted-foreground">Department</AppTableHead>
              <AppTableHead className="text-xs text-muted-foreground text-right">Total</AppTableHead>
              <AppTableHead className="text-xs text-muted-foreground text-right">Open</AppTableHead>
              <AppTableHead className="text-xs text-muted-foreground text-right">Overdue</AppTableHead>
              <AppTableHead className="text-xs text-muted-foreground text-right">Done</AppTableHead>
              <AppTableHead className="text-xs text-muted-foreground text-right">Completion</AppTableHead>
              <AppTableHead className="text-xs text-muted-foreground text-right">Members</AppTableHead>
              <AppTableHead className="text-xs text-muted-foreground">Health</AppTableHead>
              <AppTableHead className="text-xs text-muted-foreground text-right">Details</AppTableHead>
            </AppTableRow>
          </AppTableHeader>
          <AppTableBody>
            {departmentStats.length > 0 ? (
              departmentStats.map((dept) => (
                <AppTableRow
                  key={dept.name}
                  onClick={() =>
                    router.push(
                      getDashboardDrilldownHref(
                        { department: dept.name, title: `${dept.name} Department` },
                        pathname
                      )
                    )
                  }
                  className="cursor-pointer hover:bg-surface-hover/60 transition-colors"
                >
                  <AppTableCell className="text-xs font-semibold text-foreground whitespace-nowrap">
                    {dept.name}
                  </AppTableCell>
                  <AppTableCell className="text-xs font-mono text-right tabular-nums">
                    {dept.total}
                  </AppTableCell>
                  <AppTableCell className="text-xs font-mono text-right tabular-nums font-semibold">
                    {dept.active}
                  </AppTableCell>
                  <AppTableCell
                    className={`text-xs font-mono text-right tabular-nums font-semibold ${
                      dept.breached > 0 ? "text-danger-text" : "text-muted-foreground"
                    }`}
                  >
                    {dept.breached}
                  </AppTableCell>
                  <AppTableCell className="text-xs font-mono text-right tabular-nums text-success-text font-semibold">
                    {dept.resolved}
                  </AppTableCell>
                  <AppTableCell className="text-xs font-mono text-right tabular-nums">
                    {dept.velocity}%
                  </AppTableCell>
                  <AppTableCell className="text-xs font-mono text-right tabular-nums text-muted-foreground">
                    {dept.userCount}
                  </AppTableCell>
                  <AppTableCell>
                    <AppBadge
                      variant={
                        dept.health === "critical"
                          ? "danger"
                          : dept.health === "warning"
                          ? "warning"
                          : "success"
                      }
                      className="text-[11px] capitalize"
                    >
                      {dept.health}
                    </AppBadge>
                  </AppTableCell>
                  <AppTableCell className="text-right">
                    <ArrowUpRight className="inline h-3.5 w-3.5 text-primary" />
                  </AppTableCell>
                </AppTableRow>
              ))
            ) : (
              <AppTableRow>
                <AppTableCell colSpan={9} className="text-center py-8 text-xs text-muted-foreground">
                  No departmental assignments found in scope.
                </AppTableCell>
              </AppTableRow>
            )}
          </AppTableBody>
        </AppTable>
      </AppTableContainer>
    </BaseWidget>
  );
}
