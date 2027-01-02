"use server";

/**
 * Leadership Action Meeting server actions.
 *
 * Every read and write runs here with the service role, after a module-wise permission check
 * (canHodMeet) and the person's project scope from user_module_access. Tables have RLS on and no
 * client policies. Every change to a task writes a row to hod_task_activity (insert-only).
 *
 * Rules carried over from Zoho Projects, plus the fixes from the review of 24 Dec 2026:
 *  - 6 statuses; Closed and Cancelled are done. On hold and Cancelled need a reason.
 *  - One accountable owner per task, plus helpers. Owners and helpers must have Leadership Action Meeting
 *    access to the task's project (no silent enrolment).
 *  - The first due date is kept (original_due_date). Every later change needs a reason and is
 *    kept in hod_task_due_changes, so slips are counted.
 *  - The owner of a task can always post updates, change its status and move its due date
 *    (with a reason), whatever their role.
 *  - Project progress follows the project's method: closed share (default), average task progress, or by task weight.
 */

import { cache } from "react";
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { assertFileSecurity } from "@/lib/security/file-guard";
import { getSessionUser } from "@/lib/permissions/authorize";
import { getModuleRole, isSuperAdmin } from "@/lib/permissions/module-access";
import { assertUsersHaveModuleAccess, getModuleScopedUsers } from "@/lib/permissions/module-users";
import { canHodMeet, type HodMeetPermission } from "@/lib/permissions/modules/hod-meet";
import { addDaysYYYYMMDD, todayIST } from "@/lib/utils/date-utils";
import { REPEAT_OPTIONS, cleanTags, HOD_EMAIL_EVENTS, HOD_EMAIL_FIELDS, HOD_EMAIL_RECIPIENTS } from "@/lib/hod-meet/constants";
const EMAIL_CHOICES = { HOD_EMAIL_EVENTS, HOD_EMAIL_FIELDS, HOD_EMAIL_RECIPIENTS };
import { DEFAULT_WEEKLY_OFF, readWeeklyOff, workingDayGap, workingDuration, type HodCalendar, type WeeklyOff } from "@/lib/hod-meet/workdays";
import {
  DEFAULT_HOD_SETTINGS,
  DONE_STATUSES,
  DUE_REASON_TYPES,
  PRIORITIES,
  PROJECT_STATUSES,
  REASON_STATUSES,
  TASK_STATUSES,
  isDone,
  splitDueReason,
  HOD_HEALTH,
  HOD_ALERT_EVENTS,
  DEP_TYPES,
  depLabel,
  APPROVAL_STAGES,
  type HodGroup,
  type HodPerson,
  type HodProjectRow,
  type HodSettings,
  type HodTaskRow,
} from "@/lib/hod-meet/constants";

type Result<T = undefined> = { success: true; data: T } | { success: false; error: string };
const ok = <T,>(data: T): Result<T> => ({ success: true, data });
const fail = (error: string): Result<never> => ({ success: false, error });

const ALL_PERMISSIONS: HodMeetPermission[] = [
  "HOD_MEET_VIEW",
  "HOD_MEET_TASK_CREATE",
  "HOD_MEET_TASK_EDIT",
  "HOD_MEET_TASK_DELETE",
  "HOD_MEET_PROJECT_CREATE",
  "HOD_MEET_PROJECT_EDIT",
  "HOD_MEET_PROJECT_DELETE",
  "HOD_MEET_EXPORT",
  "HOD_MEET_MANAGE",
  "HOD_MEET_AUDIT_VIEW",
];

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const NO_ACCESS = "You do not have access to Leadership Action Meeting.";

/* ------------------------------------------------------------------ */
/* Context: who is asking, what they may do, which projects they see   */
/* ------------------------------------------------------------------ */

export interface HodContext {
  userId: string;
  name: string;
  roleCode: string;
  roleName: string;
  permissions: HodMeetPermission[];
  /** null means every project. */
  projectIds: string[] | null;
}

// One page asks for the context and the settings from many actions at once: work them out once per request.
const loadContext = cache(loadContextUncached);
async function loadContextUncached(): Promise<HodContext | null> {
  const user = await getSessionUser();
  if (!user) return null;
  const [role, superAdmin, profile] = await Promise.all([
    getModuleRole(user.id, "HOD_MEET"),
    isSuperAdmin(user.id),
    supabaseAdmin.from("user_master").select("full_name").eq("id", user.id).maybeSingle(),
  ]);
  if (!role && !superAdmin) return null;
  if (role?.scope?.type === "none") return null;
  // Check HOD_MEET_MANAGE once instead of fanning out 19 redundant can() calls per request
  let granted: HodMeetPermission[];
  if (superAdmin || (await canHodMeet(user.id, "HOD_MEET_MANAGE"))) {
    granted = [...ALL_PERMISSIONS];
  } else {
    const checks = await Promise.all(ALL_PERMISSIONS.map((p) => canHodMeet(user.id, p)));
    granted = ALL_PERMISSIONS.filter((_, i) => checks[i]);
    if (!granted.includes("HOD_MEET_VIEW")) return null;
  }
  // Zoho lets a task have several owners, all with the same rights: the other owners are kept in
  // hod_task_helpers. Held beside the context (not in it) so it never goes to the browser.
  const { data: co } = await supabaseAdmin.from("hod_task_helpers").select("task_id").eq("user_id", user.id).limit(5000);
  const coIds = new Set((co || []).map((r: { task_id: string }) => r.task_id));

  const scope = role?.scope;
  let projectIds: string[] | null;
  if (superAdmin || scope?.type === "all") {
    projectIds = null;
  } else if (!scope) {
    // Fail closed if a non-SuperAdmin role has missing/null scope
    projectIds = [];
  } else if (scope.type === "assigned_only") {
    // Strictly restrict to projects containing tasks owned or co-owned by this user (never fall back to ALL)
    const { data: ownTasks } = await supabaseAdmin
      .from("hod_tasks")
      .select("project_id")
      .eq("is_deleted", false)
      .eq("owner_id", user.id)
      .limit(5000);
    const ids = new Set<string>((ownTasks || []).map((r: { project_id: string }) => String(r.project_id)));
    if (coIds.size > 0) {
      const coArr = Array.from(coIds);
      const chunks: string[][] = [];
      for (let i = 0; i < coArr.length; i += 250) chunks.push(coArr.slice(i, i + 250));
      const res = await Promise.all(
        chunks.map((part) => supabaseAdmin.from("hod_tasks").select("project_id").eq("is_deleted", false).in("id", part))
      );
      res.forEach((r) => (r.data || []).forEach((row: { project_id: string }) => ids.add(String(row.project_id))));
    }
    projectIds = Array.from(ids);
  } else {
    projectIds = Array.isArray(scope.project_ids) ? scope.project_ids.map(String) : [];
  }
  const ctx: HodContext = {
    userId: user.id,
    name: (profile.data?.full_name as string) || user.email,
    roleCode: role?.role_code || (superAdmin ? "SUPER_ADMIN" : "STANDARD"),
    roleName: role?.role_name || (superAdmin ? "Super admin" : "Viewer"),
    permissions: granted,
    projectIds,
  };
  CO_OWNED.set(ctx, coIds);
  return ctx;
}

const CO_OWNED = new WeakMap<HodContext, Set<string>>();
/** The main owner or one of the other owners. */
function ownsTask(ctx: HodContext, t: { id?: unknown; owner_id?: unknown }): boolean {
  return t.owner_id === ctx.userId || isCoOwner(ctx, t.id);
}
/** True when this person is one of the task's other owners. */
function isCoOwner(ctx: HodContext, taskId: unknown): boolean {
  return !!taskId && !!CO_OWNED.get(ctx)?.has(String(taskId));
}

function has(ctx: HodContext, p: HodMeetPermission): boolean {
  return ctx.permissions.includes(p) || ctx.permissions.includes("HOD_MEET_MANAGE");
}

/**
 * Zoho rule kept from the spec: an HOD edits tasks they added or own; project managers and admins
 * (who hold HOD_MEET_PROJECT_EDIT) edit every task in their projects.
 */
function mayEditTask(ctx: HodContext, t: { id?: unknown; owner_id?: unknown; created_by?: unknown }): boolean {
  if (!has(ctx, "HOD_MEET_TASK_EDIT")) return false;
  if (has(ctx, "HOD_MEET_PROJECT_EDIT")) return true;
  return t.owner_id === ctx.userId || t.created_by === ctx.userId || isCoOwner(ctx, t.id);
}

function inScope(ctx: HodContext, projectId: string | null | undefined): boolean {
  if (!projectId) return false;
  return ctx.projectIds === null || ctx.projectIds.includes(String(projectId));
}

export async function getHodContext(): Promise<Result<HodContext>> {
  const ctx = await loadContext();
  return ctx ? ok(ctx) : fail(NO_ACCESS);
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

async function nameMap(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const uniq = Array.from(new Set(ids.filter(Boolean) as string[]));
  const map = new Map<string, string>();
  for (let i = 0; i < uniq.length; i += 200) {
    const { data } = await supabaseAdmin.from("user_master").select("id, full_name, email").in("id", uniq.slice(i, i + 200));
    (data || []).forEach((u: { id: string; full_name: string | null; email: string | null }) => map.set(u.id, u.full_name || u.email || "—"));
  }
  return map;
}

/** Projects the person can see (not deleted), with group names. */
const scopedProjects = cache(scopedProjectsUncached);
async function scopedProjectsUncached(ctx: HodContext) {
  let q = supabaseAdmin
    .from("hod_projects")
    .select("*")
    .eq("is_deleted", false)
    .order("name");
  if (ctx.projectIds !== null) q = q.in("id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data || [];
}

const readGroups = cache(readGroupsUncached);
async function readGroupsUncached(): Promise<HodGroup[]> {
  const { data } = await supabaseAdmin.from("hod_groups").select("id, name, sort_order").eq("is_deleted", false).order("sort_order").order("name");
  return (data || []) as HodGroup[];
}

/** Module audit trail for changes that are not on one task. Ignored until the audit table exists. */
async function audit(ctx: HodContext, area: string, action: string, detail?: string | null, projectId?: string | null) {
  await supabaseAdmin
    .from("hod_audit_log")
    .insert({ area, action, detail: detail || null, project_id: projectId || null, actor_id: ctx.userId, actor_name: ctx.name })
    .then(() => undefined, () => undefined);
}

async function logActivity(taskId: string, ctx: HodContext, action: string, field?: string | null, oldValue?: unknown, newValue?: unknown) {
  const s = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
  await supabaseAdmin.from("hod_task_activity").insert({
    task_id: taskId,
    action,
    field: field || null,
    old_value: s(oldValue),
    new_value: s(newValue),
    actor_id: ctx.userId,
    actor_name: ctx.name,
  });
}

const TASK_COLS =
  "id, code, title, status, priority, project_id, tasklist_id, parent_task_id, owner_id, legacy_owner_names, start_date, due_date, original_due_date, due_change_count, last_due_change_reason, completed_on, updated_at, sort_order, weight, baseline_start, baseline_due, custom, tags, completion_pct, follow_up, team_id, created_by";

type RawTask = {
  id: string;
  code: string;
  title: string;
  status: string;
  priority: string;
  project_id: string;
  tasklist_id: string | null;
  parent_task_id: string | null;
  owner_id: string | null;
  legacy_owner_names: string[] | null;
  start_date: string | null;
  due_date: string | null;
  original_due_date: string | null;
  due_change_count: number | null;
  last_due_change_reason: string | null;
  completed_on: string | null;
  updated_at: string;
  sort_order: number | null;
  weight?: number | null;
  baseline_start?: string | null;
  baseline_due?: string | null;
  custom?: Record<string, unknown> | null;
  tags?: string[] | null;
  completion_pct?: number | null;
  follow_up?: boolean | null;
  team_id?: string | null;
  created_by?: string | null;
};

/* Working-day calendar (needs migration 20261224180000; until then day counts stay in calendar days). */

interface HodCalendars {
  on: boolean;
  patterns: WeeklyOff[];
  byCompany: Map<string, string[]>;
}

const loadCalendars = cache(loadCalendarsUncached);
async function loadCalendarsUncached(): Promise<HodCalendars> {
  const off: HodCalendars = { on: false, patterns: DEFAULT_WEEKLY_OFF, byCompany: new Map() };
  const { data: st, error } = await supabaseAdmin.from("hod_settings").select("weekly_off, working_days_on").eq("id", 1).maybeSingle();
  if (error || !st || st.working_days_on === false) return off;
  const { data: hol } = await supabaseAdmin.from("hod_holidays").select("company_id, holiday_date").eq("is_deleted", false).limit(5000);
  const byCompany = new Map<string, string[]>();
  (hol || []).forEach((h: { company_id: string; holiday_date: string }) => byCompany.set(h.company_id, [...(byCompany.get(h.company_id) || []), h.holiday_date]));
  return { on: true, patterns: readWeeklyOff(st.weekly_off), byCompany };
}

function calendarFor(cals: HodCalendars, companyId: string | null | undefined): HodCalendar {
  return { patterns: cals.patterns, holidays: (companyId && cals.byCompany.get(companyId)) || [] };
}

type TaskDetails = {
  id: string;
  owner_name: string | null;
  helper_names: string[] | null;
  comment_count: number;
  sub_total: number;
  sub_done: number;
  check_total: number;
  check_done: number;
  health: string | null;
  health_note: string | null;
  health_at: string | null;
  repeat_every: string | null;
  tasklist_name: string | null;
  team_name: string | null;
  company_id: string | null;
};

/**
 * Adds what a list shows beside each task (owners, update count, sub-task and checklist progress,
 * working days...). One database call (hod_task_details, migration 20261227140000) instead of about 7;
 * falls back to the separate reads if that function isn't there.
 */
async function decorateTasks(rows: RawTask[], projects: Map<string, { code: string; name: string }>): Promise<HodTaskRow[]> {
  if (!rows.length) return [];
  const [cals, det] = await Promise.all([loadCalendars(), supabaseAdmin.rpc("hod_task_details", { p_ids: rows.map((r) => r.id), p_done: [...DONE_STATUSES] })]);
  if (det.error || !Array.isArray(det.data)) return decorateTasksSlow(rows, projects);
  const today = todayIST();
  const d = new Map((det.data as TaskDetails[]).map((x) => [x.id, x]));
  return rows.map((r) => {
    const x = d.get(r.id);
    const cal = cals.on ? calendarFor(cals, x?.company_id) : null;
    return {
      id: r.id,
      code: r.code,
      title: r.title,
      status: r.status,
      priority: r.priority,
      project_id: r.project_id,
      project_code: projects.get(r.project_id)?.code || "",
      project_name: projects.get(r.project_id)?.name || "",
      tasklist_id: r.tasklist_id,
      tasklist_name: r.tasklist_id ? x?.tasklist_name || null : null,
      parent_task_id: r.parent_task_id,
      owner_id: r.owner_id,
      owner_name: r.owner_id ? x?.owner_name || null : null,
      legacy_owner_names: r.legacy_owner_names || [],
      helper_names: x?.helper_names || [],
      start_date: r.start_date,
      due_date: r.due_date,
      original_due_date: r.original_due_date,
      due_change_count: r.due_change_count || 0,
      last_due_change_reason: r.last_due_change_reason,
      completed_on: r.completed_on,
      updated_at: r.updated_at,
      comment_count: x?.comment_count || 0,
      work_days: cal && r.due_date ? workingDayGap(today, r.due_date, cal) : null,
      work_duration: cal && r.start_date && r.due_date ? workingDuration(r.start_date, r.due_date, cal) : null,
      health: x?.health || null,
      health_note: x?.health_note || null,
      health_at: x?.health_at || null,
      sub_total: x?.sub_total || 0,
      sub_done: x?.sub_done || 0,
      check_total: x?.check_total || 0,
      check_done: x?.check_done || 0,
      repeat_every: x?.repeat_every || null,
      weight: r.weight ?? 1,
      baseline_start: r.baseline_start || null,
      baseline_due: r.baseline_due || null,
      custom: (r.custom as Record<string, string>) || {},
      tags: r.tags || [],
      completion_pct: r.completion_pct ?? null,
      follow_up: !!r.follow_up,
      team_id: r.team_id || null,
      team_name: r.team_id ? x?.team_name || null : null,
    };
  });
}

async function decorateTasksSlow(rows: RawTask[], projects: Map<string, { code: string; name: string }>): Promise<HodTaskRow[]> {
  if (!rows.length) return [];
  const today = todayIST();
  const cals = await loadCalendars();
  const companyOf = new Map<string, string | null>();
  const health = new Map<string, { health: string | null; health_note: string | null; health_at: string | null }>();
  const repeat = new Map<string, string | null>();
  const subs = new Map<string, { total: number; done: number }>();
  const checks = new Map<string, { total: number; done: number }>();
  const bump = (m: Map<string, { total: number; done: number }>, k: string, done: boolean) => {
    const e = m.get(k) || { total: 0, done: 0 };
    e.total++;
    if (done) e.done++;
    m.set(k, e);
  };
  const ids = rows.map((r) => r.id);
  const listIds = Array.from(new Set(rows.map((r) => r.tasklist_id).filter(Boolean) as string[]));
  const helpers: { task_id: string; user_id: string }[] = [];
  const counts = new Map<string, number>();
  const lists = new Map<string, string>();
  // every part and every lookup at the same time (they were one after another: about 14 round trips for 600 tasks)
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += 200) parts.push(ids.slice(i, i + 200));
  const listParts: string[][] = [];
  for (let i = 0; i < listIds.length; i += 200) listParts.push(listIds.slice(i, i + 200));
  const pids = Array.from(new Set(rows.map((r) => r.project_id)));
  await Promise.all([
    cals.on
      ? supabaseAdmin.from("hod_projects").select("id, company_id").in("id", pids).then(({ data: pc }) => (pc || []).forEach((p: { id: string; company_id: string | null }) => companyOf.set(p.id, p.company_id)))
      : Promise.resolve(),
    ...listParts.map((part) => supabaseAdmin.from("hod_tasklists").select("id, name").in("id", part).then(({ data }) => (data || []).forEach((l: { id: string; name: string }) => lists.set(l.id, l.name)))),
    ...parts.map(async (part) => {
      const [h, c, hc, sb, ck, rp] = await Promise.all([
        supabaseAdmin.from("hod_task_helpers").select("task_id, user_id").in("task_id", part),
        supabaseAdmin.from("hod_task_comments").select("task_id").eq("is_deleted", false).in("task_id", part),
        supabaseAdmin.from("hod_tasks").select("id, health, health_note, health_at").in("id", part),
        supabaseAdmin.from("hod_tasks").select("parent_task_id, status").eq("is_deleted", false).in("parent_task_id", part),
        supabaseAdmin.from("hod_task_checklist").select("task_id, is_done").in("task_id", part),
        supabaseAdmin.from("hod_tasks").select("id, repeat_every").in("id", part),
      ]);
      helpers.push(...((h.data || []) as { task_id: string; user_id: string }[]));
      if (!hc.error) (hc.data || []).forEach((x: { id: string; health: string | null; health_note: string | null; health_at: string | null }) => health.set(x.id, x));
      (c.data || []).forEach((x: { task_id: string }) => counts.set(x.task_id, (counts.get(x.task_id) || 0) + 1));
      (sb.data || []).forEach((x: { parent_task_id: string; status: string }) => bump(subs, x.parent_task_id, isDone(x.status)));
      if (!ck.error) (ck.data || []).forEach((x: { task_id: string; is_done: boolean }) => bump(checks, x.task_id, x.is_done));
      if (!rp.error) (rp.data || []).forEach((x: { id: string; repeat_every: string | null }) => repeat.set(x.id, x.repeat_every));
    }),
  ]);
  const names = await nameMap([...rows.map((r) => r.owner_id), ...helpers.map((h) => h.user_id)]);
  const teamIds = Array.from(new Set(rows.map((r) => r.team_id).filter(Boolean))) as string[];
  const teamName = new Map<string, string>();
  if (teamIds.length) {
    const { data: tms } = await supabaseAdmin.from("hod_teams").select("id, name").in("id", teamIds);
    (tms || []).forEach((x: { id: string; name: string }) => teamName.set(x.id, x.name));
  }
  const helperNames = new Map<string, string[]>();
  helpers.forEach((h) => helperNames.set(h.task_id, [...(helperNames.get(h.task_id) || []), names.get(h.user_id) || "—"]));
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    title: r.title,
    status: r.status,
    priority: r.priority,
    project_id: r.project_id,
    project_code: projects.get(r.project_id)?.code || "",
    project_name: projects.get(r.project_id)?.name || "",
    tasklist_id: r.tasklist_id,
    tasklist_name: r.tasklist_id ? lists.get(r.tasklist_id) || null : null,
    parent_task_id: r.parent_task_id,
    owner_id: r.owner_id,
    owner_name: r.owner_id ? names.get(r.owner_id) || null : null,
    legacy_owner_names: r.legacy_owner_names || [],
    helper_names: helperNames.get(r.id) || [],
    start_date: r.start_date,
    due_date: r.due_date,
    original_due_date: r.original_due_date,
    due_change_count: r.due_change_count || 0,
    last_due_change_reason: r.last_due_change_reason,
    completed_on: r.completed_on,
    updated_at: r.updated_at,
    comment_count: counts.get(r.id) || 0,
    work_days: cals.on && r.due_date ? workingDayGap(today, r.due_date, calendarFor(cals, companyOf.get(r.project_id))) : null,
    work_duration: cals.on && r.start_date && r.due_date ? workingDuration(r.start_date, r.due_date, calendarFor(cals, companyOf.get(r.project_id))) : null,
    health: health.get(r.id)?.health || null,
    health_note: health.get(r.id)?.health_note || null,
    health_at: health.get(r.id)?.health_at || null,
    sub_total: subs.get(r.id)?.total || 0,
    sub_done: subs.get(r.id)?.done || 0,
    check_total: checks.get(r.id)?.total || 0,
    check_done: checks.get(r.id)?.done || 0,
    repeat_every: repeat.get(r.id) || null,
    weight: r.weight ?? 1,
    baseline_start: r.baseline_start || null,
    baseline_due: r.baseline_due || null,
    custom: (r.custom as Record<string, string>) || {},
    tags: r.tags || [],
    completion_pct: r.completion_pct ?? null,
    follow_up: !!r.follow_up,
    team_id: r.team_id || null,
    team_name: r.team_id ? teamName.get(r.team_id) || null : null,
  }));
}

/** All non-deleted tasks of the given projects, paged past the 1000-row limit. */
async function tasksOfProjects(projectIds: string[]): Promise<RawTask[]> {
  const out: RawTask[] = [];
  for (let i = 0; i < projectIds.length; i += 100) {
    const part = projectIds.slice(i, i + 100);
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabaseAdmin
        .from("hod_tasks")
        .select(TASK_COLS)
        .eq("is_deleted", false)
        .in("project_id", part)
        .order("sort_order")
        .range(from, from + 999);
      if (error) throw new Error(error.message);
      out.push(...((data || []) as RawTask[]));
      if (!data || data.length < 1000) break;
    }
  }
  return out;
}

/**
 * Counts per project, and progress by the project's method: share of tasks closed (default),
 * average of each main task's progress (its sub-tasks done, or 0/100), or closed share by task weight.
 * Cancelled tasks are left out of progress.
 */
function projectStats(tasks: RawTask[], today: string, projects: { id: string; progress_method?: string | null }[] = []) {
  const method = new Map(projects.map((p) => [p.id, p.progress_method || "count"]));
  const m = new Map<string, { total: number; done: number; open: number; overdue: number; pct: number }>();
  const subs = new Map<string, { n: number; done: number }>();
  tasks.forEach((t) => {
    if (!t.parent_task_id || t.status === "Cancelled") return;
    const x = subs.get(t.parent_task_id) || { n: 0, done: 0 };
    x.n++;
    if (isDone(t.status)) x.done++;
    subs.set(t.parent_task_id, x);
  });
  const acc = new Map<string, { w: number; wd: number; avg: number; avgN: number }>();
  for (const t of tasks) {
    const s = m.get(t.project_id) || { total: 0, done: 0, open: 0, overdue: 0, pct: 0 };
    s.total++;
    if (isDone(t.status)) s.done++;
    else {
      s.open++;
      if (t.due_date && t.due_date < today) s.overdue++;
    }
    m.set(t.project_id, s);
    if (t.status === "Cancelled") continue;
    const a = acc.get(t.project_id) || { w: 0, wd: 0, avg: 0, avgN: 0 };
    const w = t.weight ?? 1;
    a.w += w;
    if (isDone(t.status)) a.wd += w;
    if (!t.parent_task_id) {
      const sb = subs.get(t.id);
      a.avg += isDone(t.status) ? 100 : sb && sb.n ? (sb.done / sb.n) * 100 : 0;
      a.avgN++;
    }
    acc.set(t.project_id, a);
  }
  for (const [pid, s] of m) {
    const a = acc.get(pid);
    const how = method.get(pid) || "count";
    const counted = tasks.filter((t) => t.project_id === pid && t.status !== "Cancelled");
    const doneCount = counted.filter((t) => isDone(t.status)).length;
    s.pct = !a ? 0 : how === "weight" ? (a.w ? Math.round((a.wd / a.w) * 100) : 0) : how === "average" ? (a.avgN ? Math.round(a.avg / a.avgN) : 0) : counted.length ? Math.round((doneCount / counted.length) * 100) : 0;
  }
  return m;
}

/* ------------------------------------------------------------------ */
/* Home                                                                */
/* ------------------------------------------------------------------ */

export interface HodHome {
  context: HodContext;
  open: number;
  overdue: number;
  dueWeek: number;
  noDueDate: number;
  closedMonth: number;
  myOpen: number;
  myOverdue: number;
  overdueByOwner: { owner_id: string | null; name: string; overdue: number; open: number }[];
  groups: { id: string | null; name: string; projects: HodProjectRow[] }[];
  slipped: number;
  lists: {
    mine: HodHomeItem[];
    dueToday: HodHomeItem[];
    myOverdue: HodHomeItem[];
    team: HodHomeItem[];
    /** Open tasks due from today to 7 days ahead, soonest first (Home: "Due this week"). */
    dueWeek: HodHomeItem[];
    milestones: { id: string; name: string; project_id: string; project_name: string; end_date: string | null }[];
  };
  milestonesOpen: number;
  milestonesClosed: number;
  /** Counts for Home's "Needs your action" panel. */
  todo: { myOverdue: number; dueToday: number; noOwner: number; noDueDate: number; followUp: number; veryLate: number };
}

export interface HodHomeItem {
  id: string;
  code: string;
  title: string;
  project_name: string;
  due_date: string | null;
  owner_name?: string | null;
  status?: string;
}

export async function getHodHome(): Promise<Result<HodHome>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  try {
    const today = todayIST();
    const week = addDaysYYYYMMDD(today, 7) || today;
    const monthAgo = addDaysYYYYMMDD(today, -30) || today;
    const [allProjects, groups] = await Promise.all([scopedProjects(ctx), readGroups()]);
    const projects = allProjects.filter((p) => !p.is_archived);
    const tasks = await tasksOfProjects(projects.map((p) => p.id));
    const open = tasks.filter((t) => !isDone(t.status));
    const stats = projectStats(tasks, today, projects);
    const names = await nameMap([...open.map((t) => t.owner_id), ...projects.map((p) => p.owner_id)]);
    const byOwner = new Map<string, { owner_id: string | null; name: string; overdue: number; open: number }>();
    for (const t of open) {
      const key = t.owner_id || `legacy:${(t.legacy_owner_names || [])[0] || "No owner"}`;
      const row = byOwner.get(key) || {
        owner_id: t.owner_id,
        name: t.owner_id ? names.get(t.owner_id) || "—" : `${(t.legacy_owner_names || [])[0] || "No owner"}${t.legacy_owner_names?.length ? " (no account)" : ""}`,
        overdue: 0,
        open: 0,
      };
      row.open++;
      if (t.due_date && t.due_date < today) row.overdue++;
      byOwner.set(key, row);
    }
    const projectRows: HodProjectRow[] = projects.map((p) => {
      const s = stats.get(p.id) || { total: 0, done: 0, open: 0, overdue: 0, pct: 0 };
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        status: p.status,
        group_id: p.group_id,
        group_name: groups.find((g) => g.id === p.group_id)?.name || null,
        owner_id: p.owner_id,
        owner_name: p.owner_id ? names.get(p.owner_id) || null : null,
        start_date: p.start_date,
        end_date: p.end_date,
        stage: p.stage || null,
        ...s,
        progress: s.pct,
      };
    });
    const grouped = [
      ...groups.map((g) => ({ id: g.id as string | null, name: g.name, projects: projectRows.filter((p) => p.group_id === g.id) })),
      { id: null, name: "Not in a group", projects: projectRows.filter((p) => !p.group_id || !groups.some((g) => g.id === p.group_id)) },
    ].filter((g) => g.projects.length > 0);
    const pname = new Map(projects.map((p) => [p.id, p.name as string]));
    const item = (t: RawTask): HodHomeItem => ({ id: t.id, code: t.code, title: t.title, project_name: pname.get(t.project_id) || "", due_date: t.due_date, owner_name: t.owner_id ? names.get(t.owner_id) || null : null, status: t.status });
    const byDue = (a: RawTask, b: RawTask) => (a.due_date || "9999").localeCompare(b.due_date || "9999");
    const mineOpen = open.filter((t) => t.owner_id === ctx.userId || isCoOwner(ctx, t.id)).sort(byDue);
    // my team = people whose reporting manager is me, looked up only among these owners, by id
    const ownerIds = Array.from(new Set(open.map((t) => t.owner_id).filter((x) => x && x !== ctx.userId))) as string[];
    const reports = new Set<string>();
    for (let i = 0; i < ownerIds.length; i += 200) {
      const { data: um } = await supabaseAdmin.from("user_master").select("id, manager_id").in("id", ownerIds.slice(i, i + 200));
      (um || []).forEach((u: { id: string; manager_id: string | null }) => u.manager_id === ctx.userId && reports.add(u.id));
    }
    const pids = projects.map((p) => p.id);
    const msRows: { id: string; name: string; project_id: string; status: string; end_date: string | null; owner_id: string | null }[] = [];
    for (let i = 0; i < pids.length; i += 100) {
      const { data: ms } = await supabaseAdmin.from("hod_milestones").select("id, name, project_id, status, end_date, owner_id").in("project_id", pids.slice(i, i + 100)).eq("is_deleted", false);
      msRows.push(...((ms || []) as typeof msRows));
    }
    const msDone = (s: string) => /complet|closed|done/i.test(s);
    return ok({
      lists: {
        mine: mineOpen.slice(0, 8).map(item),
        dueToday: mineOpen.filter((t) => t.due_date === today).slice(0, 8).map(item),
        myOverdue: mineOpen.filter((t) => t.due_date && t.due_date < today).slice(0, 8).map(item),
        team: open.filter((t) => t.owner_id && reports.has(t.owner_id)).sort(byDue).slice(0, 8).map(item),
        dueWeek: open.filter((t) => t.due_date && t.due_date >= today && t.due_date <= week).sort(byDue).slice(0, 8).map(item),
        milestones: msRows
          .filter((m) => m.owner_id === ctx.userId && !msDone(m.status))
          .sort((a, b) => (a.end_date || "9999").localeCompare(b.end_date || "9999"))
          .slice(0, 8)
          .map((m) => ({ id: m.id, name: m.name, project_id: m.project_id, project_name: pname.get(m.project_id) || "", end_date: m.end_date })),
      },
      milestonesOpen: msRows.filter((m) => !msDone(m.status)).length,
      milestonesClosed: msRows.filter((m) => msDone(m.status)).length,
      todo: {
        myOverdue: mineOpen.filter((t) => t.due_date && t.due_date < today).length,
        dueToday: open.filter((t) => t.due_date === today).length,
        noOwner: open.filter((t) => !t.owner_id && !(t.legacy_owner_names || []).length).length,
        noDueDate: open.filter((t) => !t.due_date).length,
        followUp: open.filter((t) => t.follow_up).length,
        veryLate: open.filter((t) => t.due_date && t.due_date < (addDaysYYYYMMDD(today, -300) || today)).length,
      },
      context: ctx,
      open: open.length,
      overdue: open.filter((t) => t.due_date && t.due_date < today).length,
      dueWeek: open.filter((t) => t.due_date && t.due_date >= today && t.due_date <= week).length,
      noDueDate: open.filter((t) => !t.due_date).length,
      closedMonth: tasks.filter((t) => t.status === "Closed" && t.completed_on && t.completed_on >= monthAgo).length,
      myOpen: mineOpen.length,
      myOverdue: mineOpen.filter((t) => t.due_date && t.due_date < today).length,
      overdueByOwner: Array.from(byOwner.values()).sort((a, b) => b.overdue - a.overdue || b.open - a.open).slice(0, 12),
      groups: grouped,
      slipped: open.filter((t) => (t.due_change_count || 0) > 0).length,
    });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Couldn't load Leadership Action Meeting.");
  }
}

/* ------------------------------------------------------------------ */
/* Projects                                                            */
/* ------------------------------------------------------------------ */

