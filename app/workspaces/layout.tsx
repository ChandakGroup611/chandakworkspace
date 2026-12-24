import React from "react";
import { requirePageModuleAccess } from "@/lib/permissions/page-guard";

export const metadata = { title: "Workspaces · Chandak Workspace" };

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePageModuleAccess(
    ["TASK_WORKFLOW"],
    ["WORKSPACES_VIEW", "TASKS_VIEW", "ENROLLED_WORKSPACES_VIEW", "TASKS_TRANSFER_VIEW", "REPORTS_VIEW"],
    "TASK_WORKFLOW"
  );
  return <>{children}</>;
}
