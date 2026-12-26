import React from "react";
import type { Metadata } from "next";
import { SharePortal } from "./SharePortal";
import { LiaisonReportSnapshot } from "@/components/liaison/ReportSnapshot";
import { readSnapshot, SNAPSHOT_PREFIX } from "@/lib/liaison/report-schedules";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

/**
 * Liaison email report links (lr-…) open a read-only, 30-day frozen HTML snapshot
 * without requiring sign-in (approved by owner; zero mutations, zero private files exposed).
 * Document shares continue through the DMS SharePortal.
 */
export default async function SharePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const [{ token }, { view }] = await Promise.all([params, searchParams]);
  if (token.startsWith(SNAPSHOT_PREFIX)) {
    const snap = await readSnapshot(token);
    return <LiaisonReportSnapshot snapshot={snap} initialView={view} />;
  }
  return <SharePortal token={token} />;
}
