import React, { Suspense } from "react";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { fetchLiveDashboardMetrics } from "@/lib/actions/dashboardMetrics";
import { PageContainer } from "@/components/layout/PageContainer";
import DashboardDetailsClient from "@/components/dashboard/DashboardDetailsClient";
import { ListPageSkeleton } from "@/components/ui/AppSkeleton";

export const metadata = {
  title: "Deliverables · Chandak Workspace",
};

export const dynamic = "force-dynamic";

export default async function WorkspaceDeliverablesPage() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/deliverables");
  }

  const { isSuperAdmin, hasModuleAccess } = await import("@/lib/permissions/module-access");
  const { hasAnyPermission } = await import("@/lib/permissions");
  const superUser = await isSuperAdmin(user.id);
  if (!superUser) {
    const [hasMod, hasPerm] = await Promise.all([
      hasModuleAccess(user.id, "TASK_WORKFLOW"),
      hasAnyPermission(user.id, ["WORKSPACES_VIEW", "TASKS_VIEW", "TICKETS_VIEW", "REQUIREMENTS_VIEW"]),
    ]);
    if (!hasMod && !hasPerm) {
      redirect("/no-access?module=TASK_WORKFLOW");
    }
  }

  const { withScopedTtlCache } = await import("@/lib/cache/scoped-ttl-cache");
  const { data: result } = await withScopedTtlCache(
    `overview:${user.id}`,
    30_000,
    () => fetchLiveDashboardMetrics()
  );

  return (
    <PageContainer className="p-4 sm:p-6">
      <Suspense fallback={<ListPageSkeleton />}>
        <DashboardDetailsClient
          initialMetrics={result.data || []}
          backHref="/"
          backLabel="Back to Workspace"
        />
      </Suspense>
    </PageContainer>
  );
}
