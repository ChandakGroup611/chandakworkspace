import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { ReportSchedulesClient } from "@/components/liaison/ReportSchedulesClient";
import { getLiaisonLookups } from "@/lib/actions/liaison";
import { listLiaisonReportSchedules } from "@/lib/actions/liaison-reports";

export const dynamic = "force-dynamic";
export const metadata = { title: "Email reports · Chandak Workspace" };

export default async function LiaisonReportSchedulesPage() {
  const [res, lk] = await Promise.all([listLiaisonReportSchedules(), getLiaisonLookups()]);
  if (!res.success) return <ErrorState message={res.error} />;
  if (!lk.success) return <ErrorState message={lk.error} />;
  const lookups = {
    people: lk.data.people.map((p) => ({ id: p.id, name: p.name, email: p.email })),
    projects: lk.data.projects.map((p) => ({ id: p.id, label: p.name })),
    cases: lk.data.cases.map((c) => ({ id: c.id, label: `${c.case_no} · ${c.title}`, project_id: c.project_id })),
  };
  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader
        title="Email reports"
        description="Milestones, stages and tasks sent by email on a schedule, to the people you pick."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Reports", href: "/liaison/reports" }, { label: "Email reports" }]}
      />
      <ReportSchedulesClient schedules={res.data.schedules} me={res.data.me} lookups={lookups} />
    </div>
  );
}
