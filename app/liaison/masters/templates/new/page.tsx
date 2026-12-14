import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { BackButton } from "@/components/liaison/BackButton";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { TemplateEditorPage } from "@/components/liaison/TemplateEditorPage";
import { getLiaisonContext, getLiaisonLookups } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";
export const metadata = { title: "New process template · Chandak Workspace" };

export default async function NewLiaisonTemplatePage() {
  const [ctx, lookups] = await Promise.all([getLiaisonContext(), getLiaisonLookups()]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!lookups.success) return <ErrorState message={lookups.error} />;
  const can = ctx.data.permissions.includes("LIAISON_MASTERS") || ctx.data.permissions.includes("LIAISON_MANAGE");
  if (!can) return <EmptyState kind="empty" title="Your role cannot change templates" description="Ask your liaison admin to add it." />;
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <BackButton fallback="/liaison/masters/templates" />
      <PageHeader title="New template" breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Masters", href: "/liaison/masters" }, { label: "Templates", href: "/liaison/masters/templates" }, { label: "New template" }]} />
      <TemplateEditorPage
        template={null}
        types={lookups.data.types.map((t) => ({ id: t.id, name: t.name }))}
        authorities={lookups.data.authorities.map((a) => ({ id: a.id, name: a.name }))}
        people={lookups.data.people.map((p) => ({ id: p.id, name: p.name }))}
      />
    </div>
  );
}
