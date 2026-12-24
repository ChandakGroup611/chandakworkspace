import React from "react";
import { getTaskTrackerBootstrapAction } from "@/lib/actions/meet/tracker";
import { TaskTrackerReportClient } from "@/components/meet/tracker/TaskTrackerReportClient";
import { ErrorState, NoAccessState } from "@/components/ui/feedback/States";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Task Tracker Report · Chandak Meet",
  description: "Detailed Red Flags, Readiness Milestones, Slippage & Ownership Report",
};

export default async function MeetTrackerReportPage() {
  const boot = await getTaskTrackerBootstrapAction();

  if (!boot.success) {
    if (boot.error?.toLowerCase().includes("access") || boot.error?.toLowerCase().includes("permission")) {
      return (
        <div className="mx-auto w-full min-w-0 max-w-[1440px] py-4">
          <NoAccessState module="Chandak Meet Task Tracker Report" />
        </div>
      );
    }
    return (
      <div className="mx-auto w-full min-w-0 max-w-[1440px] py-4">
        <ErrorState title="Could not load Task Tracker Report" message={boot.error} />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] pb-6">
      <TaskTrackerReportClient
        currentUserId={boot.currentUserId || ""}
        initialItems={boot.items || []}
        initialSites={boot.sites || []}
        initialTeams={boot.teams || []}
        initialCategories={boot.categories || []}
        initialImpacts={boot.impacts || []}
        initialStatuses={boot.statuses || []}
        initialUsers={boot.users || []}
      />
    </div>
  );
}
