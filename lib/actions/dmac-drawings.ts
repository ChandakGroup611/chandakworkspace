"use server";

/**
 * DMAC drawing review loop (register → submit → review A–D → GFC release).
 *
 * The dmac_* tables are the single source of truth. Every write goes through a Postgres
 * function (see supabase/migrations/20261126100000_dmac_drawing_loop.sql) so each step is one
 * transaction; triggers keep the old design_drawings register in step for the other screens.
 * Actions run as the service role and check the person's Design access first.
 */

import { createHash, randomUUID } from "crypto";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getAllowedDmacProjectIds, requireDesign, safeStorageSegment } from "@/lib/permissions/design-guard";
import { notifyDrawingEvent } from "@/lib/dmac/notify";
import {
  initiateDrawingCoordinationOnApproval,
  syncTrackerOnRevisionResubmitted,
} from "@/lib/dmac/coordination-internal";
import { getDesignModuleUsers, resolveUserDesignDepartmentId } from "@/lib/dmac/design-users-internal";
import { recordDesignFieldAudit } from "@/lib/design/field-audit";
import { autoMatchDrawingToExpectedDeliverable } from "@/lib/actions/design-cockpit";
import { addDaysYYYYMMDD, todayIST } from "@/lib/utils/date-utils";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_FILE_BYTES = 28 * 1024 * 1024; // the server action body limit is 30 MB
const ALLOWED_FILE = /\.(pdf|dwg|dxf|png|jpe?g|tiff?|zip)$/i;

type ActionResult<T = undefined> = { success: true; data: T } | { success: false; error: string };

function fail(err: unknown, fallback: string): { success: false; error: string } {
  const message = (err as { message?: string })?.message || fallback;
  console.error(`[dmac-drawings] ${fallback}:`, err);
  return { success: false, error: message.replace(/^DMAC:\s*/, "") };
}

function displayName(user: { email?: string | null; user_metadata?: Record<string, unknown> }) {
  return String(user.user_metadata?.full_name || user.email || "Design user");
}

async function isSuperAdmin(userId: string) {
  const { hasPermission } = await import("@/lib/permissions");
  return hasPermission(userId, "SUPER_ADMIN");
}

// ---------- lookups (accept a DMAC uuid or the old register / masters id) ----------

async function resolveProject(ref: string) {
  if (!ref) throw new Error("Pick a project first.");
  let q = supabaseAdmin.from("dmac_projects").select("id, code, name, legacy_design_project_id").is("deleted_at", null);
  q = UUID_RE.test(ref)
    ? q.or(`id.eq.${ref},legacy_design_project_id.eq.${ref}`)
    : q.eq("legacy_design_project_id", ref);
  let { data } = await q.maybeSingle();
  if (!data) {
    // Project saved before the mirror trigger existed (or UUID legacy id): mirror it now
    const { error: syncErr } = await supabaseAdmin.rpc("fn_dmac_sync_project", { p_legacy_id: ref });
    if (syncErr) {
      throw new Error(`Project review sync failed: ${syncErr.message}`);
    }
    ({ data } = await supabaseAdmin
      .from("dmac_projects")
      .select("id, code, name, legacy_design_project_id")
      .or(`id.eq.${ref},legacy_design_project_id.eq.${ref}`)
      .is("deleted_at", null)
      .maybeSingle());
  }
  if (!data) throw new Error("This project is not in the project master yet. Sync or add it in Design Masters.");
  return data as { id: string; code: string; name: string; legacy_design_project_id: string | null };
}

async function resolveBuilding(projectId: string, ref?: string | null) {
  if (!ref) return null;
  let q = supabaseAdmin.from("dmac_buildings").select("id, code, name").eq("project_id", projectId).is("deleted_at", null);
  q = UUID_RE.test(ref) ? q.eq("id", ref) : q.eq("legacy_tower_id", ref);
  let { data } = await q.maybeSingle();
  if (!data && !UUID_RE.test(ref)) {
    await supabaseAdmin.rpc("fn_dmac_sync_tower", { p_tower_id: ref });
    ({ data } = await supabaseAdmin
      .from("dmac_buildings")
      .select("id, code, name")
      .eq("project_id", projectId)
      .eq("legacy_tower_id", ref)
      .maybeSingle());
  }
  return (data as { id: string; code: string; name: string } | null) || null;
}

async function resolveDrawing(ref: string) {
  if (!ref) throw new Error("Drawing not found.");
  let q = supabaseAdmin
    .from("dmac_drawings")
    .select("id, project_id, drawing_number, title, current_status, latest_rev_no, legacy_drawing_id, design_owner_id, created_by, dmac_projects!inner(legacy_design_project_id)")
    .is("deleted_at", null);
  q = UUID_RE.test(ref) ? q.or(`id.eq.${ref},legacy_drawing_id.eq.${ref}`) : q.eq("legacy_drawing_id", ref);
  const { data } = await q.maybeSingle();
  if (!data) throw new Error("This drawing isn't in the review register. It may have been imported without a project.");
  const project = (data as any).dmac_projects;
  return {
    ...(data as any),
    legacyProjectId: (Array.isArray(project) ? project[0] : project)?.legacy_design_project_id as string | null,
  } as {
    id: string;
    project_id: string;
    drawing_number: string;
    title: string;
    current_status: string;
    latest_rev_no: number | null;
    legacy_drawing_id: string | null;
    design_owner_id: string | null;
    created_by: string | null;
    legacyProjectId: string | null;
  };
}

/** Access is granted on the masters project id (what Design → Access stores). */
function scopeOf(project: { id: string; legacy_design_project_id?: string | null } | { legacyProjectId: string | null; project_id: string }) {
  if ("legacyProjectId" in project) return project.legacyProjectId || project.project_id;
  return project.legacy_design_project_id || project.id;
}

// ---------- files ----------

async function storeRevisionFile(file: File, projectCode: string, drawingNumber: string, role: "PRIMARY_PDF" | "CAD_DWG" | "ATTACHMENT") {
  if (!file || typeof file.arrayBuffer !== "function" || file.size === 0) throw new Error("The file is empty.");
  if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} is larger than 28 MB.`);
  if (!ALLOWED_FILE.test(file.name)) throw new Error(`${file.name}: only PDF, DWG, DXF, image or ZIP files are accepted.`);

  const buffer = Buffer.from(await file.arrayBuffer());
  const checksum = createHash("sha256").update(buffer).digest("hex");
  const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
  const path = `drawings/${safeStorageSegment(projectCode, "project")}/${safeStorageSegment(drawingNumber, "drawing")}/${Date.now()}_${checksum.slice(0, 12)}_${cleanName}`;

  const { error } = await supabaseAdmin.storage
    .from("design-drawings")
    .upload(path, buffer, { contentType: file.type || "application/octet-stream", upsert: false });
  if (error) throw new Error(`Couldn't store ${file.name}: ${error.message}`);

  return {
    fileRole: role,
    storageKey: `storage:design-drawings:${path}`,
    fileName: file.name,
    fileSizeBytes: file.size,
    checksumSha256: checksum,
    mimeType: file.type || "application/octet-stream",
    storagePath: path,
  };
}

async function filesFromForm(formData: FormData, projectCode: string, drawingNumber: string) {
  const primary = formData.get("file") as File | null;
  if (!primary || !primary.size) throw new Error("Attach the drawing sheet (PDF) for this revision.");
  const files = [await storeRevisionFile(primary, projectCode, drawingNumber, "PRIMARY_PDF")];
  const cad = formData.get("cadFile") as File | null;
  if (cad && cad.size) files.push(await storeRevisionFile(cad, projectCode, drawingNumber, "CAD_DWG"));
  return files;
}

// ---------- setup data for the upload form and the matrix ----------

export interface DmacSetup {
  project: { id: string; legacyId: string | null; code: string; name: string };
  buildings: { id: string; legacyId: string | null; code: string; name: string; floors: { id: string; code: string; name: string; floorOrder: number }[] }[];
  departments: { id: string; code: string; name: string; legacyPackageId?: string | null }[];
  subPackages?: {
    id: string;
    disciplineId: string;
    disciplineName: string;
    packageName: string;
    packageCode: string;
    subPackageName: string;
    subPackageCode: string;
    defaultConsultant?: string | null;
  }[];
  consultants?: {
    id: string;
    name: string;
    discipline: string;
    categories: string[];
    packages: string[];
    subPackages: string[];
    expertise: string[];
    activeProjects: string[];
  }[];
  projectMappings?: {
    taggedCategories: string[];
    taggedPackages: string[];
    taggedConsultants: string[];
    subProjectCategories: Record<string, string[]>;
    subProjectPackages: Record<string, string[]>;
    subProjectConsultants: Record<string, string[]>;
  };
  towers?: {
    id: string;
    towerName: string;
    subProjectCode?: string | null;
    taggedCategories: string[];
    taggedPackages: string[];
    taggedConsultants: string[];
  }[];
  reviewConfigured: boolean;
  reviewWarning?: string;
}

