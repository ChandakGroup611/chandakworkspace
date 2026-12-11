"use server";

/**
 * Liaison Tracker server actions.
 *
 * Every read and write runs here with the service role, after a module-wise permission
 * check (canLiaison) and the user's project scope from user_module_access. Tables have RLS
 * on and no client policies. Every change to a task writes rows to liaison_task_audit_logs
 * (insert-only), one row per changed field, with the actor, their role and department.
 */

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getSessionUser } from "@/lib/permissions/authorize";
import { getModuleRole, isSuperAdmin } from "@/lib/permissions/module-access";
import { getModuleScopedUsers } from "@/lib/permissions/module-users";
import { canLiaison, type LiaisonPermission } from "@/lib/permissions/modules/liaison";
import { addDaysYYYYMMDD, todayIST, formatTenantDate } from "@/lib/utils/date-utils";
import {
  AUTHORITY_TYPES,
  CASE_STATUSES,
  EDITABLE_TASK_FIELDS,
  LIAISON_CATEGORIES,
  PRIORITIES,
  PROJECT_STATUSES,
  REMINDERS,
  REPEAT_RULES,
  STAGE_STATUSES,
  TASK_FIELD_LABELS,
  TASK_STATUSES,
  TASK_TYPES,
  type ChecklistItem,
  type LiaisonAuditRow,
  type LiaisonTask,
} from "@/lib/liaison/constants";

type Result<T = undefined> = { success: true; data: T } | { success: false; error: string };

const ok = <T,>(data: T): Result<T> => ({ success: true, data });
const fail = (error: string): Result<never> => ({ success: false, error });

const ALL_PERMISSIONS: LiaisonPermission[] = [
  "LIAISON_VIEW",
  "LIAISON_TASK_CREATE",
  "LIAISON_TASK_EDIT",
  "LIAISON_TASK_DELETE",
  "LIAISON_CASE_CREATE",
  "LIAISON_CASE_EDIT",
  "LIAISON_STAGE_UPDATE",
  "LIAISON_DOC_UPLOAD",
  "LIAISON_FOLLOWUP",
  "LIAISON_PAYMENT_RECORD",
  "LIAISON_APPROVE",
  "LIAISON_EXPORT",
  "LIAISON_DELETE",
  "LIAISON_MASTERS",
  "LIAISON_MANAGE",
];

/* ------------------------------------------------------------------ */
/* Context: who is asking, what they may do, which projects they see   */
/* ------------------------------------------------------------------ */

export type LiaisonView = "user" | "manager" | "management";

export interface LiaisonContext {
  userId: string;
  name: string;
  email: string;
  roleCode: string;
  roleName: string;
  departmentName: string | null;
  permissions: LiaisonPermission[];
  /** null means every project. */
  projectIds: string[] | null;
  view: LiaisonView;
}

async function loadContext(): Promise<LiaisonContext | null> {
  const user = await getSessionUser();
  if (!user) return null;

  const [role, superAdmin, profile] = await Promise.all([
    getModuleRole(user.id, "LIAISON"),
    isSuperAdmin(user.id),
    supabaseAdmin
      .from("user_master")
      .select("full_name, email, department:departments(name)")
      .eq("id", user.id)
      .maybeSingle(),
  ]);
  if (!role && !superAdmin) return null;
  if (role?.scope?.type === "none") return null;

  const granted: LiaisonPermission[] = [];
  for (const p of ALL_PERMISSIONS) {
    if (await canLiaison(user.id, p)) granted.push(p);
  }
  if (!granted.includes("LIAISON_VIEW")) return null;

  const scope = role?.scope;
  const projectIds =
    superAdmin || !scope || scope.type === "all" || !Array.isArray(scope.project_ids)
      ? null
      : scope.project_ids.map(String);

  const has = (p: LiaisonPermission) => granted.includes(p);
  const view: LiaisonView = has("LIAISON_MANAGE") ? "management" : has("LIAISON_APPROVE") || has("LIAISON_CASE_CREATE") ? "manager" : "user";

  const dept = profile.data?.department as { name?: string } | { name?: string }[] | null | undefined;
  const departmentName = Array.isArray(dept) ? dept[0]?.name ?? null : dept?.name ?? null;

  return {
    userId: user.id,
    name: profile.data?.full_name || user.email,
    email: profile.data?.email || user.email,
    roleCode: role?.role_code || (superAdmin ? "SUPER_ADMIN" : "STANDARD"),
    roleName: role?.role_name || (superAdmin ? "Super admin" : "Liaison viewer"),
    departmentName,
    permissions: granted,
    projectIds,
    view,
  };
}

function inScope(ctx: LiaisonContext, projectId: string | null | undefined): boolean {
  if (!projectId) return false;
  return ctx.projectIds === null || ctx.projectIds.includes(String(projectId));
}

function hasPerm(ctx: LiaisonContext, p: LiaisonPermission): boolean {
  return ctx.permissions.includes(p) || ctx.permissions.includes("LIAISON_MANAGE");
}

export async function getLiaisonContext(): Promise<Result<LiaisonContext>> {
  const ctx = await loadContext();
  return ctx ? ok(ctx) : fail("You do not have access to Liaison Tracker.");
}

/* ------------------------------------------------------------------ */
/* Lookups (masters + people), filtered by project scope               */
/* ------------------------------------------------------------------ */

export interface LiaisonPerson {
  id: string;
  name: string;
  email: string | null;
  department: string | null;
  roleCode: string | null;
}

export interface LiaisonLookups {
  projects: { id: string; code: string; name: string; status: string }[];
  subProjects: { id: string; project_id: string; name: string }[];
  authorities: { id: string; name: string; authority_type: string }[];
  contacts: { id: string; authority_id: string; name: string; designation: string | null }[];
  types: { id: string; name: string; category: string }[];
  templates: { id: string; name: string; liaison_type_id: string | null }[];
  cases: { id: string; case_no: string; title: string; project_id: string }[];
  stages: { id: string; case_id: string; seq: number; name: string }[];
  people: LiaisonPerson[];
}

/** Users with LIAISON access, which is how people granted access appear here automatically. */
async function liaisonPeople(): Promise<LiaisonPerson[]> {
  const users = await getModuleScopedUsers("LIAISON", { includeSuperAdmins: true });
  return users.map((u) => ({
    id: u.id,
    name: u.full_name,
    email: u.email,
    department: u.department_name,
    roleCode: u.role_code,
  }));
}

export async function getLiaisonLookups(): Promise<Result<LiaisonLookups>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");

  let projQ = supabaseAdmin.from("liaison_projects").select("id, code, name, status").eq("is_deleted", false).order("name");
  if (ctx.projectIds) projQ = projQ.in("id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);
  const [projects, authorities, contacts, types, templates, people] = await Promise.all([
    projQ,
    supabaseAdmin.from("liaison_authorities").select("id, name, authority_type").eq("is_deleted", false).order("name"),
    supabaseAdmin.from("liaison_authority_contacts").select("id, authority_id, name, designation").eq("is_deleted", false).order("name"),
    supabaseAdmin.from("liaison_types").select("id, name, category").eq("is_deleted", false).order("name"),
    supabaseAdmin.from("liaison_process_templates").select("id, name, liaison_type_id").eq("is_active", true).order("name"),
    liaisonPeople(),
  ]);
  if (projects.error) return fail(projects.error.message);

  const projectIds = (projects.data || []).map((p) => p.id);
  const none = ["00000000-0000-0000-0000-000000000000"];
  const [subProjects, cases] = await Promise.all([
    supabaseAdmin.from("liaison_sub_projects").select("id, project_id, name").eq("is_deleted", false).in("project_id", projectIds.length ? projectIds : none).order("name"),
    supabaseAdmin.from("liaison_cases").select("id, case_no, title, project_id").eq("is_deleted", false).in("project_id", projectIds.length ? projectIds : none).order("case_no"),
  ]);
  const caseIds = (cases.data || []).map((c) => c.id);
  const stages = await supabaseAdmin.from("liaison_case_stages").select("id, case_id, seq, name").in("case_id", caseIds.length ? caseIds : none).order("seq");

  return ok({
    projects: projects.data || [],
    subProjects: subProjects.data || [],
    authorities: authorities.data || [],
    contacts: contacts.data || [],
    types: types.data || [],
    templates: templates.data || [],
    cases: cases.data || [],
    stages: stages.data || [],
    people,
  });
}

/* ------------------------------------------------------------------ */
/* Audit helpers                                                       */
/* ------------------------------------------------------------------ */

async function requestMeta(): Promise<{ ip: string | null; ua: string | null }> {
  try {
    const h = await headers();
    return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip"), ua: h.get("user-agent") };
  } catch {
    return { ip: null, ua: null };
  }
}

interface AuditEntry {
  action: string;
  field_name?: string;
  field_label?: string;
  old_display?: string | null;
  new_display?: string | null;
  reason?: string | null;
  details?: Record<string, unknown>;
}

async function writeTaskAudit(ctx: LiaisonContext, taskId: string, taskNo: number | null, entries: AuditEntry[]) {
  if (!entries.length) return;
  const meta = await requestMeta();
  const rows = entries.map((e) => ({
    task_id: taskId,
    task_no: taskNo,
    action: e.action,
    field_name: e.field_name || "",
    field_label: e.field_label || "",
    old_display: e.old_display ?? null,
    new_display: e.new_display ?? null,
    reason: e.reason ?? null,
    actor_id: ctx.userId,
    actor_name: ctx.name,
    actor_email: ctx.email,
    actor_role: ctx.roleName,
    actor_department_name: ctx.departmentName,
    source: "Web",
    ip_address: meta.ip,
    user_agent: meta.ua,
    details: e.details || {},
  }));
  const { error } = await supabaseAdmin.from("liaison_task_audit_logs").insert(rows);
  if (error) console.error("[liaison] audit insert failed", error.message);
}

