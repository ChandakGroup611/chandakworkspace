import { supabaseAdmin } from "@/lib/supabase/service_role";
import { addDaysYYYYMMDD, formatTenantDate, todayIST } from "@/lib/utils/date-utils";
import { DONE_STATUSES, HOD_EMAIL_EVENTS, HOD_EMAIL_FIELDS, type HodEmailSchedule } from "@/lib/hod-meet/constants";

/**
 * Email alerts an admin builds in Settings (hod_email_rules). Run from the module's job loop every
 * 10 minutes (lib/hod-meet/reminders.ts). Each rule picks its tasks (an event plus filters), its people,
 * the task details to show, its own subject and message, and when it goes out. Everyone gets one
 * message per round listing their tasks. Email goes out only while email alerts are on in Settings;
 * otherwise, and for rules set to in-app only, people get the in-app notice alone.
 */

export interface HodEmailRuleRow {
  id: string;
  name: string;
  is_active: boolean;
  event: string;
  event_days: number | null;
  filters: { projects?: string[]; statuses?: string[]; priorities?: string[] };
  recipients: { roles?: string[]; people?: string[]; skip_actor?: boolean };
  fields: string[];
  subject: string;
  body: string;
  schedule: HodEmailSchedule;
  channel: "both" | "app";
  last_run_at: string | null;
  created_at: string;
  updated_at: string;
}

type Item = { task_id: string; change?: string | null; actor_id?: string | null; actor_name?: string | null };
type Task = {
  id: string;
  code: string;
  title: string;
  status: string;
  priority: string;
  project_id: string;
  tasklist_id: string | null;
  owner_id: string | null;
  created_by: string | null;
  start_date: string | null;
  due_date: string | null;
  original_due_date: string | null;
};

const IST = 5.5 * 3600 * 1000;
const MAX_LINES = 150;

function istParts(now: Date) {
  const d = new Date(now.getTime() + IST);
  return { day: d.getUTCDay(), hm: `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`, date: d.toISOString().slice(0, 10) };
}

/** True when the rule should go out in this round. */
export function ruleIsDue(rule: Pick<HodEmailRuleRow, "schedule" | "last_run_at">, now: Date): boolean {
  const s = rule.schedule || { mode: "instant" };
  if (s.mode === "instant") return true;
  const n = istParts(now);
  if (n.hm < (s.time || "09:00")) return false;
  if (s.mode === "weekly" && n.day !== (s.day ?? 1)) return false;
  const last = rule.last_run_at ? istParts(new Date(rule.last_run_at)).date : null;
  return last !== n.date;
}

async function inChunks<T>(ids: string[], read: (part: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 200) out.push(...(await read(ids.slice(i, i + 200))));
  return out;
}

