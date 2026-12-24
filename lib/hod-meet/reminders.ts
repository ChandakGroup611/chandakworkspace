import { supabaseAdmin } from "@/lib/supabase/service_role";
import { addDaysYYYYMMDD, formatTenantDate, todayIST } from "@/lib/utils/date-utils";
import { DEFAULT_HOD_SETTINGS, DONE_STATUSES } from "@/lib/hod-meet/constants";

/**
 * Chandak HOD Meet daily reminders, run from the app's own job loop (lib/server/meet-scheduler.ts).
 * Once a day after 09:00 India time (Zoho sent its reminders at 09:00 and 10:00):
 *  - each task owner gets one notice listing tasks due in N days (setting, default 3),
 *    due today, and overdue;
 *  - each project owner gets one notice listing tasks in their projects overdue by at least
 *    M days (setting, default 7): the escalation Zoho never had.
 * In-app always; by email too when HOD Meet settings turn email alerts on.
 * A lock row in meet_activity_log makes sure it runs once a day across server processes.
 */
const LOCK_ID = "00000000-0000-0000-0000-0000000011b1";

export async function runHodMeetDailyReminders(now = new Date()): Promise<{ skipped?: string; recipients?: number }> {
  const istHour = new Date(now.getTime() + 5.5 * 3600 * 1000).getUTCHours();
  if (istHour < 9) return { skipped: "Before 9 AM" };
  const { data: settingsRow, error: settingsError } = await supabaseAdmin
    .from("hod_settings")
    .select("reminders_on, email_alerts, remind_days_before, escalate_after_days")
    .eq("id", 1)
    .maybeSingle();
  if (settingsError) return { skipped: settingsError.message }; // tables not there yet
  const settings = { ...DEFAULT_HOD_SETTINGS, ...(settingsRow || {}) };
  if (!settings.reminders_on) return { skipped: "Reminders are off" };

  const today = todayIST();
  const dayStart = new Date(`${today}T00:00:00+05:30`).toISOString();
  const { data: done } = await supabaseAdmin
    .from("meet_activity_log")
    .select("id")
    .eq("entity_type", "system")
    .eq("entity_id", LOCK_ID)
    .eq("action", "hod_meet_reminders")
    .gte("created_at", dayStart)
    .limit(1)
    .maybeSingle();
  if (done) return { skipped: "Already ran today" };
  await supabaseAdmin.from("meet_activity_log").insert({ entity_type: "system", entity_id: LOCK_ID, action: "hod_meet_reminders", channel: "system" });

  const soonDay = addDaysYYYYMMDD(today, settings.remind_days_before) || today;
  const escalateBefore = addDaysYYYYMMDD(today, -settings.escalate_after_days) || today;
  const tasks: { id: string; code: string; title: string; owner_id: string | null; due_date: string; project_id: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseAdmin
      .from("hod_tasks")
      .select("id, code, title, owner_id, due_date, project_id, status")
      .eq("is_deleted", false)
      .not("status", "in", `(${DONE_STATUSES.map((s) => `"${s}"`).join(",")})`)
      .not("due_date", "is", null)
      .lte("due_date", soonDay)
      .range(from, from + 999);
    if (error) return { skipped: error.message };
    tasks.push(...((data || []) as typeof tasks));
    if (!data || data.length < 1000) break;
  }
  const { data: projects } = await supabaseAdmin.from("hod_projects").select("id, name, owner_id, status").eq("is_deleted", false);
  const pmap = new Map((projects || []).map((p: { id: string; name: string; owner_id: string | null; status: string }) => [p.id, p]));

  type Bucket = { overdue: string[]; today: string[]; soon: string[]; escalated: string[] };
  const per = new Map<string, Bucket>();
  const add = (u: string | null | undefined, k: keyof Bucket, line: string) => {
    if (!u) return;
    const b = per.get(u) || { overdue: [], today: [], soon: [], escalated: [] };
    if (!b[k].includes(line)) b[k].push(line);
    per.set(u, b);
  };
  for (const t of tasks) {
    const p = pmap.get(t.project_id);
    if (!p || p.status !== "Active") continue;
    const line = `${t.code} ${t.title} · ${p.name} (due ${formatTenantDate(t.due_date)})`;
    if (t.due_date < today) {
      add(t.owner_id, "overdue", line);
      if (t.due_date <= escalateBefore && p.owner_id && p.owner_id !== t.owner_id) add(p.owner_id, "escalated", line);
    } else if (t.due_date === today) add(t.owner_id, "today", line);
    else if (t.due_date === soonDay) add(t.owner_id, "soon", line);
  }

  const { dispatchNotification } = await import("@/lib/actions/notifications");
  let recipients = 0;
  for (const [userId, b] of per) {
    const parts: string[] = [];
    if (b.overdue.length) parts.push(`${b.overdue.length} overdue`);
    if (b.today.length) parts.push(`${b.today.length} due today`);
    if (b.soon.length) parts.push(`${b.soon.length} due in ${settings.remind_days_before} days`);
    if (b.escalated.length) parts.push(`${b.escalated.length} overdue in your projects`);
    if (!parts.length) continue;
    const all = [
      ...b.today.map((l) => `Due today: ${l}`),
      ...b.soon.map((l) => `Due soon: ${l}`),
      ...b.overdue.map((l) => `Overdue: ${l}`),
      ...b.escalated.map((l) => `Overdue ${settings.escalate_after_days}+ days, owned by someone else: ${l}`),
    ];
    const lines = all.slice(0, 15);
    const more = all.length - lines.length;
    const link = b.overdue.length || b.today.length || b.soon.length ? "/hod-meet/tasks?owner=me" : "/hod-meet/tasks?due=overdue";
    try {
      await dispatchNotification(userId, `HOD Meet today: ${parts.join(", ")}`, lines.join("\n") + (more > 0 ? `\nand ${more} more` : ""), link, "HOD_MEET", "HOD_MEET_DAILY_REMINDER", { _disableEmail: !settings.email_alerts });
      recipients++;
    } catch (e) {
      console.warn("[hod-meet-reminders] notice not sent:", e);
    }
  }
  return { recipients };
}