/** Turns stored values into what a person reads in the audit log (names, not ids). */
async function displayResolver(values: Record<string, unknown>[]) {
  const ids = { project: new Set<string>(), sub: new Set<string>(), auth: new Set<string>(), contact: new Set<string>(), user: new Set<string>(), kase: new Set<string>(), stage: new Set<string>(), task: new Set<string>() };
  const add = (set: Set<string>, v: unknown) => {
    if (Array.isArray(v)) v.forEach((x) => x && set.add(String(x)));
    else if (v) set.add(String(v));
  };
  for (const v of values) {
    add(ids.project, v.project_id);
    add(ids.sub, v.sub_project_id);
    add(ids.auth, v.authority_id);
    add(ids.contact, v.contact_id);
    add(ids.user, v.owner_id);
    add(ids.user, v.reviewer_id);
    add(ids.user, v.co_owner_ids);
    add(ids.user, v.watcher_ids);
    add(ids.kase, v.case_id);
    add(ids.stage, v.stage_id);
    add(ids.task, v.depends_on_task_id);
  }
  const fetchMap = async (table: string, set: Set<string>, label: (r: Record<string, unknown>) => string, cols: string) => {
    const m = new Map<string, string>();
    if (!set.size) return m;
    const { data } = await supabaseAdmin.from(table).select(cols).in("id", Array.from(set));
    for (const r of (data || []) as unknown as Record<string, unknown>[]) m.set(String(r.id), label(r));
    return m;
  };
  const [project, sub, auth, contact, user, kase, stage, task] = await Promise.all([
    fetchMap("liaison_projects", ids.project, (r) => String(r.name), "id, name"),
    fetchMap("liaison_sub_projects", ids.sub, (r) => String(r.name), "id, name"),
    fetchMap("liaison_authorities", ids.auth, (r) => String(r.name), "id, name"),
    fetchMap("liaison_authority_contacts", ids.contact, (r) => String(r.name), "id, name"),
    fetchMap("user_master", ids.user, (r) => String(r.full_name || r.email), "id, full_name, email"),
    fetchMap("liaison_cases", ids.kase, (r) => `${r.case_no} ${r.title}`, "id, case_no, title"),
    fetchMap("liaison_case_stages", ids.stage, (r) => `Stage ${r.seq}: ${r.name}`, "id, seq, name"),
    fetchMap("liaison_tasks", ids.task, (r) => `T-${r.task_no} ${r.title}`, "id, task_no, title"),
  ]);
  const byField: Record<string, Map<string, string>> = {
    project_id: project,
    sub_project_id: sub,
    authority_id: auth,
    contact_id: contact,
    owner_id: user,
    reviewer_id: user,
    co_owner_ids: user,
    watcher_ids: user,
    case_id: kase,
    stage_id: stage,
    depends_on_task_id: task,
  };
  return (field: string, value: unknown): string => {
    if (value === null || value === undefined || value === "") return "—";
    const map = byField[field];
    if (map) {
      if (Array.isArray(value)) return value.length ? value.map((v) => map.get(String(v)) || String(v)).join(", ") : "—";
      return map.get(String(value)) || String(value);
    }
    if (field === "start_date" || field === "due_date") return formatTenantDate(String(value));
    if (field === "expected_cost") return `₹${Number(value).toLocaleString("en-IN")}`;
    if (field === "needs_approval") return value ? "Yes" : "No";
    if (field === "checklist") {
      const list = value as ChecklistItem[];
      return list.length ? `${list.filter((c) => c.done).length} of ${list.length} done` : "—";
    }
    if (Array.isArray(value)) return value.length ? value.join(", ") : "—";
    return String(value);
  };
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/* ------------------------------------------------------------------ */
/* Tasks                                                               */
/* ------------------------------------------------------------------ */

export interface TaskInput {
  title: string;
  description?: string | null;
  task_type: string;
  priority: string;
  status?: string;
  project_id: string;
  sub_project_id?: string | null;
  case_id?: string | null;
  stage_id?: string | null;
  authority_id?: string | null;
  contact_id?: string | null;
  owner_id: string;
  co_owner_ids?: string[];
  watcher_ids?: string[];
  reviewer_id?: string | null;
  start_date?: string | null;
  due_date: string;
  due_time?: string | null;
  reminder?: string;
  repeat_rule?: string;
  estimated_hours?: number | null;
  depends_on_task_id?: string | null;
  needs_approval?: boolean;
  expected_outcome?: string | null;
  location?: string | null;
  expected_cost?: number | null;
  tags?: string[];
  checklist?: ChecklistItem[];
  linked_documents?: string[];
}

const nullIfBlank = (v: unknown) => (v === "" || v === undefined ? null : v);

function cleanTaskInput(input: Partial<TaskInput>): { values: Record<string, unknown>; errors: string[] } {
  const errors: string[] = [];
  const v: Record<string, unknown> = {};
  for (const key of EDITABLE_TASK_FIELDS) {
    if (key in input) v[key] = (input as Record<string, unknown>)[key];
  }
  if ("status" in input) v.status = input.status;

  if ("title" in v) {
    v.title = String(v.title || "").trim();
    if (!v.title) errors.push("Add a title.");
    else if ((v.title as string).length > 200) errors.push("Keep the title under 200 characters.");
  }
  if ("task_type" in v && !(TASK_TYPES as readonly string[]).includes(String(v.task_type))) errors.push("Choose a task type.");
  if ("priority" in v && !(PRIORITIES as readonly string[]).includes(String(v.priority))) errors.push("Choose a priority.");
  if ("status" in v && !(TASK_STATUSES as readonly string[]).includes(String(v.status))) errors.push("Choose a status.");
  if ("reminder" in v && !(REMINDERS as readonly string[]).includes(String(v.reminder))) errors.push("Choose a reminder.");
  if ("repeat_rule" in v && !(REPEAT_RULES as readonly string[]).includes(String(v.repeat_rule))) errors.push("Choose a repeat option.");
  if ("project_id" in v && !v.project_id) errors.push("Choose a project.");
  if ("owner_id" in v && !v.owner_id) errors.push("Choose an owner.");
  if ("due_date" in v && !/^\d{4}-\d{2}-\d{2}$/.test(String(v.due_date || ""))) errors.push("Choose a due date.");

  for (const k of ["description", "sub_project_id", "case_id", "stage_id", "authority_id", "contact_id", "reviewer_id", "start_date", "due_time", "depends_on_task_id", "expected_outcome", "location"]) {
    if (k in v) v[k] = nullIfBlank(typeof v[k] === "string" ? (v[k] as string).trim() : v[k]);
  }
  for (const k of ["estimated_hours", "expected_cost"]) {
    if (k in v) {
      const raw = v[k];
      if (raw === null || raw === "" || raw === undefined) v[k] = null;
      else {
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0) errors.push(`${TASK_FIELD_LABELS[k]} must be zero or more.`);
        v[k] = n;
      }
    }
  }
  for (const k of ["co_owner_ids", "watcher_ids", "tags", "linked_documents"]) {
    if (k in v) v[k] = Array.from(new Set(((v[k] as string[]) || []).map((s) => String(s).trim()).filter(Boolean)));
  }
  if ("checklist" in v) {
    v.checklist = ((v.checklist as ChecklistItem[]) || [])
      .map((c) => ({ text: String(c.text || "").trim(), done: Boolean(c.done) }))
      .filter((c) => c.text);
  }
  if ("needs_approval" in v) v.needs_approval = Boolean(v.needs_approval);

  if (v.start_date && v.due_date && String(v.due_date) < String(v.start_date)) errors.push("The due date cannot be before the start date.");
  return { values: v, errors };
}

/** Checks that linked records belong together and to the task's project. */
async function validateLinks(v: Record<string, unknown>, projectId: string, selfId?: string): Promise<string | null> {
  if (v.sub_project_id) {
    const { data } = await supabaseAdmin.from("liaison_sub_projects").select("project_id").eq("id", v.sub_project_id).maybeSingle();
    if (!data || data.project_id !== projectId) return "The sub-project belongs to another project.";
  }
  if (v.case_id) {
    const { data } = await supabaseAdmin.from("liaison_cases").select("project_id").eq("id", v.case_id).maybeSingle();
    if (!data || data.project_id !== projectId) return "The case belongs to another project.";
  }
  if (v.stage_id) {
    const { data } = await supabaseAdmin.from("liaison_case_stages").select("case_id").eq("id", v.stage_id).maybeSingle();
    if (!data || !v.case_id || data.case_id !== v.case_id) return "The stage does not belong to the linked case.";
  }
  if (v.contact_id) {
    const { data } = await supabaseAdmin.from("liaison_authority_contacts").select("authority_id").eq("id", v.contact_id).maybeSingle();
    if (!data || !v.authority_id || data.authority_id !== v.authority_id) return "The contact does not belong to the chosen authority.";
  }
  if (v.depends_on_task_id) {
    if (selfId && v.depends_on_task_id === selfId) return "A task cannot depend on itself.";
    const { data } = await supabaseAdmin.from("liaison_tasks").select("project_id, is_deleted").eq("id", v.depends_on_task_id).maybeSingle();
    if (!data || data.is_deleted || data.project_id !== projectId) return "The task it depends on is not in this project.";
  }
  const people = [v.owner_id, v.reviewer_id, ...((v.co_owner_ids as string[]) || []), ...((v.watcher_ids as string[]) || [])].filter(Boolean).map(String);
  if (people.length) {
    const allowed = new Set((await liaisonPeople()).map((p) => p.id));
    if (people.some((id) => !allowed.has(id))) return "Owners, reviewers and watchers must have Liaison Tracker access.";
  }
  return null;
}

