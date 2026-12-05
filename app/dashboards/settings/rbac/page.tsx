import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import { UniversalRbacConsole } from "@/components/rbac/UniversalRbacConsole";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Dashboards RBAC · Chandak Workspace",
  description: "Roles, sub-module permissions, and dashboard access governance",
};

export default async function DashboardsSettingsRbacPage() {
  await requireTransactionAccess({
    moduleCode: "DASHBOARDS",
    anyPermissions: ["DASH_ADMIN", "SUPER_ADMIN"],
    noAccessModuleCode: "DASHBOARDS",
  });

  return (
    <div className="space-y-4">
      <UniversalRbacConsole
        initialModule="DASHBOARDS"
        lockModule={true}
        title="Executive Dashboards — Access & Permissions"
      />
    </div>
  );
}
