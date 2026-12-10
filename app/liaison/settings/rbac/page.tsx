import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import { UniversalRbacConsole } from "@/components/rbac/UniversalRbacConsole";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison access and roles · Chandak Workspace" };

export default async function LiaisonRbacPage() {
  await requireTransactionAccess({ moduleCode: "LIAISON", anyPermissions: ["LIAISON_MANAGE", "SUPER_ADMIN"], noAccessModuleCode: "LIAISON" });
  return (
    <div className="space-y-4">
      <UniversalRbacConsole initialModule="LIAISON" lockModule={true} title="Liaison tracker access and roles" />
    </div>
  );
}
