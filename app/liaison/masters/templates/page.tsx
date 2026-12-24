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
import { projectPackSummaryText } from "@/lib/liaison/project-pack";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pre Defined Templates · Liaison · Chandak Workspace" };

export default async function LiaisonTemplatesPage() {
  const [ctx, res, lookups] = await Promise.all([getLiaisonContext(), listLiaisonTemplates(), getLiaisonLookups()]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!res.success) return <ErrorState message={res.error} />;
  const canExport = ctx.data.permissions.includes("LIAISON_EXPORT") || ctx.data.permissions.includes("LIAISON_MANAGE");
  const types = lookups.success ? lookups.data.types.map((t) => ({ id: t.id, name: t.name })) : [];
  const projects = lookups.success ? lookups.data.projects.map((p) => ({ id: p.id, name: p.name })) : [];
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
      rows: res.data.templates.map((t) => ({
        name: t.name,
        type: t.liaison_type_id ? typeName.get(t.liaison_type_id) || "" : "",
        active: t.is_active ? "Yes" : "No",
        stages: t.stages.length,
        docs: t.documents.length,
        risks: t.risks.length,
        used: t.cases_using,
        desc: projectPackSummaryText(t.description) || t.description || "",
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
      rows: res.data.templates.flatMap((t) =>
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
        title="Pre Defined Templates"
        description="Reusable multi-milestone project packs and single-milestone templates."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Pre Defined Templates" }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <ExportWorkbookButton
                fileName={`liaison-pre-defined-templates-${todayIST()}.xlsx`}
                sheets={exportSheets}
                disabled={res.data.templates.length === 0}
              />
            )}
            {res.data.can_create && (
              <Link
                href="/liaison/masters/templates/new"
                className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9"
              >
                <Plus className="h-4 w-4" aria-hidden /> New template
              </Link>
            )}
          </div>
        }
      />
      <TemplatesClient
        templates={res.data.templates}
        canCreate={res.data.can_create}
        canEdit={res.data.can_edit}
        canArchive={res.data.can_delete}
        types={types}
        projects={projects}
      />
    </div>
  );
}
