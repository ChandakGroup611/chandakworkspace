import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { DailyTrackerClient } from "@/components/liaison/DailyTrackerClient";
import { getDailyTrackerData } from "@/lib/actions/liaison-daily";

export const dynamic = "force-dynamic";
export const metadata = { title: "Daily work tracker · Liaison · Chandak Workspace" };

export default async function LiaisonDailyTrackerPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; projectId?: string; ownerId?: string; sla?: string }>;
}) {
  const sp = await searchParams;
  const res = await getDailyTrackerData(sp.date);
  if (!res.success) return <ErrorState message={res.error} />;

  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="Daily work tracker"
        description="Log daily activities against milestones or projects with Start → Due SLA tracking."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Daily tracker" }]}
      />
      <DailyTrackerClient
        data={res.data}
        initialProjectId={sp.projectId || ""}
        initialOwnerId={sp.ownerId || ""}
        initialSla={sp.sla || ""}
      />
    </div>
  );
}
