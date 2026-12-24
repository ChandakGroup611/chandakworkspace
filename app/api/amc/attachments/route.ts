import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { hasPermission } from "@/lib/permissions";
import { can } from "@/lib/permissions/module-access";
import { supabaseAdmin } from "@/lib/supabase/service_role";

export const dynamic = "force-dynamic";

const BUCKET = "amc-attachments";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EXT_MIME: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  txt: "text/plain",
  zip: "application/zip",
};

function resolveMime(file: File): string {
  if (file.type && file.type !== "application/octet-stream") return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  return EXT_MIME[ext] || "application/octet-stream";
}

function inferTypeFromName(name: string): string {
  const bracketMatch = name.match(/^\[HEAD_([^\]]+)\]/i);
  if (bracketMatch?.[1]) return bracketMatch[1].trim();
  const slugMatch = name.match(/^HEAD_([a-z0-9_]+)_[a-z0-9]{4,8}_/i);
  if (slugMatch?.[1]) return slugMatch[1].replace(/_/g, " ").trim();
  if (/^(?:\[TX_|TX_)/i.test(name)) return "Transaction";
  if (/purchase[\s_]*order|\bpo\b/i.test(name)) return "Purchase Order";
  if (/agreement|contract|msa|nda|dpa|sow/i.test(name)) return "Agreement";
  if (/invoice/i.test(name)) return "Invoice";
  return "Contract Document";
}

function cleanDisplayName(rawName: string): string {
  return rawName
    .replace(/^\[(?:HEAD|TX)_[^\]]+\]_[a-z0-9]+_/i, "")
    .replace(/^HEAD_[a-z0-9_]+_[a-z0-9]+_/i, "")
    .replace(/^TX_[a-z0-9]+_/i, "")
    .replace(/^\d{10,15}_/, "");
}

async function authorizeAmc(mode: "view" | "write" | "delete") {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) {
    return { ok: false as const, status: 401, error: "Unauthorized: Please log in." };
  }

  const isSuper = await hasPermission(user.id, "SUPER_ADMIN");
  if (isSuper) return { ok: true as const, userId: user.id };

  const checks =
    mode === "view"
      ? ["AMC_VIEW", "AMC_MANAGE"]
      : mode === "delete"
        ? ["AMC_DELETE", "AMC_EDIT", "AMC_UPDATE", "AMC_MANAGE"]
        : ["AMC_CREATE", "AMC_EDIT", "AMC_UPDATE", "AMC_MANAGE"];

  for (const p of checks) {
    if ((await can(user.id, "AMC", p)) || (await hasPermission(user.id, p))) {
      return { ok: true as const, userId: user.id };
    }
  }

  return { ok: false as const, status: 403, error: "Forbidden: Missing AMC permission." };
}

