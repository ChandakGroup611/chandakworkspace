import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { MastersClient } from "@/components/liaison/MastersClient";
import { ExportWorkbookButton } from "@/components/liaison/ExportWorkbookButton";
import type { SheetSpec } from "@/components/liaison/excel";
import { todayIST } from "@/lib/utils/date-utils";
import { getLiaisonContext, getLiaisonLookups, listLiaisonMaster, type MasterKind } from "@/lib/actions/liaison";
import { listLiaisonActivityCategories, listLiaisonPriorityMaster, listLiaisonStatusMaster } from "@/lib/actions/liaison-daily";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison masters · Chandak Workspace" };

const KINDS: MasterKind[] = ["projects", "sub_projects", "authorities", "contacts", "types"];

export default async function LiaisonMastersPage() {
  await requireLiaisonPage("LIAISON_MASTERS_VIEW");
  const [ctx, lookups, statusesRes, prioritiesRes, categoriesRes, ...lists] = await Promise.all([
    getLiaisonContext(),
    getLiaisonLookups(),
    listLiaisonStatusMaster(),
    listLiaisonPriorityMaster(),
    listLiaisonActivityCategories(),
    ...KINDS.map((k) => listLiaisonMaster(k)),
  ]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!lookups.success) return <ErrorState message={lookups.error} />;
  const failed = lists.find((l) => !l.success);
  if (failed && !failed.success) return <ErrorState message={failed.error} />;
  const data = Object.fromEntries(KINDS.map((k, i) => [k, lists[i].success ? lists[i].data : []])) as Record<MasterKind, (Record<string, unknown> & { id: string })[]>;
  const p = ctx.data.permissions;
  const has = (perm: (typeof p)[number]) => p.includes(perm) || p.includes("LIAISON_MANAGE");
  const canCreate = has("LIAISON_MASTERS_CREATE");
  const canEdit = has("LIAISON_MASTERS");
  const canArchive = has("LIAISON_MASTERS_DELETE");
  const canExport = has("LIAISON_EXPORT");
  const statuses = statusesRes.success ? statusesRes.data : [];
  const priorities = prioritiesRes.success ? prioritiesRes.data : [];
  // null until the database script for this master has been run: the tab stays hidden
  const activityCategories = categoriesRes.success && categoriesRes.data.ready ? categoriesRes.data.rows : null;

  const str = (v: unknown): string | number => {
    if (v === null || v === undefined) return "";
    if (typeof v === "boolean") return v ? "Yes" : "No";
    if (typeof v === "number") return v;
    if (typeof v === "string") return v;
    return JSON.stringify(v);
  };
  const masterSheet = (name: string, rows: Record<string, unknown>[]): SheetSpec => {
    const keys = Array.from(new Set(rows.flatMap((r) => Object.keys(r)))).filter((k) => k !== "id" && k !== "is_deleted");
    return {
      name,
      columns: keys.length ? keys.map((k) => ({ header: k.replace(/_/g, " "), key: k, width: 20 })) : [{ header: "Name", key: "name", width: 24 }],
      rows: rows.map((r) => Object.fromEntries(keys.map((k) => [k, str(r[k])]))),
    };
  };
  const exportSheets: SheetSpec[] = [
    masterSheet("Projects", data.projects),
    masterSheet("Sub-projects", data.sub_projects),
    masterSheet("Authorities", data.authorities),
    masterSheet("Contacts", data.contacts),
    masterSheet("Types", data.types),
    masterSheet("Statuses", statuses as unknown as Record<string, unknown>[]),
    masterSheet("Priorities", priorities as unknown as Record<string, unknown>[]),
    ...(activityCategories ? [masterSheet("Activity categories", activityCategories as unknown as Record<string, unknown>[])] : []),
  ];

  return (
    <div className="space-y-3 pb-6">
      <PageHeader
        title="Masters"
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Masters" }]}
        description="Projects, sub-projects, authorities, contacts and liaison types."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canExport && <ExportWorkbookButton fileName={`liaison-masters-${todayIST()}.xlsx`} sheets={exportSheets} />}
          </div>
        }
      />
      <MastersClient
        data={data}
        lookups={lookups.data}
        statuses={statuses}
        priorities={priorities}
        activityCategories={activityCategories}
        canCreate={canCreate}
        canEdit={canEdit}
        canArchive={canArchive}
      />
    </div>
  );
}
