import React from "react";
import { requirePageModuleAccess } from "@/lib/permissions/page-guard";

export const metadata = { title: "Data migration · Chandak Workspace" };

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePageModuleAccess(["TASK_WORKFLOW"], ["DATA_MIGRATION_VIEW"], "TASK_WORKFLOW");
  return <>{children}</>;
}
