import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { PerformanceClient, type PerfRange } from "@/components/liaison/PerformanceClient";
import { getLiaisonPerformanceTimeline, getLiaisonUserPerformance } from "@/lib/actions/liaison-daily";

export const dynamic = "force-dynamic";
export const metadata = { title: "User performance · Liaison · Chandak Workspace" };

export default async function LiaisonPerformancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const range: PerfRange = sp.range === "quarter" || sp.range === "week" || sp.range === "this_month" || sp.range === "custom" ? sp.range : "month";
  const projectId = sp.projectId || "";
  const userId = sp.userId || "";
  const initialOpen = sp.open === "workload" || sp.open === "breakdown" ? sp.open : undefined;
  const initialTab = sp.tab === "timeline" ? "timeline" : "scorecard";
  const month = sp.month || "";

  const [res, tlRes] = await Promise.all([
    getLiaisonUserPerformance({
      range,
      from: sp.from,
      to: sp.to,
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
        description="How each person is doing on their tasks: open work and workload, on-time finish, extensions, approvals and daily logs."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Performance" }]}
      />
      <PerformanceClient
        data={res.data}
        timeline={tlRes.success ? tlRes.data : null}
        range={range}
        from={sp.from || ""}
        to={sp.to || ""}
        initialView={{ q: sp.q, role: sp.role, workload: sp.workload, rating: sp.rating, overdue: sp.overdue, sort: sp.sort }}
        projectId={projectId}
        userId={userId}
        initialOpen={initialOpen}
        initialTab={initialTab}
      />
    </div>
  );
}
