import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { DailyTrackerClient } from "@/components/liaison/DailyTrackerClient";
import { getDailyTrackerData } from "@/lib/actions/liaison-daily";
import { getLiaisonContext } from "@/lib/actions/liaison";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Daily work tracker · Liaison · Chandak Workspace" };

export default async function LiaisonDailyTrackerPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; q?: string; projectId?: string; ownerId?: string; status?: string; priority?: string; sla?: string; entry?: string; kind?: string; link?: string }>;
}) {
  await requireLiaisonPage("LIAISON_DAILY_TRACKER_VIEW");
  const sp = await searchParams;
  const [res, ctx] = await Promise.all([getDailyTrackerData(sp.date), getLiaisonContext()]);
  if (!res.success) return <ErrorState message={res.error} />;
  const canExport = ctx.success && (ctx.data.permissions.includes("LIAISON_EXPORT") || ctx.data.permissions.includes("LIAISON_MANAGE"));

  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="Daily work tracker"
        description="What each person worked on each day, against the milestone and stage planned dates. Pick a tile to see only those activities."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Daily tracker" }]}
      />
      <DailyTrackerClient
        data={res.data}
        initial={{ q: sp.q, projectId: sp.projectId, ownerId: sp.ownerId, statusId: sp.status, priorityId: sp.priority, sla: sp.sla, entry: sp.entry, kind: sp.kind, link: sp.link }}
        canExport={canExport}
      />
    </div>
  );
}