/** Executives may edit only tasks they own, co-own or created; managers and up may edit any task in scope. */
function mayEditTask(ctx: LiaisonContext, task: Pick<LiaisonTask, "owner_id" | "co_owner_ids" | "created_by">): boolean {
  if (!hasPerm(ctx, "LIAISON_TASK_EDIT")) return false;
  if (hasPerm(ctx, "LIAISON_CASE_EDIT") || hasPerm(ctx, "LIAISON_MANAGE")) return true;
  return task.owner_id === ctx.userId || task.created_by === ctx.userId || (task.co_owner_ids || []).includes(ctx.userId);
}

export interface TaskFilters {
  project_id?: string;
  status?: string;
  owner?: "me" | "all";
  case_id?: string;
  due?: "overdue" | "today" | "week" | "all";
  q?: string;
}

export interface TaskListRow extends LiaisonTask {
  project_name: string;
  owner_name: string;
  authority_name: string | null;
  case_no: string | null;
  can_edit: boolean;
}

export async function listLiaisonTasks(filters: TaskFilters = {}): Promise<Result<TaskListRow[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");

  let q = supabaseAdmin
    .from("liaison_tasks")
    .select("*, project:liaison_projects(name), owner:user_master!liaison_tasks_owner_id_fkey(full_name), authority:liaison_authorities(name), kase:liaison_cases(case_no)")
    .eq("is_deleted", false)
    .order("due_date", { ascending: true })
    .limit(1000);
  if (ctx.projectIds) q = q.in("project_id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);
  if (filters.project_id) q = q.eq("project_id", filters.project_id);
  if (filters.case_id) q = q.eq("case_id", filters.case_id);
  if (filters.status === "open") q = q.neq("status", "Done");
  else if (filters.status && filters.status !== "all") q = q.eq("status", filters.status);
  if (filters.owner === "me") q = q.or(`owner_id.eq.${ctx.userId},co_owner_ids.cs.{${ctx.userId}}`);
  const today = todayIST();
  if (filters.due === "overdue") q = q.lt("due_date", today).neq("status", "Done");
  if (filters.due === "today") q = q.eq("due_date", today);
  if (filters.due === "week") q = q.gte("due_date", today).lte("due_date", addDaysYYYYMMDD(today, 7) || today);
  if (filters.q?.trim()) q = q.ilike("title", `%${filters.q.trim().replace(/[%_]/g, "")}%`);

  const { data, error } = await q;
  if (error) return fail(error.message);
  const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
  return ok(
    (data || []).map((r: Record<string, unknown>) => {
      const t = r as unknown as LiaisonTask;
      return {
        ...t,
        project_name: one(r.project as { name: string } | null)?.name || "—",
        owner_name: one(r.owner as { full_name: string } | null)?.full_name || "—",
        authority_name: one(r.authority as { name: string } | null)?.name || null,
        case_no: one(r.kase as { case_no: string } | null)?.case_no || null,
        can_edit: mayEditTask(ctx, t),
      };
    })
  );
}

export interface TaskDetail {
  task: LiaisonTask;
  display: Record<string, string>;
  comments: { id: string; body: string; author_name: string; created_at: string }[];
  audit: LiaisonAuditRow[];
  case_summary: { id: string; case_no: string; title: string; status: string; stages: { seq: number; name: string; status: string; is_current: boolean; is_linked: boolean }[] } | null;
  can_edit: boolean;
  can_delete: boolean;
  can_approve: boolean;
}

export async function getLiaisonTask(id: string): Promise<Result<TaskDetail>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: task, error } = await supabaseAdmin.from("liaison_tasks").select("*").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (error) return fail(error.message);
  if (!task || !inScope(ctx, task.project_id)) return fail("This task was not found, or it is in a project you cannot see.");

  const [comments, audit, resolve] = await Promise.all([
    supabaseAdmin.from("liaison_task_comments").select("id, body, created_at, author:user_master(full_name)").eq("task_id", id).order("created_at"),
    supabaseAdmin
      .from("liaison_task_audit_logs")
      .select("id, action, field_label, old_display, new_display, reason, actor_name, actor_role, actor_department_name, source, created_at")
      .eq("task_id", id)
      .order("created_at", { ascending: false })
      .limit(500),
    displayResolver([task]),
  ]);
  const display: Record<string, string> = {};
  for (const k of EDITABLE_TASK_FIELDS) display[k] = resolve(k, task[k]);

  let case_summary: TaskDetail["case_summary"] = null;
  if (task.case_id) {
    const [{ data: c }, { data: st }] = await Promise.all([
      supabaseAdmin.from("liaison_cases").select("id, case_no, title, status").eq("id", task.case_id).maybeSingle(),
      supabaseAdmin.from("liaison_case_stages").select("id, seq, name, status").eq("case_id", task.case_id).order("seq"),
    ]);
    if (c) {
      const current = (st || []).find((x) => x.status !== "Done" && x.status !== "Skipped");
      case_summary = {
        id: c.id,
        case_no: c.case_no,
        title: c.title,
        status: c.status,
        stages: (st || []).map((x) => ({ seq: x.seq, name: x.name, status: x.status, is_current: current?.id === x.id, is_linked: x.id === task.stage_id })),
      };
    }
  }

  return ok({
    task: task as LiaisonTask,
    display,
    comments: (comments.data || []).map((c: Record<string, unknown>) => {
      const a = c.author as { full_name?: string } | { full_name?: string }[] | null;
      return { id: String(c.id), body: String(c.body), created_at: String(c.created_at), author_name: (Array.isArray(a) ? a[0]?.full_name : a?.full_name) || "—" };
    }),
    audit: (audit.data || []) as LiaisonAuditRow[],
    case_summary,
    can_edit: mayEditTask(ctx, task as LiaisonTask),
    can_delete: hasPerm(ctx, "LIAISON_TASK_DELETE"),
    can_approve: hasPerm(ctx, "LIAISON_APPROVE"),
  });
}

/** In-app notice to the people on a task, never to the person who acted. Email stays off until mail templates are built. */
async function notifyLiaison(userIds: (string | null | undefined)[], actorId: string, title: string, message: string, link: string, eventCode: string) {
  const to = Array.from(new Set(userIds.filter((u): u is string => !!u && u !== actorId)));
  if (!to.length) return;
  try {
    const { dispatchNotification } = await import("@/lib/actions/notifications");
    await Promise.all(to.map((u) => dispatchNotification(u, title, message, link, "LIAISON", eventCode, { _disableEmail: true })));
  } catch (e) {
    console.warn("[liaison] notification not sent:", e);
  }
}

export async function createLiaisonTask(input: TaskInput): Promise<Result<{ id: string; task_no: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_TASK_CREATE")) return fail("Your role cannot add tasks.");

  const { values, errors } = cleanTaskInput({ status: "Open", reminder: "1 day before, 9:00 am", repeat_rule: "Does not repeat", ...input });
  for (const req of ["title", "task_type", "priority", "project_id", "owner_id", "due_date"]) {
    if (!(req in values)) errors.push(`${TASK_FIELD_LABELS[req]} is required.`);
  }
  if (errors.length) return fail(errors[0]);
  const projectId = String(values.project_id);
  if (!inScope(ctx, projectId) || !(await canLiaison(ctx.userId, "LIAISON_TASK_CREATE", { project_id: projectId }))) {
    return fail("You cannot add tasks to this project.");
  }
  const linkError = await validateLinks(values, projectId);
  if (linkError) return fail(linkError);

  const now = new Date().toISOString();
  const row = {
    ...values,
    approval_status: values.needs_approval ? "Pending" : null,
    created_by: ctx.userId,
    updated_by: ctx.userId,
    completed_at: values.status === "Done" ? now : null,
    completed_by: values.status === "Done" ? ctx.userId : null,
  };
  const { data, error } = await supabaseAdmin.from("liaison_tasks").insert(row).select("id, task_no").single();
  if (error) return fail(error.message);

  const resolve = await displayResolver([values]);
  const summary = ["project_id", "owner_id", "due_date", "priority", "task_type"].map((k) => `${TASK_FIELD_LABELS[k]}: ${resolve(k, values[k])}`).join(" · ");
  await writeTaskAudit(ctx, data.id, data.task_no, [{ action: "Created", field_label: "Task", new_display: summary, details: { values } }]);
  await notifyLiaison(
    [values.owner_id as string, ...((values.co_owner_ids as string[]) || [])],
    ctx.userId,
    `Liaison task assigned: T-${data.task_no}`,
    `${ctx.name} gave you "${values.title}", due ${resolve("due_date", values.due_date)}.`,
    `/liaison/tasks/${data.id}`,
    "LIAISON_TASK_ASSIGNED"
  );
  if (values.needs_approval && values.reviewer_id) {
    await notifyLiaison([values.reviewer_id as string], ctx.userId, `Approval needed: T-${data.task_no}`, `"${values.title}" needs your approval.`, `/liaison/tasks/${data.id}`, "LIAISON_APPROVAL_NEEDED");
  }

  revalidatePath("/liaison");
  return ok({ id: data.id, task_no: data.task_no });
}

/**
 * Updates any task fields. A reason is required when the due date moves or the task is
 * reopened. Writes one audit row per changed field.
 */
