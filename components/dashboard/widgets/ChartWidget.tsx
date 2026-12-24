"use client";

import React, { useMemo } from "react";
import { LineChart, Activity } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { BaseWidget } from "./BaseWidget";
import {
  getDashboardDrilldownHref,
  getModuleListHref,
  getRequiredPermissionForRecord,
  isItemResolved,
} from "@/lib/dashboard/metric-filters";
import { usePermissions } from "@/hooks/usePermissions";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend
} from "recharts";

interface ChartWidgetProps {
  metrics?: any[];
  onOpenList?: () => void;
}

export function ChartWidget({ metrics = [] }: ChartWidgetProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { hasPermission, hasAnyPermission } = usePermissions();

  const handleModuleBreakdownClick = (moduleName: string) => {
    const reqPerm = getRequiredPermissionForRecord({ module: moduleName });
    const allowed = !reqPerm
      ? true
      : Array.isArray(reqPerm)
      ? hasAnyPermission(reqPerm)
      : hasPermission(reqPerm);
    if (!allowed) {
      toast.info(`You do not have permission to view ${moduleName}.`);
      return;
    }
    router.push(
      getModuleListHref(moduleName) ||
        getDashboardDrilldownHref({ module: moduleName, title: `${moduleName} Deliverables` }, pathname)
    );
  };
  const burndownData = useMemo(() => {
    const days: Record<string, { tasksT: number; tasksR: number; wsT: number; wsR: number; ticT: number; ticR: number; reqT: number; reqR: number; }> = {};
    const now = new Date();
    
    for (let i = 14; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 3600 * 1000);
      const dateStr = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      days[dateStr] = { tasksT: 0, tasksR: 0, wsT: 0, wsR: 0, ticT: 0, ticR: 0, reqT: 0, reqR: 0 };
    }

    metrics.forEach(m => {
      if (!m.createdAt) return;
      const d = new Date(m.createdAt);
      const diffDays = Math.floor((now.getTime() - d.getTime()) / (1000 * 3600 * 24));
      if (diffDays >= 0 && diffDays < 15) {
        const dateStr = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
        if (days[dateStr]) {
          const isRes = isItemResolved(m);
          if (m.module === 'Tasks' || m.module === 'Sub Tasks') {
            days[dateStr].tasksT++;
            if (isRes) days[dateStr].tasksR++;
          } else if (m.module === 'Workspaces' || m.module === 'Sub Workspaces') {
            days[dateStr].wsT++;
            if (isRes) days[dateStr].wsR++;
          } else if (m.module === 'Tickets') {
            days[dateStr].ticT++;
            if (isRes) days[dateStr].ticR++;
          } else if (m.module === 'Requirements') {
            days[dateStr].reqT++;
            if (isRes) days[dateStr].reqR++;
          }
        }
      }
    });

    let rTasksT = 0, rTasksR = 0;
    let rWsT = 0, rWsR = 0;
    let rTicT = 0, rTicR = 0;
    let rReqT = 0, rReqR = 0;

    return Object.keys(days).map(day => {
      rTasksT += days[day].tasksT; rTasksR += days[day].tasksR;
      rWsT += days[day].wsT; rWsR += days[day].wsR;
      rTicT += days[day].ticT; rTicR += days[day].ticR;
      rReqT += days[day].reqT; rReqR += days[day].reqR;

      return {
        day,
        Tasks: rTasksT - rTasksR,
        Requirements: rReqT - rReqR,
        Tickets: rTicT - rTicR,
        Workspaces: rWsT - rWsR,
      };
    });
  }, [metrics]);

  const donutData = useMemo(() => {
    let tasks = 0, subtasks = 0, tickets = 0, reqs = 0, workspaces = 0, subworkspaces = 0;
    metrics.forEach(m => {
      if (m.module === "Tasks") tasks++;
      else if (m.module === "Sub Tasks") subtasks++;
      else if (m.module === "Tickets") tickets++;
      else if (m.module === "Requirements") reqs++;
      else if (m.module === "Workspaces") workspaces++;
      else if (m.module === "Sub Workspaces") subworkspaces++;
    });

    return [
      { name: "Tasks", value: tasks, color: "var(--chart-2)" },
      { name: "Sub Tasks", value: subtasks, color: "var(--info)" },
      { name: "Workspaces", value: workspaces, color: "var(--warning)" },
      { name: "Sub Workspaces", value: subworkspaces, color: "var(--chart-3, #8b5cf6)" },
      { name: "Requirements", value: reqs, color: "var(--success)" },
      { name: "Tickets", value: tickets, color: "var(--chart-1)" },
    ].filter(d => d.value > 0);
  }, [metrics]);

  const total = donutData.reduce((acc, curr) => acc + curr.value, 0);

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-background/95 border border-border p-3 rounded-lg ">
          <p className="text-sm font-semibold mb-2">{label}</p>
          {payload.map((entry: any, index: number) => (
            <div key={index} className="flex items-center gap-2 text-xs">
              <div className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
              <span className="text-muted-foreground">{entry.name}:</span>
              <span className="font-semibold">{entry.value}</span>
            </div>
          ))}
        </div>
      );
    }
    return null;
  };

  const CustomPieTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      const percentage = total > 0 ? Math.round((data.value / total) * 100) : 0;
      return (
        <div className="bg-background/95 border border-border p-3 rounded-lg ">
          <div className="flex items-center gap-2 text-xs">
            <div className="w-2 h-2 rounded-full" style={{ backgroundColor: data.color }} />
            <span className="text-muted-foreground">{data.name}:</span>
            <span className="font-semibold">{data.value}</span>
            <span className="text-muted-foreground ml-1">({percentage}%)</span>
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 h-full">
      
      {/* ACTIVE ITEMS TREND - 2D Modern Bar */}
      <BaseWidget
        id="chart-trend"
        title="Active items trend"
        subtitle="14-day cumulative workload"
        icon={<Activity className="w-5 h-5 text-info-text" />}
        collapsible={true}
        headerRight={<span onClick={() => router.push(getDashboardDrilldownHref({ slice: "open" }, pathname))} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); router.push(getDashboardDrilldownHref({ slice: "open" }, pathname)); } }} className="text-xs text-primary hover:text-primary/80 cursor-pointer font-semibold transition-colors">View details</span>}
        overflowHidden
      >
        <div className="flex-1 w-full h-full pt-4 min-h-[280px] pb-2">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={burndownData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.4} />
              <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "var(--text-muted)" }} dy={10} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "var(--text-muted)" }} />
              <Tooltip content={<CustomTooltip />} cursor={{ fill: 'var(--text-muted)', opacity: 0.2 }} />
              <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }} />
              <Bar dataKey="Tasks" stackId="a" fill="var(--chart-2)" radius={[0, 0, 0, 0]} />
              <Bar dataKey="Requirements" stackId="a" fill="var(--success)" radius={[0, 0, 0, 0]} />
              <Bar dataKey="Workspaces" stackId="a" fill="var(--warning)" radius={[0, 0, 0, 0]} />
              <Bar dataKey="Tickets" stackId="a" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </BaseWidget>

      {/* DONUT CHART - 2D Modern Donut */}
      <BaseWidget
        id="chart-distribution"
        title="Volume distribution"
        subtitle="Deliverables segmented by module"
        icon={<LineChart className="w-5 h-5 text-success-text" />}
        collapsible={true}
        headerRight={<span onClick={() => router.push(getDashboardDrilldownHref({ slice: "all" }, pathname))} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); router.push(getDashboardDrilldownHref({ slice: "all" }, pathname)); } }} className="text-xs text-primary hover:text-primary/80 cursor-pointer font-semibold transition-colors">All items ({total})</span>}
        overflowHidden
      >
        <div className="flex flex-col sm:flex-row items-center gap-4 flex-1 w-full h-full min-h-[280px] pt-2 pb-2">
          <div className="w-full sm:w-5/12 h-[200px] sm:h-full flex-shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={donutData}
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={78}
                  paddingAngle={4}
                  dataKey="value"
                  stroke="none"
                >
                  {donutData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip content={<CustomPieTooltip />} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="w-full sm:w-7/12 space-y-2.5 px-1 relative z-10">
            {donutData.map((d, i) => (
              <button
                key={i}
                type="button"
                onClick={() => handleModuleBreakdownClick(d.name)}
                className="w-full flex items-center justify-between gap-2 group rounded-md px-2 py-1 hover:bg-surface-hover transition-colors text-left"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: d.color }}></div>
                  <div className="text-xs font-medium text-foreground/90 group-hover:text-foreground truncate">{d.name}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-xs font-mono text-muted-foreground tabular-nums">{d.value}</span>
                  <span className="text-xs font-semibold theme-card-structural px-2 py-0.5 rounded-md tabular-nums">
                    {total > 0 ? Math.round((d.value/total)*100) : 0}%
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </BaseWidget>

    </div>
  );
}

