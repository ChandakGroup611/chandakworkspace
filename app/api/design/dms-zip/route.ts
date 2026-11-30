import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { dmsActor, documentRightsMany, isUuid } from "@/lib/dms/access";
import { buildZip } from "@/lib/zip-store";

// Bulk download with metadata (dMACQ §18, §22): the selected documents in one ZIP, plus an
// index.xlsx listing each file with its type, version, QC status and index fields.
// Only documents the person may download are included; the others are listed as skipped.
const MAX_DOCS = 100;
const MAX_BYTES = 300 * 1024 * 1024;

export async function POST(req: Request) {
  let ids: string[] = [];
  try {
    const body = await req.json();
    ids = Array.isArray(body?.documentIds) ? body.documentIds.filter(isUuid) : [];
  } catch {
    return new NextResponse("Send the document ids as JSON.", { status: 400 });
  }
  ids = [...new Set(ids)];
  if (!ids.length) return new NextResponse("Select at least one document.", { status: 400 });
  if (ids.length > MAX_DOCS) return new NextResponse(`Select at most ${MAX_DOCS} documents per download.`, { status: 400 });

  let actor;
  try {
    actor = await dmsActor();
  } catch {
    return new NextResponse("Forbidden", { status: 403 });
  }
  const rights = await documentRightsMany(actor, ids);

  const { data: docs } = await supabaseAdmin
    .from("dms_documents")
    .select("id, title, current_version_no, approval_status, dms_doc_types ( code, name ), dms_folders!dms_documents_folder_id_fkey ( name )")
    .in("id", ids);
  const { data: versions } = await supabaseAdmin
    .from("dms_document_versions")
    .select("document_id, version_no, file_name, file_size_bytes, storage_key")
    .in("document_id", ids);
  const { data: fields } = await supabaseAdmin
    .from("dms_field_values")
    .select("document_id, text_value, number_value, date_value, dms_field_definitions ( field_key, field_label )")
    .in("document_id", ids);

  const one = (x: any) => (Array.isArray(x) ? x[0] : x);
  const fieldLabels = new Map<string, string>();
  const fieldsByDoc = new Map<string, Map<string, string>>();
  for (const f of fields || []) {
    const def = one((f as any).dms_field_definitions);
    if (!def?.field_key) continue;
    fieldLabels.set(def.field_key, def.field_label || def.field_key);
    const m = fieldsByDoc.get((f as any).document_id) || new Map<string, string>();
    m.set(def.field_key, String((f as any).text_value ?? (f as any).number_value ?? (f as any).date_value ?? ""));
    fieldsByDoc.set((f as any).document_id, m);
  }

  const entries: { name: string; data: Uint8Array }[] = [];
  const rows: any[][] = [];
  const usedNames = new Set<string>();
  let total = 0;
  for (const d of docs || []) {
    const r = rights.get(d.id);
    const type = one((d as any).dms_doc_types);
    const folder = one((d as any).dms_folders);
    const base = [d.title, type?.name || "", folder?.name || ""];
    if (!r?.view || !r?.download) {
      rows.push([...base, "", "", "", "Skipped: no download right"]);
      continue;
    }
    const verNo = r.approved_version_only || d.current_version_no;
    const v = (versions || []).find((x: any) => x.document_id === d.id && x.version_no === verNo);
    const key = String(v?.storage_key || "");
    if (!v || !key.startsWith("storage:")) {
      rows.push([...base, "", `v${verNo}`, "", "Skipped: file not found"]);
      continue;
    }
    if (total + Number(v.file_size_bytes || 0) > MAX_BYTES) {
      rows.push([...base, v.file_name, `v${verNo}`, "", "Skipped: download size limit reached"]);
      continue;
    }
    const [bucket, ...pathParts] = key.replace("storage:", "").split(":");
    const { data: blob, error } = await supabaseAdmin.storage.from(bucket).download(pathParts.join(":"));
    if (error || !blob) {
      rows.push([...base, v.file_name, `v${verNo}`, "", "Skipped: file could not be read"]);
      continue;
    }
    const data = new Uint8Array(await blob.arrayBuffer());
    total += data.length;
    let name = String(v.file_name || `${d.title}.bin`).replace(/[\\/:*?"<>|\r\n]/g, "_");
    if (usedNames.has(name.toLowerCase())) {
      const dot = name.lastIndexOf(".");
      name = dot > 0 ? `${name.slice(0, dot)} (v${verNo}-${d.id.slice(0, 6)})${name.slice(dot)}` : `${name} (${d.id.slice(0, 6)})`;
    }
    usedNames.add(name.toLowerCase());
    entries.push({ name, data });
    const fv = fieldsByDoc.get(d.id);
    rows.push([
      ...base,
      name,
      `v${verNo}`,
      r.approved_version_only ? "APPROVED" : d.approval_status,
      "Included",
      ...[...fieldLabels.keys()].map((k) => fv?.get(k) || ""),
    ]);
    void supabaseAdmin.rpc("fn_dms_audit", {
      p_actor: actor.id,
      p_action: "DOCUMENT_DOWNLOADED",
      p_entity_type: "DOCUMENT",
      p_entity_id: d.id,
      p_details: { file_name: name, bulk: true },
    });
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Index");
  const header = ws.addRow(["Title", "Document type", "Folder", "File in ZIP", "Version", "QC status", "Result", ...fieldLabels.values()]);
  header.font = { bold: true };
  rows.forEach((r) => ws.addRow(r));
  ws.columns.forEach((c) => (c.width = 24));
  const index = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  entries.unshift({ name: "index.xlsx", data: index });

  const zip = buildZip(entries);
  const stamp = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  return new NextResponse(Buffer.from(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="dms-documents-${stamp}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
