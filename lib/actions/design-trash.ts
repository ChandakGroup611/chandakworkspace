"use server";

import { revalidatePath } from "next/cache";
import { hasPermission } from "@/lib/permissions";
import { requireDesign } from "@/lib/permissions/design-guard";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { propagateTaskDependencies, recalculateParentProgress } from "@/lib/actions/tasks";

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
  purgedAt?: string | null;
  batchStatus: "TRASHED" | "PURGED";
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
    const { data: genTaskRows } = await supabaseAdmin
      .from("drawing_task_generations")
      .select("task_id")
      .eq("drawing_id", d.id);
    const { data: customTaskRows } = await supabaseAdmin
      .from("tasks")
      .select("id, parent_task_id, custom_fields")
      .eq("is_deleted", false)
      .contains("custom_fields", { drawing_id: d.id });
    const legacyCustomTaskRows =
      d.legacy_drawing_id && d.legacy_drawing_id !== d.id
        ? (
            await supabaseAdmin
              .from("tasks")
              .select("id, parent_task_id, custom_fields")
              .eq("is_deleted", false)
              .contains("custom_fields", { drawing_id: d.legacy_drawing_id })
          ).data || []
        : [];
    const seedTaskIds = Array.from(
      new Set([
        ...activeTaskIds,
        ...(genTaskRows || []).map((g: any) => g.task_id).filter(Boolean),
        ...(customTaskRows || []).map((t: any) => t.id),
        ...legacyCustomTaskRows.map((t: any) => t.id),
      ])
    );
    const { data: childTaskRows } = seedTaskIds.length
      ? await supabaseAdmin
          .from("tasks")
          .select("id, parent_task_id")
          .in("parent_task_id", seedTaskIds)
          .eq("is_deleted", false)
      : { data: [] as any[] };
    const allTaskIds = Array.from(
      new Set([...seedTaskIds, ...(childTaskRows || []).map((t: any) => t.id)])
    );
    const parentTaskIdsToRecalc = Array.from(
      new Set(
        [...(customTaskRows || []), ...legacyCustomTaskRows, ...(childTaskRows || [])]
          .map((t: any) => t.parent_task_id)
          .filter((pid: any) => pid && !allTaskIds.includes(pid))
      )
    );
    if (allTaskIds.length > 0) {
      await supabaseAdmin
        .from("tasks")
        .update(trashPatch)
        .in("id", allTaskIds)
        .eq("is_deleted", false);
      await supabaseAdmin
        .from("sub_tasks")
        .update({ is_deleted: true, deleted_at: now })
        .in("task_id", allTaskIds)
        .eq("is_deleted", false);

      // Clear pending notification & email queue entries tied to trashed tasks/drawing
      const entityKeys = Array.from(new Set([d.id, d.legacy_drawing_id, ...trackerIds, ...allTaskIds].filter(Boolean) as string[]));
      await Promise.allSettled([
        supabaseAdmin.from("notification_queue").update({ is_read: true }).in("entity_id", entityKeys).eq("is_read", false),
        supabaseAdmin
          .from("dmac_notifications")
          .update({ is_read: true })
          .eq("is_read", false)
          .or(`message.ilike.%${d.drawing_number}%,link_url.ilike.%${d.id}%`),
        supabaseAdmin
          .from("dmac_email_queue")
          .update({ status: "CANCELLED" })
          .eq("status", "PENDING")
          .ilike("subject", `%${d.drawing_number}%`),
        ...allTaskIds.map((tid) =>
          supabaseAdmin.from("task_notifications").update({ is_read: true }).eq("is_read", false).ilike("link", `%${tid}%`)
        ),
        ...allTaskIds.map((tid) => propagateTaskDependencies(tid)),
        ...parentTaskIdsToRecalc.map((pid) => recalculateParentProgress(pid)),
      ]);
    } else {
      await Promise.allSettled([
        supabaseAdmin
          .from("dmac_notifications")
          .update({ is_read: true })
          .eq("is_read", false)
          .or(`message.ilike.%${d.drawing_number}%,link_url.ilike.%${d.id}%`),
        supabaseAdmin
          .from("dmac_email_queue")
          .update({ status: "CANCELLED" })
          .eq("status", "PENDING")
          .ilike("subject", `%${d.drawing_number}%`),
      ]);
    }

    // 3. DMAC transmittals: soft-delete ONLY if no other active drawing shares the transmittal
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
      const { data: siblingItems } = await supabaseAdmin
        .from("dmac_transmittal_items")
        .select("transmittal_id, drawing_id, dmac_drawings!inner(deleted_at)")
        .in("transmittal_id", dmacTrmIds)
        .neq("drawing_id", d.id)
        .is("dmac_drawings.deleted_at", null);
      const sharedTrmIds = new Set((siblingItems || []).map((s: any) => s.transmittal_id));
      const exclusiveDmacTrmIds = dmacTrmIds.filter((id) => !sharedTrmIds.has(id));
      if (exclusiveDmacTrmIds.length > 0) {
        const { data: updatedDmacTrm } = await supabaseAdmin
          .from("dmac_transmittals")
          .update(trashPatch)
          .in("id", exclusiveDmacTrmIds)
          .eq("is_deleted", false)
          .select("id");
        trashedDmacTrmCount = (updatedDmacTrm || []).length;
      }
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
    const exclusiveDesignTrmIds: string[] = [];
    for (const trm of designTrms || []) {
      const remainingIds = (trm.drawing_ids || []).filter((id: string) => !refKeys.includes(id));
      if (remainingIds.length === 0) {
        exclusiveDesignTrmIds.push(trm.id);
      } else {
        await supabaseAdmin
          .from("design_transmittals")
          .update({ drawing_ids: remainingIds })
          .eq("id", trm.id);
      }
    }
    if (exclusiveDesignTrmIds.length > 0) {
      await supabaseAdmin.from("design_transmittals").update(trashPatch).in("id", exclusiveDesignTrmIds);
    }
    const designTrmIds = exclusiveDesignTrmIds;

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

    // 5. Expected deliverables matched to this drawing: unlink back to Pending instead of deleting deliverable
    const { data: delivRows } = await supabaseAdmin
      .from("design_expected_deliverables")
      .select("id")
      .eq("matched_drawing_id", d.id)
      .eq("is_deleted", false);
    const delivIds = (delivRows || []).map((r: any) => r.id);
    if (delivIds.length > 0) {
      await supabaseAdmin
        .from("design_expected_deliverables")
        .update({ matched_drawing_id: null })
        .in("id", delivIds);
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

/** Lists Design drawing batches in Trash ('TRASHED') or Purged Records ('PURGED') (Super Admin only). */
export async function fetchDesignTrashAction(
  status: "TRASHED" | "PURGED" = "TRASHED"
): Promise<{
  success: boolean;
  items?: DesignTrashBatchItem[];
  error?: string;
}> {
  try {
    await requireSuperAdminForDesignTrash();
    const targetStatus = status === "PURGED" ? "PURGED" : "TRASHED";
    const { data: batches, error } = await supabaseAdmin
      .from("delete_batches")
      .select("id, deleted_by, deleted_at, purged_at, status, root_entity_id, reason")
      .eq("root_entity_type", "DESIGN_DRAWING")
      .eq("status", targetStatus)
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
        purgedAt: b.purged_at || null,
        batchStatus: b.status === "PURGED" ? "PURGED" : "TRASHED",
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

async function restoreSingleBatchInternal(
  batchId: string
): Promise<{ success: boolean; error?: string }> {
  if (!UUID_RE.test(batchId)) return { success: false, error: "Invalid batch ID." };

  const { data: batch } = await supabaseAdmin
    .from("delete_batches")
    .select("id, root_entity_id, status")
    .eq("id", batchId)
    .eq("root_entity_type", "DESIGN_DRAWING")
    .maybeSingle();
  if (!batch || (batch.status !== "TRASHED" && batch.status !== "PURGED")) {
    return { success: false, error: "Trash/Purged batch not found or already restored." };
  }

  // Ensure drawing_number wasn't reused by a newer active drawing while deleted/purged
  const { data: trashedDrw } = await supabaseAdmin
    .from("dmac_drawings")
    .select("id, project_id, drawing_number")
    .eq("id", batch.root_entity_id)
    .maybeSingle();
  if (trashedDrw?.drawing_number && trashedDrw?.project_id) {
    const { data: conflict } = await supabaseAdmin
      .from("dmac_drawings")
      .select("id")
      .eq("project_id", trashedDrw.project_id)
      .eq("drawing_number", trashedDrw.drawing_number)
      .is("deleted_at", null)
      .neq("id", trashedDrw.id)
      .maybeSingle();
    if (conflict) {
      return {
        success: false,
        error: `Cannot restore: drawing number "${trashedDrw.drawing_number}" is already used by an active drawing.`,
      };
    }
  }

  const restorePatch = {
    is_deleted: false,
    deleted_at: null,
    deleted_by: null,
    delete_reason: null,
    delete_batch_id: null,
  };

  const { data: batchTasks } = await supabaseAdmin
    .from("tasks")
    .select("id")
    .eq("delete_batch_id", batchId);
  const batchTaskIds = (batchTasks || []).map((t: any) => t.id);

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
    batchTaskIds.length
      ? supabaseAdmin.from("sub_tasks").update({ is_deleted: false, deleted_at: null }).in("task_id", batchTaskIds)
      : Promise.resolve(),
    supabaseAdmin.from("dmac_transmittals").update(restorePatch).eq("delete_batch_id", batchId),
    supabaseAdmin.from("design_transmittals").update(restorePatch).eq("delete_batch_id", batchId),
    supabaseAdmin.from("design_rfis").update(restorePatch).eq("delete_batch_id", batchId),
    supabaseAdmin.from("design_expected_deliverables").update(restorePatch).eq("delete_batch_id", batchId),
  ]);

  await supabaseAdmin
    .from("delete_batches")
    .update({ status: "RESTORED", purged_at: null, purged_by: null })
    .eq("id", batchId);

  return { success: true };
}

/** Atomically restores a trashed or purged Design drawing and all cascaded downstream references. */
export async function restoreDesignTrashBatchAction(
  batchId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await requireSuperAdminForDesignTrash();
    const res = await restoreSingleBatchInternal(batchId);
    if (!res.success) return res;
    revalidatePath("/design");
    revalidatePath("/dashboards");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to restore drawing from trash." };
  }
}

