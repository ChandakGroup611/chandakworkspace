import { supabaseAdmin } from "@/lib/supabase/service_role";
import { addDaysYYYYMMDD, formatTenantDate, todayIST } from "@/lib/utils/date-utils";
import { DEFAULT_HOD_SETTINGS, DONE_STATUSES } from "@/lib/hod-meet/constants";

/**
 * Leadership Action Meeting daily reminders, run from the app's own job loop (lib/server/meet-scheduler.ts).
 * Once a day after 09:00 India time (Zoho sent its reminders at 09:00 and 10:00):
 *  - each task owner gets one notice listing tasks due in N days (setting, default 3),
 *    due today, and overdue;
 *  - each owner's reporting manager (user_master.manager_id) gets the tasks overdue by at least
 *    MANAGER_AFTER_DAYS (3), when the manager has Leadership Action Meeting access to that project;
 *  - each project owner gets one notice listing tasks in their projects overdue by at least
 *    M days (setting, default 7): the escalation Zoho never had.
 * In-app always; by email too when Leadership Action Meeting settings turn email alerts on.
 * A row in hod_job_runs makes sure it runs once a day across server processes.
 * Nothing runs while the module is switched off on the platform.
 */
const MANAGER_AFTER_DAYS = 3;

export async function runHodMeetDailyReminders(now = new Date()): Promise<{ skipped?: string; recipients?: number }> {
  // the platform's module switch: off means no reminders, digests or exports
  const { isModuleDisabled } = await import("@/lib/module-gate");
  if (isModuleDisabled("HOD_MEET")) return { skipped: "Module is switched off" };
  const { data: mod } = await supabaseAdmin.from("modules_master").select("is_active").eq("code", "HOD_MEET").maybeSingle();
  if (mod && mod.is_active === false) return { skipped: "Module is switched off" };
  // email alerts an admin built in Settings: checked every round (10 minutes), each on its own schedule
  try {
    const { data: em } = await supabaseAdmin.from("hod_settings").select("email_alerts").eq("id", 1).maybeSingle();
    const { runHodEmailRules } = await import("@/lib/hod-meet/email-rules");
    await runHodEmailRules(now, Boolean(em?.email_alerts));
  } catch {
    // a rule never stops the reminders
  }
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
  // The daily jobs run once a day across server processes: the first to add today's row wins.
  const { error: lockErr } = await supabaseAdmin.from("hod_job_runs").insert({ job: "daily_reminders", run_on: today });
  if (lockErr) return { skipped: lockErr.code === "23505" ? "Already ran today" : lockErr.message };
  try {
    await runHodDigestsAndExports(today, settings.email_alerts !== false);
  } catch {
    // digests never stop the reminders
  }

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

  // Reporting managers, and who may see which project (no alert about a project the reader can't open).
  const ownerIds = Array.from(new Set(tasks.map((t) => t.owner_id).filter(Boolean) as string[]));
  const managerOf = new Map<string, string>();
  for (let i = 0; i < ownerIds.length; i += 200) {
    const { data } = await supabaseAdmin.from("user_master").select("id, manager_id").in("id", ownerIds.slice(i, i + 200));
    (data || []).forEach((u: { id: string; manager_id: string | null }) => u.manager_id && managerOf.set(u.id, u.manager_id));
  }
  const { data: access } = await supabaseAdmin.from("user_module_access").select("user_id, scope").eq("module_code", "HOD_MEET");
  const scopeOf = new Map<string, { type?: string; project_ids?: string[] } | null>();
  (access || []).forEach((a: { user_id: string; scope: { type?: string; project_ids?: string[] } | null }) => scopeOf.set(a.user_id, a.scope));
  const canSee = (userId: string, projectId: string) => {
    if (!scopeOf.has(userId)) return false;
    const sc = scopeOf.get(userId);
    if (!sc || sc.type === "all" || !Array.isArray(sc.project_ids)) return sc?.type !== "none";
    return sc.project_ids.map(String).includes(projectId);
  };
  const managerBefore = addDaysYYYYMMDD(today, -MANAGER_AFTER_DAYS) || today;

  // Mondays: owners whose open tasks have had no weekly check-in for 7 days (needs the check-in columns).
  const checkinDue = new Map<string, number>();
  if (new Date(`${today}T12:00:00Z`).getUTCDay() === 1) {
    const weekAgo = new Date(now.getTime() - 7 * 86400000).toISOString();
    const { data: stale, error: staleErr } = await supabaseAdmin
      .from("hod_tasks")
      .select("owner_id, health_at, project_id")
      .eq("is_deleted", false)
      .not("status", "in", `(${DONE_STATUSES.map((s) => `"${s}"`).join(",")})`)
      .not("owner_id", "is", null)
      .or(`health_at.is.null,health_at.lt.${weekAgo}`)
      .limit(5000);
    if (!staleErr)
      (stale || []).forEach((t: { owner_id: string; project_id: string }) => {
        if (pmap.get(t.project_id)?.status === "Active") checkinDue.set(t.owner_id, (checkinDue.get(t.owner_id) || 0) + 1);
      });
  }

  // Approvals: owners hear about ones past their expected date, and ones expiring within 30 days (needs the approvals table).
  const approvalLines = new Map<string, string[]>();
  {
    const in30 = new Date(now.getTime() + 30 * 86400000).toISOString().slice(0, 10);
    const { data: appr, error: apprErr } = await supabaseAdmin
      .from("hod_approvals")
      .select("approval_type, stage, expected_on, valid_till, owner_id, project_id")
      .eq("is_deleted", false)
      .not("owner_id", "is", null)
      .limit(3000);
    if (!apprErr)
      (appr || []).forEach((a: { approval_type: string; stage: string; expected_on: string | null; valid_till: string | null; owner_id: string; project_id: string }) => {
        const p = pmap.get(a.project_id);
        if (!p || p.status !== "Active") return;
        const pending = !["Approved", "Not needed", "Rejected"].includes(a.stage);
        let line: string | null = null;
        if (a.valid_till && a.valid_till <= in30) line = `${a.approval_type} (${p.name}) ${a.valid_till < today ? "expired" : "expires"} ${a.valid_till}`;
        else if (pending && a.expected_on && a.expected_on < today) line = `${a.approval_type} (${p.name}) was expected by ${a.expected_on}, still ${a.stage.toLowerCase()}`;
        if (line) approvalLines.set(a.owner_id, [...(approvalLines.get(a.owner_id) || []), line]);
      });
  }

  type Bucket = { overdue: string[]; today: string[]; soon: string[]; team: string[]; escalated: string[] };
  const per = new Map<string, Bucket>();
  const add = (u: string | null | undefined, k: keyof Bucket, line: string) => {
    if (!u) return;
    const b = per.get(u) || { overdue: [], today: [], soon: [], team: [], escalated: [] };
    if (!b[k].includes(line)) b[k].push(line);
    per.set(u, b);
  };
  // Zoho reminds every owner of a task, so the other owners (hod_task_helpers) get the same notice
  const others = new Map<string, string[]>();
  const tids = tasks.map((t) => t.id);
  for (let i = 0; i < tids.length; i += 200) {
    const { data: hs } = await supabaseAdmin.from("hod_task_helpers").select("task_id, user_id").in("task_id", tids.slice(i, i + 200));
    (hs || []).forEach((h: { task_id: string; user_id: string }) => others.set(h.task_id, [...(others.get(h.task_id) || []), h.user_id]));
  }
  for (const t of tasks) {
    const p = pmap.get(t.project_id);
    if (!p || p.status !== "Active") continue;
    const ownersOf = [t.owner_id, ...(others.get(t.id) || [])];
    const line = `${t.code} ${t.title} · ${p.name} (due ${formatTenantDate(t.due_date)})`;
    if (t.due_date < today) {
      ownersOf.forEach((u) => add(u, "overdue", line));
      const mgr = t.owner_id ? managerOf.get(t.owner_id) : undefined;
      if (t.due_date <= managerBefore && mgr && mgr !== t.owner_id && canSee(mgr, t.project_id)) add(mgr, "team", line);
      if (t.due_date <= escalateBefore && p.owner_id && p.owner_id !== t.owner_id) add(p.owner_id, "escalated", line);
    } else if (t.due_date === today) ownersOf.forEach((u) => add(u, "today", line));
    else if (t.due_date === soonDay) ownersOf.forEach((u) => add(u, "soon", line));
  }

  const { data: prefs } = await supabaseAdmin.from("hod_settings").select("alert_prefs").eq("id", 1).maybeSingle();
  const reminderMode = String((prefs?.alert_prefs as Record<string, string> | null)?.HOD_MEET_DAILY_REMINDER || "both");
  if (reminderMode === "off") return { skipped: "Daily reminder alerts are off" };
  const { dispatchNotification } = await import("@/lib/actions/notifications");
  let recipients = 0;
  for (const u of checkinDue.keys()) if (!per.has(u)) per.set(u, { overdue: [], today: [], soon: [], team: [], escalated: [] });
  for (const u of approvalLines.keys()) if (!per.has(u)) per.set(u, { overdue: [], today: [], soon: [], team: [], escalated: [] });
  for (const [userId, b] of per) {
    const parts: string[] = [];
    if (b.overdue.length) parts.push(`${b.overdue.length} overdue`);
    if (b.today.length) parts.push(`${b.today.length} due today`);
    if (b.soon.length) parts.push(`${b.soon.length} due in ${settings.remind_days_before} days`);
    if (b.team.length) parts.push(`${b.team.length} overdue in your team`);
    if (b.escalated.length) parts.push(`${b.escalated.length} overdue in your projects`);
    const nCheck = checkinDue.get(userId) || 0;
    if (nCheck) parts.push(`${nCheck} need${nCheck === 1 ? "s" : ""} a weekly check-in`);
    const appr = approvalLines.get(userId) || [];
    if (appr.length) parts.push(`${appr.length} approval${appr.length === 1 ? "" : "s"} to follow up`);
    if (!parts.length) continue;
    const all = [
      ...b.today.map((l) => `Due today: ${l}`),
      ...b.soon.map((l) => `Due soon: ${l}`),
      ...b.overdue.map((l) => `Overdue: ${l}`),
      ...b.team.map((l) => `Overdue ${MANAGER_AFTER_DAYS}+ days, your team: ${l}`),
      ...b.escalated.map((l) => `Overdue ${settings.escalate_after_days}+ days, owned by someone else: ${l}`),
      ...appr.map((l) => `Approval: ${l}`),
    ];
    if (nCheck && all.length === 0) all.push(`Say on track, at risk or blocked on ${nCheck} open task${nCheck === 1 ? "" : "s"}.`);
    const lines = all.slice(0, 15);
    const more = all.length - lines.length;
    const link = appr.length && all.length === appr.length ? "/leadership-action-meeting/approvals?stage=open" : nCheck && all.length === 1 && !b.overdue.length && !b.today.length && !b.soon.length ? "/leadership-action-meeting/tasks?owner=me&health=stale" : b.overdue.length || b.today.length || b.soon.length ? "/leadership-action-meeting/tasks?owner=me" : "/leadership-action-meeting/tasks?due=overdue";
    try {
      await dispatchNotification(userId, `Leadership Action Meeting today: ${parts.join(", ")}`, lines.join("\n") + (more > 0 ? `\nand ${more} more` : ""), link, "HOD_MEET", "HOD_MEET_DAILY_REMINDER", { _disableEmail: !settings.email_alerts || reminderMode === "app" });
      recipients++;
    } catch (e) {
      console.warn("[hod-meet-reminders] notice not sent:", e);
    }
  }
  return { recipients };
}

