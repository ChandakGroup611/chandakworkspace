import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import { UniversalRbacConsole } from "@/components/rbac/UniversalRbacConsole";

export const dynamic = "force-dynamic";
export const metadata = { title: "Leadership Action Meeting access and roles · Chandak Workspace" };

export default async function HodMeetRbacPage() {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_ACCESS_VIEW", "SUPER_ADMIN"], noAccessModuleCode: "HOD_MEET" });
  return (
    <div className="space-y-4">
      <UniversalRbacConsole initialModule="HOD_MEET" lockModule={true} title="Leadership Action Meeting access and roles" />
    </div>
  );
}
