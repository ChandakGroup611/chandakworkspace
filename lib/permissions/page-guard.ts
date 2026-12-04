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
