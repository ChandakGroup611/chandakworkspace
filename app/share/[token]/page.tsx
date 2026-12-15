import React from "react";
import { SharePortal } from "./SharePortal";
import { LiaisonReportSnapshot } from "@/components/liaison/ReportSnapshot";
import { readSnapshot, SNAPSHOT_PREFIX } from "@/lib/liaison/report-schedules";

export const dynamic = "force-dynamic";

/**
 * Links shared outside the company. Document shares go through the one-time-code portal; a
 * Liaison email report link (lr-…) opens a read-only copy of the report's timeline, frozen on the
 * day it was sent, until the link expires.
 */
export default async function SharePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ view?: string }> }) {
  const [{ token }, { view }] = await Promise.all([params, searchParams]);
  if (token.startsWith(SNAPSHOT_PREFIX)) {
    const snap = await readSnapshot(token);
    return <LiaisonReportSnapshot snapshot={snap} initialView={view} />;
  }
  return <SharePortal token={token} />;
}
