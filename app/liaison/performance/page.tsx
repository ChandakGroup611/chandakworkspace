import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { PerformanceClient } from "@/components/liaison/PerformanceClient";
import { getLiaisonPerformanceTimeline, getLiaisonUserPerformance } from "@/lib/actions/liaison-daily";

export const dynamic = "force-dynamic";
export const metadata = { title: "User performance · Liaison · Chandak Workspace" };

export default async function LiaisonPerformancePage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; projectId?: string; userId?: string; open?: string; tab?: string; month?: string }>;
}) {
  const sp = await searchParams;
  const range = sp.range === "quarter" ? "quarter" : "month";
  const projectId = sp.projectId || "";
  const userId = sp.userId || "";
  const initialOpen = sp.open === "workload" || sp.open === "breakdown" ? sp.open : undefined;
  const initialTab = sp.tab === "timeline" ? "timeline" : "scorecard";
  const month = sp.month || "";

  const [res, tlRes] = await Promise.all([
    getLiaisonUserPerformance({
      range,
      projectId: projectId || undefined,
      userId: userId || undefined,
    }),
    getLiaisonPerformanceTimeline({
      month: month || undefined,
      projectId: projectId || undefined,
      userId: userId || undefined,
    }),
  ]);
  if (!res.success) return <ErrorState message={res.error} />;

  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="User performance & workload"
        description="Start → Due SLA scorecard, extensions, approval quality, and 1st/2nd half daily timeline."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Performance" }]}
      />
      <PerformanceClient
        data={res.data}
        timeline={tlRes.success ? tlRes.data : null}
        range={range}
        projectId={projectId}
        userId={userId}
        initialOpen={initialOpen}
        initialTab={initialTab}
      />
    </div>
  );
}
