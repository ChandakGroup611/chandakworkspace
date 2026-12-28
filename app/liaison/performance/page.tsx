import React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { PerformanceClient, type PerfRange } from "@/components/liaison/PerformanceClient";
import { getLiaisonContext } from "@/lib/actions/liaison";
import { getLiaisonPerformanceTimeline, getLiaisonUserPerformance } from "@/lib/actions/liaison-daily";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "User performance · Liaison · Chandak Workspace" };

export default async function LiaisonPerformancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireLiaisonPage("LIAISON_PERFORMANCE_VIEW");
  const sp = await searchParams;
  const range: PerfRange = sp.range === "quarter" || sp.range === "week" || sp.range === "this_month" || sp.range === "custom" ? sp.range : "month";
  const projectId = sp.projectId || "";
  const userId = sp.userId || "";
  const initialOpen = sp.open === "workload" || sp.open === "breakdown" ? sp.open : undefined;
  const initialTab = sp.tab === "timeline" ? "timeline" : "scorecard";
  const initialTimelineView: "list" | "date" | "task" =
    sp.view === "task" || sp.view === "date" ? sp.view : "list";
  const returnTo = sp.returnTo && sp.returnTo.startsWith("/liaison/timeline") ? sp.returnTo : null;
  const month = sp.month || "";
  const tlRange: "7d" | "30d" | "90d" | "this_month" | "custom" =
    sp.tlRange === "30d" ||
    sp.tlRange === "90d" ||
    sp.tlRange === "this_month" ||
    sp.tlRange === "custom"
      ? sp.tlRange
      : month
      ? "this_month"
      : "7d";

  const [ctx, res, tlRes] = await Promise.all([
    getLiaisonContext(),
    getLiaisonUserPerformance({
      range,
      from: sp.from,
      to: sp.to,
      projectId: projectId || undefined,
      userId: userId || undefined,
    }),
    getLiaisonPerformanceTimeline({
      range: tlRange,
      from: sp.tlFrom || undefined,
      to: sp.tlTo || undefined,
      month: month || undefined,
      projectId: projectId || undefined,
      userId: userId || undefined,
    }),
  ]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!res.success) return <ErrorState message={res.error} />;
  const canExport = ctx.data.permissions.includes("LIAISON_EXPORT") || ctx.data.permissions.includes("LIAISON_MANAGE");

  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="User performance & workload"
        description="How each person is doing on their stages: open work and workload, on-time finish, extensions, approvals and daily logs."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Performance" }]}
        actions={
          returnTo ? (
            <Link
              href={returnTo}
              className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13.5px] font-semibold text-foreground hover:bg-surface-hover sm:h-9"
            >
              ← Back to Timeline
            </Link>
          ) : undefined
        }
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
        initialTimelineView={initialTimelineView}
        returnTo={returnTo || undefined}
        canExport={canExport}
      />
    </div>
  );
}
