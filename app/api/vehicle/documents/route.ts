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
      return NextResponse.json({ success: false, documents: [], error: "Unauthenticated" }, { status: 401 });
    }

    const superUser = await isSuperAdmin(user.id);
    if (!superUser) {
      const [hasMod, hasPerm] = await Promise.all([
        hasModuleAccess(user.id, "VEHICLE_DESK"),
        hasAnyPermission(user.id, ["VEHICLES_VIEW", "TRIPS_VIEW"]),
      ]);
      if (!hasMod || !hasPerm) {
        return NextResponse.json({ success: false, documents: [], error: "Forbidden" }, { status: 403 });
      }
    }

    const searchParams = request.nextUrl.searchParams;
    const vehicleId = searchParams.get("vehicleId");

    const access = superUser ? null : await getUserModuleAccess(user.id, "VEHICLE_DESK");
    const isVehicleScoped = !superUser && access?.scope?.type === "vehicles";
    const allowedVehicleIds = Array.isArray(access?.scope?.vehicle_ids)
      ? (access!.scope!.vehicle_ids as string[])
      : null;

    if (isVehicleScoped && (!allowedVehicleIds || allowedVehicleIds.length === 0)) {
      if (vehicleId && vehicleId !== "ALL") {
        return NextResponse.json({ success: false, documents: [], error: "Forbidden: Vehicle out of scope" }, { status: 403 });
      }
      return NextResponse.json({ success: true, documents: [], count: 0 });
    }

    if (!superUser && allowedVehicleIds && allowedVehicleIds.length > 0 && vehicleId && vehicleId !== "ALL") {
      if (!allowedVehicleIds.includes(vehicleId)) {
        return NextResponse.json({ success: false, documents: [], error: "Forbidden: Vehicle out of scope" }, { status: 403 });
      }
    }

    let query = supabaseAdmin
      .from("vehicle_documents")
      .select("id, vehicle_id, doc_type, title, file_name, file_size, uploaded_at, expiry_date, status, document_number, file_url")
      .order("uploaded_at", { ascending: false });

    if (vehicleId && vehicleId !== "ALL") {
      query = query.eq("vehicle_id", vehicleId);
    } else if (isVehicleScoped && allowedVehicleIds && allowedVehicleIds.length > 0) {
      query = query.in("vehicle_id", allowedVehicleIds);
    } else if (!superUser && allowedVehicleIds && allowedVehicleIds.length > 0) {
      query = query.in("vehicle_id", allowedVehicleIds);
    }

    const { data, error } = await query;

    if (error) {
      console.error("[api-vehicle-documents] Query error:", error);
      return NextResponse.json({ success: false, documents: [], error: error.message }, { status: 500 });
    }

    const documents = (data || []).map((d: any) => {
      const hasFile = Boolean(d.file_name && d.file_name.trim()) || Boolean(d.file_url && d.file_url.length > 5);
      return {
        ...d,
        file_url: d.file_url || "",
        has_file: hasFile,
        file_type: resolveMimeFromName(d.file_name)
      };
    });

    return NextResponse.json({
      success: true,
      documents,
      count: documents.length
    });
  } catch (err: any) {
    console.error("[api-vehicle-documents] Exception:", err);
    return NextResponse.json({ success: false, documents: [], error: err.message }, { status: 500 });
  }
}
