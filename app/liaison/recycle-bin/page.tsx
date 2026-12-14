import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { RecycleBinClient } from "@/components/liaison/RecycleBinClient";
import { listRecycleBin } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison recycle bin · Chandak Workspace" };

export default async function LiaisonRecycleBinPage() {
  const res = await listRecycleBin();
  if (!res.success) return <ErrorState message={res.error} />;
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
      />
      <RecycleBinClient rows={res.data.rows} canPurge={res.data.can_purge} />
    </div>
  );
}
