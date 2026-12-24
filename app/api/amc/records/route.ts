import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { hasPermission } from "@/lib/permissions";
import { can } from "@/lib/permissions/module-access";
import { supabaseAdmin } from "@/lib/supabase/service_role";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ success: false, error: "Unauthorized: Please log in." }, { status: 401 });
    }

    const isSuperAdmin = await hasPermission(user.id, "SUPER_ADMIN");
    const canView =
      isSuperAdmin ||
      (await can(user.id, "AMC", "AMC_VIEW")) ||
      (await can(user.id, "AMC", "AMC_MANAGE")) ||
      (await hasPermission(user.id, "AMC_VIEW")) ||
      (await hasPermission(user.id, "AMC_MANAGE"));

    if (!canView) {
      return NextResponse.json({ success: false, error: "Forbidden: Missing AMC_VIEW permission." }, { status: 403 });
    }

    const { getModuleScopedUsers } = await import("@/lib/permissions/module-users");
    const [recRes, venRes, deptRes, scopedUsers] = await Promise.all([
      supabaseAdmin.from("software_amc").select("*").eq("is_deleted", false).order("created_at", { ascending: false }),
      supabaseAdmin
        .from("vendor_master")
        .select("id, vendor_name:name, email:contact_email, phone, contact_person:contact_name, gst_number:tax_gstin, pan_number:tax_pan")
        .order("name"),
      supabaseAdmin.from("departments").select("id, name").eq("is_deleted", false).order("name"),
      getModuleScopedUsers("AMC", { includeSuperAdmins: true }),
    ]);

    if (recRes.error) {
      return NextResponse.json({ success: false, error: recRes.error.message }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      records: recRes.data || [],
      vendors: venRes.data || [],
      departments: deptRes.data || [],
      users: (scopedUsers || []).map((u) => ({
        id: u.id,
        full_name: u.full_name,
        email: u.email,
        role_code: u.role_code,
      })),
    });
  } catch (err: any) {
    console.error("[AMC API Records GET Error]:", err);
    return NextResponse.json({ success: false, error: err.message || "Internal server error" }, { status: 500 });
  }
}
