import { supabaseAdmin } from "@/lib/supabase/service_role";

export interface MilestoneVersionRow {
  id: string;
  case_id: string;
  version_no: number;
  start_date: string | null;
  end_date: string | null;
  target_date: string | null;
  stages_snapshot: {
    stage_id?: string;
    seq: number;
    name: string;
    planned_start: string | null;
    planned_end: string | null;
    status: string | null;
  }[];
  reason: string | null;
  requested_days: number | null;
  approved_days: number | null;
  approved_by: string | null;
  approved_by_name: string | null;
  approved_at: string;
  created_at: string;
}

/** Checks whether a Liaison context belongs to Management or Super Admin (full edit rights on approved milestones). */
export function isLiaisonAdminOrManagement(ctx: {
  roleCode?: string | null;
  permissions?: readonly string[];
}): boolean {
  const rc = String(ctx.roleCode || "").toUpperCase();
  if (["SUPER_ADMIN", "LIAISON_ADMIN", "LIAISON_MANAGEMENT"].includes(rc)) {
    return true;
  }
  return Array.isArray(ctx.permissions) && ctx.permissions.includes("LIAISON_MANAGE");
}

/**
 * Stamps an immutable milestone version snapshot in `public.liaison_milestone_versions`
 * and updates `liaison_cases.current_version_no`.
 * Safe no-op if the migration has not been applied yet.
 */
export async function snapshotMilestoneVersion(params: {
  caseId: string;
  versionNo: number;
  reason?: string | null;
  requestedDays?: number | null;
  approvedDays?: number | null;
  approvedBy?: string | null;
  approvedByName?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const [{ data: c }, { data: stages }] = await Promise.all([
      supabaseAdmin
        .from("liaison_cases")
        .select("id, start_date, end_date, target_date")
        .eq("id", params.caseId)
        .maybeSingle(),
      supabaseAdmin
        .from("liaison_case_stages")
        .select("id, seq, name, planned_start, planned_end, status")
        .eq("case_id", params.caseId)
        .order("seq", { ascending: true }),
    ]);
    if (!c) return { ok: false, error: "Milestone not found." };

    const stagesSnapshot = (stages || []).map((s) => ({
      stage_id: String(s.id),
      seq: Number(s.seq),
      name: String(s.name || ""),
      planned_start: s.planned_start ? String(s.planned_start) : null,
      planned_end: s.planned_end ? String(s.planned_end) : null,
      status: s.status ? String(s.status) : null,
    }));

    const endDate = (c.end_date || c.target_date || null) as string | null;
    const nowIso = new Date().toISOString();

    const { error: insErr } = await supabaseAdmin
      .from("liaison_milestone_versions")
      .upsert(
        {
          case_id: params.caseId,
          version_no: params.versionNo,
          start_date: c.start_date ? String(c.start_date) : null,
          end_date: endDate,
          target_date: (c.target_date || endDate) as string | null,
          stages_snapshot: stagesSnapshot,
          reason: params.reason || null,
          requested_days: params.requestedDays ?? null,
          approved_days: params.approvedDays ?? null,
          approved_by: params.approvedBy || null,
          approved_by_name: params.approvedByName || null,
          approved_at: nowIso,
        },
        { onConflict: "case_id,version_no" }
      );
    if (insErr) {
      console.warn("[liaison_milestone_versions] snapshot skipped:", insErr.message);
      return { ok: false, error: insErr.message };
    }

    await supabaseAdmin
      .from("liaison_cases")
      .update({ current_version_no: params.versionNo, updated_at: nowIso })
      .eq("id", params.caseId);

    return { ok: true };
  } catch (err) {
    console.warn("[liaison_milestone_versions] unexpected error:", err);
    return { ok: false, error: err instanceof Error ? err.message : "Snapshot failed" };
  }
}

/** Fetches the requester's Workspace-level L1/L2/L3 reporting managers from user_master. */
export async function getRequesterManagerChain(requesterId: string): Promise<{
  l1Id: string | null;
  l2Id: string | null;
  l3Id: string | null;
}> {
  if (!requesterId) return { l1Id: null, l2Id: null, l3Id: null };
  const { data } = await supabaseAdmin
    .from("user_master")
    .select("manager_id, level2_manager_id, level3_manager_id")
    .eq("id", requesterId)
    .maybeSingle();
  return {
    l1Id: data?.manager_id ? String(data.manager_id) : null,
    l2Id: data?.level2_manager_id ? String(data.level2_manager_id) : null,
    l3Id: data?.level3_manager_id ? String(data.level3_manager_id) : null,
  };
}

/** Fetches all versions for a given milestone (newest first). */
export async function fetchMilestoneVersionsForCase(caseId: string): Promise<MilestoneVersionRow[]> {
  try {
    const { data, error } = await supabaseAdmin
      .from("liaison_milestone_versions")
      .select("id, case_id, version_no, start_date, end_date, target_date, stages_snapshot, reason, requested_days, approved_days, approved_by, approved_by_name, approved_at, created_at")
      .eq("case_id", caseId)
      .order("version_no", { ascending: false });
    if (error || !data) return [];
    return data as MilestoneVersionRow[];
  } catch {
    return [];
  }
}
