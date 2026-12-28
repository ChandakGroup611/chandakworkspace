import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { BackButton } from "@/components/liaison/BackButton";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { MilestoneEditorPage } from "@/components/liaison/MilestoneEditorPage";
import { getLiaisonContext, getLiaisonExtensionPolicyInfo, getLiaisonLookups, listLiaisonTemplates } from "@/lib/actions/liaison";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Create milestone · Liaison · Chandak Workspace" };

export default async function NewLiaisonMilestonePage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string; template?: string }>;
}) {
  await requireLiaisonPage("LIAISON_MILESTONE_VIEW");
  const sp = await searchParams;
  const [ctx, lookups, templates, extPolicy] = await Promise.all([
    getLiaisonContext(),
    getLiaisonLookups(),
    listLiaisonTemplates(),
    getLiaisonExtensionPolicyInfo(sp.project || null),
  ]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!lookups.success) return <ErrorState message={lookups.error} />;
  const perms = ctx.data.permissions;
  if (!perms.includes("LIAISON_CASE_CREATE") && !perms.includes("LIAISON_MANAGE")) return <EmptyState kind="empty" title="Your role cannot create milestones" description="Ask your liaison admin for “Create milestones and cases”." />;
  if (!lookups.data.projects.length) return <EmptyState kind="empty" title="No projects yet" description="Add a project in Masters first." />;
  const canManageTemplates = perms.includes("LIAISON_TEMPLATE_CREATE") || perms.includes("LIAISON_MANAGE");
  return (
    <div className="w-full space-y-3 pb-6">
      <div className="flex items-center gap-2">
        <BackButton fallback="/liaison/milestones" />
      </div>
      <PageHeader
        title="Create milestone"
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Milestones", href: "/liaison/milestones" }, { label: "Create milestone" }]}
      />
      <MilestoneEditorPage
        milestone={null}
        me={ctx.data.userId}
        initialProject={sp.project}
        initialTemplate={sp.template}
        canManageTemplates={canManageTemplates}
        projects={lookups.data.projects.filter((p) => p.status === "Active").map((p) => ({ id: p.id, name: p.name }))}
        subProjects={lookups.data.subProjects}
        types={lookups.data.types.map((t) => ({ id: t.id, name: t.name }))}
        authorities={lookups.data.authorities.map((a) => ({ id: a.id, name: a.name }))}
        people={lookups.data.people.map((p) => ({ id: p.id, name: p.name }))}
        parentMilestones={lookups.data.cases.map((c) => ({
          id: c.id,
          case_no: c.case_no,
          title: c.title,
          project_id: c.project_id,
          start_date: c.start_date || null,
          end_date: c.end_date || c.target_date || null,
        }))}
        extensionPolicy={extPolicy}
        templates={templates.success ? templates.data.templates.filter((t) => t.is_active) : []}
      />
    </div>
  );
}
