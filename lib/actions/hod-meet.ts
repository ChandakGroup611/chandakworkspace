"use server";

/**
 * Chandak HOD Meet server actions.
 *
 * Every read and write runs here with the service role, after a module-wise permission check
 * (canHodMeet) and the person's project scope from user_module_access. Tables have RLS on and no
 * client policies. Every change to a task writes a row to hod_task_activity (insert-only).
 *
 * Rules carried over from Zoho Projects, plus the fixes from the review of 24 Dec 2026:
 *  - 6 statuses; Closed and Cancelled are done. On hold and Cancelled need a reason.
 *  - One accountable owner per task, plus helpers. Owners and helpers must have HOD Meet
 *    access to the task's project (no silent enrolment).
 *  - The first due date is kept (original_due_date). Every later change needs a reason and is
 *    kept in hod_task_due_changes, so slips are counted.
 *  - The owner of a task can always post updates, change its status and move its due date
 *    (with a reason), whatever their role.
 *  - Project progress = done tasks / all tasks (Zoho's own rule).
 */

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getSessionUser } from "@/lib/permissions/authorize";
import { getModuleRole, isSuperAdmin } from "@/lib/permissions/module-access";
import { assertUsersHaveModuleAccess, getModuleScopedUsers } from "@/lib/permissions/module-users";
import { canHodMeet, type HodMeetPermission } from "@/lib/permissions/modules/hod-meet";
import { addDaysYYYYMMDD, todayIST } from "@/lib/utils/date-utils";
import {
  DEFAULT_HOD_SETTINGS,
  DONE_STATUSES,
  PRIORITIES,
  PROJECT_STATUSES,
  REASON_STATUSES,
  TASK_STATUSES,
  isDone,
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
];

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const NO_ACCESS = "You do not have access to Chandak HOD Meet.";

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

async function loadContext(): Promise<HodContext | null> {
  const user = await getSessionUser();
  if (!user) return null;
  const [role, superAdmin, profile] = await Promise.all([
    getModuleRole(user.id, "HOD_MEET"),
    isSuperAdmin(user.id),
    supabaseAdmin.from("user_master").select("full_name").eq("id", user.id).maybeSingle(),
  ]);
  if (!role && !superAdmin) return null;
  if (role?.scope?.type === "none") return null;
  const granted: HodMeetPermission[] = [];
  const checks = await Promise.all(ALL_PERMISSIONS.map((p) => canHodMeet(user.id, p)));
  ALL_PERMISSIONS.forEach((p, i) => checks[i] && granted.push(p));
  if (!granted.includes("HOD_MEET_VIEW") && !superAdmin) return null;
  if (superAdmin && !granted.includes("HOD_MEET_VIEW")) granted.push(...ALL_PERMISSIONS.filter((p) => !granted.includes(p)));
  const scope = role?.scope;
  const projectIds =
    superAdmin || !scope || scope.type === "all" || !Array.isArray(scope.project_ids) ? null : scope.project_ids.map(String);
  return {
    userId: user.id,
    name: (profile.data?.full_name as string) || user.email,
    roleCode: role?.role_code || (superAdmin ? "SUPER_ADMIN" : "STANDARD"),
    roleName: role?.role_name || (superAdmin ? "Super admin" : "Viewer"),
    permissions: granted,
    projectIds,
  };
}

function has(ctx: HodContext, p: HodMeetPermission): boolean {
  return ctx.permissions.includes(p) || ctx.permissions.includes("HOD_MEET_MANAGE");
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
  for (let i = 0; i < uniq.length; i += 300) {
    const { data } = await supabaseAdmin.from("user_master").select("id, full_name, email").in("id", uniq.slice(i, i + 300));
    (data || []).forEach((u: { id: string; full_name: string | null; email: string | null }) => map.set(u.id, u.full_name || u.email || "—"));
  }
  return map;
}

