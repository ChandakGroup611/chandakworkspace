import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { fetchTicketDashboardData } from "@/lib/actions/tickets";
import { hasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized", tickets: [] }, { status: 401 });
    }
    if (!(await hasPermission(user.id, "TICKETS_VIEW"))) {
      return NextResponse.json({ error: "Forbidden: Tickets view access required", tickets: [] }, { status: 403 });
    }
    const searchParams = request.nextUrl.searchParams;
    const filters = {
      searchQuery: searchParams.get("searchQuery") || undefined,
      status_id: searchParams.get("status_id") || undefined,
      priority_id: searchParams.get("priority_id") || undefined,
      scope_id: searchParams.get("scope_id") || undefined,
    };
    const data = await fetchTicketDashboardData(filters);
    return NextResponse.json(data);
  } catch (err: any) {
    const msg = String(err?.message || "Forbidden");
    const status = msg.includes("Unauthorized") ? 401 : msg.includes("Forbidden") ? 403 : 500;
    return NextResponse.json({ error: msg, tickets: [] }, { status });
  }
}
