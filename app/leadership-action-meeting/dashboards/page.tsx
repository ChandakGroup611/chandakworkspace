import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { DashboardStudio, type PortfolioSummary } from "@/components/hod-meet/DashboardStudio";
import { getHodReports, listHodDashboards, listHodProjects, type HodReports } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboards · Leadership Action Meeting · Chandak Workspace" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default async function HodDashboardsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_DASHBOARDS_VIEW", "HOD_MEET_MANAGE"], noAccessModuleCode: "HOD_MEET" });
  const sp = await searchParams;
  const [res, base, projRes] = await Promise.all([listHodDashboards(), getHodReports(), listHodProjects({ status: "all" })]);
  if (!res.success) return <ErrorState message={res.error} />;
  if (!base.success) return <ErrorState message={base.error} />;

  const { dashboards, ready, canShare } = res.data;
  const projects = base.data.projects;
  const currentId = sp.d && dashboards.some((d) => d.id === sp.d) ? sp.d : "portfolio";
  const currentDash = dashboards.find((d) => d.id === currentId) || null;

  // Fetch per-project reports for any widgets scoped to a specific project
  const projectReports: Record<string, HodReports> = {};
  const needed = new Set((currentDash?.widgets || []).map((w) => w.project || "").filter(Boolean));
  for (const pid of needed) {
    const r = await getHodReports({ project: pid });
    if (r.success) projectReports[pid] = r.data;
  }

  // Compute Portfolio Dashboard summary from real projects data
  const projRows = projRes.success ? projRes.data.rows : [];
  const groups = projRes.success ? projRes.data.groups : [];
  const groupNameMap = new Map(groups.map((g) => [g.id, g.name]));

  const statusCounts = new Map<string, number>();
  const groupCounts = new Map<string, number>();
  const ownerCounts = new Map<string, number>();
  const nowYear = new Date().getFullYear();
  const timeline = MONTHS.slice(0, 6).map((m, idx) => {
    const mm = `${nowYear}-${String(idx + 1).padStart(2, "0")}`;
    let starting = 0;
    let running = 0;
    let finishing = 0;
    for (const p of projRows) {
      if (p.start_date?.startsWith(mm)) starting++;
      if (p.end_date?.startsWith(mm)) finishing++;
      if ((!p.start_date || p.start_date.slice(0, 7) <= mm) && (!p.end_date || p.end_date.slice(0, 7) >= mm)) running++;
    }
    return { month: m, starting, running, finishing };
  });

  for (const p of projRows) {
    statusCounts.set(p.status, (statusCounts.get(p.status) || 0) + 1);
    const gn = (p.group_id && groupNameMap.get(p.group_id)) || "Ungrouped";
    groupCounts.set(gn, (groupCounts.get(gn) || 0) + 1);
    const on = p.owner_name || "Unassigned";
    ownerCounts.set(on, (ownerCounts.get(on) || 0) + 1);
  }

  const statusColors: Record<string, string> = {
    Active: "var(--color-primary)",
    "On hold": "var(--color-warning)",
    "On Hold": "var(--color-warning)",
    Completed: "var(--color-info)",
    Cancelled: "var(--color-danger)",
  };

  const portfolio: PortfolioSummary = {
    activeProjects: projRows.filter((p) => p.status === "Active").length,
    completedProjects: projRows.filter((p) => p.status === "Completed").length,
    onHoldProjects: projRows.filter((p) => p.status === "On hold" || p.status === "On Hold").length,
    totalProjects: projRows.length,
    projectGroups: groups.length,
    byStatus: [...statusCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([label, count]) => ({ label, count, color: statusColors[label] || "var(--color-muted)" })),
    byGroup: [...groupCounts.entries()].sort((a, b) => b[1] - a[1]).map(([label, count]) => ({ label, count })),
    byOwner: [...ownerCounts.entries()].sort((a, b) => b[1] - a[1]).map(([label, count]) => ({ label, count })),
    timeline,
  };

  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader
        title="Dashboards"
        breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Dashboards" }]}
      />
      <DashboardStudio
        dashboards={dashboards}
        initialActiveId={currentId}
        baseReport={base.data}
        projectReports={projectReports}
        projects={projects}
        portfolio={portfolio}
        canShare={canShare}
        ready={ready}
      />
    </div>
  );
}
