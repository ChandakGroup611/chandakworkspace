import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";
import { executeGlobalSearch } from "@/lib/repositories/search";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ results: [] }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q")?.trim() || "";
    const moduleParam = searchParams.get("module")?.trim() || "";

    if (!query || query.length < 2) {
      return NextResponse.json({ results: [] });
    }

    const activeModule = moduleParam || cookieStore.get("active_module")?.value || "TASK_WORKFLOW";
    const results = await executeGlobalSearch(user.id, query, activeModule);
    return NextResponse.json({ results });
  } catch (error: any) {
    console.error("[SearchRoute] Error executing search:", error);
    return NextResponse.json({ results: [], error: error.message }, { status: 500 });
  }
}
