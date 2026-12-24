import React from "react";
import { getTaskTrackerBootstrapAction } from "@/lib/actions/meet/tracker";
import { DEFAULT_TRACKER_MAIL_CONFIG } from "@/lib/meet/tracker-jobs-internal";
import { TaskTrackerShell } from "@/components/meet/tracker/TaskTrackerShell";
import { NoAccessState, ErrorState } from "@/components/ui/feedback/States";

export const dynamic = "force-dynamic";

export default async function MeetTaskTrackerPage({
  searchParams,
}: {
  searchParams: Promise<{ item?: string }>;
}) {
  const sp = await searchParams;
  const boot = await getTaskTrackerBootstrapAction();

  if (!boot.success) {
    if (boot.error?.toLowerCase().includes("access") || boot.error?.toLowerCase().includes("permission")) {
      return (
        <div className="mx-auto w-full min-w-0 max-w-[1440px] py-4">
          <NoAccessState module="Chandak Meet Task Tracker" />
        </div>
      );
    }
    return (
      <div className="mx-auto w-full min-w-0 max-w-[1440px] py-4">
        <ErrorState title="Could not load Task Tracker" message={boot.error} />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] pb-6">
      <TaskTrackerShell
        initialCurrentUserId={boot.currentUserId || ""}
        initialCanManage={!!boot.canManage}
        initialCanAdmin={!!boot.canAdmin}
        initialSites={boot.sites || []}
        initialTeams={boot.teams || []}
        initialCategories={boot.categories || []}
        initialImpacts={boot.impacts || []}
        initialStatuses={boot.statuses || []}
        initialTargetModes={boot.targetModes || []}
        initialItemKinds={boot.itemKinds || []}
        initialUsers={boot.users || []}
        initialItems={boot.items || []}
        initialMailConfig={boot.mailConfig || DEFAULT_TRACKER_MAIL_CONFIG}
        initialItemId={sp.item}
      />
    </div>
  );
}
