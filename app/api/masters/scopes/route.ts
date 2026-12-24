import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { hasAnyPermission } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/permissions/module-access";
import { fetchScopes } from "@/lib/actions/masters";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const allowed = (await isSuperAdmin(user.id)) || (await hasAnyPermission(user.id, ["MASTERS_VIEW", "WORKSPACES_VIEW", "TASKS_VIEW"]));
    if (!allowed) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const scopes = await fetchScopes();
    return NextResponse.json(scopes || []);
  } catch (err: any) {
    console.error("[api/masters/scopes] Error:", err);
    return NextResponse.json([], { status: 200 });
  }
}
