import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { requireAudit } from "@/lib/permissions/modules/audit";

export const dynamic = "force-dynamic";

const ALLOWED_BUCKETS = new Set(["evidence-vault", "sop-originals", "audit-reports"]);

const MIME_MAP: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  zip: "application/zip",
  txt: "text/plain",
};

function resolveMimeTypeFromName(name: string, providedType?: string): string {
  if (providedType && providedType !== "application/octet-stream") return providedType;
  const ext = (name.split(".").pop() || "").toLowerCase();
  return MIME_MAP[ext] || "application/octet-stream";
}

function authorizeBucketUpload(bucket: string) {
  if (bucket === "sop-originals") {
    return requireAudit("AUDIT_SOP_MANAGE");
  }
  return requireAudit("AUDIT_EVIDENCE_UPLOAD");
}

function buildStoragePath(entityId: string, fileName: string): string {
  const safeEntity = (entityId || "general").replace(/[^a-zA-Z0-9._-]/g, "_") || "general";
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_") || "document";
  return `${safeEntity}/${Date.now()}-${safeName}`;
}

export async function GET(request: NextRequest) {
  try {
    await requireAudit("AUDIT_VIEW");
    const { searchParams } = new URL(request.url);
    const bucket = searchParams.get("bucket") || "evidence-vault";
    const filePath = searchParams.get("path") || "";
    const downloadName = searchParams.get("download") || "";

    if (!ALLOWED_BUCKETS.has(bucket) || !filePath || filePath.includes("..")) {
      return NextResponse.json({ error: "Invalid bucket or file path" }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin.storage
      .from(bucket)
      .createSignedUrl(filePath, 300, downloadName ? { download: downloadName } : undefined);

    if (error || !data?.signedUrl) {
      return NextResponse.json({ error: error?.message || "File not found" }, { status: 404 });
    }

    return NextResponse.redirect(data.signedUrl);
  } catch (err: any) {
    const status = err?.message?.includes("Unauthorized") ? 401 : err?.message?.includes("Forbidden") ? 403 : 500;
    return NextResponse.json({ error: err?.message || "Failed to generate file link" }, { status });
  }
}

export async function POST(request: NextRequest) {
  try {
    const contentType = request.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
      const body = await request.json();
      const bucket = String(body?.bucket || "evidence-vault");
      const fileName = String(body?.fileName || "").trim();
      const fileSizeBytes = Number(body?.fileSizeBytes || 0);
      const entityId = String(body?.entityId || "");

      if (!ALLOWED_BUCKETS.has(bucket) || !fileName) {
        await requireAudit("AUDIT_VIEW");
        return NextResponse.json({ error: "Valid fileName and bucket are required." }, { status: 400 });
      }

      await authorizeBucketUpload(bucket);

      const storagePath = buildStoragePath(entityId, fileName);
      const mimeType = resolveMimeTypeFromName(fileName, body?.mimeType);
      const { data, error: signedError } = await supabaseAdmin.storage
        .from(bucket)
        .createSignedUploadUrl(storagePath);

      if (signedError || !data?.signedUrl || !data?.token) {
        return NextResponse.json({ error: signedError?.message || "Could not create signed upload URL." }, { status: 500 });
      }

      const viewUrl = `/api/audit/upload?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(storagePath)}`;
      const downloadUrl = `${viewUrl}&download=${encodeURIComponent(fileName)}`;

      return NextResponse.json({
        success: true,
        mode: "signed",
        fileName,
        fileSizeBytes,
        mimeType,
        storagePath,
        signedUrl: data.signedUrl,
        token: data.token,
        viewUrl,
        downloadUrl,
      });
    }

    const formData = await request.formData();
    const file = formData.get("file");
    const bucket = String(formData.get("bucket") || "evidence-vault");
    const entityId = String(formData.get("entityId") || "");

    if (!(file instanceof File) || !ALLOWED_BUCKETS.has(bucket)) {
      await requireAudit("AUDIT_VIEW");
      return NextResponse.json({ error: "Valid file and bucket are required." }, { status: 400 });
    }

    const auth = await authorizeBucketUpload(bucket);

    const bytes = Buffer.from(await file.arrayBuffer());
    const hash = crypto.createHash("sha256").update(bytes).digest("hex");
    const storagePath = buildStoragePath(entityId, file.name);
    const mimeType = resolveMimeTypeFromName(file.name, file.type);

    const { error: uploadError } = await supabaseAdmin.storage
      .from(bucket)
      .upload(storagePath, bytes, { contentType: mimeType, upsert: true });

    if (uploadError) {
      return NextResponse.json({ error: uploadError.message }, { status: 500 });
    }

    const viewUrl = `/api/audit/upload?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(storagePath)}`;
    const downloadUrl = `${viewUrl}&download=${encodeURIComponent(file.name)}`;

    if (bucket === "evidence-vault" && entityId) {
      await supabaseAdmin
        .from("audit_evidence_vault")
        .update({
          status: "SUBMITTED",
          file_name: file.name,
          file_url: viewUrl,
          storage_path: storagePath,
          file_size_bytes: file.size,
          mime_type: mimeType,
          sha256_hash: `sha256_${hash.slice(0, 32)}`,
          uploaded_by: auth.userId,
          uploaded_by_name: auth.fullName,
          submitted_at: new Date().toISOString(),
          is_tamper_verified: true,
          updated_at: new Date().toISOString(),
        })
        .eq("id", entityId);
    }

    return NextResponse.json({
      success: true,
      fileName: file.name,
      fileSizeBytes: file.size,
      mimeType,
      storagePath,
      sha256Hash: `sha256_${hash.slice(0, 32)}`,
      viewUrl,
      downloadUrl,
    });
  } catch (err: any) {
    const status = err?.message?.includes("Unauthorized") ? 401 : err?.message?.includes("Forbidden") ? 403 : 500;
    return NextResponse.json({ error: err?.message || "Upload failed" }, { status });
  }
}
