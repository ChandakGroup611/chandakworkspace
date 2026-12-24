import { redirect } from "next/navigation";
import { getCachedUser } from "@/lib/auth/cached-user";
import { getUserModuleEntitlements, type ModuleCode } from "@/lib/permissions/module-access";
import { hasPermission } from "@/lib/permissions";

/**
 * Enforces authentication, module entitlement, and optional transaction/CRUD permission
 * on Server Component pages and layouts (direct URL RBAC boundary).
 */
export async function requirePageModuleAccess(
  allowedModules: ModuleCode[],
  requiredPermissions?: string[],
  noAccessModuleCode?: string
) {
  const { user } = await getCachedUser();
  if (!user) {
    redirect("/login");
  }

  const entitlements = await getUserModuleEntitlements(user.id);
  const primaryModule = noAccessModuleCode || allowedModules[0] || "WORKSPACE";

  if (!entitlements.isSuperAdmin) {
    const hasModule = allowedModules.some((m) => entitlements.assignedModules.has(m));
    if (!hasModule) {
      redirect(`/no-access?module=${encodeURIComponent(primaryModule)}`);
    }
  } else if (entitlements.assignedModules.size > 0) {
    const hasModule = allowedModules.some((m) => entitlements.assignedModules.has(m));
    if (!hasModule) {
      redirect(`/no-access?module=${encodeURIComponent(primaryModule)}`);
    }
  }

  if (requiredPermissions && requiredPermissions.length > 0 && !entitlements.isSuperAdmin) {
    const checks = await Promise.all(
      requiredPermissions.map((perm) => hasPermission(user.id, perm))
    );
    if (!checks.some(Boolean)) {
      redirect(`/no-access?module=${encodeURIComponent(primaryModule)}&reason=missing_permission`);
    }
  }

  return user;
}

/**
 * Hierarchical Sub-module / Transaction page guard:
 * Validates authentication, parent module entitlement, and sub-module/transaction permission(s).
 */
export async function requireTransactionAccess(options: {
  moduleCode: ModuleCode;
  anyPermissions?: string[];
  allPermissions?: string[];
  noAccessModuleCode?: string;
}) {
  const { moduleCode, anyPermissions, allPermissions, noAccessModuleCode } = options;
  const user = await requirePageModuleAccess(
    [moduleCode],
    anyPermissions,
    noAccessModuleCode || moduleCode
  );

  if (allPermissions && allPermissions.length > 0) {
    const entitlements = await getUserModuleEntitlements(user.id);
    if (!entitlements.isSuperAdmin) {
      const results = await Promise.all(allPermissions.map((p) => hasPermission(user.id, p)));
      if (!results.every(Boolean)) {
        redirect(`/no-access?module=${encodeURIComponent(noAccessModuleCode || moduleCode)}&reason=missing_permission`);
      }
    }
  }

  return user;
}
