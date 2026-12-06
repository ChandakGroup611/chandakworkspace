import React, { Suspense } from "react";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { fetchLiveDashboardMetrics } from "@/lib/actions/dashboardMetrics";
import { PageContainer } from "@/components/layout/PageContainer";
import DashboardDetailsClient from "@/components/dashboard/DashboardDetailsClient";
import { ListPageSkeleton } from "@/components/ui/AppSkeleton";

export const metadata = {
  title: "Dashboard Details · Chandak Workspace",
};

export const dynamic = "force-dynamic";

export default async function DashboardDetailsPage() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { isSuperAdmin, hasModuleAccess } = await import("@/lib/permissions/module-access");
  const { hasAnyPermission } = await import("@/lib/permissions");
  const superUser = await isSuperAdmin(user.id);
  if (!superUser) {
    const [hasMod, hasPerm] = await Promise.all([
      hasModuleAccess(user.id, "DASHBOARDS"),
      hasAnyPermission(user.id, ["DASH_IT_VIEW", "DASH_MKT_VIEW", "DASH_ADM_VIEW", "DASH_ENGG_VIEW", "DASH_SFDC_VIEW", "DASH_CWS_VIEW"]),
    ]);
    if (!hasMod || !hasPerm) {
      redirect("/no-access?module=DASHBOARDS");
    }
  }

  const result = await fetchLiveDashboardMetrics();

  return (
    <PageContainer strict={true} className="p-4 sm:p-6">
      <Suspense fallback={<ListPageSkeleton />}>
        <DashboardDetailsClient
          initialMetrics={result.data || []}
          backHref="/dashboards"
          backLabel="Back to Dashboards"
        />
      </Suspense>
    </PageContainer>
  );
}
