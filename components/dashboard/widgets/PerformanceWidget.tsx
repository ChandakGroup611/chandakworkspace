"use client";

import React, { useState, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AppButton } from '@/components/ui/AppButton';
import { Users, ArrowUpRight, FileSpreadsheet } from "lucide-react";
import { AppTable, AppTableHeader, AppTableRow, AppTableHead, AppTableBody, AppTableCell, AppTableContainer } from "@/components/ui/AppTable";
import { BaseWidget } from "./BaseWidget";
import { UserPerformanceWorkingSheetModal } from "../performance/UserPerformanceWorkingSheetModal";
import { getDashboardDrilldownHref } from "@/lib/dashboard/metric-filters";

interface PerformanceWidgetProps {
  metrics?: any[];
  onOpenList?: () => void;
}

export function PerformanceWidget({ metrics = [], onOpenList }: PerformanceWidgetProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [selectedUser, setSelectedUser] = useState<string | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState<boolean>(false);
  
  const teamStats = useMemo(() => {
    if (!Array.isArray(metrics)) return [];
    const userMap: Record<string, any> = {};
    metrics.forEach(m => {
      if (!m || !m.user || m.user === 'System' || m.user === 'Unassigned') return;
      const key = m.userId || m.user;
      if (!userMap[key]) {
        userMap[key] = {
          id: m.userId || null,
          name: m.user,
          initials: m.user.substring(0,2).toUpperCase(),
          role: m.userRole || "Team Member",
          closed: 0,
          pts: 0,
          active: 0,
          totalResolutionDays: 0,
          tasks: { assigned: 0, resolved: 0 },
          subtasks: { assigned: 0, resolved: 0 },
          tickets: { assigned: 0, resolved: 0 },
          reqs: { assigned: 0, resolved: 0 },
        };
      }
      
      const statusStr = String(m.status).toLowerCase();
      const isResolved = statusStr.includes('resolv') || statusStr.includes('done') || statusStr.includes('clos');

      if (isResolved) {
        userMap[key].closed += 1;
        
        // Dynamic Priority Points
        if (m.module === 'Sub Tasks') {
          userMap[key].pts += 1;
        } else {
          const p = String(m.priority || '').toLowerCase();
          if (p.includes('critical') || p.includes('high') || p.includes('urgent') || p.includes('p1') || p.includes('p2')) userMap[key].pts += 5;
          else if (p.includes('medium') || p.includes('standard') || p.includes('p3')) userMap[key].pts += 3;
          else if (p.includes('low') || p.includes('minor') || p.includes('p4')) userMap[key].pts += 1;
          else userMap[key].pts += 3; // Default
        }

        // Avg Days
        if (m.createdAt && m.updatedAt) {
          const diffMs = new Date(m.updatedAt).getTime() - new Date(m.createdAt).getTime();
          const diffDays = diffMs / (1000 * 3600 * 24);
          userMap[key].totalResolutionDays += Math.max(0, diffDays);
        }
      } else {
        userMap[key].active += 1;
      }

      if (m.module === 'Tasks') {
        userMap[key].tasks.assigned++;
        if (isResolved) userMap[key].tasks.resolved++;
      } else if (m.module === 'Sub Tasks') {
        userMap[key].subtasks.assigned++;
        if (isResolved) userMap[key].subtasks.resolved++;
      } else if (m.module === 'Tickets') {
        userMap[key].tickets.assigned++;
        if (isResolved) userMap[key].tickets.resolved++;
      } else if (m.module === 'Requirements') {
        userMap[key].reqs.assigned++;
        if (isResolved) userMap[key].reqs.resolved++;
      }
    });

    return Object.values(userMap)
      .sort((a, b) => b.closed - a.closed || b.pts - a.pts);
  }, [metrics]);

  const handleOpenUserSheet = (userObj: any) => {
    setSelectedUser(userObj.id || userObj.name);
    setIsSheetOpen(true);
  };

  const handleOpenTopPerformer = () => {
    if (teamStats.length > 0) {
      setSelectedUser(teamStats[0].id || teamStats[0].name);
    } else {
      setSelectedUser(null);
    }
    setIsSheetOpen(true);
  };

  const getRole = (u: any) => {
    return u.role;
  };

  const getWorkloadStatus = (active: number) => {
    if (active >= 8) return { label: "Heavily loaded", color: "text-danger-text bg-danger-soft border-danger-border" };
    if (active >= 4) return { label: "Loaded", color: "text-warning-text bg-warning-soft border-warning-border" };
    if (active >= 1) return { label: "Active", color: "text-accent-soft-text bg-accent-soft border-border-active" };
    return { label: "Available", color: "text-success-text bg-success-soft border-success-border" };
  };

  const getAvgDays = (u: any) => {
    if (u.closed === 0) return "-";
    const avg = u.totalResolutionDays / u.closed;
    return avg < 0.1 ? "<0.1d" : `${avg.toFixed(1)}d`;
  };

  return (
    <>
      <BaseWidget
        id="team-performance"
        title="Team throughput & performance"
        subtitle="Member workload, resolved story points & velocity"
        icon={<Users className="w-5 h-5 text-accent-soft-text" />}
        badge={
          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-surface text-accent-soft-text border border-border shrink-0">
            {teamStats.length} Members
          </span>
        }
        className="h-[400px]"
        collapsible={true}
        noPadding
        headerRight={
          <AppButton variant="ghost" 
            onClick={() => router.push(getDashboardDrilldownHref({ slice: "all", title: "Team Deliverables" }, pathname))}
            className="text-xs text-primary hover:text-primary/80 cursor-pointer font-semibold transition-colors flex items-center gap-1 bg-transparent border-0 p-0"
          >
            View details <ArrowUpRight className="w-3.5 h-3.5" />
          </AppButton>
        }
      >
        <AppTableContainer className="border-0 rounded-none shadow-none">
          <AppTable cardsOnPhone className="border-b-0">
            <AppTableHeader className="sticky top-0 z-10 bg-surface/90 shadow-sm">
              <AppTableRow className="border-b border-border">
                <AppTableHead className="font-semibold text-xs text-muted-foreground bg-transparent">Member</AppTableHead>
                <AppTableHead className="font-semibold text-xs text-muted-foreground bg-transparent text-center w-24">Workload</AppTableHead>
                <AppTableHead className="font-semibold text-xs text-muted-foreground bg-transparent text-center w-24">Tasks (A/R)</AppTableHead>
                <AppTableHead className="font-semibold text-xs text-muted-foreground bg-transparent text-center w-24">Tickets (A/R)</AppTableHead>
                <AppTableHead className="font-semibold text-xs text-muted-foreground bg-transparent text-center w-24">Reqs (A/R)</AppTableHead>
                <AppTableHead className="font-semibold text-xs text-muted-foreground bg-transparent text-center w-24">Story pts</AppTableHead>
                <AppTableHead className="font-semibold text-xs text-muted-foreground bg-transparent w-48">Progress</AppTableHead>
              </AppTableRow>
            </AppTableHeader>
            <AppTableBody>
              {teamStats.map((u: any, i: number) => {
                const progress = u.closed + u.active > 0 ? Math.round((u.closed / (u.closed + u.active)) * 100) : 0;
                const colors = ['bg-success-soft text-success-text border-success-border', 'bg-accent-soft text-accent-soft-text border-border-active', 'bg-accent-soft text-accent-soft-text border-border-active', 'bg-warning-soft text-warning-text border-warning-border', 'bg-danger-soft text-danger-text border-danger-border'];
                const fillColors = ['bg-success', 'bg-primary', 'bg-primary', 'bg-warning', 'bg-danger'];
                
                const colorCls = colors[i % colors.length];
                const fillCls = fillColors[i % fillColors.length];

                return (
                  <AppTableRow 
                    key={i} 
                    onClick={() =>
                      router.push(
                        getDashboardDrilldownHref(
                          { user: u.name, title: `${u.name} Deliverables` },
                          pathname
                        )
                      )
                    }
                    className="hover:bg-primary/5 dark:hover:bg-primary/10 transition-colors border-b border-border/40 last:border-0 group cursor-pointer"
                    title={`Click to view ${u.name}'s detailed deliverables`}
                  >
                    <AppTableCell>
                      <div className="flex items-center gap-3">
                        <div className={`flex items-center justify-center h-8 w-8 rounded-full text-xs font-semibold border shadow-sm transition-transform ${colorCls}`}>
                          {u.initials}
                        </div>
                        <div>
                          <div className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors flex items-center gap-1.5">
                            {u.name}
                            <FileSpreadsheet className="w-3 h-3 opacity-0 group-hover:opacity-80 text-primary transition-opacity" />
                          </div>
                          <div className="text-[11px] text-muted-foreground font-mono">{getRole(u)}</div>
                        </div>
                      </div>
                    </AppTableCell>
                    <AppTableCell className="text-center">
                      <div className={`inline-flex items-center justify-center px-2 py-1 rounded text-[11px] font-semibold border whitespace-nowrap ${getWorkloadStatus(u.active).color}`}>
                        {getWorkloadStatus(u.active).label}
                      </div>
                    </AppTableCell>
                    <AppTableCell className="text-center">
                      <div className="text-xs font-mono">
                        <span className="text-warning-text">{u.tasks.assigned}</span> / <span className="text-success-text">{u.tasks.resolved}</span>
                      </div>
                    </AppTableCell>
                    <AppTableCell className="text-center">
                      <div className="text-xs font-mono">
                        <span className="text-warning-text">{u.tickets.assigned}</span> / <span className="text-success-text">{u.tickets.resolved}</span>
                      </div>
                    </AppTableCell>
                    <AppTableCell className="text-center">
                      <div className="text-xs font-mono">
                        <span className="text-warning-text">{u.reqs.assigned}</span> / <span className="text-success-text">{u.reqs.resolved}</span>
                      </div>
                    </AppTableCell>
                    <AppTableCell className="text-center font-semibold text-lg text-primary/80 group-hover:text-primary transition-colors">
                      {u.pts}
                    </AppTableCell>
                    <AppTableCell>
                      <div className="flex justify-between text-[11px] font-mono text-muted-foreground mb-1.5">
                        <span>Sprint goal</span><span className="font-semibold text-foreground">{progress}%</span>
                      </div>
                      <div className="h-1.5 w-full bg-surface dark:bg-surface/20 rounded-full overflow-hidden">
                        <div className={`h-full ${fillCls} transition-all duration-1000`} style={{ width: `${progress}%` }}></div>
                      </div>
                    </AppTableCell>
                  </AppTableRow>
                );
              })}
              {teamStats.length === 0 && (
                <AppTableRow>
                  <AppTableCell colSpan={7} className="text-center py-12 text-muted-foreground border-0">
                    <div className="flex flex-col items-center justify-center">
                      <Users className="w-8 h-8 mb-2 opacity-20" />
                      <span className="text-sm">No team performance data</span>
                    </div>
                  </AppTableCell>
                </AppTableRow>
              )}
            </AppTableBody>
          </AppTable>
        </AppTableContainer>
      </BaseWidget>

      {isSheetOpen && (
        <UserPerformanceWorkingSheetModal
          isOpen={isSheetOpen}
          onClose={() => setIsSheetOpen(false)}
          userNameOrId={selectedUser}
        />
      )}
    </>
  );
}