export async function listHodProjects(filters: { group?: string; status?: string; q?: string; stage?: string } = {}): Promise<Result<{ groups: HodGroup[]; rows: HodProjectRow[] }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  try {
    const today = todayIST();
    const [projects, groups] = await Promise.all([scopedProjects(ctx), readGroups()]);
    const tasks = await tasksOfProjects(projects.map((p) => p.id));
    const stats = projectStats(tasks, today, projects);
    const names = await nameMap(projects.map((p) => p.owner_id));
    const q = (filters.q || "").trim().toLowerCase();
    const rows = projects
      .filter((p) => !filters.group || (filters.group === "none" ? !p.group_id : p.group_id === filters.group))
      .filter((p) => (filters.status === "archived" ? p.is_archived : !p.is_archived))
      .filter((p) => !filters.status || filters.status === "all" || filters.status === "archived" || p.status === filters.status)
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q))
      .filter((p) => !filters.stage || (filters.stage === "none" ? !p.stage : p.stage === filters.stage))
      .map((p) => {
        const s = stats.get(p.id) || { total: 0, done: 0, open: 0, overdue: 0, pct: 0 };
        return {
          id: p.id,
          code: p.code,
          name: p.name,
          status: p.status,
          group_id: p.group_id,
          group_name: groups.find((g) => g.id === p.group_id)?.name || null,
          owner_id: p.owner_id,
          owner_name: p.owner_id ? names.get(p.owner_id) || null : null,
          start_date: p.start_date,
          end_date: p.end_date,
          stage: p.stage || null,
          ...s,
          progress: s.pct,
        };
      });
    const msCount = new Map<string, { total: number; open: number }>();
    const rp = rows.map((r) => r.id);
    for (let i = 0; i < rp.length; i += 100) {
      const { data: ms } = await supabaseAdmin.from("hod_milestones").select("project_id, status").in("project_id", rp.slice(i, i + 100)).eq("is_deleted", false);
      (ms || []).forEach((m: { project_id: string; status: string }) => {
        const c = msCount.get(m.project_id) || { total: 0, open: 0 };
        c.total++;
        if (m.status !== "Completed") c.open++;
        msCount.set(m.project_id, c);
      });
    }
    rows.forEach((r) => Object.assign(r, { milestones_total: msCount.get(r.id)?.total || 0, milestones_open: msCount.get(r.id)?.open || 0 }));
    return ok({ groups, rows });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Couldn't load projects.");
  }
}

export interface HodProjectDetail {
  project: HodProjectRow & { description: string | null; progress_method: string; milestone_close_rule: string; baseline_at: string | null; baseline_by_name: string | null };
  tasklists: { id: string; name: string; milestone_id: string | null; sort_order: number }[];
  milestones: { id: string; name: string; status: string; start_date: string | null; end_date: string | null; owner_id: string | null; owner_name: string | null }[];
  tasks: HodTaskRow[];
  /** "task waits for depends_on" links inside the project; empty until the table exists. */
  dependencies: { task_id: string; depends_on_id: string; dep_type?: string; lag_days?: number }[];
  /** Weekly offs and the project company's holidays, for shading the Gantt; null when the working-day calendar is off. */
  calendar: HodCalendar | null;
  can: { addTask: boolean; editProject: boolean; editAnyTask: boolean; deleteTask: boolean; export: boolean };
  groups: HodGroup[];
}

export async function getHodProject(id: string): Promise<Result<HodProjectDetail>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!inScope(ctx, id)) return fail("This project is not in your Leadership Action Meeting projects.");
  const { data: p } = await supabaseAdmin
    .from("hod_projects")
    .select("*")
    .eq("id", id)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!p) return fail("Project not found.");
  const [groups, lists, ms, raw] = await Promise.all([
    readGroups(),
    supabaseAdmin.from("hod_tasklists").select("id, name, milestone_id, sort_order").eq("project_id", id).eq("is_deleted", false).order("sort_order").order("created_at"),
    supabaseAdmin.from("hod_milestones").select("id, name, status, start_date, end_date, owner_id").eq("project_id", id).eq("is_deleted", false).order("sort_order"),
    tasksOfProjects([id]),
  ]);
  const today = todayIST();
  const s = projectStats(raw, today, [p]).get(id) || { total: 0, done: 0, open: 0, overdue: 0, pct: 0 };
  const names = await nameMap([p.owner_id, ...(ms.data || []).map((m: { owner_id: string | null }) => m.owner_id)]);
  const tasks = await decorateTasks(raw, new Map([[p.id, { code: p.code, name: p.name }]]));
  const dependencies: { task_id: string; depends_on_id: string; dep_type?: string; lag_days?: number }[] = [];
  const tids = tasks.map((t) => t.id);
  for (let i = 0; i < tids.length; i += 200) {
    const full = await supabaseAdmin.from("hod_task_dependencies").select("task_id, depends_on_id, dep_type, lag_days").in("task_id", tids.slice(i, i + 200));
    const res = full.error ? await supabaseAdmin.from("hod_task_dependencies").select("task_id, depends_on_id").in("task_id", tids.slice(i, i + 200)) : full;
    const dl = res.data as unknown[] | null;
    if (res.error) break;
    dependencies.push(...((dl || []) as { task_id: string; depends_on_id: string }[]));
  }
  const cals = await loadCalendars();
  return ok({
    dependencies,
    calendar: cals.on ? calendarFor(cals, (p.company_id as string | null) || null) : null,
    project: {
      id: p.id,
      code: p.code,
      name: p.name,
      status: p.status,
      description: p.description,
      group_id: p.group_id,
      group_name: groups.find((g) => g.id === p.group_id)?.name || null,
      owner_id: p.owner_id,
      owner_name: p.owner_id ? names.get(p.owner_id) || null : null,
      start_date: p.start_date,
      end_date: p.end_date,
      stage: p.stage || null,
      progress_method: p.progress_method || "count",
      milestone_close_rule: p.milestone_close_rule || "warn",
      baseline_at: p.baseline_at || null,
      baseline_by_name: p.baseline_by_name || null,
      ...s,
      progress: s.pct,
    },
    tasklists: (lists.data || []) as HodProjectDetail["tasklists"],
    milestones: (ms.data || []).map((m: { id: string; name: string; status: string; start_date: string | null; end_date: string | null; owner_id: string | null }) => ({
      id: m.id,
      name: m.name,
      status: m.status,
      start_date: m.start_date,
      end_date: m.end_date,
      owner_id: m.owner_id,
      owner_name: m.owner_id ? names.get(m.owner_id) || null : null,
    })),
    tasks,
    can: {
      addTask: has(ctx, "HOD_MEET_TASK_CREATE"),
      editProject: has(ctx, "HOD_MEET_PROJECT_EDIT"),
      editAnyTask: has(ctx, "HOD_MEET_TASK_EDIT"),
      deleteTask: has(ctx, "HOD_MEET_TASK_DELETE"),
      export: has(ctx, "HOD_MEET_EXPORT"),
    },
    groups,
  });
}

export interface HodProjectInput {
  name: string;
  code?: string;
  group_id?: string | null;
  status?: string;
  owner_id?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  description?: string | null;
  stage?: string | null;
  progress_method?: string;
  milestone_close_rule?: string;
}

async function nextProjectCode(): Promise<string> {
  const { data } = await supabaseAdmin.from("hod_projects").select("code");
  const max = (data || []).reduce((m: number, r: { code: string }) => {
    const n = Number(/^CG-(\d+)$/.exec(r.code)?.[1] || 0);
    return n > m ? n : m;
  }, 0);
  return `CG-${max + 1}`;
}

export async function saveHodProject(id: string | null, input: HodProjectInput): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (id ? !has(ctx, "HOD_MEET_PROJECT_EDIT") || !inScope(ctx, id) : !has(ctx, "HOD_MEET_PROJECT_CREATE")) return fail("You can't change projects in Leadership Action Meeting.");
  const name = (input.name || "").trim();
  if (!name) return fail("Project name is required.");
  const status = input.status || "Active";
  if (!(PROJECT_STATUSES as readonly string[]).includes(status)) return fail("Pick a valid status.");
  for (const d of [input.start_date, input.end_date]) if (d && !DAY_RE.test(d)) return fail("Dates must be valid.");
  if (input.start_date && input.end_date && input.end_date < input.start_date) return fail("End date is before the start date.");
  if (input.owner_id) {
    const chk = await assertUsersHaveModuleAccess("HOD_MEET", [input.owner_id], { label: "Project owner", entityScope: id ? { projectId: id } : undefined });
    if (!chk.ok) return fail(chk.error);
  }
  const row = {
    name,
    group_id: input.group_id || null,
    status,
    owner_id: input.owner_id || null,
    start_date: input.start_date || null,
    end_date: input.end_date || null,
    description: (input.description || "").trim() || null,
    updated_at: new Date().toISOString(),
  };
  if (input.progress_method !== undefined) {
    if (!["count", "average", "weight"].includes(input.progress_method)) return fail("Pick how progress is counted.");
    Object.assign(row, { progress_method: input.progress_method });
  }
  if (input.milestone_close_rule !== undefined) {
    if (!["allow", "warn", "block"].includes(input.milestone_close_rule)) return fail("Pick a milestone closing rule.");
    Object.assign(row, { milestone_close_rule: input.milestone_close_rule });
  }
  if (input.stage !== undefined) Object.assign(row, { stage: String(input.stage || "").trim().slice(0, 40) || null });
  if (id) {
    const { error } = await supabaseAdmin.from("hod_projects").update(row).eq("id", id);
    if (error) return fail(error.message);
    revalidatePath(`/leadership-action-meeting/projects/${id}`);
    await audit(ctx, "Project", "Edited project", input.name, id);
    return ok({ id });
  }
  const code = (input.code || "").trim() || (await nextProjectCode());
  const prefix = name.replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 4).toUpperCase() || "T";
  const { data, error } = await supabaseAdmin.from("hod_projects").insert({ ...row, code, task_prefix: prefix, created_by: ctx.userId }).select("id").single();
  if (error) return fail(error.message.includes("duplicate") ? "That project code is already used." : error.message);
  revalidatePath("/leadership-action-meeting/projects");
  await audit(ctx, "Project", "Added project", input.name, data.id as string);
  return ok({ id: data.id as string });
}

export async function addHodTaskList(projectId: string, name: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_PROJECT_EDIT") || !inScope(ctx, projectId)) return fail("You can't add task lists to this project.");
  const n = (name || "").trim();
  if (!n) return fail("Task list name is required.");
  const { count } = await supabaseAdmin.from("hod_tasklists").select("id", { count: "exact", head: true }).eq("project_id", projectId);
  const { data, error } = await supabaseAdmin.from("hod_tasklists").insert({ project_id: projectId, name: n, sort_order: (count || 0) + 1 }).select("id").single();
  if (error) return fail(error.message);
  revalidatePath(`/leadership-action-meeting/projects/${projectId}`);
  return ok({ id: data.id as string });
}

export async function saveHodGroup(id: string | null, name: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_PROJECT_CREATE")) return fail("You can't change project groups.");
  const n = (name || "").trim();
  if (!n) return fail("Group name is required.");
  if (id) {
    const { error } = await supabaseAdmin.from("hod_groups").update({ name: n, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) return fail(error.message);
    revalidatePath("/leadership-action-meeting/projects");
    await audit(ctx, "Groups", "Renamed group", name);
    return ok({ id });
  }
  const { count } = await supabaseAdmin.from("hod_groups").select("id", { count: "exact", head: true });
  const { data, error } = await supabaseAdmin.from("hod_groups").insert({ name: n, sort_order: (count || 0) + 1, created_by: ctx.userId }).select("id").single();
  if (error) return fail(error.message);
  revalidatePath("/leadership-action-meeting/projects");
  await audit(ctx, "Groups", "Added group", name);
  return ok({ id: data.id as string });
}

/* ------------------------------------------------------------------ */
/* Lookups for pickers (scoped: only people with access to the project) */
/* ------------------------------------------------------------------ */

export interface HodLookups {
  projects: { id: string; code: string; name: string; group_id: string | null }[];
  groups: HodGroup[];
  people: HodPerson[];
  tasklists: { id: string; name: string }[];
}

export async function getHodLookups(projectId?: string | null): Promise<Result<HodLookups>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const [projects, groups] = await Promise.all([scopedProjects(ctx), readGroups()]);
  let people: HodPerson[] = [];
  let tasklists: { id: string; name: string }[] = [];
  if (projectId && inScope(ctx, projectId)) {
    const [users, lists] = await Promise.all([
      getModuleScopedUsers("HOD_MEET", { entityScope: { projectId } }),
      supabaseAdmin.from("hod_tasklists").select("id, name").eq("project_id", projectId).eq("is_deleted", false).order("sort_order"),
    ]);
    people = users.map((u) => ({ id: u.id, name: u.full_name })).sort((a, b) => a.name.localeCompare(b.name));
    tasklists = (lists.data || []) as { id: string; name: string }[];
  } else {
    const users = await getModuleScopedUsers("HOD_MEET");
    people = users.map((u) => ({ id: u.id, name: u.full_name })).sort((a, b) => a.name.localeCompare(b.name));
  }
  return ok({ projects: projects.map((p) => ({ id: p.id, code: p.code, name: p.name, group_id: p.group_id })), groups, people, tasklists });
}

/* ------------------------------------------------------------------ */
/* Tasks: list                                                         */
/* ------------------------------------------------------------------ */

export interface HodTaskFilters {
  owner?: string; // "me" | "all" | user id
  status?: string; // "open" | "all" | a status
  project?: string;
  group?: string;
  due?: string; // overdue | today | week | none | slipped
  q?: string;
  health?: string; // risk (at risk or blocked) | blocked | stale (no check-in in 7 days)
  team?: string; // team id: tasks owned by or helped by its members
  tag?: string;
  followup?: string; // "1": only tasks marked for follow-up
  priority?: string;
}

export async function listHodTasks(filters: HodTaskFilters = {}): Promise<Result<HodTaskRow[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  try {
    const today = todayIST();
    const week = addDaysYYYYMMDD(today, 7) || today;
    let projects = await scopedProjects(ctx);
    // Custom views can list several values, comma separated (owner, 28 Dec 2026: Zoho-style criteria)
    const many = (v?: string) => String(v || "").split(",").map((x) => x.trim()).filter(Boolean);
    if (filters.group) {
      const gs = new Set(many(filters.group));
      projects = projects.filter((p) => (gs.has("none") && !p.group_id) || (!!p.group_id && gs.has(p.group_id)));
    }
    if (filters.project) {
      const ids = new Set(many(filters.project));
      projects = projects.filter((p) => ids.has(p.id));
    }
    let rows = await tasksOfProjects(projects.map((p) => p.id));
    const status = filters.status || "open";
    if (status === "open") rows = rows.filter((t) => !isDone(t.status));
    else if (status !== "all") {
      const sts = new Set(many(status));
      rows = rows.filter((t) => sts.has(t.status) || (sts.has("open") && !isDone(t.status)));
    }
    const owner = filters.owner || "all";
    let helperTaskIds: Set<string> | null = null;
    if (owner === "following") {
      const { data: f } = await supabaseAdmin.from("hod_task_followers").select("task_id").eq("user_id", ctx.userId);
      const ids = new Set((f || []).map((x: { task_id: string }) => x.task_id));
      rows = rows.filter((t) => ids.has(t.id));
    } else if (owner === "unassigned") {
      rows = rows.filter((t) => !t.owner_id);
    } else if (owner === "created") {
      rows = rows.filter((t) => t.created_by === ctx.userId);
    } else if (owner === "reports") {
      // look up only the owners of these tasks, by id, and keep those who report to me
      const ownerIds = Array.from(new Set(rows.map((t) => t.owner_id).filter(Boolean))) as string[];
      const ids = new Set<string>();
      for (let i = 0; i < ownerIds.length; i += 200) {
        const { data: rep } = await supabaseAdmin.from("user_master").select("id, manager_id").in("id", ownerIds.slice(i, i + 200));
        (rep || []).forEach((r: { id: string; manager_id: string | null }) => r.manager_id === ctx.userId && ids.add(r.id));
      }
      rows = rows.filter((t) => t.owner_id && ids.has(t.owner_id));
    } else if (owner !== "all") {
      const uids = many(owner).map((u) => (u === "me" ? ctx.userId : u));
      const { data: h } = await supabaseAdmin.from("hod_task_helpers").select("task_id").in("user_id", uids);
      helperTaskIds = new Set((h || []).map((x: { task_id: string }) => x.task_id));
      const us = new Set(uids);
      rows = rows.filter((t) => (!!t.owner_id && us.has(t.owner_id)) || helperTaskIds!.has(t.id));
    }
    if (filters.team) {
      const direct = new Set(rows.filter((t) => t.team_id === filters.team).map((t) => t.id));
      const { data: tm } = await supabaseAdmin.from("hod_teams").select("member_ids, lead_id").eq("id", filters.team).maybeSingle();
      const members = new Set([...(((tm?.member_ids as string[]) || []).map(String)), ...(tm?.lead_id ? [String(tm.lead_id)] : [])]);
      const { data: hh } = members.size ? await supabaseAdmin.from("hod_task_helpers").select("task_id").in("user_id", [...members]) : { data: [] };
      const helped = new Set((hh || []).map((x: { task_id: string }) => x.task_id));
      rows = rows.filter((t) => direct.has(t.id) || (t.owner_id && members.has(t.owner_id)) || helped.has(t.id));
    }
    if (filters.due === "overdue") rows = rows.filter((t) => !isDone(t.status) && t.due_date && t.due_date < today);
    else if (filters.due === "today") rows = rows.filter((t) => t.due_date === today);
    else if (filters.due === "week") rows = rows.filter((t) => t.due_date && t.due_date >= today && t.due_date <= week);
    else if (filters.due === "none") rows = rows.filter((t) => !t.due_date);
    else if (filters.due === "slipped") rows = rows.filter((t) => (t.due_change_count || 0) > 0);
    const q = (filters.q || "").trim().toLowerCase();
    if (q) rows = rows.filter((t) => t.title.toLowerCase().includes(q) || t.code.toLowerCase().includes(q) || (t.tags || []).some((g) => g.toLowerCase().includes(q)));
    if (filters.tag) rows = rows.filter((t) => (t.tags || []).some((g) => g.toLowerCase() === filters.tag!.toLowerCase()));
    if (filters.followup === "1") rows = rows.filter((t) => !!t.follow_up);
    if (filters.priority) {
      const ps = new Set(many(filters.priority));
      rows = rows.filter((t) => ps.has(t.priority));
    }
    rows.sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999") || a.code.localeCompare(b.code));
    const pm = new Map(projects.map((p) => [p.id, { code: p.code, name: p.name }]));
    const hasHealthFilter = filters.health === "risk" || filters.health === "blocked" || filters.health === "stale";
    let out = await decorateTasks(hasHealthFilter ? rows : rows.slice(0, 1500), pm);
    if (filters.health === "risk") out = out.filter((t) => t.health === "At risk" || t.health === "Blocked");
    else if (filters.health === "blocked") out = out.filter((t) => t.health === "Blocked");
    else if (filters.health === "stale") out = out.filter((t) => !isDone(t.status) && (!t.health_at || Date.now() - Date.parse(t.health_at) > 7 * 86400000));
    if (hasHealthFilter) out = out.slice(0, 1500);
    return ok(out);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Couldn't load tasks.");
  }
}

/* ------------------------------------------------------------------ */
/* Tasks: one record                                                   */
/* ------------------------------------------------------------------ */

export interface HodTaskDetail {
  task: HodTaskRow & { description: string | null; created_by_name: string | null; created_at: string; milestone_name: string | null; helper_ids: string[] };
  subtasks: HodTaskRow[];
  parent: { id: string; code: string; title: string } | null;
  comments: { id: string; author_name: string; body: string; created_at: string; mine: boolean; edited_at: string | null; file: { id: string; name: string } | null; canChange: boolean }[];
  dueChanges: { id: string; old_date: string | null; new_date: string | null; reason: string; changed_by_name: string | null; changed_at: string }[];
  activity: { id: string; action: string; field: string | null; old_value: string | null; new_value: string | null; actor_name: string | null; created_at: string }[];
  can: { edit: boolean; status: boolean; due: boolean; comment: boolean; delete: boolean; addSubtask: boolean };
  /** True once the weekly check-in columns exist. */
  checkInReady: boolean;
  /** Due-date reason types from the editable master list. */
  reasonTypes: string[];
  repeat: { ready: boolean; every: string | null; until: string | null };
}

export async function getHodTask(id: string): Promise<Result<HodTaskDetail>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: t } = await supabaseAdmin
    .from("hod_tasks")
    .select(`${TASK_COLS}, description, created_by, created_by_name, created_at, milestone_id`)
    .eq("id", id)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!t) return fail("Task not found.");
  if (!inScope(ctx, t.project_id)) return fail("This task is in a project you can't see.");
  const [{ data: p }, { data: helpers }, { data: comments }, { data: dues }, { data: acts }, { data: subs }, { data: ms }, { data: parent }] = await Promise.all([
    supabaseAdmin.from("hod_projects").select("id, code, name").eq("id", t.project_id).maybeSingle(),
    supabaseAdmin.from("hod_task_helpers").select("user_id").eq("task_id", id),
    supabaseAdmin.from("hod_task_comments").select("*").eq("task_id", id).eq("is_deleted", false).order("created_at", { ascending: false }),
    supabaseAdmin.from("hod_task_due_changes").select("id, old_date, new_date, reason, changed_by_name, changed_at").eq("task_id", id).order("changed_at", { ascending: false }),
    supabaseAdmin.from("hod_task_activity").select("id, action, field, old_value, new_value, actor_name, created_at").eq("task_id", id).order("created_at", { ascending: false }).limit(200),
    supabaseAdmin.from("hod_tasks").select(TASK_COLS).eq("parent_task_id", id).eq("is_deleted", false).order("sort_order"),
    t.milestone_id ? supabaseAdmin.from("hod_milestones").select("name").eq("id", t.milestone_id).maybeSingle() : Promise.resolve({ data: null }),
    t.parent_task_id ? supabaseAdmin.from("hod_tasks").select("id, code, title").eq("id", t.parent_task_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const pm = new Map([[t.project_id as string, { code: (p?.code as string) || "", name: (p?.name as string) || "" }]]);
  const [row] = await decorateTasks([t as unknown as RawTask], pm);
  const subtasks = await decorateTasks((subs || []) as RawTask[], pm);
  const helperIds = (helpers || []).map((h: { user_id: string }) => h.user_id);
  const isOwner = ownsTask(ctx, t);
  const isHelper = helperIds.includes(ctx.userId);
  const editor = mayEditTask(ctx, t);
  const { error: healthMissing } = await supabaseAdmin.from("hod_tasks").select("health").eq("id", id).maybeSingle();
  const fileIds = (comments || []).map((c: { file_id?: string | null }) => c.file_id).filter(Boolean) as string[];
  const { data: cf } = fileIds.length ? await supabaseAdmin.from("hod_files").select("id, file_name").in("id", fileIds).eq("is_deleted", false) : { data: [] };
  const fileName = new Map((cf || []).map((f: { id: string; file_name: string }) => [f.id, f.file_name]));
  const adminNow = has(ctx, "HOD_MEET_MANAGE");
  const rp = await supabaseAdmin.from("hod_tasks").select("repeat_every, repeat_until").eq("id", id).maybeSingle();
  return ok({
    checkInReady: !healthMissing,
    repeat: { ready: !rp.error, every: (rp.data?.repeat_every as string | null) || null, until: (rp.data?.repeat_until as string | null) || null },
    reasonTypes: await readReasonTypes(),
    task: {
      ...row,
      description: (t.description as string) || null,
      created_by_name: (t.created_by_name as string) || null,
      created_at: t.created_at as string,
      milestone_name: (ms as { name?: string } | null)?.name || null,
      helper_ids: helperIds,
    },
    subtasks,
    parent: (parent as { id: string; code: string; title: string } | null) || null,
    comments: (comments || []).map((c: { id: string; author_id: string | null; author_name: string | null; body: string; created_at: string; edited_at?: string | null; file_id?: string | null }) => ({
      id: c.id,
      author_name: c.author_name || "—",
      body: c.body,
      created_at: c.created_at,
      mine: c.author_id === ctx.userId,
      edited_at: c.edited_at || null,
      file: c.file_id && fileName.has(c.file_id) ? { id: c.file_id, name: fileName.get(c.file_id)! } : null,
      canChange: adminNow || (c.author_id === ctx.userId && Date.now() - Date.parse(c.created_at) <= 7 * 86400000),
    })),
    dueChanges: (dues || []) as HodTaskDetail["dueChanges"],
    activity: (acts || []) as HodTaskDetail["activity"],
    can: {
      edit: editor,
      status: editor || isOwner || isHelper,
      due: editor || isOwner,
      comment: true,
      delete: has(ctx, "HOD_MEET_TASK_DELETE"),
      addSubtask: (has(ctx, "HOD_MEET_TASK_CREATE") || isOwner) && !t.parent_task_id,
    },
  });
}

/* ------------------------------------------------------------------ */
/* Tasks: create, edit, status, due date, updates, delete              */
/* ------------------------------------------------------------------ */

export interface HodTaskInput {
  project_id: string;
  tasklist_id?: string | null;
  parent_task_id?: string | null;
  title: string;
  description?: string | null;
  status?: string;
  priority?: string;
  owner_id?: string | null;
  helper_ids?: string[];
  start_date?: string | null;
  due_date?: string | null;
  /** Share of the project's progress when it counts by weight (default 1). */
  weight?: number;
  tags?: string[];
  completion_pct?: number | null;
  follow_up?: boolean;
  team_id?: string | null;
  /** Required when an existing task's due date changes. */
  due_reason?: string | null;
  /** Values the editor started from. Fields left as they were are not saved, and a field someone else changed meanwhile comes back as a clash. */
  base?: Partial<Record<string, unknown>>;
  /** Save even though someone else changed the same field. */
  force?: boolean;
  /** New task only: put it just above or below another task in the list order. */
  place?: { near: string; where: "above" | "below" } | null;
}

export interface HodConflict {
  field: string;
  label: string;
  theirs: string;
  yours: string;
}

async function nextTaskCode(projectId: string): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: p } = await supabaseAdmin.from("hod_projects").select("code, task_prefix, next_task_no").eq("id", projectId).single();
    const n = (p?.next_task_no as number) || 1;
    const { data: upd } = await supabaseAdmin.from("hod_projects").update({ next_task_no: n + 1 }).eq("id", projectId).eq("next_task_no", n).select("id");
    if (upd && upd.length) return `${(p?.task_prefix as string) || (p?.code as string) || "T"}-T${n}`;
  }
  throw new Error("Couldn't number the task. Try again.");
}

function validateTaskFields(input: Partial<HodTaskInput>, lists: HodLists, current?: { status?: unknown; priority?: unknown }): string | null {
  if (input.title !== undefined && !input.title.trim()) return "Task title is required.";
  // A status or priority taken off the list stays valid on tasks that already have it.
  if (input.status && input.status !== current?.status && !lists.statuses.includes(input.status)) return "Pick a valid status.";
  if (input.priority && input.priority !== current?.priority && !lists.priorities.includes(input.priority)) return "Pick a valid priority.";
  for (const d of [input.start_date, input.due_date]) if (d && !DAY_RE.test(d)) return "Dates must be valid.";
  if (input.start_date && input.due_date && input.due_date < input.start_date) return "Due date is before the start date.";
  return null;
}

/** Renumbers a project's task order so `id` sits just above or below `near`. */
async function placeTask(projectId: string, id: string, near: string, where: "above" | "below") {
  const rows = (await tasksOfProjects([projectId])).filter((t) => t.id !== id);
  const at = rows.findIndex((t) => t.id === near);
  if (at < 0) return;
  const order = rows.map((t) => t.id);
  order.splice(where === "above" ? at : at + 1, 0, id);
  const cur = new Map(rows.map((t) => [t.id, t.sort_order ?? 0]));
  for (let i = 0; i < order.length; i++) {
    if (cur.get(order[i]) === i + 1) continue;
    await supabaseAdmin.from("hod_tasks").update({ sort_order: i + 1 }).eq("id", order[i]);
  }
}

/** Copy of a task in the same list: title, description, owner, helpers, priority, dates and checklist (ticks cleared). */
export async function cloneHodTask(id: string): Promise<Result<{ id: string; code: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("*").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!t || !inScope(ctx, t.project_id as string)) return fail("Task not found.");
  const { data: hr } = await supabaseAdmin.from("hod_task_helpers").select("user_id").eq("task_id", id);
  const r = await createHodTask(
    {
      project_id: t.project_id as string,
      tasklist_id: t.tasklist_id as string | null,
      parent_task_id: t.parent_task_id as string | null,
      title: `Copy of ${t.title}`.slice(0, 300),
      description: t.description as string | null,
      priority: t.priority as string,
      owner_id: (t.owner_id as string | null) || ctx.userId,
      helper_ids: (hr || []).map((h: { user_id: string }) => h.user_id),
      start_date: t.start_date as string | null,
      due_date: (t.due_date as string | null) || todayIST(),
      place: { near: id, where: "below" },
    },
    { quiet: true },
  );
  if (!r.success) return r;
  const { data: cl } = await supabaseAdmin.from("hod_task_checklist").select("body, sort_order").eq("task_id", id).order("sort_order");
  if (cl?.length) await supabaseAdmin.from("hod_task_checklist").insert(cl.map((c: { body: string; sort_order: number }) => ({ task_id: r.data.id, body: c.body, sort_order: c.sort_order, created_by: ctx.userId })));
  await logActivity(r.data.id, ctx, "created", null, null, `Copied from ${t.code}`);
  return r;
}

export async function createHodTask(input: HodTaskInput, opts: { quiet?: boolean } = {}): Promise<Result<{ id: string; code: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!inScope(ctx, input.project_id)) return fail("This project is not in your Leadership Action Meeting projects.");
  let parentOwner: string | null = null;
  if (input.parent_task_id) {
    const { data: parent } = await supabaseAdmin.from("hod_tasks").select("id, project_id, owner_id, parent_task_id").eq("id", input.parent_task_id).eq("is_deleted", false).maybeSingle();
    if (!parent || parent.project_id !== input.project_id) return fail("Parent task not found.");
    if (parent.parent_task_id) return fail("A sub-task can't have its own sub-tasks.");
    parentOwner = parent.owner_id as string | null;
  }
  if (!has(ctx, "HOD_MEET_TASK_CREATE") && !(parentOwner && parentOwner === ctx.userId)) return fail("You can't add tasks in Leadership Action Meeting.");
  const cfg = await readHodConfig();
  const err = validateTaskFields(input, cfg) || (await outsideProject(cfg, input.project_id, input.start_date, input.due_date));
  if (err) return fail(err);
  const helperIds = Array.from(new Set((input.helper_ids || []).filter((h) => h && h !== input.owner_id)));
  if (!input.owner_id) return fail("Pick an owner.");
  const chk = await assertUsersHaveModuleAccess("HOD_MEET", [input.owner_id, ...helperIds], { entityScope: { projectId: input.project_id }, label: "Owner" });
  if (!chk.ok) return fail(chk.error);
  if (input.tasklist_id) {
    const { data: l } = await supabaseAdmin.from("hod_tasklists").select("project_id").eq("id", input.tasklist_id).maybeSingle();
    if (!l || l.project_id !== input.project_id) return fail("Task list not found in this project.");
  }
  try {
    const code = await nextTaskCode(input.project_id);
    const status = input.status || "Open";
    const { data, error } = await supabaseAdmin
      .from("hod_tasks")
      .insert({
        code,
        project_id: input.project_id,
        tasklist_id: input.tasklist_id || null,
        parent_task_id: input.parent_task_id || null,
        title: input.title.trim(),
        description: (input.description || "").trim() || null,
        status,
        priority: input.priority || "None",
        owner_id: input.owner_id,
        start_date: input.start_date || null,
        due_date: input.due_date,
        original_due_date: input.due_date,
        completed_on: isDone(status) ? todayIST() : null,
        created_by: ctx.userId,
        created_by_name: ctx.name,
        ...(input.weight !== undefined && input.weight !== 1 ? { weight: Math.max(0, Math.min(100, Math.round(Number(input.weight) || 0))) } : {}),
        ...(input.tags && cleanTags(input.tags).length ? { tags: cleanTags(input.tags) } : {}),
        ...(input.completion_pct !== undefined && input.completion_pct !== null && (input.completion_pct as unknown) !== "" ? { completion_pct: Math.max(0, Math.min(100, Math.round(Number(input.completion_pct) || 0))) } : {}),
        ...(input.follow_up ? { follow_up: true } : {}),
        ...(input.team_id ? { team_id: input.team_id } : {}),
      })
      .select("id")
      .single();
    if (error) return fail(error.message);
    if (helperIds.length) await supabaseAdmin.from("hod_task_helpers").insert(helperIds.map((u) => ({ task_id: data.id, user_id: u })));
    if (input.place?.near) await placeTask(input.project_id, data.id as string, input.place.near, input.place.where);
    await logActivity(data.id as string, ctx, "created", null, null, input.title.trim());
    if (!opts.quiet) await alertTaskPeople(data.id as string, ctx, "assigned to you", `${ctx.name} added "${input.title.trim()}", due ${input.due_date}.`, "HOD_MEET_TASK_ASSIGNED");
    revalidatePath(`/leadership-action-meeting/projects/${input.project_id}`);
    return ok({ id: data.id as string, code });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Couldn't add the task.");
  }
}

const FIELD_LABEL: Record<string, string> = {
  title: "Title",
  description: "Description",
  status: "Status",
  priority: "Priority",
  owner_id: "Owner",
  tasklist_id: "Task list",
  start_date: "Start date",
  due_date: "Due date",
  weight: "Weight",
  tags: "Tags",
  completion_pct: "Completion %",
  follow_up: "Follow-up required",
  team_id: "Team",
  parent_task_id: "Sub-task of",
};