export async function updateLiaisonTask(id: string, patch: Partial<TaskInput>, reason?: string): Promise<Result<{ changed: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: current, error: readErr } = await supabaseAdmin.from("liaison_tasks").select("*").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (readErr) return fail(readErr.message);
  if (!current || !inScope(ctx, current.project_id)) return fail("This task was not found, or it is in a project you cannot see.");
  if (!mayEditTask(ctx, current as LiaisonTask)) return fail("You can only edit tasks you own, co-own or created.");

  const { values, errors } = cleanTaskInput(patch);
  if (errors.length) return fail(errors[0]);

  const changed = Object.keys(values).filter((k) => !sameValue(values[k], current[k]));
  if (!changed.length) return ok({ changed: 0 });

  const projectId = String(values.project_id ?? current.project_id);
  if (projectId !== current.project_id && (!inScope(ctx, projectId) || !(await canLiaison(ctx.userId, "LIAISON_TASK_EDIT", { project_id: projectId })))) {
    return fail("You cannot move tasks into that project.");
  }
  const merged = { ...current, ...values };
  if (merged.start_date && merged.due_date < merged.start_date) return fail("The due date cannot be before the start date.");
  const linkError = await validateLinks(merged, projectId, id);
  if (linkError) return fail(linkError);

  const trimmedReason = (reason || "").trim();
  if (changed.includes("due_date") && !trimmedReason) return fail("Give a reason for changing the due date.");
  if (changed.includes("status") && current.status === "Done" && !trimmedReason) return fail("Give a reason for reopening a done task.");

  const update: Record<string, unknown> = { updated_by: ctx.userId, updated_at: new Date().toISOString() };
  for (const k of changed) update[k] = values[k];
  if (changed.includes("status")) {
    update.completed_at = values.status === "Done" ? new Date().toISOString() : null;
    update.completed_by = values.status === "Done" ? ctx.userId : null;
  }
  if (changed.includes("needs_approval")) update.approval_status = values.needs_approval ? "Pending" : null;

  const { error } = await supabaseAdmin.from("liaison_tasks").update(update).eq("id", id);
  if (error) return fail(error.message);

  const resolve = await displayResolver([current, values]);
  await writeTaskAudit(
    ctx,
    id,
    current.task_no,
    changed.map((k) => ({
      action: k === "status" ? "Status changed" : k === "due_date" ? "Due date changed" : k === "owner_id" ? "Reassigned" : "Updated",
      field_name: k,
      field_label: TASK_FIELD_LABELS[k] || k,
      old_display: resolve(k, current[k]),
      new_display: resolve(k, values[k]),
      reason: trimmedReason || null,
    }))
  );
  const link = `/liaison/tasks/${id}`;
  if (changed.includes("owner_id")) {
    await notifyLiaison([values.owner_id as string], ctx.userId, `Liaison task assigned: T-${current.task_no}`, `${ctx.name} moved "${merged.title}" to you, due ${resolve("due_date", merged.due_date)}.`, link, "LIAISON_TASK_ASSIGNED");
  }
  if (changed.includes("status") || changed.includes("due_date")) {
    const what = changed.includes("status") ? `status is now ${values.status}` : `due date moved to ${resolve("due_date", values.due_date)}`;
    await notifyLiaison(
      [merged.owner_id, ...(merged.co_owner_ids || []), ...(merged.watcher_ids || []), merged.reviewer_id],
      ctx.userId,
      `T-${current.task_no}: ${what}`,
      `${ctx.name} changed "${merged.title}"${trimmedReason ? `. Reason: ${trimmedReason}` : "."}`,
      link,
      "LIAISON_TASK_UPDATED"
    );
  }

  revalidatePath("/liaison");
  return ok({ changed: changed.length });
}

export async function setLiaisonTaskStatus(id: string, status: string, reason?: string) {
  return updateLiaisonTask(id, { status }, reason);
}

export async function toggleLiaisonChecklistItem(id: string, index: number): Promise<Result<{ changed: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: current } = await supabaseAdmin.from("liaison_tasks").select("*").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!current || !inScope(ctx, current.project_id)) return fail("This task was not found.");
  if (!mayEditTask(ctx, current as LiaisonTask)) return fail("You can only tick items on tasks you own, co-own or created.");
  const list = [...((current.checklist as ChecklistItem[]) || [])];
  if (!list[index]) return fail("That checklist item no longer exists.");
  list[index] = { ...list[index], done: !list[index].done };
  const { error } = await supabaseAdmin.from("liaison_tasks").update({ checklist: list, updated_by: ctx.userId, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return fail(error.message);
  await writeTaskAudit(ctx, id, current.task_no, [
    {
      action: list[index].done ? "Checklist item ticked" : "Checklist item unticked",
      field_name: "checklist",
      field_label: "Checklist",
      old_display: list[index].done ? "Not done" : "Done",
      new_display: `${list[index].text}: ${list[index].done ? "Done" : "Not done"}`,
    },
  ]);
  revalidatePath(`/liaison/tasks/${id}`);
  return ok({ changed: 1 });
}

export async function addLiaisonTaskComment(id: string, body: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const text = (body || "").trim();
  if (!text) return fail("Write a comment first.");
  if (text.length > 4000) return fail("Keep comments under 4,000 characters.");
  const { data: task } = await supabaseAdmin.from("liaison_tasks").select("id, task_no, title, project_id, owner_id, co_owner_ids, watcher_ids, reviewer_id").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!task || !inScope(ctx, task.project_id)) return fail("This task was not found.");
  if (!hasPerm(ctx, "LIAISON_FOLLOWUP") && !hasPerm(ctx, "LIAISON_TASK_EDIT")) return fail("Your role cannot comment on tasks.");
  const { data, error } = await supabaseAdmin.from("liaison_task_comments").insert({ task_id: id, author_id: ctx.userId, body: text }).select("id").single();
  if (error) return fail(error.message);
  await writeTaskAudit(ctx, id, task.task_no, [{ action: "Comment added", field_label: "Comment", new_display: text.length > 140 ? `${text.slice(0, 140)}…` : text }]);
  await notifyLiaison(
    [task.owner_id, ...(task.co_owner_ids || []), ...(task.watcher_ids || []), task.reviewer_id],
    ctx.userId,
    `Update on T-${task.task_no}`,
    `${ctx.name}: ${text.length > 160 ? `${text.slice(0, 160)}…` : text}`,
    `/liaison/tasks/${id}`,
    "LIAISON_TASK_COMMENT"
  );
  revalidatePath(`/liaison/tasks/${id}`);
  return ok({ id: data.id });
}

export async function decideLiaisonTaskApproval(id: string, decision: "Approved" | "Rejected", reason?: string): Promise<Result<{ changed: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: task } = await supabaseAdmin.from("liaison_tasks").select("*").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!task || !inScope(ctx, task.project_id)) return fail("This task was not found.");
  if (!(await canLiaison(ctx.userId, "LIAISON_APPROVE", { project_id: task.project_id }))) return fail("Your role cannot approve tasks.");
  if (!task.needs_approval) return fail("This task does not need approval.");
  if (task.owner_id === ctx.userId && !hasPerm(ctx, "LIAISON_MANAGE")) return fail("Someone other than the owner must approve this task.");
  if (decision === "Rejected" && !(reason || "").trim()) return fail("Give a reason for rejecting.");
  const { error } = await supabaseAdmin.from("liaison_tasks").update({ approval_status: decision, updated_by: ctx.userId, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return fail(error.message);
  await writeTaskAudit(ctx, id, task.task_no, [
    { action: decision, field_name: "approval_status", field_label: "Approval", old_display: task.approval_status || "Pending", new_display: decision, reason: (reason || "").trim() || null },
  ]);
  await notifyLiaison(
    [task.owner_id, ...(task.co_owner_ids || [])],
    ctx.userId,
    `T-${task.task_no} ${decision.toLowerCase()}`,
    `${ctx.name} ${decision.toLowerCase()} "${task.title}"${(reason || "").trim() ? `. Reason: ${(reason || "").trim()}` : "."}`,
    `/liaison/tasks/${id}`,
    "LIAISON_APPROVAL_DECIDED"
  );
  revalidatePath(`/liaison/tasks/${id}`);
  return ok({ changed: 1 });
}

/** Soft delete with a mandatory reason. The task and its audit history stay in the database. */
export async function deleteLiaisonTask(id: string, reason: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const why = (reason || "").trim();
  if (!why) return fail("Give a reason for deleting this task.");
  const { data: task } = await supabaseAdmin.from("liaison_tasks").select("id, task_no, title, project_id").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!task || !inScope(ctx, task.project_id)) return fail("This task was not found.");
  if (!(await canLiaison(ctx.userId, "LIAISON_TASK_DELETE", { project_id: task.project_id }))) return fail("Your role cannot delete tasks.");
  const { error } = await supabaseAdmin
    .from("liaison_tasks")
    .update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: ctx.userId, delete_reason: why })
    .eq("id", id);
  if (error) return fail(error.message);
  await writeTaskAudit(ctx, id, task.task_no, [{ action: "Deleted", field_label: "Task", old_display: task.title, new_display: "Deleted", reason: why }]);
  revalidatePath("/liaison");
  return ok({ id });
}

/* ------------------------------------------------------------------ */
/* Cases and stages                                                    */
/* ------------------------------------------------------------------ */

export interface CaseRow {
  id: string;
  case_no: string;
  title: string;
  project_id: string;
  project_name: string;
  type_name: string | null;
  owner_name: string | null;
  status: string;
  priority: string;
  target_date: string | null;
  stages_total: number;
  stages_done: number;
  current_stage: string | null;
  open_tasks: number;
  overdue_stages: number;
}

