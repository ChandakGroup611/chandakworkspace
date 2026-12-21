import { NextRequest, NextResponse } from "next/server";
import { getCachedUser } from "@/lib/auth/cached-user";
import { fetchLiveDashboardMetrics } from "@/lib/actions/dashboardMetrics";
import { withScopedTtlCache } from "@/lib/cache/scoped-ttl-cache";

export const dynamic = "force-dynamic";

const OVERVIEW_TTL_MS = 30_000;

export async function GET(req: NextRequest) {
  const { user } = await getCachedUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  const bypass = req.nextUrl.searchParams.get("fresh") === "1";
  const { data: result, hit } = await withScopedTtlCache(
    `overview:${user.id}`,
    OVERVIEW_TTL_MS,
    () => fetchLiveDashboardMetrics(),
    { bypass }
  );

  if (result.error === "Unauthenticated") {
    return NextResponse.json(result, { status: 401 });
  }
  if (result.error) {
    return NextResponse.json(result, { status: 500 });
  }
  return NextResponse.json(result, {
    headers: {
      "Cache-Control": "private, max-age=15",
      "X-Cache": hit ? "HIT" : "MISS",
    },
  });
}
