import React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { ReportsClient } from "@/components/liaison/ReportsClient";
import { ExecutiveReportsTabs } from "@/components/liaison/ExecutiveReportsTabs";
import { getLiaisonReports } from "@/lib/actions/liaison";
import { getLiaisonCommandCenterData } from "@/lib/actions/liaison-command-center";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison Activity Report · Chandak Workspace" };

export default async function LiaisonReportsPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    returnTo?: string;
    projectId?: string;
    owner?: string;
    caseId?: string;
    q?: string;
  }>;
}) {
  await requireLiaisonPage("LIAISON_REPORT_VIEW");
  const [{ tab, returnTo, projectId, owner, caseId, q }, res, ccRes] = await Promise.all([
    searchParams,
    getLiaisonReports(),
    getLiaisonCommandCenterData(),
  ]);
  if (!res.success) return <ErrorState message={res.error} />;
  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader
        title="Activity Report"
        description="Daily activity, stage delays, letters, escalations, version drift, authority aging and compliance."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Activity Report" }]}
        actions={
          <Link
            href={`/liaison/reports/weekly-monthly${projectId ? `?project=${encodeURIComponent(projectId)}` : ""}`}
            className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium text-foreground hover:bg-surface-hover sm:h-9"
          >
            Weekly and monthly report
          </Link>
        }
      />
      {ccRes.success && <ExecutiveReportsTabs data={ccRes.data} />}
      <ReportsClient
        data={res.data}
        initialTab={tab}
        returnTo={returnTo}
        initialProjectId={projectId}
        initialOwner={owner}
        initialCaseId={caseId}
        initialQ={q}
      />
    </div>
  );
}