export async function fetchDmacSetupAction(projectRef: string): Promise<ActionResult<DmacSetup>> {
  try {
    const project = await resolveProject(projectRef);
    await requireDesign("any", [scopeOf(project)]);

    // Sync any towers configured in Design Masters (`design_towers`) into `dmac_buildings`
    if (project.legacy_design_project_id) {
      const { data: legacyTowers } = await supabaseAdmin
        .from("design_towers")
        .select("id")
        .eq("project_id", project.legacy_design_project_id);
      for (const t of legacyTowers || []) {
        if (t?.id) {
          try {
            await supabaseAdmin.rpc("fn_dmac_sync_tower", { p_tower_id: t.id });
          } catch { /* ignore */ }
        }
      }
    }

    let [
      { data: buildings, error: bErr },
      { data: departments, error: dErr },
      { data: subPackagesRows },
      { data: consultantRows },
      legacyProjectRes,
      legacyTowersRes,
    ] = await Promise.all([
      supabaseAdmin
        .from("dmac_buildings")
        .select("id, code, name, sort_order, legacy_tower_id, dmac_floors(id, code, name, floor_order, deleted_at)")
        .eq("project_id", project.id)
        .is("deleted_at", null)
        .order("sort_order")
        .order("name"),
      supabaseAdmin.from("dmac_departments").select("id, code, name, legacy_package_id").order("name"),
      supabaseAdmin
        .from("design_sub_packages")
        .select("id, discipline_id, discipline_name, package_name, package_code, sub_package_name, sub_package_code, default_consultant")
        .order("package_name"),
      supabaseAdmin
        .from("design_consultants")
        .select("id, firm_name, discipline, categories, packages, sub_packages, expertise, active_projects")
        .order("firm_name"),
      project.legacy_design_project_id
        ? supabaseAdmin
            .from("design_projects")
            .select("tagged_categories, tagged_packages, tagged_consultants, sub_project_categories, sub_project_packages, sub_project_consultants")
            .eq("id", project.legacy_design_project_id)
            .maybeSingle()
        : Promise.resolve({ data: null as any }),
      project.legacy_design_project_id
        ? supabaseAdmin
            .from("design_towers")
            .select("id, tower_name, sub_project_code, tagged_categories, tagged_packages, tagged_consultants")
            .eq("project_id", project.legacy_design_project_id)
            .order("tower_name")
        : Promise.resolve({ data: [] as any[] }),
    ]);
    if (bErr) throw bErr;
    if (dErr) throw dErr;

    // Ensure every project has at least the GEN building so ordinary uploads are never blocked
    if (!buildings || buildings.length === 0) {
      const { data: genRow } = await supabaseAdmin
        .from("dmac_buildings")
        .upsert({ project_id: project.id, code: "GEN", name: "General / site-wide", sort_order: 9999 }, { onConflict: "project_id,code" })
        .select("id, code, name, sort_order, legacy_tower_id")
        .single();
      if (genRow) {
        await supabaseAdmin
          .from("dmac_floors")
          .upsert({ building_id: genRow.id, code: "SITE", name: "Whole site", floor_order: 0 }, { onConflict: "building_id,code" });
        const { data: reloaded } = await supabaseAdmin
          .from("dmac_buildings")
          .select("id, code, name, sort_order, legacy_tower_id, dmac_floors(id, code, name, floor_order, deleted_at)")
          .eq("project_id", project.id)
          .is("deleted_at", null)
          .order("sort_order")
          .order("name");
        buildings = reloaded || [];
      }
    }

    const hasCustomBuildings = (buildings || []).some((b: any) => b.code !== "GEN");
    const reviewConfigured = hasCustomBuildings && (departments || []).length > 0;
    const reviewWarning = !hasCustomBuildings
      ? "No project-specific towers/buildings configured yet; using General / site-wide for upload."
      : undefined;

    return {
      success: true,
      data: {
        project: { id: project.id, legacyId: project.legacy_design_project_id, code: project.code, name: project.name },
        buildings: (buildings || []).map((b: any) => ({
          id: b.id,
          legacyId: b.legacy_tower_id,
          code: b.code,
          name: b.name,
          floors: (b.dmac_floors || [])
            .filter((f: any) => !f.deleted_at)
            .sort((x: any, y: any) => y.floor_order - x.floor_order)
            .map((f: any) => ({ id: f.id, code: f.code, name: f.name, floorOrder: f.floor_order })),
        })),
        departments: (departments || []).map((dep: any) => ({
          id: dep.id,
          code: dep.code,
          name: dep.name,
          legacyPackageId: dep.legacy_package_id || null,
        })),
        subPackages: (subPackagesRows || []).map((sp: any) => ({
          id: sp.id,
          disciplineId: sp.discipline_id,
          disciplineName: sp.discipline_name || "",
          packageName: sp.package_name,
          packageCode: sp.package_code,
          subPackageName: sp.sub_package_name || sp.package_name,
          subPackageCode: sp.sub_package_code || sp.package_code,
          defaultConsultant: sp.default_consultant || null,
        })),
        consultants: (consultantRows || []).map((c: any) => ({
          id: c.id,
          name: c.firm_name,
          discipline: c.discipline || "Multi-Disciplinary",
          categories: c.categories || [],
          packages: c.packages || [],
          subPackages: c.sub_packages || [],
          expertise: c.expertise || [],
          activeProjects: c.active_projects || [],
        })),
        projectMappings: legacyProjectRes?.data
          ? {
              taggedCategories: legacyProjectRes.data.tagged_categories || [],
              taggedPackages: legacyProjectRes.data.tagged_packages || [],
              taggedConsultants: legacyProjectRes.data.tagged_consultants || [],
              subProjectCategories: legacyProjectRes.data.sub_project_categories || {},
              subProjectPackages: legacyProjectRes.data.sub_project_packages || {},
              subProjectConsultants: legacyProjectRes.data.sub_project_consultants || {},
            }
          : undefined,
        towers: (legacyTowersRes?.data || []).map((t: any) => ({
          id: t.id,
          towerName: t.tower_name,
          subProjectCode: t.sub_project_code || null,
          taggedCategories: t.tagged_categories || [],
          taggedPackages: t.tagged_packages || [],
          taggedConsultants: t.tagged_consultants || [],
        })),
        reviewConfigured,
        reviewWarning,
      },
    };
  } catch (err) {
    return fail(err, "Failed to load project setup");
  }
}

/**
 * Generates and saves N floors (e.g. 1F..10F, optional GF/B1) on a project's building/tower
 * so multi-floor sheets and floor-wise task creation work out of the box.
 */
export async function defineBuildingFloorsAction(input: {
  projectRef: string;
  buildingRef: string;
  buildingName?: string;
  buildingCode?: string;
  floorCount: number;
  includeGround?: boolean;
  includeBasement?: boolean;
}): Promise<ActionResult<DmacSetup>> {
  try {
    const project = await resolveProject(input.projectRef);
    await requireDesign("drawings", [scopeOf(project)]);

    const count = Math.max(1, Math.min(120, Math.floor(Number(input.floorCount) || 0)));
    let building = await resolveBuilding(project.id, input.buildingRef);
    if (!building) {
      const code = (input.buildingCode || input.buildingName || "TWR")
        .replace(/[^a-zA-Z0-9]/g, "")
        .toUpperCase()
        .slice(0, 12) || "TWR";
      const name = (input.buildingName || code).trim();
      const { data: created, error: bErr } = await supabaseAdmin
        .from("dmac_buildings")
        .upsert(
          {
            project_id: project.id,
            code,
            name,
            legacy_tower_id: UUID_RE.test(input.buildingRef) ? null : input.buildingRef,
            sort_order: 10,
          },
          { onConflict: "project_id,code" }
        )
        .select("id, code, name")
        .single();
      if (bErr) throw bErr;
      building = created;
    }

    const floorsToUpsert: Array<{
      building_id: string;
      code: string;
      name: string;
      floor_order: number;
      deleted_at: null;
    }> = [];
    if (input.includeBasement) {
      floorsToUpsert.push({ building_id: building.id, code: "B1", name: "Basement 1", floor_order: -1, deleted_at: null });
    }
    if (input.includeGround) {
      floorsToUpsert.push({ building_id: building.id, code: "GF", name: "Ground Floor", floor_order: 0, deleted_at: null });
    }
    for (let i = 1; i <= count; i++) {
      floorsToUpsert.push({
        building_id: building.id,
        code: `${i}F`,
        name: `Floor ${i}`,
        floor_order: i,
        deleted_at: null,
      });
    }

    const { error: fErr } = await supabaseAdmin
      .from("dmac_floors")
      .upsert(floorsToUpsert, { onConflict: "building_id,code" });
    if (fErr) throw fErr;

    // Prune active excess/legacy floors (e.g. stale 3F..10F, F02, or GF when unchecked)
    // unless referenced by an active non-deleted drawing.
    const desiredCodes = new Set(floorsToUpsert.map((f) => f.code));
    const { data: activeFloors } = await supabaseAdmin
      .from("dmac_floors")
      .select("id, code")
      .eq("building_id", building.id)
      .is("deleted_at", null);

    const excessFloors = (activeFloors || []).filter((f: any) => !desiredCodes.has(f.code));
    if (excessFloors.length > 0) {
      const excessIds = excessFloors.map((f: any) => f.id);
      const { data: joinRefs } = await supabaseAdmin
        .from("dmac_drawing_floors")
        .select("floor_id, dmac_drawings!inner(id, building_id, deleted_at)")
        .in("floor_id", excessIds)
        .eq("dmac_drawings.building_id", building.id)
        .is("dmac_drawings.deleted_at", null);

      const referencedIds = new Set<string>();
      for (const r of joinRefs || []) {
        if ((r as any).floor_id) referencedIds.add((r as any).floor_id);
      }

      const prunableIds = excessIds.filter((id: string) => !referencedIds.has(id));
      if (prunableIds.length > 0) {
        const { error: pruneErr } = await supabaseAdmin
          .from("dmac_floors")
          .update({ deleted_at: new Date().toISOString() })
          .eq("building_id", building.id)
          .in("id", prunableIds);
        if (pruneErr) throw pruneErr;
      }
    }

    return await fetchDmacSetupAction(project.id);
  } catch (err) {
    return fail(err, "Failed to generate floors for building");
  }
}

// ---------- matrix ----------

export interface BuildingSectionCell {
  drawingId: string;
  drawingNumber: string;
  title: string;
  disciplineCode: string;
  departmentName: string;
  floorId: string;
  floorCode: string;
  floorName: string;
  floorOrder: number;
  currentStatus: "NOT_SUBMITTED" | "UNDER_REVIEW" | "RETURNED" | "APPROVED" | "GFC";
  currentHolder: "DESIGN" | "ENGINEERING" | "NONE";
  latestRevNo: number | null;
  displayRev: string;
  daysInCurrentState: number;
  isOverdue: boolean;
  designOwnerId?: string;
  engineeringReviewerId?: string;
}

export interface BuildingSectionMatrixResult {
  floors: { id: string; code: string; name: string; floorOrder: number }[];
  disciplines: { code: string; name: string }[];
  cells: BuildingSectionCell[];
  summary: {
    totalDrawings: number;
    underReview: number;
    underReviewOverdue: number;
    returnedForRevision: number;
    returnedOverdue: number;
    approved: number;
    gfc: number;
    notSubmitted: number;
    avgRoundsToApproval: number;
  };
}