/** Full edit (title, owner, helpers, list, dates, priority). Needs HOD_MEET_TASK_EDIT. */
export async function updateHodTask(id: string, input: Partial<HodTaskInput>): Promise<Result<{ conflicts: HodConflict[] }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("*").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!t) return fail("Task not found.");
  if (!inScope(ctx, t.project_id)) return fail("This task is in a project you can't see.");
  if (!mayEditTask(ctx, t)) return fail(has(ctx, "HOD_MEET_TASK_EDIT") ? "You can edit only tasks you added or own." : "You can't edit this task.");
  const patch: Partial<HodTaskInput> = { ...input };
  if (input.base) {
    // keep only what this editor changed, and stop if someone else changed the same field meanwhile
    const norm = (v: unknown) => (Array.isArray(v) ? [...v].map(String).sort().join(",") : v === undefined || v === null || v === "" ? "" : String(v).trim());
    const { data: hr } = await supabaseAdmin.from("hod_task_helpers").select("user_id").eq("task_id", id);
    const nowVals: Record<string, unknown> = { ...t, helper_ids: (hr || []).map((h: { user_id: string }) => h.user_id) };
    const conflicts: { field: string; theirs: unknown; yours: unknown }[] = [];
    for (const k of ["title", "description", "priority", "owner_id", "tasklist_id", "parent_task_id", "start_date", "due_date", "status", "helper_ids", "weight", "tags", "completion_pct", "follow_up", "team_id"]) {
      if (!(k in input.base)) continue;
      if ((patch as Record<string, unknown>)[k] === undefined) continue;
      const mine = norm((patch as Record<string, unknown>)[k]);
      const was = norm(input.base[k]);
      const now = norm(nowVals[k]);
      if (mine === was) delete (patch as Record<string, unknown>)[k];
      else if (now !== was && now !== mine && !input.force) conflicts.push({ field: k, theirs: nowVals[k], yours: (patch as Record<string, unknown>)[k] });
    }
    if (conflicts.length) {
      const names = await nameMap(conflicts.flatMap((c) => (c.field === "owner_id" ? [c.theirs, c.yours] : c.field === "helper_ids" ? [...((c.theirs as string[]) || []), ...((c.yours as string[]) || [])] : [])) as string[]);
      const show = (f: string, v: unknown) =>
        f === "owner_id" ? (v ? names.get(String(v)) || "—" : "—") : f === "helper_ids" ? ((v as string[]) || []).map((x) => names.get(x) || "?").join(", ") || "None" : f.includes("date") && v ? String(v) : norm(v) || "—";
      return ok({ conflicts: conflicts.map((c) => ({ field: c.field, label: FIELD_LABEL[c.field] || (c.field === "helper_ids" ? "Other owners" : c.field), theirs: show(c.field, c.theirs), yours: show(c.field, c.yours) })) });
    }
  }
  const cfg = await readHodConfig();
  const err =
    validateTaskFields(patch, cfg, t) ||
    (patch.start_date !== undefined || patch.due_date !== undefined
      ? await outsideProject(cfg, t.project_id as string, patch.start_date !== undefined ? patch.start_date : (t.start_date as string | null), patch.due_date !== undefined ? patch.due_date : (t.due_date as string | null))
      : null);
  if (err) return fail(err);
  const { data: helperRows } = await supabaseAdmin.from("hod_task_helpers").select("user_id").eq("task_id", id);
  const currentHelpers = (helperRows || []).map((h: { user_id: string }) => h.user_id);
  const owner = patch.owner_id !== undefined ? patch.owner_id : (t.owner_id as string | null);
  if (patch.owner_id !== undefined && !patch.owner_id) return fail("Pick an owner.");
  const helpers = patch.helper_ids !== undefined ? Array.from(new Set(patch.helper_ids.filter((h) => h && h !== owner))) : currentHelpers;
  const chk = await assertUsersHaveModuleAccess("HOD_MEET", [owner, ...helpers], {
    entityScope: { projectId: t.project_id },
    existingAllowedIds: [t.owner_id, ...currentHelpers].filter(Boolean) as string[],
    label: "Owner",
  });
  if (!chk.ok) return fail(chk.error);
  if (patch.tasklist_id) {
    const { data: l } = await supabaseAdmin.from("hod_tasklists").select("project_id").eq("id", patch.tasklist_id).maybeSingle();
    if (!l || l.project_id !== t.project_id) return fail("Task list not found in this project.");
  }
  const dueChanged = patch.due_date !== undefined && (patch.due_date || null) !== (t.due_date || null);
  // As in Zoho the due date is optional. Moving a set date to another date is a slip: it keeps the first
  // date and needs a reason (Zoho's "Updated due date" and its reason). Setting a first date or clearing it is not.
  const isSlip = dueChanged && !!t.due_date && !!patch.due_date;
  if (isSlip && !(patch.due_reason || "").trim()) return fail("Give a reason for the new due date.");
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const changes: [string, unknown, unknown][] = [];
  if (patch.weight !== undefined) {
    const w = Math.round(Number(patch.weight));
    if (!(w >= 0 && w <= 100)) return fail("Weight must be from 0 to 100.");
    if (w !== ((t.weight as number) ?? 1)) {
      update.weight = w;
      changes.push(["weight", t.weight ?? 1, w]);
    }
  }
  if (patch.tags !== undefined) {
    const tags = cleanTags(patch.tags);
    const was = ((t.tags as string[]) || []).join(", ");
    if (tags.join(", ") !== was) {
      update.tags = tags;
      changes.push(["tags", was || null, tags.join(", ") || null]);
    }
  }
  if (patch.completion_pct !== undefined) {
    const raw = patch.completion_pct;
    const c = raw === null || (raw as unknown) === "" ? null : Math.round(Number(raw));
    if (c !== null && !(c >= 0 && c <= 100)) return fail("Completion % must be from 0 to 100.");
    if (c !== ((t.completion_pct as number | null) ?? null)) {
      update.completion_pct = c;
      changes.push(["completion_pct", t.completion_pct ?? null, c]);
    }
  }
  if (patch.team_id !== undefined && (patch.team_id || null) !== ((t.team_id as string | null) || null)) {
    const names = new Map<string, string>();
    const ids = [patch.team_id, t.team_id].filter(Boolean) as string[];
    if (ids.length) {
      const { data: tms } = await supabaseAdmin.from("hod_teams").select("id, name, is_deleted").in("id", ids);
      (tms || []).forEach((x: { id: string; name: string }) => names.set(x.id, x.name));
      if (patch.team_id && !(tms || []).some((x: { id: string; is_deleted: boolean }) => x.id === patch.team_id && !x.is_deleted)) return fail("Team not found.");
    }
    update.team_id = patch.team_id || null;
    changes.push(["team_id", t.team_id ? names.get(t.team_id as string) || "—" : null, patch.team_id ? names.get(patch.team_id) || "—" : null]);
  }
  if (patch.follow_up !== undefined && !!patch.follow_up !== !!t.follow_up) {
    update.follow_up = !!patch.follow_up;
    changes.push(["follow_up", t.follow_up ? "Yes" : "No", patch.follow_up ? "Yes" : "No"]);
  }
  if (patch.parent_task_id !== undefined && (patch.parent_task_id || null) !== ((t.parent_task_id as string | null) || null)) {
    const np = patch.parent_task_id || null;
    let label: string | null = null;
    if (np) {
      if (np === id) return fail("A task can't be its own sub-task.");
      const { data: par } = await supabaseAdmin.from("hod_tasks").select("id, code, title, project_id, parent_task_id").eq("id", np).eq("is_deleted", false).maybeSingle();
      if (!par || par.project_id !== t.project_id) return fail("Pick a task in the same project.");
      if (par.parent_task_id) return fail("A sub-task can't have its own sub-tasks. Pick a main task.");
      const { count } = await supabaseAdmin.from("hod_tasks").select("id", { count: "exact", head: true }).eq("parent_task_id", id).eq("is_deleted", false);
      if (count) return fail("This task has sub-tasks of its own, so it can't become a sub-task.");
      label = `${par.code} ${par.title}`;
    }
    const { data: oldPar } = t.parent_task_id ? await supabaseAdmin.from("hod_tasks").select("code, title").eq("id", t.parent_task_id).maybeSingle() : { data: null };
    update.parent_task_id = np;
    changes.push(["parent_task_id", oldPar ? `${oldPar.code} ${oldPar.title}` : "None (main task)", label || "None (main task)"]);
  }
  for (const k of ["title", "description", "priority", "owner_id", "tasklist_id", "start_date"] as const) {
    if (patch[k] === undefined) continue;
    const v = typeof patch[k] === "string" ? (patch[k] as string).trim() || null : patch[k] ?? null;
    if ((v ?? null) !== (t[k] ?? null)) {
      update[k] = k === "title" ? v || t.title : v;
      changes.push([k, t[k], v]);
    }
  }
  if (patch.status !== undefined && patch.status !== t.status) {
    if ((cfg.reasonStatuses || []).includes(patch.status)) return fail(`Use "Change status" to move a task to ${patch.status}; it asks for a reason.`);
    update.status = patch.status;
    update.completed_on = isDone(patch.status) ? todayIST() : null;
    changes.push(["status", t.status, patch.status]);
  }
  if (dueChanged && !isSlip) {
    update.due_date = patch.due_date || null;
    if (!t.original_due_date && patch.due_date) update.original_due_date = patch.due_date;
    changes.push(["due_date", t.due_date, patch.due_date || null]);
  }
  if (isSlip) {
    update.due_date = patch.due_date;
    update.due_change_count = ((t.due_change_count as number) || 0) + 1;
    update.last_due_change_reason = (patch.due_reason || "").trim();
    if (!t.original_due_date) update.original_due_date = t.due_date || patch.due_date;
  }
  const { error } = await supabaseAdmin.from("hod_tasks").update(update).eq("id", id);
  if (error) return fail(error.message);
  if (patch.helper_ids !== undefined) {
    const add = helpers.filter((h) => !currentHelpers.includes(h));
    const remove = currentHelpers.filter((h) => !helpers.includes(h));
    if (remove.length) await supabaseAdmin.from("hod_task_helpers").delete().eq("task_id", id).in("user_id", remove);
    if (add.length) await supabaseAdmin.from("hod_task_helpers").insert(add.map((u) => ({ task_id: id, user_id: u })));
    if (add.length || remove.length) {
      const names = await nameMap([...currentHelpers, ...helpers]);
      changes.push(["helpers", currentHelpers.map((h) => names.get(h)).join(", "), helpers.map((h) => names.get(h)).join(", ")]);
    }
  }
  if (isSlip) {
    await supabaseAdmin.from("hod_task_due_changes").insert({ task_id: id, old_date: t.due_date, new_date: patch.due_date, reason: (patch.due_reason || "").trim(), changed_by: ctx.userId, changed_by_name: ctx.name });
    changes.push(["due_date", t.due_date, patch.due_date]);
  }
  const ownerNames = changes.some(([k]) => k === "owner_id") ? await nameMap([t.owner_id, owner]) : new Map<string, string>();
  for (const [k, a, b] of changes) {
    const show = (v: unknown) => (k === "owner_id" ? (v ? ownerNames.get(String(v)) || null : null) : v);
    await logActivity(id, ctx, "changed", FIELD_LABEL[k] || (k === "helpers" ? "Other owners" : k), show(a), show(b));
  }
  if (changes.length) {
    const newOwner = changes.some(([k]) => k === "owner_id") && owner ? [owner] : [];
    await alertTaskPeople(id, ctx, "updated", `${ctx.name} changed ${changes.map(([k]) => (FIELD_LABEL[k] || k).toLowerCase()).join(", ")}.`, "HOD_MEET_TASK_UPDATED", newOwner);
  }
  revalidatePath(`/leadership-action-meeting/tasks/${id}`);
  return ok({ conflicts: [] });
}

/** Status change: editors and any owner. With the admin option on, On hold and Cancelled need a reason (posted as an update). */
export async function setHodTaskStatus(id: string, status: string, reason?: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const cfg = await readHodConfig();
  if (!cfg.statuses.includes(status)) return fail("Pick a valid status.");
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id, owner_id, status").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!t) return fail("Task not found.");
  if (!inScope(ctx, t.project_id)) return fail("This task is in a project you can't see.");
  const { data: h } = await supabaseAdmin.from("hod_task_helpers").select("user_id").eq("task_id", id).eq("user_id", ctx.userId).maybeSingle();
  if (!has(ctx, "HOD_MEET_TASK_EDIT") && t.owner_id !== ctx.userId && !h) return fail("Only an owner or an editor can change the status.");
  if (status === t.status) return ok(undefined);
  const why = (reason || "").trim();
  if ((cfg.reasonStatuses || []).includes(status) && !why) return fail(`Give a reason for ${status.toLowerCase()}.`);
  const { error } = await supabaseAdmin
    .from("hod_tasks")
    .update({ status, completed_on: DONE_STATUSES.includes(status) ? todayIST() : null, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return fail(error.message);
  await logActivity(id, ctx, "changed", "Status", t.status, status);
  if (why) await supabaseAdmin.from("hod_task_comments").insert({ task_id: id, author_id: ctx.userId, author_name: ctx.name, body: `${status}: ${why}` });
  await alertTaskPeople(id, ctx, `is now ${status}`, `${ctx.name} moved it from ${t.status} to ${status}${why ? `: ${why}` : "."}`, "HOD_MEET_TASK_STATUS");
  if (status === "Closed") await addNextRepeat(id, ctx);
  if (DONE_STATUSES.includes(status)) await releaseWaiting(id, ctx);
  revalidatePath(`/leadership-action-meeting/tasks/${id}`);
  return ok(undefined);
}

/** Due date change with a reason: editors and the owner. The original date is kept. */
export async function changeHodTaskDue(id: string, newDate: string, reason: string, reasonType?: string, moveWaiting = false): Promise<Result<{ moved: number; skipped: string[] }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!DAY_RE.test(newDate || "")) return fail("Pick a valid date.");
  const note = (reason || "").trim();
  if (!note) return fail("Give a reason for the new due date.");
  if (reasonType && !(await readReasonTypes()).includes(reasonType)) return fail("Pick a reason type from the list.");
  const why = reasonType ? `${reasonType}: ${note}` : note;
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id, owner_id, created_by, due_date, original_due_date, due_change_count, start_date").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!t) return fail("Task not found.");
  if (!inScope(ctx, t.project_id)) return fail("This task is in a project you can't see.");
  if (!mayEditTask(ctx, t) && !ownsTask(ctx, t)) return fail("Only the owner, the person who added it or a project manager can move the due date.");
  if (t.start_date && newDate < t.start_date) return fail("Due date is before the start date.");
  if (newDate === t.due_date) return ok({ moved: 0, skipped: [] });
  const outside = await outsideProject(await readHodConfig(), t.project_id as string, null, newDate);
  if (outside) return fail(outside);
  const plan = moveWaiting ? await shiftPlan(ctx, id, t.due_date as string | null, newDate) : [];
  const { error } = await supabaseAdmin
    .from("hod_tasks")
    .update({
      due_date: newDate,
      original_due_date: t.original_due_date || t.due_date || newDate,
      due_change_count: ((t.due_change_count as number) || 0) + 1,
      last_due_change_reason: why,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) return fail(error.message);
  await supabaseAdmin.from("hod_task_due_changes").insert({ task_id: id, old_date: t.due_date, new_date: newDate, reason: why, changed_by: ctx.userId, changed_by_name: ctx.name });
  await logActivity(id, ctx, "changed", "Due date", t.due_date, newDate);
  await alertTaskPeople(id, ctx, "due date moved", `${ctx.name} moved the due date from ${t.due_date || "none"} to ${newDate}: ${why}`, "HOD_MEET_TASK_DUE");
  let moved = 0;
  const skipped: string[] = [];
  const { data: me } = await supabaseAdmin.from("hod_tasks").select("code").eq("id", id).maybeSingle();
  const editableIds = plan.filter((r) => r.canEdit).map((r) => r.id);
  const curById = new Map<string, { original_due_date: string | null; due_change_count: number | null }>();
  if (editableIds.length) {
    const { data: curRows } = await supabaseAdmin.from("hod_tasks").select("id, original_due_date, due_change_count").in("id", editableIds);
    (curRows || []).forEach((c: { id: string; original_due_date: string | null; due_change_count: number | null }) => curById.set(c.id, c));
  }
  const nowIso = new Date().toISOString();
  const dueChangeLogs: { task_id: string; old_date: string | null; new_date: string | null; reason: string; changed_by: string; changed_by_name: string }[] = [];
  const activityLogs: { task_id: string; action: string; field: string; old_value: string | null; new_value: string | null; actor_id: string; actor_name: string }[] = [];
  for (const r of plan) {
    if (!r.canEdit) {
      skipped.push(r.code);
      continue;
    }
    const cur = curById.get(r.id);
    const msg = `Moved with ${me?.code || "the task it waits for"}: ${why}`;
    const upd: Record<string, unknown> = { start_date: r.new_start, updated_at: nowIso };
    if (r.new_due) Object.assign(upd, { due_date: r.new_due, original_due_date: cur?.original_due_date || r.due_date, due_change_count: ((cur?.due_change_count as number) || 0) + 1, last_due_change_reason: msg });
    const { error: e2 } = await supabaseAdmin.from("hod_tasks").update(upd).eq("id", r.id);
    if (e2) {
      skipped.push(r.code);
      continue;
    }
    if (r.new_due) dueChangeLogs.push({ task_id: r.id, old_date: r.due_date, new_date: r.new_due, reason: msg, changed_by: ctx.userId, changed_by_name: ctx.name });
    activityLogs.push({ task_id: r.id, action: "changed", field: "Due date", old_value: r.due_date || null, new_value: r.new_due || null, actor_id: ctx.userId, actor_name: ctx.name });
    await alertTaskPeople(r.id, ctx, "due date moved", `${ctx.name} moved ${me?.code || "a task"} it waits for, so this task moved to ${r.new_due || r.new_start}.`, "HOD_MEET_TASK_DUE");
    moved++;
  }
  await Promise.all([
    dueChangeLogs.length ? supabaseAdmin.from("hod_task_due_changes").insert(dueChangeLogs) : Promise.resolve(),
    activityLogs.length ? supabaseAdmin.from("hod_task_activity").insert(activityLogs) : Promise.resolve(),
  ]);
  revalidatePath(`/leadership-action-meeting/tasks/${id}`);
  return ok({ moved, skipped });
}

export async function addHodComment(id: string, body: string, opts: { fileId?: string | null } = {}): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const text = (body || "").trim();
  if (!text) return fail("Write an update first.");
  if (text.length > 5000) return fail("Keep the update under 5,000 characters.");
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!t) return fail("Task not found.");
  if (!inScope(ctx, t.project_id)) return fail("This task is in a project you can't see.");
  let fileId: string | null = null;
  if (opts.fileId) {
    const { data: f } = await supabaseAdmin.from("hod_files").select("id, task_id").eq("id", opts.fileId).eq("is_deleted", false).maybeSingle();
    if (!f || f.task_id !== id) return fail("The attached file was not found on this task.");
    fileId = f.id as string;
  }
  const { error } = await supabaseAdmin.from("hod_task_comments").insert({ task_id: id, author_id: ctx.userId, author_name: ctx.name, body: text, ...(fileId ? { file_id: fileId } : {}) });
  if (error) return fail(error.message);
  await alertTaskPeople(id, ctx, "new update", `${ctx.name}: ${text.slice(0, 300)}`, "HOD_MEET_TASK_COMMENT", await mentionedIds(t.project_id as string, text));
  revalidatePath(`/leadership-action-meeting/tasks/${id}`);
  return ok(undefined);
}

export async function deleteHodTask(id: string, reason: string): Promise<Result<{ project_id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_TASK_DELETE")) return fail("You can't delete tasks.");
  const why = (reason || "").trim();
  if (!why) return fail("Give a reason for deleting the task.");
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id, title").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!t) return fail("Task not found.");
  if (!inScope(ctx, t.project_id)) return fail("This task is in a project you can't see.");
  const now = new Date().toISOString();
  const { error } = await supabaseAdmin.from("hod_tasks").update({ is_deleted: true, deleted_at: now, deleted_by: ctx.userId, updated_at: now }).or(`id.eq.${id},parent_task_id.eq.${id}`);
  if (error) return fail(error.message);
  await logActivity(id, ctx, "deleted", null, t.title, why);
  revalidatePath(`/leadership-action-meeting/projects/${t.project_id}`);
  return ok({ project_id: t.project_id as string });
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export async function getHodSettings(): Promise<Result<HodSettings & { can_edit: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data } = await supabaseAdmin.from("hod_settings").select("reminders_on, email_alerts, remind_days_before, escalate_after_days").eq("id", 1).maybeSingle();
  return ok({ ...DEFAULT_HOD_SETTINGS, ...(data || {}), can_edit: has(ctx, "HOD_MEET_MANAGE") });
}

export async function saveHodSettings(patch: Partial<HodSettings>): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only an Leadership Action Meeting admin can change settings.");
  const row: Record<string, unknown> = { id: 1, updated_by: ctx.userId, updated_at: new Date().toISOString() };
  if (patch.reminders_on !== undefined) row.reminders_on = Boolean(patch.reminders_on);
  if (patch.email_alerts !== undefined) row.email_alerts = Boolean(patch.email_alerts);
  if (patch.remind_days_before !== undefined) {
    const n = Math.round(Number(patch.remind_days_before));
    if (!(n >= 0 && n <= 30)) return fail("Reminder days must be between 0 and 30.");
    row.remind_days_before = n;
  }
  if (patch.escalate_after_days !== undefined) {
    const n = Math.round(Number(patch.escalate_after_days));
    if (!(n >= 1 && n <= 60)) return fail("Escalation days must be between 1 and 60.");
    row.escalate_after_days = n;
  }
  const { error } = await supabaseAdmin.from("hod_settings").upsert(row);
  if (error) return fail(error.message);
  revalidatePath("/leadership-action-meeting/settings");
  await audit(ctx, "Settings", "Changed reminder settings", Object.entries(patch).map(([k, v]) => `${k}: ${v}`).join(", "));
  return ok(undefined);
}

/* ------------------------------------------------------------------ */
/* Phase 2: alerts, milestones, task lists, followers, feed, members,  */
/* archive, reassigning former staff's tasks, portfolio                */
/* ------------------------------------------------------------------ */

const ROLE_LABEL: Record<string, string> = { HOD_ADMIN: "Leadership Action Meeting admin", HOD_MANAGER: "Project manager", HOD_MEMBER: "HOD", STANDARD: "Viewer" };

/** Followers table arrives with the phase 2 migration; until then every follower read is empty. */
async function followerIds(taskId: string): Promise<string[]> {
  const { data, error } = await supabaseAdmin.from("hod_task_followers").select("user_id").eq("task_id", taskId);
  if (error) return [];
  return (data || []).map((r: { user_id: string }) => r.user_id);
}

/**
 * In-app alert (and email when "Email alerts" is on in settings) to the owner, helpers and followers
 * of a task, never to the person who made the change. Recipients are re-checked against Leadership Action Meeting
 * access to the task's project, so nobody outside the project is told.
 */
async function alertTaskPeople(taskId: string, ctx: HodContext, title: string, message: string, event: string, extra: string[] = []) {
  try {
    const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, code, project_id, owner_id, created_by").eq("id", taskId).maybeSingle();
    if (!t) return;
    const { data: h } = await supabaseAdmin.from("hod_task_helpers").select("user_id").eq("task_id", taskId);
    // like Zoho: the person who added the task hears about it too
    const ids = new Set<string>([t.owner_id as string, t.created_by as string, ...(h || []).map((x: { user_id: string }) => x.user_id), ...(await followerIds(taskId)), ...extra].filter(Boolean));
    ids.delete(ctx.userId);
    if (!ids.size) return;
    const allowed = new Set((await getModuleScopedUsers("HOD_MEET", { entityScope: { projectId: t.project_id as string } })).map((u) => u.id));
    const mode = await alertMode(event);
    if (!mode.send) return;
    const { dispatchNotification } = await import("@/lib/actions/notifications");
    const noEmail = !mode.email;
    for (const id of ids) {
      if (!allowed.has(id)) continue;
      await dispatchNotification(id, `${t.code} ${title}`, message, `/leadership-action-meeting/tasks/${taskId}`, "HOD_MEET", event, { _disableEmail: noEmail });
    }
  } catch {
    // An alert that fails must never undo the change itself.
  }
}

/** People named with @ in an update: matched by full name or first name among the project's Leadership Action Meeting users. */
async function mentionedIds(projectId: string, text: string): Promise<string[]> {
  if (!text.includes("@")) return [];
  const people = await getModuleScopedUsers("HOD_MEET", { entityScope: { projectId } });
  const lower = text.toLowerCase();
  return people
    .filter((u) => {
      const full = (u.full_name || "").toLowerCase();
      const first = full.split(/\s+/)[0];
      return (full && lower.includes(`@${full}`)) || (first && first.length > 2 && new RegExp(`@${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(lower));
    })
    .map((u) => u.id);
}

/* Followers ----------------------------------------------------------- */

export async function getHodFollowers(taskId: string): Promise<Result<{ people: HodPerson[]; following: boolean; ready: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("project_id").eq("id", taskId).eq("is_deleted", false).maybeSingle();
  if (!t || !inScope(ctx, t.project_id)) return fail("Task not found.");
  const { data, error } = await supabaseAdmin.from("hod_task_followers").select("user_id").eq("task_id", taskId);
  if (error) return ok({ people: [], following: false, ready: false });
  const ids = (data || []).map((r: { user_id: string }) => r.user_id);
  const names = await nameMap(ids);
  return ok({ people: ids.map((id) => ({ id, name: names.get(id) || "—" })), following: ids.includes(ctx.userId), ready: true });
}

/** Follow or stop following a task yourself; editors can also set the whole follower list. */
export async function setHodFollowers(taskId: string, ids: string[] | "me-on" | "me-off"): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("project_id").eq("id", taskId).eq("is_deleted", false).maybeSingle();
  if (!t || !inScope(ctx, t.project_id)) return fail("Task not found.");
  if (ids === "me-on") {
    const { error } = await supabaseAdmin.from("hod_task_followers").upsert({ task_id: taskId, user_id: ctx.userId }, { onConflict: "task_id,user_id" });
    if (error) return fail("Followers are not switched on yet.");
  } else if (ids === "me-off") {
    await supabaseAdmin.from("hod_task_followers").delete().eq("task_id", taskId).eq("user_id", ctx.userId);
  } else {
    if (!has(ctx, "HOD_MEET_TASK_EDIT")) return fail("You can't change who follows this task.");
    const list = Array.from(new Set(ids.filter(Boolean)));
    const current = await followerIds(taskId);
    const chk = await assertUsersHaveModuleAccess("HOD_MEET", list, { entityScope: { projectId: t.project_id as string }, existingAllowedIds: current, label: "Follower" });
    if (!chk.ok) return fail(chk.error);
    const { error } = await supabaseAdmin.from("hod_task_followers").delete().eq("task_id", taskId);
    if (error) return fail("Followers are not switched on yet.");
    if (list.length) await supabaseAdmin.from("hod_task_followers").insert(list.map((u) => ({ task_id: taskId, user_id: u })));
    await logActivity(taskId, ctx, "changed", "Followers", null, `${list.length} people`);
  }
  revalidatePath(`/leadership-action-meeting/tasks/${taskId}`);
  return ok(undefined);
}

/* Milestones ---------------------------------------------------------- */

export interface HodMilestoneInput {
  name: string;
  owner_id?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  status?: "Active" | "Completed";
  description?: string | null;
  /** Close even though tasks under it are open (when the project's rule is "warn"). */
  confirm_open?: boolean;
}

export async function saveHodMilestone(projectId: string, id: string | null, input: HodMilestoneInput): Promise<Result<{ id: string; openTasks?: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_PROJECT_EDIT") || !inScope(ctx, projectId)) return fail("You can't change milestones in this project.");
  const name = (input.name || "").trim();
  if (!name) return fail("Milestone name is required.");
  for (const d of [input.start_date, input.end_date]) if (d && !DAY_RE.test(d)) return fail("Dates must be valid.");
  if (input.start_date && input.end_date && input.end_date < input.start_date) return fail("End date is before the start date.");
  if (input.owner_id) {
    const chk = await assertUsersHaveModuleAccess("HOD_MEET", [input.owner_id], { entityScope: { projectId }, label: "Milestone owner" });
    if (!chk.ok) return fail(chk.error);
  }
  if (id && input.status === "Completed") {
    const { data: cur } = await supabaseAdmin.from("hod_milestones").select("status").eq("id", id).maybeSingle();
    if (cur && cur.status !== "Completed") {
      const { data: proj } = await supabaseAdmin.from("hod_projects").select("milestone_close_rule").eq("id", projectId).maybeSingle();
      const rule = (proj?.milestone_close_rule as string) || "warn";
      if (rule !== "allow") {
        const { data: lists } = await supabaseAdmin.from("hod_tasklists").select("id").eq("project_id", projectId).eq("milestone_id", id).eq("is_deleted", false);
        const listIds = (lists || []).map((l: { id: string }) => l.id);
        const tasks = (await tasksOfProjects([projectId])).filter((t) => (t.tasklist_id && listIds.includes(t.tasklist_id)) || (t as RawTask & { milestone_id?: string }).milestone_id === id);
        const open = tasks.filter((t) => !isDone(t.status)).length;
        if (open && rule === "block") return fail(`${open} task${open === 1 ? " is" : "s are"} still open under this milestone. Close ${open === 1 ? "it" : "them"} first; this project doesn't allow closing a milestone with open tasks.`);
        if (open && !input.confirm_open) return ok({ id, openTasks: open });
      }
    }
  }
  const row: Record<string, unknown> = {
    name,
    owner_id: input.owner_id || null,
    start_date: input.start_date || null,
    end_date: input.end_date || null,
    status: input.status === "Completed" ? "Completed" : "Active",
    updated_at: new Date().toISOString(),
  };
  if (input.description !== undefined) row.description = (input.description || "").trim() || null;
  const write = async (r: Record<string, unknown>) =>
    id
      ? supabaseAdmin.from("hod_milestones").update(r).eq("id", id).eq("project_id", projectId).select("id").single()
      : supabaseAdmin.from("hod_milestones").insert({ ...r, project_id: projectId, sort_order: Date.now() % 1000000 }).select("id").single();
  let res = await write(row);
  if (res.error && /description/.test(res.error.message)) {
    delete row.description;
    res = await write(row);
  }
  if (res.error) return fail(res.error.message);
  revalidatePath(`/leadership-action-meeting/projects/${projectId}`);
  return ok({ id: res.data.id as string });
}

export async function deleteHodMilestone(projectId: string, id: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_PROJECT_EDIT") || !inScope(ctx, projectId)) return fail("You can't change milestones in this project.");
  await supabaseAdmin.from("hod_tasklists").update({ milestone_id: null }).eq("milestone_id", id);
  await supabaseAdmin.from("hod_tasks").update({ milestone_id: null }).eq("milestone_id", id);
  const { error } = await supabaseAdmin.from("hod_milestones").update({ is_deleted: true, updated_at: new Date().toISOString() }).eq("id", id).eq("project_id", projectId);
  if (error) return fail(error.message);
  revalidatePath(`/leadership-action-meeting/projects/${projectId}`);
  await audit(ctx, "Project", "Deleted milestone", null, projectId);
  return ok(undefined);
}

/* Task lists ---------------------------------------------------------- */

export async function updateHodTaskList(projectId: string, id: string, patch: { name?: string; milestone_id?: string | null; move?: "up" | "down" }): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_PROJECT_EDIT") || !inScope(ctx, projectId)) return fail("You can't change task lists in this project.");
  const { data: lists } = await supabaseAdmin.from("hod_tasklists").select("id, sort_order, created_at").eq("project_id", projectId).eq("is_deleted", false).order("sort_order").order("created_at");
  const all = (lists || []) as { id: string; sort_order: number }[];
  const idx = all.findIndex((l) => l.id === id);
  if (idx < 0) return fail("Task list not found.");
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.name !== undefined) {
    const n = patch.name.trim();
    if (!n) return fail("Task list name is required.");
    row.name = n;
  }
  if (patch.milestone_id !== undefined) {
    if (patch.milestone_id) {
      const { data: m } = await supabaseAdmin.from("hod_milestones").select("project_id").eq("id", patch.milestone_id).maybeSingle();
      if (!m || m.project_id !== projectId) return fail("Milestone not found in this project.");
    }
    row.milestone_id = patch.milestone_id || null;
  }
  if (patch.move) {
    const j = patch.move === "up" ? idx - 1 : idx + 1;
    if (j >= 0 && j < all.length) {
      const order = all.map((l) => l.id);
      [order[idx], order[j]] = [order[j], order[idx]];
      for (let k = 0; k < order.length; k++) await supabaseAdmin.from("hod_tasklists").update({ sort_order: k + 1 }).eq("id", order[k]);
    }
  }
  const { error } = await supabaseAdmin.from("hod_tasklists").update(row).eq("id", id);
  if (error) return fail(error.message);
  revalidatePath(`/leadership-action-meeting/projects/${projectId}`);
  return ok(undefined);
}

/** Deletes a task list; its tasks stay in the project with no list. */
export async function deleteHodTaskList(projectId: string, id: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_TASK_DELETE") || !has(ctx, "HOD_MEET_PROJECT_EDIT") || !inScope(ctx, projectId)) return fail("You can't delete task lists in this project.");
  await supabaseAdmin.from("hod_tasks").update({ tasklist_id: null }).eq("tasklist_id", id).eq("project_id", projectId);
  const { error } = await supabaseAdmin.from("hod_tasklists").update({ is_deleted: true, updated_at: new Date().toISOString() }).eq("id", id).eq("project_id", projectId);
  if (error) return fail(error.message);
  revalidatePath(`/leadership-action-meeting/projects/${projectId}`);
  await audit(ctx, "Project", "Deleted task list", null, projectId);
  return ok(undefined);
}

/* Project feed, members, team status ---------------------------------- */

export interface HodProjectExtras {
  feed: { id: string; author_name: string; body: string; created_at: string; mine: boolean }[];
  feedReady: boolean;
  members: { id: string; name: string; role: string; department: string | null; open: number; overdue: number; dueToday: number }[];
  canPost: boolean;
  canManageAccess: boolean;
  isArchived: boolean;
}

