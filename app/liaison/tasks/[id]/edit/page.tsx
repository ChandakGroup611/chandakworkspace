import { redirect } from "next/navigation";

// Liaison tasks were removed (28 Dec 2026): work is tracked on milestones and their stages.
import { supabaseAdmin } from "@/lib/supabase/service_role";

export const dynamic = "force-dynamic";

/** An old task link opens the milestone the task belonged to. */
export default async function LiaisonTaskEditRemoved({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let caseId: string | null = null;
  if (/^[0-9a-f-]{36}$/i.test(id)) {
    // The id may be an old task, or a stage (performance and dashboard rows are stages now).
    const { data: task } = await supabaseAdmin.from("liaison_tasks").select("case_id").eq("id", id).maybeSingle();
    caseId = task?.case_id ? String(task.case_id) : null;
    if (!caseId) {
      const { data: stage } = await supabaseAdmin.from("liaison_case_stages").select("case_id").eq("id", id).maybeSingle();
      caseId = stage?.case_id ? String(stage.case_id) : null;
    }
  }
  redirect(caseId ? `/liaison/cases/${caseId}` : "/liaison/milestones");
}