/** Floor × discipline matrix for one building. Days are working days (Sundays and holidays excluded). */
export async function fetchBuildingSectionMatrixAction(
  projectRef: string,
  buildingRef?: string
): Promise<{ success: boolean; data?: BuildingSectionMatrixResult; error?: string }> {
  try {
    const project = await resolveProject(projectRef);
    await requireDesign("any", [scopeOf(project)]);
    const building = await resolveBuilding(project.id, buildingRef);

    let floorsQuery = supabaseAdmin
      .from("dmac_floors")
      .select("id, code, name, floor_order, dmac_buildings!inner(project_id)")
      .eq("dmac_buildings.project_id", project.id)
      .is("deleted_at", null)
      .order("floor_order", { ascending: false });
    if (building) floorsQuery = floorsQuery.eq("building_id", building.id);

    let statusQuery = supabaseAdmin.from("v_dmac_drawings_live_status").select("*").eq("project_id", project.id);
    if (building) statusQuery = statusQuery.eq("building_id", building.id);

    const [{ data: floors, error: fErr }, { data: departments, error: dErr }, { data: rows, error: sErr }] = await Promise.all([
      floorsQuery,
      supabaseAdmin.from("dmac_departments").select("code, name").order("code"),
      statusQuery,
    ]);
    if (fErr) throw fErr;
    if (dErr) throw dErr;
    if (sErr) throw sErr;

    const floorList = floors || [];
    const drawings = rows || [];
    const cells: BuildingSectionCell[] = [];
    for (const row of drawings as any[]) {
      for (const fId of (row.floor_ids as string[]) || []) {
        const floor = floorList.find((f: any) => f.id === fId);
        if (!floor) continue;
        cells.push({
          drawingId: row.drawing_id,
          drawingNumber: row.drawing_number,
          title: row.title,
          disciplineCode: row.department_code,
          departmentName: row.department_name,
          floorId: floor.id,
          floorCode: floor.code,
          floorName: floor.name,
          floorOrder: floor.floor_order,
          currentStatus: row.current_status,
          currentHolder: row.current_holder,
          latestRevNo: row.latest_rev_no,
          displayRev: row.display_rev,
          daysInCurrentState: row.days_in_current_state || 0,
          isOverdue: !!row.is_overdue,
          designOwnerId: row.design_owner_id || undefined,
          engineeringReviewerId: row.engineering_reviewer_id || undefined,
        });
      }
    }

    const by = (s: string) => drawings.filter((r: any) => r.current_status === s);
    const approvedOrGfc = drawings.filter((r: any) => r.current_status === "APPROVED" || r.current_status === "GFC");
    const avgRounds = approvedOrGfc.length
      ? Number((approvedOrGfc.reduce((acc: number, r: any) => acc + (r.latest_rev_no ?? 0) + 1, 0) / approvedOrGfc.length).toFixed(1))
      : 0;

    return {
      success: true,
      data: {
        floors: floorList.map((f: any) => ({ id: f.id, code: f.code, name: f.name, floorOrder: f.floor_order })),
        disciplines: departments || [],
        cells,
        summary: {
          totalDrawings: drawings.length,
          underReview: by("UNDER_REVIEW").length,
          underReviewOverdue: by("UNDER_REVIEW").filter((r: any) => r.is_overdue).length,
          returnedForRevision: by("RETURNED").length,
          returnedOverdue: by("RETURNED").filter((r: any) => r.is_overdue).length,
          approved: by("APPROVED").length,
          gfc: by("GFC").length,
          notSubmitted: by("NOT_SUBMITTED").length,
          avgRoundsToApproval: avgRounds,
        },
      },
    };
  } catch (err) {
    return fail(err, "Failed to fetch building section matrix");
  }
}

/** Drawings waiting longest (under review or returned), most working days first. */
export async function fetchWaitingLongestQueueAction(projectRef: string) {
  try {
    const project = await resolveProject(projectRef);
    await requireDesign("any", [scopeOf(project)]);
    const { data, error } = await supabaseAdmin
      .from("v_dmac_drawings_live_status")
      .select("*")
      .eq("project_id", project.id)
      .in("current_status", ["UNDER_REVIEW", "RETURNED"])
      .order("days_in_current_state", { ascending: false })
      .limit(15);
    if (error) throw error;
    return { success: true as const, data: data || [] };
  } catch (err) {
    return fail(err, "Failed to fetch waiting queue");
  }
}

// ---------- drawing detail ----------

