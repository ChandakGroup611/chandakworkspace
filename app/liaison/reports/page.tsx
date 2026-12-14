import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { ReportsClient } from "@/components/liaison/ReportsClient";
import { getLiaisonReports } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison reports · Chandak Workspace" };

export default async function LiaisonReportsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [{ tab }, res] = await Promise.all([searchParams, getLiaisonReports()]);
  if (!res.success) return <ErrorState message={res.error} />;
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader title="Reports" description="Delays, letters, payments, visits, risks and the milestone timeline across the milestones you can see." breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Reports" }]} />
      <ReportsClient data={res.data} initialTab={tab} />
    </div>
  );
}
