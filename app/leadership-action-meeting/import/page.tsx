import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { ImportTasks } from "@/components/hod-meet/ImportTasks";
import { getHodContext, getHodLookups } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Import tasks · Leadership Action Meeting · Chandak Workspace" };

export default async function HodImportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_IMPORT_VIEW"], noAccessModuleCode: "HOD_MEET" });
  const sp = await searchParams;
  const [ctx, lookups] = await Promise.all([getHodContext(), getHodLookups()]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!ctx.data.permissions.includes("HOD_MEET_TASK_CREATE") && !ctx.data.permissions.includes("HOD_MEET_MANAGE")) return <ErrorState message="You can't add tasks in Leadership Action Meeting." />;
  const projects = lookups.success ? lookups.data.projects : [];
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader title="Import tasks" description="Add many tasks to one project from an Excel or CSV file." breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Tasks", href: "/leadership-action-meeting/tasks" }, { label: "Import" }]} />
      <ImportTasks projects={projects} initialProject={projects.some((p) => p.id === sp.project) ? (sp.project as string) : ""} />
    </div>
  );
}
