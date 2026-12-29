import React from "react";
import { OrgStructureClient } from "@/components/liaison/org/OrgStructureClient";
import { getLiaisonOrg } from "@/lib/actions/liaison-org";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Org structure · Liaison · Chandak Workspace" };

export default async function LiaisonOrgStructurePage({ searchParams }: { searchParams: Promise<{ as?: string | string[] }> }) {
  await requireLiaisonPage("LIAISON_ORG_VIEW");
  const { as } = await searchParams;
  const viewAs = typeof as === "string" ? as : null;
  return (
    <div className="pb-6">
      <OrgStructureClient result={await getLiaisonOrg(viewAs)} />
    </div>
  );
}