/** Projects the person can see (not deleted), with group names. */
async function scopedProjects(ctx: HodContext) {
  let q = supabaseAdmin
    .from("hod_projects")
    .select("id, code, name, status, group_id, owner_id, start_date, end_date, task_prefix, description")
    .eq("is_deleted", false)
    .order("name");
  if (ctx.projectIds !== null) q = q.in("id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data || [];
}

async function readGroups(): Promise<HodGroup[]> {
  const { data } = await supabaseAdmin.from("hod_groups").select("id, name, sort_order").eq("is_deleted", false).order("sort_order").order("name");
  return (data || []) as HodGroup[];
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
  "id, code, title, status, priority, project_id, tasklist_id, parent_task_id, owner_id, legacy_owner_names, start_date, due_date, original_due_date, due_change_count, last_due_change_reason, completed_on, updated_at, sort_order";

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
};

async function decorateTasks(rows: RawTask[], projects: Map<string, { code: string; name: string }>): Promise<HodTaskRow[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const listIds = Array.from(new Set(rows.map((r) => r.tasklist_id).filter(Boolean) as string[]));
  const helpers: { task_id: string; user_id: string }[] = [];
  const counts = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 300) {
    const part = ids.slice(i, i + 300);
    const [h, c] = await Promise.all([
      supabaseAdmin.from("hod_task_helpers").select("task_id, user_id").in("task_id", part),
      supabaseAdmin.from("hod_task_comments").select("task_id").eq("is_deleted", false).in("task_id", part),
    ]);
    helpers.push(...((h.data || []) as { task_id: string; user_id: string }[]));
    (c.data || []).forEach((x: { task_id: string }) => counts.set(x.task_id, (counts.get(x.task_id) || 0) + 1));
  }
  const lists = new Map<string, string>();
  for (let i = 0; i < listIds.length; i += 300) {
    const { data } = await supabaseAdmin.from("hod_tasklists").select("id, name").in("id", listIds.slice(i, i + 300));
    (data || []).forEach((l: { id: string; name: string }) => lists.set(l.id, l.name));
  }
  const names = await nameMap([...rows.map((r) => r.owner_id), ...helpers.map((h) => h.user_id)]);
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

function projectStats(tasks: RawTask[], today: string) {
  const m = new Map<string, { total: number; done: number; open: number; overdue: number }>();
  for (const t of tasks) {
    const s = m.get(t.project_id) || { total: 0, done: 0, open: 0, overdue: 0 };
    s.total++;
    if (isDone(t.status)) s.done++;
    else {
      s.open++;
      if (t.due_date && t.due_date < today) s.overdue++;
    }
    m.set(t.project_id, s);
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
}

export async function getHodHome(): Promise<Result<HodHome>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  try {
    const today = todayIST();
    const week = addDaysYYYYMMDD(today, 7) || today;
    const monthAgo = addDaysYYYYMMDD(today, -30) || today;
    const [projects, groups] = await Promise.all([scopedProjects(ctx), readGroups()]);
    const tasks = await tasksOfProjects(projects.map((p) => p.id));
    const open = tasks.filter((t) => !isDone(t.status));
    const stats = projectStats(tasks, today);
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
      const s = stats.get(p.id) || { total: 0, done: 0, open: 0, overdue: 0 };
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
        ...s,
        progress: s.total ? Math.round((s.done / s.total) * 100) : 0,
      };
    });
    const grouped = [
      ...groups.map((g) => ({ id: g.id as string | null, name: g.name, projects: projectRows.filter((p) => p.group_id === g.id) })),
      { id: null, name: "Not in a group", projects: projectRows.filter((p) => !p.group_id || !groups.some((g) => g.id === p.group_id)) },
    ].filter((g) => g.projects.length > 0);
    return ok({
      context: ctx,
      open: open.length,
      overdue: open.filter((t) => t.due_date && t.due_date < today).length,
      dueWeek: open.filter((t) => t.due_date && t.due_date >= today && t.due_date <= week).length,
      noDueDate: open.filter((t) => !t.due_date).length,
      closedMonth: tasks.filter((t) => t.status === "Closed" && t.completed_on && t.completed_on >= monthAgo).length,
      myOpen: open.filter((t) => t.owner_id === ctx.userId).length,
      myOverdue: open.filter((t) => t.owner_id === ctx.userId && t.due_date && t.due_date < today).length,
      overdueByOwner: Array.from(byOwner.values()).sort((a, b) => b.overdue - a.overdue || b.open - a.open).slice(0, 12),
      groups: grouped,
      slipped: open.filter((t) => (t.due_change_count || 0) > 0).length,
    });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Couldn't load HOD Meet.");
  }
}

/* ------------------------------------------------------------------ */
/* Projects                                                            */
/* ------------------------------------------------------------------ */

