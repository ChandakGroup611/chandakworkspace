import React from "react";
import { requirePageModuleAccess } from "@/lib/permissions/page-guard";
import { PageContainer } from "@/components/layout/PageContainer";

export const metadata = { title: "Liaison tracker · Chandak Workspace" };

export default async function LiaisonLayout({ children }: { children: React.ReactNode }) {
  await requirePageModuleAccess(["LIAISON"], ["LIAISON_VIEW", "LIAISON_MANAGE"], "LIAISON");
  return <PageContainer className="px-3 py-4 sm:px-5 sm:py-5">{children}</PageContainer>;
}