export async function listLiaisonCases(): Promise<Result<CaseRow[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  let q = supabaseAdmin
    .from("liaison_cases")
    .select("id, case_no, title, project_id, status, priority, target_date, project:liaison_projects(name), type:liaison_types(name), owner:user_master!liaison_cases_owner_id_fkey(full_name)")
    .eq("is_deleted", false)
    .order("case_no");
  if (ctx.projectIds) q = q.in("project_id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data, error } = await q;
  if (error) return fail(error.message);
  const ids = (data || []).map((c) => c.id);
  const none = ["00000000-0000-0000-0000-000000000000"];
  const [stages, tasks] = await Promise.all([
    supabaseAdmin.from("liaison_case_stages").select("case_id, seq, name, status, planned_end").in("case_id", ids.length ? ids : none).order("seq"),
    supabaseAdmin.from("liaison_tasks").select("case_id, status").eq("is_deleted", false).in("case_id", ids.length ? ids : none),
  ]);
  const today = todayIST();
  const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
  return ok(
    (data || []).map((c: Record<string, unknown>) => {
      const st = (stages.data || []).filter((s) => s.case_id === c.id);
      const done = st.filter((s) => s.status === "Done" || s.status === "Skipped");
      const current = st.find((s) => s.status !== "Done" && s.status !== "Skipped");
      return {
        id: String(c.id),
        case_no: String(c.case_no),
        title: String(c.title),
        project_id: String(c.project_id),
        project_name: one(c.project as { name: string } | null)?.name || "—",
        type_name: one(c.type as { name: string } | null)?.name || null,
        owner_name: one(c.owner as { full_name: string } | null)?.full_name || null,
        status: String(c.status),
        priority: String(c.priority),
        target_date: (c.target_date as string) || null,
        stages_total: st.length,
        stages_done: done.length,
        current_stage: current ? `${current.seq}. ${current.name}` : null,
        open_tasks: (tasks.data || []).filter((t) => t.case_id === c.id && t.status !== "Done").length,
        overdue_stages: st.filter((s) => s.status !== "Done" && s.status !== "Skipped" && s.planned_end && s.planned_end < today).length,
      };
    })
  );
}

export interface CaseInput {
  title: string;
  project_id: string;
  sub_project_id?: string | null;
  liaison_type_id?: string | null;
  template_id?: string | null;
  company_name?: string | null;
  route?: string | null;
  owner_id?: string | null;
  manager_id?: string | null;
  start_date?: string | null;
  priority?: string;
}

/** Opens a case. With a process template, its stages are copied in with planned dates. */
export async function createLiaisonCase(input: CaseInput): Promise<Result<{ id: string; case_no: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const title = (input.title || "").trim();
  if (!title) return fail("Add a case title.");
  if (!input.project_id || !inScope(ctx, input.project_id)) return fail("Choose a project you can work in.");
  if (!(await canLiaison(ctx.userId, "LIAISON_CASE_CREATE", { project_id: input.project_id }))) return fail("Your role cannot open cases.");
  const priority = (PRIORITIES as readonly string[]).includes(String(input.priority)) ? input.priority : "Medium";
  const start = input.start_date || todayIST();

  let templateStages: { seq: number; name: string; responsible_party: string | null; authority_id: string | null; default_days: number; is_milestone: boolean; needs_approval: boolean }[] = [];
  if (input.template_id) {
    const { data } = await supabaseAdmin.from("liaison_template_stages").select("seq, name, responsible_party, authority_id, default_days, is_milestone, needs_approval").eq("template_id", input.template_id).order("seq");
    templateStages = data || [];
  }
  let cursor = start;
  const planned = templateStages.map((s) => {
    const ps = cursor;
    const pe = addDaysYYYYMMDD(ps, Math.max(1, s.default_days) - 1) || ps;
    cursor = addDaysYYYYMMDD(pe, 1) || pe;
    return { ...s, planned_start: ps, planned_end: pe };
  });

  const { data, error } = await supabaseAdmin
    .from("liaison_cases")
    .insert({
      title,
      project_id: input.project_id,
      sub_project_id: nullIfBlank(input.sub_project_id),
      liaison_type_id: nullIfBlank(input.liaison_type_id),
      template_id: nullIfBlank(input.template_id),
      company_name: nullIfBlank(input.company_name),
      route: nullIfBlank(input.route),
      owner_id: nullIfBlank(input.owner_id) || ctx.userId,
      manager_id: nullIfBlank(input.manager_id),
      start_date: start,
      target_date: planned.length ? planned[planned.length - 1].planned_end : null,
      priority,
      created_by: ctx.userId,
    })
    .select("id, case_no")
    .single();
  if (error) return fail(error.message);

  if (planned.length) {
    const { error: stErr } = await supabaseAdmin.from("liaison_case_stages").insert(
      planned.map((s) => ({
        case_id: data.id,
        seq: s.seq,
        name: s.name,
        responsible_party: s.responsible_party,
        authority_id: s.authority_id,
        planned_start: s.planned_start,
        planned_end: s.planned_end,
        is_milestone: s.is_milestone,
        needs_approval: s.needs_approval,
      }))
    );
    if (stErr) return fail(stErr.message);
  }
  revalidatePath("/liaison/cases");
  return ok({ id: data.id, case_no: data.case_no });
}

export async function updateLiaisonCaseStatus(id: string, status: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!(CASE_STATUSES as readonly string[]).includes(status)) return fail("Choose a status.");
  const { data: c } = await supabaseAdmin.from("liaison_cases").select("project_id").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!c || !inScope(ctx, c.project_id)) return fail("This case was not found.");
  if (!(await canLiaison(ctx.userId, "LIAISON_CASE_EDIT", { project_id: c.project_id }))) return fail("Your role cannot change cases.");
  const { error } = await supabaseAdmin
    .from("liaison_cases")
    .update({ status, closed_at: status === "Closed" ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return fail(error.message);
  revalidatePath(`/liaison/cases/${id}`);
  return ok({ id });
}

export interface CaseDetail {
  case: Record<string, unknown> & { id: string; case_no: string; title: string; status: string; project_id: string };
  project_name: string;
  type_name: string | null;
  owner_name: string | null;
  stages: {
    id: string;
    seq: number;
    name: string;
    responsible_party: string | null;
    authority_name: string | null;
    planned_start: string | null;
    planned_end: string | null;
    actual_end: string | null;
    status: string;
    is_milestone: boolean;
    needs_approval: boolean;
    approved_at: string | null;
    remarks: string | null;
  }[];
  tasks: TaskListRow[];
  can_update_stage: boolean;
  can_approve: boolean;
  can_edit_case: boolean;
}

export async function getLiaisonCase(id: string): Promise<Result<CaseDetail>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: c, error } = await supabaseAdmin
    .from("liaison_cases")
    .select("*, project:liaison_projects(name), type:liaison_types(name), owner:user_master!liaison_cases_owner_id_fkey(full_name)")
    .eq("id", id)
    .eq("is_deleted", false)
    .maybeSingle();
  if (error) return fail(error.message);
  if (!c || !inScope(ctx, c.project_id)) return fail("This case was not found, or it is in a project you cannot see.");
  const [stages, tasks] = await Promise.all([
    supabaseAdmin.from("liaison_case_stages").select("*, authority:liaison_authorities(name)").eq("case_id", id).order("seq"),
    listLiaisonTasks({ case_id: id, status: "all" }),
  ]);
  const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
  return ok({
    case: c,
    project_name: one(c.project as { name: string } | null)?.name || "—",
    type_name: one(c.type as { name: string } | null)?.name || null,
    owner_name: one(c.owner as { full_name: string } | null)?.full_name || null,
    stages: (stages.data || []).map((s: Record<string, unknown>) => ({
      id: String(s.id),
      seq: Number(s.seq),
      name: String(s.name),
      responsible_party: (s.responsible_party as string) || null,
      authority_name: one(s.authority as { name: string } | null)?.name || null,
      planned_start: (s.planned_start as string) || null,
      planned_end: (s.planned_end as string) || null,
      actual_end: (s.actual_end as string) || null,
      status: String(s.status),
      is_milestone: Boolean(s.is_milestone),
      needs_approval: Boolean(s.needs_approval),
      approved_at: (s.approved_at as string) || null,
      remarks: (s.remarks as string) || null,
    })),
    tasks: tasks.success ? tasks.data : [],
    can_update_stage: hasPerm(ctx, "LIAISON_STAGE_UPDATE"),
    can_approve: hasPerm(ctx, "LIAISON_APPROVE"),
    can_edit_case: hasPerm(ctx, "LIAISON_CASE_EDIT"),
  });
}

/** Moves a stage. A stage marked "needs approval" can be closed only after a manager approves it. */
export async function updateLiaisonStage(stageId: string, patch: { status?: string; remarks?: string; approve?: boolean }): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: s } = await supabaseAdmin.from("liaison_case_stages").select("*, kase:liaison_cases(project_id)").eq("id", stageId).maybeSingle();
  const kase = s ? (Array.isArray(s.kase) ? s.kase[0] : s.kase) : null;
  if (!s || !kase || !inScope(ctx, kase.project_id)) return fail("This stage was not found.");
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (patch.approve) {
    if (!(await canLiaison(ctx.userId, "LIAISON_APPROVE", { project_id: kase.project_id }))) return fail("Your role cannot approve stages.");
    update.approved_by = ctx.userId;
    update.approved_at = new Date().toISOString();
  }
  if (patch.status !== undefined) {
    if (!(STAGE_STATUSES as readonly string[]).includes(patch.status)) return fail("Choose a stage status.");
    if (!(await canLiaison(ctx.userId, "LIAISON_STAGE_UPDATE", { project_id: kase.project_id }))) return fail("Your role cannot update stages.");
    if (patch.status === "Done" && s.needs_approval && !s.approved_at && !patch.approve) return fail("This stage needs internal approval before it can be marked done.");
    update.status = patch.status;
    if (patch.status === "In progress" && !s.actual_start) update.actual_start = todayIST();
    update.actual_end = patch.status === "Done" ? todayIST() : null;
  }
  if (patch.remarks !== undefined) update.remarks = patch.remarks.trim() || null;

  const { error } = await supabaseAdmin.from("liaison_case_stages").update(update).eq("id", stageId);
  if (error) return fail(error.message);
  revalidatePath(`/liaison/cases/${s.case_id}`);
  return ok({ id: stageId });
}

/* ------------------------------------------------------------------ */
/* Masters                                                             */
/* ------------------------------------------------------------------ */

export type MasterKind = "projects" | "sub_projects" | "authorities" | "contacts" | "types";

const MASTER_TABLE: Record<MasterKind, string> = {
  projects: "liaison_projects",
  sub_projects: "liaison_sub_projects",
  authorities: "liaison_authorities",
  contacts: "liaison_authority_contacts",
  types: "liaison_types",
};

