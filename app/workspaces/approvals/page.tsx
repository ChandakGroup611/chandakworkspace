import React from "react";
import { Metadata } from "next";
import { redirect } from "next/navigation";
import ModuleExtensionApprovalsView from "@/components/approvals/ModuleExtensionApprovalsView";
import { fetchModuleExtensionApprovalsAction } from "@/lib/actions/extension-approvals";
import { getSessionUser } from "@/lib/permissions/authorize";
import { hasAnyPermission } from "@/lib/permissions";
import { todayIST } from "@/lib/utils/date-utils";

export const metadata: Metadata = {
  title: "Workspace Extension Approvals | Chandak Workspace",
  description: "Due-date extension approval queue scoped to Workspaces, Tasks, and Sub-tasks.",
};

export const dynamic = "force-dynamic";

export default async function WorkspaceExtensionApprovalsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const [res, canEditPolicy] = await Promise.all([
    fetchModuleExtensionApprovalsAction("TASK", "All"),
    hasAnyPermission(user.id, ["SUPER_ADMIN", "SYSTEM_SETTINGS_MANAGE", "TASKS_MANAGE"]),
  ]);

  return (
    <div className="w-full max-w-7xl mx-auto py-4 px-4 sm:px-6 space-y-6">
      <ModuleExtensionApprovalsView
        module="TASK"
        title="Task extension approvals"
        description="Review due-date extension requests strictly within your authorized Workspaces and Tasks scope. Approvers can adjust the target date before approving."
        breadcrumbs={[
          { label: "Workspaces", href: "/workspaces" },
          { label: "Extension approvals" },
        ]}
        initialItems={res.items || []}
        todayStr={todayIST()}
        canEditPolicy={canEditPolicy}
      />
    </div>
  );
}
