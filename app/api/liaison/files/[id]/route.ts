import { NextRequest, NextResponse } from "next/server";
import { getCachedUser } from "@/lib/auth/cached-user";
import { getLiaisonFileLink } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";

/** Opens (or with ?download=1, downloads) a file on a Liaison letter or document, after checking the person can see its case. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user } = await getCachedUser();
  if (!user) return NextResponse.json({ error: "Sign in to open this file." }, { status: 401 });
  const { id } = await params;
  const download = new URL(request.url).searchParams.get("download") === "1";
  const res = await getLiaisonFileLink(id, download);
  if (!res.success) return NextResponse.json({ error: res.error }, { status: /access/i.test(res.error) ? 403 : 404 });
  return NextResponse.redirect(res.data.url);
}
