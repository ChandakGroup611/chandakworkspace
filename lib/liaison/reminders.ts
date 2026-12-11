import { supabaseAdmin } from "@/lib/supabase/service_role";
import { addDaysYYYYMMDD, formatTenantDate, todayIST } from "@/lib/utils/date-utils";

/**
 * Liaison daily reminders, run from the app's own job loop (lib/server/meet-scheduler.ts).
 * Once a day after 09:00 India time, each person gets one in-app notice listing their overdue
 * tasks, tasks due today or tomorrow, and (for case owners and managers) stages behind plan.
 * A lock row in meet_activity_log makes sure it runs once a day across server processes.
 */
const LOCK_ID = "00000000-0000-0000-0000-0000000011a1";

export async function runLiaisonDailyReminders(now = new Date()): Promise<{ skipped?: string; recipients?: number }> {
  const istHour = new Date(now.getTime() + 5.5 * 3600 * 1000).getUTCHours();
  if (istHour < 9) return { skipped: "Before 9 AM" };
  const today = todayIST();
  const dayStart = new Date(`${today}T00:00:00+05:30`).toISOString();
  const { data: done } = await supabaseAdmin
    .from("meet_activity_log")
    .select("id")
    .eq("entity_type", "system")
    .eq("entity_id", LOCK_ID)
    .eq("action", "liaison_reminders")
    .gte("created_at", dayStart)
    .limit(1)
    .maybeSingle();
  if (done) return { skipped: "Already ran today" };
  await supabaseAdmin.from("meet_activity_log").insert({ entity_type: "system", entity_id: LOCK_ID, action: "liaison_reminders", channel: "system" });

  const tomorrow = addDaysYYYYMMDD(today, 1) || today;
  const [{ data: tasks, error }, { data: stages }] = await Promise.all([
    supabaseAdmin.from("liaison_tasks").select("id, task_no, title, owner_id, co_owner_ids, due_date, status").eq("is_deleted", false).neq("status", "Done").lte("due_date", tomorrow),
    supabaseAdmin
      .from("liaison_case_stages")
      .select("seq, name, planned_end, status, kase:liaison_cases(id, case_no, owner_id, manager_id, status, is_deleted)")
      .lt("planned_end", today)
      .not("status", "in", "(Done,Skipped)"),
  ]);
  if (error) {
    console.warn("[liaison-reminders] tasks not read:", error.message);
    return { skipped: error.message };
  }

  type Bucket = { overdue: string[]; soon: string[]; stages: string[] };
  const per = new Map<string, Bucket>();
  const add = (u: string | null | undefined, k: keyof Bucket, line: string) => {
    if (!u) return;
    const b = per.get(u) || { overdue: [], soon: [], stages: [] };
    if (!b[k].includes(line)) b[k].push(line);
    per.set(u, b);
  };
  for (const t of tasks || []) {
    const late = (t.due_date as string) < today;
    const line = `T-${t.task_no} ${t.title} (${late ? `due ${formatTenantDate(t.due_date as string)}` : t.due_date === today ? "due today" : "due tomorrow"})`;
    for (const u of [t.owner_id as string, ...((t.co_owner_ids as string[]) || [])]) add(u, late ? "overdue" : "soon", line);
  }
  for (const s of stages || []) {
    const c = (Array.isArray(s.kase) ? s.kase[0] : s.kase) as { case_no: string; owner_id: string | null; manager_id: string | null; status: string; is_deleted: boolean } | null;
    if (!c || c.is_deleted || c.status === "Closed" || c.status === "Dropped") continue;
    const line = `${c.case_no} stage ${s.seq} ${s.name} (planned by ${formatTenantDate(s.planned_end as string)})`;
    add(c.owner_id, "stages", line);
    add(c.manager_id, "stages", line);
  }

  const { dispatchNotification } = await import("@/lib/actions/notifications");
  let sent = 0;
  for (const [userId, b] of per) {
    const parts = [
      b.overdue.length ? `${b.overdue.length} overdue` : null,
      b.soon.length ? `${b.soon.length} due today or tomorrow` : null,
      b.stages.length ? `${b.stages.length} case stage${b.stages.length > 1 ? "s" : ""} behind plan` : null,
    ].filter(Boolean);
    if (!parts.length) continue;
    const lines = [...b.overdue, ...b.soon, ...b.stages].slice(0, 6);
    const more = b.overdue.length + b.soon.length + b.stages.length - lines.length;
    const link = b.overdue.length ? "/liaison/tasks?owner=me&due=overdue" : b.soon.length ? "/liaison/tasks?owner=me&due=week" : "/liaison/cases";
    try {
      await dispatchNotification(userId, `Liaison today: ${parts.join(", ")}`, lines.join("\n") + (more > 0 ? `\nand ${more} more` : ""), link, "LIAISON", "LIAISON_DAILY_REMINDER", { _disableEmail: true });
      sent += 1;
    } catch (e) {
      console.warn("[liaison-reminders] notice not sent:", e);
    }
  }
  return { recipients: sent };
}
