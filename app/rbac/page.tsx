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

const MODULE_PERMISSION_TO_CODE: Array<[string, string]> = [
  ["WORKSPACES_SHARE", "TASK_WORKFLOW"],
  ["FLEET_SETTINGS", "VEHICLE_DESK"],
  ["DESIGN_SETTINGS", "DESIGN_TRACKING"],
  ["DMS_SETTINGS", "DESIGN_TRACKING"],
  ["MEET_SETTINGS", "CHANDAK_MEET"],
  ["BUDGET_SETTINGS", "ORG_BUDGET"],
  ["BUDGET_PROJECT_MANAGE", "ORG_BUDGET"],
  ["AUDIT_SETTINGS", "AUDIT_LENS"],
  ["AMC_MANAGE", "AMC"],
  ["LIAISON_MANAGE", "LIAISON"],
  ["HOD_MEET_MANAGE", "HOD_MEET"],
  ["DASH_ADMIN", "DASHBOARDS"],
  ["MESSENGER_GROUP_MANAGE", "CHANDAK_MESSENGER"],
];

export default async function RbacPage({ searchParams }: RbacPageProps) {
  const { user } = await getCachedUser();
  if (!user) {
    redirect("/login?next=/rbac");
  }

  const entitlements = await getUserModuleEntitlements(user.id);
  const isPlatformIamAdmin =
    entitlements.isSuperAdmin ||
    (await hasPermission(user.id, "IAM_MANAGE")) ||
    (await hasPermission(user.id, "IAM_VIEW"));

  const permittedModules: string[] = [];
  if (!entitlements.isSuperAdmin) {
    const checks = await Promise.all(
      MODULE_PERMISSION_TO_CODE.map(async ([perm, mod]) => ({
        mod,
        ok: await hasPermission(user.id, perm),
      }))
    );
    for (const c of checks) {
      if (c.ok && !permittedModules.includes(c.mod)) permittedModules.push(c.mod);
    }
  }

  const authorized = isPlatformIamAdmin || permittedModules.length > 0;
  if (!authorized) {
    redirect("/no-access?module=IAM&reason=missing_permission");
  }

  const sp = searchParams ? await searchParams : {};
  const requestedRaw = (sp.module || permittedModules[0] || "TASK_WORKFLOW").toUpperCase();
  const requestedModule =
    entitlements.isSuperAdmin || permittedModules.includes(requestedRaw)
      ? requestedRaw
      : permittedModules[0] || "TASK_WORKFLOW";

  return (
    <div className="w-full flex-1 flex flex-col min-w-0 space-y-6">
      <UniversalRbacConsole
        initialModule={requestedModule}
        lockModule={!entitlements.isSuperAdmin && permittedModules.length <= 1}
        title="Enterprise Universal RBAC Console"
        extraTab={
          isPlatformIamAdmin
            ? {
                id: "platform-iam",
                label: "Platform Core IAM",
                content: <IAMGovernanceCockpit />,
              }
            : undefined
        }
      />
    </div>
  );
}