export async function listHodProjects(filters: { group?: string; status?: string; q?: string } = {}): Promise<Result<{ groups: HodGroup[]; rows: HodProjectRow[] }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  try {
    const today = todayIST();
    const [projects, groups] = await Promise.all([scopedProjects(ctx), readGroups()]);
    const tasks = await tasksOfProjects(projects.map((p) => p.id));
    const stats = projectStats(tasks, today);
    const names = await nameMap(projects.map((p) => p.owner_id));
    const q = (filters.q || "").trim().toLowerCase();
    const rows = projects
      .filter((p) => !filters.group || (filters.group === "none" ? !p.group_id : p.group_id === filters.group))
      .filter((p) => !filters.status || filters.status === "all" || p.status === filters.status)
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q))
      .map((p) => {
        const s = stats.get(p.id) || { total: 0, done: 0, open: 0, overdue: 0 };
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
          ...s,
          progress: s.total ? Math.round((s.done / s.total) * 100) : 0,
        };
      });
    return ok({ groups, rows });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Couldn't load projects.");
  }
}

export interface HodProjectDetail {
  project: HodProjectRow & { description: string | null };
  tasklists: { id: string; name: string; milestone_id: string | null; sort_order: number }[];
  milestones: { id: string; name: string; status: string; start_date: string | null; end_date: string | null; owner_name: string | null }[];
  tasks: HodTaskRow[];
  can: { addTask: boolean; editProject: boolean; editAnyTask: boolean };
}

export async function getHodProject(id: string): Promise<Result<HodProjectDetail>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!inScope(ctx, id)) return fail("This project is not in your HOD Meet projects.");
  const { data: p } = await supabaseAdmin
    .from("hod_projects")
    .select("id, code, name, status, group_id, owner_id, start_date, end_date, description")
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
  const s = projectStats(raw, today).get(id) || { total: 0, done: 0, open: 0, overdue: 0 };
  const names = await nameMap([p.owner_id, ...(ms.data || []).map((m: { owner_id: string | null }) => m.owner_id)]);
  const tasks = await decorateTasks(raw, new Map([[p.id, { code: p.code, name: p.name }]]));
  return ok({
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
      ...s,
      progress: s.total ? Math.round((s.done / s.total) * 100) : 0,
    },
    tasklists: (lists.data || []) as HodProjectDetail["tasklists"],
    milestones: (ms.data || []).map((m: { id: string; name: string; status: string; start_date: string | null; end_date: string | null; owner_id: string | null }) => ({
      id: m.id,
      name: m.name,
      status: m.status,
      start_date: m.start_date,
      end_date: m.end_date,
      owner_name: m.owner_id ? names.get(m.owner_id) || null : null,
    })),
    tasks,
    can: { addTask: has(ctx, "HOD_MEET_TASK_CREATE"), editProject: has(ctx, "HOD_MEET_PROJECT_EDIT"), editAnyTask: has(ctx, "HOD_MEET_TASK_EDIT") },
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
  if (id ? !has(ctx, "HOD_MEET_PROJECT_EDIT") || !inScope(ctx, id) : !has(ctx, "HOD_MEET_PROJECT_CREATE")) return fail("You can't change projects in HOD Meet.");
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
  if (id) {
    const { error } = await supabaseAdmin.from("hod_projects").update(row).eq("id", id);
    if (error) return fail(error.message);
    revalidatePath(`/hod-meet/projects/${id}`);
    return ok({ id });
  }
  const code = (input.code || "").trim() || (await nextProjectCode());
  const prefix = name.replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 4).toUpperCase() || "T";
  const { data, error } = await supabaseAdmin.from("hod_projects").insert({ ...row, code, task_prefix: prefix, created_by: ctx.userId }).select("id").single();
  if (error) return fail(error.message.includes("duplicate") ? "That project code is already used." : error.message);
  revalidatePath("/hod-meet/projects");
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
  revalidatePath(`/hod-meet/projects/${projectId}`);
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
    revalidatePath("/hod-meet/projects");
    return ok({ id });
  }
  const { count } = await supabaseAdmin.from("hod_groups").select("id", { count: "exact", head: true });
  const { data, error } = await supabaseAdmin.from("hod_groups").insert({ name: n, sort_order: (count || 0) + 1, created_by: ctx.userId }).select("id").single();
  if (error) return fail(error.message);
  revalidatePath("/hod-meet/projects");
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
}

