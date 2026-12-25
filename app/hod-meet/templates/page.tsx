import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { TemplateList } from "@/components/hod-meet/Templates";
import { getHodLookups, listHodTemplates } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Templates · Leadership Action Meeting · Chandak Workspace" };

export default async function HodTemplatesPage() {
  const [res, lookups] = await Promise.all([listHodTemplates(), getHodLookups()]);
  if (!res.success) return <ErrorState message={res.error} />;
  const l = lookups.success ? lookups.data : { projects: [], groups: [], people: [] };
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader title="Project templates" description="Start a new project, or add to one, from a saved set of task lists, tasks, checklists and milestones. Save any project as a template from its page." breadcrumbs={[{ label: "Leadership Action Meeting", href: "/hod-meet" }, { label: "Templates" }]} />
      {!res.data.ready ? (
        <p className="text-[13px] text-muted">Templates are not set up in the database yet.</p>
      ) : res.data.templates.length === 0 ? (
        <EmptyState title="No templates yet" description="Open a project you'd like to repeat, such as a standard approvals project, and choose Save as template." />
      ) : (
        <TemplateList templates={res.data.templates} canEdit={res.data.canEdit} projects={l.projects.map((p) => ({ id: p.id, name: p.name }))} groups={l.groups} people={l.people} />
      )}
    </div>
  );
}