export async function getHodProjectExtras(projectId: string): Promise<Result<HodProjectExtras>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!inScope(ctx, projectId)) return fail("This project is not in your Leadership Action Meeting projects.");
  const today = todayIST();
  const [feedRes, users, tasks, proj] = await Promise.all([
    supabaseAdmin.from("hod_project_updates").select("id, author_id, author_name, body, created_at").eq("project_id", projectId).eq("is_deleted", false).order("created_at", { ascending: false }).limit(100),
    getModuleScopedUsers("HOD_MEET", { entityScope: { projectId } }),
    tasksOfProjects([projectId]),
    supabaseAdmin.from("hod_projects").select("*").eq("id", projectId).maybeSingle(),
  ]);
  const open = tasks.filter((t) => !isDone(t.status));
  const { data: helpers } = open.length
    ? await supabaseAdmin.from("hod_task_helpers").select("task_id, user_id").in("task_id", open.slice(0, 300).map((t) => t.id))
    : { data: [] };
  const helpedBy = new Map<string, Set<string>>();
  (helpers || []).forEach((h: { task_id: string; user_id: string }) => helpedBy.set(h.user_id, (helpedBy.get(h.user_id) || new Set()).add(h.task_id)));
  const members = users
    .map((u) => {
      const mine = open.filter((t) => t.owner_id === u.id || helpedBy.get(u.id)?.has(t.id));
      return {
        id: u.id,
        name: u.full_name,
        role: u.access_source === "super_admin" ? "Super admin" : ROLE_LABEL[u.role_code || "STANDARD"] || u.role_code || "Viewer",
        department: u.department_name,
        open: mine.length,
        overdue: mine.filter((t) => t.due_date && t.due_date < today).length,
        dueToday: mine.filter((t) => t.due_date === today).length,
      };
    })
    .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
  return ok({
    feed: feedRes.error
      ? []
      : (feedRes.data || []).map((f: { id: string; author_id: string | null; author_name: string | null; body: string; created_at: string }) => ({
          id: f.id,
          author_name: f.author_name || "—",
          body: f.body,
          created_at: f.created_at,
          mine: f.author_id === ctx.userId,
        })),
    feedReady: !feedRes.error,
    members,
    canPost: true,
    canManageAccess: has(ctx, "HOD_MEET_MANAGE"),
    isArchived: Boolean((proj.data as { is_archived?: boolean } | null)?.is_archived),
  });
}

export async function addHodProjectUpdate(projectId: string, body: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!inScope(ctx, projectId)) return fail("This project is not in your Leadership Action Meeting projects.");
  const text = (body || "").trim();
  if (!text) return fail("Write an update first.");
  if (text.length > 5000) return fail("Keep the update under 5,000 characters.");
  const { error } = await supabaseAdmin.from("hod_project_updates").insert({ project_id: projectId, author_id: ctx.userId, author_name: ctx.name, body: text });
  if (error) return fail("The project feed is not switched on yet.");
  const mentions = await mentionedIds(projectId, text);
  if (mentions.length) {
    const { dispatchNotification } = await import("@/lib/actions/notifications");
    const { data: p } = await supabaseAdmin.from("hod_projects").select("name").eq("id", projectId).maybeSingle();
    const mm = await alertMode("HOD_MEET_MENTION");
    const noEmail = !mm.email;
    for (const id of mm.send ? mentions.filter((m) => m !== ctx.userId) : [])
      await dispatchNotification(id, `${p?.name || "Project"}: you were mentioned`, `${ctx.name}: ${text.slice(0, 300)}`, `/leadership-action-meeting/projects/${projectId}?tab=feed`, "HOD_MEET", "HOD_MEET_MENTION", { _disableEmail: noEmail });
  }
  revalidatePath(`/leadership-action-meeting/projects/${projectId}`);
  return ok(undefined);
}

export async function deleteHodProjectUpdate(projectId: string, id: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!inScope(ctx, projectId)) return fail("This project is not in your Leadership Action Meeting projects.");
  const { data: u } = await supabaseAdmin.from("hod_project_updates").select("author_id").eq("id", id).eq("project_id", projectId).maybeSingle();
  if (!u) return fail("Update not found.");
  if (u.author_id !== ctx.userId && !has(ctx, "HOD_MEET_MANAGE")) return fail("You can only delete your own updates.");
  await supabaseAdmin.from("hod_project_updates").update({ is_deleted: true }).eq("id", id);
  revalidatePath(`/leadership-action-meeting/projects/${projectId}`);
  return ok(undefined);
}

/* Archive and moving between groups ----------------------------------- */

/** Archive marks the project Completed and hides it from the default lists (as Zoho does); unarchive sets it Active. */
export async function setHodProjectArchived(projectId: string, archived: boolean): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_PROJECT_EDIT") || !inScope(ctx, projectId)) return fail("You can't archive this project.");
  const { error } = await supabaseAdmin
    .from("hod_projects")
    .update({ is_archived: archived, archived_at: archived ? new Date().toISOString() : null, status: archived ? "Completed" : "Active", updated_at: new Date().toISOString() })
    .eq("id", projectId);
  if (error) return fail(/is_archived/.test(error.message) ? "Archiving is not switched on yet." : error.message);
  revalidatePath("/leadership-action-meeting/projects");
  revalidatePath(`/leadership-action-meeting/projects/${projectId}`);
  await audit(ctx, "Project", archived ? "Archived project" : "Brought project back", null, projectId);
  return ok(undefined);
}

export async function moveHodProjectToGroup(projectId: string, groupId: string | null): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_PROJECT_EDIT") || !inScope(ctx, projectId)) return fail("You can't move this project.");
  const { error } = await supabaseAdmin.from("hod_projects").update({ group_id: groupId || null, updated_at: new Date().toISOString() }).eq("id", projectId);
  if (error) return fail(error.message);
  revalidatePath("/leadership-action-meeting/projects");
  await audit(ctx, "Project", "Moved to another group", groupId ? null : "No group", projectId);
  return ok(undefined);
}

/* Former staff: tasks owned only by people without an account ---------- */

export async function listHodOrphanTasks(): Promise<Result<{ rows: HodTaskRow[]; canReassign: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  try {
    const projects = await scopedProjects(ctx);
    const raw = (await tasksOfProjects(projects.map((p) => p.id))).filter((t) => !isDone(t.status) && !t.owner_id);
    raw.sort((a, b) => ((a.legacy_owner_names || [])[0] || "").localeCompare((b.legacy_owner_names || [])[0] || "") || (a.due_date || "9999").localeCompare(b.due_date || "9999"));
    const pm = new Map(projects.map((p) => [p.id, { code: p.code, name: p.name }]));
    return ok({ rows: await decorateTasks(raw, pm), canReassign: has(ctx, "HOD_MEET_TASK_EDIT") });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Couldn't load the tasks.");
  }
}

/** Gives several tasks one new owner. The owner must have Leadership Action Meeting access to every task's project. */
export async function reassignHodTasks(taskIds: string[], ownerId: string): Promise<Result<{ moved: number; skipped: string[] }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_TASK_EDIT")) return fail("You can't reassign tasks.");
  if (!ownerId) return fail("Pick the new owner.");
  const ids = Array.from(new Set(taskIds)).slice(0, 300);
  if (!ids.length) return fail("Pick at least one task.");
  const { data: rows } = await supabaseAdmin.from("hod_tasks").select("id, code, project_id, owner_id").in("id", ids).eq("is_deleted", false);
  const byProject = new Map<string, { id: string; code: string; owner_id: string | null }[]>();
  (rows || []).forEach((r: { id: string; code: string; project_id: string; owner_id: string | null }) => {
    if (!inScope(ctx, r.project_id)) return;
    byProject.set(r.project_id, [...(byProject.get(r.project_id) || []), r]);
  });
  const allOwnerIds = Array.from(new Set([ownerId, ...(rows || []).map((r: { owner_id: string | null }) => r.owner_id).filter(Boolean) as string[]]));
  const names = await nameMap(allOwnerIds);
  const newOwnerName = names.get(ownerId) || null;
  const nowIso = new Date().toISOString();
  let moved = 0;
  const skipped: string[] = [];
  const activityLogs: { task_id: string; action: string; field: string; old_value: string | null; new_value: string | null; actor_id: string; actor_name: string }[] = [];
  for (const [projectId, list] of byProject) {
    const chk = await assertUsersHaveModuleAccess("HOD_MEET", [ownerId], { entityScope: { projectId }, label: "New owner" });
    if (!chk.ok) {
      skipped.push(...list.map((t) => t.code));
      continue;
    }
    const listIds = list.map((t) => t.id);
    const { error } = await supabaseAdmin.from("hod_tasks").update({ owner_id: ownerId, updated_at: nowIso }).in("id", listIds);
    if (error) {
      skipped.push(...list.map((t) => t.code));
      continue;
    }
    await supabaseAdmin.from("hod_task_helpers").delete().in("task_id", listIds).eq("user_id", ownerId);
    for (const t of list) {
      activityLogs.push({
        task_id: t.id,
        action: "changed",
        field: "Owner",
        old_value: t.owner_id ? names.get(t.owner_id) || null : null,
        new_value: newOwnerName,
        actor_id: ctx.userId,
        actor_name: ctx.name,
      });
    }
    moved += list.length;
  }
  if (activityLogs.length) {
    await supabaseAdmin.from("hod_task_activity").insert(activityLogs);
  }
  revalidatePath("/leadership-action-meeting/tasks");
  await audit(ctx, "Reassign", "Reassigned tasks", `${moved} moved`);
  return ok({ moved, skipped });
}

/* Portfolio ----------------------------------------------------------- */

export interface HodPortfolio {
  byStatus: { label: string; count: number }[];
  byGroup: { label: string; projects: number; open: number; overdue: number; done: number }[];
  byOwner: { label: string; projects: number; open: number; overdue: number }[];
  taskStatus: { label: string; count: number }[];
  totals: { projects: number; active: number; archived: number; tasks: number; open: number; overdue: number; slipped: number };
}

export async function getHodPortfolio(): Promise<Result<HodPortfolio>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  try {
    const today = todayIST();
    const [projects, groups] = await Promise.all([scopedProjects(ctx), readGroups()]);
    const tasks = await tasksOfProjects(projects.map((p) => p.id));
    const stats = projectStats(tasks, today, projects);
    const names = await nameMap(projects.map((p) => p.owner_id));
    const count = <T,>(arr: T[], key: (x: T) => string) => {
      const m = new Map<string, number>();
      arr.forEach((x) => m.set(key(x), (m.get(key(x)) || 0) + 1));
      return Array.from(m, ([label, c]) => ({ label, count: c })).sort((a, b) => b.count - a.count);
    };
    const gName = (id: string | null) => groups.find((g) => g.id === id)?.name || "Not in a group";
    const agg = (key: (p: (typeof projects)[number]) => string) => {
      const m = new Map<string, { label: string; projects: number; open: number; overdue: number; done: number }>();
      projects.forEach((p) => {
        const k = key(p);
        const s = stats.get(p.id) || { total: 0, done: 0, open: 0, overdue: 0, pct: 0 };
        const r = m.get(k) || { label: k, projects: 0, open: 0, overdue: 0, done: 0 };
        r.projects++;
        r.open += s.open;
        r.overdue += s.overdue;
        r.done += s.done;
        m.set(k, r);
      });
      return Array.from(m.values()).sort((a, b) => b.open - a.open);
    };
    const open = tasks.filter((t) => !isDone(t.status));
    return ok({
      byStatus: count(projects, (p) => p.status),
      byGroup: agg((p) => gName(p.group_id)),
      byOwner: agg((p) => (p.owner_id ? names.get(p.owner_id) || "—" : "No owner")),
      taskStatus: (await readHodConfig()).statuses.map((s) => ({ label: s, count: tasks.filter((t) => t.status === s).length })),
      totals: {
        projects: projects.length,
        active: projects.filter((p) => p.status === "Active").length,
        archived: projects.filter((p) => (p as { is_archived?: boolean }).is_archived).length,
        tasks: tasks.length,
        open: open.length,
        overdue: open.filter((t) => t.due_date && t.due_date < today).length,
        slipped: open.filter((t) => (t.due_change_count || 0) > 0).length,
      },
    });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Couldn't load the portfolio.");
  }
}

/* ------------------------------------------------------------------ */
/* Spec of 24 Dec 2026: slippage report, recycle bin, bulk edit        */
/* ------------------------------------------------------------------ */

export interface HodSlipRow {
  task: HodTaskRow;
  slipDays: number;
  changes: number;
  lastType: string;
}
export interface HodSlippage {
  rows: HodSlipRow[];
  byType: { label: string; changes: number; tasks: number }[];
  totals: { tasks: number; changes: number; days: number };
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** Tasks whose due date has moved: total slip against the first due date, and reasons by type. */
export async function getHodSlippage(filters: { project?: string; open?: boolean } = {}): Promise<Result<HodSlippage>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  try {
    let projects = await scopedProjects(ctx);
    if (filters.project) projects = projects.filter((p) => p.id === filters.project);
    let raw = (await tasksOfProjects(projects.map((p) => p.id))).filter((t) => (t.due_change_count || 0) > 0);
    if (filters.open) raw = raw.filter((t) => !isDone(t.status));
    const ids = raw.map((t) => t.id);
    const changes: { task_id: string; reason: string }[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await supabaseAdmin.from("hod_task_due_changes").select("task_id, reason").in("task_id", ids.slice(i, i + 200));
      changes.push(...((data || []) as typeof changes));
    }
    const reasonTypes = await readReasonTypes();
    const typeCount = new Map<string, { changes: number; tasks: Set<string> }>();
    changes.forEach((c) => {
      const k = splitDueReason(c.reason, reasonTypes).type;
      const e = typeCount.get(k) || { changes: 0, tasks: new Set<string>() };
      e.changes++;
      e.tasks.add(c.task_id);
      typeCount.set(k, e);
    });
    const pm = new Map(projects.map((p) => [p.id, { code: p.code, name: p.name }]));
    const decorated = await decorateTasks(raw, pm);
    const rows = decorated
      .map((t) => ({
        task: t,
        slipDays: t.original_due_date && t.due_date ? dayDiff(t.original_due_date, t.due_date) : 0,
        changes: t.due_change_count,
        lastType: splitDueReason(t.last_due_change_reason, reasonTypes).type,
      }))
      .sort((a, b) => b.slipDays - a.slipDays || b.changes - a.changes);
    return ok({
      rows,
      byType: Array.from(new Set([...reasonTypes, "Other"]))
        .map((label) => ({ label, changes: typeCount.get(label)?.changes || 0, tasks: typeCount.get(label)?.tasks.size || 0 }))
        .filter((r) => r.changes > 0),
      totals: { tasks: rows.length, changes: changes.length, days: rows.reduce((n, r) => n + Math.max(0, r.slipDays), 0) },
    });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Couldn't load the slippage report.");
  }
}

export interface HodDeletedRow {
  id: string;
  code: string;
  title: string;
  project_name: string;
  deleted_at: string | null;
  deleted_by_name: string | null;
  reason: string | null;
  is_subtask: boolean;
}

const BIN_DAYS = 60;

/** Deleted tasks of the last 60 days, for people who may delete (and so restore) tasks. */
export async function listHodDeletedTasks(): Promise<Result<{ rows: HodDeletedRow[]; canRestore: boolean; days: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_TASK_DELETE")) return ok({ rows: [], canRestore: false, days: BIN_DAYS });
  const projects = await scopedProjects(ctx);
  const pm = new Map(projects.map((p) => [p.id, p.name as string]));
  const since = new Date(Date.now() - BIN_DAYS * 86400000).toISOString();
  const rows: { id: string; code: string; title: string; project_id: string; parent_task_id: string | null; deleted_at: string | null; deleted_by: string | null }[] = [];
  const ids = projects.map((p) => p.id);
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabaseAdmin
      .from("hod_tasks")
      .select("id, code, title, project_id, parent_task_id, deleted_at, deleted_by")
      .eq("is_deleted", true)
      .gte("deleted_at", since)
      .in("project_id", ids.slice(i, i + 100))
      .order("deleted_at", { ascending: false })
      .limit(500);
    rows.push(...((data || []) as typeof rows));
  }
  const reasons = new Map<string, string>();
  for (let i = 0; i < rows.length; i += 200) {
    const { data } = await supabaseAdmin.from("hod_task_activity").select("task_id, new_value, created_at").eq("action", "deleted").in("task_id", rows.slice(i, i + 200).map((r) => r.id)).order("created_at");
    (data || []).forEach((a: { task_id: string; new_value: string | null }) => a.new_value && reasons.set(a.task_id, a.new_value));
  }
  const names = await nameMap(rows.map((r) => r.deleted_by));
  rows.sort((a, b) => String(b.deleted_at).localeCompare(String(a.deleted_at)));
  return ok({
    rows: rows.map((r) => ({
      id: r.id,
      code: r.code,
      title: r.title,
      project_name: pm.get(r.project_id) || "",
      deleted_at: r.deleted_at,
      deleted_by_name: r.deleted_by ? names.get(r.deleted_by) || null : null,
      reason: reasons.get(r.id) || null,
      is_subtask: !!r.parent_task_id,
    })),
    canRestore: true,
    days: BIN_DAYS,
  });
}

/**
 * Restores a deleted task with its comments and history (they were never removed).
 * Sub-tasks deleted together with it come back too; restoring a sub-task also restores its parent.
 */
export async function restoreHodTask(id: string): Promise<Result<{ restored: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_TASK_DELETE")) return fail("You can't restore tasks.");
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id, parent_task_id, deleted_at, is_deleted").eq("id", id).maybeSingle();
  if (!t || !t.is_deleted) return fail("This task is not in the recycle bin.");
  if (!inScope(ctx, t.project_id)) return fail("This task is in a project you can't see.");
  const now = new Date().toISOString();
  const back = { is_deleted: false, deleted_at: null, deleted_by: null, updated_at: now };
  const ids = [id];
  if (t.parent_task_id) {
    const { data: parent } = await supabaseAdmin.from("hod_tasks").select("id, is_deleted").eq("id", t.parent_task_id).maybeSingle();
    if (parent?.is_deleted) ids.push(parent.id as string);
  } else if (t.deleted_at) {
    const { data: kids } = await supabaseAdmin.from("hod_tasks").select("id").eq("parent_task_id", id).eq("is_deleted", true).eq("deleted_at", t.deleted_at);
    (kids || []).forEach((k: { id: string }) => ids.push(k.id));
  }
  const { error } = await supabaseAdmin.from("hod_tasks").update(back).in("id", ids);
  if (error) return fail(error.message);
  for (const x of ids) await logActivity(x, ctx, "restored");
  revalidatePath("/leadership-action-meeting/bin");
  revalidatePath(`/leadership-action-meeting/projects/${t.project_id}`);
  await audit(ctx, "Recycle bin", "Restored task", `${ids.length} task${ids.length === 1 ? "" : "s"}`);
  return ok({ restored: ids.length });
}

export interface HodBulkChange {
  owner_id?: string;
  status?: string;
  status_reason?: string;
  priority?: string;
  due_date?: string;
  due_reason_type?: string;
  due_reason?: string;
}

/** Applies one change to up to 100 tasks, each with the same checks as a single edit. Reports each task. */
export async function bulkUpdateHodTasks(taskIds: string[], change: HodBulkChange): Promise<Result<{ done: string[]; failed: { code: string; error: string }[] }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const ids = Array.from(new Set(taskIds)).slice(0, 100);
  if (!ids.length) return fail("Pick at least one task.");
  if (!change.owner_id && !change.status && !change.priority && !change.due_date) return fail("Pick what to change.");
  const { data: rows } = await supabaseAdmin.from("hod_tasks").select("id, code").in("id", ids).eq("is_deleted", false);
  const codes = new Map((rows || []).map((r: { id: string; code: string }) => [r.id, r.code]));
  const done: string[] = [];
  const failed: { code: string; error: string }[] = [];
  const CHUNK = 10;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const batch = ids.slice(i, i + CHUNK);
    await Promise.all(
      batch.map(async (id) => {
        const code = codes.get(id) || id;
        const steps: (() => Promise<Result<unknown>>)[] = [];
        if (change.owner_id || change.priority) {
          const patch: Partial<HodTaskInput> = {};
          if (change.owner_id) patch.owner_id = change.owner_id;
          if (change.priority) patch.priority = change.priority;
          steps.push(() => updateHodTask(id, patch));
        }
        if (change.status) steps.push(() => setHodTaskStatus(id, change.status as string, change.status_reason));
        if (change.due_date) steps.push(() => changeHodTaskDue(id, change.due_date as string, change.due_reason || "", change.due_reason_type));
        let err: string | null = null;
        for (const s of steps) {
          const r = await s();
          if (!r.success) {
            err = r.error;
            break;
          }
        }
        if (err) failed.push({ code, error: err });
        else done.push(code);
      })
    );
  }
  revalidatePath("/leadership-action-meeting/tasks");
  return ok({ done, failed });
}

/* ------------------------------------------------------------------ */
/* Working-day calendar, company holidays, weekly check-in             */
/* (needs migration 20261224180000_hod_meet_calendar_checkin.sql)      */
/* ------------------------------------------------------------------ */

export interface HodCalendarSettings {
  ready: boolean;
  on: boolean;
  patterns: WeeklyOff[];
  companies: { id: string; name: string }[];
  holidays: { id: string; company_id: string; holiday_date: string; name: string }[];
  canEdit: boolean;
}

async function readCompanies(): Promise<{ id: string; name: string }[]> {
  const { data } = await supabaseAdmin.from("company_master").select("id, company_name").eq("is_deleted", false).order("company_name");
  return (data || []).map((c: { id: string; company_name: string }) => ({ id: c.id, name: c.company_name }));
}

export async function getHodCalendarSettings(): Promise<Result<HodCalendarSettings>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const companies = await readCompanies();
  const { data: st, error } = await supabaseAdmin.from("hod_settings").select("weekly_off, working_days_on").eq("id", 1).maybeSingle();
  if (error) return ok({ ready: false, on: false, patterns: DEFAULT_WEEKLY_OFF, companies, holidays: [], canEdit: false });
  const { data: hol } = await supabaseAdmin.from("hod_holidays").select("id, company_id, holiday_date, name").eq("is_deleted", false).order("holiday_date");
  return ok({
    ready: true,
    on: st?.working_days_on !== false,
    patterns: readWeeklyOff(st?.weekly_off),
    companies,
    holidays: (hol || []) as HodCalendarSettings["holidays"],
    canEdit: has(ctx, "HOD_MEET_MANAGE"),
  });
}

/**
 * Saves whether day counts use working days, and a new weekly-off pattern from a date.
 * Earlier patterns stay, so dates before `from` keep being counted the old way.
 */
export async function saveHodWorkingDays(input: { on?: boolean; pattern?: WeeklyOff }): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only an Leadership Action Meeting admin can change the working days.");
  const { data: st, error } = await supabaseAdmin.from("hod_settings").select("weekly_off").eq("id", 1).maybeSingle();
  if (error) return fail("The working-day calendar isn't set up in the database yet.");
  const row: Record<string, unknown> = { id: 1, updated_by: ctx.userId, updated_at: new Date().toISOString() };
  if (input.on !== undefined) row.working_days_on = Boolean(input.on);
  if (input.pattern) {
    const p = input.pattern;
    if (!DAY_RE.test(p.from || "")) return fail("Pick the date the new pattern starts from.");
    const sats = Array.from(new Set((p.saturdays || []).map(Number).filter((n) => n >= 1 && n <= 5))).sort();
    const list = readWeeklyOff(st?.weekly_off).filter((x) => x.from !== p.from);
    list.push({ from: p.from, sunday: p.sunday !== false, saturdays: sats });
    list.sort((a, b) => a.from.localeCompare(b.from));
    row.weekly_off = list;
  }
  const { error: e2 } = await supabaseAdmin.from("hod_settings").upsert(row);
  if (e2) return fail(e2.message);
  revalidatePath("/leadership-action-meeting/settings");
  await audit(ctx, "Settings", input.pattern ? "Added working-day pattern" : "Changed working-day count", input.pattern ? `From ${input.pattern.from}` : input.on ? "On" : "Off");
  return ok(undefined);
}

/** Adds holidays to one company's list; dates already on the list are skipped. */
export async function addHodHolidays(companyId: string, items: { date: string; name: string }[]): Promise<Result<{ added: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only an Leadership Action Meeting admin can change holidays.");
  if (!(await readCompanies()).some((c) => c.id === companyId)) return fail("Pick a company.");
  const clean = items.map((i) => ({ date: String(i.date || ""), name: String(i.name || "").trim() })).filter((i) => DAY_RE.test(i.date) && i.name).slice(0, 100);
  if (!clean.length) return fail("Give each holiday a date and a name.");
  const { data: have } = await supabaseAdmin.from("hod_holidays").select("holiday_date").eq("company_id", companyId).eq("is_deleted", false);
  const taken = new Set((have || []).map((h: { holiday_date: string }) => h.holiday_date));
  const rows = clean.filter((i) => !taken.has(i.date)).map((i) => ({ company_id: companyId, holiday_date: i.date, name: i.name.slice(0, 120), created_by: ctx.userId }));
  if (rows.length) {
    const { error } = await supabaseAdmin.from("hod_holidays").insert(rows);
    if (error) return fail(error.message);
  }
  revalidatePath("/leadership-action-meeting/settings");
  await audit(ctx, "Holidays", "Added holidays", rows.map((r) => `${r.holiday_date} ${r.name}`).join(", "));
  return ok({ added: rows.length });
}

export async function removeHodHoliday(id: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only an Leadership Action Meeting admin can change holidays.");
  const { error } = await supabaseAdmin.from("hod_holidays").update({ is_deleted: true }).eq("id", id);
  if (error) return fail(error.message);
  revalidatePath("/leadership-action-meeting/settings");
  await audit(ctx, "Holidays", "Removed a holiday", id);
  return ok(undefined);
}

/** Sets the company of a project, so its tasks use that company's holidays. */
export async function setHodProjectCompany(projectId: string, companyId: string | null): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_PROJECT_EDIT") || !inScope(ctx, projectId)) return fail("You can't change this project.");
  if (companyId && !(await readCompanies()).some((c) => c.id === companyId)) return fail("Pick a company.");
  const { error } = await supabaseAdmin.from("hod_projects").update({ company_id: companyId || null, updated_at: new Date().toISOString() }).eq("id", projectId);
  if (error) return fail(error.message.includes("company_id") ? "Companies on projects aren't set up in the database yet." : error.message);
  revalidatePath(`/leadership-action-meeting/projects/${projectId}`);
  await audit(ctx, "Project", "Changed company", companyId ? null : "No company", projectId);
  return ok(undefined);
}

export async function getHodProjectCompany(projectId: string): Promise<Result<{ ready: boolean; companyId: string | null; companies: { id: string; name: string }[] }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!inScope(ctx, projectId)) return fail("This project is not in your Leadership Action Meeting projects.");
  const { data, error } = await supabaseAdmin.from("hod_projects").select("company_id").eq("id", projectId).maybeSingle();
  if (error) return ok({ ready: false, companyId: null, companies: [] });
  return ok({ ready: true, companyId: (data?.company_id as string | null) || null, companies: await readCompanies() });
}

/** Weekly check-in: owner, helpers or editors say how the task stands, in one line. Saved as an update too. */
export async function checkInHodTask(id: string, health: string, note: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!(HOD_HEALTH as readonly string[]).includes(health)) return fail("Pick on track, at risk or blocked.");
  const line = (note || "").trim();
  if (!line) return fail("Write one line on where the task stands.");
  if (line.length > 500) return fail("Keep the check-in under 500 characters.");
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id, owner_id, created_by, status").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!t) return fail("Task not found.");
  if (!inScope(ctx, t.project_id)) return fail("This task is in a project you can't see.");
  const { data: h } = await supabaseAdmin.from("hod_task_helpers").select("user_id").eq("task_id", id).eq("user_id", ctx.userId).maybeSingle();
  if (!mayEditTask(ctx, t) && t.owner_id !== ctx.userId && !h) return fail("Only an owner or an editor can check in.");
  const now = new Date().toISOString();
  const { error } = await supabaseAdmin.from("hod_tasks").update({ health, health_note: line, health_at: now, health_by: ctx.userId, updated_at: now }).eq("id", id);
  if (error) return fail(error.message.includes("health") ? "The weekly check-in isn't set up in the database yet." : error.message);
  await logActivity(id, ctx, "changed", "Check-in", null, health);
  await supabaseAdmin.from("hod_task_comments").insert({ task_id: id, author_id: ctx.userId, author_name: ctx.name, body: `Check-in, ${health.toLowerCase()}: ${line}` });
  if (health !== "On track") await alertTaskPeople(id, ctx, `is ${health.toLowerCase()}`, `${ctx.name}: ${line}`, "HOD_MEET_TASK_HEALTH");
  revalidatePath(`/leadership-action-meeting/tasks/${id}`);
  return ok(undefined);
}

/* ------------------------------------------------------------------ */
/* Masters: due-date reason types                                      */
/* ------------------------------------------------------------------ */

async function readReasonTypes(): Promise<string[]> {
  const { data, error } = await supabaseAdmin.from("hod_settings").select("due_reason_types").eq("id", 1).maybeSingle();
  const list = !error && Array.isArray(data?.due_reason_types) ? (data!.due_reason_types as unknown[]).map(String).filter(Boolean) : [];
  return list.length ? list : [...DUE_REASON_TYPES];
}

export async function getHodReasonTypes(): Promise<Result<{ types: string[]; ready: boolean; canEdit: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { error } = await supabaseAdmin.from("hod_settings").select("due_reason_types").eq("id", 1).maybeSingle();
  return ok({ types: await readReasonTypes(), ready: !error, canEdit: has(ctx, "HOD_MEET_MANAGE") });
}

/** Replace the reason-type list. "Other" is always kept so old reasons still have a home. */
export async function saveHodReasonTypes(types: string[]): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only Leadership Action Meeting admins can change the reason list.");
  const clean = Array.from(new Set(types.map((t) => String(t || "").replace(/:/g, "").trim()).filter(Boolean)));
  if (clean.some((t) => t.length > 40)) return fail("Keep each reason type under 40 characters.");
  if (clean.length > 30) return fail("Keep the list to 30 reason types or fewer.");
  if (!clean.includes("Other")) clean.push("Other");
  const before = await readReasonTypes();
  const { error } = await supabaseAdmin.from("hod_settings").update({ due_reason_types: clean, updated_by: ctx.userId, updated_at: new Date().toISOString() }).eq("id", 1);
  if (error) return fail(/due_reason_types/.test(error.message) ? "The reason list isn't set up in the database yet." : error.message);
  await audit(ctx, "Masters", "Changed due-date reason types", `${before.join(", ")} → ${clean.join(", ")}`);
  revalidatePath("/leadership-action-meeting/settings");
  return ok(undefined);
}

/* ------------------------------------------------------------------ */
/* Files on projects and tasks                                         */
/* ------------------------------------------------------------------ */

const FILE_BUCKET = "hod-meet-files";
const FILE_MAX = 20 * 1024 * 1024;

export interface HodFile {
  id: string;
  name: string;
  size: number;
  by: string | null;
  at: string;
  task_id: string | null;
  task_code: string | null;
  mine: boolean;
}

async function fileProject(taskId: string | null, projectId: string | null): Promise<{ projectId: string; task: { id: unknown; owner_id: unknown; created_by: unknown } | null } | null> {
  if (taskId) {
    const { data } = await supabaseAdmin.from("hod_tasks").select("id, project_id, owner_id, created_by").eq("id", taskId).eq("is_deleted", false).maybeSingle();
    return data ? { projectId: data.project_id as string, task: data } : null;
  }
  return projectId ? { projectId, task: null } : null;
}

/** Files of a task, or of a whole project (project files plus every task's files) when taskId is null. */
export async function listHodFiles(target: { projectId?: string | null; taskId?: string | null }): Promise<Result<{ files: HodFile[]; ready: boolean; canUpload: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const fp = await fileProject(target.taskId || null, target.projectId || null);
  if (!fp || !inScope(ctx, fp.projectId)) return fail("This project is not in your Leadership Action Meeting projects.");
  let q = supabaseAdmin.from("hod_files").select("id, file_name, size_bytes, uploaded_by, created_at, task_id").eq("is_deleted", false).order("created_at", { ascending: false }).limit(500);
  q = target.taskId ? q.eq("task_id", target.taskId) : q.eq("project_id", fp.projectId);
  const { data, error } = await q;
  if (error) return ok({ files: [], ready: false, canUpload: false });
  const rows = (data || []) as { id: string; file_name: string; size_bytes: number; uploaded_by: string | null; created_at: string; task_id: string | null }[];
  const names = await nameMap(rows.map((r) => r.uploaded_by));
  const taskIds = Array.from(new Set(rows.map((r) => r.task_id).filter(Boolean))) as string[];
  const codes = new Map<string, string>();
  if (taskIds.length) {
    const { data: ts } = await supabaseAdmin.from("hod_tasks").select("id, code").in("id", taskIds);
    (ts || []).forEach((t: { id: string; code: string }) => codes.set(t.id, t.code));
  }
  const canUpload = fp.task ? has(ctx, "HOD_MEET_TASK_CREATE") || mayEditTask(ctx, fp.task) || ownsTask(ctx, fp.task) : has(ctx, "HOD_MEET_PROJECT_EDIT");
  return ok({
    ready: true,
    canUpload,
    files: rows.map((r) => ({
      id: r.id,
      name: r.file_name,
      size: Number(r.size_bytes) || 0,
      by: r.uploaded_by ? names.get(r.uploaded_by) || null : null,
      at: r.created_at,
      task_id: r.task_id,
      task_code: r.task_id ? codes.get(r.task_id) || null : null,
      mine: r.uploaded_by === ctx.userId,
    })),
  });
}

