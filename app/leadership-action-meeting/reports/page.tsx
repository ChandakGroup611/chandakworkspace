import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import ListFilters from "@/components/hod-meet/shared/ListFilters";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { BarBlock, Kpi, Matrix, Weekly } from "@/components/hod-meet/ReportBlocks";
import { getHodReports } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reports · Leadership Action Meeting · Chandak Workspace" };

export default async function HodReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_REPORTS_VIEW", "HOD_MEET_MANAGE"], noAccessModuleCode: "HOD_MEET" });
  const sp = await searchParams;
  const res = await getHodReports({ project: sp.project, group: sp.group });
  if (!res.success) return <ErrorState message={res.error} />;
  const d = res.data;
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader title="Reports" description="Ready-made task and milestone reports. Click a number or bar to open those tasks." breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Reports" }]} />
      <ListFilters
        action="/leadership-action-meeting/reports"
        fields={[
          { name: "group", label: "Group", type: "select", value: sp.group, anyLabel: "Any group", options: [...d.groups.map((g) => ({ id: g.id, label: g.name })), { id: "none", label: "Not in a group" }] },
          { name: "project", label: "Project", type: "select", value: sp.project, anyLabel: "Any project", options: d.projects.map((p) => ({ id: p.id, label: p.name })) },
        ]}
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{d.kpis.map((k) => <Kpi key={k.id} k={k} />)}</div>
      <div className="grid gap-3 lg:grid-cols-2">
        {d.blocks.map((b) => <BarBlock key={b.id} b={b} />)}
        <Matrix m={d.matrix} />
        <Weekly w={d.weekly} />
      </div>
    </div>
  );
}
