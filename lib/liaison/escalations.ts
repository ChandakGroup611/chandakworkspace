import { supabaseAdmin } from "@/lib/supabase/service_role";
import { escalationMarks, type EscalationLevel, type EscalationMarks } from "@/lib/liaison/escalation-rules";

/**
 * Open escalations by milestone or stage id: every project when `projectIds` is null.
 * `ready` is false while the database script for escalations has not been run, and the screens then leave the feature out.
 */
export async function getOpenEscalationMarks(projectIds: string[] | null): Promise<{ ready: boolean; marks: EscalationMarks }> {
  const rows: { case_id: string; stage_id: string | null; level: EscalationLevel }[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabaseAdmin.from("liaison_escalations").select("case_id, stage_id, level").eq("status", "Open").order("id").range(from, from + 999);
    if (projectIds) q = q.in("project_id", projectIds.length ? projectIds : ["00000000-0000-0000-0000-000000000000"]);
    const { data, error } = await q;
    if (error) return { ready: false, marks: {} };
    rows.push(...((data || []) as typeof rows));
    if ((data || []).length < 1000) break;
  }
  return { ready: true, marks: escalationMarks(rows) };
}
