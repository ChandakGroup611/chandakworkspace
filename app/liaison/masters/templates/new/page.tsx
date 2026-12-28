import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { BackButton } from "@/components/liaison/BackButton";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { TemplateEditorPage } from "@/components/liaison/TemplateEditorPage";
import { getLiaisonContext, getLiaisonLookups } from "@/lib/actions/liaison";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "New saved route · Chandak Workspace" };

export default async function NewLiaisonTemplatePage() {
  await requireLiaisonPage("LIAISON_TEMPLATE_VIEW");
  const [ctx, lookups] = await Promise.all([getLiaisonContext(), getLiaisonLookups()]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!lookups.success) return <ErrorState message={lookups.error} />;
  const can = ctx.data.permissions.includes("LIAISON_TEMPLATE_CREATE") || ctx.data.permissions.includes("LIAISON_MANAGE");
  if (!can) return <EmptyState kind="empty" title="Your role cannot change saved routes" description="Ask your liaison admin to add it." />;
  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader
        title="New saved route"
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Masters", href: "/liaison/masters" }, { label: "Saved routes", href: "/liaison/masters/templates" }, { label: "New saved route" }]}
        actions={<BackButton fallback="/liaison/masters/templates" />}
      />
      <TemplateEditorPage
        template={null}
        types={lookups.data.types.map((t) => ({ id: t.id, name: t.name }))}
        authorities={lookups.data.authorities.map((a) => ({ id: a.id, name: a.name }))}
        people={lookups.data.people.map((p) => ({ id: p.id, name: p.name }))}
      />
    </div>
  );
}
