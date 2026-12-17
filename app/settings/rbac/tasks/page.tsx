import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import { UniversalRbacConsole } from "@/components/rbac/UniversalRbacConsole";
import { TaskExtensionPolicySettingsCard } from "@/components/tasks/TaskExtensionPolicySettingsCard";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Task Workflow RBAC · Chandak Workspace",
  description: "Roles, sub-module permissions, and workspace scope governance for Task Workflow",
};

export default async function TasksRbacSettingsPage() {
  await requireTransactionAccess({
    moduleCode: "TASK_WORKFLOW",
    anyPermissions: ["WORKSPACES_SHARE", "USERS_MANAGE", "SUPER_ADMIN"],
    noAccessModuleCode: "TASK_WORKFLOW",
  });

  return (
    <div className="space-y-4">
      <UniversalRbacConsole
        initialModule="TASK_WORKFLOW"
        lockModule={true}
        title="Task & Workspace Management — Access & Permissions"
      />
      <TaskExtensionPolicySettingsCard />
    </div>
  );
}
