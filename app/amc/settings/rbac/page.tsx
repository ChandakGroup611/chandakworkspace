import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import { UniversalRbacConsole } from "@/components/rbac/UniversalRbacConsole";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "AMC RBAC · Chandak Workspace",
  description: "Roles, sub-module permissions, and access governance for AMC & Subscriptions",
};

export default async function AmcSettingsRbacPage() {
  await requireTransactionAccess({
    moduleCode: "AMC",
    anyPermissions: ["AMC_MANAGE", "SUPER_ADMIN"],
    noAccessModuleCode: "AMC",
  });

  return (
    <div className="space-y-4">
      <UniversalRbacConsole
        initialModule="AMC"
        lockModule={true}
        title="AMC & Subscriptions — Access & Permissions"
      />
    </div>
  );
}
