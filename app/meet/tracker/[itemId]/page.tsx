import React from "react";
import { notFound } from "next/navigation";
import { getTrackerItemDetailAction } from "@/lib/actions/meet/tracker";
import { TrackerItemDetailClient } from "@/components/meet/tracker/TrackerItemDetailClient";
import { ErrorState, NoAccessState } from "@/components/ui/feedback/States";

export const dynamic = "force-dynamic";

export default async function MeetTrackerDetailPage({
  params,
}: {
  params: Promise<{ itemId: string }>;
}) {
  const { itemId } = await params;
  const res = await getTrackerItemDetailAction(itemId);

  if (!res.success || !res.item) {
    if (res.error?.toLowerCase().includes("not found")) {
      notFound();
    }
    if (res.error?.toLowerCase().includes("access") || res.error?.toLowerCase().includes("permission")) {
      return (
        <div className="mx-auto w-full min-w-0 max-w-[1440px] py-4">
          <NoAccessState module="Chandak Meet Task Tracker" />
        </div>
      );
    }
    return (
      <div className="mx-auto w-full min-w-0 max-w-[1440px] py-4">
        <ErrorState title="Could not load Task Tracker record" message={res.error} />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] pb-6">
      <TrackerItemDetailClient
        initialItem={res.item}
        initialLogs={res.logs || []}
        canManage={!!res.canManage}
        canWork={!!res.canWork}
        canAdmin={!!res.canAdmin}
        sites={res.sites || []}
        teams={res.teams || []}
        categories={res.categories || []}
        impacts={res.impacts || []}
        statuses={res.statuses || []}
        targetModes={res.targetModes || []}
        itemKinds={res.itemKinds || []}
        users={res.users || []}
      />
    </div>
  );
}