/** Bulk restores multiple trashed or purged Design drawing batches (Super Admin only). */
export async function bulkRestoreDesignTrashBatchesAction(
  batchIds: string[]
): Promise<{
  success: boolean;
  restoredCount: number;
  failed: Array<{ batchId: string; error: string }>;
  error?: string;
}> {
  try {
    await requireSuperAdminForDesignTrash();
    const uniqueIds = Array.from(new Set((batchIds || []).filter((id) => typeof id === "string" && id.trim())));
    if (uniqueIds.length === 0) {
      return { success: false, restoredCount: 0, failed: [], error: "No drawings selected." };
    }

    let restoredCount = 0;
    const failed: Array<{ batchId: string; error: string }> = [];

    for (const batchId of uniqueIds) {
      try {
        const res = await restoreSingleBatchInternal(batchId);
        if (res.success) {
          restoredCount += 1;
        } else {
          failed.push({ batchId, error: res.error || "Restore failed." });
        }
      } catch (err: any) {
        failed.push({ batchId, error: err?.message || "Restore failed." });
      }
    }

    if (restoredCount > 0) {
      revalidatePath("/design");
      revalidatePath("/dashboards");
    }

    return {
      success: restoredCount > 0,
      restoredCount,
      failed,
      error: restoredCount === 0 && failed.length > 0 ? failed[0].error : undefined,
    };
  } catch (err: any) {
    return {
      success: false,
      restoredCount: 0,
      failed: [],
      error: err?.message || "Failed to restore selected drawings.",
    };
  }
}