export async function uploadHodFile(form: FormData): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const taskId = String(form.get("taskId") || "") || null;
  const projectId = String(form.get("projectId") || "") || null;
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return fail("Pick a file.");
  if (file.size > FILE_MAX) return fail("Files can be up to 20 MB.");
  try {
    assertFileSecurity(file.name, file.size);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "This file type isn't allowed.");
  }
  const fp = await fileProject(taskId, projectId);
  if (!fp || !inScope(ctx, fp.projectId)) return fail("This project is not in your Leadership Action Meeting projects.");
  const allowed = fp.task ? has(ctx, "HOD_MEET_TASK_CREATE") || mayEditTask(ctx, fp.task) || ownsTask(ctx, fp.task) : has(ctx, "HOD_MEET_PROJECT_EDIT");
  if (!allowed) return fail("You can't add files here.");
  const { data: bucket } = await supabaseAdmin.storage.getBucket(FILE_BUCKET);
  if (!bucket) await supabaseAdmin.storage.createBucket(FILE_BUCKET, { public: false, fileSizeLimit: FILE_MAX });
  const clean = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
  const path = `${fp.projectId}/${taskId || "project"}/${Date.now()}_${clean}`;
  const { error: upErr } = await supabaseAdmin.storage.from(FILE_BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type || "application/octet-stream", upsert: false });
  if (upErr) return fail(`Upload failed: ${upErr.message}`);
  const { data, error } = await supabaseAdmin
    .from("hod_files")
    .insert({ project_id: fp.projectId, task_id: taskId, file_name: file.name.slice(0, 200), mime_type: file.type || null, size_bytes: file.size, storage_path: path, uploaded_by: ctx.userId })
    .select("id")
    .single();
  if (error) {
    await supabaseAdmin.storage.from(FILE_BUCKET).remove([path]);
    return fail(/hod_files/.test(error.message) ? "Files aren't set up in the database yet." : error.message);
  }
  if (taskId) await logActivity(taskId, ctx, "Added file", null, null, file.name);
  else await audit(ctx, "Files", "Added project file", file.name, fp.projectId);
  revalidatePath(taskId ? `/leadership-action-meeting/tasks/${taskId}` : `/leadership-action-meeting/projects/${fp.projectId}`);
  return ok({ id: data.id as string });
}

/** A short-lived download link. */
export async function getHodFileLink(id: string): Promise<Result<{ url: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: f } = await supabaseAdmin.from("hod_files").select("project_id, file_name, storage_path, is_deleted").eq("id", id).maybeSingle();
  if (!f || f.is_deleted || !inScope(ctx, f.project_id as string)) return fail("File not found.");
  const { data, error } = await supabaseAdmin.storage.from(FILE_BUCKET).createSignedUrl(f.storage_path as string, 300, { download: f.file_name as string });
  if (error || !data) return fail("Couldn't open the file.");
  return ok({ url: data.signedUrl });
}

/** Removes a file from the list (kept in storage). The uploader or a project editor may do this. */
export async function deleteHodFile(id: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: f } = await supabaseAdmin.from("hod_files").select("project_id, task_id, file_name, uploaded_by, is_deleted").eq("id", id).maybeSingle();
  if (!f || f.is_deleted || !inScope(ctx, f.project_id as string)) return fail("File not found.");
  if (f.uploaded_by !== ctx.userId && !has(ctx, "HOD_MEET_PROJECT_EDIT")) return fail("Only the person who added it or a project manager can remove this file.");
  const { error } = await supabaseAdmin.from("hod_files").update({ is_deleted: true }).eq("id", id);
  if (error) return fail(error.message);
  if (f.task_id) await logActivity(f.task_id as string, ctx, "Removed file", null, f.file_name, null);
  else await audit(ctx, "Files", "Removed project file", f.file_name as string, f.project_id as string);
  revalidatePath(f.task_id ? `/leadership-action-meeting/tasks/${f.task_id}` : `/leadership-action-meeting/projects/${f.project_id}`);
  return ok(undefined);
}

/* ------------------------------------------------------------------ */
/* Saved views                                                         */
/* ------------------------------------------------------------------ */

export interface HodSavedView {
  id: string;
  name: string;
  query: string;
  shared: boolean;
  mine: boolean;
  owner_name: string | null;
}

const VIEW_KEYS = ["owner", "status", "project", "group", "due", "q", "health", "view", "team", "by", "tag", "followup", "priority", "sort", "cols", "grp"];

function cleanViewQuery(query: string): string {
  const src = new URLSearchParams(query.replace(/^\?/, ""));
  const out = new URLSearchParams();
  VIEW_KEYS.forEach((k) => {
    const v = src.get(k);
    if (v) out.set(k, v.slice(0, 4000));
  });
  return out.toString();
}

/** Favourite and default views. Keys: "p:<id>" for a ready-made view, "v:<uuid>" for a saved one. */
export interface HodViewPrefs {
  ready: boolean;
  favourites: string[];
  myDefault: string | null;
  allDefault: string | null;
}

const VIEW_KEY = /^(p:[a-z-]{1,40}|v:[0-9a-f-]{36})$/;

export async function getHodViewPrefs(): Promise<Result<HodViewPrefs>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const [mine, all] = await Promise.all([
    supabaseAdmin.from("hod_user_prefs").select("fav_views, default_view").eq("user_id", ctx.userId).maybeSingle(),
    supabaseAdmin.from("hod_settings").select("default_task_view").eq("id", 1).maybeSingle(),
  ]);
  if (mine.error || all.error) return ok({ ready: false, favourites: [], myDefault: null, allDefault: null });
  return ok({
    ready: true,
    favourites: ((mine.data?.fav_views as string[]) || []).filter((k) => VIEW_KEY.test(k)),
    myDefault: (mine.data?.default_view as string) || null,
    allDefault: (all.data?.default_task_view as string) || null,
  });
}

export async function setHodViewFavourite(key: string, on: boolean): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!VIEW_KEY.test(key)) return fail("Unknown view.");
  const { data, error: readErr } = await supabaseAdmin.from("hod_user_prefs").select("fav_views").eq("user_id", ctx.userId).maybeSingle();
  if (readErr) return fail(/fav_views/.test(readErr.message) ? "Favourite views aren't set up in the database yet." : readErr.message);
  const cur = ((data?.fav_views as string[]) || []).filter((k) => k !== key);
  const next = on ? [...cur, key].slice(-30) : cur;
  const { error } = await supabaseAdmin.from("hod_user_prefs").upsert({ user_id: ctx.userId, fav_views: next, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) return fail(error.message);
  revalidatePath("/leadership-action-meeting/tasks");
  return ok(undefined);
}

/** scope "me": my default view. scope "all": the default for everyone who hasn't picked one (admins only). key null clears it. */
export async function setHodDefaultView(key: string | null, scope: "me" | "all"): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (key !== null && !VIEW_KEY.test(key)) return fail("Unknown view.");
  if (scope === "all") {
    if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only admins can set the default view for everyone.");
    if (key?.startsWith("v:")) {
      const { data: v } = await supabaseAdmin.from("hod_saved_views").select("is_shared").eq("id", key.slice(2)).maybeSingle();
      if (!v?.is_shared) return fail("Share this view with everyone first, then make it their default.");
    }
    const { error } = await supabaseAdmin.from("hod_settings").update({ default_task_view: key, updated_by: ctx.userId, updated_at: new Date().toISOString() }).eq("id", 1);
    if (error) return fail(/default_task_view/.test(error.message) ? "Default views aren't set up in the database yet." : error.message);
  } else {
    const { error } = await supabaseAdmin.from("hod_user_prefs").upsert({ user_id: ctx.userId, default_view: key, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) return fail(/default_view/.test(error.message) ? "Default views aren't set up in the database yet." : error.message);
  }
  revalidatePath("/leadership-action-meeting/tasks");
  return ok(undefined);
}

export async function updateHodView(id: string, name: string, query: string, shared: boolean): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const n = String(name || "").trim();
  if (!n || n.length > 80) return fail("Give the view a name of up to 80 characters.");
  const { data: v } = await supabaseAdmin.from("hod_saved_views").select("owner_id, is_shared").eq("id", id).maybeSingle();
  if (!v) return fail("View not found.");
  if (v.owner_id !== ctx.userId && !has(ctx, "HOD_MEET_MANAGE")) return fail("Only the person who saved this view can change it.");
  if (shared && !v.is_shared && !has(ctx, "HOD_MEET_PROJECT_EDIT")) return fail("Only project managers and admins can share views.");
  const { error } = await supabaseAdmin.from("hod_saved_views").update({ name: n, query: cleanViewQuery(query), is_shared: shared }).eq("id", id);
  if (error) return fail(error.message);
  revalidatePath("/leadership-action-meeting/tasks");
  return ok(undefined);
}

export async function listHodSavedViews(): Promise<Result<{ views: HodSavedView[]; ready: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data, error } = await supabaseAdmin
    .from("hod_saved_views")
    .select("id, name, query, is_shared, owner_id")
    .or(`owner_id.eq.${ctx.userId},is_shared.eq.true`)
    .order("name")
    .limit(200);
  if (error) return ok({ views: [], ready: false });
  const rows = (data || []) as { id: string; name: string; query: string; is_shared: boolean; owner_id: string }[];
  const names = await nameMap(rows.map((r) => r.owner_id));
  return ok({
    ready: true,
    views: rows.map((r) => ({ id: r.id, name: r.name, query: r.query, shared: r.is_shared, mine: r.owner_id === ctx.userId, owner_name: names.get(r.owner_id) || null })),
  });
}

export async function saveHodView(name: string, query: string, shared: boolean): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const n = String(name || "").trim();
  if (!n || n.length > 80) return fail("Give the view a name of up to 80 characters.");
  if (shared && !has(ctx, "HOD_MEET_PROJECT_EDIT")) return fail("Only project managers and admins can share views.");
  const { data, error } = await supabaseAdmin.from("hod_saved_views").insert({ name: n, query: cleanViewQuery(query), owner_id: ctx.userId, is_shared: shared }).select("id").single();
  if (error) return fail(/hod_saved_views/.test(error.message) ? "Saved views aren't set up in the database yet." : error.message);
  revalidatePath("/leadership-action-meeting/tasks");
  return ok({ id: data.id as string });
}

export async function deleteHodView(id: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: v } = await supabaseAdmin.from("hod_saved_views").select("owner_id").eq("id", id).maybeSingle();
  if (!v) return fail("View not found.");
  if (v.owner_id !== ctx.userId && !has(ctx, "HOD_MEET_MANAGE")) return fail("Only the person who saved this view can remove it.");
  const { error } = await supabaseAdmin.from("hod_saved_views").delete().eq("id", id);
  if (error) return fail(error.message);
  revalidatePath("/leadership-action-meeting/tasks");
  return ok(undefined);
}

/* ------------------------------------------------------------------ */
/* Audit log                                                           */
/* ------------------------------------------------------------------ */

export interface HodAuditRow {
  at: string;
  who: string;
  area: string;
  action: string;
  detail: string | null;
  project: string | null;
  task_id: string | null;
  task_code: string | null;
}

/** Every change in the module, newest first: task history plus project, settings, master and file changes. */
export async function getHodAuditLog(filters: { project?: string; area?: string; days?: number } = {}): Promise<Result<{ rows: HodAuditRow[]; ready: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_AUDIT_VIEW") && !has(ctx, "HOD_MEET_PROJECT_EDIT")) return fail("You don't have access to the audit log.");
  const days = Math.min(Math.max(Number(filters.days) || 30, 1), 365);
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const projects = await scopedProjects(ctx);
  const pm = new Map(projects.map((p) => [p.id, p]));
  const projectIds = filters.project ? projects.filter((p) => p.id === filters.project).map((p) => p.id) : projects.map((p) => p.id);
  if (!projectIds.length) return ok({ rows: [], ready: true });
  const rows: HodAuditRow[] = [];

  if (!filters.area || filters.area === "Tasks") {
    const { data: tasks } = await supabaseAdmin.from("hod_tasks").select("id, code, project_id").in("project_id", projectIds).limit(20000);
    const tmap = new Map((tasks || []).map((t: { id: string; code: string; project_id: string }) => [t.id, t]));
    const ids = Array.from(tmap.keys());
    for (let i = 0; i < ids.length && rows.length < 2000; i += 200) {
      const { data: acts } = await supabaseAdmin
        .from("hod_task_activity")
        .select("task_id, action, field, old_value, new_value, actor_name, created_at")
        .in("task_id", ids.slice(i, i + 200))
        .gte("created_at", since)
        .neq("action", "imported")
        .order("created_at", { ascending: false })
        .limit(2000);
      (acts || []).forEach((a: { task_id: string; action: string; field: string | null; old_value: string | null; new_value: string | null; actor_name: string | null; created_at: string }) => {
        const t = tmap.get(a.task_id);
        const change = a.field ? `${a.field}: ${a.old_value || "—"} → ${a.new_value || "—"}` : a.new_value || a.old_value;
        rows.push({ at: a.created_at, who: a.actor_name || "—", area: "Tasks", action: a.action, detail: change || null, project: t ? pm.get(t.project_id)?.name || null : null, task_id: a.task_id, task_code: t?.code || null });
      });
    }
  }

  let ready = true;
  if (filters.area !== "Tasks") {
    let q = supabaseAdmin.from("hod_audit_log").select("project_id, area, action, detail, actor_name, created_at").gte("created_at", since).order("created_at", { ascending: false }).limit(2000);
    if (filters.area) q = q.eq("area", filters.area);
    if (filters.project) q = q.eq("project_id", filters.project);
    const { data, error } = await q;
    if (error) ready = false;
    (data || []).forEach((a: { project_id: string | null; area: string; action: string; detail: string | null; actor_name: string | null; created_at: string }) => {
      if (a.project_id && !pm.has(a.project_id)) return;
      if (!a.project_id && ctx.projectIds !== null && !has(ctx, "HOD_MEET_MANAGE")) return;
      rows.push({ at: a.created_at, who: a.actor_name || "—", area: a.area, action: a.action, detail: a.detail, project: a.project_id ? pm.get(a.project_id)?.name || null : null, task_id: null, task_code: null });
    });
  }
  rows.sort((a, b) => b.at.localeCompare(a.at));
  return ok({ rows: rows.slice(0, 2000), ready });
}

/* ------------------------------------------------------------------ */
/* Import tasks from Excel or CSV                                      */
/* ------------------------------------------------------------------ */

export interface HodImportRow {
  title: string;
  task_list?: string;
  owner?: string; // email or full name
  start_date?: string;
  due_date?: string;
  priority?: string;
  status?: string;
  description?: string;
}

/**
 * Adds tasks to one project from spreadsheet rows. Owners must already have Leadership Action Meeting access to the project
 * (matched by email, then by full name). Missing task lists are created. With check=true nothing is saved;
 * each row comes back with what would happen.
 */
export async function importHodTasks(projectId: string, input: HodImportRow[], check: boolean): Promise<Result<{ rows: { line: number; ok: boolean; message: string }[]; added: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!inScope(ctx, projectId)) return fail("This project is not in your Leadership Action Meeting projects.");
  if (!has(ctx, "HOD_MEET_TASK_CREATE")) return fail("You can't add tasks in Leadership Action Meeting.");
  if (!Array.isArray(input) || !input.length) return fail("The file has no task rows.");
  if (input.length > 500) return fail("Import up to 500 tasks at a time.");
  const [people, listsRes] = await Promise.all([
    getModuleScopedUsers("HOD_MEET", { entityScope: { projectId } }),
    supabaseAdmin.from("hod_tasklists").select("id, name").eq("project_id", projectId).eq("is_deleted", false),
  ]);
  const byEmail = new Map(people.filter((u) => u.email).map((u) => [String(u.email).toLowerCase(), u.id]));
  const byName = new Map<string, string | null>();
  people.forEach((u) => {
    const k = u.full_name.trim().toLowerCase();
    byName.set(k, byName.has(k) ? null : u.id); // null marks two people with the same name
  });
  const lists = new Map((listsRes.data || []).map((l: { id: string; name: string }) => [l.name.trim().toLowerCase(), l.id]));
  const cfg = await readHodConfig();
  const norm = (v: unknown) => String(v ?? "").trim();
  const pick = (v: string, options: readonly string[]) => options.find((o) => o.toLowerCase() === v.toLowerCase());
  const out: { line: number; ok: boolean; message: string }[] = [];
  const perOwner = new Map<string, number>();
  let added = 0;

  for (let i = 0; i < input.length; i++) {
    const r = input[i];
    const line = i + 2;
    const title = norm(r.title);
    if (!title) {
      out.push({ line, ok: false, message: "Title is empty." });
      continue;
    }
    const ownerKey = norm(r.owner).toLowerCase();
    const ownerId = ownerKey ? byEmail.get(ownerKey) ?? byName.get(ownerKey) : ctx.userId;
    if (!ownerId) {
      out.push({ line, ok: false, message: byName.get(ownerKey) === null ? `Two people are called "${norm(r.owner)}"; use the email.` : `"${norm(r.owner)}" has no Leadership Action Meeting access to this project.` });
      continue;
    }
    const due = norm(r.due_date);
    const start = norm(r.start_date);
    if (due && !DAY_RE.test(due)) {
      out.push({ line, ok: false, message: "Due date is not a date." });
      continue;
    }
    if (start && !DAY_RE.test(start)) {
      out.push({ line, ok: false, message: "Start date is not a date." });
      continue;
    }
    const priority = norm(r.priority) ? pick(norm(r.priority), cfg.priorities) : "None";
    const status = norm(r.status) ? pick(norm(r.status), cfg.statuses) : "Open";
    if (!priority || !status) {
      out.push({ line, ok: false, message: !priority ? `Priority "${norm(r.priority)}" isn't one of ${cfg.priorities.join(", ")}.` : `Status "${norm(r.status)}" isn't one of ${cfg.statuses.join(", ")}.` });
      continue;
    }
    const listName = norm(r.task_list);
    if (check) {
      out.push({ line, ok: true, message: `Ready${listName && !lists.has(listName.toLowerCase()) ? `, new task list "${listName}"` : ""}` });
      continue;
    }
    let listId: string | null = listName ? lists.get(listName.toLowerCase()) || null : null;
    if (listName && !listId) {
      const nl = await addHodTaskList(projectId, listName);
      if (!nl.success) {
        out.push({ line, ok: false, message: nl.error });
        continue;
      }
      listId = nl.data.id;
      lists.set(listName.toLowerCase(), listId);
    }
    const res = await createHodTask(
      { project_id: projectId, tasklist_id: listId, title, description: norm(r.description) || null, status, priority, owner_id: ownerId, start_date: start || null, due_date: due || null },
      { quiet: true },
    );
    if (!res.success) out.push({ line, ok: false, message: res.error });
    else {
      added++;
      out.push({ line, ok: true, message: `Added ${res.data.code}` });
      if (ownerId !== ctx.userId) perOwner.set(ownerId, (perOwner.get(ownerId) || 0) + 1);
    }
  }

  if (!check && added) {
    const { data: proj } = await supabaseAdmin.from("hod_projects").select("name").eq("id", projectId).maybeSingle();
    await audit(ctx, "Import", "Imported tasks", `${added} of ${input.length} rows`, projectId);
    try {
      const { dispatchNotification } = await import("@/lib/actions/notifications");
      const im = await alertMode("HOD_MEET_TASK_ASSIGNED");
      const noEmail = !im.email;
      for (const [uid, n] of im.send ? perOwner : new Map<string, number>()) {
        await dispatchNotification(
          uid,
          `${n} Leadership Action Meeting task${n === 1 ? "" : "s"} assigned to you`,
          `${ctx.name} imported ${n} task${n === 1 ? "" : "s"} for you in ${(proj?.name as string) || "a project"}.`,
          `/leadership-action-meeting/tasks?owner=me&project=${projectId}`,
          "HOD_MEET",
          "HOD_MEET_TASK_ASSIGNED",
          { _disableEmail: noEmail },
        );
      }
    } catch {
      // Alerts never undo the import.
    }
    revalidatePath(`/leadership-action-meeting/projects/${projectId}`);
  }
  return ok({ rows: out, added });
}

/* ------------------------------------------------------------------ */
/* Checklists inside a task                                            */
/* ------------------------------------------------------------------ */

export interface HodChecklistItem {
  id: string;
  body: string;
  done: boolean;
  done_by: string | null;
  done_at: string | null;
}

async function checklistTask(ctx: HodContext, taskId: string) {
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id, owner_id, created_by").eq("id", taskId).eq("is_deleted", false).maybeSingle();
  if (!t || !inScope(ctx, t.project_id as string)) return null;
  const { data: h } = await supabaseAdmin.from("hod_task_helpers").select("user_id").eq("task_id", taskId).eq("user_id", ctx.userId).maybeSingle();
  /** Owner, helpers and editors tick items; owner and editors change the list. */
  return { t, tick: mayEditTask(ctx, t) || ownsTask(ctx, t) || !!h, edit: mayEditTask(ctx, t) || ownsTask(ctx, t) };
}

export async function listHodChecklist(taskId: string): Promise<Result<{ items: HodChecklistItem[]; ready: boolean; canTick: boolean; canEdit: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const ct = await checklistTask(ctx, taskId);
  if (!ct) return fail("Task not found.");
  const { data, error } = await supabaseAdmin.from("hod_task_checklist").select("id, body, is_done, done_by, done_at").eq("task_id", taskId).order("sort_order").order("created_at");
  if (error) return ok({ items: [], ready: false, canTick: false, canEdit: false });
  const rows = (data || []) as { id: string; body: string; is_done: boolean; done_by: string | null; done_at: string | null }[];
  const names = await nameMap(rows.map((r) => r.done_by));
  return ok({
    ready: true,
    canTick: ct.tick,
    canEdit: ct.edit,
    items: rows.map((r) => ({ id: r.id, body: r.body, done: r.is_done, done_by: r.done_by ? names.get(r.done_by) || null : null, done_at: r.done_at })),
  });
}

export async function addHodChecklistItems(taskId: string, lines: string[]): Promise<Result<{ added: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const ct = await checklistTask(ctx, taskId);
  if (!ct) return fail("Task not found.");
  if (!ct.edit) return fail("Only the owner or an editor can change this checklist.");
  const clean = lines.map((l) => String(l || "").trim()).filter(Boolean).slice(0, 50);
  if (!clean.length) return fail("Write an item.");
  if (clean.some((l) => l.length > 300)) return fail("Keep each item under 300 characters.");
  const { count } = await supabaseAdmin.from("hod_task_checklist").select("id", { count: "exact", head: true }).eq("task_id", taskId);
  if ((count || 0) + clean.length > 100) return fail("A checklist can have up to 100 items.");
  const { error } = await supabaseAdmin.from("hod_task_checklist").insert(clean.map((body, i) => ({ task_id: taskId, body, sort_order: (count || 0) + i, created_by: ctx.userId })));
  if (error) return fail(/hod_task_checklist/.test(error.message) ? "Checklists aren't set up in the database yet." : error.message);
  await logActivity(taskId, ctx, "Checklist", null, null, clean.length === 1 ? `Added "${clean[0]}"` : `Added ${clean.length} items`);
  revalidatePath(`/leadership-action-meeting/tasks/${taskId}`);
  return ok({ added: clean.length });
}

export async function setHodChecklistItem(id: string, change: { done?: boolean; remove?: boolean }): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: it } = await supabaseAdmin.from("hod_task_checklist").select("task_id, body, is_done").eq("id", id).maybeSingle();
  if (!it) return fail("Item not found.");
  const ct = await checklistTask(ctx, it.task_id as string);
  if (!ct) return fail("Task not found.");
  if (change.remove) {
    if (!ct.edit) return fail("Only the owner or an editor can change this checklist.");
    const { error } = await supabaseAdmin.from("hod_task_checklist").delete().eq("id", id);
    if (error) return fail(error.message);
    await logActivity(it.task_id as string, ctx, "Checklist", null, null, `Removed "${it.body}"`);
  } else {
    if (!ct.tick) return fail("Only an owner or an editor can tick items.");
    const done = !!change.done;
    const { error } = await supabaseAdmin.from("hod_task_checklist").update({ is_done: done, done_by: done ? ctx.userId : null, done_at: done ? new Date().toISOString() : null }).eq("id", id);
    if (error) return fail(error.message);
    await logActivity(it.task_id as string, ctx, "Checklist", null, null, `${done ? "Ticked" : "Unticked"} "${it.body}"`);
  }
  revalidatePath(`/leadership-action-meeting/tasks/${it.task_id}`);
  return ok(undefined);
}

/* ------------------------------------------------------------------ */
/* Repeating tasks                                                     */
/* ------------------------------------------------------------------ */

function moveOn(day: string | null, every: string): string | null {
  if (!day) return null;
  if (every === "Weekly") return addDaysYYYYMMDD(day, 7);
  if (every === "Fortnightly") return addDaysYYYYMMDD(day, 14);
  const months = every === "Monthly" ? 1 : every === "Quarterly" ? 3 : 12;
  const [y, m, d] = day.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

export async function setHodTaskRepeat(id: string, every: string | null, until: string | null): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id, owner_id, created_by, parent_task_id").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!t || !inScope(ctx, t.project_id as string)) return fail("Task not found.");
  if (!mayEditTask(ctx, t)) return fail("You can edit only tasks you added or own.");
  if (t.parent_task_id) return fail("Sub-tasks can't repeat; set the repeat on the main task.");
  if (every && !(REPEAT_OPTIONS as readonly string[]).includes(every)) return fail("Pick how often it repeats.");
  if (until && !DAY_RE.test(until)) return fail("Pick a valid end date.");
  const { error } = await supabaseAdmin.from("hod_tasks").update({ repeat_every: every || null, repeat_until: every ? until || null : null }).eq("id", id);
  if (error) return fail(/repeat_every/.test(error.message) ? "Repeating tasks aren't set up in the database yet." : error.message);
  await logActivity(id, ctx, "changed", "Repeat", null, every ? `${every}${until ? ` until ${until}` : ""}` : "Does not repeat");
  revalidatePath(`/leadership-action-meeting/tasks/${id}`);
  return ok(undefined);
}

/** When a repeating task is closed, add the next one with its dates moved on and its checklist unticked. */
async function addNextRepeat(id: string, ctx: HodContext) {
  try {
    const { data: t, error } = await supabaseAdmin
      .from("hod_tasks")
      .select("id, project_id, tasklist_id, title, description, priority, owner_id, start_date, due_date, repeat_every, repeat_until")
      .eq("id", id)
      .maybeSingle();
    if (error || !t?.repeat_every || !t.due_date) return;
    const { data: already } = await supabaseAdmin.from("hod_tasks").select("id").eq("repeated_from", id).eq("is_deleted", false).maybeSingle();
    if (already) return;
    const due = moveOn(t.due_date as string, t.repeat_every as string)!;
    if (t.repeat_until && due > (t.repeat_until as string)) return;
    const code = await nextTaskCode(t.project_id as string);
    const { data: n, error: insErr } = await supabaseAdmin
      .from("hod_tasks")
      .insert({
        code,
        project_id: t.project_id,
        tasklist_id: t.tasklist_id,
        title: t.title,
        description: t.description,
        status: "Open",
        priority: t.priority,
        owner_id: t.owner_id,
        start_date: moveOn(t.start_date as string | null, t.repeat_every as string),
        due_date: due,
        original_due_date: due,
        repeat_every: t.repeat_every,
        repeat_until: t.repeat_until,
        repeated_from: id,
        created_by: ctx.userId,
        created_by_name: ctx.name,
      })
      .select("id")
      .single();
    if (insErr || !n) return;
    const [{ data: hs }, { data: items }] = await Promise.all([
      supabaseAdmin.from("hod_task_helpers").select("user_id").eq("task_id", id),
      supabaseAdmin.from("hod_task_checklist").select("body, sort_order").eq("task_id", id),
    ]);
    if (hs?.length) await supabaseAdmin.from("hod_task_helpers").insert(hs.map((h: { user_id: string }) => ({ task_id: n.id, user_id: h.user_id })));
    if (items?.length) await supabaseAdmin.from("hod_task_checklist").insert(items.map((i: { body: string; sort_order: number }) => ({ task_id: n.id, body: i.body, sort_order: i.sort_order, created_by: ctx.userId })));
    await logActivity(n.id as string, ctx, "created", null, null, `Repeat of ${t.title} (${t.repeat_every})`);
    await alertTaskPeople(n.id as string, ctx, "is due again", `The ${String(t.repeat_every).toLowerCase()} task "${t.title}" is due ${due}.`, "HOD_MEET_TASK_ASSIGNED");
  } catch {
    // The close itself must stand even if the next copy can't be added.
  }
}

/* ------------------------------------------------------------------ */
/* Full backup (Excel, built in the browser)                           */
/* ------------------------------------------------------------------ */

export interface HodBackup {
  projects: Record<string, string | number | null>[];
  tasks: Record<string, string | number | null>[];
  updates: Record<string, string | number | null>[];
  dueChanges: Record<string, string | number | null>[];
  checklist: Record<string, string | number | null>[];
}

async function allRows<T>(table: string, cols: string, filter: (q: any) => any = (q) => q): Promise<T[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const out: T[] = [];
  for (let from = 0; from < 100000; from += 1000) {
    const { data, error } = await filter(supabaseAdmin.from(table).select(cols)).range(from, from + 999);
    if (error || !data?.length) break;
    out.push(...(data as T[]));
    if (data.length < 1000) break;
  }
  return out;
}

/** Everything in Leadership Action Meeting for admins: projects, tasks, updates, due-date changes and checklists. */
export async function getHodBackup(): Promise<Result<HodBackup>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only Leadership Action Meeting admins can download the full backup.");
  try {
    type P = { id: string; code: string; name: string; status: string; group_id: string | null; owner_id: string | null; start_date: string | null; end_date: string | null; is_deleted: boolean };
    type T = { id: string; code: string; project_id: string; tasklist_id: string | null; parent_task_id: string | null; title: string; description: string | null; status: string; priority: string; owner_id: string | null; start_date: string | null; due_date: string | null; original_due_date: string | null; due_change_count: number | null; completed_on: string | null; created_by_name: string | null; created_at: string; is_deleted: boolean };
    const [projects, tasks, groups, lists, comments, dues, checks] = await Promise.all([
      allRows<P>("hod_projects", "id, code, name, status, group_id, owner_id, start_date, end_date, is_deleted"),
      allRows<T>("hod_tasks", "id, code, project_id, tasklist_id, parent_task_id, title, description, status, priority, owner_id, start_date, due_date, original_due_date, due_change_count, completed_on, created_by_name, created_at, is_deleted"),
      readGroups(),
      allRows<{ id: string; name: string }>("hod_tasklists", "id, name"),
      allRows<{ task_id: string; author_name: string | null; body: string; created_at: string }>("hod_task_comments", "task_id, author_name, body, created_at", (q) => q.eq("is_deleted", false)),
      allRows<{ task_id: string; old_date: string | null; new_date: string | null; reason: string | null; changed_by_name: string | null; created_at: string }>("hod_task_due_changes", "task_id, old_date, new_date, reason, changed_by_name, created_at"),
      allRows<{ task_id: string; body: string; is_done: boolean; done_at: string | null }>("hod_task_checklist", "task_id, body, is_done, done_at"),
    ]);
    const names = await nameMap([...projects.map((p) => p.owner_id), ...tasks.map((t) => t.owner_id)]);
    const pm = new Map(projects.map((p) => [p.id, p]));
    const tm = new Map(tasks.map((t) => [t.id, t]));
    const gm = new Map(groups.map((g) => [g.id, g.name]));
    const lm = new Map(lists.map((l) => [l.id, l.name]));
    const code = (taskId: string) => tm.get(taskId)?.code || "";
    await audit(ctx, "Settings", "Downloaded full backup", `${projects.length} projects, ${tasks.length} tasks`);
    return ok({
      projects: projects.map((p) => ({ Code: p.code, Name: p.name, Status: p.status, Group: p.group_id ? gm.get(p.group_id) || "" : "", Owner: p.owner_id ? names.get(p.owner_id) || "" : "", Start: p.start_date, End: p.end_date, Deleted: p.is_deleted ? "Yes" : "" })),
      tasks: tasks.map((t) => ({
        Code: t.code,
        Project: pm.get(t.project_id)?.name || "",
        "Task list": t.tasklist_id ? lm.get(t.tasklist_id) || "" : "",
        "Sub-task of": t.parent_task_id ? code(t.parent_task_id) : "",
        Title: t.title,
        Description: t.description,
        Status: t.status,
        Priority: t.priority,
        Owner: t.owner_id ? names.get(t.owner_id) || "" : "",
        Start: t.start_date,
        Due: t.due_date,
        "First due": t.original_due_date,
        "Times moved": t.due_change_count || 0,
        "Completed on": t.completed_on,
        "Added by": t.created_by_name,
        "Added on": t.created_at?.slice(0, 10) || null,
        Deleted: t.is_deleted ? "Yes" : "",
      })),
      updates: comments.map((c) => ({ Task: code(c.task_id), By: c.author_name, Update: c.body, On: c.created_at })),
      dueChanges: dues.map((d) => ({ Task: code(d.task_id), From: d.old_date, To: d.new_date, Reason: d.reason, By: d.changed_by_name, On: d.created_at })),
      checklist: checks.map((c) => ({ Task: code(c.task_id), Item: c.body, Done: c.is_done ? "Yes" : "", "Done on": c.done_at })),
    });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Couldn't build the backup.");
  }
}

/* ------------------------------------------------------------------ */
/* Masters: status and priority lists; alert settings; project dates   */
/* ------------------------------------------------------------------ */

/** Statuses that must always exist: Open, and the closing ones that reports and reminders rely on. */
const FIXED_STATUSES = ["Open", ...DONE_STATUSES];

export interface HodLists {
  statuses: string[];
  priorities: string[];
  /** Custom task fields (id and label), for exports. */
  fields?: { id: string; label: string }[];
  /** Statuses that ask for a reason. Empty unless an admin turns the option on (Zoho asks for none). */
  reasonStatuses?: string[];
  /** Colours an admin picked, by status or priority name (#rrggbb). */
  colors?: HodListColors;
}

export interface HodListColors {
  status: Record<string, string>;
  priority: Record<string, string>;
}