export async function listHodTasks(filters: HodTaskFilters = {}): Promise<Result<HodTaskRow[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  try {
    const today = todayIST();
    const week = addDaysYYYYMMDD(today, 7) || today;
    let projects = await scopedProjects(ctx);
    if (filters.group) projects = projects.filter((p) => (filters.group === "none" ? !p.group_id : p.group_id === filters.group));
    if (filters.project) projects = projects.filter((p) => p.id === filters.project);
    let rows = await tasksOfProjects(projects.map((p) => p.id));
    const status = filters.status || "open";
    if (status === "open") rows = rows.filter((t) => !isDone(t.status));
    else if (status !== "all") rows = rows.filter((t) => t.status === status);
    const owner = filters.owner || "all";
    let helperTaskIds: Set<string> | null = null;
    if (owner !== "all") {
      const uid = owner === "me" ? ctx.userId : owner;
      const { data: h } = await supabaseAdmin.from("hod_task_helpers").select("task_id").eq("user_id", uid);
      helperTaskIds = new Set((h || []).map((x: { task_id: string }) => x.task_id));
      rows = rows.filter((t) => t.owner_id === uid || helperTaskIds!.has(t.id));
    }
    if (filters.due === "overdue") rows = rows.filter((t) => !isDone(t.status) && t.due_date && t.due_date < today);
    else if (filters.due === "today") rows = rows.filter((t) => t.due_date === today);
    else if (filters.due === "week") rows = rows.filter((t) => t.due_date && t.due_date >= today && t.due_date <= week);
    else if (filters.due === "none") rows = rows.filter((t) => !t.due_date);
    else if (filters.due === "slipped") rows = rows.filter((t) => (t.due_change_count || 0) > 0);
    const q = (filters.q || "").trim().toLowerCase();
    if (q) rows = rows.filter((t) => t.title.toLowerCase().includes(q) || t.code.toLowerCase().includes(q));
    rows.sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999") || a.code.localeCompare(b.code));
    const pm = new Map(projects.map((p) => [p.id, { code: p.code, name: p.name }]));
    return ok(await decorateTasks(rows.slice(0, 1500), pm));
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
  comments: { id: string; author_name: string; body: string; created_at: string; mine: boolean }[];
  dueChanges: { id: string; old_date: string | null; new_date: string | null; reason: string; changed_by_name: string | null; changed_at: string }[];
  activity: { id: string; action: string; field: string | null; old_value: string | null; new_value: string | null; actor_name: string | null; created_at: string }[];
  can: { edit: boolean; status: boolean; due: boolean; comment: boolean; delete: boolean; addSubtask: boolean };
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
    supabaseAdmin.from("hod_task_comments").select("id, author_id, author_name, body, created_at").eq("task_id", id).eq("is_deleted", false).order("created_at", { ascending: false }),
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
  const isOwner = t.owner_id === ctx.userId;
  const isHelper = helperIds.includes(ctx.userId);
  const editor = has(ctx, "HOD_MEET_TASK_EDIT");
  return ok({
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
    comments: (comments || []).map((c: { id: string; author_id: string | null; author_name: string | null; body: string; created_at: string }) => ({
      id: c.id,
      author_name: c.author_name || "—",
      body: c.body,
      created_at: c.created_at,
      mine: c.author_id === ctx.userId,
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
  /** Required when an existing task's due date changes. */
  due_reason?: string | null;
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

function validateTaskFields(input: Partial<HodTaskInput>): string | null {
  if (input.title !== undefined && !input.title.trim()) return "Task title is required.";
  if (input.status && !(TASK_STATUSES as readonly string[]).includes(input.status)) return "Pick a valid status.";
  if (input.priority && !(PRIORITIES as readonly string[]).includes(input.priority)) return "Pick a valid priority.";
  for (const d of [input.start_date, input.due_date]) if (d && !DAY_RE.test(d)) return "Dates must be valid.";
  if (input.start_date && input.due_date && input.due_date < input.start_date) return "Due date is before the start date.";
  return null;
}

export async function createHodTask(input: HodTaskInput): Promise<Result<{ id: string; code: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!inScope(ctx, input.project_id)) return fail("This project is not in your HOD Meet projects.");
  let parentOwner: string | null = null;
  if (input.parent_task_id) {
    const { data: parent } = await supabaseAdmin.from("hod_tasks").select("id, project_id, owner_id, parent_task_id").eq("id", input.parent_task_id).eq("is_deleted", false).maybeSingle();
    if (!parent || parent.project_id !== input.project_id) return fail("Parent task not found.");
    if (parent.parent_task_id) return fail("A sub-task can't have its own sub-tasks.");
    parentOwner = parent.owner_id as string | null;
  }
  if (!has(ctx, "HOD_MEET_TASK_CREATE") && !(parentOwner && parentOwner === ctx.userId)) return fail("You can't add tasks in HOD Meet.");
  const err = validateTaskFields(input);
  if (err) return fail(err);
  if (!input.due_date) return fail("Due date is required.");
  const helperIds = Array.from(new Set((input.helper_ids || []).filter((h) => h && h !== input.owner_id)));
  if (!input.owner_id) return fail("Pick an owner.");
  const chk = await assertUsersHaveModuleAccess("HOD_MEET", [input.owner_id, ...helperIds], { entityScope: { projectId: input.project_id }, label: "Owner or helper" });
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
      })
      .select("id")
      .single();
    if (error) return fail(error.message);
    if (helperIds.length) await supabaseAdmin.from("hod_task_helpers").insert(helperIds.map((u) => ({ task_id: data.id, user_id: u })));
    await logActivity(data.id as string, ctx, "created", null, null, input.title.trim());
    revalidatePath(`/hod-meet/projects/${input.project_id}`);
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
};

/** Full edit (title, owner, helpers, list, dates, priority). Needs HOD_MEET_TASK_EDIT. */
export async function updateHodTask(id: string, patch: Partial<HodTaskInput>): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("*").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!t) return fail("Task not found.");
  if (!inScope(ctx, t.project_id)) return fail("This task is in a project you can't see.");
  if (!has(ctx, "HOD_MEET_TASK_EDIT")) return fail("You can't edit this task.");
  const err = validateTaskFields(patch);
  if (err) return fail(err);
  const { data: helperRows } = await supabaseAdmin.from("hod_task_helpers").select("user_id").eq("task_id", id);
  const currentHelpers = (helperRows || []).map((h: { user_id: string }) => h.user_id);
  const owner = patch.owner_id !== undefined ? patch.owner_id : (t.owner_id as string | null);
  if (patch.owner_id !== undefined && !patch.owner_id) return fail("Pick an owner.");
  const helpers = patch.helper_ids !== undefined ? Array.from(new Set(patch.helper_ids.filter((h) => h && h !== owner))) : currentHelpers;
  const chk = await assertUsersHaveModuleAccess("HOD_MEET", [owner, ...helpers], {
    entityScope: { projectId: t.project_id },
    existingAllowedIds: [t.owner_id, ...currentHelpers].filter(Boolean) as string[],
    label: "Owner or helper",
  });
  if (!chk.ok) return fail(chk.error);
  if (patch.tasklist_id) {
    const { data: l } = await supabaseAdmin.from("hod_tasklists").select("project_id").eq("id", patch.tasklist_id).maybeSingle();
    if (!l || l.project_id !== t.project_id) return fail("Task list not found in this project.");
  }
  const dueChanged = patch.due_date !== undefined && (patch.due_date || null) !== (t.due_date || null);
  if (dueChanged) {
    if (!patch.due_date) return fail("Due date is required.");
    if (!(patch.due_reason || "").trim()) return fail("Give a reason for the new due date.");
  }
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const changes: [string, unknown, unknown][] = [];
  for (const k of ["title", "description", "priority", "owner_id", "tasklist_id", "start_date"] as const) {
    if (patch[k] === undefined) continue;
    const v = typeof patch[k] === "string" ? (patch[k] as string).trim() || null : patch[k] ?? null;
    if ((v ?? null) !== (t[k] ?? null)) {
      update[k] = k === "title" ? v || t.title : v;
      changes.push([k, t[k], v]);
    }
  }
  if (patch.status !== undefined && patch.status !== t.status) {
    if (REASON_STATUSES.includes(patch.status)) return fail(`Use "Change status" to move a task to ${patch.status}; it asks for a reason.`);
    update.status = patch.status;
    update.completed_on = isDone(patch.status) ? todayIST() : null;
    changes.push(["status", t.status, patch.status]);
  }
  if (dueChanged) {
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
  if (dueChanged) {
    await supabaseAdmin.from("hod_task_due_changes").insert({ task_id: id, old_date: t.due_date, new_date: patch.due_date, reason: (patch.due_reason || "").trim(), changed_by: ctx.userId, changed_by_name: ctx.name });
    changes.push(["due_date", t.due_date, patch.due_date]);
  }
  const ownerNames = changes.some(([k]) => k === "owner_id") ? await nameMap([t.owner_id, owner]) : new Map<string, string>();
  for (const [k, a, b] of changes) {
    const show = (v: unknown) => (k === "owner_id" ? (v ? ownerNames.get(String(v)) || null : null) : v);
    await logActivity(id, ctx, "changed", FIELD_LABEL[k] || (k === "helpers" ? "Helpers" : k), show(a), show(b));
  }
  revalidatePath(`/hod-meet/tasks/${id}`);
  return ok(undefined);
}

/** Status change: editors, the owner and helpers. On hold and Cancelled need a reason (posted as an update). */
export async function setHodTaskStatus(id: string, status: string, reason?: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!(TASK_STATUSES as readonly string[]).includes(status)) return fail("Pick a valid status.");
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id, owner_id, status").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!t) return fail("Task not found.");
  if (!inScope(ctx, t.project_id)) return fail("This task is in a project you can't see.");
  const { data: h } = await supabaseAdmin.from("hod_task_helpers").select("user_id").eq("task_id", id).eq("user_id", ctx.userId).maybeSingle();
  if (!has(ctx, "HOD_MEET_TASK_EDIT") && t.owner_id !== ctx.userId && !h) return fail("Only the owner, a helper or an editor can change the status.");
  if (status === t.status) return ok(undefined);
  const why = (reason || "").trim();
  if (REASON_STATUSES.includes(status) && !why) return fail(`Give a reason for ${status.toLowerCase()}.`);
  const { error } = await supabaseAdmin
    .from("hod_tasks")
    .update({ status, completed_on: DONE_STATUSES.includes(status) ? todayIST() : null, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return fail(error.message);
  await logActivity(id, ctx, "changed", "Status", t.status, status);
  if (why) await supabaseAdmin.from("hod_task_comments").insert({ task_id: id, author_id: ctx.userId, author_name: ctx.name, body: `${status}: ${why}` });
  revalidatePath(`/hod-meet/tasks/${id}`);
  return ok(undefined);
}

/** Due date change with a reason: editors and the owner. The original date is kept. */
export async function changeHodTaskDue(id: string, newDate: string, reason: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  if (!DAY_RE.test(newDate || "")) return fail("Pick a valid date.");
  const why = (reason || "").trim();
  if (!why) return fail("Give a reason for the new due date.");
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id, owner_id, due_date, original_due_date, due_change_count, start_date").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!t) return fail("Task not found.");
  if (!inScope(ctx, t.project_id)) return fail("This task is in a project you can't see.");
  if (!has(ctx, "HOD_MEET_TASK_EDIT") && t.owner_id !== ctx.userId) return fail("Only the owner or an editor can move the due date.");
  if (t.start_date && newDate < t.start_date) return fail("Due date is before the start date.");
  if (newDate === t.due_date) return ok(undefined);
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
  revalidatePath(`/hod-meet/tasks/${id}`);
  return ok(undefined);
}

export async function addHodComment(id: string, body: string): Promise<Result<undefined>> {
  const ctx = await loadContext();
  if (!ctx) return fail(NO_ACCESS);
  const text = (body || "").trim();
  if (!text) return fail("Write an update first.");
  if (text.length > 5000) return fail("Keep the update under 5,000 characters.");
  const { data: t } = await supabaseAdmin.from("hod_tasks").select("id, project_id").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!t) return fail("Task not found.");
  if (!inScope(ctx, t.project_id)) return fail("This task is in a project you can't see.");
  const { error } = await supabaseAdmin.from("hod_task_comments").insert({ task_id: id, author_id: ctx.userId, author_name: ctx.name, body: text });
  if (error) return fail(error.message);
  revalidatePath(`/hod-meet/tasks/${id}`);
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
  revalidatePath(`/hod-meet/projects/${t.project_id}`);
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
  if (!has(ctx, "HOD_MEET_MANAGE")) return fail("Only an HOD Meet admin can change settings.");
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
  revalidatePath("/hod-meet/settings");
  return ok(undefined);
}
