"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, ExternalLink } from "lucide-react";
import { resolveDefaultDmsWorkspaceAction } from "@/lib/actions/dms-core";
import { DmsQcQueueView } from "./DmsBinAndQcViews";

export const DmsApprovalsPage: React.FC = () => {
  const router = useRouter();
  const [workspaceId, setWorkspaceId] = useState<string>("");
  const [loadingWs, setLoadingWs] = useState(true);

  useEffect(() => {
    setLoadingWs(true);
    resolveDefaultDmsWorkspaceAction()
      .then((res) => {
        if (res.success && res.workspaceId) {
          setWorkspaceId(res.workspaceId);
        }
      })
      .finally(() => setLoadingWs(false));
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-surface border border-border px-4 py-3 rounded-xl shadow-xs">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-accent-soft text-primary flex items-center justify-center shrink-0">
            <CheckCircle2 className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">DMS folder &amp; document approval queue</h2>
            <p className="text-xs text-muted-foreground">
              Approve or reject uploaded DMS folder documents pending QC sign-off.
            </p>
          </div>
        </div>
        <Link
          href="/design/approvals"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-sunken text-xs font-semibold text-foreground"
        >
          <span>Design drawing approvals</span>
          <ExternalLink className="h-3.5 w-3.5 text-primary" />
        </Link>
      </div>

      <div className="bg-surface border border-border rounded-xl p-4 shadow-xs">
        {loadingWs ? (
          <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading DMS document approval queue…" /></div>
        ) : !workspaceId ? (
          <p className="py-8 text-center text-xs text-muted-foreground">DMS workspace not initialized.</p>
        ) : (
          <DmsQcQueueView
            workspaceId={workspaceId}
            onChanged={() => {}}
            onOpenFolder={(folderId) => {
              router.push(`/design/dms?folder=${encodeURIComponent(folderId)}`);
            }}
            onOpen={(item) => {
              router.push(`/design/dms?doc=${encodeURIComponent(item.documentId)}&folder=${encodeURIComponent(item.folderId)}`);
            }}
          />
        )}
      </div>
    </div>
  );
};