export async function GET(request: Request) {
  try {
    const auth = await authorizeAmc("view");
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const { searchParams } = new URL(request.url);
    const filePathParam = searchParams.get("path");
    const downloadParam = searchParams.get("download") === "1";

    // Signed URL resolver for View or Download
    if (filePathParam) {
      const cleanPath = filePathParam.replace(/^\/+/, "");
      if (cleanPath.includes("..")) {
        return NextResponse.json({ success: false, error: "Invalid file path." }, { status: 400 });
      }
      const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(
        cleanPath,
        3600,
        downloadParam ? { download: cleanDisplayName(cleanPath.split("/").pop() || "document") } : undefined
      );
      if (error || !data?.signedUrl) {
        return NextResponse.json({ success: false, error: error?.message || "File not found." }, { status: 404 });
      }
      return NextResponse.json({ success: true, url: data.signedUrl });
    }

    const amcId = searchParams.get("amcId") || "";
    if (!UUID_RE.test(amcId)) {
      return NextResponse.json({ success: false, error: "Valid amcId is required." }, { status: 400 });
    }

    const [dbRes, stRes] = await Promise.all([
      supabaseAdmin
        .from("amc_attachments")
        .select("id, amc_id, file_name, file_url, file_type, uploaded_at, uploaded_by, user_master:uploaded_by(full_name)")
        .eq("amc_id", amcId)
        .order("uploaded_at", { ascending: false }),
      supabaseAdmin.storage.from(BUCKET).list(amcId, { limit: 200 }),
    ]);

    const merged: Array<{
      id: string | null;
      name: string;
      displayName: string;
      filePath: string;
      fileType: string;
      uploadedAt: string | null;
      uploadedByName: string | null;
      viewUrl: string | null;
      downloadUrl: string | null;
    }> = [];

    const seenPaths = new Set<string>();
    const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

    for (const row of dbRes.data || []) {
      const path = String(row.file_url || "").replace(/^\/+/, "");
      if (!path) continue;
      seenPaths.add(path);
      merged.push({
        id: String(row.id),
        name: String(row.file_name || path.split("/").pop() || "Document"),
        displayName: String(row.file_name || cleanDisplayName(path.split("/").pop() || "Document")),
        filePath: path,
        fileType: String(row.file_type || inferTypeFromName(String(row.file_name || ""))),
        uploadedAt: row.uploaded_at ? String(row.uploaded_at) : null,
        uploadedByName: one(row.user_master as { full_name?: string } | null)?.full_name || null,
        viewUrl: null,
        downloadUrl: null,
      });
    }

    for (const obj of stRes.data || []) {
      if (!obj?.name || obj.name === ".emptyFolderPlaceholder") continue;
      const path = `${amcId}/${obj.name}`;
      if (seenPaths.has(path)) continue;
      seenPaths.add(path);
      merged.push({
        id: null,
        name: obj.name,
        displayName: cleanDisplayName(obj.name),
        filePath: path,
        fileType: inferTypeFromName(obj.name),
        uploadedAt: (obj as { created_at?: string }).created_at || null,
        uploadedByName: null,
        viewUrl: null,
        downloadUrl: null,
      });
    }

    // Pre-generate view and download signed URLs cleanly on the server
    if (merged.length > 0) {
      await Promise.all(
        merged.map(async (item) => {
          const [vRes, dRes] = await Promise.all([
            supabaseAdmin.storage.from(BUCKET).createSignedUrl(item.filePath, 3600),
            supabaseAdmin.storage.from(BUCKET).createSignedUrl(item.filePath, 3600, { download: item.displayName }),
          ]);
          item.viewUrl = vRes.data?.signedUrl || null;
          item.downloadUrl = dRes.data?.signedUrl || null;
        })
      );
    }

    return NextResponse.json({ success: true, attachments: merged });
  } catch (err: any) {
    console.error("[AMC Attachments GET Error]:", err);
    return NextResponse.json({ success: false, error: err.message || "Failed to load attachments." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const auth = await authorizeAmc("write");
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const formData = await request.formData();
    const amcId = String(formData.get("amcId") || "");
    const docName = String(formData.get("docName") || "Contract Document").trim().slice(0, 120) || "Contract Document";
    const skipDb = formData.get("skipDb") === "1";
    const file = formData.get("file");

    if (!UUID_RE.test(amcId)) {
      return NextResponse.json({ success: false, error: "Valid amcId is required." }, { status: 400 });
    }
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ success: false, error: "Valid file is required." }, { status: 400 });
    }

    const safeTypeSlug = docName.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "Document";
    const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const rand = Math.random().toString(36).substring(2, 8);
    const prefix = skipDb ? `TX_${rand}_` : `HEAD_${safeTypeSlug}_${rand}_`;
    const filePath = `${amcId}/${prefix}${safeFileName}`;

    const buffer = Buffer.from(await file.arrayBuffer());
    const contentType = resolveMime(file);

    const { error: uploadErr } = await supabaseAdmin.storage.from(BUCKET).upload(filePath, buffer, {
      contentType,
      upsert: false,
    });
    if (uploadErr) {
      return NextResponse.json({ success: false, error: uploadErr.message }, { status: 400 });
    }

    let insertedRow: Record<string, unknown> | null = null;
    if (!skipDb) {
      const { data: dbData, error: dbErr } = await supabaseAdmin
        .from("amc_attachments")
        .insert([
          {
            amc_id: amcId,
            file_name: file.name,
            file_url: filePath,
            file_type: docName,
            uploaded_by: auth.userId,
          },
        ])
        .select()
        .single();
      if (dbErr) {
        return NextResponse.json({ success: false, error: dbErr.message }, { status: 400 });
      }
      insertedRow = dbData;
    }

    return NextResponse.json({ success: true, filePath, row: insertedRow });
  } catch (err: any) {
    console.error("[AMC Attachments POST Error]:", err);
    return NextResponse.json({ success: false, error: err.message || "Failed to upload attachment." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await authorizeAmc("delete");
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const body = await request.json();
    const attachmentId = body?.id ? String(body.id) : null;
    const filePath = body?.filePath ? String(body.filePath).replace(/^\/+/, "") : null;

    if (!attachmentId && !filePath) {
      return NextResponse.json({ success: false, error: "Attachment id or filePath is required." }, { status: 400 });
    }
    if (filePath && filePath.includes("..")) {
      return NextResponse.json({ success: false, error: "Invalid file path." }, { status: 400 });
    }

    if (attachmentId) {
      const { data: existing } = await supabaseAdmin
        .from("amc_attachments")
        .select("id, file_url")
        .eq("id", attachmentId)
        .maybeSingle();

      await supabaseAdmin.from("amc_attachments").delete().eq("id", attachmentId);
      const targetPath = existing?.file_url || filePath;
      if (targetPath) {
        await supabaseAdmin.storage.from(BUCKET).remove([String(targetPath)]);
      }
    } else if (filePath) {
      await supabaseAdmin.from("amc_attachments").delete().eq("file_url", filePath);
      await supabaseAdmin.storage.from(BUCKET).remove([filePath]);
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error("[AMC Attachments DELETE Error]:", err);
    return NextResponse.json({ success: false, error: err.message || "Failed to delete attachment." }, { status: 500 });
  }
}
