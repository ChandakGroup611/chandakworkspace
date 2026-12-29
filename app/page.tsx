import React from "react";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { getUserAllowedModules } from "@/lib/actions/module-switcher";
import LiveDashboardWrapper from "@/components/dashboard/LiveDashboardWrapper";
import { PageContainer } from "@/components/layout/PageContainer";

export const metadata = { title: "Home · Chandak Workspace" };

export default async function Page() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  
  const { data: { user } } = await supabase.auth.getUser();
  
  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("user_master")
    .select("department_id, designation_id, role_id, is_deleted")
    .eq("id", user.id)
    .maybeSingle();
    
  if (!profile) {
    await supabase.auth.signOut();
    redirect("/login?error=not-registered");
  }

  if (profile?.is_deleted) {
    await supabase.auth.signOut();
    redirect("/login?error=account-deleted");
  }

  if (profile) {
    // Check if standard onboarding fields are missing
    // (a missing manager is for the Super Admin to set, so it never stops anyone here)
    const isMissingOrgDetails = !profile.department_id || !profile.designation_id;
    
    // If missing and they aren't a SUPER_ADMIN (admins can sometimes skip), redirect
    if (isMissingOrgDetails) {
      // Double check they aren't SUPER_ADMIN before forcing redirect
      const { supabaseAdmin } = await import("@/lib/supabase/service_role");
      const { data: role } = await supabaseAdmin.from("roles").select("code").eq("id", profile.role_id).single();
      if (role?.code !== "SUPER_ADMIN") {
        redirect("/profile?setup=true");
      }
    }
  }

  // Strict Module Gate: verify user has entitlement for TASK_WORKFLOW
  const allowed = await getUserAllowedModules(user.id);
  const canAccessTaskWorkflow = allowed.modules.some((m) => m.code === "TASK_WORKFLOW");
  if (!canAccessTaskWorkflow) {
    const dest = (allowed.defaultModule && allowed.defaultModule.code !== "TASK_WORKFLOW" && allowed.defaultModule.route_path)
      ? allowed.defaultModule.route_path
      : (allowed.modules.find((m) => m.code !== "TASK_WORKFLOW")?.route_path || "/no-access?module=TASK_WORKFLOW");
    redirect(dest);
  }

  // Render dashboard shell immediately to allow fast route transitions without blocking on heavy SSR aggregation
  return (
    <div className="flex-1 min-h-0 min-w-0 animate-in fade-in-50 duration-500 flex flex-col">
      <React.Suspense fallback={null}>
        <LiveDashboardWrapper 
          initialMetrics={[]} 
          initialKpis={null}
          initialMeta={null}
          dbError={null} 
        />
      </React.Suspense>
    </div>
  );
}
