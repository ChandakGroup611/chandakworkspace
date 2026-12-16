import React from "react";
import { redirect } from "next/navigation";
import { SharePortal } from "./SharePortal";
import { LiaisonReportSnapshot } from "@/components/liaison/ReportSnapshot";
import { ErrorState } from "@/components/ui/feedback/States";
import { getLiaisonContext } from "@/lib/actions/liaison";
import { isCorporateEmailDomain } from "@/lib/email/recipient-policy";
import { readSnapshot, SNAPSHOT_PREFIX } from "@/lib/liaison/report-schedules";
import { getSessionUser } from "@/lib/permissions/authorize";

export const dynamic = "force-dynamic";

/**
 * Liaison email report links (lr-…) require authenticated @chandakgroup.com Liaison access.
 * Document shares go through the DMS SharePortal.
 */
export default async function SharePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ view?: string }> }) {
  const [{ token }, { view }] = await Promise.all([params, searchParams]);
  if (token.startsWith(SNAPSHOT_PREFIX)) {
    const user = await getSessionUser();
    if (!user) {
      redirect(`/login?next=${encodeURIComponent(`/share/${token}${view ? `?view=${view}` : ""}`)}`);
    }
    if (!isCorporateEmailDomain(user.email || "")) {
      return <ErrorState message="Liaison Tracker reports are restricted to @chandakgroup.com users." />;
    }
    const ctx = await getLiaisonContext();
    if (!ctx.success) {
      return <ErrorState message={ctx.error} />;
    }
    const snap = await readSnapshot(token);
    return <LiaisonReportSnapshot snapshot={snap} initialView={view} />;
  }
  return <SharePortal token={token} />;
}
