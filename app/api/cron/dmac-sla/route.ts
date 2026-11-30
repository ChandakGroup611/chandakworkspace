import { NextResponse } from "next/server";
import { processDueDrawingCoordinationTasksAndSlaAction } from "@/lib/actions/drawing-coordination";
import { digest, escalate, isWorkingDay, todayIST } from "@/lib/dmac/sla-jobs";

/**
 * DMAC drawing review SLA job (manual trigger; the in-app scheduler runs the same jobs every 10 minutes).
 *   GET /api/cron/dmac-sla               escalate drawings past their working-day target (once per day each)
 *   GET /api/cron/dmac-sla?mode=digest   one daily summary per reviewer and designer of what waits on them
 * Called with "Authorization: Bearer $CRON_SECRET", like the other cron routes.
 */

export const dynamic = "force-dynamic";

function verifyCronAuth(request: Request): boolean {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || !authHeader) return false;
  return authHeader === `Bearer ${cronSecret}`;
}

export async function GET(request: Request) {
  if (!verifyCronAuth(request)) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const today = todayIST();
    if (!(await isWorkingDay(today))) {
      return NextResponse.json({ success: true, skipped: "Not a working day", today });
    }
    const mode = new URL(request.url).searchParams.get("mode");
    const result = mode === "digest" ? await digest(today) : await escalate(today);
    const coordination = mode === "digest" ? undefined : await processDueDrawingCoordinationTasksAndSlaAction();
    return NextResponse.json({ success: true, mode: mode || "escalate", today, ...result, coordination });
  } catch (err: any) {
    console.error("[dmac-sla] failed:", err);
    return NextResponse.json({ success: false, error: err?.message || "DMAC SLA job failed" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
