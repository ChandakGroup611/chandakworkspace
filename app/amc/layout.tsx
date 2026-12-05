import React from "react";
import { requirePageModuleAccess } from "@/lib/permissions/page-guard";

export const metadata = { title: "AMC & subscriptions · Chandak Workspace" };

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePageModuleAccess(["AMC"], ["AMC_VIEW", "AMC_MANAGE"], "AMC");
  return <>{children}</>;
}