/**
 * Personal email digests (each person picks off, daily or weekly in Leadership Action Meeting "My alerts") and
 * scheduled exports (a saved task filter sent as a download link daily, weekly on Monday or monthly on the 1st).
 */
async function runHodDigestsAndExports(today: string, emailOn: boolean) {
  const { dispatchNotification } = await import("@/lib/actions/notifications");
  const { data: ap } = await supabaseAdmin.from("hod_settings").select("alert_prefs").eq("id", 1).maybeSingle();
  const modeOf = (id: string) => String((ap?.alert_prefs as Record<string, string> | null)?.[id] || "both");
  const digestMode = modeOf("HOD_MEET_DIGEST");
  const remindMode = modeOf("HOD_MEET_TASK_REMINDER");
  // personal reminders people set on a task ("remind me on 10 Jan")
  if (remindMode !== "off") {
    const { data: rem, error: re } = await supabaseAdmin.from("hod_task_reminders").select("id, task_id, user_id, note").eq("is_deleted", false).is("sent_at", null).lte("remind_on", today).limit(1000);
    if (!re && rem?.length) {
      const ids = Array.from(new Set(rem.map((r: { task_id: string }) => r.task_id)));
      const { data: ts } = await supabaseAdmin.from("hod_tasks").select("id, code, title, due_date, status, is_deleted").in("id", ids);
      const tm = new Map((ts || []).map((t: { id: string; code: string; title: string; due_date: string | null; status: string; is_deleted: boolean }) => [t.id, t]));
      for (const r of rem as { id: string; task_id: string; user_id: string; note: string | null }[]) {
        await supabaseAdmin.from("hod_task_reminders").update({ sent_at: new Date().toISOString() }).eq("id", r.id);
        const t = tm.get(r.task_id);
        if (!t || t.is_deleted) continue;
        await dispatchNotification(r.user_id, `Reminder: ${t.code} ${t.title}`, [r.note, `Status: ${t.status}`, t.due_date ? `Due ${formatTenantDate(t.due_date)}` : "No due date"].filter(Boolean).join("\n"), `/leadership-action-meeting/tasks/${t.id}`, "HOD_MEET", "HOD_MEET_TASK_REMINDER", { _disableEmail: !emailOn || remindMode === "app" });
      }
    }
  }
  const exportMode = modeOf("HOD_MEET_EXPORT");
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  const { data: prefs, error } = await supabaseAdmin.from("hod_user_prefs").select("user_id, digest, digest_day, digest_items, last_digest_on").neq("digest", "off");
  if (!error && prefs?.length && digestMode !== "off") {
    const week = addDaysYYYYMMDD(today, 7) || today;
    for (const p of prefs as { user_id: string; digest: string; digest_day: number; digest_items: string[]; last_digest_on: string | null }[]) {
      if (p.last_digest_on === today) continue;
      if (p.digest === "weekly" && p.digest_day !== dow) continue;
      const { data: mine } = await supabaseAdmin
        .from("hod_tasks")
        .select("code, title, due_date, status")
        .eq("is_deleted", false)
        .eq("owner_id", p.user_id)
        .not("status", "in", `(${DONE_STATUSES.map((s) => `"${s}"`).join(",")})`)
        .limit(2000);
      const rows = (mine || []) as { code: string; title: string; due_date: string | null }[];
      const items = p.digest_items?.length ? p.digest_items : ["overdue", "due_soon", "no_date"];
      const overdue = rows.filter((t) => t.due_date && t.due_date < today);
      const soon = rows.filter((t) => t.due_date && t.due_date >= today && t.due_date <= week);
      const none = rows.filter((t) => !t.due_date);
      const parts: string[] = [];
      const lines: string[] = [];
      if (items.includes("overdue") && overdue.length) {
        parts.push(`${overdue.length} overdue`);
        lines.push("Overdue:", ...overdue.slice(0, 10).map((t) => `${t.code} ${t.title} (due ${formatTenantDate(t.due_date!)})`));
      }
      if (items.includes("due_soon") && soon.length) {
        parts.push(`${soon.length} due in 7 days`);
        lines.push("Due in the next 7 days:", ...soon.slice(0, 10).map((t) => `${t.code} ${t.title} (due ${formatTenantDate(t.due_date!)})`));
      }
      if (items.includes("no_date") && none.length) {
        parts.push(`${none.length} with no due date`);
        lines.push("No due date:", ...none.slice(0, 5).map((t) => `${t.code} ${t.title}`));
      }
      await supabaseAdmin.from("hod_user_prefs").update({ last_digest_on: today }).eq("user_id", p.user_id);
      if (!parts.length) continue;
      await dispatchNotification(p.user_id, `Your Leadership Action Meeting ${p.digest} digest: ${parts.join(", ")}`, lines.join("\n"), "/leadership-action-meeting/tasks?owner=me", "HOD_MEET", "HOD_MEET_DIGEST", { _disableEmail: !emailOn || digestMode === "app" });
    }
  }
  const { data: exps, error: e2 } = await supabaseAdmin.from("hod_scheduled_exports").select("id, user_id, name, query, frequency, last_sent_on").eq("is_deleted", false);
  if (e2 || !exps?.length || exportMode === "off") return;
  const dom = Number(today.slice(8, 10));
  for (const x of exps as { id: string; user_id: string; name: string; query: string; frequency: string; last_sent_on: string | null }[]) {
    if (x.last_sent_on === today) continue;
    if (x.frequency === "weekly" && dow !== 1) continue;
    if (x.frequency === "monthly" && dom !== 1) continue;
    await supabaseAdmin.from("hod_scheduled_exports").update({ last_sent_on: today }).eq("id", x.id);
    const qs = new URLSearchParams(x.query || "");
    qs.set("export", "1");
    await dispatchNotification(x.user_id, `Leadership Action Meeting export ready: ${x.name}`, `Your ${x.frequency} export "${x.name}" is ready. Open the link to download the Excel file with today's data.`, `/leadership-action-meeting/tasks?${qs.toString()}`, "HOD_MEET", "HOD_MEET_EXPORT", { _disableEmail: !emailOn || exportMode === "app" });
  }
}
