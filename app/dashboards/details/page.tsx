import React from "react";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { fetchLiveDashboardMetrics } from "@/lib/actions/dashboardMetrics";
import { PageContainer } from "@/components/layout/PageContainer";
import DashboardDetailsClient from "@/components/dashboard/DashboardDetailsClient";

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

  const result = await fetchLiveDashboardMetrics();

  return (
    <PageContainer strict={true} className="p-4 sm:p-6">
      <DashboardDetailsClient
        initialMetrics={result.data || []}
      />
    </PageContainer>
  );
}
