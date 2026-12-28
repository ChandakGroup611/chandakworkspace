import React from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { TemplatesClient } from "@/components/liaison/TemplatesClient";
import { ExportWorkbookButton } from "@/components/liaison/ExportWorkbookButton";
import type { SheetSpec } from "@/components/liaison/excel";
import { todayIST } from "@/lib/utils/date-utils";
import { getLiaisonContext, getLiaisonLookups, listLiaisonTemplates } from "@/lib/actions/liaison";
import { isProjectPackDescription } from "@/lib/liaison/project-pack";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Saved routes · Liaison · Chandak Workspace" };

export default async function LiaisonTemplatesPage() {
  await requireLiaisonPage("LIAISON_TEMPLATE_VIEW");
  const [ctx, res, lookups] = await Promise.all([getLiaisonContext(), listLiaisonTemplates(), getLiaisonLookups()]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!res.success) return <ErrorState message={res.error} />;
  const canExport = ctx.data.permissions.includes("LIAISON_EXPORT") || ctx.data.permissions.includes("LIAISON_MANAGE");
  const types = lookups.success ? lookups.data.types.map((t) => ({ id: t.id, name: t.name })) : [];
  const routeTemplates = res.data.templates.filter((t) => !isProjectPackDescription(t.description));
  const typeName = new Map(types.map((t) => [t.id, t.name]));
  const exportSheets: SheetSpec[] = [
    {
      name: "Saved routes",
      columns: [
        { header: "Route name", key: "name", width: 28 },
        { header: "Liaison type", key: "type", width: 20 },
        { header: "Active", key: "active", width: 10 },
        { header: "Stages", key: "stages", width: 9 },
        { header: "Documents", key: "docs", width: 11 },
        { header: "Risks", key: "risks", width: 9 },
        { header: "Milestones using", key: "used", width: 16 },
        { header: "Description", key: "desc", width: 38 },
      ],
      rows: routeTemplates.map((t) => ({
        name: t.name,
        type: t.liaison_type_id ? typeName.get(t.liaison_type_id) || "" : "",
        active: t.is_active ? "Yes" : "No",
        stages: t.stages.length,
        docs: t.documents.length,
        risks: t.risks.length,
        used: t.cases_using,
        desc: t.description || "",
      })),
    },
    {
      name: "Route stages",
      columns: [
        { header: "Route name", key: "route", width: 28 },
        { header: "Seq", key: "seq", width: 7 },
        { header: "Stage name", key: "name", width: 34 },
        { header: "Default days", key: "days", width: 13 },
        { header: "Milestone", key: "milestone", width: 11 },
      ],
      rows: routeTemplates.flatMap((t) =>
        t.stages.map((s) => ({
          route: t.name,
          seq: s.seq,
          name: s.name,
          days: s.default_days ?? "",
          milestone: s.is_milestone ? "Yes" : "No",
        }))
      ),
    },
  ];
  return (
    <div className="space-y-3 pb-6">
      <PageHeader
        title="Saved routes"
        description="Reusable stage, document and risk blueprints for single milestones."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Masters", href: "/liaison/masters" }, { label: "Saved routes" }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <ExportWorkbookButton
                fileName={`liaison-saved-routes-${todayIST()}.xlsx`}
                sheets={exportSheets}
                disabled={routeTemplates.length === 0}
              />
            )}
            {res.data.can_create && (
              <Link
                href="/liaison/masters/templates/new"
                className="inline-flex h-[var(--control-h,36px)] items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-button)] bg-primary px-3.5 text-[13.5px] font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-hover"
              >
                <Plus className="h-4 w-4" aria-hidden /> New saved route
              </Link>
            )}
          </div>
        }
      />
      <TemplatesClient
        mode="routes"
        templates={routeTemplates}
        canCreate={res.data.can_create}
        canEdit={res.data.can_edit}
        canArchive={res.data.can_delete}
        types={types}
      />
    </div>
  );
}
