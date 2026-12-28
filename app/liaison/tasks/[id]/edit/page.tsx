import { redirect } from "next/navigation";

// Liaison tasks were removed (28 Dec 2026): work is tracked on milestones and their stages.
import { supabaseAdmin } from "@/lib/supabase/service_role";

export const dynamic = "force-dynamic";

/** An old task link opens the milestone the task belonged to. */
export default async function LiaisonTaskEditRemoved({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { data } = /^[0-9a-f-]{36}$/i.test(id)
    ? await supabaseAdmin.from("liaison_tasks").select("case_id").eq("id", id).maybeSingle()
    : { data: null };
  redirect(data?.case_id ? `/liaison/cases/${data.case_id}` : "/liaison/milestones");
}
