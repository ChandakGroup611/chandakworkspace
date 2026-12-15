import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import { UniversalRbacConsole } from "@/components/rbac/UniversalRbacConsole";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison access and roles · Chandak Workspace" };

export default async function LiaisonRbacPage() {
  await requireTransactionAccess({ moduleCode: "LIAISON", anyPermissions: ["LIAISON_MANAGE", "SUPER_ADMIN"], noAccessModuleCode: "LIAISON" });
  return (
    <div className="space-y-3 pb-6">
      <PageHeader
        title="Access and roles"
        description="Choose who can view, add, approve or manage Liaison records by project."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Settings", href: "/liaison/settings" }, { label: "Access and roles" }]}
      />
      <UniversalRbacConsole initialModule="LIAISON" lockModule={true} title="Liaison tracker access and roles" />
    </div>
  );
}