async function purgeSingleBatchInternal(
  batchId: string,
  actorId: string
): Promise<{ success: boolean; error?: string }> {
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

  const now = new Date().toISOString();
  const { data: batchTasks } = await supabaseAdmin
    .from("tasks")
    .select("id")
    .eq("delete_batch_id", batchId);
  const batchTaskIds = (batchTasks || []).map((t: any) => t.id);

  // Ensure every cascaded entity remains soft-deleted before marking batch PURGED
  await Promise.all([
    supabaseAdmin
      .from("dmac_drawings")
      .update({ deleted_at: now, delete_batch_id: batchId })
      .eq("id", batch.root_entity_id)
      .is("deleted_at", null),
    supabaseAdmin
      .from("drawing_coordination_tracker")
      .update({ is_deleted: true, deleted_at: now })
      .eq("delete_batch_id", batchId)
      .eq("is_deleted", false),
    supabaseAdmin
      .from("tasks")
      .update({ is_deleted: true, deleted_at: now })
      .eq("delete_batch_id", batchId)
      .eq("is_deleted", false),
    batchTaskIds.length
      ? supabaseAdmin
          .from("sub_tasks")
          .update({ is_deleted: true, deleted_at: now })
          .in("task_id", batchTaskIds)
          .eq("is_deleted", false)
      : Promise.resolve(),
  ]);

  const { error: updateErr } = await supabaseAdmin
    .from("delete_batches")
    .update({ status: "PURGED", purged_at: now, purged_by: actorId })
    .eq("id", batchId);
  if (updateErr) throw updateErr;

  return { success: true };
}

