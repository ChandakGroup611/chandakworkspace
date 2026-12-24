import React from "react";
import { requirePageModuleAccess } from "@/lib/permissions/page-guard";

export const metadata = { title: "Masters · Chandak Workspace" };

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePageModuleAccess(["TASK_WORKFLOW"], ["MASTERS_VIEW", "SYSTEM_MASTERS_VIEW", "COMPANIES_VIEW"], "TASK_WORKFLOW");
  return <>{children}</>;
}