/** The tasks a rule picks up, with what changed when the event is a change. */
async function collectItems(rule: HodEmailRuleRow, since: string, now: Date): Promise<Item[]> {
  const ev = rule.event;
  const until = now.toISOString();
  const kind = HOD_EMAIL_EVENTS.find((e) => e.id === ev)?.kind;
  if (kind === "change") {
    if (ev === "update_posted") {
      const { data } = await supabaseAdmin.from("hod_task_comments").select("task_id, body, author_id, author_name").eq("is_deleted", false).gt("created_at", since).lte("created_at", until).order("created_at").limit(2000);
      return (data || []).map((c: { task_id: string; body: string; author_id: string | null; author_name: string | null }) => ({ task_id: c.task_id, change: `Update: ${String(c.body || "").slice(0, 300)}`, actor_id: c.author_id, actor_name: c.author_name }));
    }
    let q = supabaseAdmin.from("hod_task_activity").select("task_id, action, field, old_value, new_value, actor_id, actor_name").gt("created_at", since).lte("created_at", until).order("created_at").limit(2000);
    if (ev === "task_created") q = q.eq("action", "created");
    else if (ev === "status_changed" || ev === "task_closed") q = q.eq("action", "changed").eq("field", "Status");
    else if (ev === "due_changed") q = q.eq("action", "changed").ilike("field", "%due%");
    else if (ev === "owner_changed") q = q.eq("field", "Owner");
    const { data } = await q;
    return (data || [])
      .filter((a: { new_value: string | null }) => ev !== "task_closed" || DONE_STATUSES.includes(String(a.new_value)))
      .map((a: { task_id: string; action: string; field: string | null; old_value: string | null; new_value: string | null; actor_id: string | null; actor_name: string | null }) => ({
        task_id: a.task_id,
        change: ev === "task_created" ? "Added" : `${a.field || "Changed"}: ${a.old_value || "—"} → ${a.new_value || "—"}`,
        actor_id: a.actor_id,
        actor_name: a.actor_name,
      }));
  }
  // state events: the open tasks that match today
  const today = todayIST();
  const open = (q: ReturnType<typeof base>) => q.not("status", "in", `(${DONE_STATUSES.map((s) => `"${s}"`).join(",")})`);
  const base = () => supabaseAdmin.from("hod_tasks").select("id").eq("is_deleted", false);
  const ids: string[] = [];
  const page = async (build: () => ReturnType<typeof base>) => {
    for (let from = 0; from < 10000; from += 1000) {
      const { data } = await build().range(from, from + 999);
      (data || []).forEach((r: { id: string }) => ids.push(r.id));
      if (!data || data.length < 1000) break;
    }
  };
  const days = Math.max(1, Math.min(365, rule.event_days || (ev === "no_update" ? 7 : 3)));
  if (ev === "overdue") await page(() => open(base()).lt("due_date", today));
  else if (ev === "due_today") await page(() => open(base()).or(`original_due_date.eq.${today},and(original_due_date.is.null,due_date.eq.${today})`));
  else if (ev === "due_soon") await page(() => open(base()).gte("due_date", today).lte("due_date", addDaysYYYYMMDD(today, days) || today));
  else if (ev === "due_today_updated") await page(() => open(base()).not("original_due_date", "is", null).eq("due_date", today));
  else if (ev === "due_soon_updated") await page(() => open(base()).not("original_due_date", "is", null).gte("due_date", today).lte("due_date", addDaysYYYYMMDD(today, days) || today));
  else if (ev === "no_due_date") await page(() => open(base()).is("due_date", null));
  else if (ev === "no_update") {
    await page(() => open(base()));
    const cutoff = new Date(now.getTime() - days * 86400000).toISOString();
    const recent = new Set(
      (await inChunks(ids, async (part) => (await supabaseAdmin.from("hod_task_comments").select("task_id").eq("is_deleted", false).gte("created_at", cutoff).in("task_id", part)).data || [])).map((c: { task_id: string }) => c.task_id),
    );
    return ids.filter((id) => !recent.has(id)).map((task_id) => ({ task_id, change: `No update for ${days} days or more` }));
  }
  return ids.map((task_id) => ({ task_id }));
}

/**
 * Builds each person's message for a rule. onlyUser sends everything to that one person (the "Send a test
 * to me" button), whoever the rule's people are.
 */
