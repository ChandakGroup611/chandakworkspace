import React from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import { TaskExtensionPolicySettingsCard } from "@/components/tasks/TaskExtensionPolicySettingsCard";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Task Due-Date Extension Approval Policy · Chandak Workspace",
  description: "Configure self-extend limits and Reporting Level / Manager approval tiers for task due-date extensions",
};

export default async function TaskExtensionPolicySettingsPage() {
  await requireTransactionAccess({
    moduleCode: "TASK_WORKFLOW",
    anyPermissions: ["SETTINGS_MANAGE", "WORKSPACES_SHARE", "USERS_MANAGE", "SUPER_ADMIN"],
    noAccessModuleCode: "TASK_WORKFLOW",
  });

  return (
    <div className="w-full max-w-5xl space-y-5">
      <header className="space-y-1 border-b border-border pb-4">
        <nav className="flex items-center gap-1.5 text-xs text-muted" aria-label="Breadcrumb">
          <Link href="/settings" className="hover:text-foreground">Settings</Link>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          <span className="text-foreground font-medium">Task due-date extension approval policy</span>
        </nav>
        <h1 className="text-xl font-semibold tracking-tight text-heading">
          Task due-date extension approval policy
        </h1>
        <p className="text-sm text-muted">
          Rules are applied using each user&apos;s Reporting Level and Level 1 / Level 2 / Level 3 managers configured in{" "}
          <Link href="/users" className="font-medium text-primary hover:underline">User Master</Link>.
          Pending extension requests appear in the{" "}
          <Link href="/approvals" className="font-medium text-primary hover:underline">Approval Inbox</Link>.
        </p>
      </header>

      <TaskExtensionPolicySettingsCard />
    </div>
  );
}
