import { NextResponse } from "next/server";
import { getCachedUser } from "@/lib/auth/cached-user";
import { fetchLivePortfolioData } from "@/lib/actions/portfolioMetrics";

export const dynamic = "force-dynamic";

export async function GET() {
  const { user } = await getCachedUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  const result = await fetchLivePortfolioData();
  if (result.error === "Unauthenticated") {
    return NextResponse.json(result, { status: 401 });
  }
  if (result.error) {
    return NextResponse.json(result, { status: 500 });
  }
  return NextResponse.json(result, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
