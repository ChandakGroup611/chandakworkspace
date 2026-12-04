import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { fetchRequirements } from "@/lib/actions/requirements";
import { hasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!(await hasPermission(user.id, "REQUIREMENTS_VIEW"))) {
      return NextResponse.json({ error: "Forbidden: Requirements view access required" }, { status: 403 });
    }
    const workspaceId = request.nextUrl.searchParams.get("workspaceId");
    const data = await fetchRequirements(workspaceId);
    return NextResponse.json(data || []);
  } catch (err: any) {
    const msg = String(err?.message || "Forbidden");
    const status = msg.includes("Unauthorized") ? 401 : msg.includes("Forbidden") ? 403 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
