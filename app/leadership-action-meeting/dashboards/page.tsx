import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { Widget } from "@/components/hod-meet/ReportBlocks";
import { DashboardEditor, EditDashboardButton } from "@/components/hod-meet/DashboardEditor";
import { getHodReports, listHodDashboards, type HodReports } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboards · Leadership Action Meeting · Chandak Workspace" };

export default async function HodDashboardsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_DASHBOARDS_VIEW", "HOD_MEET_MANAGE"], noAccessModuleCode: "HOD_MEET" });
  const sp = await searchParams;
  const res = await listHodDashboards();
  if (!res.success) return <ErrorState message={res.error} />;
  const base = await getHodReports();
  if (!base.success) return <ErrorState message={base.error} />;
  const { dashboards, ready, canShare } = res.data;
  const projects = base.data.projects;
  const current = dashboards.find((d) => d.id === sp.d) || dashboards[0] || null;
  // report data per project used by the widgets (all projects share one fetch)
  const data = new Map<string, HodReports>([["", base.data]]);
  for (const pid of new Set((current?.widgets || []).map((w) => w.project || "").filter(Boolean))) {
    const r = await getHodReports({ project: pid });
    if (r.success) data.set(pid, r.data);
  }
  const pname = new Map(projects.map((p) => [p.id, p.name]));
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader title="Dashboards" description="Your own boards of numbers and charts. Pick widgets and the project each one covers." breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Dashboards" }]} />
      {!ready ? (
        <p className="text-[13px] text-muted">Dashboards are not set up in the database yet.</p>
      ) : dashboards.length === 0 ? (
        <DashboardEditor dash={null} projects={projects} canShare={canShare} />
      ) : (
        <>
          <nav aria-label="Dashboards" className="flex flex-wrap items-center gap-1.5 text-[13px]">
            {dashboards.map((d) => (
              <Link key={d.id} href={`/leadership-action-meeting/dashboards?d=${d.id}`} aria-current={current?.id === d.id ? "page" : undefined} className={`inline-flex h-9 items-center rounded-full border px-3 ${current?.id === d.id ? "border-primary bg-primary/10 font-semibold text-primary" : "border-border text-subtle hover:bg-surface-hover"}`}>
                {d.name}
                {!d.mine && <span className="ml-1 text-[11.5px] text-muted">· {d.owner_name}</span>}
              </Link>
            ))}
            <EditDashboardButton dash={null} projects={projects} canShare={canShare} label="New dashboard" />
            {current?.mine && <EditDashboardButton key={current.id} dash={current} projects={projects} canShare={canShare} label="Edit this one" />}
          </nav>
          {current && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {current.widgets.map((w, i) => {
                const d = data.get(w.project || "") || base.data;
                const wide = !w.kind.startsWith("kpi:");
                return (
                  <div key={i} className={wide ? "col-span-2" : ""}>
                    <Widget kind={w.kind} data={d} note={w.project ? pname.get(w.project) || "a project you can't see" : undefined} />
                  </div>
                );
              })}
              {current.widgets.length === 0 && <p className="col-span-2 text-[13px] text-muted">No widgets yet. Choose Edit this one to add some.</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
