import { supabaseAdmin } from "@/lib/supabase/service_role";
import { addDaysYYYYMMDD, formatTenantDate, todayIST } from "@/lib/utils/date-utils";
import { REMINDER_LEAD_DAYS } from "@/lib/liaison/constants";

/**
 * Liaison daily reminders, run from the app's own job loop (lib/server/meet-scheduler.ts).
 * Once a day after 09:00 India time, each person gets one notice listing their overdue tasks,
 * tasks whose own reminder falls today (the task's Reminder setting: on the due date, 1 day,
 * 2 days or 1 week before; "None" sends none), stages behind plan (stage owners, case owners and managers),
 * letters past their reply-due date and visit next steps due today or tomorrow. In-app always;
 * by email too when Liaison settings turn email alerts on.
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
  const weekAhead = addDaysYYYYMMDD(today, 7) || today;
  const [{ data: tasks, error }, { data: stages }, { data: letters }, { data: visits }, { data: settings }] = await Promise.all([
    supabaseAdmin.from("liaison_tasks").select("id, task_no, title, owner_id, co_owner_ids, due_date, status, reminder").eq("is_deleted", false).neq("status", "Done").lte("due_date", weekAhead),
    supabaseAdmin
      .from("liaison_case_stages")
      // "*" so this still works before the stage-owner script has run (owner_id then is absent).
      .select("*, kase:liaison_cases(id, case_no, owner_id, manager_id, status, is_deleted)")
      .lt("planned_end", today)
      .not("status", "in", "(Done,Skipped)"),
    supabaseAdmin
      .from("liaison_letters")
      .select("subject, ref_no, reply_due, created_by, kase:liaison_cases(case_no, owner_id, status, is_deleted)")
      .eq("is_deleted", false)
      .eq("status", "Open")
      .lt("reply_due", today),
    supabaseAdmin
      .from("liaison_followups")
      .select("next_action, next_date, created_by, kase:liaison_cases(case_no, owner_id, status, is_deleted)")
      .eq("is_deleted", false)
      .gte("next_date", today)
      .lte("next_date", tomorrow),
    supabaseAdmin.from("liaison_settings").select("email_alerts").eq("id", 1).maybeSingle(),
  ]);
  if (error) {
    console.warn("[liaison-reminders] tasks not read:", error.message);
    return { skipped: error.message };
  }

  type Bucket = { overdue: string[]; soon: string[]; stages: string[]; letters: string[] };
  const per = new Map<string, Bucket>();
  const add = (u: string | null | undefined, k: keyof Bucket, line: string) => {
    if (!u) return;
    const b = per.get(u) || { overdue: [], soon: [], stages: [], letters: [] };
    if (!b[k].includes(line)) b[k].push(line);
    per.set(u, b);
  };
  for (const t of tasks || []) {
    const due = t.due_date as string;
    const late = due < today;
    if (!late) {
      // The task's own reminder: its lead time decides the first day it shows up.
      const lead = REMINDER_LEAD_DAYS[String(t.reminder)];
      if (lead === null || lead === undefined) continue;
      const from = addDaysYYYYMMDD(due, -lead) || due;
      if (today < from) continue;
    }
    const line = `T-${t.task_no} ${t.title} (${late ? `due ${formatTenantDate(due)}` : due === today ? "due today" : due === tomorrow ? "due tomorrow" : `due ${formatTenantDate(due)}`})`;
    for (const u of [t.owner_id as string, ...((t.co_owner_ids as string[]) || [])]) add(u, late ? "overdue" : "soon", line);
  }
  for (const s of stages || []) {
    const c = (Array.isArray(s.kase) ? s.kase[0] : s.kase) as { case_no: string; owner_id: string | null; manager_id: string | null; status: string; is_deleted: boolean } | null;
    if (!c || c.is_deleted || c.status === "Closed" || c.status === "Dropped") continue;
    const line = `${c.case_no} stage ${s.seq} ${s.name} (planned by ${formatTenantDate(s.planned_end as string)})`;
    add(c.owner_id, "stages", line);
    add(c.manager_id, "stages", line);
    add((s as { owner_id?: string | null }).owner_id, "stages", line);
  }

  type CaseRef = { case_no: string; owner_id: string | null; status: string; is_deleted: boolean } | null;
  const live = (k: unknown): CaseRef => {
    const c = (Array.isArray(k) ? k[0] : k) as CaseRef;
    return c && !c.is_deleted && c.status !== "Closed" && c.status !== "Dropped" ? c : null;
  };
  for (const l of letters || []) {
    const c = live(l.kase);
    if (!c) continue;
    const line = `${c.case_no} letter ${l.ref_no ? `${l.ref_no} ` : ""}"${String(l.subject).slice(0, 60)}" (reply was due ${formatTenantDate(l.reply_due as string)})`;
    add(l.created_by as string, "letters", line);
    add(c.owner_id, "letters", line);
  }
  for (const v of visits || []) {
    const c = live(v.kase);
    if (!c || !v.next_action) continue;
    const line = `${c.case_no} next step: ${String(v.next_action).slice(0, 80)} (${v.next_date === today ? "today" : "tomorrow"})`;
    add(v.created_by as string, "soon", line);
  }
  const emailOn = Boolean(settings?.email_alerts);

  const { dispatchNotification } = await import("@/lib/actions/notifications");
  let sent = 0;
  for (const [userId, b] of per) {
    const parts = [
      b.overdue.length ? `${b.overdue.length} overdue` : null,
      b.soon.length ? `${b.soon.length} coming up` : null,
      b.stages.length ? `${b.stages.length} case stage${b.stages.length > 1 ? "s" : ""} behind plan` : null,
      b.letters.length ? `${b.letters.length} letter repl${b.letters.length > 1 ? "ies" : "y"} overdue` : null,
    ].filter(Boolean);
    if (!parts.length) continue;
    const lines = [...b.overdue, ...b.soon, ...b.stages, ...b.letters].slice(0, 6);
    const more = b.overdue.length + b.soon.length + b.stages.length + b.letters.length - lines.length;
    const link = b.overdue.length ? "/liaison/tasks?owner=me&due=overdue" : b.soon.length ? "/liaison/tasks?owner=me&due=week" : "/liaison/cases";
    try {
      await dispatchNotification(userId, `Liaison today: ${parts.join(", ")}`, lines.join("\n") + (more > 0 ? `\nand ${more} more` : ""), link, "LIAISON", "LIAISON_DAILY_REMINDER", { _disableEmail: !emailOn });
      sent += 1;
    } catch (e) {
      console.warn("[liaison-reminders] notice not sent:", e);
    }
  }
  return { recipients: sent };
}
