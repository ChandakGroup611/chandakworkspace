import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { MeetingMode } from "@/components/hod-meet/MeetingMode";
import { getHodLookups, listHodTasks } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Review meeting · Leadership Action Meeting · Chandak Workspace" };

export default async function HodMeetingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_MEETING_VIEW", "HOD_MEET_MANAGE"], noAccessModuleCode: "HOD_MEET" });
  const sp = await searchParams;
  const filters = { owner: sp.owner || "all", status: sp.status || "open", project: sp.project, group: sp.group, due: sp.due, q: sp.q, health: sp.health };
  const [res, lookups] = await Promise.all([listHodTasks(filters), getHodLookups(sp.project || null)]);
  if (!res.success) return <ErrorState message={res.error} />;
  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader
        title="Review meeting"
        description="Go through the tasks one by one. Each decision is saved as an update on its task, and each action becomes a new task."
        breadcrumbs={[{ label: "Leadership Action Meeting", href: "/hod-meet" }, { label: "Tasks", href: "/hod-meet/tasks" }, { label: "Review meeting" }]}
      />
      <MeetingMode rows={res.data} people={lookups.success ? lookups.data.people : []} />
    </div>
  );
}
