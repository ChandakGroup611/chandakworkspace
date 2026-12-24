import React from "react";
import { requirePageModuleAccess } from "@/lib/permissions/page-guard";

export const metadata = { title: "Requirements · Chandak Workspace" };

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePageModuleAccess(
    ["TASK_WORKFLOW"],
    ["REQUIREMENTS_VIEW", "REQUIREMENTS_APPROVALS_VIEW", "REQUIREMENTS_REPORTS_VIEW"],
    "TASK_WORKFLOW"
  );
  return <>{children}</>;
}
