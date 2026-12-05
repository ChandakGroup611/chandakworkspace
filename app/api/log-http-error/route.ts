import { type NextRequest, NextResponse } from "next/server";
import { logHttpError } from "@/lib/errors/http-error-logger";
import { createClient } from "@/utils/supabase/server";
import { cookies } from "next/headers";

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_PER_IP = 30;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkIpRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || entry.resetAt <= now) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_MAX_PER_IP) return false;
  entry.count += 1;
  return true;
}

export async function POST(req: NextRequest) {
  try {
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "unknown";
    if (!checkIpRateLimit(ip)) {
      return NextResponse.json({ success: false, error: "Rate limit exceeded" }, { status: 429 });
    }

    const body = await req.json().catch(() => ({}));
    const { status = 500, method = "GET", path = "/", source = "app", errorMessage, errorStack, metadata } = body;

    let userId: string | null = null;
    try {
      const cookieStore = await cookies();
      const supabase = createClient(cookieStore);
      const { data: { user } } = await supabase.auth.getUser();
      userId = user?.id || null;
    } catch {
      // Ignore session errors
    }

    const referrer = req.headers.get("referer")?.slice(0, 500) || undefined;
    const safeMetadata =
      metadata && typeof metadata === "object" && !Array.isArray(metadata)
        ? JSON.stringify(metadata).length <= 2048
          ? metadata
          : { truncated: true }
        : {};

    await logHttpError({
      status: Math.min(599, Math.max(100, Number(status) || 500)),
      method: String(method || "GET").slice(0, 16),
      path: String(path || "/").slice(0, 300),
      userId,
      referrer,
      source: ["app", "server-firewall", "storage"].includes(source) ? source : "app",
      errorMessage: errorMessage ? String(errorMessage).slice(0, 1000) : undefined,
      errorStack: errorStack ? String(errorStack).slice(0, 2000) : undefined,
      metadata: safeMetadata
    });

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message }, { status: 500 });
  }
}
