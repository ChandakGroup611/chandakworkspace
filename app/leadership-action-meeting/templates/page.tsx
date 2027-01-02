import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { TemplateList } from "@/components/hod-meet/Templates";
import { getHodLookups, listHodTemplates } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Templates · Leadership Action Meeting · Chandak Workspace" };

export default async function HodTemplatesPage() {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_TEMPLATES_VIEW", "HOD_MEET_MANAGE"], noAccessModuleCode: "HOD_MEET" });
  const [res, lookups] = await Promise.all([listHodTemplates(), getHodLookups()]);
  if (!res.success) return <ErrorState message={res.error} />;
  const l = lookups.success ? lookups.data : { projects: [], groups: [], people: [] };
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader title="Project templates" description="Start a project with its task lists, tasks and milestones already set up. Build a template here, or save any project as one from its page." breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Templates" }]} />
      {!res.data.ready ? (
        <p className="text-[13px] text-muted">Templates are not set up in the database yet.</p>
      ) : (
        <TemplateList templates={res.data.templates} canEdit={res.data.canEdit} projects={l.projects.map((p) => ({ id: p.id, name: p.name }))} groups={l.groups} people={l.people} />
      )}
    </div>
  );
}
