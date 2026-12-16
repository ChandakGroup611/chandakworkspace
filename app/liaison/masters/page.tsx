import React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { MastersClient } from "@/components/liaison/MastersClient";
import { getLiaisonContext, getLiaisonLookups, listLiaisonMaster, type MasterKind } from "@/lib/actions/liaison";
import { listLiaisonPriorityMaster, listLiaisonStatusMaster } from "@/lib/actions/liaison-daily";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison masters · Chandak Workspace" };

const KINDS: MasterKind[] = ["projects", "sub_projects", "authorities", "contacts", "types"];

export default async function LiaisonMastersPage() {
  const [ctx, lookups, statusesRes, prioritiesRes, ...lists] = await Promise.all([
    getLiaisonContext(),
    getLiaisonLookups(),
    listLiaisonStatusMaster(),
    listLiaisonPriorityMaster(),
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

  return (
    <div className="space-y-3 pb-6">
      <PageHeader
        title="Masters"
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Masters" }]}
        description="Projects, sub-projects, authorities, contacts and liaison types."
        actions={
          <Link
            href="/liaison/masters/templates"
            className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium text-foreground hover:bg-surface-hover sm:h-9"
          >
            Saved routes
          </Link>
        }
      />
      <MastersClient
        data={data}
        lookups={lookups.data}
        statuses={statusesRes.success ? statusesRes.data : []}
        priorities={prioritiesRes.success ? prioritiesRes.data : []}
        canCreate={canCreate}
        canEdit={canEdit}
        canArchive={canArchive}
      />
    </div>
  );
}
