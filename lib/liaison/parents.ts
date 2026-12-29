import { supabaseAdmin } from "@/lib/supabase/service_role";
import { batchParentIds, earliestStart } from "@/lib/liaison/schedule-batch";

export interface LatestParent {
  id: string;
  case_no: string;
  title: string;
  start_date: string | null;
  end_date: string | null;
  /** First day the milestone itself and its stages may start. */
  min_start: string | null;
}

type ParentLinks = { parent_case_id?: string | null; parent_case_ids?: string[] | null; start_date?: string | null };

/** The milestone's parents that still exist, and the one that ends last: that one sets the minimum start date. */
export async function loadParents(row: ParentLinks): Promise<{ ids: string[]; latest: LatestParent | null }> {
  const linked = batchParentIds({ parent_case_id: row.parent_case_id ?? null, parent_case_ids: row.parent_case_ids ?? undefined }).map(String);
  if (!linked.length) return { ids: [], latest: null };
  const { data, error } = await supabaseAdmin
    .from("liaison_cases")
    .select("id, case_no, title, start_date, end_date, target_date")
    .in("id", linked)
    .eq("is_deleted", false);
  if (error) throw new Error(error.message);
  const found = new Map((data || []).map((p) => [String(p.id), p]));
  let latest: LatestParent | null = null;
  for (const id of linked) {
    const p = found.get(id);
    if (!p) continue;
    const end = (p.end_date || p.target_date || p.start_date || null) as string | null;
    if (latest && (!end || (latest.end_date && end <= latest.end_date))) continue;
    latest = {
      id,
      case_no: String(p.case_no),
      title: String(p.title),
      start_date: p.start_date ? String(p.start_date) : null,
      end_date: end,
      min_start: end ? earliestStart(end, row.start_date) : null,
    };
  }
  return { ids: linked.filter((id) => found.has(id)), latest };
}

/** Takes deleted milestones out of the parent lists of others, when they are deleted for good. */
export async function unlinkParent(caseId: string): Promise<void> {
  const { data } = await supabaseAdmin.from("liaison_cases").select("id, parent_case_id, parent_case_ids").or(`parent_case_id.eq.${caseId},parent_case_ids.cs.{${caseId}}`);
  for (const c of data || []) {
    const left = batchParentIds({ parent_case_id: c.parent_case_id ?? null, parent_case_ids: c.parent_case_ids ?? undefined }).map(String).filter((id) => id !== caseId);
    await supabaseAdmin.from("liaison_cases").update({ parent_case_id: left[0] || null, parent_case_ids: left }).eq("id", c.id);
  }
}
