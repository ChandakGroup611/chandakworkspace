import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { ProjectForm } from "@/components/hod-meet/ProjectForm";
import { getHodLookups, getHodProject, getHodSetup } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit project · Leadership Action Meeting · Chandak Workspace" };

export default async function EditHodProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [res, lookups, setup] = await Promise.all([getHodProject(id), getHodLookups(id), getHodSetup()]);
  const stages = setup.success ? setup.data.stages : [];
  if (!res.success) return <ErrorState message={res.error} />;
  if (!lookups.success) return <ErrorState message={lookups.error} />;
  if (!res.data.can.editProject) return <ErrorState title="You can't edit this project" message="Ask an Leadership Action Meeting admin." />;
  const p = res.data.project;
  return (
    <div className="w-full pb-6">
      <PageHeader title={`Edit ${p.name}`} breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: p.code, href: `/leadership-action-meeting/projects/${p.id}` }, { label: "Edit" }]} />
      <ProjectForm id={p.id} groups={lookups.data.groups} people={lookups.data.people} initial={{ name: p.name, group_id: p.group_id, status: p.status, owner_id: p.owner_id, start_date: p.start_date, end_date: p.end_date, description: p.description || "", stage: p.stage || null, progress_method: p.progress_method, milestone_close_rule: p.milestone_close_rule }} stages={stages} />
    </div>
  );
}
