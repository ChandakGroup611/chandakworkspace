"use server";

import { revalidatePath } from "next/cache";
import { hasPermission } from "@/lib/permissions";
import { requireDesign } from "@/lib/permissions/design-guard";
import { supabaseAdmin } from "@/lib/supabase/service_role";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DesignTrashBatchItem {
  batchId: string;
  drawingId: string;
  drawingNumber: string;
  drawingTitle: string;
  projectName: string;
  disciplineName: string;
  statusAtDelete: string;
  latestRevNo: number;
  deletedAt: string;
  deletedByName: string;
  reason: string;
  counts: {
    trackers: number;
    tasks: number;
    dmacTransmittals: number;
    designTransmittals: number;
    rfis: number;
    deliverables: number;
  };
}

async function requireSuperAdminForDesignTrash() {
  const user = await requireDesign("any");
  const isSuper = await hasPermission(user.id, "SUPER_ADMIN");
  if (!isSuper) {
    throw new Error("Only Super Admin users can trash, restore, or purge Design drawings.");
  }
  return user;
}

async function resolveDrawingForTrash(ref: string, includeDeleted = false) {
  if (!ref) throw new Error("Drawing ID is required.");
  let q = supabaseAdmin
    .from("dmac_drawings")
    .select(
      "id, project_id, building_id, department_id, drawing_number, title, current_status, latest_rev_no, legacy_drawing_id, deleted_at"
    );
  if (!includeDeleted) q = q.is("deleted_at", null);
  q = UUID_RE.test(ref)
    ? q.or(`id.eq.${ref},legacy_drawing_id.eq.${ref}`)
    : q.eq("legacy_drawing_id", ref);
  const { data } = await q.maybeSingle();
  if (!data) throw new Error("Drawing not found.");
  return data;
}

/**
 * Super-Admin-only trash delete for Design drawings (in any status, including Approved / GFC).
 * Soft-deletes the drawing (mirror trigger removes active design_drawings projection) and cascades
 * soft-delete across coordination trackers, linked tasks, transmittals, RFIs, and expected
 * deliverables under a single delete_batches record.
 */
