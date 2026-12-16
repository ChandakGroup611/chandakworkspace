import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { PerformanceClient } from "@/components/liaison/PerformanceClient";
import { getLiaisonUserPerformance } from "@/lib/actions/liaison-daily";

export const dynamic = "force-dynamic";
export const metadata = { title: "User performance · Liaison · Chandak Workspace" };

export default async function LiaisonPerformancePage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; projectId?: string; userId?: string; open?: string }>;
}) {
  const sp = await searchParams;
  const range = sp.range === "quarter" ? "quarter" : "month";
  const projectId = sp.projectId || "";
  const userId = sp.userId || "";
  const initialOpen = sp.open === "workload" || sp.open === "breakdown" ? sp.open : undefined;

  const res = await getLiaisonUserPerformance({
    range,
    projectId: projectId || undefined,
    userId: userId || undefined,
  });
  if (!res.success) return <ErrorState message={res.error} />;

  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="User performance & workload"
        description="Start → Due SLA scorecard, extensions, approval quality, and active capacity."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Performance" }]}
      />
      <PerformanceClient data={res.data} range={range} projectId={projectId} userId={userId} initialOpen={initialOpen} />
    </div>
  );
}
