import React from "react";
import { redirect } from "next/navigation";
import { getCachedUser } from "@/lib/auth/cached-user";
import { hasPermission } from "@/lib/permissions";
import { getUserModuleEntitlements } from "@/lib/permissions/module-access";
import { UniversalRbacConsole } from "@/components/rbac/UniversalRbacConsole";
import IAMGovernanceCockpit from "@/components/iam/IAMGovernanceCockpit";

export const metadata = {
  title: "Universal RBAC Console | Chandak Workspace",
  description: "Enterprise module, sub-module, transaction, data scope, and role policy console.",
};

export const dynamic = "force-dynamic";

interface RbacPageProps {
  searchParams?: Promise<{ module?: string }>;
}

const RBAC_ADMIN_PERMS = [
  "SUPER_ADMIN",
  "USERS_MANAGE",
  "IAM_VIEW",
  "IAM_MANAGE",
  "WORKSPACES_SHARE",
  "FLEET_SETTINGS",
  "DESIGN_SETTINGS",
  "DMS_SETTINGS",
  "MEET_SETTINGS",
  "BUDGET_SETTINGS",
  "AUDIT_SETTINGS",
  "AMC_MANAGE",
  "ADMIN",
];

export default async function RbacPage({ searchParams }: RbacPageProps) {
  const { user } = await getCachedUser();
  if (!user) {
    redirect("/login?next=/rbac");
  }

  const entitlements = await getUserModuleEntitlements(user.id);
  let authorized = entitlements.isSuperAdmin;
  if (!authorized) {
    const checks = await Promise.all(RBAC_ADMIN_PERMS.map((p) => hasPermission(user.id, p)));
    authorized = checks.some(Boolean);
  }
  if (!authorized) {
    redirect("/no-access?module=IAM&reason=missing_permission");
  }

  const sp = searchParams ? await searchParams : {};
  const requestedModule = (sp.module || "TASK_WORKFLOW").toUpperCase();

  return (
    <div className="w-full flex-1 flex flex-col min-w-0 space-y-6">
      <UniversalRbacConsole
        initialModule={requestedModule}
        lockModule={false}
        title="Enterprise Universal RBAC Console"
        extraTab={{
          id: "platform-iam",
          label: "Platform Core IAM",
          content: <IAMGovernanceCockpit />,
        }}
      />
    </div>
  );
}
