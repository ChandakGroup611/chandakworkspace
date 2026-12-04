import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { executeApprovedControlTest } from "@/lib/audit/auto-runner";

export const dynamic = "force-dynamic";

function verifyCronAuth(request: Request): boolean {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || !authHeader) return false;
  return authHeader === `Bearer ${cronSecret}`;
}

export async function GET(request: Request) {
  if (!verifyCronAuth(request)) {
    return NextResponse.json(
      { success: false, error: "Unauthorized: missing or invalid authorization header" },
      { status: 401 }
    );
  }

  const nowIso = new Date().toISOString();
  const { data: dueTests, error } = await supabaseAdmin
    .from("audit_control_tests")
    .select("id, rule_key")
    .eq("status", "APPROVED")
    .or(`next_run_at.is.null,next_run_at.lte.${nowIso}`)
    .order("next_run_at", { ascending: true, nullsFirst: true })
    .limit(20);

  if (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  const results = [];
  for (const t of dueTests || []) {
    const res = await executeApprovedControlTest(t.id, "CRON");
    results.push({ testId: t.id, ruleKey: t.rule_key, ...res });
  }

  return NextResponse.json({
    success: true,
    executedCount: results.length,
    results,
  });
}

export async function POST(request: Request) {
  return GET(request);
}
