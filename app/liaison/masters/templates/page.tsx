import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { TemplatesClient } from "@/components/liaison/TemplatesClient";
import { getLiaisonContext, getLiaisonLookups, listLiaisonTemplates } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";
export const metadata = { title: "Saved routes · Liaison · Chandak Workspace" };

export default async function LiaisonTemplatesPage() {
  const [ctx, res, lookups] = await Promise.all([getLiaisonContext(), listLiaisonTemplates(), getLiaisonLookups()]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!res.success) return <ErrorState message={res.error} />;
  const has = (p: (typeof ctx.data.permissions)[number]) => ctx.data.permissions.includes(p) || ctx.data.permissions.includes("LIAISON_MANAGE");
  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="Saved routes"
        description="The stages, documents and risks a new milestone starts with."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Masters", href: "/liaison/masters" }, { label: "Saved routes" }]}
      />
      <TemplatesClient
        templates={res.data.templates}
        canEdit={res.data.can_edit}
        canArchive={res.data.can_edit && has("LIAISON_DELETE")}
        types={lookups.success ? lookups.data.types.map((t) => ({ id: t.id, name: t.name })) : []}
      />
    </div>
  );
}