export interface HodCustomField {
  id: string;
  label: string;
  type: "text" | "number" | "date" | "select";
  options: string[];
}

interface HodConfig extends HodLists {
  colors: HodListColors;
  stages: string[];
  customFields: HodCustomField[];
  ready: boolean;
  strict: boolean;
  alerts: Record<string, string>;
  emailOn: boolean;
  statusReasonOn: boolean;
}

const readHodConfigCached = cache(readHodConfigUncached);
/** Settings, read once per page view. After a save in the same request, pass fresh = true. */
async function readHodConfig(fresh = false): Promise<HodConfig> {
  return fresh ? readHodConfigUncached() : readHodConfigCached();
}
async function readHodConfigUncached(): Promise<HodConfig> {
  const list = (v: unknown, fallback: readonly string[]) => (Array.isArray(v) && v.length ? v.map(String) : [...fallback]);
  const { data: more } = await supabaseAdmin.from("hod_settings").select("project_stages, custom_fields").eq("id", 1).maybeSingle();
  const stages = list(more?.project_stages, []);
  const customFields = (Array.isArray(more?.custom_fields) ? more!.custom_fields : []) as HodCustomField[];
  const { data: sr } = await supabaseAdmin.from("hod_settings").select("status_reason_on").eq("id", 1).maybeSingle();
  const statusReasonOn = Boolean(sr?.status_reason_on);
  // read on its own so the module keeps working before the colour column exists
  const { data: lc } = await supabaseAdmin.from("hod_settings").select("list_colors").eq("id", 1).maybeSingle();
  const rawColors = (lc?.list_colors || {}) as Partial<HodListColors>;
  const colors: HodListColors = { status: rawColors.status || {}, priority: rawColors.priority || {} };
  const { data, error } = await supabaseAdmin.from("hod_settings").select("task_statuses, task_priorities, alert_prefs, strict_project_dates, email_alerts").eq("id", 1).maybeSingle();
  if (error || !data) {
    const { data: e } = await supabaseAdmin.from("hod_settings").select("email_alerts").eq("id", 1).maybeSingle();
    return { ready: false, colors, stages, customFields, statuses: [...TASK_STATUSES], priorities: [...PRIORITIES], strict: false, alerts: {}, emailOn: Boolean(e?.email_alerts), statusReasonOn, reasonStatuses: statusReasonOn ? [...REASON_STATUSES] : [] };
  }
  return {
    ready: true,
    colors,
    stages,
    customFields,
    statuses: list(data.task_statuses, TASK_STATUSES),
    priorities: list(data.task_priorities, PRIORITIES),
    strict: Boolean(data.strict_project_dates),
    alerts: (data.alert_prefs as Record<string, string>) || {},
    emailOn: Boolean(data.email_alerts),
    statusReasonOn,
    reasonStatuses: statusReasonOn ? [...REASON_STATUSES] : [],
  };
}

async function alertMode(event: string): Promise<{ send: boolean; email: boolean }> {
  const c = await readHodConfig();
  const m = c.alerts[event] || "both";
  return { send: m !== "off", email: m === "both" && c.emailOn };
}

/** With strict project dates on, a task's start and due date must sit inside the project's dates. */
async function outsideProject(cfg: HodConfig, projectId: string, start: string | null | undefined, due: string | null | undefined): Promise<string | null> {
  if (!cfg.strict) return null;
  const { data: p } = await supabaseAdmin.from("hod_projects").select("start_date, end_date").eq("id", projectId).maybeSingle();
  if (!p) return null;
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  for (const d of [start, due]) {
    if (!d) continue;
    if (p.start_date && d < (p.start_date as string)) return `Dates must be on or after the project's start, ${fmt(p.start_date as string)}.`;
    if (p.end_date && d > (p.end_date as string)) return `Dates must be on or before the project's end, ${fmt(p.end_date as string)}. Ask a project manager to move the project end first.`;
  }
  return null;
}

export interface HodMasters extends HodLists {
  ready: boolean;
  canEdit: boolean;
  strict: boolean;
  statusReasonOn: boolean;
  alerts: { id: string; label: string; mode: string }[];
  emailOn: boolean;
  fixedStatuses: string[];
  inUse: { statuses: Record<string, number>; priorities: Record<string, number> };
}

/** Saves every task's current start and due date as the project's baseline (plan to compare against). */
export async function setHodBaseline(projectId: string, clear = false): Promise<Result<{ tasks: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_PROJECT_EDIT") || !inScope(ctx, projectId)) return fail("Only project managers and admins can set the baseline.");
  const raw = await tasksOfProjects([projectId]);
  const groups = new Map<string, string[]>();
  raw.forEach((t) => {
    const k = clear ? "|" : `${t.start_date || ""}|${t.due_date || ""}`;
    groups.set(k, [...(groups.get(k) || []), t.id]);
  });
  for (const [k, ids] of groups) {
    const [a, b] = k.split("|");
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await supabaseAdmin.from("hod_tasks").update({ baseline_start: a || null, baseline_due: b || null }).in("id", ids.slice(i, i + 200));
      if (error) return fail(/baseline/.test(error.message) ? "Baselines aren't set up in the database yet." : error.message);
    }
  }
  await supabaseAdmin.from("hod_projects").update(clear ? { baseline_at: null, baseline_by_name: null } : { baseline_at: new Date().toISOString(), baseline_by_name: ctx.name }).eq("id", projectId);
  await audit(ctx, "Project", clear ? "Cleared baseline" : "Saved baseline", `${raw.length} tasks`, projectId);
  revalidatePath(`/leadership-action-meeting/projects/${projectId}`);
  return ok({ tasks: raw.length });
}

/** Project stages and custom task fields. */
export async function getHodSetup(): Promise<Result<{ stages: string[]; customFields: HodCustomField[]; canEdit: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const c = await readHodConfig();
  return ok({ stages: c.stages, customFields: c.customFields, canEdit: has(ctx, "HOD_MEET_MANAGE") });
}

export async function saveHodSetup(input: { stages?: string[]; customFields?: HodCustomField[] }): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only Leadership Action Meeting admins can change these settings.");
  const patch: Record<string, unknown> = { updated_by: ctx.userId, updated_at: new Date().toISOString() };
  const notes: string[] = [];
  if (input.stages) {
    const l = Array.from(new Set(input.stages.map((x) => String(x || "").trim()).filter(Boolean)));
    if (l.length > 15 || l.some((x) => x.length > 40)) return fail("Keep to 15 stages of up to 40 characters.");
    patch.project_stages = l;
    notes.push(`Stages: ${l.join(", ")}`);
  }
  if (input.customFields) {
    const seen = new Set<string>();
    const l: HodCustomField[] = [];
    for (const f of input.customFields) {
      const label = String(f.label || "").trim().slice(0, 40);
      if (!label) continue;
      if (!["text", "number", "date", "select"].includes(f.type)) return fail("Pick a valid field type.");
      const id = f.id && /^[a-z0-9_]{1,40}$/.test(f.id) ? f.id : label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || `f${l.length + 1}`;
      if (seen.has(id)) return fail(`Two fields share the name "${label}".`);
      seen.add(id);
      const options = f.type === "select" ? Array.from(new Set((f.options || []).map((o) => String(o).trim()).filter(Boolean))).slice(0, 30) : [];
      if (f.type === "select" && !options.length) return fail(`Give choices for "${label}".`);
      l.push({ id, label, type: f.type, options });
    }
    if (l.length > 20) return fail("Keep to 20 custom fields.");
    patch.custom_fields = l;
    notes.push(`Custom fields: ${l.map((f) => f.label).join(", ") || "none"}`);
  }
  const { error } = await supabaseAdmin.from("hod_settings").update(patch).eq("id", 1);
  if (error) return fail(/project_stages|custom_fields/.test(error.message) ? "These settings aren't set up in the database yet." : error.message);
  await audit(ctx, "Masters", "Changed stages or custom fields", notes.join(" · "));
  revalidatePath("/leadership-action-meeting", "layout");
  return ok(undefined);
}

/** Saves a task's custom field values (owner, helper or editor). */
export async function setHodTaskCustom(taskId: string, values: Record<string, string>): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id, owner_id, created_by, custom").eq("id", taskId).eq("is_deleted", false).maybeSingle();
  if (!t || !inScope(ctx, t.project_id as string)) return fail("Task not found.");
  if (!mayEditTask(ctx, t) && !ownsTask(ctx, t)) return fail("Only the owner or an editor can change these fields.");
  const cfg = await readHodConfig();
  const next: Record<string, string> = { ...((t.custom as Record<string, string>) || {}) };
  const changes: string[] = [];
  for (const f of cfg.customFields) {
    if (!(f.id in values)) continue;
    const v = String(values[f.id] ?? "").trim().slice(0, 300);
    if (v && f.type === "number" && Number.isNaN(Number(v))) return fail(`${f.label} must be a number.`);
    if (v && f.type === "date" && !DAY_RE.test(v)) return fail(`${f.label} must be a date.`);
    if (v && f.type === "select" && !f.options.includes(v)) return fail(`Pick a ${f.label} from the list.`);
    if ((next[f.id] || "") !== v) changes.push(`${f.label}: ${next[f.id] || "—"} → ${v || "—"}`);
    if (v) next[f.id] = v;
    else delete next[f.id];
  }
  if (!changes.length) return ok(undefined);
  const { error } = await supabaseAdmin.from("hod_tasks").update({ custom: next, updated_at: new Date().toISOString() }).eq("id", taskId);
  if (error) return fail(error.message);
  for (const c of changes) await logActivity(taskId, ctx, "changed", c.split(":")[0], null, c.split(": ").slice(1).join(": "));
  revalidatePath(`/leadership-action-meeting/tasks/${taskId}`);
  return ok(undefined);
}

/** Lists for pickers on every screen (deduplicated per request via React cache). */
const getHodListsCached = cache(async (): Promise<Result<HodLists>> => {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const c = await readHodConfig();
  return ok({ colors: c.colors, statuses: c.statuses, priorities: c.priorities, fields: c.customFields.map((f) => ({ id: f.id, label: f.label })), reasonStatuses: c.reasonStatuses });
});
export async function getHodLists(): Promise<Result<HodLists>> {
  return getHodListsCached();
}

export async function getHodMasters(): Promise<Result<HodMasters>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const c = await readHodConfig();
  const counts = { statuses: {} as Record<string, number>, priorities: {} as Record<string, number> };
  const rows = await allRows<{ status: string; priority: string }>("hod_tasks", "status, priority", (q) => q.eq("is_deleted", false));
  rows.forEach((r) => {
    counts.statuses[r.status] = (counts.statuses[r.status] || 0) + 1;
    counts.priorities[r.priority] = (counts.priorities[r.priority] || 0) + 1;
  });
  return ok({
    ready: c.ready,
    canEdit: has(ctx, "HOD_MEET_MANAGE"),
    statuses: c.statuses,
    priorities: c.priorities,
    colors: c.colors,
    strict: c.strict,
    statusReasonOn: c.statusReasonOn,
    emailOn: c.emailOn,
    fixedStatuses: FIXED_STATUSES,
    alerts: HOD_ALERT_EVENTS.map((e) => ({ ...e, mode: c.alerts[e.id] || "both" })),
    inUse: counts,
  });
}

export async function saveHodMasters(input: { colors?: Partial<HodListColors>; statuses?: string[]; priorities?: string[]; strict?: boolean; statusReasonOn?: boolean; alerts?: Record<string, string> }): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only Leadership Action Meeting admins can change these settings.");
  const before = await readHodConfig();
  if (!before.ready) return fail("These settings aren't set up in the database yet.");
  const clean = (l: string[]) => Array.from(new Set(l.map((x) => String(x || "").trim()).filter(Boolean)));
  const patch: Record<string, unknown> = { updated_by: ctx.userId, updated_at: new Date().toISOString() };
  const notes: string[] = [];
  if (input.statuses) {
    const l = clean(input.statuses);
    if (l.some((x) => x.length > 30)) return fail("Keep each status under 30 characters.");
    const missing = FIXED_STATUSES.filter((f) => !l.includes(f));
    if (missing.length) return fail(`${missing.join(", ")} must stay on the list; reports and reminders rely on them.`);
    if (l.length > 15) return fail("Keep the list to 15 statuses or fewer.");
    patch.task_statuses = l;
    notes.push(`Statuses: ${l.join(", ")}`);
  }
  if (input.priorities) {
    const l = clean(input.priorities);
    if (l.some((x) => x.length > 20)) return fail("Keep each priority under 20 characters.");
    if (!l.includes("None")) return fail("None must stay on the priority list.");
    if (l.length > 10) return fail("Keep the list to 10 priorities or fewer.");
    patch.task_priorities = l;
    notes.push(`Priorities: ${l.join(", ")}`);
  }
  if (input.colors) {
    const hex = /^#[0-9a-fA-F]{6}$/;
    const pick = (m: Record<string, string> | undefined, names: string[]) => Object.fromEntries(Object.entries(m || {}).filter(([n, c]) => names.includes(n) && hex.test(c)).map(([n, c]) => [n, c.toLowerCase()]));
    const statuses = (patch.task_statuses as string[] | undefined) || before.statuses;
    const priorities = (patch.task_priorities as string[] | undefined) || before.priorities;
    patch.list_colors = {
      status: input.colors.status ? pick(input.colors.status, statuses) : before.colors.status,
      priority: input.colors.priority ? pick(input.colors.priority, priorities) : before.colors.priority,
    };
    notes.push("Status and priority colours changed");
  }
  if (input.strict !== undefined) {
    patch.strict_project_dates = !!input.strict;
    notes.push(`Keep task dates inside project dates: ${input.strict ? "on" : "off"}`);
  }
  if (input.statusReasonOn !== undefined) {
    patch.status_reason_on = !!input.statusReasonOn;
    notes.push(`Ask for a reason on On hold or Cancelled: ${input.statusReasonOn ? "on" : "off"}`);
  }
  if (input.alerts) {
    const a: Record<string, string> = {};
    for (const e of HOD_ALERT_EVENTS) {
      const m = input.alerts[e.id];
      if (m && !["both", "app", "off"].includes(m)) return fail("Pick a valid alert setting.");
      if (m) a[e.id] = m;
    }
    patch.alert_prefs = { ...before.alerts, ...a };
    notes.push(`Alerts: ${Object.entries(a).map(([k, v]) => `${HOD_ALERT_EVENTS.find((e) => e.id === k)?.label}: ${v}`).join("; ")}`);
  }
  const { error } = await supabaseAdmin.from("hod_settings").update(patch).eq("id", 1);
  if (error) return fail(error.message);
  await audit(ctx, "Masters", "Changed lists and alert settings", notes.join(" · "));
  revalidatePath("/leadership-action-meeting", "layout");
  return ok(undefined);
}

/* ------------------------------------------------------------------ */
/* Phase 2: task dependencies                                          */
/* ------------------------------------------------------------------ */

export interface HodDepTask {
  id: string;
  code: string;
  title: string;
  status: string;
  due_date: string | null;
  owner_name: string | null;
  /** Link type and lag, on "waits for" rows. */
  dep_type?: string;
  lag_days?: number;
}

async function depTasks(ids: string[]): Promise<Map<string, HodDepTask>> {
  const out = new Map<string, HodDepTask>();
  if (!ids.length) return out;
  const { data } = await supabaseAdmin.from("hod_tasks").select("id, code, title, status, due_date, owner_id").in("id", ids).eq("is_deleted", false);
  const names = await nameMap((data || []).map((t: { owner_id: string | null }) => t.owner_id));
  (data || []).forEach((t: { id: string; code: string; title: string; status: string; due_date: string | null; owner_id: string | null }) =>
    out.set(t.id, { id: t.id, code: t.code, title: t.title, status: t.status, due_date: t.due_date, owner_name: t.owner_id ? names.get(t.owner_id) || null : null }),
  );
  return out;
}

/** What this task waits for, and what waits for it. */
export async function getHodDependencies(taskId: string): Promise<Result<{ ready: boolean; waitsFor: HodDepTask[]; blocks: HodDepTask[]; options: HodDepTask[]; canEdit: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id, owner_id, created_by").eq("id", taskId).eq("is_deleted", false).maybeSingle();
  if (!t || !inScope(ctx, t.project_id as string)) return fail("Task not found.");
  let a = await supabaseAdmin.from("hod_task_dependencies").select("depends_on_id, dep_type, lag_days").eq("task_id", taskId);
  if (a.error) a = (await supabaseAdmin.from("hod_task_dependencies").select("depends_on_id").eq("task_id", taskId)) as typeof a;
  const b = await supabaseAdmin.from("hod_task_dependencies").select("task_id").eq("depends_on_id", taskId);
  if (a.error) return ok({ ready: false, waitsFor: [], blocks: [], options: [], canEdit: false });
  const links = new Map((a.data || []).map((x: { depends_on_id: string; dep_type?: string; lag_days?: number }) => [x.depends_on_id, { dep_type: x.dep_type || "FS", lag_days: x.lag_days || 0 }]));
  const waitIds = [...links.keys()];
  const blockIds = (b.data || []).map((x: { task_id: string }) => x.task_id);
  const m = await depTasks([...waitIds, ...blockIds]);
  const canEdit = mayEditTask(ctx, t);
  let options: HodDepTask[] = [];
  if (canEdit) {
    const { data: all } = await supabaseAdmin.from("hod_tasks").select("id, code, title, status, due_date").eq("project_id", t.project_id).eq("is_deleted", false).neq("id", taskId).order("code").limit(2000);
    options = (all || [])
      .filter((x: { id: string }) => !waitIds.includes(x.id))
      .map((x: { id: string; code: string; title: string; status: string; due_date: string | null }) => ({ ...x, owner_name: null }));
  }
  return ok({ ready: true, waitsFor: waitIds.filter((i) => m.has(i)).map((i) => ({ ...m.get(i)!, ...links.get(i)! })), blocks: blockIds.map((i) => m.get(i)).filter(Boolean) as HodDepTask[], options, canEdit });
}

/** True when `from` can reach `to` by following "waits for" links (so adding to→from would make a loop). */
async function reaches(from: string, to: string): Promise<boolean> {
  const seen = new Set<string>([from]);
  let frontier = [from];
  for (let depth = 0; depth < 50 && frontier.length; depth++) {
    const { data } = await supabaseAdmin.from("hod_task_dependencies").select("depends_on_id").in("task_id", frontier);
    const next = (data || []).map((x: { depends_on_id: string }) => x.depends_on_id).filter((x) => !seen.has(x));
    if (next.includes(to)) return true;
    next.forEach((x) => seen.add(x));
    frontier = next;
  }
  return false;
}

export async function addHodDependency(taskId: string, dependsOnId: string, depType = "FS", lagDays = 0): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (taskId === dependsOnId) return fail("A task can't wait for itself.");
  const { data: rows } = await supabaseAdmin.from("hod_tasks").select("id, code, title, project_id, owner_id, created_by, start_date, due_date").in("id", [taskId, dependsOnId]).eq("is_deleted", false);
  const t = (rows || []).find((r: { id: string }) => r.id === taskId);
  const d = (rows || []).find((r: { id: string }) => r.id === dependsOnId);
  if (!t || !d || !inScope(ctx, t.project_id as string)) return fail("Task not found.");
  if (t.project_id !== d.project_id) return fail("Both tasks must be in the same project.");
  if (!mayEditTask(ctx, t)) return fail("You can edit only tasks you added or own.");
  if (await reaches(dependsOnId, taskId)) return fail(`${d.code} already waits for ${t.code}, directly or through other tasks. That would make a loop.`);
  if (!DEP_TYPES.some((x) => x.id === depType)) return fail("Pick a valid link type.");
  const lag = Math.round(Number(lagDays) || 0);
  if (Math.abs(lag) > 365) return fail("Lag must be within 365 days.");
  const row: Record<string, unknown> = { task_id: taskId, depends_on_id: dependsOnId, created_by: ctx.userId };
  if (depType !== "FS" || lag) Object.assign(row, { dep_type: depType, lag_days: lag });
  const { error } = await supabaseAdmin.from("hod_task_dependencies").insert(row);
  if (error) return fail(/duplicate/.test(error.message) ? "That link is already there." : /hod_task_dependencies/.test(error.message) ? "Dependencies aren't set up in the database yet." : error.message);
  await logActivity(taskId, ctx, "Dependency", null, null, `Waits for ${d.code} ${d.title} (${depLabel(depType, lag)})`);
  revalidatePath(`/leadership-action-meeting/tasks/${taskId}`);
  return ok(undefined);
}

/** Change a link's type or lag. */
export async function setHodDependency(taskId: string, dependsOnId: string, depType: string, lagDays: number): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id, owner_id, created_by").eq("id", taskId).maybeSingle();
  if (!t || !inScope(ctx, t.project_id as string)) return fail("Task not found.");
  if (!mayEditTask(ctx, t)) return fail("You can edit only tasks you added or own.");
  if (!DEP_TYPES.some((x) => x.id === depType)) return fail("Pick a valid link type.");
  const lag = Math.round(Number(lagDays) || 0);
  if (Math.abs(lag) > 365) return fail("Lag must be within 365 days.");
  const { error } = await supabaseAdmin.from("hod_task_dependencies").update({ dep_type: depType, lag_days: lag }).eq("task_id", taskId).eq("depends_on_id", dependsOnId);
  if (error) return fail(/dep_type|lag_days/.test(error.message) ? "Link types aren't set up in the database yet." : error.message);
  const { data: d } = await supabaseAdmin.from("hod_tasks").select("code").eq("id", dependsOnId).maybeSingle();
  await logActivity(taskId, ctx, "Dependency", null, null, `Link to ${d?.code || "a task"} is now ${depLabel(depType, lag)}`);
  revalidatePath(`/leadership-action-meeting/tasks/${taskId}`);
  return ok(undefined);
}

export interface HodShiftRow {
  id: string;
  code: string;
  title: string;
  start_date: string | null;
  due_date: string | null;
  new_start: string | null;
  new_due: string | null;
  canEdit: boolean;
}

/** Every task waiting on this one (and on those, in turn), moved by the same number of days as this task's due date. */
async function shiftPlan(ctx: HodContext, taskId: string, oldDue: string | null, newDue: string): Promise<HodShiftRow[]> {
  if (!oldDue) return [];
  const delta = day(newDue) - day(oldDue);
  if (!delta) return [];
  const out: HodShiftRow[] = [];
  const seen = new Set<string>([taskId]);
  let frontier = [taskId];
  for (let depth = 0; depth < 30 && frontier.length; depth++) {
    const { data, error } = await supabaseAdmin.from("hod_task_dependencies").select("task_id").in("depends_on_id", frontier);
    if (error) break;
    const next = Array.from(new Set((data || []).map((x: { task_id: string }) => x.task_id))).filter((x) => !seen.has(x));
    if (!next.length) break;
    next.forEach((x) => seen.add(x));
    const { data: rows } = await supabaseAdmin.from("hod_tasks").select("id, code, title, status, start_date, due_date, owner_id, created_by").in("id", next).eq("is_deleted", false);
    for (const r of (rows || []) as { id: string; code: string; title: string; status: string; start_date: string | null; due_date: string | null; owner_id: string | null; created_by: string | null }[]) {
      if (isDone(r.status)) continue;
      out.push({
        id: r.id,
        code: r.code,
        title: r.title,
        start_date: r.start_date,
        due_date: r.due_date,
        new_start: r.start_date ? addDaysYYYYMMDD(r.start_date, delta) : null,
        new_due: r.due_date ? addDaysYYYYMMDD(r.due_date, delta) : null,
        canEdit: mayEditTask(ctx, r) || ownsTask(ctx, r),
      });
    }
    frontier = next;
  }
  return out;
}

/** Preview of what moves with a due-date change, shown before saving. */
export async function previewHodShift(taskId: string, newDue: string): Promise<Result<{ rows: HodShiftRow[]; days: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!DAY_RE.test(newDue || "")) return ok({ rows: [], days: 0 });
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("project_id, due_date").eq("id", taskId).maybeSingle();
  if (!t || !inScope(ctx, t.project_id as string)) return fail("Task not found.");
  const rows = await shiftPlan(ctx, taskId, t.due_date as string | null, newDue);
  return ok({ rows, days: t.due_date ? day(newDue) - day(t.due_date as string) : 0 });
}

export async function removeHodDependency(taskId: string, dependsOnId: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id, owner_id, created_by").eq("id", taskId).maybeSingle();
  if (!t || !inScope(ctx, t.project_id as string)) return fail("Task not found.");
  if (!mayEditTask(ctx, t)) return fail("You can edit only tasks you added or own.");
  const { data: d } = await supabaseAdmin.from("hod_tasks").select("code, title").eq("id", dependsOnId).maybeSingle();
  const { error } = await supabaseAdmin.from("hod_task_dependencies").delete().eq("task_id", taskId).eq("depends_on_id", dependsOnId);
  if (error) return fail(error.message);
  await logActivity(taskId, ctx, "Dependency", null, d ? `Waits for ${d.code} ${d.title}` : "A dependency", null);
  revalidatePath(`/leadership-action-meeting/tasks/${taskId}`);
  return ok(undefined);
}

/** When a task closes, tell the owners of tasks that were waiting only on it that they can go ahead. */
async function releaseWaiting(id: string, ctx: HodContext) {
  try {
    const { data: waiting, error } = await supabaseAdmin.from("hod_task_dependencies").select("task_id").eq("depends_on_id", id);
    if (error || !waiting?.length) return;
    const waitingIds = Array.from(new Set((waiting as { task_id: string }[]).map((w) => w.task_id)));
    const [{ data: me }, { data: allDeps }] = await Promise.all([
      supabaseAdmin.from("hod_tasks").select("code, title").eq("id", id).maybeSingle(),
      supabaseAdmin.from("hod_task_dependencies").select("task_id, depends_on_id").in("task_id", waitingIds),
    ]);
    const depsByTask = new Map<string, string[]>();
    const allDepIds = new Set<string>();
    ((allDeps || []) as { task_id: string; depends_on_id: string }[]).forEach((d) => {
      const arr = depsByTask.get(d.task_id) || [];
      arr.push(d.depends_on_id);
      depsByTask.set(d.task_id, arr);
      allDepIds.add(d.depends_on_id);
    });
    const statusById = new Map<string, string>();
    if (allDepIds.size) {
      const depArr = Array.from(allDepIds);
      for (let i = 0; i < depArr.length; i += 200) {
        const { data: statuses } = await supabaseAdmin.from("hod_tasks").select("id, status").in("id", depArr.slice(i, i + 200)).eq("is_deleted", false);
        ((statuses || []) as { id: string; status: string }[]).forEach((s) => statusById.set(s.id, s.status));
      }
    }
    const ready = waitingIds.filter((tid) => {
      const depIds = depsByTask.get(tid) || [];
      return !depIds.some((did) => {
        const st = statusById.get(did);
        return st !== undefined && !isDone(st);
      });
    });
    await Promise.all(
      ready.map((tid) =>
        alertTaskPeople(tid, ctx, "can start", `${me?.code || "The task it waited for"} ${me?.title || ""} is closed, so nothing is holding this task now.`, "HOD_MEET_TASK_STATUS")
      )
    );
  } catch {
    // never undo the close
  }
}

/* ------------------------------------------------------------------ */
/* Phase 2: workload per person                                        */
/* ------------------------------------------------------------------ */

export interface HodWorkloadRow {
  id: string;
  name: string;
  open: number;
  overdue: number;
  noDate: number;
  high: number;
  atRisk: number;
  weeks: number[];
}

export interface HodWorkload {
  weeks: { from: string; label: string }[];
  rows: HodWorkloadRow[];
  projects: { id: string; name: string }[];
  groups: HodGroup[];
}

