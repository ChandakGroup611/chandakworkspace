import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getCachedUser } from "@/lib/auth/cached-user";
import { getUserModuleAccess, hasModuleAccess, isSuperAdmin } from "@/lib/permissions/module-access";
import { hasAnyPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

function resolveMimeFromName(fileName?: string | null): string {
  if (!fileName) return "application/pdf";
  const ext = fileName.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "pdf": return "application/pdf";
    case "jpg":
    case "jpeg": return "image/jpeg";
    case "png": return "image/png";
    case "webp": return "image/webp";
    case "docx":
    case "doc": return "application/msword";
    case "xlsx":
    case "xls": return "application/vnd.ms-excel";
    case "csv": return "text/csv";
    default: return "application/octet-stream";
  }
}

export async function GET(request: NextRequest) {
  try {
    const { user } = await getCachedUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthenticated" }, { status: 401 });
    }

    const superUser = await isSuperAdmin(user.id);
    if (!superUser) {
      const [hasMod, hasPerm] = await Promise.all([
        hasModuleAccess(user.id, "VEHICLE_DESK"),
        hasAnyPermission(user.id, ["VEHICLES_VIEW", "TRIPS_VIEW"]),
      ]);
      if (!hasMod || !hasPerm) {
        return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
      }
    }

    const searchParams = request.nextUrl.searchParams;
    const documentId = searchParams.get("id");

    if (!documentId) {
      return NextResponse.json({ success: false, error: "Document ID is required" }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin
      .from("vehicle_documents")
      .select("id, vehicle_id, doc_type, title, file_name, file_size, uploaded_at, expiry_date, status, document_number, file_url")
      .eq("id", documentId)
      .maybeSingle();

    let docData = data;
    if (!docData) {
      // Check service_records
      const { data: srvRecords } = await supabaseAdmin
        .from("service_records")
        .select("id, vehicle_id, parts_replaced")
        .not("parts_replaced", "is", null);

      if (srvRecords) {
        for (const sr of srvRecords) {
          const atts = sr.parts_replaced?.attachments;
          if (Array.isArray(atts)) {
            const match = atts.find((a: any) => a.id === documentId || a.file_name === documentId);
            if (match) {
              docData = {
                id: match.id || documentId,
                vehicle_id: sr.vehicle_id,
                doc_type: "SERVICE_INVOICE",
                title: match.file_name || "Service Invoice",
                file_name: match.file_name || "service_document.pdf",
                file_size: match.file_size,
                uploaded_at: match.uploaded_at,
                expiry_date: null,
                status: "VALID",
                document_number: sr.parts_replaced?.invoice_number || null,
                file_url: match.file_url || ""
              };
              break;
            }
          }
        }
      }
    }

    if (!docData) {
      const [{ data: pol }, { data: puc }] = await Promise.all([
        supabaseAdmin
          .from("insurance_policies")
          .select("id, vehicle_id, insurance_category, policy_number, end_date, policy_document_url, created_at")
          .eq("id", documentId)
          .eq("is_deleted", false)
          .maybeSingle(),
        supabaseAdmin
          .from("puc_certificates")
          .select("id, vehicle_id, certificate_number, valid_upto, certificate_document_url, created_at")
          .eq("id", documentId)
          .eq("is_deleted", false)
          .maybeSingle(),
      ]);

      if (pol && pol.policy_document_url) {
        docData = {
          id: pol.id,
          vehicle_id: pol.vehicle_id,
          doc_type: pol.insurance_category === "Third Party Insurance" ? "THIRD_PARTY_INSURANCE" : "INSURANCE",
          title: `${pol.insurance_category || "Insurance"} Policy #${pol.policy_number || ""}`.trim(),
          file_name: `Policy_${pol.policy_number || pol.id}.pdf`,
          file_size: null,
          uploaded_at: pol.created_at,
          expiry_date: pol.end_date,
          status: "VALID",
          document_number: pol.policy_number,
          file_url: pol.policy_document_url,
        };
      } else if (puc && puc.certificate_document_url) {
        docData = {
          id: puc.id,
          vehicle_id: puc.vehicle_id,
          doc_type: "PUC",
          title: `PUC Certificate #${puc.certificate_number || ""}`.trim(),
          file_name: `PUC_${puc.certificate_number || puc.id}.pdf`,
          file_size: null,
          uploaded_at: puc.created_at,
          expiry_date: puc.valid_upto,
          status: "VALID",
          document_number: puc.certificate_number,
          file_url: puc.certificate_document_url,
        };
      }
    }

    if (!docData) {
      return NextResponse.json({ success: false, error: "Document not found" }, { status: 404 });
    }

    if (!superUser && docData.vehicle_id) {
      const access = await getUserModuleAccess(user.id, "VEHICLE_DESK");
      const allowedVehicleIds = Array.isArray(access?.scope?.vehicle_ids)
        ? (access!.scope!.vehicle_ids as string[])
        : null;
      if (allowedVehicleIds && allowedVehicleIds.length > 0 && !allowedVehicleIds.includes(docData.vehicle_id)) {
        return NextResponse.json({ success: false, error: "Forbidden: Vehicle out of scope" }, { status: 403 });
      }
    }

    let resolvedUrl = docData.file_url || "";
    if (resolvedUrl.startsWith("storage:")) {
      const parts = resolvedUrl.replace("storage:", "").split(":");
      const bucket = parts[0];
      const storagePath = parts.slice(1).join(":");
      const { data: signedData } = await supabaseAdmin.storage.from(bucket).createSignedUrl(storagePath, 3600);
      if (signedData?.signedUrl) {
        resolvedUrl = signedData.signedUrl;
      }
    }

    return NextResponse.json({
      success: true,
      document: {
        ...docData,
        file_url: resolvedUrl,
        has_file: Boolean(docData.file_url),
        file_type: resolveMimeFromName(docData.file_name)
      },
      file_url: resolvedUrl
    });
  } catch (err: any) {
    console.error("[api-vehicle-document-content] Exception:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
