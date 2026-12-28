import React from "react";
import { ErrorState } from "@/components/ui/feedback/States";
import { TemplatesClient } from "@/components/liaison/TemplatesClient";
import { ExportWorkbookButton } from "@/components/liaison/ExportWorkbookButton";
import type { SheetSpec } from "@/components/liaison/excel";
import { todayIST } from "@/lib/utils/date-utils";
import { getLiaisonContext, getLiaisonLookups, listLiaisonTemplates } from "@/lib/actions/liaison";
import { isProjectPackDescription, parseProjectPack, projectPackSummaryText } from "@/lib/liaison/project-pack";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pre Defined Templates · Liaison · Chandak Workspace" };

export default async function LiaisonPreDefinedTemplatesPage() {
  await requireLiaisonPage("LIAISON_PACK_VIEW");
  const [ctx, res, lookups] = await Promise.all([
    getLiaisonContext(),
    listLiaisonTemplates(),
    getLiaisonLookups(),
  ]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!res.success) return <ErrorState message={res.error} />;

  const canExport =
    ctx.data.permissions.includes("LIAISON_EXPORT") ||
    ctx.data.permissions.includes("LIAISON_MANAGE");
  const types = lookups.success ? lookups.data.types.map((t) => ({ id: t.id, name: t.name })) : [];
  const projects = lookups.success ? lookups.data.projects.map((p) => ({ id: p.id, name: p.name })) : [];
  const packTemplates = res.data.templates.filter((t) => isProjectPackDescription(t.description));

  const exportSheets: SheetSpec[] = [
    {
      name: "Pre Defined Templates",
      columns: [
        { header: "Template name", key: "name", width: 32 },
        { header: "Summary", key: "summary", width: 26 },
        { header: "Source project", key: "source", width: 22 },
        { header: "Active", key: "active", width: 10 },
      ],
      rows: packTemplates.map((t) => {
        const pack = parseProjectPack(t.description);
        return {
          name: t.name,
          summary: projectPackSummaryText(t.description) || "",
          source: pack?.source_project_name || "",
          active: t.is_active ? "Yes" : "No",
        };
      }),
    },
    {
      name: "Template milestones",
      columns: [
        { header: "Template name", key: "tpl", width: 32 },
        { header: "Seq", key: "seq", width: 7 },
        { header: "Milestone", key: "title", width: 36 },
        { header: "Stages", key: "stages", width: 10 },
        { header: "Duration (days)", key: "days", width: 15 },
      ],
      rows: packTemplates.flatMap((t) => {
        const pack = parseProjectPack(t.description);
        return (pack?.milestones || []).map((m, idx) => ({
          tpl: t.name,
          seq: idx + 1,
          title: m.title,
          stages: m.stages?.length || 0,
          days: m.duration_days,
        }));
      }),
    },
  ];

  return (
    <div className="space-y-3 pb-6">
      <TemplatesClient
        mode="packs"
        templates={packTemplates}
        canCreate={res.data.can_create_pack}
        canEdit={res.data.can_edit}
        canArchive={res.data.can_delete_pack}
        types={types}
        projects={projects}
        pageHeader={{
          title: "Pre Defined Templates",
          description: "Saved multi-milestone timeline templates — some milestones with nested stages, some standalone.",
          breadcrumbs: [
            { label: "Liaison", href: "/liaison" },
            { label: "Pre Defined Templates" },
          ],
          exportAction: canExport ? (
            <ExportWorkbookButton
              fileName={`liaison-pre-defined-templates-${todayIST()}.xlsx`}
              sheets={exportSheets}
              disabled={packTemplates.length === 0}
            />
          ) : undefined,
        }}
      />
    </div>
  );
}
