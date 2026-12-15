import React from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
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
  return (
    <div className="space-y-3 pb-6">
      <PageHeader
        title="Saved routes"
        description="Reusable stage, document and risk blueprints for milestones."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Masters", href: "/liaison/masters" }, { label: "Saved routes" }]}
        actions={
          res.data.can_create ? (
            <Link
              href="/liaison/masters/templates/new"
              className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9"
            >
              <Plus className="h-4 w-4" aria-hidden /> New saved route
            </Link>
          ) : undefined
        }
      />
      <TemplatesClient
        templates={res.data.templates}
        canCreate={res.data.can_create}
        canEdit={res.data.can_edit}
        canArchive={res.data.can_delete}
        types={lookups.success ? lookups.data.types.map((t) => ({ id: t.id, name: t.name })) : []}
      />
    </div>
  );
}
