import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { BinTable } from "@/components/hod-meet/BinTable";
import { listHodDeletedTasks } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recycle bin · Leadership Action Meeting · Chandak Workspace" };

export default async function HodBinPage() {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_BIN_VIEW"], noAccessModuleCode: "HOD_MEET" });
  const res = await listHodDeletedTasks();
  if (!res.success) return <ErrorState message={res.error} />;
  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader
        title="Recycle bin"
        description={`Tasks deleted in the last ${res.data.days} days. Restoring brings back the task with its updates and history.`}
        breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Recycle bin" }]}
      />
      {!res.data.canRestore ? (
        <EmptyState title="Only project managers and admins can restore tasks" description="Ask a Leadership Action Meeting admin if a task needs to come back." />
      ) : res.data.rows.length === 0 ? (
        <EmptyState title="The recycle bin is empty" description={`No task was deleted in the last ${res.data.days} days.`} />
      ) : (
        <BinTable rows={res.data.rows} />
      )}
    </div>
  );
}
