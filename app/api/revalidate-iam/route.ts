import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { hasPermission } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/permissions/module-access";

async function authorizeRevalidate() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false as const, status: 401 };
  const ok = (await isSuperAdmin(user.id)) || (await hasPermission(user.id, "IAM_MANAGE")) || (await hasPermission(user.id, "USERS_MANAGE"));
  if (!ok) return { ok: false as const, status: 403 };
  return { ok: true as const };
}

export async function POST() {
  const auth = await authorizeRevalidate();
  if (!auth.ok) {
    return NextResponse.json({ success: false, error: auth.status === 401 ? "Unauthorized" : "Forbidden" }, { status: auth.status });
  }
  revalidatePath("/iam");
  revalidatePath("/iam/cockpit");
  revalidatePath("/workspaces");
  revalidatePath("/tasks");
  return NextResponse.json({ success: true, message: "Paths revalidated" });
}

export async function GET() {
  return POST();
}
