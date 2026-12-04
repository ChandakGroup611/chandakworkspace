"use server";

import { createClient } from "@/utils/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { cookies } from "next/headers";
import { getScopedAuthPermissions } from "@/lib/permissions/auth-snapshot";

export async function fetchServerPermissions() {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: { user } } = await supabase.auth.getUser();
    
    if (!user) {
      return { profileData: null, secondaryRoles: [], snapshotPerms: [], isSuperAdmin: false, tickedDashboards: [], assignedModules: [] };
    }

    return await getScopedAuthPermissions(user.id);
  } catch (err) {
    console.error("[fetchServerPermissions] Unhandled Exception:", err);
    return { profileData: null, secondaryRoles: [], snapshotPerms: [], isSuperAdmin: false, tickedDashboards: [], assignedModules: [] };
  }
}

export async function fetchOnboardingMasters() {
  try {
    const [deptRes, desigRes, rolesRes] = await Promise.all([
      supabaseAdmin.from("departments").select("id, name").eq("is_active", true).order("name"),
      supabaseAdmin.from("designations").select("id, name, department_id").eq("is_active", true).order("name"),
      supabaseAdmin.from("roles").select("id, code")
    ]);
    return {
      departments: deptRes.data || [],
      designations: desigRes.data || [],
      roles: rolesRes.data || []
    };
  } catch (err) {
    console.error("[fetchOnboardingMasters] Unhandled Exception:", err);
    return { departments: [], designations: [], roles: [] };
  }
}