/**
 * Moves a trashed Design drawing batch into Purged Records ('PURGED').
 * Purged records remain completely hidden everywhere in the app (and free up the drawing number)
 * while staying accessible exclusively in Purged Records until restored by a Super Admin.
 */
export async function purgeDesignTrashBatchAction(
  batchId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const user = await requireSuperAdminForDesignTrash();
    const res = await purgeSingleBatchInternal(batchId, user.id);
    if (!res.success) return res;
    revalidatePath("/design");
    revalidatePath("/dashboards");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to purge drawing." };
  }
}

/** Bulk moves multiple trashed Design drawing batches into Purged Records ('PURGED') (Super Admin only). */
export async function bulkPurgeDesignTrashBatchesAction(
  batchIds: string[]
): Promise<{
  success: boolean;
  purgedCount: number;
  failed: Array<{ batchId: string; error: string }>;
  error?: string;
}> {
  try {
    const user = await requireSuperAdminForDesignTrash();
    const uniqueIds = Array.from(new Set((batchIds || []).filter((id) => typeof id === "string" && id.trim())));
    if (uniqueIds.length === 0) {
      return { success: false, purgedCount: 0, failed: [], error: "No drawings selected." };
    }

    let purgedCount = 0;
    const failed: Array<{ batchId: string; error: string }> = [];

    for (const batchId of uniqueIds) {
      try {
        const res = await purgeSingleBatchInternal(batchId, user.id);
        if (res.success) {
          purgedCount += 1;
        } else {
          failed.push({ batchId, error: res.error || "Purge failed." });
        }
      } catch (err: any) {
        failed.push({ batchId, error: err?.message || "Purge failed." });
      }
    }

    if (purgedCount > 0) {
      revalidatePath("/design");
      revalidatePath("/dashboards");
    }

    return {
      success: purgedCount > 0,
      purgedCount,
      failed,
      error: purgedCount === 0 && failed.length > 0 ? failed[0].error : undefined,
    };
  } catch (err: any) {
    return {
      success: false,
      purgedCount: 0,
      failed: [],
      error: err?.message || "Failed to purge selected drawings.",
    };
  }
}
