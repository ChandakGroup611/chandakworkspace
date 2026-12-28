import React from "react";
import { ErrorState } from "@/components/ui/feedback/States";
import { CommandCenterClient } from "@/components/liaison/CommandCenterClient";
import { getLiaisonCommandCenterData } from "@/lib/actions/liaison-command-center";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison Command Center · Chandak Workspace" };

export default async function LiaisonHomePage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string; owner?: string; authority?: string; days?: string }>;
}) {
  await requireLiaisonPage("LIAISON_DASHBOARD_VIEW");
  const sp = await searchParams;
  const res = await getLiaisonCommandCenterData({
    project: sp.project,
    owner: sp.owner,
    authority: sp.authority,
    days: sp.days ? Number(sp.days) : 30,
  });
  if (!res.success) return <ErrorState message={res.error} />;
  return <CommandCenterClient data={res.data} />;
}