/** Open tasks per owner: overdue, each of the next six weeks, and later, across the projects you see. */
export async function getHodWorkload(filters: { project?: string; group?: string } = {}): Promise<Result<HodWorkload>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  try {
    const [all, groups] = await Promise.all([scopedProjects(ctx), readGroups()]);
    const projects = all.filter((p: { id: string; group_id: string | null; status: string; is_archived?: boolean }) => (!filters.project || p.id === filters.project) && (!filters.group || p.group_id === filters.group) && !p.is_archived);
    const raw = (await tasksOfProjects(projects.map((p: { id: string }) => p.id))).filter((t) => !isDone(t.status) && t.owner_id);
    const today = todayIST();
    const monday = addDaysYYYYMMDD(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7))!;
    const weeks = Array.from({ length: 6 }, (_, i) => {
      const from = addDaysYYYYMMDD(monday, i * 7)!;
      return { from, label: i === 0 ? "This week" : new Date(`${from}T12:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }) };
    });
    const later = addDaysYYYYMMDD(monday, 42)!;
    const health = new Map<string, string | null>();
    const ids = raw.map((t) => t.id);
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await supabaseAdmin.from("hod_tasks").select("id, health").in("id", ids.slice(i, i + 200));
      if (error) break;
      (data || []).forEach((x: { id: string; health: string | null }) => health.set(x.id, x.health));
    }
    const per = new Map<string, HodWorkloadRow>();
    for (const t of raw) {
      const o = t.owner_id as string;
      const r = per.get(o) || { id: o, name: "", open: 0, overdue: 0, noDate: 0, high: 0, atRisk: 0, weeks: [0, 0, 0, 0, 0, 0, 0] };
      r.open++;
      if (t.priority === "High") r.high++;
      const h = health.get(t.id);
      if (h === "At risk" || h === "Blocked") r.atRisk++;
      if (!t.due_date) r.noDate++;
      else if (t.due_date < today) r.overdue++;
      else if (t.due_date >= later) r.weeks[6]++;
      else r.weeks[Math.max(0, Math.floor((day(t.due_date) - day(monday)) / 7))]++;
      per.set(o, r);
    }
    const names = await nameMap(Array.from(per.keys()));
    const rows = Array.from(per.values())
      .map((r) => ({ ...r, name: names.get(r.id) || "—" }))
      .sort((a, b) => b.overdue - a.overdue || b.open - a.open || a.name.localeCompare(b.name));
    return ok({ weeks, rows, projects: all.map((p: { id: string; name: string }) => ({ id: p.id, name: p.name })), groups });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Couldn't load the workload.");
  }
}

function day(d: string) {
  return Math.round(Date.parse(`${d}T00:00:00Z`) / 86400000);
}

/* ------------------------------------------------------------------ */
/* Phase 2: project templates                                          */
/* ------------------------------------------------------------------ */

export interface TplTask {
  title: string;
  description: string | null;
  priority: string;
  /** Days from the project start. */
  start: number | null;
  due: number;
  checklist: string[];
  subtasks: TplTask[];
}
export interface TplBody {
  lists: { name: string; tasks: TplTask[] }[];
  milestones: { name: string; start: number | null; end: number | null }[];
}

export interface HodTemplate {
  id: string;
  name: string;
  description: string | null;
  task_count: number;
  lists: number;
  created_by_name: string | null;
  created_at: string;
}

export async function listHodTemplates(): Promise<Result<{ ready: boolean; templates: HodTemplate[]; canEdit: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data, error } = await supabaseAdmin.from("hod_templates").select("id, name, description, task_count, body, created_by_name, created_at").eq("is_deleted", false).order("name");
  if (error) return ok({ ready: false, templates: [], canEdit: false });
  return ok({
    ready: true,
    canEdit: has(ctx, "HOD_MEET_PROJECT_CREATE"),
    templates: (data || []).map((t: { id: string; name: string; description: string | null; task_count: number; body: TplBody; created_by_name: string | null; created_at: string }) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      task_count: t.task_count,
      lists: t.body?.lists?.length || 0,
      created_by_name: t.created_by_name,
      created_at: t.created_at,
    })),
  });
}

/** Saves a project's task lists, tasks (dates as days from the project start), sub-tasks, checklists and milestones. */
export async function saveHodProjectAsTemplate(projectId: string, name: string, description: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!inScope(ctx, projectId) || !has(ctx, "HOD_MEET_PROJECT_CREATE")) return fail("Only people who can add projects can save templates.");
  const n = String(name || "").trim();
  if (!n || n.length > 120) return fail("Give the template a name of up to 120 characters.");
  const { data: p } = await supabaseAdmin.from("hod_projects").select("start_date").eq("id", projectId).maybeSingle();
  const [lists, ms, raw] = await Promise.all([
    supabaseAdmin.from("hod_tasklists").select("id, name").eq("project_id", projectId).eq("is_deleted", false).order("sort_order"),
    supabaseAdmin.from("hod_milestones").select("name, start_date, end_date").eq("project_id", projectId).eq("is_deleted", false).order("sort_order"),
    tasksOfProjects([projectId]),
  ]);
  const dates = raw.flatMap((t) => [t.start_date, t.due_date]).filter(Boolean) as string[];
  const base = (p?.start_date as string | null) || (dates.length ? dates.sort()[0] : todayIST());
  const off = (d: string | null | undefined) => (d ? day(d) - day(base) : null);
  const checks = new Map<string, string[]>();
  const ids = raw.map((t) => t.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabaseAdmin.from("hod_task_checklist").select("task_id, body").in("task_id", ids.slice(i, i + 200)).order("sort_order");
    if (error) break;
    (data || []).forEach((c: { task_id: string; body: string }) => checks.set(c.task_id, [...(checks.get(c.task_id) || []), c.body]));
  }
  // ids go in the URL: more than about 300 at once makes the request fail, so read them in parts
  const dmap = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data: desc } = await supabaseAdmin.from("hod_tasks").select("id, description").in("id", ids.slice(i, i + 200));
    (desc || []).forEach((d: { id: string; description: string | null }) => dmap.set(d.id, d.description));
  }
  const toTpl = (t: RawTask): TplTask => ({
    title: t.title,
    description: dmap.get(t.id) || null,
    priority: t.priority,
    start: off(t.start_date),
    due: off(t.due_date) ?? off(t.start_date) ?? 0,
    checklist: checks.get(t.id) || [],
    subtasks: raw.filter((s) => s.parent_task_id === t.id).map(toTpl),
  });
  const top = raw.filter((t) => !t.parent_task_id);
  const body: TplBody = {
    lists: [
      ...(lists.data || []).map((l: { id: string; name: string }) => ({ name: l.name, tasks: top.filter((t) => t.tasklist_id === l.id).map(toTpl) })),
      { name: "", tasks: top.filter((t) => !t.tasklist_id).map(toTpl) },
    ].filter((l) => l.name || l.tasks.length),
    milestones: (ms.data || []).map((m: { name: string; start_date: string | null; end_date: string | null }) => ({ name: m.name, start: off(m.start_date), end: off(m.end_date) })),
  };
  const { data, error } = await supabaseAdmin
    .from("hod_templates")
    .insert({ name: n, description: String(description || "").trim() || null, body, task_count: raw.length, created_by: ctx.userId, created_by_name: ctx.name })
    .select("id")
    .single();
  if (error) return fail(/hod_templates/.test(error.message) ? "Templates aren't set up in the database yet." : error.message);
  await audit(ctx, "Templates", "Saved project as template", `${n} (${raw.length} tasks)`, projectId);
  revalidatePath("/leadership-action-meeting/templates");
  return ok({ id: data.id as string });
}

/** A template's task lists, tasks and milestones, for the template editor. */
export async function getHodTemplateBody(id: string): Promise<Result<{ name: string; description: string | null; body: TplBody }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_PROJECT_CREATE")) return fail("Only people who can add projects can edit templates.");
  const { data, error } = await supabaseAdmin.from("hod_templates").select("name, description, body").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (error || !data) return fail("Template not found.");
  const body = (data.body || {}) as Partial<TplBody>;
  return ok({ name: data.name as string, description: (data.description as string | null) || null, body: { lists: body.lists || [], milestones: body.milestones || [] } });
}

/** Creates a template from scratch (id null) or saves changes to one. Day numbers count from the project start (day 0). */
export async function saveHodTemplate(id: string | null, input: { name: string; description?: string | null; body: TplBody }): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_PROJECT_CREATE")) return fail("Only people who can add projects can make templates.");
  const n = String(input.name || "").trim();
  if (!n || n.length > 120) return fail("Give the template a name of up to 120 characters.");
  const num = (v: unknown, allowNull: boolean): number | null => {
    if (v === null || v === undefined || v === "") return allowNull ? null : 0;
    const x = Math.round(Number(v));
    return Number.isFinite(x) ? Math.max(-3650, Math.min(3650, x)) : allowNull ? null : 0;
  };
  let count = 0;
  const cleanTask = (t: Partial<TplTask>): TplTask | null => {
    const title = String(t.title || "").trim().slice(0, 300);
    if (!title) return null;
    count++;
    return {
      title,
      description: String(t.description || "").trim().slice(0, 5000) || null,
      priority: String(t.priority || "None").slice(0, 40),
      start: num(t.start, true),
      due: num(t.due, false) as number,
      checklist: (t.checklist || []).map((c) => String(c || "").trim().slice(0, 300)).filter(Boolean).slice(0, 100),
      subtasks: (t.subtasks || []).map(cleanTask).filter(Boolean) as TplTask[],
    };
  };
  const body: TplBody = {
    lists: (input.body?.lists || [])
      .map((l) => ({ name: String(l.name || "").trim().slice(0, 120), tasks: (l.tasks || []).map(cleanTask).filter(Boolean) as TplTask[] }))
      .filter((l) => l.name || l.tasks.length),
    milestones: (input.body?.milestones || [])
      .map((m) => ({ name: String(m.name || "").trim().slice(0, 200), start: num(m.start, true), end: num(m.end, true) }))
      .filter((m) => m.name),
  };
  if (count === 0) return fail("Add at least one task to the template.");
  if (count > 2000) return fail("A template can hold up to 2,000 tasks.");
  const row = { name: n, description: String(input.description || "").trim().slice(0, 1000) || null, body, task_count: count };
  const res = id
    ? await supabaseAdmin.from("hod_templates").update(row).eq("id", id).eq("is_deleted", false).select("id").single()
    : await supabaseAdmin.from("hod_templates").insert({ ...row, created_by: ctx.userId, created_by_name: ctx.name }).select("id").single();
  if (res.error) return fail(/hod_templates/.test(res.error.message) ? "Templates aren't set up in the database yet." : res.error.message);
  await audit(ctx, "Templates", id ? "Changed template" : "Created template", `${n} (${count} tasks)`);
  revalidatePath("/leadership-action-meeting/templates");
  return ok({ id: res.data.id as string });
}

export async function deleteHodTemplate(id: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_PROJECT_CREATE")) return fail("You can't remove templates.");
  const { data: t } = await supabaseAdmin.from("hod_templates").select("name").eq("id", id).maybeSingle();
  const { error } = await supabaseAdmin.from("hod_templates").update({ is_deleted: true }).eq("id", id);
  if (error) return fail(error.message);
  await audit(ctx, "Templates", "Removed template", (t?.name as string) || id);
  revalidatePath("/leadership-action-meeting/templates");
  return ok(undefined);
}

/**
 * Builds a project from a template: a new project (or an existing one you can edit), its task lists,
 * milestones and tasks, with dates counted from the start date given. Every task goes to one owner,
 * who can then hand tasks on.
 */
export async function applyHodTemplate(
  templateId: string,
  input: { projectId?: string | null; project?: HodProjectInput; start_date: string; owner_id: string },
): Promise<Result<{ projectId: string; tasks: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!DAY_RE.test(input.start_date || "")) return fail("Pick the start date the template's dates count from.");
  if (!input.owner_id) return fail("Pick who owns the tasks.");
  const { data: tpl } = await supabaseAdmin.from("hod_templates").select("name, body").eq("id", templateId).eq("is_deleted", false).maybeSingle();
  if (!tpl) return fail("Template not found.");
  const body = tpl.body as TplBody;
  let projectId = input.projectId || null;
  if (projectId) {
    if (!inScope(ctx, projectId) || !has(ctx, "HOD_MEET_PROJECT_EDIT")) return fail("You can't add a template to this project.");
  } else {
    if (!input.project?.name) return fail("Give the new project a name.");
    const created = await saveHodProject(null, { ...input.project, start_date: input.project.start_date || input.start_date });
    if (!created.success) return created;
    projectId = created.data.id;
  }
  const chk = await assertUsersHaveModuleAccess("HOD_MEET", [input.owner_id], { entityScope: { projectId }, label: "Task owner" });
  if (!chk.ok) return fail(`${chk.error} The project was ${input.projectId ? "left as it was" : "created without tasks"}; give them access and try again.`);
  const at = (o: number | null) => (o === null ? null : addDaysYYYYMMDD(input.start_date, o));
  for (const m of body.milestones || []) {
    await supabaseAdmin.from("hod_milestones").insert({ project_id: projectId, name: m.name, start_date: at(m.start), end_date: at(m.end), owner_id: input.owner_id });
  }
  let count = 0;
  const addTask = async (t: TplTask, listId: string | null, parentId: string | null) => {
    const r = await createHodTask(
      { project_id: projectId!, tasklist_id: listId, parent_task_id: parentId, title: t.title, description: t.description, priority: t.priority, owner_id: input.owner_id, start_date: at(t.start), due_date: at(t.due) },
      { quiet: true },
    );
    if (!r.success) return;
    count++;
    if (t.checklist?.length) await supabaseAdmin.from("hod_task_checklist").insert(t.checklist.map((b, i) => ({ task_id: r.data.id, body: b, sort_order: i, created_by: ctx.userId })));
    for (const s of t.subtasks || []) await addTask(s, listId, r.data.id);
  };
  for (const l of body.lists || []) {
    let listId: string | null = null;
    if (l.name) {
      const nl = await addHodTaskList(projectId, l.name);
      if (nl.success) listId = nl.data.id;
    }
    for (const t of l.tasks) await addTask(t, listId, null);
  }
  await audit(ctx, "Templates", "Used template", `${tpl.name}: ${count} tasks from ${input.start_date}`, projectId);
  if (count && input.owner_id !== ctx.userId) {
    try {
      const mode = await alertMode("HOD_MEET_TASK_ASSIGNED");
      if (mode.send) {
        const { dispatchNotification } = await import("@/lib/actions/notifications");
        await dispatchNotification(input.owner_id, `${count} Leadership Action Meeting tasks assigned to you`, `${ctx.name} set up tasks from the template "${tpl.name}".`, `/leadership-action-meeting/projects/${projectId}`, "HOD_MEET", "HOD_MEET_TASK_ASSIGNED", { _disableEmail: !mode.email });
      }
    } catch {
      // alerts never undo the work
    }
  }
  revalidatePath(`/leadership-action-meeting/projects/${projectId}`);
  return ok({ projectId, tasks: count });
}

/* ------------------------------------------------------------------ */
/* Phase 2: approval tracker                                           */
/* ------------------------------------------------------------------ */

export interface HodApproval {
  id: string;
  project_id: string;
  project_name: string;
  approval_type: string;
  authority: string | null;
  stage: string;
  reference_no: string | null;
  owner_id: string | null;
  owner_name: string | null;
  task_id: string | null;
  task_code: string | null;
  applied_on: string | null;
  expected_on: string | null;
  approved_on: string | null;
  valid_till: string | null;
  notes: string | null;
  updated_at: string;
}

export type HodApprovalInput = Partial<Omit<HodApproval, "id" | "project_name" | "owner_name" | "task_code" | "updated_at">> & { project_id: string; approval_type: string };

/** Approvals across the projects you see, or one project's. */
export async function listHodApprovals(filters: { project?: string; stage?: string; due?: string } = {}): Promise<Result<{ ready: boolean; rows: HodApproval[]; canEdit: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const projects = await scopedProjects(ctx);
  const pm = new Map(projects.map((p: { id: string; name: string }) => [p.id, p.name]));
  const ids = filters.project ? projects.filter((p: { id: string }) => p.id === filters.project).map((p: { id: string }) => p.id) : projects.map((p: { id: string }) => p.id);
  if (!ids.length) return ok({ ready: true, rows: [], canEdit: has(ctx, "HOD_MEET_PROJECT_EDIT") });
  let q = supabaseAdmin.from("hod_approvals").select("*").eq("is_deleted", false).in("project_id", ids).order("expected_on", { ascending: true, nullsFirst: false }).limit(3000);
  if (filters.stage === "open") q = q.not("stage", "in", '("Approved","Not needed","Rejected")');
  else if (filters.stage) q = q.eq("stage", filters.stage);
  const { data, error } = await q;
  if (error) return ok({ ready: false, rows: [], canEdit: false });
  let rows = (data || []) as Record<string, unknown>[];
  const today = todayIST();
  const in60 = addDaysYYYYMMDD(today, 60)!;
  if (filters.due === "late") rows = rows.filter((r) => r.stage !== "Approved" && r.stage !== "Not needed" && r.expected_on && (r.expected_on as string) < today);
  else if (filters.due === "expiring") rows = rows.filter((r) => r.valid_till && (r.valid_till as string) <= in60);
  const names = await nameMap(rows.map((r) => r.owner_id as string | null));
  const tids = rows.map((r) => r.task_id).filter(Boolean) as string[];
  const codes = new Map<string, string>();
  if (tids.length) {
    const { data: ts } = await supabaseAdmin.from("hod_tasks").select("id, code").in("id", tids);
    (ts || []).forEach((t: { id: string; code: string }) => codes.set(t.id, t.code));
  }
  return ok({
    ready: true,
    canEdit: has(ctx, "HOD_MEET_PROJECT_EDIT"),
    rows: rows.map((r) => ({
      ...(r as unknown as HodApproval),
      project_name: pm.get(r.project_id as string) || "",
      owner_name: r.owner_id ? names.get(r.owner_id as string) || null : null,
      task_code: r.task_id ? codes.get(r.task_id as string) || null : null,
    })),
  });
}

export async function saveHodApproval(id: string | null, input: HodApprovalInput): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_PROJECT_EDIT")) return fail("Only project managers and admins can change approvals.");
  if (!inScope(ctx, input.project_id)) return fail("This project is not in your Leadership Action Meeting projects.");
  const type = String(input.approval_type || "").trim();
  if (!type || type.length > 80) return fail("Name the approval, e.g. Commencement certificate (CC).");
  const stage = input.stage || "Not applied";
  if (!(APPROVAL_STAGES as readonly string[]).includes(stage)) return fail("Pick a valid stage.");
  for (const d of [input.applied_on, input.expected_on, input.approved_on, input.valid_till]) if (d && !DAY_RE.test(d)) return fail("Dates must be valid.");
  if (stage === "Approved" && !input.approved_on) return fail("Give the date it was approved.");
  if (input.owner_id) {
    const chk = await assertUsersHaveModuleAccess("HOD_MEET", [input.owner_id], { entityScope: { projectId: input.project_id }, label: "Owner" });
    if (!chk.ok) return fail(chk.error);
  }
  if (input.task_id) {
    const { data: t } = await supabaseAdmin.from("hod_tasks").select("project_id").eq("id", input.task_id).maybeSingle();
    if (!t || t.project_id !== input.project_id) return fail("The linked task must be in the same project.");
  }
  const row = {
    project_id: input.project_id,
    approval_type: type,
    authority: String(input.authority || "").trim() || null,
    stage,
    reference_no: String(input.reference_no || "").trim() || null,
    owner_id: input.owner_id || null,
    task_id: input.task_id || null,
    applied_on: input.applied_on || null,
    expected_on: input.expected_on || null,
    approved_on: input.approved_on || null,
    valid_till: input.valid_till || null,
    notes: String(input.notes || "").trim() || null,
    updated_at: new Date().toISOString(),
  };
  let before: { stage?: string; project_id?: string } | null = null;
  if (id) {
    const { data: b } = await supabaseAdmin.from("hod_approvals").select("stage, project_id").eq("id", id).maybeSingle();
    if (!b || !inScope(ctx, b.project_id as string)) return fail("Approval not found.");
    before = b;
    const { error } = await supabaseAdmin.from("hod_approvals").update(row).eq("id", id);
    if (error) return fail(error.message);
  } else {
    const { data, error } = await supabaseAdmin.from("hod_approvals").insert({ ...row, created_by: ctx.userId }).select("id").single();
    if (error) return fail(/hod_approvals/.test(error.message) ? "The approval tracker isn't set up in the database yet." : error.message);
    id = data.id as string;
  }
  await audit(ctx, "Approvals", before ? (before.stage !== stage ? `${type}: ${before.stage} → ${stage}` : `Edited ${type}`) : `Added ${type}`, row.reference_no, input.project_id);
  if (before && before.stage !== stage && row.task_id) await logActivity(row.task_id, ctx, "Approval", null, before.stage, `${type}: ${stage}`);
  revalidatePath("/leadership-action-meeting/approvals");
  revalidatePath(`/leadership-action-meeting/projects/${input.project_id}`);
  return ok({ id: id! });
}

export async function deleteHodApproval(id: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_PROJECT_EDIT")) return fail("Only project managers and admins can change approvals.");
  const { data: a } = await supabaseAdmin.from("hod_approvals").select("project_id, approval_type").eq("id", id).maybeSingle();
  if (!a || !inScope(ctx, a.project_id as string)) return fail("Approval not found.");
  const { error } = await supabaseAdmin.from("hod_approvals").update({ is_deleted: true }).eq("id", id);
  if (error) return fail(error.message);
  await audit(ctx, "Approvals", `Removed ${a.approval_type}`, null, a.project_id as string);
  revalidatePath("/leadership-action-meeting/approvals");
  return ok(undefined);
}

/* ------------------------------------------------------------------ */
/* Phase 2: site photos on a task                                      */
/* ------------------------------------------------------------------ */

export interface HodPhoto {
  id: string;
  name: string;
  url: string | null;
  by: string | null;
  at: string;
}

/** Photos on a task (images among its files), with links that work for an hour. */
export async function listHodPhotos(taskId: string): Promise<Result<{ ready: boolean; photos: HodPhoto[]; canAdd: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const files = await listHodFiles({ taskId });
  if (!files.success) return files;
  if (!files.data.ready) return ok({ ready: false, photos: [], canAdd: false });
  const { data } = await supabaseAdmin.from("hod_files").select("id, storage_path, mime_type").eq("task_id", taskId).eq("is_deleted", false).like("mime_type", "image/%").order("created_at", { ascending: false }).limit(60);
  const rows = (data || []) as { id: string; storage_path: string }[];
  const byId = new Map(files.data.files.map((f) => [f.id, f]));
  const signed = rows.length ? await supabaseAdmin.storage.from(FILE_BUCKET).createSignedUrls(rows.map((r) => r.storage_path), 3600) : { data: [] };
  const { data: h } = await supabaseAdmin.from("hod_task_helpers").select("user_id").eq("task_id", taskId).eq("user_id", ctx.userId).maybeSingle();
  return ok({
    ready: true,
    canAdd: files.data.canUpload || !!h,
    photos: rows.map((r, i) => ({ id: r.id, name: byId.get(r.id)?.name || "Photo", url: signed.data?.[i]?.signedUrl || null, by: byId.get(r.id)?.by || null, at: byId.get(r.id)?.at || "" })),
  });
}

/** A photo from the phone with a one-line caption: saved as a file and posted as an update. */
export async function addHodPhoto(form: FormData): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const taskId = String(form.get("taskId") || "");
  const caption = String(form.get("caption") || "").trim().slice(0, 300);
  const file = form.get("file");
  if (!(file instanceof File) || !file.type.startsWith("image/")) return fail("Pick a photo.");
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id, owner_id, created_by").eq("id", taskId).eq("is_deleted", false).maybeSingle();
  if (!t || !inScope(ctx, t.project_id as string)) return fail("Task not found.");
  const { data: h } = await supabaseAdmin.from("hod_task_helpers").select("user_id").eq("task_id", taskId).eq("user_id", ctx.userId).maybeSingle();
  if (!(has(ctx, "HOD_MEET_TASK_CREATE") || mayEditTask(ctx, t) || t.owner_id === ctx.userId || h)) return fail("Only an owner or an editor can add photos.");
  const fd = new FormData();
  fd.set("file", file);
  fd.set("taskId", taskId);
  fd.set("projectId", t.project_id as string);
  // helpers may add photos even where they can't add other files
  const up = await (async () => {
    if (!h) return uploadHodFile(fd);
    const { data: bucket } = await supabaseAdmin.storage.getBucket(FILE_BUCKET);
    if (!bucket) await supabaseAdmin.storage.createBucket(FILE_BUCKET, { public: false, fileSizeLimit: FILE_MAX });
    if (file.size > FILE_MAX) return fail("Photos can be up to 20 MB.");
    const path = `${t.project_id}/${taskId}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80)}`;
    const { error: e1 } = await supabaseAdmin.storage.from(FILE_BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
    if (e1) return fail(`Upload failed: ${e1.message}`);
    const { data, error } = await supabaseAdmin.from("hod_files").insert({ project_id: t.project_id, task_id: taskId, file_name: file.name.slice(0, 200), mime_type: file.type, size_bytes: file.size, storage_path: path, uploaded_by: ctx.userId }).select("id").single();
    if (error) return fail(error.message);
    return ok({ id: data.id as string });
  })();
  if (!up.success) return up;
  await supabaseAdmin.from("hod_task_comments").insert({ task_id: taskId, author_id: ctx.userId, author_name: ctx.name, body: `Photo added${caption ? `: ${caption}` : ""}` });
  await alertTaskPeople(taskId, ctx, "has a new photo", `${ctx.name} added a site photo${caption ? `: ${caption}` : "."}`, "HOD_MEET_TASK_COMMENT");
  revalidatePath(`/leadership-action-meeting/tasks/${taskId}`);
  return ok(undefined);
}


/* ------------------------------------------------------------------ */
/* Teams                                                               */
/* ------------------------------------------------------------------ */

export interface HodTeam {
  id: string;
  name: string;
  lead_id: string | null;
  lead_name: string | null;
  member_ids: string[];
  member_names: string[];
  project_ids: string[];
  open: number;
  overdue: number;
}

export async function listHodTeams(): Promise<Result<{ ready: boolean; teams: HodTeam[]; canEdit: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data, error } = await supabaseAdmin.from("hod_teams").select("id, name, lead_id, member_ids, project_ids").eq("is_deleted", false).order("name");
  if (error) return ok({ ready: false, teams: [], canEdit: false });
  const rows = (data || []) as { id: string; name: string; lead_id: string | null; member_ids: string[]; project_ids: string[] }[];
  const names = await nameMap(rows.flatMap((r) => [r.lead_id, ...(r.member_ids || [])]));
  const projects = await scopedProjects(ctx);
  const tasks = (await tasksOfProjects(projects.filter((p) => !p.is_archived).map((p) => p.id))).filter((t) => !isDone(t.status));
  const today = todayIST();
  return ok({
    ready: true,
    canEdit: has(ctx, "HOD_MEET_MANAGE"),
    teams: rows.map((r) => {
      const m = new Set([...(r.member_ids || []), ...(r.lead_id ? [r.lead_id] : [])]);
      const mine = tasks.filter((t) => t.owner_id && m.has(t.owner_id));
      return {
        id: r.id,
        name: r.name,
        lead_id: r.lead_id,
        lead_name: r.lead_id ? names.get(r.lead_id) || null : null,
        member_ids: r.member_ids || [],
        member_names: (r.member_ids || []).map((x) => names.get(x) || "—"),
        project_ids: (r.project_ids || []).filter((x) => inScope(ctx, x)),
        open: mine.length,
        overdue: mine.filter((t) => t.due_date && t.due_date < today).length,
      };
    }),
  });
}

export async function saveHodTeam(id: string | null, input: { name: string; lead_id: string | null; member_ids: string[]; project_ids: string[] }): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only Leadership Action Meeting admins can change teams.");
  const name = String(input.name || "").trim();
  if (!name || name.length > 80) return fail("Give the team a name of up to 80 characters.");
  const members = Array.from(new Set((input.member_ids || []).filter(Boolean)));
  const people = [...members, ...(input.lead_id ? [input.lead_id] : [])];
  if (people.length) {
    const chk = await assertUsersHaveModuleAccess("HOD_MEET", people, { label: "Team member" });
    if (!chk.ok) return fail(chk.error);
  }
  const projectIds = Array.from(new Set((input.project_ids || []).filter((x) => inScope(ctx, x))));
  const row = { name, lead_id: input.lead_id || null, member_ids: members, project_ids: projectIds };
  const res = id ? await supabaseAdmin.from("hod_teams").update(row).eq("id", id).select("id").single() : await supabaseAdmin.from("hod_teams").insert({ ...row, created_by: ctx.userId }).select("id").single();
  if (res.error) return fail(/hod_teams/.test(res.error.message) ? "Teams aren't set up in the database yet." : res.error.message);
  await audit(ctx, "Teams", id ? "Edited team" : "Added team", `${name} (${members.length} members)`);
  revalidatePath("/leadership-action-meeting/teams");
  return ok({ id: res.data.id as string });
}

export async function deleteHodTeam(id: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only Leadership Action Meeting admins can change teams.");
  const { data: t } = await supabaseAdmin.from("hod_teams").select("name").eq("id", id).maybeSingle();
  const { error } = await supabaseAdmin.from("hod_teams").update({ is_deleted: true }).eq("id", id);
  if (error) return fail(error.message);
  await audit(ctx, "Teams", "Removed team", (t?.name as string) || id);
  revalidatePath("/leadership-action-meeting/teams");
  return ok(undefined);
}

/* ------------------------------------------------------------------ */
/* Personal digest and scheduled exports                               */
/* ------------------------------------------------------------------ */

export interface HodMyPrefs {
  ready: boolean;
  digest: string;
  digest_day: number;
  digest_items: string[];
  exports: { id: string; name: string; query: string; frequency: string; last_sent_on: string | null }[];
}

export async function getHodMyPrefs(): Promise<Result<HodMyPrefs>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data, error } = await supabaseAdmin.from("hod_user_prefs").select("digest, digest_day, digest_items").eq("user_id", ctx.userId).maybeSingle();
  if (error) return ok({ ready: false, digest: "off", digest_day: 1, digest_items: [], exports: [] });
  const { data: ex } = await supabaseAdmin.from("hod_scheduled_exports").select("id, name, query, frequency, last_sent_on").eq("user_id", ctx.userId).eq("is_deleted", false).order("created_at");
  return ok({
    ready: true,
    digest: (data?.digest as string) || "off",
    digest_day: (data?.digest_day as number) ?? 1,
    digest_items: (data?.digest_items as string[]) || ["overdue", "due_soon", "no_date"],
    exports: (ex || []) as HodMyPrefs["exports"],
  });
}

export async function saveHodMyDigest(input: { digest: string; digest_day: number; digest_items: string[] }): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!["off", "daily", "weekly"].includes(input.digest)) return fail("Pick how often.");
  const day = Math.round(Number(input.digest_day));
  if (!(day >= 0 && day <= 6)) return fail("Pick a day.");
  const items = (input.digest_items || []).filter((x) => ["overdue", "due_soon", "no_date"].includes(x));
  const { error } = await supabaseAdmin.from("hod_user_prefs").upsert({ user_id: ctx.userId, digest: input.digest, digest_day: day, digest_items: items, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) return fail(/hod_user_prefs/.test(error.message) ? "Digests aren't set up in the database yet." : error.message);
  return ok(undefined);
}

export async function addHodScheduledExport(name: string, query: string, frequency: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_EXPORT")) return fail("You can't export from Leadership Action Meeting.");
  const n = String(name || "").trim();
  if (!n || n.length > 120) return fail("Give the export a name of up to 120 characters.");
  if (!["daily", "weekly", "monthly"].includes(frequency)) return fail("Pick how often.");
  const { count } = await supabaseAdmin.from("hod_scheduled_exports").select("id", { count: "exact", head: true }).eq("user_id", ctx.userId).eq("is_deleted", false);
  if ((count || 0) >= 10) return fail("You can keep up to 10 scheduled exports.");
  const { error } = await supabaseAdmin.from("hod_scheduled_exports").insert({ user_id: ctx.userId, name: n, query: cleanViewQuery(query), frequency });
  if (error) return fail(/hod_scheduled_exports/.test(error.message) ? "Scheduled exports aren't set up in the database yet." : error.message);
  revalidatePath("/leadership-action-meeting/settings");
  return ok(undefined);
}

export async function deleteHodScheduledExport(id: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { error } = await supabaseAdmin.from("hod_scheduled_exports").update({ is_deleted: true }).eq("id", id).eq("user_id", ctx.userId);
  if (error) return fail(error.message);
  revalidatePath("/leadership-action-meeting/settings");
  return ok(undefined);
}

/* ------------------------------------------------------------------ */
/* Ready-made reports and custom dashboards                            */
/* ------------------------------------------------------------------ */

export interface HodReportBar {
  label: string;
  value: number;
  /** Optional split, e.g. open and overdue. */
  parts?: { label: string; value: number }[];
  href?: string;
}

export interface HodReports {
  kpis: { id: string; label: string; value: number; href: string }[];
  blocks: { id: string; title: string; bars: HodReportBar[] }[];
  matrix: { rows: string[]; cols: string[]; cells: number[][] };
  weekly: { week: string; created: number; closed: number }[];
  projects: { id: string; name: string }[];
  groups: HodGroup[];
}


export async function getHodReports(filters: { project?: string; group?: string } = {}): Promise<Result<HodReports>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  try {
    const today = todayIST();
    const week = addDaysYYYYMMDD(today, 7) || today;
    const monthStart = `${today.slice(0, 8)}01`;
    const [allProjects, groups] = await Promise.all([scopedProjects(ctx), readGroups()]);
    let projects = allProjects.filter((p) => !p.is_archived);
    if (filters.group) projects = projects.filter((p) => (filters.group === "none" ? !p.group_id : p.group_id === filters.group));
    if (filters.project) projects = projects.filter((p) => p.id === filters.project);
    const raw = await tasksOfProjects(projects.map((p) => p.id));
    const names = await nameMap(raw.map((t) => t.owner_id));
    const open = raw.filter((t) => !isDone(t.status));
    const overdue = open.filter((t) => t.due_date && t.due_date < today);
    const qs = (extra: string) => `/leadership-action-meeting/tasks?${filters.project ? `project=${filters.project}&` : ""}${filters.group ? `group=${filters.group}&` : ""}${extra}`;
    const count = (arr: RawTask[], key: (t: RawTask) => string) => {
      const m = new Map<string, number>();
      arr.forEach((t) => m.set(key(t), (m.get(key(t)) || 0) + 1));
      return m;
    };
    const ownerName = (t: RawTask) => (t.owner_id ? names.get(t.owner_id) || "—" : (t.legacy_owner_names || [])[0] || "No owner");
    const byStatus = count(raw, (t) => t.status);
    const byPriority = count(open, (t) => t.priority);
    const ownersOpen = count(open, ownerName);
    const ownersOver = count(overdue, ownerName);
    const ownerIds = new Map(open.map((t) => [ownerName(t), t.owner_id]));
    // milestones by status, and open tasks per milestone
    const { data: ms } = await supabaseAdmin.from("hod_milestones").select("id, name, status, project_id").in("project_id", projects.length ? projects.map((p) => p.id) : ["00000000-0000-0000-0000-000000000000"]).eq("is_deleted", false);
    const { data: lists } = await supabaseAdmin.from("hod_tasklists").select("id, milestone_id").in("project_id", projects.length ? projects.map((p) => p.id) : ["00000000-0000-0000-0000-000000000000"]).eq("is_deleted", false);
    const listMs = new Map((lists || []).map((l: { id: string; milestone_id: string | null }) => [l.id, l.milestone_id]));
    const msName = new Map((ms || []).map((m: { id: string; name: string }) => [m.id, m.name]));
    const byMilestone = count(open, (t) => (t.tasklist_id && listMs.get(t.tasklist_id) ? msName.get(listMs.get(t.tasklist_id)!) || "No milestone" : "No milestone"));
    const msStatus = new Map<string, number>();
    (ms || []).forEach((m: { status: string }) => msStatus.set(m.status, (msStatus.get(m.status) || 0) + 1));
    // completion by owner (share closed)
    const ownersAll = count(raw, ownerName);
    const ownersDone = count(raw.filter((t) => isDone(t.status)), ownerName);
    const sorted = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]);
    const cfg = await readHodConfig();
    const statuses = cfg.statuses.filter((s) => byStatus.has(s) || !isDone(s));
    const topOwners = sorted(ownersOpen).slice(0, 15).map(([n]) => n);
    // created vs closed, last 12 weeks (weeks start Monday)
    const monday = (d: string) => {
      const x = new Date(`${d}T12:00:00Z`);
      x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
      return x.toISOString().slice(0, 10);
    };
    const weeks: string[] = [];
    for (let i = 11; i >= 0; i--) weeks.push(monday(addDaysYYYYMMDD(today, -7 * i) || today));
    const { data: created } = await supabaseAdmin.from("hod_tasks").select("created_at").in("project_id", projects.length ? projects.map((p) => p.id) : ["00000000-0000-0000-0000-000000000000"]).eq("is_deleted", false).gte("created_at", `${weeks[0]}T00:00:00+05:30`).limit(5000);
    const cw = new Map<string, number>();
    (created || []).forEach((c: { created_at: string }) => {
      const w = monday(new Date(Date.parse(c.created_at) + 5.5 * 3600000).toISOString().slice(0, 10));
      cw.set(w, (cw.get(w) || 0) + 1);
    });
    const dw = new Map<string, number>();
    raw.forEach((t) => {
      if (!t.completed_on || t.completed_on < weeks[0]) return;
      const w = monday(t.completed_on);
      dw.set(w, (dw.get(w) || 0) + 1);
    });
    return ok({
      kpis: [
        { id: "open", label: "Open tasks", value: open.length, href: qs("status=open") },
        { id: "overdue", label: "Overdue", value: overdue.length, href: qs("due=overdue") },
        { id: "week", label: "Due in 7 days", value: open.filter((t) => t.due_date && t.due_date >= today && t.due_date <= week).length, href: qs("due=week") },
        { id: "nodate", label: "No due date", value: open.filter((t) => !t.due_date).length, href: qs("due=none") },
        { id: "closed_month", label: "Closed this month", value: raw.filter((t) => t.completed_on && t.completed_on >= monthStart).length, href: qs("status=Closed") },
        { id: "slipped", label: "Due date moved", value: open.filter((t) => (t.due_change_count || 0) > 0).length, href: qs("due=slipped") },
      ],
      blocks: [
        { id: "status", title: "Tasks by status", bars: statuses.map((s) => ({ label: s, value: byStatus.get(s) || 0, href: qs(`status=${encodeURIComponent(s)}`) })) },
        { id: "owner", title: "Open tasks by owner", bars: topOwners.map((n) => ({ label: n, value: ownersOpen.get(n) || 0, parts: [{ label: "Overdue", value: ownersOver.get(n) || 0 }], href: ownerIds.get(n) ? qs(`owner=${ownerIds.get(n)}`) : undefined })) },
        { id: "priority", title: "Open tasks by priority", bars: cfg.priorities.map((p) => ({ label: p, value: byPriority.get(p) || 0, href: qs(`priority=${encodeURIComponent(p)}`) })) },
        { id: "milestone", title: "Open tasks by milestone", bars: sorted(byMilestone).slice(0, 15).map(([label, value]) => ({ label, value })) },
        { id: "milestone_status", title: "Milestones by status", bars: sorted(msStatus).map(([label, value]) => ({ label, value })) },
        { id: "pct", title: "Open tasks by % done", bars: ["0%", "1–25%", "26–50%", "51–75%", "76–99%"].map((label, i) => ({ label, value: open.filter((t) => { const v = t.completion_pct ?? 0; return i === 0 ? v === 0 : i === 1 ? v >= 1 && v <= 25 : i === 2 ? v > 25 && v <= 50 : i === 3 ? v > 50 && v <= 75 : v > 75; }).length })) },
        { id: "tag", title: "Open tasks by tag", bars: sorted(count(open.flatMap((t) => (t.tags || []).map((g) => ({ ...t, _tag: g }))) as RawTask[], (t) => (t as RawTask & { _tag: string })._tag)).slice(0, 15).map(([label, value]) => ({ label, value, href: qs(`tag=${encodeURIComponent(label)}`) })) },
        { id: "completion", title: "Completion by owner (% closed)", bars: sorted(ownersAll).slice(0, 15).map(([n, total]) => ({ label: n, value: Math.round(((ownersDone.get(n) || 0) / total) * 100) })) },
      ],
      matrix: { rows: topOwners, cols: statuses.filter((s) => !isDone(s)), cells: topOwners.map((n) => statuses.filter((s) => !isDone(s)).map((s) => open.filter((t) => ownerName(t) === n && t.status === s).length)) },
      weekly: weeks.map((w) => ({ week: w, created: cw.get(w) || 0, closed: dw.get(w) || 0 })),
      projects: allProjects.filter((p) => !p.is_archived).map((p) => ({ id: p.id, name: p.name })),
      groups,
    });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Couldn't build the reports.");
  }
}

export interface HodDashboardWidget {
  /** kpi:<id>, block:<id>, matrix, weekly, custom_kpi, embed */
  kind: string;
  project?: string | null;
  title?: string | null;
  label?: string | null;
  module?: "Task" | "Project" | "Milestone" | null;
  metric?: string | null;
  unit?: string | null;
  unitPos?: "L" | "R" | null;
  color?: string | null;
  url?: string | null;
  showComparison?: boolean;
  showSparkline?: boolean;
}
export interface HodDashboard {
  id: string;
  name: string;
  widgets: HodDashboardWidget[];
  shared: boolean;
  mine: boolean;
  owner_name: string | null;
}

export async function listHodDashboards(): Promise<Result<{ ready: boolean; dashboards: HodDashboard[]; canShare: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data, error } = await supabaseAdmin.from("hod_dashboards").select("id, user_id, owner_name, name, widgets, shared").eq("is_deleted", false).or(`user_id.eq.${ctx.userId},shared.eq.true`).order("name");
  if (error) return ok({ ready: false, dashboards: [], canShare: false });
  return ok({
    ready: true,
    canShare: has(ctx, "HOD_MEET_PROJECT_EDIT"),
    dashboards: (data || []).map((d: { id: string; user_id: string; owner_name: string | null; name: string; widgets: HodDashboardWidget[]; shared: boolean }) => ({ id: d.id, name: d.name, widgets: d.widgets || [], shared: d.shared, mine: d.user_id === ctx.userId, owner_name: d.owner_name })),
  });
}

export async function saveHodDashboard(id: string | null, input: { name: string; widgets: HodDashboardWidget[]; shared: boolean }): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const name = String(input.name || "").trim();
  if (!name || name.length > 80) return fail("Give the dashboard a name of up to 80 characters.");
  const widgets = (input.widgets || [])
    .slice(0, 24)
    .filter((w) => /^(kpi:[a-z_]+|block:[a-z_]+|matrix|weekly|custom_kpi|embed)$/.test(w.kind))
    .map((w) => ({
      kind: w.kind,
      project: w.project && inScope(ctx, w.project) ? w.project : null,
      ...(w.title ? { title: String(w.title).slice(0, 60) } : {}),
      ...(w.label ? { label: String(w.label).slice(0, 60) } : {}),
      ...(w.module === "Task" || w.module === "Project" || w.module === "Milestone" ? { module: w.module } : {}),
      ...(w.metric ? { metric: String(w.metric).slice(0, 40) } : {}),
      ...(w.unit ? { unit: String(w.unit).slice(0, 8) } : {}),
      ...(w.unitPos === "L" || w.unitPos === "R" ? { unitPos: w.unitPos } : {}),
      ...(w.color && /^(#[0-9a-fA-F]{6}|var\(--[a-z0-9-]+\))$/.test(w.color) ? { color: w.color } : {}),
      ...(w.url && /^https:\/\//i.test(String(w.url).trim()) ? { url: String(w.url).trim().slice(0, 500) } : {}),
      ...(typeof w.showComparison === "boolean" ? { showComparison: w.showComparison } : {}),
      ...(typeof w.showSparkline === "boolean" ? { showSparkline: w.showSparkline } : {}),
    }));
  const shared = !!input.shared && has(ctx, "HOD_MEET_PROJECT_EDIT");
  if (id) {
    const { data: d } = await supabaseAdmin.from("hod_dashboards").select("user_id").eq("id", id).maybeSingle();
    if (!d || d.user_id !== ctx.userId) return fail("Only the person who made a dashboard can change it.");
    const { error } = await supabaseAdmin.from("hod_dashboards").update({ name, widgets, shared, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) return fail(error.message);
  } else {
    const { data, error } = await supabaseAdmin.from("hod_dashboards").insert({ user_id: ctx.userId, owner_name: ctx.name, name, widgets, shared }).select("id").single();
    if (error) return fail(/hod_dashboards/.test(error.message) ? "Dashboards aren't set up in the database yet." : error.message);
    id = data.id as string;
  }
  revalidatePath("/leadership-action-meeting/dashboards");
  return ok({ id: id! });
}

export async function deleteHodDashboard(id: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { error } = await supabaseAdmin.from("hod_dashboards").update({ is_deleted: true }).eq("id", id).eq("user_id", ctx.userId);
  if (error) return fail(error.message);
  revalidatePath("/leadership-action-meeting/dashboards");
  return ok(undefined);
}


/* ------------------------------------------------------------------ */
/* Editing updates, moving tasks, personal reminders                   */
/* ------------------------------------------------------------------ */

/** The author can fix or remove their own update within 7 days; admins any time. */
export async function editHodComment(commentId: string, body: string | null): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: c } = await supabaseAdmin.from("hod_task_comments").select("id, task_id, author_id, body, created_at").eq("id", commentId).eq("is_deleted", false).maybeSingle();
  if (!c) return fail("Update not found.");
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("project_id").eq("id", c.task_id).maybeSingle();
  if (!t || !inScope(ctx, t.project_id as string)) return fail("This task is in a project you can't see.");
  const admin = has(ctx, "HOD_MEET_MANAGE");
  if (!admin && c.author_id !== ctx.userId) return fail("You can change only your own updates.");
  if (!admin && Date.now() - Date.parse(c.created_at as string) > 7 * 86400000) return fail("Updates can be changed for 7 days after posting.");
  if (body === null) {
    const { error } = await supabaseAdmin.from("hod_task_comments").update({ is_deleted: true }).eq("id", commentId);
    if (error) return fail(error.message);
    await logActivity(c.task_id as string, ctx, "deleted an update", "Update", String(c.body).slice(0, 300), null);
  } else {
    const text = body.trim();
    if (!text) return fail("Write the update, or delete it.");
    if (text.length > 5000) return fail("Keep the update under 5,000 characters.");
    if (text === c.body) return ok(undefined);
    const { error } = await supabaseAdmin.from("hod_task_comments").update({ body: text, edited_at: new Date().toISOString() }).eq("id", commentId);
    if (error) return fail(/edited_at/.test(error.message) ? "Editing updates isn't set up in the database yet." : error.message);
    await logActivity(c.task_id as string, ctx, "edited an update", "Update", String(c.body).slice(0, 300), text.slice(0, 300));
  }
  revalidatePath(`/leadership-action-meeting/tasks/${c.task_id}`);
  return ok(undefined);
}

/** Moves a main task and its sub-tasks to another project; they get the new project's task numbers. */
export async function moveHodTaskToProject(id: string, projectId: string, tasklistId: string | null): Promise<Result<{ code: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_TASK_EDIT")) return fail("You can't move tasks.");
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, code, title, project_id, parent_task_id, owner_id").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!t) return fail("Task not found.");
  if (t.parent_task_id) return fail("Move the main task; its sub-tasks go with it.");
  if (t.project_id === projectId) return fail("The task is already in this project.");
  if (!inScope(ctx, t.project_id as string) || !inScope(ctx, projectId)) return fail("You can move tasks only between projects you can see.");
  const { data: target } = await supabaseAdmin.from("hod_projects").select("id, name, is_archived, is_deleted").eq("id", projectId).maybeSingle();
  if (!target || target.is_deleted) return fail("Project not found.");
  if (target.is_archived) return fail("That project is archived.");
  if (tasklistId) {
    const { data: l } = await supabaseAdmin.from("hod_tasklists").select("project_id").eq("id", tasklistId).eq("is_deleted", false).maybeSingle();
    if (!l || l.project_id !== projectId) return fail("Task list not found in that project.");
  }
  const { data: subs } = await supabaseAdmin.from("hod_tasks").select("id, code, owner_id").eq("parent_task_id", id).eq("is_deleted", false);
  const all = [t, ...((subs || []) as { id: string; code: string; owner_id: string | null }[])];
  const ids = all.map((x) => x.id);
  const { data: hr } = await supabaseAdmin.from("hod_task_helpers").select("user_id").in("task_id", ids);
  const people = [...all.map((x) => x.owner_id), ...(hr || []).map((h: { user_id: string }) => h.user_id)].filter(Boolean) as string[];
  const chk = await assertUsersHaveModuleAccess("HOD_MEET", Array.from(new Set(people)), { entityScope: { projectId }, label: "Owner" });
  if (!chk.ok) return fail(`${chk.error} Give them access to that project first, or change the owner.`);
  // links to tasks that stay behind can't cross projects
  const { data: deps } = await supabaseAdmin.from("hod_task_dependencies").select("id, task_id, depends_on_id").or(`task_id.in.(${ids.join(",")}),depends_on_id.in.(${ids.join(",")})`);
  const cut = (deps || []).filter((d: { task_id: string; depends_on_id: string }) => !(ids.includes(d.task_id) && ids.includes(d.depends_on_id))).map((d: { id: string }) => d.id);
  if (cut.length) await supabaseAdmin.from("hod_task_dependencies").delete().in("id", cut);
  const now = new Date().toISOString();
  let newCode = t.code as string;
  for (const x of all) {
    const code = await nextTaskCode(projectId);
    if (x.id === id) newCode = code;
    const row: Record<string, unknown> = { project_id: projectId, code, updated_at: now };
    row.tasklist_id = tasklistId;
    const { error } = await supabaseAdmin.from("hod_tasks").update(row).eq("id", x.id);
    if (error) return fail(error.message);
    await logActivity(x.id, ctx, "moved", "Project", `${x.code}`, `${code} in ${target.name}`);
  }
  await supabaseAdmin.from("hod_files").update({ project_id: projectId }).in("task_id", ids);
  await audit(ctx, "Tasks", "Moved task to another project", `${t.code} → ${newCode} (${target.name})${cut.length ? `, ${cut.length} link${cut.length === 1 ? "" : "s"} removed` : ""}`, projectId);
  await alertTaskPeople(id, ctx, "moved", `${ctx.name} moved ${t.code} ${t.title} to ${target.name} as ${newCode}.`, "HOD_MEET_TASK_UPDATED");
  revalidatePath(`/leadership-action-meeting/tasks/${id}`);
  revalidatePath(`/leadership-action-meeting/projects/${projectId}`);
  revalidatePath(`/leadership-action-meeting/projects/${t.project_id}`);
  return ok({ code: newCode });
}

/** Projects (and their task lists) the person can move a task into. */
export async function getHodMoveTargets(): Promise<Result<{ id: string; name: string; lists: { id: string; name: string }[] }[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const ps = (await scopedProjects(ctx)).filter((p) => !p.is_archived);
  const { data: ls } = await supabaseAdmin.from("hod_tasklists").select("id, name, project_id").in("project_id", ps.length ? ps.map((p) => p.id) : ["00000000-0000-0000-0000-000000000000"]).eq("is_deleted", false).order("sort_order");
  return ok(ps.map((p) => ({ id: p.id, name: p.name, lists: (ls || []).filter((l: { project_id: string }) => l.project_id === p.id).map((l: { id: string; name: string }) => ({ id: l.id, name: l.name })) })));
}

export interface HodReminder {
  id: string;
  remind_on: string;
  note: string | null;
  sent: boolean;
}

/** Your own reminders on one task (others can't see them). */
export async function listHodReminders(taskId: string): Promise<Result<{ ready: boolean; reminders: HodReminder[] }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data, error } = await supabaseAdmin.from("hod_task_reminders").select("id, remind_on, note, sent_at").eq("task_id", taskId).eq("user_id", ctx.userId).eq("is_deleted", false).order("remind_on");
  if (error) return ok({ ready: false, reminders: [] });
  return ok({ ready: true, reminders: (data || []).map((r: { id: string; remind_on: string; note: string | null; sent_at: string | null }) => ({ id: r.id, remind_on: r.remind_on, note: r.note, sent: !!r.sent_at })) });
}

export async function addHodReminder(taskId: string, remindOn: string, note: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("project_id").eq("id", taskId).eq("is_deleted", false).maybeSingle();
  if (!t || !inScope(ctx, t.project_id as string)) return fail("Task not found.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(remindOn || "")) return fail("Pick a date.");
  if (remindOn < todayIST()) return fail("Pick today or a later date.");
  const n = String(note || "").trim().slice(0, 300) || null;
  const { count } = await supabaseAdmin.from("hod_task_reminders").select("id", { count: "exact", head: true }).eq("task_id", taskId).eq("user_id", ctx.userId).eq("is_deleted", false).is("sent_at", null);
  if ((count || 0) >= 5) return fail("You can keep up to 5 reminders on one task.");
  const { error } = await supabaseAdmin.from("hod_task_reminders").insert({ task_id: taskId, user_id: ctx.userId, remind_on: remindOn, note: n });
  if (error) return fail(/hod_task_reminders/.test(error.message) ? "Reminders aren't set up in the database yet." : error.message);
  revalidatePath(`/leadership-action-meeting/tasks/${taskId}`);
  return ok(undefined);
}

export async function deleteHodReminder(id: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data, error } = await supabaseAdmin.from("hod_task_reminders").update({ is_deleted: true }).eq("id", id).eq("user_id", ctx.userId).select("task_id").maybeSingle();
  if (error) return fail(error.message);
  if (data) revalidatePath(`/leadership-action-meeting/tasks/${data.task_id}`);
  return ok(undefined);
}

/** Main tasks of a project, for the "Sub-task of" picker. */
/** Lightweight sibling tasks for the Task Detail left rail (skips decorateTasks fan-out). */
export async function listHodTaskSiblings(projectId: string): Promise<
  Result<
    {
      id: string;
      code: string;
      title: string;
      status: string;
      priority: string;
      owner_name: string | null;
      legacy_owner_names: string[];
      due_date: string | null;
      work_days: number | null;
      tasklist_name: string | null;
    }[]
  >
> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!inScope(ctx, projectId)) return ok([]);
  const { data } = await supabaseAdmin
    .from("hod_tasks")
    .select("id, code, title, status, priority, owner_id, legacy_owner_names, due_date, tasklist_id")
    .eq("project_id", projectId)
    .eq("is_deleted", false)
    .order("sort_order")
    .limit(500);
  const rows = (data || []) as {
    id: string;
    code: string;
    title: string;
    status: string;
    priority: string;
    owner_id: string | null;
    legacy_owner_names: string[] | null;
    due_date: string | null;
    tasklist_id: string | null;
  }[];
  const names = await nameMap(rows.map((r) => r.owner_id));
  return ok(
    rows.map((r) => ({
      id: r.id,
      code: r.code,
      title: r.title,
      status: r.status,
      priority: r.priority,
      owner_name: r.owner_id ? names.get(r.owner_id) || null : null,
      legacy_owner_names: Array.isArray(r.legacy_owner_names) ? r.legacy_owner_names : [],
      due_date: r.due_date,
      work_days: null,
      tasklist_name: null,
    }))
  );
}

export async function listHodMainTasks(projectId: string): Promise<Result<{ id: string; code: string; title: string }[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!inScope(ctx, projectId)) return fail("Project not found.");
  const { data } = await supabaseAdmin.from("hod_tasks").select("id, code, title").eq("project_id", projectId).eq("is_deleted", false).is("parent_task_id", null).order("sort_order").limit(1000);
  return ok((data || []) as { id: string; code: string; title: string }[]);
}

/** Every tag used on tasks the person can see, most used first. */
export async function getHodTagList(): Promise<Result<string[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  try {
    const projects = await scopedProjects(ctx);
    const rows = await tasksOfProjects(projects.map((p) => p.id));
    const c = new Map<string, number>();
    rows.forEach((t) => (t.tags || []).forEach((g) => c.set(g, (c.get(g) || 0) + 1)));
    return ok([...c].sort((a, b) => b[1] - a[1]).map(([g]) => g).slice(0, 200));
  } catch {
    return ok([]);
  }
}


/* ------------------------------------------------------------------ */
/* Milestones across projects, one feed, calendar                      */
/* ------------------------------------------------------------------ */

export interface HodMilestoneRow {
  id: string;
  name: string;
  project_id: string;
  project_name: string;
  status: string;
  owner_name: string | null;
  start_date: string | null;
  end_date: string | null;
  done: number;
  open: number;
  pct: number;
  /** Days past the end date while still active; negative = days left. */
  late: number | null;
}

export async function listHodMilestonesAll(filters: { status?: string; owner?: string; project?: string } = {}): Promise<Result<HodMilestoneRow[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  try {
    const today = todayIST();
    let projects = (await scopedProjects(ctx)).filter((p) => !p.is_archived);
    if (filters.project) projects = projects.filter((p) => p.id === filters.project);
    const pids = projects.map((p) => p.id);
    const pname = new Map(projects.map((p) => [p.id, p.name as string]));
    const ms: { id: string; name: string; project_id: string; status: string; owner_id: string | null; start_date: string | null; end_date: string | null }[] = [];
    const lists: { id: string; milestone_id: string | null }[] = [];
    for (let i = 0; i < pids.length; i += 100) {
      const part = pids.slice(i, i + 100);
      const [a, b] = await Promise.all([
        supabaseAdmin.from("hod_milestones").select("id, name, project_id, status, owner_id, start_date, end_date").in("project_id", part).eq("is_deleted", false),
        supabaseAdmin.from("hod_tasklists").select("id, milestone_id").in("project_id", part).eq("is_deleted", false),
      ]);
      ms.push(...((a.data || []) as typeof ms));
      lists.push(...((b.data || []) as typeof lists));
    }
    const tasks = await tasksOfProjects(pids);
    const listMs = new Map(lists.map((l) => [l.id, l.milestone_id]));
    const counts = new Map<string, { done: number; open: number }>();
    for (const t of tasks) {
      const m = t.tasklist_id ? listMs.get(t.tasklist_id) : null;
      if (!m || t.status === "Cancelled") continue;
      const c = counts.get(m) || { done: 0, open: 0 };
      if (isDone(t.status)) c.done++;
      else c.open++;
      counts.set(m, c);
    }
    const names = await nameMap(ms.map((m) => m.owner_id));
    const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
    let rows: HodMilestoneRow[] = ms.map((m) => {
      const c = counts.get(m.id) || { done: 0, open: 0 };
      const total = c.done + c.open;
      return {
        id: m.id,
        name: m.name,
        project_id: m.project_id,
        project_name: pname.get(m.project_id) || "",
        status: m.status,
        owner_name: m.owner_id ? names.get(m.owner_id) || null : null,
        start_date: m.start_date,
        end_date: m.end_date,
        done: c.done,
        open: c.open,
        pct: m.status === "Completed" ? 100 : total ? Math.round((c.done / total) * 100) : 0,
        late: m.end_date && m.status !== "Completed" ? dayDiff(today, m.end_date) : null,
      };
    });
    if (filters.status === "active") rows = rows.filter((r) => r.status !== "Completed");
    else if (filters.status === "completed") rows = rows.filter((r) => r.status === "Completed");
    else if (filters.status === "late") rows = rows.filter((r) => (r.late ?? 0) > 0);
    if (filters.owner === "me") {
      const mine = new Set(ms.filter((m) => m.owner_id === ctx.userId).map((m) => m.id));
      rows = rows.filter((r) => mine.has(r.id));
    }
    rows.sort((a, b) => (a.status === "Completed" ? 1 : 0) - (b.status === "Completed" ? 1 : 0) || (a.end_date || "9999").localeCompare(b.end_date || "9999"));
    return ok(rows);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Couldn't load milestones.");
  }
}

export interface HodFeedItem {
  key: string;
  at: string;
  who: string;
  kind: "post" | "update" | "change";
  text: string;
  project_id: string;
  project_name: string;
  task?: { id: string; code: string; title: string } | null;
}

/** Project posts, task updates and task changes from every project you can see, newest first. */
export async function listHodFeedAll(filters: { project?: string; kind?: string; before?: string } = {}): Promise<Result<HodFeedItem[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  try {
    let projects = await scopedProjects(ctx);
    if (filters.project) projects = projects.filter((p) => p.id === filters.project);
    const pids = projects.map((p) => p.id);
    if (!pids.length) return ok([]);
    const pname = new Map(projects.map((p) => [p.id, p.name as string]));
    const before = filters.before || new Date(Date.now() + 60000).toISOString();
    const LIMIT = 80;
    const tasks = await tasksOfProjects(pids);
    const tmap = new Map(tasks.map((t) => [t.id, t]));
    const tids = tasks.map((t) => t.id);
    const out: HodFeedItem[] = [];
    if (!filters.kind || filters.kind === "post") {
      for (let i = 0; i < pids.length; i += 100) {
        const { data } = await supabaseAdmin.from("hod_project_updates").select("id, project_id, author_name, body, created_at").in("project_id", pids.slice(i, i + 100)).eq("is_deleted", false).lt("created_at", before).order("created_at", { ascending: false }).limit(LIMIT);
        (data || []).forEach((r: { id: string; project_id: string; author_name: string | null; body: string; created_at: string }) => out.push({ key: `p-${r.id}`, at: r.created_at, who: r.author_name || "—", kind: "post", text: r.body, project_id: r.project_id, project_name: pname.get(r.project_id) || "" }));
      }
    }
    const taskRef = (id: string) => {
      const t = tmap.get(id);
      return t ? { id: t.id, code: t.code, title: t.title } : null;
    };
    for (let i = 0; i < tids.length; i += 200) {
      const part = tids.slice(i, i + 200);
      if (!filters.kind || filters.kind === "update") {
        const { data } = await supabaseAdmin.from("hod_task_comments").select("id, task_id, author_name, body, created_at").in("task_id", part).eq("is_deleted", false).lt("created_at", before).order("created_at", { ascending: false }).limit(LIMIT);
        (data || []).forEach((r: { id: string; task_id: string; author_name: string | null; body: string; created_at: string }) => {
          const t = tmap.get(r.task_id);
          if (t) out.push({ key: `c-${r.id}`, at: r.created_at, who: r.author_name || "—", kind: "update", text: r.body, project_id: t.project_id, project_name: pname.get(t.project_id) || "", task: taskRef(r.task_id) });
        });
      }
      if (!filters.kind || filters.kind === "change") {
        const { data } = await supabaseAdmin.from("hod_task_activity").select("id, task_id, action, field, old_value, new_value, actor_name, created_at").in("task_id", part).neq("action", "commented").lt("created_at", before).order("created_at", { ascending: false }).limit(LIMIT);
        (data || []).forEach((r: { id: string; task_id: string; action: string; field: string | null; old_value: string | null; new_value: string | null; actor_name: string | null; created_at: string }) => {
          const t = tmap.get(r.task_id);
          if (!t) return;
          const label = r.field ? FIELD_LABEL[r.field] || r.field.replace(/_/g, " ") : "";
          const text = r.action === "created" ? "Added the task" : r.field ? `${label}: ${r.old_value || "—"} → ${r.new_value || "—"}` : r.action.replace(/_/g, " ");
          out.push({ key: `a-${r.id}`, at: r.created_at, who: r.actor_name || "—", kind: "change", text, project_id: t.project_id, project_name: pname.get(t.project_id) || "", task: taskRef(r.task_id) });
        });
      }
    }
    out.sort((a, b) => b.at.localeCompare(a.at));
    return ok(out.slice(0, LIMIT));
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Couldn't load the feed.");
  }
}

export interface HodCalendarItem {
  id: string;
  kind: "task" | "milestone";
  title: string;
  code?: string;
  date: string;
  project_name: string;
  owner_name: string | null;
  done: boolean;
  late: boolean;
}

/** Task due dates and milestone end dates in one month (YYYY-MM). owner: "all", "me" or a user id. */
export async function listHodCalendar(month: string, owner = "me", status = "open"): Promise<Result<{ items: HodCalendarItem[]; people: HodPerson[] }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!/^\d{4}-\d{2}$/.test(month)) return fail("Pick a month.");
  try {
    const today = todayIST();
    const from = `${month}-01`;
    const to = `${month}-31`;
    const projects = (await scopedProjects(ctx)).filter((p) => !p.is_archived);
    const pids = projects.map((p) => p.id);
    const pname = new Map(projects.map((p) => [p.id, p.name as string]));
    const uid = owner === "me" ? ctx.userId : owner === "all" ? null : owner;
    const tasks = (await tasksOfProjects(pids)).filter((t) => t.due_date && t.due_date >= from && t.due_date <= to && (!uid || t.owner_id === uid) && (status === "all" || !isDone(t.status)));
    const ms: { id: string; name: string; project_id: string; status: string; owner_id: string | null; end_date: string | null }[] = [];
    for (let i = 0; i < pids.length; i += 100) {
      const { data } = await supabaseAdmin.from("hod_milestones").select("id, name, project_id, status, owner_id, end_date").in("project_id", pids.slice(i, i + 100)).eq("is_deleted", false).gte("end_date", from).lte("end_date", to);
      ms.push(...((data || []) as typeof ms));
    }
    const msShown = ms.filter((m) => (!uid || m.owner_id === uid) && (status === "all" || m.status !== "Completed"));
    const names = await nameMap([...tasks.map((t) => t.owner_id), ...msShown.map((m) => m.owner_id)]);
    const lookups = await getHodLookups();
    const items: HodCalendarItem[] = [
      ...tasks.map((t) => ({ id: t.id, kind: "task" as const, title: t.title, code: t.code, date: t.due_date as string, project_name: pname.get(t.project_id) || "", owner_name: t.owner_id ? names.get(t.owner_id) || null : null, done: isDone(t.status), late: !isDone(t.status) && (t.due_date as string) < today })),
      ...msShown.map((m) => ({ id: m.project_id, kind: "milestone" as const, title: m.name, date: m.end_date as string, project_name: pname.get(m.project_id) || "", owner_name: m.owner_id ? names.get(m.owner_id) || null : null, done: m.status === "Completed", late: m.status !== "Completed" && (m.end_date as string) < today })),
    ].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
    return ok({ items: items.slice(0, 2000), people: lookups.success ? lookups.data.people : [] });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Couldn't load the calendar.");
  }
}

/* ------------------------------------------------------------------ */
/* Email alerts an admin builds (hod_email_rules)                       */
/* ------------------------------------------------------------------ */

export interface HodEmailRule {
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
  schedule: { mode: "instant" | "daily" | "weekly"; time?: string; day?: number };
  channel: "both" | "app";
  last_run_at: string | null;
  last_sent_count: number;
  created_by_name: string | null;
}
export type HodEmailRuleInput = Omit<HodEmailRule, "id" | "last_run_at" | "last_sent_count" | "created_by_name">;

export async function listHodEmailRules(): Promise<Result<{ ready: boolean; canEdit: boolean; emailOn: boolean; rules: HodEmailRule[]; people: HodPerson[]; projects: { id: string; name: string }[] }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only Leadership Action Meeting admins can see email alerts.");
  const [rules, cfg, people, projects] = await Promise.all([
    supabaseAdmin.from("hod_email_rules").select("id, name, is_active, event, event_days, filters, recipients, fields, subject, body, schedule, channel, last_run_at, last_sent_count, created_by_name").eq("is_deleted", false).order("name"),
    readHodConfig(),
    getModuleScopedUsers("HOD_MEET"),
    scopedProjects(ctx),
  ]);
  return ok({
    ready: !rules.error,
    canEdit: true,
    emailOn: cfg.emailOn,
    rules: (rules.data || []) as HodEmailRule[],
    people: (people || []).map((p) => ({ id: p.id, name: p.full_name || p.email || "" })).sort((a, b) => a.name.localeCompare(b.name)),
    projects: projects.map((p: { id: string; name: string }) => ({ id: p.id, name: p.name })),
  });
}

function cleanEmailRule(input: HodEmailRuleInput, people: Set<string>): Result<HodEmailRuleInput> | null {
  const { HOD_EMAIL_EVENTS, HOD_EMAIL_FIELDS, HOD_EMAIL_RECIPIENTS } = EMAIL_CHOICES;
  const name = String(input.name || "").trim().slice(0, 120);
  if (!name) return fail("Give the alert a name.");
  const ev = HOD_EMAIL_EVENTS.find((e) => e.id === input.event);
  if (!ev) return fail("Pick what the alert watches.");
  const mode = ["instant", "daily", "weekly"].includes(input.schedule?.mode) ? input.schedule.mode : "instant";
  if (ev.kind === "state" && mode === "instant") return fail("A list of tasks such as overdue tasks goes out daily or weekly. Pick a time.");
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(input.schedule?.time || "") ? input.schedule.time : "09:00";
  const day = Math.max(0, Math.min(6, Math.round(Number(input.schedule?.day ?? 1))));
  const roles = (input.recipients?.roles || []).filter((r) => HOD_EMAIL_RECIPIENTS.some((x) => x.id === r));
  const picked = (input.recipients?.people || []).map(String);
  const outside = picked.filter((p) => !people.has(p));
  if (outside.length) return fail("Some people picked don't have Leadership Action Meeting. Pick people from the list.");
  if (!roles.length && !picked.length) return fail("Pick who gets the alert.");
  const subject = String(input.subject || "").trim().slice(0, 200);
  if (!subject) return fail("Write a subject.");
  return ok({
    name,
    is_active: !!input.is_active,
    event: ev.id,
    event_days: ["due_soon", "no_update"].includes(ev.id) ? Math.max(1, Math.min(365, Math.round(Number(input.event_days) || (ev.id === "no_update" ? 7 : 3)))) : null,
    filters: {
      projects: (input.filters?.projects || []).map(String).slice(0, 500),
      statuses: (input.filters?.statuses || []).map(String).slice(0, 30),
      priorities: (input.filters?.priorities || []).map(String).slice(0, 20),
    },
    recipients: { roles, people: Array.from(new Set(picked)).slice(0, 200), skip_actor: input.recipients?.skip_actor !== false },
    fields: (input.fields || []).filter((f) => HOD_EMAIL_FIELDS.some((x) => x.id === f)),
    subject,
    body: String(input.body || "").slice(0, 4000),
    schedule: mode === "instant" ? { mode } : mode === "daily" ? { mode, time } : { mode, time, day },
    channel: input.channel === "app" ? "app" : "both",
  });
}

export async function saveHodEmailRule(id: string | null, input: HodEmailRuleInput): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only Leadership Action Meeting admins can change email alerts.");
  const people = new Set((await getModuleScopedUsers("HOD_MEET")).map((p) => p.id));
  const c = cleanEmailRule(input, people)!;
  if (!c.success) return c;
  const row = { ...c.data, updated_at: new Date().toISOString() };
  const res = id
    ? await supabaseAdmin.from("hod_email_rules").update(row).eq("id", id).eq("is_deleted", false).select("id").single()
    : await supabaseAdmin.from("hod_email_rules").insert({ ...row, created_by: ctx.userId, created_by_name: ctx.name }).select("id").single();
  if (res.error) return fail(/hod_email_rules/.test(res.error.message) ? "Email alerts aren't set up in the database yet." : res.error.message);
  await audit(ctx, "Email alerts", id ? "Changed email alert" : "Created email alert", `${c.data.name} (${c.data.is_active ? "on" : "paused"})`);
  revalidatePath("/leadership-action-meeting/settings");
  return ok({ id: res.data.id as string });
}

export async function deleteHodEmailRule(id: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only Leadership Action Meeting admins can remove email alerts.");
  const { data: r } = await supabaseAdmin.from("hod_email_rules").select("name").eq("id", id).maybeSingle();
  const { error } = await supabaseAdmin.from("hod_email_rules").update({ is_deleted: true, is_active: false }).eq("id", id);
  if (error) return fail(error.message);
  await audit(ctx, "Email alerts", "Removed email alert", (r?.name as string) || id);
  revalidatePath("/leadership-action-meeting/settings");
  return ok(undefined);
}

/** Sends the alert as it would go out, only to the person asking. Changes count from the last 7 days. */
export async function testHodEmailRule(input: HodEmailRuleInput): Promise<Result<{ tasks: number; emailed: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only Leadership Action Meeting admins can test email alerts.");
  const people = new Set((await getModuleScopedUsers("HOD_MEET")).map((p) => p.id));
  const c = cleanEmailRule({ ...input, schedule: input.schedule?.mode === "instant" ? { mode: "daily", time: "09:00" } : input.schedule }, people)!;
  if (!c.success) return c;
  const { buildRuleMessages } = await import("@/lib/hod-meet/email-rules");
  const now = new Date();
  const since = new Date(now.getTime() - 7 * 86400000).toISOString();
  const rule = { ...c.data, id: "test", last_run_at: null, created_at: since, updated_at: since };
  const msgs = await buildRuleMessages(rule as never, since, now, ctx.userId);
  if (!msgs.length) return ok({ tasks: 0, emailed: false });
  const cfg = await readHodConfig();
  const emailed = cfg.emailOn && c.data.channel !== "app";
  const { dispatchNotification } = await import("@/lib/actions/notifications");
  await dispatchNotification(ctx.userId, `Test: ${msgs[0].title}`, msgs[0].message, msgs[0].link, "HOD_MEET", "HOD_MEET_CUSTOM_ALERT", { _disableEmail: !emailed });
  return ok({ tasks: msgs[0].count, emailed });
}
