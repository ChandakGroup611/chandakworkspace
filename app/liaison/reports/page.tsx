import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { ReportsClient } from "@/components/liaison/ReportsClient";
import { getLiaisonReports } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison reports · Chandak Workspace" };

export default async function LiaisonReportsPage({ searchParams }: { searchParams: Promise<{ tab?: string; returnTo?: string }> }) {
  const [{ tab, returnTo }, res] = await Promise.all([searchParams, getLiaisonReports()]);
  if (!res.success) return <ErrorState message={res.error} />;
  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader title="Reports" description="Stage delays, letters, payments, visits, risks and timelines." breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Reports" }]} />
      <ReportsClient data={res.data} initialTab={tab} returnTo={returnTo} />
    </div>
  );
}
