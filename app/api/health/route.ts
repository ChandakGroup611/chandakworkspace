import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";

export const dynamic = "force-dynamic";

export async function GET() {
  const startedAt = Date.now();
  try {
    if (!supabaseAdmin) {
      return NextResponse.json(
        { ok: false, status: "degraded", db: "unconfigured", timestamp: new Date().toISOString() },
        { status: 503 }
      );
    }

    const { error } = await supabaseAdmin.from("roles").select("id").limit(1);
    const latencyMs = Date.now() - startedAt;

    if (error) {
      return NextResponse.json(
        { ok: false, status: "degraded", db: "error", latencyMs, timestamp: new Date().toISOString() },
        { status: 503 }
      );
    }

    return NextResponse.json(
      { ok: true, status: "ready", db: "up", latencyMs, timestamp: new Date().toISOString() },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      { ok: false, status: "degraded", db: "unreachable", latencyMs: Date.now() - startedAt, timestamp: new Date().toISOString() },
      { status: 503 }
    );
  }
}