export async function buildRuleMessages(rule: HodEmailRuleRow, since: string, now: Date, onlyUser?: string): Promise<{ userId: string; title: string; message: string; link: string; count: number }[]> {
  const items = await collectItems(rule, since, now);
  if (!items.length) return [];
  const taskIds = Array.from(new Set(items.map((i) => i.task_id)));
  const tasks = new Map<string, Task>();
  (await inChunks(taskIds, async (part) => (await supabaseAdmin.from("hod_tasks").select("id, code, title, status, priority, project_id, tasklist_id, owner_id, created_by, start_date, due_date, original_due_date").eq("is_deleted", false).in("id", part)).data || [])).forEach((t: Task) => tasks.set(t.id, t));
  const f = rule.filters || {};
  const keep = (t: Task | undefined): t is Task =>
    !!t && (!f.projects?.length || f.projects.includes(t.project_id)) && (!f.statuses?.length || f.statuses.includes(t.status)) && (!f.priorities?.length || f.priorities.includes(t.priority));
  const matched = items.filter((i) => keep(tasks.get(i.task_id)));
  if (!matched.length) return [];
  const used = Array.from(new Set(matched.map((i) => i.task_id)));
  const roles = new Set(rule.recipients?.roles || []);
  const fields = (rule.fields?.length ? rule.fields : ["code", "title", "status", "due_date"]).filter((x) => HOD_EMAIL_FIELDS.some((d) => d.id === x));

  const projectIds = Array.from(new Set(used.map((id) => tasks.get(id)!.project_id)));
  const listIds = Array.from(new Set(used.map((id) => tasks.get(id)!.tasklist_id).filter(Boolean))) as string[];
  const [projects, lists, helpers, followers, latest] = await Promise.all([
    supabaseAdmin.from("hod_projects").select("id, name, owner_id").in("id", projectIds),
    listIds.length ? supabaseAdmin.from("hod_tasklists").select("id, name").in("id", listIds) : Promise.resolve({ data: [] }),
    roles.has("co_owners") ? inChunks(used, async (p) => (await supabaseAdmin.from("hod_task_helpers").select("task_id, user_id").in("task_id", p)).data || []) : Promise.resolve([]),
    roles.has("followers") ? inChunks(used, async (p) => (await supabaseAdmin.from("hod_task_followers").select("task_id, user_id").in("task_id", p)).data || []) : Promise.resolve([]),
    fields.includes("last_update") ? inChunks(used, async (p) => (await supabaseAdmin.from("hod_task_comments").select("task_id, body, created_at").eq("is_deleted", false).in("task_id", p).order("created_at", { ascending: false })).data || []) : Promise.resolve([]),
  ]);
  const projectOf = new Map((projects.data || []).map((p: { id: string; name: string; owner_id: string | null }) => [p.id, p]));
  const listName = new Map(((lists.data || []) as { id: string; name: string }[]).map((l) => [l.id, l.name]));
  const lastUpdate = new Map<string, string>();
  (latest as { task_id: string; body: string }[]).forEach((c) => !lastUpdate.has(c.task_id) && lastUpdate.set(c.task_id, String(c.body || "").slice(0, 200)));
  const byTask = (rows: { task_id: string; user_id: string }[]) => {
    const m = new Map<string, string[]>();
    rows.forEach((r) => m.set(r.task_id, [...(m.get(r.task_id) || []), r.user_id]));
    return m;
  };
  const helperOf = byTask(helpers as { task_id: string; user_id: string }[]);
  const followerOf = byTask(followers as { task_id: string; user_id: string }[]);

  // who can see which project: only people with this module, inside their project scope
  const { data: access } = await supabaseAdmin.from("user_module_access").select("user_id, scope").eq("module_code", "HOD_MEET");
  const scopeOf = new Map<string, { type?: string; project_ids?: string[] } | null>();
  (access || []).forEach((a: { user_id: string; scope: { type?: string; project_ids?: string[] } | null }) => scopeOf.set(a.user_id, a.scope));
  const canSee = (userId: string, projectId: string) => {
    if (onlyUser) return true;
    if (!scopeOf.has(userId)) return false;
    const sc = scopeOf.get(userId);
    if (!sc || sc.type === "all" || !Array.isArray(sc.project_ids)) return sc?.type !== "none";
    return sc.project_ids.map(String).includes(projectId);
  };

  const ownerIds = Array.from(new Set(used.map((id) => tasks.get(id)!.owner_id).filter(Boolean))) as string[];
  const names = new Map<string, string>();
  const allPeople = Array.from(new Set([...ownerIds, ...(rule.recipients?.people || []), ...(onlyUser ? [onlyUser] : [])]));
  (await inChunks(allPeople, async (p) => (await supabaseAdmin.from("user_master").select("id, full_name").in("id", p)).data || [])).forEach((u: { id: string; full_name: string | null }) => names.set(u.id, u.full_name || ""));

  const perUser = new Map<string, Item[]>();
  const add = (userId: string | null | undefined, item: Item, projectId: string) => {
    if (!userId) return;
    if (!onlyUser && rule.recipients?.skip_actor !== false && item.actor_id === userId) return;
    if (!canSee(userId, projectId)) return;
    const list = perUser.get(userId) || [];
    if (!list.some((x) => x.task_id === item.task_id && x.change === item.change)) list.push(item);
    perUser.set(userId, list);
  };
  for (const item of matched) {
    const t = tasks.get(item.task_id)!;
    if (onlyUser) {
      add(onlyUser, item, t.project_id);
      continue;
    }
    if (roles.has("owner")) add(t.owner_id, item, t.project_id);
    if (roles.has("co_owners")) (helperOf.get(t.id) || []).forEach((u) => add(u, item, t.project_id));
    if (roles.has("followers")) (followerOf.get(t.id) || []).forEach((u) => add(u, item, t.project_id));
    if (roles.has("creator")) add(t.created_by, item, t.project_id);
    if (roles.has("project_owner")) add(projectOf.get(t.project_id)?.owner_id, item, t.project_id);
    (rule.recipients?.people || []).forEach((u) => add(u, item, t.project_id));
  }

  const today = todayIST();
  const value = (fid: string, t: Task, i: Item): string => {
    switch (fid) {
      case "code": return t.code;
      case "title": return t.title;
      case "project": return projectOf.get(t.project_id)?.name || "";
      case "tasklist": return t.tasklist_id ? listName.get(t.tasklist_id) || "" : "";
      case "status": return t.status;
      case "priority": return t.priority;
      case "owner": return t.owner_id ? names.get(t.owner_id) || "" : "No owner";
      case "start_date": return t.start_date ? formatTenantDate(t.start_date) : "";
      case "due_date": return t.due_date ? formatTenantDate(t.due_date) : "No due date";
      case "original_due": return t.original_due_date ? formatTenantDate(t.original_due_date) : "";
      case "days_late": {
        if (!t.due_date || DONE_STATUSES.includes(t.status) || t.due_date >= today) return "";
        return `${Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${t.due_date}T00:00:00Z`)) / 86400000)} days late`;
      }
      case "change": return i.change || "";
      case "changed_by": return i.actor_name || "";
      case "last_update": return lastUpdate.get(t.id) || "";
      default: return "";
    }
  };
  const label = (fid: string) => HOD_EMAIL_FIELDS.find((x) => x.id === fid)?.label || fid;
  const out: { userId: string; title: string; message: string; link: string; count: number }[] = [];
  for (const [userId, list] of perUser) {
    const firstProject = projectOf.get(tasks.get(list[0].task_id)!.project_id)?.name || "";
    const fill = (s: string) =>
      String(s || "")
        .replaceAll("{name}", names.get(userId) || "there")
        .replaceAll("{count}", String(list.length))
        .replaceAll("{rule}", rule.name)
        .replaceAll("{date}", formatTenantDate(today))
        .replaceAll("{project}", firstProject);
    const lines = list.slice(0, MAX_LINES).map((i) => {
      const t = tasks.get(i.task_id)!;
      return "• " + fields.map((fid) => [fid, value(fid, t, i)] as const).filter(([, v]) => v).map(([fid, v]) => (fid === "code" || fid === "title" ? v : `${label(fid)}: ${v}`)).join(" · ");
    });
    const more = list.length - MAX_LINES;
    out.push({
      userId,
      title: fill(rule.subject) || rule.name,
      message: [fill(rule.body), lines.join("\n"), more > 0 ? `and ${more} more` : ""].filter(Boolean).join("\n\n"),
      link: list.length === 1 ? `/leadership-action-meeting/tasks/${list[0].task_id}` : "/leadership-action-meeting/tasks",
      count: list.length,
    });
  }
  return out;
}

/** One round: every active rule that is due goes out once, even with several server processes. */
export async function runHodEmailRules(now: Date, emailOn: boolean): Promise<void> {
  const { data: rules, error } = await supabaseAdmin.from("hod_email_rules").select("*").eq("is_active", true).eq("is_deleted", false);
  if (error || !rules?.length) return;
  const { dispatchNotification } = await import("@/lib/actions/notifications");
  for (const rule of rules as HodEmailRuleRow[]) {
    if (!ruleIsDue(rule, now)) continue;
    // claim this round: only the process that moves last_run_at on sends
    let claim = supabaseAdmin.from("hod_email_rules").update({ last_run_at: now.toISOString() }).eq("id", rule.id);
    claim = rule.last_run_at ? claim.eq("last_run_at", rule.last_run_at) : claim.is("last_run_at", null);
    const { data: claimed } = await claim.select("id");
    if (!claimed?.length) continue;
    try {
      const since = rule.last_run_at || rule.updated_at || rule.created_at;
      const messages = await buildRuleMessages(rule, since, now);
      for (const m of messages) {
        await dispatchNotification(m.userId, m.title, m.message, m.link, "HOD_MEET", "HOD_MEET_CUSTOM_ALERT", { _disableEmail: !emailOn || rule.channel === "app" });
      }
      await supabaseAdmin.from("hod_email_rules").update({ last_sent_count: messages.length }).eq("id", rule.id);
    } catch (e) {
      console.warn(`[hod-meet] email rule ${rule.name} failed:`, e);
    }
  }
}
