import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { PeriodReportClient } from "@/components/liaison/PeriodReportClient";
import { getLiaisonPeriodReport } from "@/lib/actions/liaison-reports";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison weekly and monthly report · Chandak Workspace" };

export default async function LiaisonPeriodReportPage({ searchParams }: { searchParams: Promise<{ project?: string; period?: string }> }) {
  await requireLiaisonPage("LIAISON_REPORT_VIEW");
  const sp = await searchParams;
  const res = await getLiaisonPeriodReport({ project: sp.project, period: sp.period });
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader
        title="Weekly and monthly report"
        description="What one project completed, what is late, what comes next and the activities logged."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Activity Report", href: "/liaison/reports" }, { label: "Weekly and monthly" }]}
      />
      {res.success ? <PeriodReportClient data={res.data} /> : <ErrorState message={res.error} />}
    </div>
  );
}