export async function fetchDrawingDetailAction(drawingRef: string) {
  try {
    const d = await resolveDrawing(drawingRef);
    await requireDesign("any", [scopeOf(d)]);

    const [{ data: drawing, error: dErr }, { data: metaRow }, { data: revisions, error: rErr }] = await Promise.all([
      supabaseAdmin.from("v_dmac_drawings_live_status").select("*").eq("drawing_id", d.id).single(),
      supabaseAdmin
        .from("dmac_drawings")
        .select(`
          consultant_name, sub_package, reference_number, drawing_date, drawing_type, created_at,
          dmac_projects ( code, name ),
          dmac_buildings ( code, name )
        `)
        .eq("id", d.id)
        .maybeSingle(),
      supabaseAdmin
        .from("dmac_drawing_revisions")
        .select(`id, rev_no, submitted_by, submitted_by_name, submitted_at, change_summary, is_superseded, is_gfc,
          gfc_released_at, qr_code_token, imported_from_legacy,
          dmac_revision_files (id, file_role, file_name, file_size_bytes, mime_type, checksum_sha256, converted_view_path),
          dmac_review_steps (id, step_order, reviewer_id, role_type, decision_code, remarks, decided_at)`)
        .eq("drawing_id", d.id)
        .order("rev_no", { ascending: true }),
    ]);
    if (dErr) throw dErr;
    if (rErr) throw rErr;

    const floorIds: string[] = Array.isArray((drawing as any)?.floor_ids) ? (drawing as any).floor_ids : [];
    const personIds = [drawing?.design_owner_id, drawing?.engineering_reviewer_id].filter((x): x is string => Boolean(x));

    const [floorsRes, peopleRes] = await Promise.all([
      floorIds.length > 0
        ? supabaseAdmin.from("dmac_floors").select("id, code, name, floor_order").in("id", floorIds).order("floor_order", { ascending: true })
        : Promise.resolve({ data: [] as any[] }),
      personIds.length > 0
        ? supabaseAdmin.from("user_master").select("id, full_name, email").in("id", personIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    const peopleMap = new Map((peopleRes.data || []).map((p: any) => [p.id, p.full_name || p.email || ""]));
    const projObj = Array.isArray((metaRow as any)?.dmac_projects) ? (metaRow as any).dmac_projects[0] : (metaRow as any)?.dmac_projects;
    const bldObj = Array.isArray((metaRow as any)?.dmac_buildings) ? (metaRow as any).dmac_buildings[0] : (metaRow as any)?.dmac_buildings;

    const enrichedDrawing = {
      ...drawing,
      consultant_name: (metaRow as any)?.consultant_name || null,
      sub_package: (metaRow as any)?.sub_package || null,
      reference_number: (metaRow as any)?.reference_number || null,
      drawing_date: (metaRow as any)?.drawing_date || null,
      drawing_type: (metaRow as any)?.drawing_type || null,
      created_at: (metaRow as any)?.created_at || null,
      project_code: projObj?.code || null,
      project_name: projObj?.name || null,
      building_code: bldObj?.code || null,
      building_name: bldObj?.name || null,
      floors: floorsRes.data || [],
      design_owner_name: drawing?.design_owner_id ? peopleMap.get(drawing.design_owner_id) || null : null,
      reviewer_name: drawing?.engineering_reviewer_id ? peopleMap.get(drawing.engineering_reviewer_id) || null : null,
    };

    const revisionIds = (revisions || []).map((r: any) => r.id);
    const [commentsRes, trackerRes, deptsRes, teamCandidates] = await Promise.all([
      revisionIds.length
        ? supabaseAdmin
            .from("dmac_drawing_comments")
            .select(`id, revision_id, comment_number, category, severity, comment_text, markup_geometry, status,
              resolved_in_revision_id, created_by, author_email, author_role, created_at,
              dmac_comment_threads (id, author_id, author_role, author_email, message, revision_id, created_at)`)
            .in("revision_id", revisionIds)
            .order("comment_number", { ascending: true })
        : Promise.resolve({ data: [] as any[], error: null }),
      supabaseAdmin
        .from("drawing_coordination_tracker")
        .select("*")
        .eq("drawing_id", d.id)
        .eq("is_deleted", false)
        .maybeSingle(),
      supabaseAdmin
        .from("design_departments")
        .select("id, code, name")
        .eq("is_deleted", false)
        .eq("is_active", true)
        .order("sort_order")
        .order("name"),
      getDesignModuleUsers({ includeInactive: false, projectId: scopeOf(d) }),
    ]);
    if (commentsRes.error) throw commentsRes.error;
    const comments = commentsRes.data || [];

    // The storage key never leaves the server; files open through /api/proxy-attachment/<file id>
    return {
      success: true as const,
      data: {
        drawing: enrichedDrawing,
        revisions: revisions || [],
        comments,
        tracker: trackerRes.data || null,
        departments: (deptsRes.data || []).map((dp: any) => ({ id: dp.id, code: dp.code || "", name: dp.name })),
        teamCandidates: teamCandidates.map((u) => ({
          id: u.id,
          fullName: u.fullName || u.email,
          email: u.email,
          designDepartmentId: u.designDepartmentId || null,
          designDepartmentName: u.designDepartmentName || null,
          coreDepartmentName: u.coreDepartmentName || null,
          displayDepartmentName: u.displayDepartmentName || u.designDepartmentName || u.coreDepartmentName || "Unassigned",
        })),
      },
    };
  } catch (err) {
    return fail(err, "Failed to fetch drawing details");
  }
}

// ---------- register + first submission ----------

/**
 * New drawing: stores the file(s), registers the drawing (auto-numbered when no number is given)
 * and submits R0 for review.
 * Form fields: projectId, buildingId, departmentId, floorIds (JSON array), primaryFloorId, title,
 * drawingNumber, plannedSubmissionDate, plannedApprovalDate, consultantName, subPackage,
 * changeSummary, file (primary sheet), cadFile (optional).
 */
export async function submitNewDrawingAction(formData: FormData): Promise<
  ActionResult<{ drawingId: string; drawingRef: string; drawingNumber: string; revision: string; submitted: boolean; taskId?: string; trackerId?: string; submitError?: string }>
> {
  try {
    const project = await resolveProject(String(formData.get("projectId") || ""));
    const user = await requireDesign("drawings", [scopeOf(project)]);

    const building =
      (await resolveBuilding(project.id, String(formData.get("buildingId") || ""))) ||
      (await resolveBuilding(project.id, undefined));
    let buildingId = building?.id;
    if (!buildingId) {
      const { data: gen } = await supabaseAdmin
        .from("dmac_buildings").select("id").eq("project_id", project.id).eq("code", "GEN").maybeSingle();
      buildingId = gen?.id;
    }
    if (!buildingId) throw new Error("Pick the building (tower) for this drawing.");

    const departmentId = String(formData.get("departmentId") || "");
    if (!UUID_RE.test(departmentId)) throw new Error("Pick the discipline for this drawing.");

    let floorIds: string[] = [];
    try {
      floorIds = JSON.parse(String(formData.get("floorIds") || "[]")).filter((x: unknown) => typeof x === "string" && UUID_RE.test(x));
    } catch {
      floorIds = [];
    }
    const primaryFloorId = String(formData.get("primaryFloorId") || "") || floorIds[0] || null;
    const dateOrNull = (k: string) => {
      const v = String(formData.get(k) || "");
      return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
    };

    // Make sure the file is acceptable before anything is written
    const primary = formData.get("file") as File | null;
    if (!primary || !primary.size) throw new Error("Attach the drawing sheet (PDF) for R0.");
    if (primary.size > MAX_FILE_BYTES) throw new Error(`${primary.name} is larger than 28 MB.`);
    if (!ALLOWED_FILE.test(primary.name)) throw new Error(`${primary.name}: only PDF, DWG, DXF, image or ZIP files are accepted.`);

    const referenceNumberRaw = String(formData.get("referenceNumber") || "").trim();
    if (referenceNumberRaw.length > 100) throw new Error("Reference number cannot exceed 100 characters.");
    if (referenceNumberRaw && !/^[a-zA-Z0-9\-_/. ]+$/.test(referenceNumberRaw)) {
      throw new Error("Reference number can only contain letters, numbers, spaces, and - _ / .");
    }

    const drawingTypeRaw = String(formData.get("drawingType") || "").trim().slice(0, 80) || null;
    const drawingDate = dateOrNull("drawingDate");

    // Drawing number is always server-generated atomically on create
    const { data: drawingId, error: regErr } = await supabaseAdmin.rpc("fn_dmac_register_drawing", {
      p_actor: user.id,
      p_actor_email: user.email || null,
      p_project_id: project.id,
      p_building_id: buildingId,
      p_department_id: departmentId,
      p_title: String(formData.get("title") || ""),
      p_drawing_number: null,
      p_floor_ids: floorIds,
      p_primary_floor_id: primaryFloorId && UUID_RE.test(primaryFloorId) ? primaryFloorId : null,
      p_planned_submission: dateOrNull("plannedSubmissionDate"),
      p_planned_approval: dateOrNull("plannedApprovalDate"),
      p_design_owner: user.id,
      p_reviewer: null,
      p_consultant_name: String(formData.get("consultantName") || "") || null,
      p_sub_package: String(formData.get("subPackage") || "") || null,
      p_reference_number: referenceNumberRaw || null,
      p_drawing_date: drawingDate,
      p_drawing_type: drawingTypeRaw,
    });
    if (regErr) throw regErr;

    const { data: created } = await supabaseAdmin
      .from("dmac_drawings").select("drawing_number").eq("id", drawingId as string).single();
    const drawingNumber = created?.drawing_number as string;

    // Upload files and submit R0; clean up any uploaded storage files if DB revision fails
    let uploadedPaths: string[] = [];
    try {
      const files = await filesFromForm(formData, project.code, drawingNumber);
      uploadedPaths = files.map((f) => f.storagePath).filter(Boolean);
      const { data: rev, error: subErr } = await supabaseAdmin.rpc("fn_dmac_submit_revision", {
        p_actor: user.id,
        p_actor_email: user.email || null,
        p_actor_name: displayName(user),
        p_drawing_id: drawingId as string,
        p_files: files,
        p_responses: [],
        p_change_summary: String(formData.get("changeSummary") || "") || "First issue",
      });
      if (subErr) throw subErr;
      const primaryUploadedName = files.find((f) => f.fileRole === "PRIMARY_PDF")?.fileName || files[0]?.fileName || "Drawing sheet";
      const summaryText = String(formData.get("changeSummary") || "").trim() || "First issue";
      await recordDesignFieldAudit([
        {
          drawingId: drawingId as string,
          drawingNumber,
          revisionNo: 0,
          entityType: "REVISION",
          action: "REVISION_UPLOADED",
          fieldName: "latest_rev_no",
          fieldLabel: "Sheet Uploaded",
          oldValue: null,
          newValue: "R0",
          oldDisplay: "New drawing",
          newDisplay: `R0 · ${primaryUploadedName}`,
          reason: summaryText,
          actorId: user.id,
          actorEmail: user.email || null,
          actorDepartmentId: await resolveUserDesignDepartmentId(user.id),
        },
      ]).catch(() => {});

      await autoMatchDrawingToExpectedDeliverable({
        drawingId: drawingId as string,
        projectId: project.id,
        departmentId,
        referenceNumber: referenceNumberRaw || null,
      }).catch(() => {});

      await notifyDrawingEvent("Drawing Submitted", drawingId as string, user.id, { revision: (rev as any)?.revision || "R0" });
      return {
        success: true,
        data: {
          drawingId: drawingId as string,
          drawingRef: drawingId as string,
          drawingNumber,
          revision: (rev as any)?.revision || "R0",
          submitted: true,
        },
      };
    } catch (subErr: any) {
      if (uploadedPaths.length > 0) {
        await supabaseAdmin.storage.from("design-drawings").remove(uploadedPaths).catch(() => {});
      }
      return {
        success: true,
        data: {
          drawingId: drawingId as string,
          drawingRef: drawingId as string,
          drawingNumber,
          revision: "–",
          submitted: false,
          submitError: String(subErr?.message || "The file couldn't be submitted").replace(/^DMAC:\s*/, ""),
        },
      };
    }
  } catch (err) {
    return fail(err, "Failed to register drawing");
  }
}

// ---------- resubmission ----------

/**
 * Next revision of an existing drawing. Every open comment on the current revision needs a response.
 * Form fields: drawingId, responses (JSON [{commentId, message}]), changeSummary, file, cadFile.
 */
export async function submitDrawingRevisionAction(formData: FormData): Promise<ActionResult<{ revisionId: string; revision: string }>> {
  try {
    const d = await resolveDrawing(String(formData.get("drawingId") || ""));
    const user = await requireDesign("drawings", [scopeOf(d)]);
    const { data: activeTracker } = await supabaseAdmin
      .from("drawing_coordination_tracker")
      .select("id, coordination_status_code")
      .eq("drawing_id", d.id)
      .eq("is_deleted", false)
      .maybeSingle();
    const canReviseOnTracker =
      activeTracker &&
      ["RETURNED_FOR_REVISION", "QUERY_RAISED", "DRAWING_RECEIVED", "DESIGN_RECEIVED", "UNDER_REVIEW", "REVISION_IN_PROGRESS", "AWAITING_RE_RECEIPT", "AWAITING_FINAL_ACCEPTANCE", "AWAITING_DRAWING_RECEIPT", "PENDING_UPLOAD"].includes(
        activeTracker.coordination_status_code
      );
    if (d.current_status === "UNDER_REVIEW" && !canReviseOnTracker) {
      throw new Error(`R${d.latest_rev_no} is still under initial approval review.`);
    }

    let responses: { commentId: string; message: string }[] = [];
    try {
      responses = JSON.parse(String(formData.get("responses") || "[]"))
        .filter((r: any) => r && UUID_RE.test(String(r.commentId)) && String(r.message || "").trim())
        .map((r: any) => ({ commentId: String(r.commentId), message: String(r.message).trim().slice(0, 4000) }));
    } catch {
      responses = [];
    }

    // Check the comment gate before uploading anything
    const { data: current } = await supabaseAdmin
      .from("dmac_drawing_revisions").select("id, rev_no").eq("drawing_id", d.id).eq("is_superseded", false).maybeSingle();
    if (current) {
      const { data: open } = await supabaseAdmin
        .from("dmac_drawing_comments").select("id, comment_number").eq("revision_id", current.id).eq("status", "OPEN");
      const answered = new Set(responses.map((r) => r.commentId));
      const missing = (open || []).filter((c: any) => !answered.has(c.id));
      if (missing.length) {
        throw new Error(
          `Answer every open comment on R${current.rev_no} first (missing: #${missing.map((c: any) => c.comment_number).join(", #")}).`
        );
      }
    }

    const { data: proj } = await supabaseAdmin.from("dmac_projects").select("code").eq("id", d.project_id).single();
    const files = await filesFromForm(formData, proj?.code || "project", d.drawing_number);

    const { data, error } = await supabaseAdmin.rpc("fn_dmac_submit_revision", {
      p_actor: user.id,
      p_actor_email: user.email || null,
      p_actor_name: displayName(user),
      p_drawing_id: d.id,
      p_files: files,
      p_responses: responses,
      p_change_summary: String(formData.get("changeSummary") || "") || null,
    });
    if (error) throw error;
    // The database returns revNo, not a revision label
    const revNo = Number((data as any)?.revNo ?? (d.latest_rev_no ?? -1) + 1);
    const revision = `R${revNo}`;
    const changeSummaryText = String(formData.get("changeSummary") || "").trim() || null;
    await syncTrackerOnRevisionResubmitted({
      drawingId: d.id,
      revNo,
      actorId: user.id,
      actorEmail: user.email || null,
      changeSummary: changeSummaryText,
    }).catch((e) => console.error("[dmac] coordination tracker not updated on resubmit:", e?.message || e));

    await notifyDrawingEvent("Drawing Submitted", d.id, user.id, { revision }).catch(() => {});
    return { success: true, data: { revisionId: (data as any).revisionId, revision } };
  } catch (err) {
    return fail(err, "Failed to submit revision");
  }
}

export interface PendingScheduledDrawingItem {
  drawingId: string;
  drawingNumber: string;
  title: string;
  buildingId: string;
  departmentId: string;
  primaryFloorId: string | null;
  floorCode: string;
  plannedSubmission: string | null;
  activeTaskId: string | null;
}

/**
 * Lists auto-scheduled (`NOT_SUBMITTED`) placeholder drawings for a project (optionally filtered
 * by building and discipline) so users can upload Floor 2..N designs directly from Drawing Register.
 */
export async function fetchPendingScheduledDrawingsAction(params: {
  projectRef: string;
  buildingId?: string;
  departmentId?: string;
}): Promise<ActionResult<PendingScheduledDrawingItem[]>> {
  try {
    const project = await resolveProject(params.projectRef);
    await requireDesign("any", [scopeOf(project)]);

    let q = supabaseAdmin
      .from("dmac_drawings")
      .select("id, drawing_number, title, building_id, department_id, planned_submission_date, dmac_drawing_floors(floor_id, is_primary, dmac_floors(id, code))")
      .eq("project_id", project.id)
      .eq("current_status", "NOT_SUBMITTED")
      .is("deleted_at", null)
      .order("planned_submission_date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true });

    if (params.buildingId && UUID_RE.test(params.buildingId)) {
      q = q.eq("building_id", params.buildingId);
    }
    if (params.departmentId && UUID_RE.test(params.departmentId)) {
      q = q.eq("department_id", params.departmentId);
    }

    const { data: rows, error } = await q.limit(100);
    if (error) throw error;

    const drawingIds = (rows || []).map((r: any) => r.id);
    const trackerMap = new Map<string, string | null>();
    if (drawingIds.length > 0) {
      const { data: trackers } = await supabaseAdmin
        .from("drawing_coordination_tracker")
        .select("drawing_id, active_task_id")
        .in("drawing_id", drawingIds);
      for (const tr of trackers || []) {
        trackerMap.set(tr.drawing_id, tr.active_task_id || null);
      }
    }

    const result: PendingScheduledDrawingItem[] = (rows || []).map((r: any) => {
      const joinRows = Array.isArray(r.dmac_drawing_floors) ? r.dmac_drawing_floors : [];
      const primaryJoin = joinRows.find((jf: any) => jf.is_primary) || joinRows[0];
      const flObj = primaryJoin?.dmac_floors
        ? Array.isArray(primaryJoin.dmac_floors)
          ? primaryJoin.dmac_floors[0]
          : primaryJoin.dmac_floors
        : null;
      return {
        drawingId: r.id,
        drawingNumber: r.drawing_number,
        title: r.title,
        buildingId: r.building_id,
        departmentId: r.department_id,
        primaryFloorId: primaryJoin?.floor_id || flObj?.id || null,
        floorCode: flObj?.code || "—",
        plannedSubmission: r.planned_submission_date || null,
        activeTaskId: trackerMap.get(r.id) ?? null,
      };
    });

    return { success: true, data: result };
  } catch (err) {
    return fail(err, "Failed to load pending scheduled drawings");
  }
}

function addMonthsIsoDate(yyyyMmDd: string, monthsToAdd: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(yyyyMmDd);
  if (!m) {
    const d = new Date();
    d.setMonth(d.getMonth() + monthsToAdd);
    return d.toISOString().split("T")[0];
  }
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10) - 1 + monthsToAdd;
  const day = parseInt(m[3], 10);
  const target = new Date(Date.UTC(year, month, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().split("T")[0];
}

/**
 * Auto-creates monthly recurring approval schedule entries (`NOT_SUBMITTED`, Drawing Missing)
 * anchored to `baseSubmissionDate`. Design Tasks are NOT created until a drawing is uploaded & approved.
 */
export async function scheduleRecurringFloorDrawingsAction(params: {
  projectId: string;
  buildingId: string;
  departmentId: string;
  title: string;
  baseSubmissionDate: string;
  baseApprovalDate?: string | null;
  subPackage?: string | null;
  drawingType?: string | null;
  consultantName?: string | null;
  referenceNumber?: string | null;
  scheduleBatchKey?: string | null;
  floors: Array<{ id: string; code: string; monthOffset?: number }>;
}): Promise<ActionResult<{ createdCount: number; items: Array<{ floorCode: string; drawingNumber: string; drawingId: string; scheduledDate: string; taskId?: string }> }>> {
  try {
    const project = await resolveProject(params.projectId);
    const user = await requireDesign("drawings", [scopeOf(project)]);
    const building = await resolveBuilding(project.id, params.buildingId);
    if (!building) throw new Error("Building/tower not found.");
    if (!UUID_RE.test(params.departmentId)) throw new Error("Invalid discipline.");
    if (!Array.isArray(params.floors) || params.floors.length === 0) {
      throw new Error("Select at least one floor to create a monthly schedule.");
    }

    const floorPayload = params.floors.map((fl, idx) => {
      const monthOffset = typeof fl.monthOffset === "number" ? fl.monthOffset : idx + 1;
      const scheduledSub = addMonthsIsoDate(params.baseSubmissionDate, monthOffset);
      const scheduledApp = params.baseApprovalDate
        ? addMonthsIsoDate(params.baseApprovalDate, monthOffset)
        : addDaysYYYYMMDD(scheduledSub, 7);
      return {
        id: fl.id,
        code: fl.code,
        scheduledSubmission: scheduledSub,
        plannedApproval: scheduledApp,
      };
    });

    const batchKey = params.scheduleBatchKey || randomUUID();
    const payload = {
      title: params.title.trim(),
      consultantName: params.consultantName || null,
      subPackage: params.subPackage || null,
      referenceNumber: params.referenceNumber || null,
      drawingType: params.drawingType || null,
      floors: floorPayload,
    };

    const { data: result, error } = await supabaseAdmin.rpc("fn_dmac_schedule_recurring_drawings", {
      p_actor: user.id,
      p_actor_email: user.email || null,
      p_batch_key: batchKey,
      p_project_id: project.id,
      p_building_id: building.id,
      p_department_id: params.departmentId,
      p_payload: payload,
    });
    if (error) throw error;

    const scheduled = result as {
      createdCount?: number;
      idempotent?: boolean;
      items?: Array<{ floorCode: string; drawingNumber: string; drawingId: string; scheduledDate: string }>;
    };
    const items = (scheduled.items || []).map((item) => ({
      floorCode: item.floorCode,
      drawingNumber: item.drawingNumber,
      drawingId: item.drawingId,
      scheduledDate: item.scheduledDate,
    }));

    if (!scheduled.idempotent) {
      for (const item of items) {
        await recordDesignFieldAudit([
          {
            drawingId: item.drawingId,
            drawingNumber: item.drawingNumber,
            revisionNo: 0,
            entityType: "APPROVAL",
            action: "MONTHLY_APPROVAL_SCHEDULED",
            fieldName: "planned_submission_date",
            fieldLabel: "Scheduled Approval Track Date",
            oldValue: null,
            newValue: item.scheduledDate,
            oldDisplay: "Not scheduled",
            newDisplay: `Scheduled for ${item.scheduledDate} (Drawing Missing until uploaded)`,
            actorId: user.id,
            actorEmail: user.email || null,
          },
        ]).catch(() => {});
      }
    }

    return { success: true, data: { createdCount: Number(scheduled.createdCount || items.length), items } };
  } catch (err) {
    return fail(err, "Failed to schedule recurring floor drawings");
  }
}

// ---------- review and release ----------

export type ReviewCode = "A" | "B" | "C" | "D";

/** Record the review decision on the current revision. B, C and D need remarks; C and D need at least one comment. */
export async function reviewDrawingRevisionAction(params: {
  drawingId: string;
  revisionId?: string;
  decisionCode: ReviewCode;
  remarks: string;
  senderDepartmentId?: string | null;
  senderTeamIds?: string[];
  receivingDepartmentId?: string | null;
  receiverTeamIds?: string[];
  receiverLeadUserId?: string | null;
  transferScopeNote?: string | null;
  reapprovalRequiredOnRevision?: boolean;
  comments?: {
    category?: "DESIGN" | "COORDINATION" | "COMPLIANCE" | "DRAFTING";
    severity?: "LOW" | "MEDIUM" | "HIGH" | "BLOCKER";
    commentText: string;
    markupGeometry?: unknown;
  }[];
}): Promise<ActionResult<{
  status: string;
  holder: string;
  openComments: number;
  pendingSteps?: number;
  nextStage?: number;
  taskSyncStatus?: "SYNCED" | "FAILED";
  taskId?: string;
  taskSyncError?: string;
}>> {
  try {
    const d = await resolveDrawing(params.drawingId);

    let revisionId = params.revisionId && UUID_RE.test(params.revisionId) ? params.revisionId : null;
    if (!revisionId) {
      const { data: cur } = await supabaseAdmin
        .from("dmac_drawing_revisions").select("id").eq("drawing_id", d.id).eq("is_superseded", false).maybeSingle();
      revisionId = cur?.id || null;
    }
    if (!revisionId) throw new Error("Drawing is Missing — attach a drawing sheet before approving or reviewing.");

    if (params.decisionCode === "A" || params.decisionCode === "B") {
      if (
        (params.senderTeamIds || []).some((id) => !UUID_RE.test(id)) ||
        (params.receiverTeamIds || []).some((id) => !UUID_RE.test(id)) ||
        (params.receiverLeadUserId && !UUID_RE.test(params.receiverLeadUserId))
      ) {
        throw new Error("Choose valid people for the handover teams.");
      }
      const { count: fileCount } = await supabaseAdmin
        .from("dmac_revision_files")
        .select("id", { count: "exact", head: true })
        .eq("revision_id", revisionId);
      if (!fileCount || fileCount === 0) {
        throw new Error("Drawing is Missing — attach a drawing sheet before approving.");
      }

      const senderSet = new Set((params.senderTeamIds || []).filter((id) => UUID_RE.test(id)));
      const overlap = (params.receiverTeamIds || []).filter((id) => UUID_RE.test(id) && senderSet.has(id));
      if (overlap.length > 0) {
        throw new Error("A user cannot be in both Sender team and Receiver team on the same handover.");
      }

      const submittedTeamIds = [
        ...(params.senderTeamIds || []),
        ...(params.receiverTeamIds || []),
        params.receiverLeadUserId,
      ].filter((id): id is string => Boolean(id));
      if (submittedTeamIds.some((id) => !UUID_RE.test(id))) {
        throw new Error("Choose valid people for the handover teams.");
      }
    }

    // Reviewers named in the project's approval chain (or their delegates) may decide their
    // stage without the general GFC-approval right. Everyone else needs it.
    let user;
    try {
      user = await requireDesign("gfc", [scopeOf(d)]);
    } catch (gfcErr) {
      user = await requireDesign("any", [scopeOf(d)]);
      await supabaseAdmin.rpc("fn_dmac_open_chain_steps", { p_revision: revisionId });
      const { data: isReviewer } = await supabaseAdmin.rpc("fn_dmac_is_current_reviewer", {
        p_revision: revisionId,
        p_user: user.id,
      });
      if (!isReviewer) throw gfcErr;
    }

    if (params.decisionCode === "A" || params.decisionCode === "B") {
      const { data: existingTracker, error: existingTrackerError } = await supabaseAdmin
        .from("drawing_coordination_tracker")
        .select("sender_team_ids, receiver_team_ids, current_responsible_user_id")
        .eq("drawing_id", d.id)
        .eq("is_deleted", false)
        .maybeSingle();
      if (existingTrackerError) throw existingTrackerError;
      const existingSenderIds: string[] = Array.isArray(existingTracker?.sender_team_ids) ? existingTracker.sender_team_ids : [];
      const existingReceiverIds: string[] = Array.isArray(existingTracker?.receiver_team_ids) ? existingTracker.receiver_team_ids : [];
      const senderIds =
        params.senderTeamIds !== undefined
          ? params.senderTeamIds
          : existingSenderIds.length
            ? existingSenderIds
            : [d.design_owner_id || d.created_by || user.id];
      const receiverIds = params.receiverTeamIds !== undefined ? params.receiverTeamIds : existingReceiverIds;
      const receiverLeadId = params.receiverLeadUserId || existingTracker?.current_responsible_user_id || receiverIds[0] || null;
      const { assertUsersHaveModuleAccess } = await import("@/lib/permissions/module-users");
      const [senderCheck, receiverCheck] = await Promise.all([
        assertUsersHaveModuleAccess("DESIGN_TRACKING", senderIds, {
          entityScope: { projectId: scopeOf(d) },
          existingAllowedIds: existingSenderIds,
          label: "Sender team member(s)",
        }),
        assertUsersHaveModuleAccess("DESIGN_TRACKING", [...receiverIds, receiverLeadId], {
          entityScope: { projectId: scopeOf(d) },
          existingAllowedIds: [...existingReceiverIds, existingTracker?.current_responsible_user_id],
          label: "Receiver team member(s)",
        }),
      ]);
      if (!senderCheck.ok) throw new Error(senderCheck.error);
      if (!receiverCheck.ok) throw new Error(receiverCheck.error);
    }

    const { data, error } = await supabaseAdmin.rpc("fn_dmac_record_review", {
      p_actor: user.id,
      p_actor_email: user.email || null,
      p_revision_id: revisionId,
      p_code: params.decisionCode,
      p_remarks: params.remarks || "",
      p_comments: (params.comments || []).map((c) => ({
        category: c.category || "DESIGN",
        severity: c.severity || "MEDIUM",
        text: String(c.commentText || "").slice(0, 4000),
        markupGeometry: c.markupGeometry ?? null,
      })),
      p_allow_own_submission: await isSuperAdmin(user.id),
    });
    if (error) throw error;
    const outcome: {
      status: string;
      holder: string;
      openComments: number;
      pendingSteps?: number;
      nextStage?: number;
      taskSyncStatus?: "SYNCED" | "FAILED";
      taskId?: string;
      taskSyncError?: string;
    } = data as any;
    if (outcome.status === "UNDER_REVIEW") {
      // An approval chain stage is not finished yet: notify next stage reviewers cleanly
      await notifyDrawingEvent("Drawing Submitted", d.id, user.id, {
        code: params.decisionCode,
        remarks: params.remarks || `Forwarded to approval stage ${outcome.nextStage ?? ""}`,
      }).catch(() => {});
      return { success: true, data: outcome };
    }
    // The review is saved at this point. Nothing after it may report a failure, or a retry would
    // say "not waiting for review". A failed coordination start is kept on the tracker for retry.
    if (outcome.status === "APPROVED") {
      const coord = await initiateDrawingCoordinationOnApproval({
        drawingId: d.id,
        actorId: user.id,
        actorEmail: user.email || null,
        senderDepartmentId: params.senderDepartmentId || null,
        senderTeamIds: params.senderTeamIds,
        receivingDepartmentId: params.receivingDepartmentId || null,
        receiverTeamIds: params.receiverTeamIds,
        receiverLeadUserId: params.receiverLeadUserId || null,
        transferScopeNote: params.transferScopeNote || null,
        reapprovalRequiredOnRevision: params.reapprovalRequiredOnRevision,
      }).catch((e) => ({ taskSyncStatus: "FAILED" as const, taskId: undefined, error: e?.message }));
      outcome.taskSyncStatus = coord.taskSyncStatus;
      if (coord.taskId) outcome.taskId = coord.taskId;
      if (coord.error) outcome.taskSyncError = coord.error;
      if (coord.taskSyncStatus === "FAILED") console.error("[dmac] coordination not started after approval:", coord.error);
    } else if (outcome.status === "RETURNED") {
      // Sync tracker back to RETURNED_FOR_REVISION when Approval requests C/D revision
      await supabaseAdmin
        .from("drawing_coordination_tracker")
        .update({
          approval_status: "RETURNED",
          coordination_status_code: "RETURNED_FOR_REVISION",
          pending_action: "Upload Revised Drawing",
          last_returned_at: new Date().toISOString(),
          last_returned_by: user.id,
          last_return_reason: params.remarks || "Revision requested during Approval",
          updated_at: new Date().toISOString(),
        })
        .eq("drawing_id", d.id)
        .eq("is_closed", false);
    }

    await recordDesignFieldAudit([
      {
        drawingId: d.id,
        drawingNumber: d.drawing_number,
        revisionNo: Number(d.latest_rev_no || 0),
        entityType: "APPROVAL",
        action: `APPROVAL_CODE_${params.decisionCode}`,
        fieldName: "approval_decision",
        fieldLabel: "Approval Decision",
        oldValue: d.current_status,
        newValue: outcome.status,
        oldDisplay: d.current_status,
        newDisplay: `${outcome.status === "APPROVED" ? "Approved" : "Returned"} (Code ${params.decisionCode})`,
        reason: params.remarks || null,
        actorId: user.id,
        actorEmail: user.email || null,
        actorDepartmentId: await resolveUserDesignDepartmentId(user.id),
        details: {
          decisionCode: params.decisionCode,
          senderDepartmentId: params.senderDepartmentId || null,
          receivingDepartmentId: params.receivingDepartmentId || null,
        },
      },
    ]);
    await notifyDrawingEvent(outcome.status === "APPROVED" ? "Drawing Approved" : "Drawing Returned", d.id, user.id, {
      code: params.decisionCode,
      remarks: params.remarks,
      openComments: outcome.openComments,
    }).catch(() => {});
    return { success: true, data: outcome };
  } catch (err) {
    return fail(err, "Failed to record review decision");
  }
}

/** Release the approved revision for construction; it gets a QR token for the site verify page. */
export async function releaseDrawingGfcAction(drawingRef: string): Promise<ActionResult<{ revision: string; verifyPath: string }>> {
  try {
    const d = await resolveDrawing(drawingRef);
    const user = await requireDesign("gfc", [scopeOf(d)]);
    const { data, error } = await supabaseAdmin.rpc("fn_dmac_release_gfc", {
      p_actor: user.id,
      p_actor_email: user.email || null,
      p_drawing_id: d.id,
    });
    if (error) throw error;
    await notifyDrawingEvent("GFC Released", d.id, user.id, { revision: (data as any).revision }).catch(() => {});
    return { success: true, data: { revision: (data as any).revision, verifyPath: `/verify-drawing/${(data as any).qrToken}` } };
  } catch (err) {
    return fail(err, "Failed to release drawing for construction");
  }
}

/** Super-Admin-only trash delete (soft-delete + full cascade under delete_batches). */
export async function deleteDmacDrawingAction(drawingRef: string, reason: string): Promise<ActionResult> {
  const { trashDesignDrawingAction } = await import("@/lib/actions/design-trash");
  const res = await trashDesignDrawingAction(drawingRef, reason);
  return res.success
    ? { success: true, data: undefined }
    : { success: false, error: res.error || "Failed to move drawing to trash." };
}

// ---------- markups and comment threads ----------

/** The revision a markup belongs to must be the current one and still under review. */
async function loadReviewableRevision(revisionId: string) {
  if (!UUID_RE.test(revisionId)) throw new Error("This revision isn't in the review register.");
  const { data: rev } = await supabaseAdmin
    .from("dmac_drawing_revisions")
    .select("id, rev_no, is_superseded, submitted_by, drawing_id")
    .eq("id", revisionId)
    .maybeSingle();
  if (!rev) throw new Error("Revision not found.");
  const d = await resolveDrawing(rev.drawing_id);
  return { rev, d };
}

export async function createMarkupCommentAction(params: {
  revisionId: string;
  category: "DESIGN" | "COORDINATION" | "COMPLIANCE" | "DRAFTING";
  severity: "LOW" | "MEDIUM" | "HIGH" | "BLOCKER";
  commentText: string;
  markupGeometry: Record<string, unknown>;
}) {
  try {
    const { rev, d } = await loadReviewableRevision(params.revisionId);
    const user = await requireDesign("gfc", [scopeOf(d)]);
    if (rev.is_superseded || d.current_status !== "UNDER_REVIEW") {
      throw new Error("Comments can only be added while the current revision is under review.");
    }
    const text = String(params.commentText || "").trim();
    if (!text) throw new Error("Write the comment first.");

    // Two reviewers adding at once: retry on the comment-number clash
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: last } = await supabaseAdmin
        .from("dmac_drawing_comments")
        .select("comment_number")
        .eq("revision_id", rev.id)
        .order("comment_number", { ascending: false })
        .limit(1);
      const nextNo = (last?.[0]?.comment_number || 0) + 1;
      const { data, error } = await supabaseAdmin
        .from("dmac_drawing_comments")
        .insert({
          revision_id: rev.id,
          comment_number: nextNo,
          category: params.category || "DESIGN",
          severity: params.severity || "MEDIUM",
          comment_text: text.slice(0, 4000),
          markup_geometry: params.markupGeometry || null,
          status: "OPEN",
          created_by: user.id,
          author_email: user.email || null,
          author_role: "ENGINEERING",
        })
        .select()
        .single();
      if (!error) return { success: true as const, comment: data };
      if (error.code !== "23505") throw error;
    }
    throw new Error("Couldn't number the comment, try again.");
  } catch (err) {
    return fail(err, "Failed to create markup comment");
  }
}

export async function updateMarkupCommentAction(params: {
  commentId: string;
  commentText?: string;
  category?: "DESIGN" | "COORDINATION" | "COMPLIANCE" | "DRAFTING";
  severity?: "LOW" | "MEDIUM" | "HIGH" | "BLOCKER";
  markupGeometry?: unknown;
}) {
  try {
    if (!UUID_RE.test(params.commentId)) throw new Error("Comment not found.");
    const { data: c } = await supabaseAdmin
      .from("dmac_drawing_comments").select("id, revision_id, created_by, status").eq("id", params.commentId).maybeSingle();
    if (!c) throw new Error("Comment not found.");
    const { rev, d } = await loadReviewableRevision(c.revision_id);
    const user = await requireDesign("gfc", [scopeOf(d)]);
    if (c.created_by !== user.id) throw new Error("Only the reviewer who wrote this comment can change it.");
    if (rev.is_superseded || d.current_status !== "UNDER_REVIEW") throw new Error("This review is closed; the comment can't be changed.");

    const patch: Record<string, unknown> = {};
    if (params.commentText !== undefined) patch.comment_text = String(params.commentText).trim().slice(0, 4000);
    if (params.category !== undefined) patch.category = params.category;
    if (params.severity !== undefined) patch.severity = params.severity;
    if (params.markupGeometry !== undefined) patch.markup_geometry = params.markupGeometry;
    const { data, error } = await supabaseAdmin.from("dmac_drawing_comments").update(patch).eq("id", c.id).select().single();
    if (error) throw error;
    return { success: true as const, comment: data };
  } catch (err) {
    return fail(err, "Failed to update markup comment");
  }
}

export async function deleteMarkupCommentAction(commentId: string) {
  try {
    if (!UUID_RE.test(commentId)) throw new Error("Comment not found.");
    const { data: c } = await supabaseAdmin
      .from("dmac_drawing_comments").select("id, revision_id, created_by").eq("id", commentId).maybeSingle();
    if (!c) throw new Error("Comment not found.");
    const { rev, d } = await loadReviewableRevision(c.revision_id);
    const user = await requireDesign("gfc", [scopeOf(d)]);
    if (c.created_by !== user.id) throw new Error("Only the reviewer who wrote this comment can delete it.");
    if (rev.is_superseded || d.current_status !== "UNDER_REVIEW") {
      throw new Error("The review decision has been recorded, so its comments are part of the record.");
    }
    const { count } = await supabaseAdmin
      .from("dmac_comment_threads").select("id", { count: "exact", head: true }).eq("comment_id", c.id);
    if (count) throw new Error("This comment already has replies; edit it instead.");
    const { error } = await supabaseAdmin.from("dmac_drawing_comments").delete().eq("id", c.id);
    if (error) throw error;
    return { success: true as const };
  } catch (err) {
    return fail(err, "Failed to delete markup comment");
  }
}

export async function addCommentThreadReplyAction(params: { commentId: string; message: string; authorRole?: string }) {
  try {
    if (!UUID_RE.test(params.commentId)) throw new Error("Comment not found.");
    const message = String(params.message || "").trim();
    if (!message) throw new Error("Write a reply first.");
    const { data: c } = await supabaseAdmin
      .from("dmac_drawing_comments").select("id, revision_id").eq("id", params.commentId).maybeSingle();
    if (!c) throw new Error("Comment not found.");
    const { d } = await loadReviewableRevision(c.revision_id);
    const user = await requireDesign("any", [scopeOf(d)]);
    const role = ["DESIGN", "ENGINEERING", "DESIGN_LEAD", "ENGINEERING_REVIEWER"].includes(String(params.authorRole || "").toUpperCase())
      ? String(params.authorRole).toUpperCase()
      : "INTERNAL";

    const { data, error } = await supabaseAdmin
      .from("dmac_comment_threads")
      .insert({ comment_id: c.id, author_id: user.id, author_email: user.email || null, author_role: role, message: message.slice(0, 4000) })
      .select()
      .single();
    if (error) throw error;
    return { success: true as const, reply: data };
  } catch (err) {
    return fail(err, "Failed to post thread reply");
  }
}

export interface LiveRevisionLogItem {
  id: string;
  drawingId: string;
  drawingCode: string;
  drawingTitle: string;
  project: string;
  discipline: string;
  revision: string;
  revNo: number;
  previousRevision?: string;
  changeSummary: string;
  reviewCode?: string;
  reviewRemarks?: string;
  consultant: string;
  submittedBy?: string;
  submittedDate: string;
  certifiedGfcDate?: string;
  fileSizeBytes: number;
  isGfc: boolean;
  isSuperseded: boolean;
}

export async function fetchAllRevisionLogsAction(): Promise<{
  success: boolean;
  revisions: LiveRevisionLogItem[];
  error?: string;
}> {
  try {
    const user = await requireDesign("any");
    const allowedDmacProjIds = await getAllowedDmacProjectIds(user.id);

    const { data, error } = await supabaseAdmin
      .from("dmac_drawing_revisions")
      .select(`
        id, drawing_id, rev_no, submitted_by_name, submitted_at, change_summary, is_superseded, is_gfc, gfc_released_at,
        dmac_drawings!inner (
          id, project_id, drawing_number, title, consultant_name, deleted_at,
          dmac_projects ( name ),
          dmac_departments ( name )
        ),
        dmac_revision_files ( file_size_bytes ),
        dmac_review_steps ( decision_code, remarks, decided_at )
      `)
      .is("dmac_drawings.deleted_at", null)
      .order("submitted_at", { ascending: false })
      .limit(500);
    if (error) throw error;

    const revisions: LiveRevisionLogItem[] = [];
    for (const r of (data || []) as any[]) {
      const drw = Array.isArray(r.dmac_drawings) ? r.dmac_drawings[0] : r.dmac_drawings;
      if (!drw) continue;
      if (allowedDmacProjIds && !allowedDmacProjIds.has(drw.project_id)) continue;

      const projObj = Array.isArray(drw.dmac_projects) ? drw.dmac_projects[0] : drw.dmac_projects;
      const deptObj = Array.isArray(drw.dmac_departments) ? drw.dmac_departments[0] : drw.dmac_departments;
      const steps = Array.isArray(r.dmac_review_steps) ? r.dmac_review_steps : [];
      const decided = steps
        .filter((s: any) => s.decision_code)
        .sort((a: any, b: any) => String(b.decided_at || "").localeCompare(String(a.decided_at || "")))[0];
      const files = Array.isArray(r.dmac_revision_files) ? r.dmac_revision_files : [];
      const totalBytes = files.reduce((acc: number, f: any) => acc + Number(f.file_size_bytes || 0), 0);

      revisions.push({
        id: r.id,
        drawingId: drw.id,
        drawingCode: drw.drawing_number,
        drawingTitle: drw.title || drw.drawing_number,
        project: projObj?.name || "Project",
        discipline: deptObj?.name || "General",
        revision: `R${r.rev_no}`,
        revNo: Number(r.rev_no || 0),
        previousRevision: Number(r.rev_no || 0) > 0 ? `R${Number(r.rev_no) - 1}` : undefined,
        changeSummary: r.change_summary || (Number(r.rev_no) === 0 ? "Initial R0 submission" : `Revision R${r.rev_no} submitted`),
        reviewCode: decided?.decision_code || undefined,
        reviewRemarks: decided?.remarks || undefined,
        consultant: drw.consultant_name || "—",
        submittedBy: r.submitted_by_name || undefined,
        submittedDate: r.submitted_at || "",
        certifiedGfcDate: r.gfc_released_at || undefined,
        fileSizeBytes: totalBytes,
        isGfc: Boolean(r.is_gfc),
        isSuperseded: Boolean(r.is_superseded),
      });
    }

    return { success: true, revisions };
  } catch (err) {
    return { success: false, revisions: [], error: fail(err, "Failed to load revision logs").error };
  }
}

export interface LiveGfcHandoverRow {
  id: string;
  drawingId: string;
  drawingCode: string;
  drawingTitle: string;
  revisionNumber: string;
  siteEngineerName: string;
  contractorFirm: string;
  handoverDate: string;
  physicalCopiesIssued: number;
  qrCodeToken?: string | null;
  transmittalNumber?: string | null;
  transmittalStatus?: string | null;
  isDispatched: boolean;
}

export async function fetchLiveGfcHandoverAction(): Promise<{
  success: boolean;
  releases: LiveGfcHandoverRow[];
  error?: string;
}> {
  try {
    const user = await requireDesign("any");
    const allowedDmacProjIds = await getAllowedDmacProjectIds(user.id);

    const { data: gfcRevs, error } = await supabaseAdmin
      .from("dmac_drawing_revisions")
      .select(`
        id, drawing_id, rev_no, is_gfc, is_superseded, gfc_released_at, qr_code_token,
        dmac_drawings!inner ( id, project_id, drawing_number, title, consultant_name, deleted_at, current_status )
      `)
      .eq("is_gfc", true)
      .is("dmac_drawings.deleted_at", null)
      .order("gfc_released_at", { ascending: false })
      .limit(300);
    if (error) throw error;

    const revIds = (gfcRevs || []).map((r: any) => r.id);
    const transmittalByRev = new Map<string, any>();

    if (revIds.length > 0) {
      const { data: items } = await supabaseAdmin
        .from("dmac_transmittal_items")
        .select(`
          revision_id,
          dmac_transmittals (
            id, transmittal_number, status, is_deleted, recipient_name, recipient_email, copies_count, issued_at, acknowledged_at
          )
        `)
        .in("revision_id", revIds);

      for (const it of (items || []) as any[]) {
        const trm = Array.isArray(it.dmac_transmittals) ? it.dmac_transmittals[0] : it.dmac_transmittals;
        if (!trm || trm.is_deleted || trm.status === "CANCELLED") continue;
        const existing = transmittalByRev.get(it.revision_id);
        if (!existing || String(trm.issued_at || "") > String(existing.issued_at || "")) {
          transmittalByRev.set(it.revision_id, trm);
        }
      }
    }

    const releases: LiveGfcHandoverRow[] = [];
    for (const r of (gfcRevs || []) as any[]) {
      const drw = Array.isArray(r.dmac_drawings) ? r.dmac_drawings[0] : r.dmac_drawings;
      if (!drw) continue;
      if (allowedDmacProjIds && !allowedDmacProjIds.has(drw.project_id)) continue;

      const trm = transmittalByRev.get(r.id);
      releases.push({
        id: trm?.transmittal_number || `GFC-${drw.drawing_number}-R${r.rev_no}`,
        drawingId: drw.id,
        drawingCode: drw.drawing_number,
        drawingTitle: drw.title || drw.drawing_number,
        revisionNumber: `R${r.rev_no}`,
        siteEngineerName: trm?.recipient_name || trm?.recipient_email || "Pending site dispatch",
        contractorFirm: trm ? (trm.status === "ACKNOWLEDGED" ? "Acknowledged by Site" : "Issued via Transmittal") : "Not dispatched yet",
        handoverDate: trm?.issued_at || r.gfc_released_at || "",
        physicalCopiesIssued: trm ? Number(trm.copies_count || 1) : 0,
        qrCodeToken: r.qr_code_token || null,
        transmittalNumber: trm?.transmittal_number || null,
        transmittalStatus: trm?.status || null,
        isDispatched: Boolean(trm),
      });
    }

    return { success: true, releases };
  } catch (err) {
    return { success: false, releases: [], error: fail(err, "Failed to load GFC handover data").error };
  }
}

export type ApprovalSlaCode = "SCHEDULED" | "MISSING_OVERDUE" | "WITHIN_SLA" | "DUE_SOON" | "SLA_BREACHED" | "COMPLETED";

export interface DesignApprovalQueueRow {
  drawingId: string;
  legacyDrawingId: string | null;
  drawingNumber: string;
  title: string;
  referenceNumber: string | null;
  projectId: string;
  projectName: string;
  projectCode: string | null;
  buildingName: string | null;
  departmentId: string;
  disciplineName: string;
  subPackage: string | null;
  consultantName: string | null;
  drawingType: string | null;
  currentStatus: "NOT_SUBMITTED" | "UNDER_REVIEW" | "RETURNED" | "APPROVED" | "GFC" | string;
  latestRevNo: number | null;
  displayRev: string;
  hasAttachment: boolean;
  primaryFileId: string | null;
  primaryFileName: string | null;
  primaryFileMime: string | null;
  cadFileId: string | null;
  cadFileName: string | null;
  plannedSubmissionDate: string | null;
  plannedApprovalDate: string | null;
  drawingDate: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  changeSummary: string | null;
  openCommentsCount: number;
  trackerId: string | null;
  taskCode: string | null;
  taskCoordinationStatus: string | null;
  isTaskClosed: boolean;
  approvalSlaCode: ApprovalSlaCode;
  approvalSlaLabel: string;
  createdAt: string | null;
}

/**
 * Rich Design Approvals queue backed by dmac_drawings + revisions + files + coordination tracker.
 * Surfaces both uploaded drawings (UNDER_REVIEW / RETURNED / APPROVED / GFC) and scheduled drawings
 * awaiting attachment (NOT_SUBMITTED -> "Drawing is Missing") with Track-date SLA state.
 */
export async function fetchDesignApprovalsQueueAction(): Promise<{
  success: boolean;
  rows: DesignApprovalQueueRow[];
  error?: string;
}> {
  try {
    const user = await requireDesign("any");
    const allowedDmacProjIds = await getAllowedDmacProjectIds(user.id);

    let q = supabaseAdmin
      .from("dmac_drawings")
      .select(`
        id, project_id, building_id, department_id, drawing_number, title, current_status, latest_rev_no,
        planned_submission_date, planned_approval_date, consultant_name, sub_package, reference_number,
        drawing_date, drawing_type, legacy_drawing_id, created_at, status_changed_at,
        dmac_projects ( id, code, name ),
        dmac_buildings ( id, code, name ),
        dmac_departments ( id, code, name )
      `)
      .is("deleted_at", null)
      .order("planned_submission_date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(500);

    if (allowedDmacProjIds) {
      const ids = Array.from(allowedDmacProjIds);
      if (ids.length === 0) return { success: true, rows: [] };
      q = q.in("project_id", ids);
    }

    const { data: drawings, error } = await q;
    if (error) throw error;
    const list = drawings || [];
    if (list.length === 0) return { success: true, rows: [] };

    const drawingIds = list.map((d: any) => d.id);
    const [revsRes, trackersRes] = await Promise.all([
      supabaseAdmin
        .from("dmac_drawing_revisions")
        .select("id, drawing_id, rev_no, submitted_at, change_summary, is_superseded, dmac_revision_files(id, file_role, file_name, mime_type)")
        .in("drawing_id", drawingIds)
        .eq("is_superseded", false),
      supabaseAdmin
        .from("drawing_coordination_tracker")
        .select("id, drawing_id, task_code, coordination_status_code, is_closed, approved_at")
        .in("drawing_id", drawingIds)
        .eq("is_deleted", false),
    ]);

    const revByDrawing = new Map<string, any>();
    const activeRevIds: string[] = [];
    for (const r of (revsRes.data || []) as any[]) {
      revByDrawing.set(r.drawing_id, r);
      activeRevIds.push(r.id);
    }

    const openCommentsByRev = new Map<string, number>();
    if (activeRevIds.length > 0) {
      const { data: openComments } = await supabaseAdmin
        .from("dmac_drawing_comments")
        .select("revision_id")
        .in("revision_id", activeRevIds)
        .eq("status", "OPEN");
      for (const c of (openComments || []) as any[]) {
        openCommentsByRev.set(c.revision_id, (openCommentsByRev.get(c.revision_id) || 0) + 1);
      }
    }

    const trackerByDrawing = new Map<string, any>();
    for (const t of (trackersRes.data || []) as any[]) {
      trackerByDrawing.set(t.drawing_id, t);
    }

    const todayStr = todayIST();
    const soonLimitStr = addDaysYYYYMMDD(todayStr, 2) || todayStr;

    const rows: DesignApprovalQueueRow[] = list.map((d: any) => {
      const proj = Array.isArray(d.dmac_projects) ? d.dmac_projects[0] : d.dmac_projects;
      const bld = Array.isArray(d.dmac_buildings) ? d.dmac_buildings[0] : d.dmac_buildings;
      const dept = Array.isArray(d.dmac_departments) ? d.dmac_departments[0] : d.dmac_departments;
      const rev = revByDrawing.get(d.id);
      const files: any[] = Array.isArray(rev?.dmac_revision_files) ? rev.dmac_revision_files : [];
      const primary = files.find((f) => f.file_role === "PRIMARY_PDF") || files[0] || null;
      const cad = files.find((f) => f.file_role === "CAD_DWG") || null;
      const tracker = trackerByDrawing.get(d.id);

      const hasAttachment = Boolean(primary?.id);
      const st = String(d.current_status || "NOT_SUBMITTED");
      const plannedSub: string | null = d.planned_submission_date || null;
      const plannedApp: string | null = d.planned_approval_date || (plannedSub ? addDaysYYYYMMDD(plannedSub, 7) : null);

      let approvalSlaCode: ApprovalSlaCode = "WITHIN_SLA";
      let approvalSlaLabel = "Within SLA";

      if (st === "APPROVED" || st === "GFC") {
        approvalSlaCode = "COMPLETED";
        approvalSlaLabel = st === "GFC" ? "GFC released" : "Approved";
      } else if (!hasAttachment || st === "NOT_SUBMITTED") {
        if (plannedSub && plannedSub > todayStr) {
          approvalSlaCode = "SCHEDULED";
          approvalSlaLabel = `Scheduled · Starts ${plannedSub}`;
        } else {
          approvalSlaCode = "MISSING_OVERDUE";
          approvalSlaLabel = plannedSub ? `Drawing missing (Due ${plannedSub})` : "Drawing missing";
        }
      } else if (plannedApp) {
        if (todayStr > plannedApp) {
          approvalSlaCode = "SLA_BREACHED";
          approvalSlaLabel = `Approval overdue (Target ${plannedApp})`;
        } else if (todayStr >= soonLimitStr || plannedApp <= soonLimitStr) {
          approvalSlaCode = "DUE_SOON";
          approvalSlaLabel = `Approval due ${plannedApp}`;
        } else {
          approvalSlaCode = "WITHIN_SLA";
          approvalSlaLabel = `Target ${plannedApp}`;
        }
      }

      return {
        drawingId: d.id,
        legacyDrawingId: d.legacy_drawing_id || null,
        drawingNumber: d.drawing_number,
        title: d.title,
        referenceNumber: d.reference_number || null,
        projectId: d.project_id,
        projectName: proj?.name || "",
        projectCode: proj?.code || null,
        buildingName: bld?.code && bld.code !== "GEN" ? bld.name : null,
        departmentId: d.department_id,
        disciplineName: dept?.name || "",
        subPackage: d.sub_package || null,
        consultantName: d.consultant_name || null,
        drawingType: d.drawing_type || null,
        currentStatus: st,
        latestRevNo: d.latest_rev_no ?? null,
        displayRev: d.latest_rev_no === null || d.latest_rev_no === undefined ? "–" : `R${d.latest_rev_no}`,
        hasAttachment,
        primaryFileId: primary?.id || null,
        primaryFileName: primary?.file_name || null,
        primaryFileMime: primary?.mime_type || null,
        cadFileId: cad?.id || null,
        cadFileName: cad?.file_name || null,
        plannedSubmissionDate: plannedSub,
        plannedApprovalDate: plannedApp,
        drawingDate: d.drawing_date || null,
        submittedAt: rev?.submitted_at || null,
        approvedAt: tracker?.approved_at || (st === "APPROVED" || st === "GFC" ? d.status_changed_at : null),
        changeSummary: rev?.change_summary || null,
        openCommentsCount: rev?.id ? openCommentsByRev.get(rev.id) || 0 : 0,
        trackerId: tracker?.id || null,
        taskCode: tracker?.task_code || null,
        taskCoordinationStatus: tracker?.coordination_status_code || null,
        isTaskClosed: Boolean(tracker?.is_closed),
        approvalSlaCode,
        approvalSlaLabel,
        createdAt: d.created_at || null,
      };
    });

    return { success: true, rows };
  } catch (err) {
    return { success: false, rows: [], error: fail(err, "Failed to load Design Approvals queue").error };
  }
}
