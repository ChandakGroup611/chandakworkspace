import React from "react";
import { requirePageModuleAccess } from "@/lib/permissions/page-guard";
import { canLiaison } from "@/lib/permissions/modules/liaison";
import { PageContainer } from "@/components/layout/PageContainer";
import { LogActivityShortcut } from "@/components/liaison/LogActivityShortcut";
import { statusMasterCss } from "@/components/liaison/statusColors";
import { getLiaisonMasterStatuses } from "@/lib/liaison/masters";

export const metadata = { title: "Liaison tracker · Chandak Workspace" };

export default async function LiaisonLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageModuleAccess(["LIAISON"], ["LIAISON_VIEW", "LIAISON_MANAGE"], "LIAISON");
  // Everyone who can open Liaison may log an activity (29 Dec 2026); Access & roles can still turn it off for a role
  const [canCreate, canCreateTask, statuses] = await Promise.all([
    canLiaison(user.id, "LIAISON_DAILY_TRACKER_CREATE"),
    canLiaison(user.id, "LIAISON_TASK_CREATE"),
    getLiaisonMasterStatuses(),
  ]);
  return (
    <PageContainer size="wide" className="pb-24">
      {/* Status colours from the status master; only cleaned names and the master's fixed colour values go in. */}
      <style dangerouslySetInnerHTML={{ __html: statusMasterCss(statuses) }} />
      {children}
      {(canCreate || canCreateTask) && <LogActivityShortcut />}
    </PageContainer>
  );
}