const MASTER_FIELDS: Record<MasterKind, string[]> = {
  projects: ["code", "name", "location", "company_name", "developer", "project_head_id", "start_date", "target_date", "status"],
  sub_projects: ["project_id", "code", "name", "scope", "in_charge_id", "target_date", "status"],
  authorities: ["name", "authority_type", "parent_body", "address", "website", "visiting_hours"],
  contacts: ["authority_id", "name", "designation", "phone", "email", "notes", "last_met_on"],
  types: ["name", "category", "default_authority_id"],
};

export async function listLiaisonMaster(kind: MasterKind): Promise<Result<Record<string, unknown>[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const table = MASTER_TABLE[kind];
  if (!table) return fail("Unknown master.");
  let q = supabaseAdmin.from(table).select("*").eq("is_deleted", false).order("name").limit(2000);
  if (kind === "projects" && ctx.projectIds) q = q.in("id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);
  if (kind === "sub_projects" && ctx.projectIds) q = q.in("project_id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data, error } = await q;
  if (error) return fail(error.message);
  return ok((data || []) as Record<string, unknown>[]);
}

function validateMaster(kind: MasterKind, v: Record<string, unknown>): string | null {
  if (!String(v.name || "").trim()) return "Add a name.";
  if (kind === "projects" && !String(v.code || "").trim()) return "Add a project code.";
  if (kind === "projects" && v.status && !(PROJECT_STATUSES as readonly string[]).includes(String(v.status))) return "Choose a status.";
  if (kind === "sub_projects" && !v.project_id) return "Choose the parent project.";
  if (kind === "sub_projects" && v.status && !(PROJECT_STATUSES as readonly string[]).includes(String(v.status))) return "Choose a status.";
  if (kind === "authorities" && v.authority_type && !(AUTHORITY_TYPES as readonly string[]).includes(String(v.authority_type))) return "Choose an authority type.";
  if (kind === "contacts" && !v.authority_id) return "Choose the authority.";
  if (kind === "contacts" && v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v.email))) return "Enter a valid email.";
  if (kind === "types" && v.category && !(LIAISON_CATEGORIES as readonly string[]).includes(String(v.category))) return "Choose a category.";
  if (v.start_date && v.target_date && String(v.target_date) < String(v.start_date)) return "The target date cannot be before the start date.";
  return null;
}

export async function saveLiaisonMaster(kind: MasterKind, payload: Record<string, unknown>, id?: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_MASTERS")) return fail("Your role cannot change masters.");
  const table = MASTER_TABLE[kind];
  if (!table) return fail("Unknown master.");
  const v: Record<string, unknown> = {};
  for (const f of MASTER_FIELDS[kind]) if (f in payload) v[f] = nullIfBlank(typeof payload[f] === "string" ? (payload[f] as string).trim() : payload[f]);
  const err = validateMaster(kind, id ? { name: "x", code: "x", project_id: "x", authority_id: "x", ...v } : v);
  if (err) return fail(err);
  if (kind === "sub_projects" && v.project_id && !inScope(ctx, String(v.project_id))) return fail("You cannot add sub-projects to that project.");
  if (kind === "projects" && id && !inScope(ctx, id)) return fail("This project was not found.");

  if (kind !== "types") v.updated_at = new Date().toISOString();
  if (id) {
    const { error } = await supabaseAdmin.from(table).update(v).eq("id", id).eq("is_deleted", false);
    if (error) return fail(error.code === "23505" ? "That name or code is already used." : error.message);
    revalidatePath("/liaison/masters");
    return ok({ id });
  }
  if (kind === "projects" || kind === "sub_projects") v.created_by = ctx.userId;
  const { data, error } = await supabaseAdmin.from(table).insert(v).select("id").single();
  if (error) return fail(error.code === "23505" ? "That name or code is already used." : error.message);
  revalidatePath("/liaison/masters");
  return ok({ id: data.id });
}

/** Archives a master row. Refused while open work still uses it. */
export async function archiveLiaisonMaster(kind: MasterKind, id: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_MASTERS") || !hasPerm(ctx, "LIAISON_DELETE")) return fail("Your role cannot archive masters.");
  const usage: Record<MasterKind, [string, string][]> = {
    projects: [["liaison_tasks", "project_id"], ["liaison_cases", "project_id"], ["liaison_sub_projects", "project_id"]],
    sub_projects: [["liaison_tasks", "sub_project_id"], ["liaison_cases", "sub_project_id"]],
    authorities: [["liaison_tasks", "authority_id"], ["liaison_authority_contacts", "authority_id"]],
    contacts: [["liaison_tasks", "contact_id"]],
    types: [["liaison_cases", "liaison_type_id"]],
  };
  for (const [table, col] of usage[kind]) {
    const { count } = await supabaseAdmin.from(table).select("id", { count: "exact", head: true }).eq(col, id).eq("is_deleted", false);
    if ((count || 0) > 0) return fail(`This is still used by ${count} ${table.replace("liaison_", "").replace(/_/g, " ")}. Move or close those first.`);
  }
  const { error } = await supabaseAdmin.from(MASTER_TABLE[kind]).update({ is_deleted: true }).eq("id", id);
  if (error) return fail(error.message);
  revalidatePath("/liaison/masters");
  return ok({ id });
}

/* ------------------------------------------------------------------ */
/* Dashboards: one call, shaped for the person's view                  */
/* ------------------------------------------------------------------ */

export interface LiaisonDashboard {
  view: LiaisonView;
  today: string;
  kpis: { label: string; value: number; tone: "neutral" | "danger" | "warning" | "success" | "info"; hint: string }[];
  myTasks: TaskListRow[];
  needsAttention: TaskListRow[];
  pendingApprovals: TaskListRow[];
  team: { id: string; name: string; open: number; overdue: number; doneThisWeek: number }[];
  projects: { id: string; name: string; open: number; overdue: number; done: number; cases: number; casesClosed: number }[];
  upcoming: TaskListRow[];
  recentActivity: { task_id: string; task_title: string; action: string; field_label: string; new_display: string | null; actor_name: string | null; created_at: string }[];
  insights: string[];
  timelines: CaseTimelineData[];
  analytics: LiaisonAnalytics;
}

/** Numbers behind the dashboard charts. All counts are over the tasks this person can see. */
export interface LiaisonAnalytics {
  byStatus: { status: string; count: number }[];
  weekly: { week: string; label: string; created: number; completed: number }[];
  byAuthority: { name: string; onTime: number; overdue: number }[];
  byProject: { id: string; name: string; done: number; onTime: number; overdue: number }[];
  byOwner: { name: string; onTime: number; overdue: number }[];
}

/** One case's stages, for the Gantt timeline on the dashboard and the case page. */
export interface CaseTimelineData {
  id: string;
  case_no: string;
  title: string;
  project_name: string;
  route: string | null;
  target_date: string | null;
  stages: { id: string; seq: number; name: string; responsible_party: string | null; planned_start: string | null; planned_end: string | null; actual_end: string | null; status: string; is_milestone: boolean; href?: string }[];
}