export async function trashDesignDrawingAction(
  drawingRef: string,
  reason = "Trashed by Super Admin"
): Promise<{
  success: boolean;
  batchId?: string;
  counts?: DesignTrashBatchItem["counts"];
  error?: string;
}> {
  try {
    const user = await requireSuperAdminForDesignTrash();
    const d = await resolveDrawingForTrash(drawingRef, false);
    const cleanReason = String(reason || "").trim() || "Trashed by Super Admin";
    const now = new Date().toISOString();

    const { data: proj } = await supabaseAdmin
      .from("dmac_projects")
      .select("legacy_design_project_id")
      .eq("id", d.project_id)
      .maybeSingle();

    const { data: batch, error: bErr } = await supabaseAdmin
      .from("delete_batches")
      .insert({
        deleted_by: user.id,
        deleted_at: now,
        root_entity_type: "DESIGN_DRAWING",
        root_entity_id: d.id,
        status: "TRASHED",
        reason: cleanReason,
      })
      .select("id")
      .single();
    if (bErr || !batch) throw bErr || new Error("Could not create trash batch.");
    const batchId = batch.id as string;

    const trashPatch = {
      is_deleted: true,
      deleted_at: now,
      deleted_by: user.id,
      delete_reason: cleanReason,
      delete_batch_id: batchId,
    };

    // 1. Soft-delete drawing (fn_dmac_project_drawing trigger deletes projection from design_drawings)
    const { error: dErr } = await supabaseAdmin
      .from("dmac_drawings")
      .update({
        deleted_at: now,
        deleted_by: user.id,
        delete_reason: cleanReason,
        delete_batch_id: batchId,
      })
      .eq("id", d.id);
    if (dErr) throw dErr;

    // 2. Coordination trackers & linked tasks
    const { data: trackers } = await supabaseAdmin
      .from("drawing_coordination_tracker")
      .select("id, active_task_id")
      .eq("drawing_id", d.id)
      .eq("is_deleted", false);
    const trackerIds = (trackers || []).map((t: any) => t.id);
    if (trackerIds.length > 0) {
      await supabaseAdmin
        .from("drawing_coordination_tracker")
        .update(trashPatch)
        .in("id", trackerIds);
    }

    const activeTaskIds = (trackers || []).map((t: any) => t.active_task_id).filter(Boolean);
    const { data: customTaskRows } = await supabaseAdmin
      .from("tasks")
      .select("id, custom_fields")
      .eq("is_deleted", false)
      .contains("custom_fields", { drawing_id: d.id });
    const legacyCustomTaskRows =
      d.legacy_drawing_id && d.legacy_drawing_id !== d.id
        ? (
            await supabaseAdmin
              .from("tasks")
              .select("id, custom_fields")
              .eq("is_deleted", false)
              .contains("custom_fields", { drawing_id: d.legacy_drawing_id })
          ).data || []
        : [];
    const allTaskIds = Array.from(
      new Set([
        ...activeTaskIds,
        ...(customTaskRows || []).map((t: any) => t.id),
        ...legacyCustomTaskRows.map((t: any) => t.id),
      ])
    );
    if (allTaskIds.length > 0) {
      await supabaseAdmin
        .from("tasks")
        .update(trashPatch)
        .in("id", allTaskIds)
        .eq("is_deleted", false);
    }

    // 3. DMAC transmittals referencing this drawing
    const { data: revs } = await supabaseAdmin
      .from("dmac_drawing_revisions")
      .select("id")
      .eq("drawing_id", d.id);
    const revIds = (revs || []).map((r: any) => r.id);
    const { data: trItemsByDrw } = await supabaseAdmin
      .from("dmac_transmittal_items")
      .select("transmittal_id")
      .eq("drawing_id", d.id);
    const { data: trItemsByRev } = revIds.length
      ? await supabaseAdmin
          .from("dmac_transmittal_items")
          .select("transmittal_id")
          .in("revision_id", revIds)
      : { data: [] as any[] };
    const dmacTrmIds = Array.from(
      new Set([...(trItemsByDrw || []), ...(trItemsByRev || [])].map((x: any) => x.transmittal_id).filter(Boolean))
    );
    let trashedDmacTrmCount = 0;
    if (dmacTrmIds.length > 0) {
      const { data: updatedDmacTrm } = await supabaseAdmin
        .from("dmac_transmittals")
        .update(trashPatch)
        .in("id", dmacTrmIds)
        .eq("is_deleted", false)
        .select("id");
      trashedDmacTrmCount = (updatedDmacTrm || []).length;
    }

    // 4. Legacy design_transmittals & design_rfis
    const refKeys = Array.from(new Set([d.id, d.legacy_drawing_id].filter(Boolean) as string[]));
    const { data: designTrms } = refKeys.length
      ? await supabaseAdmin
          .from("design_transmittals")
          .select("id, drawing_ids")
          .eq("is_deleted", false)
          .overlaps("drawing_ids", refKeys)
      : { data: [] as any[] };
    const designTrmIds = (designTrms || []).map((t: any) => t.id);
    if (designTrmIds.length > 0) {
      await supabaseAdmin.from("design_transmittals").update(trashPatch).in("id", designTrmIds);
    }

    let rfiQuery = supabaseAdmin
      .from("design_rfis")
      .select("id")
      .eq("is_deleted", false)
      .eq("drawing_code", d.drawing_number);
    if (proj?.legacy_design_project_id) {
      rfiQuery = rfiQuery.eq("project_id", proj.legacy_design_project_id);
    }
    const { data: rfiRows } = await rfiQuery;
    const rfiIds = (rfiRows || []).map((r: any) => r.id);
    if (rfiIds.length > 0) {
      await supabaseAdmin.from("design_rfis").update(trashPatch).in("id", rfiIds);
    }

    // 5. Expected deliverables matched to this drawing
    const { data: delivRows } = await supabaseAdmin
      .from("design_expected_deliverables")
      .select("id")
      .eq("matched_drawing_id", d.id)
      .eq("is_deleted", false);
    const delivIds = (delivRows || []).map((r: any) => r.id);
    if (delivIds.length > 0) {
      await supabaseAdmin.from("design_expected_deliverables").update(trashPatch).in("id", delivIds);
    }

    revalidatePath("/design");
    return {
      success: true,
      batchId,
      counts: {
        trackers: trackerIds.length,
        tasks: allTaskIds.length,
        dmacTransmittals: trashedDmacTrmCount,
        designTransmittals: designTrmIds.length,
        rfis: rfiIds.length,
        deliverables: delivIds.length,
      },
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to move drawing to trash." };
  }
}

/** Lists all Design drawing trash batches along with cascaded reference counts (Super Admin only). */
export async function fetchDesignTrashAction(): Promise<{
  success: boolean;
  items?: DesignTrashBatchItem[];
  error?: string;
}> {
  try {
    await requireSuperAdminForDesignTrash();
    const { data: batches, error } = await supabaseAdmin
      .from("delete_batches")
      .select("id, deleted_by, deleted_at, root_entity_id, reason")
      .eq("root_entity_type", "DESIGN_DRAWING")
      .eq("status", "TRASHED")
      .order("deleted_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    if (!batches || batches.length === 0) return { success: true, items: [] };

    const batchIds = batches.map((b: any) => b.id);
    const drawingIds = batches.map((b: any) => b.root_entity_id).filter(Boolean);
    const userIds = Array.from(new Set(batches.map((b: any) => b.deleted_by).filter(Boolean)));

    const [drwRes, projRes, deptRes, usrRes, trRes, tkRes, dtRes, legTrRes, rfiRes, delivRes] = await Promise.all([
      supabaseAdmin
        .from("dmac_drawings")
        .select("id, drawing_number, title, current_status, latest_rev_no, project_id, department_id")
        .in("id", drawingIds),
      supabaseAdmin.from("dmac_projects").select("id, name"),
      supabaseAdmin.from("dmac_departments").select("id, name"),
      userIds.length
        ? supabaseAdmin.from("user_master").select("id, full_name, email").in("id", userIds)
        : Promise.resolve({ data: [] as any[] }),
      supabaseAdmin.from("drawing_coordination_tracker").select("delete_batch_id").in("delete_batch_id", batchIds),
      supabaseAdmin.from("tasks").select("delete_batch_id").in("delete_batch_id", batchIds),
      supabaseAdmin.from("dmac_transmittals").select("delete_batch_id").in("delete_batch_id", batchIds),
      supabaseAdmin.from("design_transmittals").select("delete_batch_id").in("delete_batch_id", batchIds),
      supabaseAdmin.from("design_rfis").select("delete_batch_id").in("delete_batch_id", batchIds),
      supabaseAdmin.from("design_expected_deliverables").select("delete_batch_id").in("delete_batch_id", batchIds),
    ]);

    const drwMap = new Map<string, any>((drwRes.data || []).map((d: any) => [d.id, d]));
    const projMap = new Map<string, string>((projRes.data || []).map((p: any) => [p.id, p.name]));
    const deptMap = new Map<string, string>((deptRes.data || []).map((d: any) => [d.id, d.name]));
    const usrMap = new Map<string, string>((usrRes.data || []).map((u: any) => [u.id, u.full_name || u.email]));

    const countByBatch = (rows: any[] | null) => {
      const m = new Map<string, number>();
      for (const r of rows || []) {
        if (r.delete_batch_id) m.set(r.delete_batch_id, (m.get(r.delete_batch_id) || 0) + 1);
      }
      return m;
    };

    const trCounts = countByBatch(trRes.data);
    const tkCounts = countByBatch(tkRes.data);
    const dtCounts = countByBatch(dtRes.data);
    const legTrCounts = countByBatch(legTrRes.data);
    const rfiCounts = countByBatch(rfiRes.data);
    const delivCounts = countByBatch(delivRes.data);

    const items: DesignTrashBatchItem[] = batches.map((b: any) => {
      const drw = drwMap.get(b.root_entity_id);
      return {
        batchId: b.id,
        drawingId: b.root_entity_id,
        drawingNumber: drw?.drawing_number || "—",
        drawingTitle: drw?.title || "Deleted Drawing",
        projectName: drw?.project_id ? projMap.get(drw.project_id) || "—" : "—",
        disciplineName: drw?.department_id ? deptMap.get(drw.department_id) || "—" : "—",
        statusAtDelete: drw?.current_status || "—",
        latestRevNo: Number(drw?.latest_rev_no ?? 0),
        deletedAt: b.deleted_at,
        deletedByName: b.deleted_by ? usrMap.get(b.deleted_by) || "Super Admin" : "Super Admin",
        reason: b.reason || "",
        counts: {
          trackers: trCounts.get(b.id) || 0,
          tasks: tkCounts.get(b.id) || 0,
          dmacTransmittals: dtCounts.get(b.id) || 0,
          designTransmittals: legTrCounts.get(b.id) || 0,
          rfis: rfiCounts.get(b.id) || 0,
          deliverables: delivCounts.get(b.id) || 0,
        },
      };
    });

    return { success: true, items };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to load Design trash bin." };
  }
}

/** Atomically restores a trashed Design drawing and all cascaded downstream references. */
export async function restoreDesignTrashBatchAction(
  batchId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await requireSuperAdminForDesignTrash();
    if (!UUID_RE.test(batchId)) return { success: false, error: "Invalid batch ID." };

    const { data: batch } = await supabaseAdmin
      .from("delete_batches")
      .select("id, root_entity_id, status")
      .eq("id", batchId)
      .eq("root_entity_type", "DESIGN_DRAWING")
      .maybeSingle();
    if (!batch || batch.status !== "TRASHED") {
      return { success: false, error: "Trash batch not found or already processed." };
    }

    const restorePatch = {
      is_deleted: false,
      deleted_at: null,
      deleted_by: null,
      delete_reason: null,
      delete_batch_id: null,
    };

    // Restore drawing first (trigger automatically re-projects active design_drawings row)
    await supabaseAdmin
      .from("dmac_drawings")
      .update({
        deleted_at: null,
        deleted_by: null,
        delete_reason: null,
        delete_batch_id: null,
      })
      .eq("delete_batch_id", batchId);

    await Promise.all([
      supabaseAdmin.from("drawing_coordination_tracker").update(restorePatch).eq("delete_batch_id", batchId),
      supabaseAdmin.from("tasks").update(restorePatch).eq("delete_batch_id", batchId),
      supabaseAdmin.from("dmac_transmittals").update(restorePatch).eq("delete_batch_id", batchId),
      supabaseAdmin.from("design_transmittals").update(restorePatch).eq("delete_batch_id", batchId),
      supabaseAdmin.from("design_rfis").update(restorePatch).eq("delete_batch_id", batchId),
      supabaseAdmin.from("design_expected_deliverables").update(restorePatch).eq("delete_batch_id", batchId),
    ]);

    await supabaseAdmin
      .from("delete_batches")
      .update({ status: "RESTORED" })
      .eq("id", batchId);

    revalidatePath("/design");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to restore drawing from trash." };
  }
}

/** Permanently purges a trashed Design drawing and its batch-linked records (Super Admin only). */
export async function purgeDesignTrashBatchAction(
  batchId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await requireSuperAdminForDesignTrash();
    if (!UUID_RE.test(batchId)) return { success: false, error: "Invalid batch ID." };

    const { data: batch } = await supabaseAdmin
      .from("delete_batches")
      .select("id, root_entity_id, status")
      .eq("id", batchId)
      .eq("root_entity_type", "DESIGN_DRAWING")
      .maybeSingle();
    if (!batch || batch.status !== "TRASHED") {
      return { success: false, error: "Trash batch not found or already processed." };
    }

    await Promise.all([
      supabaseAdmin.from("design_expected_deliverables").delete().eq("delete_batch_id", batchId),
      supabaseAdmin.from("design_rfis").delete().eq("delete_batch_id", batchId),
      supabaseAdmin.from("design_transmittals").delete().eq("delete_batch_id", batchId),
      supabaseAdmin.from("dmac_transmittals").delete().eq("delete_batch_id", batchId),
      supabaseAdmin.from("drawing_coordination_tracker").delete().eq("delete_batch_id", batchId),
      supabaseAdmin.from("tasks").delete().eq("delete_batch_id", batchId),
    ]);

    await supabaseAdmin.from("dmac_drawings").delete().eq("id", batch.root_entity_id);
    await supabaseAdmin.from("delete_batches").update({ status: "PURGED" }).eq("id", batchId);

    revalidatePath("/design");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to permanently purge drawing." };
  }
}
