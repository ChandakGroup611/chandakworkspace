import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { BackButton } from "@/components/liaison/BackButton";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { TemplateEditorPage } from "@/components/liaison/TemplateEditorPage";
import { getLiaisonLookups, listLiaisonTemplates } from "@/lib/actions/liaison";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const res = await listLiaisonTemplates();
  const t = res.success ? res.data.templates.find((x) => x.id === id) : null;
  return { title: `${t ? t.name : "Saved route"} · Saved routes · Chandak Workspace` };
}

export default async function EditLiaisonTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  await requireLiaisonPage("LIAISON_TEMPLATE_VIEW");
  const { id } = await params;
  const [res, lookups] = await Promise.all([listLiaisonTemplates(), getLiaisonLookups()]);
  if (!res.success) return <ErrorState message={res.error} />;
  if (!lookups.success) return <ErrorState message={lookups.error} />;
  const t = res.data.templates.find((x) => x.id === id);
  if (!t) return <EmptyState title="Saved route not found" description="It may have been archived." />;
  if (!res.data.can_edit) return <EmptyState kind="empty" title="Your role cannot change saved routes" description="Ask your liaison admin to change it." />;
  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader
        title={t.name}
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Masters", href: "/liaison/masters" }, { label: "Saved routes", href: "/liaison/masters/templates" }, { label: t.name }]}
        actions={<BackButton fallback="/liaison/masters/templates" />}
      />
      <TemplateEditorPage
        template={t}
        types={lookups.data.types.map((x) => ({ id: x.id, name: x.name }))}
        authorities={lookups.data.authorities.map((a) => ({ id: a.id, name: a.name }))}
        people={lookups.data.people.map((p) => ({ id: p.id, name: p.name }))}
      />
    </div>
  );
}