export async function getLiaisonDashboard(): Promise<Result<LiaisonDashboard>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const [tasksRes, casesRes] = await Promise.all([listLiaisonTasks({ status: "all" }), listLiaisonCases()]);
  if (!tasksRes.success) return fail(tasksRes.error);
  const all = tasksRes.data;
  const cases = casesRes.success ? casesRes.data : [];
  const today = todayIST();
  const weekEnd = addDaysYYYYMMDD(today, 7) || today;
  const weekAgo = addDaysYYYYMMDD(today, -7) || today;
  const open = all.filter((t) => t.status !== "Done");
  const overdue = open.filter((t) => t.due_date < today);
  const mine = open.filter((t) => t.owner_id === ctx.userId || t.co_owner_ids.includes(ctx.userId));
  const doneThisWeek = all.filter((t) => t.status === "Done" && t.completed_at && t.completed_at.slice(0, 10) >= weekAgo);
  const pendingApprovals = open.filter((t) => t.needs_approval && t.approval_status === "Pending");
  const waiting = open.filter((t) => t.status === "Waiting on authority");

  const kpis: LiaisonDashboard["kpis"] =
    ctx.view === "user"
      ? [
          { label: "My open tasks", value: mine.length, tone: "neutral", hint: "Owned or co-owned by you" },
          { label: "Overdue", value: mine.filter((t) => t.due_date < today).length, tone: "danger", hint: "Past the due date" },
          { label: "Due this week", value: mine.filter((t) => t.due_date >= today && t.due_date <= weekEnd).length, tone: "warning", hint: "Next 7 days" },
          { label: "Done this week", value: doneThisWeek.filter((t) => t.owner_id === ctx.userId).length, tone: "success", hint: "Last 7 days" },
        ]
      : [
          { label: "Open tasks", value: open.length, tone: "neutral", hint: "Across your projects" },
          { label: "Overdue", value: overdue.length, tone: "danger", hint: "Past the due date" },
          { label: "Waiting on authority", value: waiting.length, tone: "warning", hint: "Ball is in their court" },
          { label: ctx.view === "management" ? "Open cases" : "Needs your approval", value: ctx.view === "management" ? cases.filter((c) => c.status !== "Closed" && c.status !== "Dropped").length : pendingApprovals.length, tone: "info", hint: ctx.view === "management" ? "Liaison files in motion" : "Tasks waiting on you" },
          { label: "Done this week", value: doneThisWeek.length, tone: "success", hint: "Last 7 days" },
        ];

  const teamMap = new Map<string, LiaisonDashboard["team"][number]>();
  for (const t of all) {
    const row = teamMap.get(t.owner_id) || { id: t.owner_id, name: t.owner_name, open: 0, overdue: 0, doneThisWeek: 0 };
    if (t.status !== "Done") row.open += 1;
    if (t.status !== "Done" && t.due_date < today) row.overdue += 1;
    if (t.status === "Done" && t.completed_at && t.completed_at.slice(0, 10) >= weekAgo) row.doneThisWeek += 1;
    teamMap.set(t.owner_id, row);
  }

  const projMap = new Map<string, LiaisonDashboard["projects"][number]>();
  for (const t of all) {
    const row = projMap.get(t.project_id) || { id: t.project_id, name: t.project_name, open: 0, overdue: 0, done: 0, cases: 0, casesClosed: 0 };
    if (t.status === "Done") row.done += 1;
    if (t.status !== "Done") row.open += 1;
    if (t.status !== "Done" && t.due_date < today) row.overdue += 1;
    projMap.set(t.project_id, row);
  }
  for (const c of cases) {
    const row = projMap.get(c.project_id) || { id: c.project_id, name: c.project_name, open: 0, overdue: 0, done: 0, cases: 0, casesClosed: 0 };
    row.cases += 1;
    if (c.status === "Closed") row.casesClosed += 1;
    projMap.set(c.project_id, row);
  }

  const visibleIds = all.map((t) => t.id);
  const { data: activity } = visibleIds.length
    ? await supabaseAdmin
        .from("liaison_task_audit_logs")
        .select("task_id, action, field_label, new_display, actor_name, created_at")
        .in("task_id", visibleIds.slice(0, 900))
        .order("created_at", { ascending: false })
        .limit(ctx.view === "user" ? 10 : 25)
    : { data: [] as never[] };
  const titleById = new Map(all.map((t) => [t.id, t.title]));

  // Plain rule-based insights. They describe the data; nothing is guessed.
  const insights: string[] = [];
  const stuck = waiting.filter((t) => t.updated_at.slice(0, 10) <= (addDaysYYYYMMDD(today, -5) || today));
  if (stuck.length) insights.push(`${stuck.length} task${stuck.length > 1 ? "s have" : " has"} waited on an authority for 5 days or more with no update. A follow-up visit or letter may move ${stuck.length > 1 ? "them" : "it"}.`);
  const busiest = Array.from(teamMap.values()).sort((a, b) => b.overdue - a.overdue)[0];
  if (busiest && busiest.overdue >= 3 && ctx.view !== "user") insights.push(`${busiest.name} has ${busiest.overdue} overdue tasks. Consider moving some to a co-owner.`);
  const slipping = cases.filter((c) => c.overdue_stages > 0 && c.status !== "Closed");
  if (slipping.length && ctx.view !== "user") insights.push(`${slipping.length} case${slipping.length > 1 ? "s are" : " is"} behind plan on at least one stage.`);
  const noOwnerApproval = pendingApprovals.length;
  if (noOwnerApproval && ctx.view !== "user") insights.push(`${noOwnerApproval} task${noOwnerApproval > 1 ? "s are" : " is"} waiting for internal approval.`);
  if (!insights.length) insights.push(open.length ? "Nothing is stuck right now. Overdue and waiting work will show up here." : "No open work yet. Add a project in Masters, then your first task.");

  return ok({
    view: ctx.view,
    today,
    kpis,
    myTasks: mine.slice(0, 12),
    needsAttention: [...overdue, ...open.filter((t) => t.priority === "High" && t.due_date >= today && t.due_date <= weekEnd)].slice(0, 12),
    pendingApprovals: pendingApprovals.slice(0, 10),
    team: Array.from(teamMap.values()).sort((a, b) => b.open - a.open),
    projects: Array.from(projMap.values()).sort((a, b) => b.overdue - a.overdue || b.open - a.open),
    upcoming: open.filter((t) => t.due_date >= today && t.due_date <= (addDaysYYYYMMDD(today, 14) || today)).slice(0, 15),
    recentActivity: (activity || []).map((a: Record<string, unknown>) => ({
      task_id: String(a.task_id),
      task_title: titleById.get(String(a.task_id)) || "Task",
      action: String(a.action),
      field_label: String(a.field_label || ""),
      new_display: (a.new_display as string) || null,
      actor_name: (a.actor_name as string) || null,
      created_at: String(a.created_at),
    })),
    insights,
    timelines: [
      ...(await loadTimelines(cases.filter((c) => c.status !== "Closed" && c.status !== "Dropped" && c.stages_total > 0).slice(0, 12))).filter((t) =>
        t.stages.some((st) => st.planned_start && st.planned_end)
      ),
      ...taskTimeline(ctx.view === "user" ? mine : open),
    ],
    analytics: buildAnalytics(ctx.view === "user" ? all.filter((t) => t.owner_id === ctx.userId || t.co_owner_ids.includes(ctx.userId)) : all, today),
  });
}

function buildAnalytics(tasks: TaskListRow[], today: string): LiaisonAnalytics {
  const open = tasks.filter((t) => t.status !== "Done");
  const late = (t: TaskListRow) => t.due_date < today;
  const byStatus = TASK_STATUSES.filter((st) => st !== "Done").map((st) => ({ status: st, count: open.filter((t) => t.status === st).length }));

  // Last 8 weeks, Monday to Sunday, India dates.
  const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const thisMonday = addDaysYYYYMMDD(today, -dow) || today;
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const weekly = Array.from({ length: 8 }, (_, i) => {
    const start = addDaysYYYYMMDD(thisMonday, (i - 7) * 7) || thisMonday;
    const end = addDaysYYYYMMDD(start, 6) || start;
    const inWeek = (d: string | null | undefined) => !!d && d.slice(0, 10) >= start && d.slice(0, 10) <= end;
    return {
      week: start,
      label: `${start.slice(8, 10)} ${MON[+start.slice(5, 7) - 1]}`,
      created: tasks.filter((t) => inWeek(t.created_at)).length,
      completed: tasks.filter((t) => t.status === "Done" && inWeek(t.completed_at)).length,
    };
  });

  const group = <K extends string>(key: (t: TaskListRow) => K | null) => {
    const m = new Map<string, { name: string; onTime: number; overdue: number }>();
    for (const t of open) {
      const k = key(t);
      if (!k) continue;
      const row = m.get(k) || { name: k, onTime: 0, overdue: 0 };
      if (late(t)) row.overdue += 1;
      else row.onTime += 1;
      m.set(k, row);
    }
    return Array.from(m.values()).sort((a, b) => b.overdue + b.onTime - (a.overdue + a.onTime)).slice(0, 8);
  };

  const pm = new Map<string, LiaisonAnalytics["byProject"][number]>();
  for (const t of tasks) {
    const row = pm.get(t.project_id) || { id: t.project_id, name: t.project_name, done: 0, onTime: 0, overdue: 0 };
    if (t.status === "Done") row.done += 1;
    else if (late(t)) row.overdue += 1;
    else row.onTime += 1;
    pm.set(t.project_id, row);
  }

  return {
    byStatus,
    weekly,
    byAuthority: group((t) => t.authority_name || "No authority"),
    byProject: Array.from(pm.values()).sort((a, b) => b.overdue - a.overdue || b.onTime - a.onTime).slice(0, 8),
    byOwner: group((t) => t.owner_name),
  };
}

/** Open tasks as one timeline: start (or created) date to due date, by owner. Shown even when no case has a plan. */
function taskTimeline(tasks: TaskListRow[]): CaseTimelineData[] {
  const rows = tasks.filter((t) => t.due_date).sort((a, b) => (a.due_date < b.due_date ? -1 : 1)).slice(0, 25);
  if (!rows.length) return [];
  return [
    {
      id: "tasks",
      case_no: "Tasks",
      title: "Open tasks by due date",
      project_name: `${rows.length} open task${rows.length === 1 ? "" : "s"}`,
      route: null,
      target_date: null,
      stages: rows.map((t, i) => {
        const begin = (t.start_date || t.created_at.slice(0, 10)) as string;
        return {
          id: t.id,
          seq: i + 1,
          name: `T-${t.task_no} · ${t.title}`,
          responsible_party: t.owner_name,
          planned_start: begin <= t.due_date ? begin : t.due_date,
          planned_end: t.due_date,
          actual_end: null,
          status: t.status,
          is_milestone: false,
          href: `/liaison/tasks/${t.id}`,
        };
      }),
    },
  ];
}

async function loadTimelines(cases: CaseRow[]): Promise<CaseTimelineData[]> {
  if (!cases.length) return [];
  const ids = cases.map((c) => c.id);
  const [stages, extra] = await Promise.all([
    supabaseAdmin
      .from("liaison_case_stages")
      .select("id, case_id, seq, name, responsible_party, planned_start, planned_end, actual_end, status, is_milestone")
      .in("case_id", ids)
      .order("seq"),
    supabaseAdmin.from("liaison_cases").select("id, route").in("id", ids),
  ]);
  const routes = new Map((extra.data || []).map((r) => [r.id as string, (r.route as string) || null]));
  return cases.map((c) => ({
    id: c.id,
    case_no: c.case_no,
    title: c.title,
    project_name: c.project_name,
    route: routes.get(c.id) || null,
    target_date: c.target_date,
    stages: (stages.data || [])
      .filter((st) => st.case_id === c.id)
      .map((st) => ({
        id: String(st.id),
        seq: Number(st.seq),
        name: String(st.name),
        responsible_party: (st.responsible_party as string) || null,
        planned_start: (st.planned_start as string) || null,
        planned_end: (st.planned_end as string) || null,
        actual_end: (st.actual_end as string) || null,
        status: String(st.status),
        is_milestone: Boolean(st.is_milestone),
      })),
  }));
}

/* ------------------------------------------------------------------ */
/* For the Users screens: Liaison projects to pick as access scope     */
/* ------------------------------------------------------------------ */

export async function listLiaisonProjectsForAccess(): Promise<Result<{ id: string; code: string; name: string }[]>> {
  const { checkServerPermission } = await import("@/lib/permissions");
  const allowed =
    (await checkServerPermission("SUPER_ADMIN")) ||
    (await checkServerPermission("USERS_MANAGE")) ||
    (await checkServerPermission("USERS_UPDATE")) ||
    (await checkServerPermission("USERS_CREATE")) ||
    (await checkServerPermission("LIAISON_MANAGE"));
  if (!allowed) return fail("You cannot manage user access.");
  const { data, error } = await supabaseAdmin.from("liaison_projects").select("id, code, name").eq("is_deleted", false).order("name");
  if (error) return fail(error.message);
  return ok(data || []);
}

