import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { ProjectForm } from "@/components/hod-meet/ProjectForm";
import { getHodContext, getHodLookups, getHodSetup } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "New project · Leadership Action Meeting · Chandak Workspace" };

export default async function NewHodProjectPage() {
  const [ctx, lookups, setup] = await Promise.all([getHodContext(), getHodLookups(), getHodSetup()]);
  const stages = setup.success ? setup.data.stages : [];
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!lookups.success) return <ErrorState message={lookups.error} />;
  if (!ctx.data.permissions.includes("HOD_MEET_PROJECT_CREATE") && !ctx.data.permissions.includes("HOD_MEET_MANAGE")) return <ErrorState title="You can't add projects" message="Ask an Leadership Action Meeting admin." />;
  return (
    <div className="w-full pb-6">
      <PageHeader title="New project" breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Projects", href: "/leadership-action-meeting/projects" }, { label: "New" }]} />
      <ProjectForm id={null} groups={lookups.data.groups} people={lookups.data.people} initial={{ name: "", code: "", group_id: null, status: "Active", owner_id: null, start_date: null, end_date: null, description: "", stage: null, progress_method: "count", milestone_close_rule: "warn" }} stages={stages} />
    </div>
  );
}
