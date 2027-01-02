import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { ReassignTable } from "@/components/hod-meet/ReassignTable";
import { getHodLookups, listHodOrphanTasks } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reassign tasks · Leadership Action Meeting · Chandak Workspace" };

export default async function HodReassignPage() {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_REASSIGN_VIEW"], noAccessModuleCode: "HOD_MEET" });
  const [res, lookups] = await Promise.all([listHodOrphanTasks(), getHodLookups()]);
  if (!res.success) return <ErrorState message={res.error} />;
  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader
        title="Reassign tasks of former staff"
        description="These open tasks came from Zoho and belong only to people who no longer have an account. Pick tasks and give them a new owner. The new owner must have access to the task's project."
        breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Reassign" }]}
      />
      {res.data.rows.length === 0 ? (
        <EmptyState title="Nothing to reassign" description="Every open task has an owner with an account." />
      ) : (
        <ReassignTable rows={res.data.rows} people={lookups.success ? lookups.data.people : []} canReassign={res.data.canReassign} />
      )}
    </div>
  );
}
