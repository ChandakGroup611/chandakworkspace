import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { RecycleBinClient } from "@/components/liaison/RecycleBinClient";
import { ExportWorkbookButton } from "@/components/liaison/ExportWorkbookButton";
import type { SheetSpec } from "@/components/liaison/excel";
import { BIN_LABEL } from "@/lib/liaison/constants";
import { todayIST } from "@/lib/utils/date-utils";
import { getLiaisonContext, listRecycleBin } from "@/lib/actions/liaison";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison recycle bin · Chandak Workspace" };

export default async function LiaisonRecycleBinPage() {
  await requireLiaisonPage("LIAISON_DELETE");
  const [ctx, res] = await Promise.all([getLiaisonContext(), listRecycleBin()]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!res.success) return <ErrorState message={res.error} />;
  const canExport = ctx.data.permissions.includes("LIAISON_EXPORT") || ctx.data.permissions.includes("LIAISON_MANAGE");
  const exportSheets: SheetSpec[] = [
    {
      name: "Recycle bin",
      columns: [
        { header: "Type", key: "kind", width: 18 },
        { header: "Title", key: "title", width: 34 },
        { header: "Location / Context", key: "context", width: 30 },
        { header: "Deleted at", key: "deleted_at", width: 22 },
        { header: "Deleted by", key: "deleted_by", width: 22 },
        { header: "Reason", key: "reason", width: 34 },
      ],
      rows: res.data.rows.map((r) => ({
        kind: BIN_LABEL[r.kind] || r.kind,
        title: r.title,
        context: r.context,
        deleted_at: r.deleted_at || "",
        deleted_by: r.deleted_by_name || "",
        reason: r.reason || "",
      })),
    },
  ];
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader
        title="Recycle bin"
        description={
          res.data.can_purge
            ? "Removed and archived records. Restore them, or delete them permanently. Select several to do it in bulk."
            : "Removed and archived records. Restore them, one at a time or several together. Only a Liaison admin can delete permanently."
        }
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Recycle bin" }]}
        actions={
          canExport ? (
            <ExportWorkbookButton
              fileName={`liaison-recycle-bin-${todayIST()}.xlsx`}
              sheets={exportSheets}
              disabled={res.data.rows.length === 0}
            />
          ) : undefined
        }
      />
      <RecycleBinClient rows={res.data.rows} canPurge={res.data.can_purge} />
    </div>
  );
}