/* ------------------------------------------------------------------ */
/* Project overview: one page joining its sub-projects, cases, tasks   */
/* ------------------------------------------------------------------ */

export interface ProjectDetail {
  project: { id: string; code: string; name: string; location: string | null; company_name: string | null; developer: string | null; status: string; start_date: string | null; target_date: string | null; head_name: string | null };
  subProjects: { id: string; name: string; status: string; target_date: string | null; open_tasks: number }[];
  cases: CaseRow[];
  tasks: TaskListRow[];
  can_add_task: boolean;
  can_add_case: boolean;
}

export async function getLiaisonProject(id: string): Promise<Result<ProjectDetail>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!inScope(ctx, id)) return fail("This project was not found, or you cannot see it.");
  const { data: p, error } = await supabaseAdmin
    .from("liaison_projects")
    .select("id, code, name, location, company_name, developer, status, start_date, target_date, head:user_master!liaison_projects_project_head_id_fkey(full_name)")
    .eq("id", id)
    .eq("is_deleted", false)
    .maybeSingle();
  if (error) return fail(error.message);
  if (!p) return fail("This project was not found.");
  const [subs, cases, tasks] = await Promise.all([
    supabaseAdmin.from("liaison_sub_projects").select("id, name, status, target_date").eq("project_id", id).eq("is_deleted", false).order("name"),
    listLiaisonCases(),
    listLiaisonTasks({ project_id: id, status: "all" }),
  ]);
  const taskRows = tasks.success ? tasks.data : [];
  const head = p.head as { full_name?: string } | { full_name?: string }[] | null;
  return ok({
    project: {
      id: p.id,
      code: p.code,
      name: p.name,
      location: p.location,
      company_name: p.company_name,
      developer: p.developer,
      status: p.status,
      start_date: p.start_date,
      target_date: p.target_date,
      head_name: (Array.isArray(head) ? head[0]?.full_name : head?.full_name) || null,
    },
    subProjects: (subs.data || []).map((s) => ({ ...s, open_tasks: taskRows.filter((t) => t.sub_project_id === s.id && t.status !== "Done").length })),
    cases: (cases.success ? cases.data : []).filter((c) => c.project_id === id),
    tasks: taskRows,
    can_add_task: hasPerm(ctx, "LIAISON_TASK_CREATE"),
    can_add_case: hasPerm(ctx, "LIAISON_CASE_CREATE"),
  });
}

/* ------------------------------------------------------------------ */
/* Case registers: letters, documents, payments, visits                */
/* ------------------------------------------------------------------ */

export type RegisterKind = "letters" | "documents" | "payments" | "followups";

const REGISTER: Record<RegisterKind, { table: string; perm: LiaisonPermission; label: string; fields: string[]; required: string[] }> = {
  letters: {
    table: "liaison_letters",
    perm: "LIAISON_DOC_UPLOAD",
    label: "Letter",
    fields: ["stage_id", "direction", "ref_no", "letter_date", "subject", "party", "authority_id", "mode", "reply_due", "status", "file_link", "remarks"],
    required: ["direction", "letter_date", "subject"],
  },
  documents: {
    table: "liaison_case_documents",
    perm: "LIAISON_DOC_UPLOAD",
    label: "Document",
    fields: ["stage_id", "name", "status", "needed_by", "owner_id", "file_link", "remarks"],
    required: ["name"],
  },
  payments: {
    table: "liaison_payments",
    perm: "LIAISON_PAYMENT_RECORD",
    label: "Payment",
    fields: ["stage_id", "purpose", "payee", "amount", "status", "due_date", "paid_on", "mode", "reference_no", "receipt_no", "remarks"],
    required: ["purpose", "amount"],
  },
  followups: {
    table: "liaison_followups",
    perm: "LIAISON_FOLLOWUP",
    label: "Visit",
    fields: ["stage_id", "task_id", "kind", "held_on", "met_with", "contact_id", "outcome", "next_action", "next_date"],
    required: ["held_on", "outcome"],
  },
};

export interface CaseRegisters {
  letters: Record<string, unknown>[];
  documents: Record<string, unknown>[];
  payments: Record<string, unknown>[];
  followups: Record<string, unknown>[];
  can: Record<RegisterKind, boolean>;
  can_delete: boolean;
  /** False until the registers migration has been run. */
  ready: boolean;
}

async function caseInScope(ctx: LiaisonContext, caseId: string): Promise<boolean> {
  const { data } = await supabaseAdmin.from("liaison_cases").select("project_id").eq("id", caseId).eq("is_deleted", false).maybeSingle();
  return !!data && inScope(ctx, data.project_id as string);
}

export async function getCaseRegisters(caseId: string): Promise<Result<CaseRegisters>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!(await caseInScope(ctx, caseId))) return fail("This case was not found, or it is in a project you cannot see.");
  const q = (table: string, order: string) => supabaseAdmin.from(table).select("*").eq("case_id", caseId).eq("is_deleted", false).order(order, { ascending: false });
  const [letters, documents, payments, followups] = await Promise.all([
    q("liaison_letters", "letter_date"),
    q("liaison_case_documents", "created_at"),
    q("liaison_payments", "created_at"),
    q("liaison_followups", "held_on"),
  ]);
  const missing = [letters, documents, payments, followups].some((r) => r.error && /does not exist|schema cache/i.test(r.error.message));
  const all = [letters, documents, payments, followups].flatMap((r) => (r.data || []) as Record<string, unknown>[]);
  const ids = Array.from(new Set(all.flatMap((r) => [r.created_by, r.owner_id]).filter(Boolean))) as string[];
  const { data: people } = ids.length ? await supabaseAdmin.from("user_master").select("id, full_name").in("id", ids) : { data: [] as { id: string; full_name: string }[] };
  const nameOf = new Map((people || []).map((u) => [u.id as string, u.full_name as string]));
  const flat = (rows: unknown[] | null) =>
    ((rows || []) as Record<string, unknown>[]).map((r) => ({
      ...r,
      creator_name: nameOf.get(r.created_by as string) || null,
      owner_name: r.owner_id ? nameOf.get(r.owner_id as string) || null : null,
    }));
  return ok({
    letters: flat(letters.data),
    documents: flat(documents.data),
    payments: flat(payments.data),
    followups: flat(followups.data),
    can: {
      letters: hasPerm(ctx, "LIAISON_DOC_UPLOAD"),
      documents: hasPerm(ctx, "LIAISON_DOC_UPLOAD"),
      payments: hasPerm(ctx, "LIAISON_PAYMENT_RECORD"),
      followups: hasPerm(ctx, "LIAISON_FOLLOWUP"),
    },
    can_delete: hasPerm(ctx, "LIAISON_DELETE"),
    ready: !missing,
  });
}

export async function saveCaseRegisterEntry(kind: RegisterKind, caseId: string, input: Record<string, unknown>, id?: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const def = REGISTER[kind];
  if (!def) return fail("Unknown register.");
  if (!hasPerm(ctx, def.perm)) return fail(`You cannot add or change ${def.label.toLowerCase()}s.`);
  if (!(await caseInScope(ctx, caseId))) return fail("This case was not found, or it is in a project you cannot see.");

  const row: Record<string, unknown> = {};
  for (const f of def.fields) {
    if (!(f in input)) continue;
    const v = input[f];
    row[f] = v === "" || v === undefined ? null : typeof v === "string" ? v.trim() : v;
  }
  const missing = def.required.filter((f) => row[f] === null || row[f] === undefined || row[f] === "");
  if (!id && missing.length) return fail(`Fill in ${missing.map((m) => m.replace(/_/g, " ")).join(", ")}.`);
  if ("amount" in row && row.amount !== null) {
    const n = Number(String(row.amount).replace(/[₹,\s]/g, ""));
    if (!Number.isFinite(n) || n < 0) return fail("Enter the amount in rupees, for example 25000.");
    row.amount = n;
  }
  if (kind === "payments" && row.status === "Paid" && !row.paid_on) return fail("Add the date it was paid.");
  if (row.stage_id) {
    const { data: st } = await supabaseAdmin.from("liaison_case_stages").select("case_id").eq("id", row.stage_id as string).maybeSingle();
    if (!st || st.case_id !== caseId) return fail("That stage is not on this case.");
  }

  if (id) {
    const { error } = await supabaseAdmin.from(def.table).update({ ...row, updated_at: new Date().toISOString() }).eq("id", id).eq("case_id", caseId);
    if (error) return fail(error.message);
    revalidatePath(`/liaison/cases/${caseId}`);
    return ok({ id });
  }
  const { data, error } = await supabaseAdmin.from(def.table).insert({ ...row, case_id: caseId, created_by: ctx.userId }).select("id").single();
  if (error) return fail(/does not exist|schema cache/i.test(error.message) ? "Registers are not set up yet. Run the registers database script first." : error.message);
  revalidatePath(`/liaison/cases/${caseId}`);
  return ok({ id: data.id as string });
}

export async function deleteCaseRegisterEntry(kind: RegisterKind, caseId: string, id: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const def = REGISTER[kind];
  if (!def) return fail("Unknown register.");
  if (!(await caseInScope(ctx, caseId))) return fail("This case was not found, or it is in a project you cannot see.");
  const { data: cur } = await supabaseAdmin.from(def.table).select("created_by").eq("id", id).eq("case_id", caseId).maybeSingle();
  if (!cur) return fail("This entry was not found.");
  if (!hasPerm(ctx, "LIAISON_DELETE") && cur.created_by !== ctx.userId) return fail("Only the person who added it, or a manager, can remove this.");
  const { error } = await supabaseAdmin.from(def.table).update({ is_deleted: true, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return fail(error.message);
  revalidatePath(`/liaison/cases/${caseId}`);
  return ok({ id });
}
