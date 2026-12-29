"use server";

/**
 * Liaison Tracker: Daily Work Tracker, Sub-tasks, Global Status & Priority Masters,
 * Approval Workflows, Approval-Gated Due Date Extensions, Extended Settings &
 * Start-to-Due User Performance Scorecard.
 *
 * Strictly scoped to LIAISON (zero shared tables/code/scope with TASK_WORKFLOW).
 * Existing Milestones & Timeline stay completely untouched; Daily Tracker links to them by ID.
 */

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getSessionUser } from "@/lib/permissions/authorize";
import { getModuleRole, isSuperAdmin } from "@/lib/permissions/module-access";
import { getModuleScopedUsers } from "@/lib/permissions/module-users";
import { canLiaison, type LiaisonPermission } from "@/lib/permissions/modules/liaison";
import { addDaysYYYYMMDD, formatTenantDate, todayIST } from "@/lib/utils/date-utils";
import { computeDateExtensionPayload } from "@/lib/utils/date-extension";
import { snapshotMilestoneVersion } from "@/lib/liaison/milestone-versions";
import {
  DEFAULT_EXTENDED_SETTINGS,
  TASK_TYPES,
  computeDateSla,
  computeWorkloadBand,
  diffCalendarDays,
  type LiaisonActivityCategory,
  type LiaisonApprovalRequest,
  type LiaisonApprovalWorkflow,
  type LiaisonDailyWorkRow,
  type LiaisonExtendedSettings,
  type LiaisonSubtaskRow,
  type LiaisonTaskPriorityMaster,
  type LiaisonTaskStatusMaster,
  type MasterColorKey,
  type StatusCategory,
  type UserPerformanceRow,
  type WorkflowApproverType,
  type WorkflowTriggerType,
} from "@/lib/liaison/constants";
import {
  cascadeStageSchedules,
  evaluateMilestoneBoundary,
  resolveLiaisonExtensionGovernance,
  type ExtensionGovernanceResolution,
} from "@/lib/liaison/schedule-rules";
import {
  syncLiaisonStageScheduleFromTaskExtension,
  syncLiaisonStageStatusFromTask,
} from "@/lib/liaison/stage-sync";
import { isClosedCaseStatus } from "@/lib/liaison/constants";
import { stepsForTier } from "@/lib/liaison/approval-levels";
import { addL2Step, assignStepApprovers, L2_STEP, type ApprovalStep } from "@/lib/liaison/approval-chain";
import { coversLiaisonProject, liaisonProjectIds } from "@/lib/liaison/project-scope";
import { taskStatusChangeBlocker } from "@/lib/liaison/status-guard";
import { loadTaskOrigins } from "@/lib/liaison/work-origin";
import { formatSessionNotes, parseSessionNotes, renameSessionCategory } from "@/lib/liaison/session-notes";
import { getActivityExtras, getLiaisonActivityCategories, getLiaisonMasterStatuses, NO_ACTIVITY_EXTRA, type ActivityExtra } from "@/lib/liaison/masters";
import { loadParents } from "@/lib/liaison/parents";

type Result<T = undefined> = { success: true; data: T } | { success: false; error: string };
const ok = <T,>(data: T): Result<T> => ({ success: true, data });
const fail = (error: string): Result<never> => ({ success: false, error });

const EXT_SETTINGS_KEY = { module_key: "liaison", key: "extended_config" } as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Whose daily log an update on a task goes into: the person doing it when they own or co-own
 * the task, otherwise the task's owner (a manager updating someone else's task).
 */
/** A daily log sent for sign-off (Pending) or signed off (Approved) is frozen for its owner. */
function isSignOffLocked(status: unknown): boolean {
  return status === "Pending" || status === "Approved";
}

function loggerFor(userId: string, task: { owner_id?: unknown; co_owner_ids?: unknown }): string {
  const co = Array.isArray(task.co_owner_ids) ? (task.co_owner_ids as string[]).map(String) : [];
  if (String(task.owner_id || "") === userId || co.includes(userId)) return userId;
  return String(task.owner_id || userId);
}

const DAILY_PERMS: LiaisonPermission[] = [
  "LIAISON_VIEW",
  "LIAISON_APPROVALS_VIEW",
  "LIAISON_DAILY_TRACKER_VIEW",
  "LIAISON_DAILY_TRACKER_CREATE",
  "LIAISON_DAILY_TRACKER_EDIT",
  "LIAISON_DAILY_TRACKER_DELETE",
  "LIAISON_DAILY_TRACKER_APPROVE",
  "LIAISON_EXTENSION_APPROVE",
  "LIAISON_PERFORMANCE_VIEW",
  "LIAISON_TASK_CREATE",
  "LIAISON_TASK_EDIT",
  "LIAISON_TASK_APPROVE",
  "LIAISON_TASK_DELETE",
  "LIAISON_CASE_EDIT",
  "LIAISON_CASE_DELETE",
  "LIAISON_STAGE_UPDATE",
  "LIAISON_APPROVE",
  "LIAISON_SETTINGS_EDIT",
  "LIAISON_MASTERS_VIEW",
  "LIAISON_MASTERS_CREATE",
  "LIAISON_MASTERS",
  "LIAISON_MASTERS_DELETE",
  "LIAISON_MANAGE",
];

interface DailyCtx {
  userId: string;
  name: string;
  email: string;
  roleName: string;
  permissions: LiaisonPermission[];
  projectIds: string[] | null;
}

async function loadDailyCtx(): Promise<DailyCtx | null> {
  const user = await getSessionUser();
  if (!user) return null;

  const [role, superAdmin, profile] = await Promise.all([
    getModuleRole(user.id, "LIAISON"),
    isSuperAdmin(user.id),
    supabaseAdmin.from("user_master").select("full_name, email").eq("id", user.id).maybeSingle(),
  ]);
  if (!role && !superAdmin) return null;
  if (role?.scope?.type === "none") return null;

  const granted: LiaisonPermission[] = [];
  for (const p of DAILY_PERMS) {
    if (await canLiaison(user.id, p)) granted.push(p);
  }
  if (!granted.includes("LIAISON_VIEW")) return null;

  const projectIds = superAdmin ? null : liaisonProjectIds(role?.scope);

  return {
    userId: user.id,
    name: (profile.data?.full_name as string) || user.email,
    email: (profile.data?.email as string) || user.email,
    roleName: role?.role_name || (superAdmin ? "Super admin" : "Liaison viewer"),
    permissions: granted,
    projectIds,
  };
}

function hasPerm(ctx: DailyCtx, p: LiaisonPermission): boolean {
  return ctx.permissions.includes(p) || ctx.permissions.includes("LIAISON_MANAGE");
}

function inScope(ctx: DailyCtx, projectId: string | null | undefined): boolean {
  if (!projectId) return false;
  return ctx.projectIds === null || ctx.projectIds.includes(String(projectId));
}

async function notifyDaily(
  userIds: (string | null | undefined)[],
  actorId: string,
  title: string,
  message: string,
  link: string,
  eventCode: string
) {
  const to = Array.from(new Set(userIds.filter((u): u is string => !!u && u !== actorId)));
  if (!to.length) return;
  try {
    const [{ dispatchNotification }, { data: s }] = await Promise.all([
      import("@/lib/actions/notifications"),
      supabaseAdmin.from("liaison_settings").select("email_alerts").eq("id", 1).maybeSingle(),
    ]);
    const emailAlerts = Boolean(s?.email_alerts);
    await Promise.all(
      to.map((u) => dispatchNotification(u, title, message, link, "LIAISON", eventCode, { _disableEmail: !emailAlerts }))
    );
  } catch (e) {
    console.warn("[liaison-daily] notification not sent:", e);
  }
}

/** "a,b" → ["a","b"]: list filters arrive as a comma list in the URL (21 Dec 2026). */
function splitList(v?: string | null): string[] {
  return v ? v.split(",").map((x) => x.trim()).filter(Boolean) : [];
}

export async function readExtendedSettingsRaw(): Promise<LiaisonExtendedSettings> {
  const { data } = await supabaseAdmin
    .from("core_module_settings")
    .select("value_json")
    .eq("module_key", EXT_SETTINGS_KEY.module_key)
    .eq("key", EXT_SETTINGS_KEY.key)
    .maybeSingle();
  const raw = (data?.value_json || {}) as Partial<LiaisonExtendedSettings>;
  const selfMax = Math.max(0, Math.min(30, Number(raw.self_extend_max_days ?? DEFAULT_EXTENDED_SETTINGS.self_extend_max_days)));
  const mgrMax = Math.max(selfMax + 1, Math.min(90, Number(raw.manager_extend_max_days ?? DEFAULT_EXTENDED_SETTINGS.manager_extend_max_days)));
  return {
    require_extension_approval: raw.require_extension_approval ?? DEFAULT_EXTENDED_SETTINGS.require_extension_approval,
    self_extend_max_days: selfMax,
    manager_extend_max_days: mgrMax,
    follow_custom_workflow: raw.follow_custom_workflow ?? DEFAULT_EXTENDED_SETTINGS.follow_custom_workflow,
    follow_custom_workflow_for_all_days: raw.follow_custom_workflow_for_all_days ?? DEFAULT_EXTENDED_SETTINGS.follow_custom_workflow_for_all_days,
    require_daily_signoff: raw.require_daily_signoff ?? DEFAULT_EXTENDED_SETTINGS.require_daily_signoff,
    user_capacity: Math.max(1, Math.min(25, Number(raw.user_capacity || DEFAULT_EXTENDED_SETTINGS.user_capacity))),
    exclude_off_days_from_sla: raw.exclude_off_days_from_sla ?? DEFAULT_EXTENDED_SETTINGS.exclude_off_days_from_sla,
    lock_baseline_dates: raw.lock_baseline_dates ?? DEFAULT_EXTENDED_SETTINGS.lock_baseline_dates,
    daily_reminder: raw.daily_reminder ?? DEFAULT_EXTENDED_SETTINGS.daily_reminder,
    daily_cutoff: String(raw.daily_cutoff || DEFAULT_EXTENDED_SETTINGS.daily_cutoff),
    sla_breach_alerts: raw.sla_breach_alerts ?? DEFAULT_EXTENDED_SETTINGS.sla_breach_alerts,
  };
}

export async function getLiaisonExtendedSettings(): Promise<Result<LiaisonExtendedSettings>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  return ok(await readExtendedSettingsRaw());
}

export async function saveLiaisonExtendedSettings(
  patch: Partial<LiaisonExtendedSettings>
): Promise<Result<LiaisonExtendedSettings>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_SETTINGS_EDIT")) return fail("Your role cannot change settings.");

  const cur = await readExtendedSettingsRaw();
  const nextSelf =
    patch.self_extend_max_days !== undefined
      ? Math.max(0, Math.min(30, Math.round(Number(patch.self_extend_max_days) || 0)))
      : cur.self_extend_max_days;
  const nextMgr =
    patch.manager_extend_max_days !== undefined
      ? Math.max(nextSelf + 1, Math.min(90, Math.round(Number(patch.manager_extend_max_days) || nextSelf + 1)))
      : Math.max(nextSelf + 1, cur.manager_extend_max_days);

  const next: LiaisonExtendedSettings = {
    require_extension_approval:
      patch.require_extension_approval !== undefined ? Boolean(patch.require_extension_approval) : cur.require_extension_approval,
    self_extend_max_days: nextSelf,
    manager_extend_max_days: nextMgr,
    follow_custom_workflow:
      patch.follow_custom_workflow !== undefined ? Boolean(patch.follow_custom_workflow) : cur.follow_custom_workflow,
    follow_custom_workflow_for_all_days:
      patch.follow_custom_workflow_for_all_days !== undefined
        ? Boolean(patch.follow_custom_workflow_for_all_days)
        : cur.follow_custom_workflow_for_all_days,
    require_daily_signoff:
      patch.require_daily_signoff !== undefined ? Boolean(patch.require_daily_signoff) : cur.require_daily_signoff,
    user_capacity:
      patch.user_capacity !== undefined ? Math.max(1, Math.min(25, Math.round(Number(patch.user_capacity) || 4))) : cur.user_capacity,
    exclude_off_days_from_sla:
      patch.exclude_off_days_from_sla !== undefined ? Boolean(patch.exclude_off_days_from_sla) : cur.exclude_off_days_from_sla,
    lock_baseline_dates:
      patch.lock_baseline_dates !== undefined ? Boolean(patch.lock_baseline_dates) : cur.lock_baseline_dates,
    daily_reminder: patch.daily_reminder !== undefined ? Boolean(patch.daily_reminder) : cur.daily_reminder,
    daily_cutoff: patch.daily_cutoff ? String(patch.daily_cutoff).slice(0, 5) : cur.daily_cutoff,
    sla_breach_alerts: patch.sla_breach_alerts !== undefined ? Boolean(patch.sla_breach_alerts) : cur.sla_breach_alerts,
  };

  const { error } = await supabaseAdmin
    .from("core_module_settings")
    .upsert(
      { ...EXT_SETTINGS_KEY, value_json: next, updated_by: ctx.userId, updated_at: new Date().toISOString() },
      { onConflict: "module_key,key" }
    );
  if (error) return fail(error.message);

  revalidatePath("/liaison/settings");
  revalidatePath("/liaison/performance");
  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/milestones");
  return ok(next);
}

/* ------------------------------------------------------------------ */
/* Global Status & Priority Masters                                    */
/* ------------------------------------------------------------------ */

export async function listLiaisonStatusMaster(): Promise<Result<LiaisonTaskStatusMaster[]>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data, error } = await supabaseAdmin
    .from("liaison_task_statuses")
    .select("*")
    .eq("is_deleted", false)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) return fail(error.message);
  return ok((data || []) as LiaisonTaskStatusMaster[]);
}

export async function saveLiaisonStatusMaster(
  input: {
    name: string;
    code?: string;
    category: StatusCategory;
    color: MasterColorKey;
    sort_order?: number;
    is_default?: boolean;
    is_active?: boolean;
  },
  id?: string
): Promise<Result<{ id: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, id ? "LIAISON_MASTERS" : "LIAISON_MASTERS_CREATE")) {
    return fail("Your role cannot change masters.");
  }

  const name = String(input.name || "").trim();
  if (!name) return fail("Add a status name.");
  const code = String(input.code || name)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!code) return fail("Add a valid status code.");

  const validCats: StatusCategory[] = ["Open", "In progress", "Waiting", "On hold", "Done", "Dropped"];
  const validColors: MasterColorKey[] = ["slate", "sky", "amber", "indigo", "rose", "emerald"];
  if (!validCats.includes(input.category)) return fail("Choose a valid category.");
  if (!validColors.includes(input.color)) return fail("Choose a valid color.");

  if (input.is_default) {
    await supabaseAdmin.from("liaison_task_statuses").update({ is_default: false }).eq("is_deleted", false);
  }

  const row = {
    name,
    code,
    category: input.category,
    color: input.color,
    sort_order: Math.max(1, Number(input.sort_order || 1)),
    is_default: Boolean(input.is_default),
    is_active: input.is_active !== false,
    updated_at: new Date().toISOString(),
  };

  if (id) {
    const { data: existing } = await supabaseAdmin
      .from("liaison_task_statuses")
      .select("name")
      .eq("id", id)
      .eq("is_deleted", false)
      .maybeSingle();
    const { error } = await supabaseAdmin.from("liaison_task_statuses").update(row).eq("id", id).eq("is_deleted", false);
    if (error) return fail(error.code === "23505" ? "Status name or code already exists." : error.message);
    if (existing && existing.name !== name) {
      await Promise.all([
        supabaseAdmin.from("liaison_tasks").update({ status: name }).eq("status_id", id),
        supabaseAdmin.from("liaison_daily_work_logs").update({ status: name }).eq("status_id", id),
        // Milestones, stages and activities keep the status by name, so they follow a rename too.
        supabaseAdmin.from("liaison_daily_work_logs").update({ status: name }).eq("status", String(existing.name)),
        supabaseAdmin.from("liaison_cases").update({ status: name }).eq("status", String(existing.name)),
        supabaseAdmin.from("liaison_case_stages").update({ status: name }).eq("status", String(existing.name)),
      ]);
    }
    revalidatePath("/liaison");
    return ok({ id });
  }

  const { data, error } = await supabaseAdmin
    .from("liaison_task_statuses")
    .insert({ ...row, created_by: ctx.userId })
    .select("id")
    .single();
  if (error) return fail(error.code === "23505" ? "Status name or code already exists." : error.message);
  revalidatePath("/liaison");
  return ok({ id: data.id });
}

export async function archiveLiaisonStatusMaster(id: string): Promise<Result<{ id: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_MASTERS_DELETE")) return fail("Your role cannot archive masters.");
  const { data: row } = await supabaseAdmin
    .from("liaison_task_statuses")
    .select("is_default")
    .eq("id", id)
    .maybeSingle();
  if (row?.is_default) return fail("Mark another status as default before archiving this one.");
  const { count } = await supabaseAdmin
    .from("liaison_tasks")
    .select("id", { count: "exact", head: true })
    .eq("status_id", id)
    .eq("is_deleted", false);
  if ((count || 0) > 0) return fail(`This status is used by ${count} active task(s).`);

  const { error } = await supabaseAdmin
    .from("liaison_task_statuses")
    .update({ is_deleted: true, is_active: false, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return fail(error.message);
  revalidatePath("/liaison");
  return ok({ id });
}

export async function listLiaisonPriorityMaster(): Promise<Result<LiaisonTaskPriorityMaster[]>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data, error } = await supabaseAdmin
    .from("liaison_task_priorities")
    .select("*")
    .eq("is_deleted", false)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) return fail(error.message);
  return ok((data || []) as LiaisonTaskPriorityMaster[]);
}

export async function saveLiaisonPriorityMaster(
  input: {
    name: string;
    code?: string;
    color: MasterColorKey;
    default_sla_days: number;
    sort_order?: number;
    is_default?: boolean;
    is_active?: boolean;
  },
  id?: string
): Promise<Result<{ id: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, id ? "LIAISON_MASTERS" : "LIAISON_MASTERS_CREATE")) {
    return fail("Your role cannot change masters.");
  }

  const name = String(input.name || "").trim();
  if (!name) return fail("Add a priority name.");
  const code = String(input.code || name)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const slaDays = Math.max(1, Math.min(365, Math.round(Number(input.default_sla_days || 5))));
  const validColors: MasterColorKey[] = ["slate", "sky", "amber", "indigo", "rose", "emerald"];
  if (!validColors.includes(input.color)) return fail("Choose a valid color.");

  if (input.is_default) {
    await supabaseAdmin.from("liaison_task_priorities").update({ is_default: false }).eq("is_deleted", false);
  }

  const row = {
    name,
    code,
    color: input.color,
    default_sla_days: slaDays,
    sort_order: Math.max(1, Number(input.sort_order || 1)),
    is_default: Boolean(input.is_default),
    is_active: input.is_active !== false,
    updated_at: new Date().toISOString(),
  };

  if (id) {
    const { data: existing } = await supabaseAdmin
      .from("liaison_task_priorities")
      .select("name")
      .eq("id", id)
      .eq("is_deleted", false)
      .maybeSingle();
    const { error } = await supabaseAdmin.from("liaison_task_priorities").update(row).eq("id", id).eq("is_deleted", false);
    if (error) return fail(error.code === "23505" ? "Priority name or code already exists." : error.message);
    if (existing && existing.name !== name) {
      await Promise.all([
        supabaseAdmin.from("liaison_tasks").update({ priority: name }).eq("priority_id", id),
        supabaseAdmin.from("liaison_daily_work_logs").update({ priority: name }).eq("priority_id", id),
      ]);
    }
    revalidatePath("/liaison");
    return ok({ id });
  }

  const { data, error } = await supabaseAdmin
    .from("liaison_task_priorities")
    .insert({ ...row, created_by: ctx.userId })
    .select("id")
    .single();
  if (error) return fail(error.code === "23505" ? "Priority name or code already exists." : error.message);
  revalidatePath("/liaison");
  return ok({ id: data.id });
}

export async function archiveLiaisonPriorityMaster(id: string): Promise<Result<{ id: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_MASTERS_DELETE")) return fail("Your role cannot archive masters.");
  const { data: row } = await supabaseAdmin
    .from("liaison_task_priorities")
    .select("is_default")
    .eq("id", id)
    .maybeSingle();
  if (row?.is_default) return fail("Mark another priority as default before archiving this one.");
  const { count } = await supabaseAdmin
    .from("liaison_tasks")
    .select("id", { count: "exact", head: true })
    .eq("priority_id", id)
    .eq("is_deleted", false);
  if ((count || 0) > 0) return fail(`This priority is used by ${count} active task(s).`);

  const { error } = await supabaseAdmin
    .from("liaison_task_priorities")
    .update({ is_deleted: true, is_active: false, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return fail(error.message);
  revalidatePath("/liaison");
  return ok({ id });
}

/** Activity categories master (29 Dec 2026). `ready` is false until its database script has been run. */
export async function listLiaisonActivityCategories(): Promise<Result<{ ready: boolean; rows: LiaisonActivityCategory[] }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  return ok(await getLiaisonActivityCategories());
}

export async function saveLiaisonActivityCategory(
  input: { name: string; sort_order?: number; is_active?: boolean },
  id?: string
): Promise<Result<{ id: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, id ? "LIAISON_MASTERS" : "LIAISON_MASTERS_CREATE")) return fail("Your role cannot change masters.");

  const name = String(input.name || "").trim().replace(/\s+/g, " ");
  if (!name) return fail("Add a category name.");
  if (name.length > 60) return fail("Keep the category name within 60 letters.");
  if (/[[\]|]/.test(name)) return fail("A category name can't contain [, ] or |.");
  const row = {
    name,
    sort_order: Math.max(1, Math.round(Number(input.sort_order) || 1)),
    is_active: input.is_active !== false,
    updated_at: new Date().toISOString(),
  };
  const taken = (code?: string, message?: string) => (code === "23505" ? "This category already exists." : message || "The category was not saved.");

  if (!id) {
    const { data, error } = await supabaseAdmin.from("liaison_activity_categories").insert({ ...row, created_by: ctx.userId }).select("id").single();
    if (error) return fail(taken(error.code, error.message));
    revalidatePath("/liaison/masters");
    return ok({ id: String(data.id) });
  }

  const { data: cur } = await supabaseAdmin
    .from("liaison_activity_categories")
    .select("name, is_protected")
    .eq("id", id)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!cur) return fail("This category was not found.");
  if (cur.is_protected && (name !== cur.name || !row.is_active)) {
    return fail(`${cur.name} can't be renamed or turned off, because the "On leave" tick boxes use it.`);
  }
  const { error } = await supabaseAdmin.from("liaison_activity_categories").update(row).eq("id", id);
  if (error) return fail(taken(error.code, error.message));

  // Activities keep their category by name, so saved ones follow a rename.
  if (name !== cur.name) {
    const from = String(cur.name);
    const like = `%${from.replace(/[\\%_]/g, (c) => `\\${c}`)}]%`;
    await supabaseAdmin.from("liaison_daily_work_logs").update({ activity_type: name }).eq("activity_type", from);
    for (let round = 0; round < 50; round++) {
      const { data: rows } = await supabaseAdmin.from("liaison_daily_work_logs").select("id, notes").ilike("notes", like).limit(500);
      const changed = (rows || []).map((r) => ({ id: r.id, before: r.notes, notes: renameSessionCategory(r.notes, from, name) })).filter((r) => r.notes !== r.before);
      if (!changed.length) break;
      for (let i = 0; i < changed.length; i += 20) {
        await Promise.all(changed.slice(i, i + 20).map((r) => supabaseAdmin.from("liaison_daily_work_logs").update({ notes: r.notes }).eq("id", r.id)));
      }
      if (from.toLowerCase() === name.toLowerCase()) break;
    }
  }
  revalidatePath("/liaison", "layout");
  return ok({ id });
}

export async function archiveLiaisonActivityCategory(id: string): Promise<Result<{ id: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_MASTERS_DELETE")) return fail("Your role cannot archive masters.");
  const { data: cur } = await supabaseAdmin.from("liaison_activity_categories").select("name, is_protected").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!cur) return fail("This category was not found.");
  if (cur.is_protected) return fail(`${cur.name} can't be archived, because the "On leave" tick boxes use it.`);
  const { error } = await supabaseAdmin
    .from("liaison_activity_categories")
    .update({ is_deleted: true, is_active: false, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return fail(error.message);
  revalidatePath("/liaison/masters");
  return ok({ id });
}

/* ------------------------------------------------------------------ */
/* Approval Workflows                                                  */
/* ------------------------------------------------------------------ */

export async function listLiaisonWorkflows(): Promise<Result<LiaisonApprovalWorkflow[]>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");

  const { data: wfs, error } = await supabaseAdmin
    .from("liaison_approval_workflows")
    .select("*, project:liaison_projects(name)")
    .eq("is_deleted", false)
    .order("created_at", { ascending: true });
  if (error) return fail(error.message);

  const ids = (wfs || []).map((w) => String(w.id));
  const { data: steps } = ids.length
    ? await supabaseAdmin
        .from("liaison_approval_workflow_steps")
        .select("*, specific_user:user_master(full_name)")
        .in("workflow_id", ids)
        .order("seq", { ascending: true })
    : { data: [] as Record<string, unknown>[] };

  const stepMap = new Map<string, LiaisonApprovalWorkflow["steps"]>();
  for (const s of (steps || []) as Record<string, unknown>[]) {
    const wid = String(s.workflow_id);
    const list = stepMap.get(wid) || [];
    const su = Array.isArray(s.specific_user) ? s.specific_user[0] : s.specific_user;
    list.push({
      id: String(s.id),
      seq: Number(s.seq),
      approver_type: s.approver_type as WorkflowApproverType,
      specific_user_id: s.specific_user_id ? String(s.specific_user_id) : null,
      specific_user_name: (su as { full_name?: string } | null)?.full_name || null,
      step_label: String(s.step_label),
    });
    stepMap.set(wid, list);
  }

  return ok(
    (wfs || [])
      .filter((w) => !w.project_id || inScope(ctx, String(w.project_id)))
      .map((w) => {
        const proj = Array.isArray(w.project) ? w.project[0] : w.project;
        return {
          id: String(w.id),
          name: String(w.name),
          trigger_type: w.trigger_type as WorkflowTriggerType,
          project_id: w.project_id ? String(w.project_id) : null,
          project_name: (proj as { name?: string } | null)?.name || null,
          is_active: Boolean(w.is_active),
          steps: stepMap.get(String(w.id)) || [],
        };
      })
  );
}

/** A workflow made for one project belongs to the people of that project; one for all projects is shared. */
async function workflowInScope(ctx: DailyCtx, id: string): Promise<boolean> {
  if (ctx.projectIds === null) return true;
  const { data } = await supabaseAdmin.from("liaison_approval_workflows").select("project_id").eq("id", id).maybeSingle();
  return !!data && (!data.project_id || inScope(ctx, String(data.project_id)));
}

export async function saveLiaisonWorkflow(
  input: {
    name: string;
    trigger_type: WorkflowTriggerType;
    project_id?: string | null;
    steps: { approver_type: WorkflowApproverType; specific_user_id?: string | null; step_label?: string }[];
  },
  id?: string
): Promise<Result<{ id: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_SETTINGS_EDIT")) return fail("Your role cannot change approval workflows.");

  const name = String(input.name || "").trim();
  if (!name) return fail("Add a workflow name.");
  if (!["DUE_DATE_EXTENSION", "TASK_COMPLETION", "DAILY_SIGNOFF"].includes(input.trigger_type)) {
    return fail("Choose a workflow trigger.");
  }
  if (!input.steps?.length) return fail("Add at least one approval step.");

  const projectId = input.project_id && UUID_RE.test(input.project_id) ? input.project_id : null;
  if (projectId && !inScope(ctx, projectId)) return fail("Invalid project scope.");
  if (id && !(await workflowInScope(ctx, id))) return fail("This workflow was not found.");

  // Enforce strict LIAISON user scope on specific_user_id approvers
  const specificIds = input.steps
    .filter((s) => s.approver_type === "SPECIFIC_USER" && s.specific_user_id)
    .map((s) => String(s.specific_user_id));
  if (specificIds.length) {
    const allowed = new Set(
      (await getModuleScopedUsers("LIAISON", { includeSuperAdmins: true, entityScope: projectId ? { projectId } : undefined })).map((u) => u.id)
    );
    if (specificIds.some((uid) => !allowed.has(uid))) {
      return fail("Specific approver must have active Liaison access for this project.");
    }
  }

  let workflowId = id;
  if (workflowId) {
    const { error } = await supabaseAdmin
      .from("liaison_approval_workflows")
      .update({ name, trigger_type: input.trigger_type, project_id: projectId, updated_at: new Date().toISOString() })
      .eq("id", workflowId)
      .eq("is_deleted", false);
    if (error) return fail(error.message);
    await supabaseAdmin.from("liaison_approval_workflow_steps").delete().eq("workflow_id", workflowId);
  } else {
    const { data, error } = await supabaseAdmin
      .from("liaison_approval_workflows")
      .insert({ name, trigger_type: input.trigger_type, project_id: projectId, created_by: ctx.userId })
      .select("id")
      .single();
    if (error) return fail(error.message);
    workflowId = data.id;
  }

  const labelFallback: Record<WorkflowApproverType, string> = {
    LIAISON_MANAGER: "Liaison manager",
    PROJECT_HEAD: "Project head",
    LIAISON_MANAGEMENT: "Management",
    SPECIFIC_USER: "Named approver",
  };
  const stepRows = input.steps.map((s, idx) => ({
    workflow_id: workflowId!,
    seq: idx + 1,
    approver_type: s.approver_type,
    specific_user_id: s.approver_type === "SPECIFIC_USER" && s.specific_user_id ? s.specific_user_id : null,
    step_label: (s.step_label || "").trim() || `L${idx + 1} · ${labelFallback[s.approver_type]}`,
  }));
  const { error: stepErr } = await supabaseAdmin.from("liaison_approval_workflow_steps").insert(stepRows);
  if (stepErr) return fail(stepErr.message);

  revalidatePath("/liaison/settings");
  return ok({ id: workflowId! });
}

export async function archiveLiaisonWorkflow(id: string): Promise<Result<{ id: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_SETTINGS_EDIT")) return fail("Your role cannot remove workflows.");
  if (!(await workflowInScope(ctx, id))) return fail("This workflow was not found.");
  const { error } = await supabaseAdmin
    .from("liaison_approval_workflows")
    .update({ is_deleted: true, is_active: false, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return fail(error.message);
  revalidatePath("/liaison/settings");
  return ok({ id });
}

const L1_STEP: ApprovalStep = { seq: 1, approver_type: "LIAISON_MANAGER", specific_user_id: null, step_label: "L1 · Liaison manager" };

async function readWorkflowSteps(workflowId: string): Promise<ApprovalStep[]> {
  const { data } = await supabaseAdmin
    .from("liaison_approval_workflow_steps")
    .select("*")
    .eq("workflow_id", workflowId)
    .order("seq", { ascending: true });
  return (data || []).map((s) => ({
    seq: Number(s.seq),
    approver_type: s.approver_type as WorkflowApproverType,
    specific_user_id: s.specific_user_id ? String(s.specific_user_id) : null,
    step_label: String(s.step_label),
  }));
}

/** Resolves active workflow, extension day-tier governance, and approver steps cleanly. */
export async function resolveWorkflowAndSteps(
  trigger: WorkflowTriggerType,
  projectId: string | null,
  opts?: { deltaDays?: number; settings?: LiaisonExtendedSettings }
): Promise<{
  workflowId: string | null;
  steps: ApprovalStep[];
  autoApproved: boolean;
  governance?: ExtensionGovernanceResolution;
}> {
  const { data: candidates } = await supabaseAdmin
    .from("liaison_approval_workflows")
    .select("*")
    .eq("trigger_type", trigger)
    .eq("is_deleted", false)
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  const exact = projectId ? (candidates || []).find((w) => w.project_id === projectId) : null;
  const fallback = (candidates || []).find((w) => !w.project_id);
  const wf = exact || fallback || null;

  if (trigger === "DUE_DATE_EXTENSION") {
    const extSettings = opts?.settings || (await readExtendedSettingsRaw());
    const deltaDays = Math.max(0, Number(opts?.deltaDays ?? extSettings.self_extend_max_days + 1));
    const gov = resolveLiaisonExtensionGovernance(deltaDays, extSettings, Boolean(wf));

    if (!gov.requiresWorkflow) {
      return { workflowId: null, steps: [], autoApproved: true, governance: gov };
    }

    // Day limits: up to the manager limit needs L1 only; above it needs L1 and then L2.
    const custom = wf && gov.useCustomWorkflow ? stepsForTier(await readWorkflowSteps(String(wf.id)), gov.tier) : [];
    return {
      workflowId: custom.length ? String(wf!.id) : null,
      steps: custom.length ? custom : gov.tier === "MANAGEMENT" ? [L1_STEP, L2_STEP] : [L1_STEP],
      autoApproved: false,
      governance: gov,
    };
  }

  const steps = wf ? await readWorkflowSteps(String(wf.id)) : [];
  return { workflowId: wf ? String(wf.id) : null, steps: steps.length ? steps : [L1_STEP], autoApproved: false };
}

/* ------------------------------------------------------------------ */
/* Daily Work Tracker & Sub-Tasks                                      */
/* ------------------------------------------------------------------ */

export interface DailyTrackerData {
  today: string;
  selectedDate: string;
  logs: LiaisonDailyWorkRow[];
  statuses: LiaisonTaskStatusMaster[];
  priorities: LiaisonTaskPriorityMaster[];
  projects: { id: string; code: string; name: string }[];
  subProjects: { id: string; project_id: string; name: string }[];
  people: { id: string; name: string; roleCode: string | null; projectIds: string[] | null }[];
  canCreate: boolean;
  canApproveDaily: boolean;
  /** false: a submitted day is final and needs no manager (Settings > end-of-day work sign-off). */
  signOffRequired: boolean;
  canApproveExtension: boolean;
  /** the signed-in person (Submit day counts their draft logs) */
  me: string;
  /** a manager can open Quick update for someone else */
  canUpdateOthers: boolean;
  /** Row buttons for the task behind a row (edit page, delete with linked records). The server checks again. */
  canEditTask: boolean;
  canDeleteTask: boolean;
}

export async function getDailyTrackerData(dateParam?: string): Promise<Result<DailyTrackerData>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_VIEW")) return fail("Your role cannot view Daily Tracker.");

  const today = todayIST();
  const selectedDate = dateParam && DATE_RE.test(dateParam) ? dateParam : today;

  let projQ = supabaseAdmin.from("liaison_projects").select("id, code, name").eq("is_deleted", false).order("name");
  if (ctx.projectIds) projQ = projQ.in("id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);

  const [{ data: projRows }, statusesRes, prioritiesRes, scopedUsers] = await Promise.all([
    projQ,
    listLiaisonStatusMaster(),
    listLiaisonPriorityMaster(),
    getModuleScopedUsers("LIAISON", { includeSuperAdmins: true }),
  ]);

  const projects = (projRows || []) as { id: string; code: string; name: string }[];
  const projectIds = projects.map((p) => p.id);
  const statuses = statusesRes.success ? statusesRes.data : [];
  const priorities = prioritiesRes.success ? prioritiesRes.data : [];

  const none = ["00000000-0000-0000-0000-000000000000"];
  const [{ data: subRows }, { data: rawLogs }, { data: pendingExts }] = await Promise.all([
    supabaseAdmin.from("liaison_sub_projects").select("id, project_id, name").eq("is_deleted", false).in("project_id", projectIds.length ? projectIds : none).order("name"),
    supabaseAdmin
      .from("liaison_daily_work_logs")
      .select(
        "*, user:user_master!liaison_daily_work_logs_user_id_fkey(full_name), project:liaison_projects(name), sub_project:liaison_sub_projects(name), task:liaison_tasks(task_no, status, status_id, priority, priority_id, start_date, due_date, original_start_date, original_end_date, extended_start_date, extended_end_date, extended_days, extension_count, completed_at), kase:liaison_cases(case_no, title), stage:liaison_case_stages(seq, name)"
      )
      .eq("is_deleted", false)
      .eq("log_date", selectedDate)
      .in("project_id", projectIds.length ? projectIds : none)
      .order("created_at", { ascending: false }),
    supabaseAdmin
      .from("liaison_approval_requests")
      .select("task_id")
      .eq("request_type", "DUE_DATE_EXTENSION")
      .eq("status", "Pending"),
  ]);

  const statusById = new Map(statuses.map((s) => [s.id, s]));
  const statusByName = new Map(statuses.map((s) => [s.name.toLowerCase(), s]));
  const prioById = new Map(priorities.map((p) => [p.id, p]));
  const prioByName = new Map(priorities.map((p) => [p.name.toLowerCase(), p]));
  const pendingExtTaskIds = new Set((pendingExts || []).map((r) => String(r.task_id)).filter(Boolean));

  // Sub-task counts across visible parent tasks
  const parentTaskIds = Array.from(new Set((rawLogs || []).map((l) => l.task_id).filter(Boolean) as string[]));
  const { data: childSubtasks } = parentTaskIds.length
    ? await supabaseAdmin
        .from("liaison_tasks")
        .select("parent_task_id, status")
        .eq("is_deleted", false)
        .in("parent_task_id", parentTaskIds)
    : { data: [] as { parent_task_id: string; status: string }[] };

  const subCountMap = new Map<string, { total: number; done: number }>();
  for (const st of (childSubtasks || []) as { parent_task_id: string; status: string }[]) {
    const pid = String(st.parent_task_id);
    const cur = subCountMap.get(pid) || { total: 0, done: 0 };
    cur.total += 1;
    if (st.status === "Done" || statusByName.get(st.status.toLowerCase())?.category === "Done") cur.done += 1;
    subCountMap.set(pid, cur);
  }

  const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
  const origins = await loadTaskOrigins(
    parentTaskIds,
    new Map((rawLogs || []).filter((l) => l.task_id).map((l) => [String(l.task_id), l.stage_id ? String(l.stage_id) : null] as [string, string | null]))
  );
  const canEditAny = hasPerm(ctx, "LIAISON_CASE_EDIT") || hasPerm(ctx, "LIAISON_MANAGE");
  const canEditDaily = hasPerm(ctx, "LIAISON_DAILY_TRACKER_EDIT");
  const canDeleteAny = hasPerm(ctx, "LIAISON_CASE_DELETE") || hasPerm(ctx, "LIAISON_MANAGE");
  const canDeleteDaily = hasPerm(ctx, "LIAISON_DAILY_TRACKER_DELETE");

  // Only activities someone logged for this day (29 Dec 2026). Open tasks and stages are not listed: people log work on them with Log activity.
  const rows: LiaisonDailyWorkRow[] = [];

  for (const r of (rawLogs || []) as Record<string, unknown>[]) {
    const tid = r.task_id ? String(r.task_id) : null;

    const linkedTask = one<Record<string, unknown>>(r.task as Record<string, unknown> | Record<string, unknown>[] | null);
    const effStatus = String((linkedTask?.status as string) || r.status || "Open");
    const effStatusId = (linkedTask?.status_id as string) || (r.status_id as string) || null;
    const effPrio = String((linkedTask?.priority as string) || r.priority || "Medium");
    const effPrioId = (linkedTask?.priority_id as string) || (r.priority_id as string) || null;

    const stMeta = (effStatusId ? statusById.get(effStatusId) : null) || statusByName.get(effStatus.toLowerCase());
    const prMeta = (effPrioId ? prioById.get(effPrioId) : null) || prioByName.get(effPrio.toLowerCase());
    const isDone = stMeta?.category === "Done" || effStatus === "Done";

    const startDate = String((linkedTask?.start_date as string) || r.start_date || selectedDate);
    const dueDate = String((linkedTask?.due_date as string) || r.due_date || selectedDate);
    const origEnd = (linkedTask?.original_end_date as string | null) ?? (r.original_end_date as string | null);
    const extDays = Number((linkedTask?.extended_days as number) ?? r.extended_days ?? 0);
    const compAt = ((linkedTask?.completed_at as string | null) ?? (r.completed_at as string | null))?.slice(0, 10) || null;

    const sla = computeDateSla({
      startDate,
      dueDate,
      originalEndDate: origEnd,
      extendedDays: extDays,
      completedDate: compAt,
      isDone,
      today,
    });
    const subStats = tid ? subCountMap.get(tid) || { total: 0, done: 0 } : { total: 0, done: 0 };
    const uObj = one(r.user as { full_name?: string } | null);
    const pObj = one(r.project as { name?: string } | null);
    const spObj = one(r.sub_project as { name?: string } | null);
    const kObj = one(r.kase as { case_no?: string; title?: string } | null);
    const sgObj = one(r.stage as { seq?: number; name?: string } | null);
    const ownerId = String(r.user_id);

    rows.push({
      id: String(r.id),
      origin: tid ? origins.get(tid) || "task" : "none",
      log_no: Number(r.log_no || 0),
      log_date: String(r.log_date),
      user_id: ownerId,
      user_name: uObj?.full_name || "—",
      project_id: String(r.project_id),
      project_name: pObj?.name || "—",
      sub_project_id: r.sub_project_id ? String(r.sub_project_id) : null,
      sub_project_name: spObj?.name || null,
      task_id: tid,
      task_no: linkedTask?.task_no ? Number(linkedTask.task_no) : null,
      case_id: r.case_id ? String(r.case_id) : null,
      case_no: kObj?.case_no || null,
      case_title: kObj?.title || null,
      stage_id: r.stage_id ? String(r.stage_id) : null,
      stage_seq: sgObj?.seq !== undefined ? Number(sgObj.seq) : null,
      stage_name: sgObj?.name || null,
      activity_title: String(r.activity_title),
      activity_type: String(r.activity_type || "Other"),
      status: stMeta?.name || effStatus,
      status_id: stMeta?.id || effStatusId,
      status_color: stMeta?.color || "slate",
      status_category: stMeta?.category || "Open",
      priority: prMeta?.name || effPrio,
      priority_id: prMeta?.id || effPrioId,
      priority_color: prMeta?.color || "amber",
      start_date: startDate,
      due_date: dueDate,
      original_start_date: (linkedTask?.original_start_date as string | null) ?? (r.original_start_date as string | null),
      original_end_date: origEnd,
      extended_start_date: (linkedTask?.extended_start_date as string | null) ?? (r.extended_start_date as string | null),
      extended_end_date: (linkedTask?.extended_end_date as string | null) ?? (r.extended_end_date as string | null),
      extended_days: extDays,
      extension_count: Number((linkedTask?.extension_count as number) ?? r.extension_count ?? 0),
      completed_at: compAt,
      approval_status: (r.approval_status as LiaisonDailyWorkRow["approval_status"]) || "Draft",
      approval_request_id: r.approval_request_id ? String(r.approval_request_id) : null,
      notes: r.notes ? String(r.notes) : null,
      first_half_log: r.first_half_log ? String(r.first_half_log) : null,
      second_half_log: r.second_half_log ? String(r.second_half_log) : null,
      subtask_count: subStats.total,
      subtask_done_count: subStats.done,
      sla_label: sla.label,
      tat_days: sla.tatDays,
      plan_days: sla.planDays,
      can_edit: canEditDaily && (canEditAny || ownerId === ctx.userId || r.created_by === ctx.userId) && (!isSignOffLocked(r.approval_status) || hasPerm(ctx, "LIAISON_MANAGE")),
      can_delete: canDeleteDaily && (canDeleteAny || ownerId === ctx.userId || r.created_by === ctx.userId) && (!isSignOffLocked(r.approval_status) || hasPerm(ctx, "LIAISON_MANAGE")),
      has_pending_extension: tid ? pendingExtTaskIds.has(tid) : false,
    });
  }

  return ok({
    today,
    selectedDate,
    me: ctx.userId,
    canUpdateOthers: hasPerm(ctx, "LIAISON_CASE_EDIT") || hasPerm(ctx, "LIAISON_MANAGE"),
    canEditTask: hasPerm(ctx, "LIAISON_TASK_EDIT"),
    canDeleteTask: hasPerm(ctx, "LIAISON_TASK_DELETE"),
    logs: rows,
    statuses,
    priorities,
    projects,
    subProjects: ((subRows || []) as { id: string; project_id: string; name: string }[]),
    people: scopedUsers.map((u) => ({
      id: u.id,
      name: u.full_name,
      roleCode: u.role_code,
      projectIds: liaisonProjectIds(u.scope),
    })),
    canCreate: hasPerm(ctx, "LIAISON_DAILY_TRACKER_CREATE") || hasPerm(ctx, "LIAISON_TASK_CREATE"),
    canApproveDaily: hasPerm(ctx, "LIAISON_DAILY_TRACKER_APPROVE"),
    signOffRequired: (await readExtendedSettingsRaw()).require_daily_signoff,
    canApproveExtension: hasPerm(ctx, "LIAISON_EXTENSION_APPROVE"),
  });
}

export async function createDailyActivity(input: {
  title: string;
  description?: string;
  task_type: string;
  project_id: string;
  sub_project_id?: string | null;
  case_id?: string | null;
  stage_id?: string | null;
  authority_id?: string | null;
  owner_id: string;
  co_owner_id?: string | null;
  status_id?: string | null;
  priority_id?: string | null;
  start_date: string;
  due_date: string;
  /** Ignored: the work log date is always today (IST) and cannot be back- or forward-dated. */
  log_date?: string;
  first_half_log?: string;
  second_half_log?: string;
  subtasks?: { title: string; owner_id: string }[];
}): Promise<Result<{ task_id: string; task_no: number; log_id: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_CREATE") && !hasPerm(ctx, "LIAISON_TASK_CREATE")) {
    return fail("Your role cannot log daily activities.");
  }

  const title = String(input.title || "").trim();
  if (!title) return fail("Enter an activity title.");
  if (!(TASK_TYPES as readonly string[]).includes(input.task_type)) return fail("Choose a valid activity type.");
  if (!inScope(ctx, input.project_id)) return fail("You cannot log activities in this project.");
  if (!DATE_RE.test(input.start_date) || !DATE_RE.test(input.due_date)) return fail("Enter valid start and due dates.");
  if (input.due_date < input.start_date) return fail("Due date cannot be before start date.");

  // Strict LIAISON project-scoped validation for Owner, Co-owner, Sub-task owners
  const targetUserIds = Array.from(
    new Set(
      [input.owner_id, input.co_owner_id, ...(input.subtasks || []).map((s) => s.owner_id)].filter(Boolean) as string[]
    )
  );
  const allowedUsers = new Set(
    (await getModuleScopedUsers("LIAISON", { includeSuperAdmins: true, entityScope: { projectId: input.project_id } })).map((u) => u.id)
  );
  if (!targetUserIds.length || targetUserIds.some((uid) => !allowedUsers.has(uid))) {
    return fail("All assignees must have Liaison Tracker access for this project.");
  }

  // Validate relational links belong to project
  if (input.sub_project_id) {
    const { data: sp } = await supabaseAdmin.from("liaison_sub_projects").select("project_id").eq("id", input.sub_project_id).maybeSingle();
    if (!sp || sp.project_id !== input.project_id) return fail("Sub-project belongs to another project.");
  }
  if (input.case_id) {
    const { data: cs } = await supabaseAdmin.from("liaison_cases").select("project_id").eq("id", input.case_id).maybeSingle();
    if (!cs || cs.project_id !== input.project_id) return fail("Milestone belongs to another project.");
  }
  if (input.stage_id) {
    const { data: sg } = await supabaseAdmin.from("liaison_case_stages").select("case_id").eq("id", input.stage_id).maybeSingle();
    if (!sg || !input.case_id || sg.case_id !== input.case_id) return fail("Stage does not belong to the linked milestone.");
  }

  const [{ data: statusRow }, { data: prioRow }] = await Promise.all([
    input.status_id
      ? supabaseAdmin.from("liaison_task_statuses").select("id, name, category").eq("id", input.status_id).eq("is_deleted", false).maybeSingle()
      : supabaseAdmin.from("liaison_task_statuses").select("id, name, category").eq("is_default", true).eq("is_deleted", false).maybeSingle(),
    input.priority_id
      ? supabaseAdmin.from("liaison_task_priorities").select("id, name").eq("id", input.priority_id).eq("is_deleted", false).maybeSingle()
      : supabaseAdmin.from("liaison_task_priorities").select("id, name").eq("is_default", true).eq("is_deleted", false).maybeSingle(),
  ]);

  const statusName = statusRow?.name || "Open";
  const priorityName = prioRow?.name || "Medium";
  const nowIso = new Date().toISOString();
  const isDone = statusRow?.category === "Done" || statusName === "Done";
  const createBlocker = await taskStatusChangeBlocker(
    { status: "Open", stage_id: input.stage_id || null },
    statusName,
    statusRow?.category ? String(statusRow.category) : null
  );
  if (createBlocker) return fail(createBlocker);

  const { data: task, error: taskErr } = await supabaseAdmin
    .from("liaison_tasks")
    .insert({
      title,
      description: input.description?.trim() || null,
      task_type: input.task_type,
      priority: priorityName,
      priority_id: prioRow?.id ?? null,
      status: statusName,
      status_id: statusRow?.id ?? null,
      project_id: input.project_id,
      sub_project_id: input.sub_project_id || null,
      case_id: input.case_id || null,
      stage_id: input.stage_id || null,
      authority_id: input.authority_id || null,
      owner_id: input.owner_id,
      co_owner_ids: input.co_owner_id ? [input.co_owner_id] : [],
      start_date: input.start_date,
      due_date: input.due_date,
      completed_at: isDone ? nowIso : null,
      completed_by: isDone ? ctx.userId : null,
      created_by: ctx.userId,
      updated_by: ctx.userId,
    })
    .select("id, task_no")
    .single();
  if (taskErr) return fail(taskErr.message);

  // Create initial sub-tasks if supplied
  const validSubs = (input.subtasks || []).filter((s) => s.title?.trim() && s.owner_id);
  if (validSubs.length) {
    const subRows = validSubs.map((s) => ({
      parent_task_id: task.id,
      title: s.title.trim(),
      task_type: input.task_type,
      priority: priorityName,
      priority_id: prioRow?.id ?? null,
      status: "Open",
      status_id: statusRow?.id ?? null,
      project_id: input.project_id,
      sub_project_id: input.sub_project_id || null,
      case_id: input.case_id || null,
      stage_id: input.stage_id || null,
      owner_id: s.owner_id,
      start_date: input.start_date,
      due_date: input.due_date,
      created_by: ctx.userId,
      updated_by: ctx.userId,
    }));
    await supabaseAdmin.from("liaison_tasks").insert(subRows);
  }

  const today = todayIST();
  const reqLogDate = input.log_date ? String(input.log_date).trim().slice(0, 10) : today;
  if (reqLogDate && !DATE_RE.test(reqLogDate)) return fail("Invalid work log date.");
  if (reqLogDate > today) return fail("Work log date cannot be in the future.");
  const logDate = reqLogDate || today;
  const firstHalf = String(input.first_half_log || "").trim().slice(0, 2000) || null;
  const secondHalf = String(input.second_half_log || "").trim().slice(0, 2000) || null;
  const { data: logRow, error: logErr } = await supabaseAdmin
    .from("liaison_daily_work_logs")
    .insert({
      log_date: logDate,
      user_id: input.owner_id,
      project_id: input.project_id,
      sub_project_id: input.sub_project_id || null,
      task_id: task.id,
      case_id: input.case_id || null,
      stage_id: input.stage_id || null,
      activity_title: title,
      activity_type: input.task_type,
      status: statusName,
      status_id: statusRow?.id ?? null,
      priority: priorityName,
      priority_id: prioRow?.id ?? null,
      start_date: input.start_date,
      due_date: input.due_date,
      completed_at: isDone ? nowIso : null,
      approval_status: "Draft",
      notes: input.description?.trim() || null,
      // Only send the half-day columns when filled, so blank entries still save before the migration runs.
      ...(firstHalf ? { first_half_log: firstHalf } : {}),
      ...(secondHalf ? { second_half_log: secondHalf } : {}),
      created_by: ctx.userId,
      updated_by: ctx.userId,
    })
    .select("id")
    .single();
  if (logErr) return fail(logErr.message);

  await supabaseAdmin.from("liaison_task_audit_logs").insert({
    task_id: task.id,
    task_no: task.task_no,
    action: "Created",
    field_label: "Daily activity",
    new_display: `${title} · Start ${formatTenantDate(input.start_date)} → Due ${formatTenantDate(input.due_date)}`,
    actor_id: ctx.userId,
    actor_name: ctx.name,
    actor_email: ctx.email,
    actor_role: ctx.roleName,
    source: "Web",
  });

  await notifyDaily(
    [input.owner_id, input.co_owner_id],
    ctx.userId,
    `Liaison activity assigned: T-${task.task_no}`,
    `${ctx.name} assigned "${title}", due ${formatTenantDate(input.due_date)}.`,
    `/liaison/daily-tracker`,
    "LIAISON_TASK_ASSIGNED"
  );

  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/tasks");
  revalidatePath("/liaison/performance");
  revalidatePath("/liaison");
  return ok({ task_id: task.id, task_no: Number(task.task_no), log_id: logRow.id });
}

export async function updateDailyTrackerStatus(
  rowId: string,
  statusId: string,
  logDate?: string
): Promise<Result<{ status: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");

  const { data: statusRow } = await supabaseAdmin
    .from("liaison_task_statuses")
    .select("*")
    .eq("id", statusId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!statusRow) return fail("Status not found.");

  const statusName = String(statusRow.name);
  const isDone = statusRow.category === "Done" || statusName === "Done";
  const nowIso = new Date().toISOString();
  // New daily logs are always dated today (India), the same lock as Log activity. logDate only says which day the page shows.
  void logDate;
  const effectiveDate = todayIST();

  const isVirtualTask = rowId.startsWith("task:");
  const taskId = isVirtualTask ? rowId.slice(5) : null;

  let targetTaskId = taskId;
  let logRow: Record<string, unknown> | null = null;

  if (!isVirtualTask) {
    const { data } = await supabaseAdmin
      .from("liaison_daily_work_logs")
      .select("*")
      .eq("id", rowId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!data || !inScope(ctx, String(data.project_id))) return fail("Activity not found.");
    logRow = data;
    targetTaskId = data.task_id ? String(data.task_id) : null;
  }

  if (targetTaskId) {
    const { data: task } = await supabaseAdmin
      .from("liaison_tasks")
      .select("*")
      .eq("id", targetTaskId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!task || !inScope(ctx, String(task.project_id))) return fail("Task not found.");

    const canAny = hasPerm(ctx, "LIAISON_CASE_EDIT") || hasPerm(ctx, "LIAISON_MANAGE");
    const isOwner = task.owner_id === ctx.userId || task.created_by === ctx.userId || ((task.co_owner_ids as string[]) || []).includes(ctx.userId);
    if (!hasPerm(ctx, "LIAISON_TASK_EDIT") && !hasPerm(ctx, "LIAISON_DAILY_TRACKER_EDIT")) {
      return fail("Your role cannot update activity status.");
    }
    if (!canAny && !isOwner) return fail("You can only update activities you own or co-own.");

    const blocker = await taskStatusChangeBlocker(task, statusName, statusRow.category ? String(statusRow.category) : null);
    if (blocker) return fail(blocker);

    const prevStatus = String(task.status);
    await supabaseAdmin
      .from("liaison_tasks")
      .update({
        status: statusName,
        status_id: statusId,
        completed_at: isDone ? nowIso : null,
        completed_by: isDone ? ctx.userId : null,
        updated_by: ctx.userId,
        updated_at: nowIso,
      })
      .eq("id", targetTaskId);

    if (prevStatus !== statusName) {
      await supabaseAdmin.from("liaison_task_audit_logs").insert({
        task_id: targetTaskId,
        task_no: task.task_no,
        action: "Status changed",
        field_name: "status",
        field_label: "Status",
        old_display: prevStatus,
        new_display: statusName,
        actor_id: ctx.userId,
        actor_name: ctx.name,
        actor_email: ctx.email,
        actor_role: ctx.roleName,
        source: "Web",
      });

      if (task.stage_id) {
        const syncedStage = await syncLiaisonStageStatusFromTask(ctx, {
          id: targetTaskId,
          stage_id: String(task.stage_id),
          status: statusName,
          status_category: statusRow.category ? String(statusRow.category) : null,
          reviewer_id: task.reviewer_id ? String(task.reviewer_id) : null,
        });
        if (syncedStage) {
          revalidatePath(`/liaison/cases/${syncedStage.case_id}`);
          revalidatePath("/liaison/milestones");
        }
      }
    }

    if (logRow) {
      await supabaseAdmin
        .from("liaison_daily_work_logs")
        .update({ status: statusName, status_id: statusId, completed_at: isDone ? nowIso : null, updated_by: ctx.userId, updated_at: nowIso })
        .eq("id", rowId);
    } else {
      // Materialize a daily log snapshot when user updates a virtual task row from Daily Tracker.
      // If today's log for this task already exists, update it instead of adding a second row.
      const logUserId = loggerFor(ctx.userId, task);
      const { data: existing } = await supabaseAdmin
        .from("liaison_daily_work_logs")
        .select("id")
        .eq("task_id", targetTaskId)
        .eq("log_date", effectiveDate)
        .eq("user_id", logUserId)
        .eq("is_deleted", false)
        .limit(1)
        .maybeSingle();
      if (existing) {
        await supabaseAdmin
          .from("liaison_daily_work_logs")
          .update({ status: statusName, status_id: statusId, completed_at: isDone ? nowIso : null, updated_by: ctx.userId, updated_at: nowIso })
          .eq("id", existing.id);
      } else await supabaseAdmin.from("liaison_daily_work_logs").insert({
        log_date: effectiveDate,
        user_id: logUserId,
        project_id: task.project_id,
        sub_project_id: task.sub_project_id || null,
        task_id: targetTaskId,
        case_id: task.case_id || null,
        stage_id: task.stage_id || null,
        activity_title: task.title,
        activity_type: task.task_type,
        status: statusName,
        status_id: statusId,
        priority: task.priority,
        priority_id: task.priority_id || null,
        start_date: task.start_date || task.due_date,
        due_date: task.due_date,
        original_start_date: task.original_start_date || null,
        original_end_date: task.original_end_date || null,
        extended_start_date: task.extended_start_date || null,
        extended_end_date: task.extended_end_date || null,
        extended_days: Number(task.extended_days || 0),
        extension_count: Number(task.extension_count || 0),
        completed_at: isDone ? nowIso : null,
        approval_status: "Draft",
        created_by: ctx.userId,
        updated_by: ctx.userId,
      });
    }
  } else if (logRow) {
    const canAny = hasPerm(ctx, "LIAISON_CASE_EDIT") || hasPerm(ctx, "LIAISON_MANAGE");
    const isOwner = logRow.user_id === ctx.userId || logRow.created_by === ctx.userId;
    if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_EDIT")) return fail("Your role cannot edit daily logs.");
    if (!canAny && !isOwner) return fail("You can only update your own daily logs.");
    if (isSignOffLocked(logRow.approval_status) && !hasPerm(ctx, "LIAISON_MANAGE")) return fail("This log is waiting for or has sign-off, so its status cannot change.");
    await supabaseAdmin
      .from("liaison_daily_work_logs")
      .update({ status: statusName, status_id: statusId, completed_at: isDone ? nowIso : null, updated_by: ctx.userId, updated_at: nowIso })
      .eq("id", rowId);
  }

  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/tasks");
  revalidatePath("/liaison");
  return ok({ status: statusName });
}

export async function listDailyTaskSubtasks(parentTaskId: string): Promise<Result<LiaisonSubtaskRow[]>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_VIEW")) return fail("Your role cannot view Daily Tracker.");

  const { data: parent } = await supabaseAdmin
    .from("liaison_tasks")
    .select("project_id")
    .eq("id", parentTaskId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!parent || !inScope(ctx, String(parent.project_id))) return fail("Parent task not found.");

  const { data, error } = await supabaseAdmin
    .from("liaison_tasks")
    .select("id, task_no, parent_task_id, title, status, priority, owner_id, start_date, due_date, owner:user_master!liaison_tasks_owner_id_fkey(full_name)")
    .eq("parent_task_id", parentTaskId)
    .eq("is_deleted", false)
    .order("created_at", { ascending: true });
  if (error) return fail(error.message);

  return ok(
    ((data || []) as Record<string, unknown>[]).map((r) => {
      const o = Array.isArray(r.owner) ? r.owner[0] : r.owner;
      return {
        id: String(r.id),
        task_no: Number(r.task_no),
        parent_task_id: String(r.parent_task_id),
        title: String(r.title),
        status: String(r.status),
        priority: String(r.priority),
        owner_id: String(r.owner_id),
        owner_name: (o as { full_name?: string } | null)?.full_name || "—",
        start_date: r.start_date ? String(r.start_date) : null,
        due_date: String(r.due_date),
      };
    })
  );
}

export async function addDailyTaskSubtask(
  parentTaskId: string,
  title: string,
  ownerId: string
): Promise<Result<LiaisonSubtaskRow>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_CREATE") && !hasPerm(ctx, "LIAISON_TASK_CREATE")) {
    return fail("Your role cannot add sub-tasks.");
  }

  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) return fail("Enter sub-task title.");

  const { data: parent } = await supabaseAdmin
    .from("liaison_tasks")
    .select("id, project_id, sub_project_id, case_id, stage_id, task_type, priority, priority_id, status_id, start_date, due_date")
    .eq("id", parentTaskId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!parent || !inScope(ctx, String(parent.project_id))) return fail("Parent task not found.");

  const allowed = new Set(
    (await getModuleScopedUsers("LIAISON", { includeSuperAdmins: true, entityScope: { projectId: String(parent.project_id) } })).map((u) => u.id)
  );
  if (!allowed.has(ownerId)) return fail("Owner must have Liaison Tracker access for this project.");

  const { data, error } = await supabaseAdmin
    .from("liaison_tasks")
    .insert({
      parent_task_id: parentTaskId,
      title: cleanTitle,
      task_type: parent.task_type,
      priority: parent.priority,
      priority_id: parent.priority_id,
      status: "Open",
      status_id: parent.status_id,
      project_id: parent.project_id,
      sub_project_id: parent.sub_project_id,
      case_id: parent.case_id,
      stage_id: parent.stage_id,
      owner_id: ownerId,
      start_date: parent.start_date || todayIST(),
      due_date: parent.due_date,
      created_by: ctx.userId,
      updated_by: ctx.userId,
    })
    .select("id, task_no, parent_task_id, title, status, priority, owner_id, start_date, due_date, owner:user_master!liaison_tasks_owner_id_fkey(full_name)")
    .single();
  if (error) return fail(error.message);

  const o = Array.isArray(data.owner) ? data.owner[0] : data.owner;
  revalidatePath("/liaison/daily-tracker");
  return ok({
    id: String(data.id),
    task_no: Number(data.task_no),
    parent_task_id: String(data.parent_task_id),
    title: String(data.title),
    status: String(data.status),
    priority: String(data.priority),
    owner_id: String(data.owner_id),
    owner_name: (o as { full_name?: string } | null)?.full_name || "—",
    start_date: data.start_date ? String(data.start_date) : null,
    due_date: String(data.due_date),
  });
}

export async function toggleDailyTaskSubtask(subtaskId: string): Promise<Result<{ status: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_EDIT") && !hasPerm(ctx, "LIAISON_TASK_EDIT")) return fail("Your role cannot update sub-tasks.");

  const { data: st } = await supabaseAdmin
    .from("liaison_tasks")
    .select("id, project_id, status")
    .eq("id", subtaskId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!st || !inScope(ctx, String(st.project_id))) return fail("Sub-task not found.");

  const nextDone = st.status !== "Done";
  const nextStatus = nextDone ? "Done" : "Open";
  const nowIso = new Date().toISOString();
  const { error } = await supabaseAdmin
    .from("liaison_tasks")
    .update({
      status: nextStatus,
      completed_at: nextDone ? nowIso : null,
      completed_by: nextDone ? ctx.userId : null,
      updated_by: ctx.userId,
      updated_at: nowIso,
    })
    .eq("id", subtaskId);
  if (error) return fail(error.message);

  revalidatePath("/liaison/daily-tracker");
  return ok({ status: nextStatus });
}

/* ------------------------------------------------------------------ */
/* Approval-Gated Due Date Extension + Daily Sheet Submit              */
/* ------------------------------------------------------------------ */

export async function getLiaisonTaskForExtension(taskId: string): Promise<
  Result<{
    id: string;
    task_no: number;
    title: string;
    project_id: string;
    project_name: string;
    start_date: string;
    due_date: string;
    original_start_date: string | null;
    original_end_date: string | null;
    extended_start_date: string | null;
    extended_end_date: string | null;
    extended_days: number;
    extension_count: number;
    status: string;
    today: string;
    workflow_steps: { seq: number; step_label: string }[];
    pending_request_id: string | null;
  }>
> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");

  const { data: t, error } = await supabaseAdmin
    .from("liaison_tasks")
    .select("*, project:liaison_projects(name)")
    .eq("id", taskId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (error) return fail(error.message);
  if (!t || !inScope(ctx, String(t.project_id))) return fail("Task not found.");

  const [{ steps }, { data: pendingReq }] = await Promise.all([
    resolveWorkflowAndSteps("DUE_DATE_EXTENSION", String(t.project_id)),
    supabaseAdmin
      .from("liaison_approval_requests")
      .select("id")
      .eq("task_id", taskId)
      .eq("request_type", "DUE_DATE_EXTENSION")
      .eq("status", "Pending")
      .maybeSingle(),
  ]);
  const proj = Array.isArray(t.project) ? t.project[0] : t.project;

  return ok({
    id: String(t.id),
    task_no: Number(t.task_no),
    title: String(t.title),
    project_id: String(t.project_id),
    project_name: (proj as { name?: string } | null)?.name || "—",
    start_date: String(t.start_date || t.due_date),
    due_date: String(t.due_date),
    original_start_date: t.original_start_date ? String(t.original_start_date) : null,
    original_end_date: t.original_end_date ? String(t.original_end_date) : null,
    extended_start_date: t.extended_start_date ? String(t.extended_start_date) : null,
    extended_end_date: t.extended_end_date ? String(t.extended_end_date) : null,
    extended_days: Number(t.extended_days || 0),
    extension_count: Number(t.extension_count || 0),
    status: String(t.status),
    today: todayIST(),
    workflow_steps: steps.map((s) => ({ seq: s.seq, step_label: s.step_label })),
    pending_request_id: pendingReq?.id ? String(pendingReq.id) : null,
  });
}

export async function requestLiaisonDateExtension(input: {
  taskId: string;
  extendOptIn: boolean;
  requestedDueDate: string;
  reason: string;
}): Promise<Result<{ request_id: string; auto_approved: boolean }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!input.extendOptIn) return fail("Tick \"Extend due / end date\" before requesting an extension.");

  const reason = String(input.reason || "").trim();
  if (!reason) return fail("Enter a reason for the extension request.");

  const { data: task } = await supabaseAdmin
    .from("liaison_tasks")
    .select("*")
    .eq("id", input.taskId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!task || !inScope(ctx, String(task.project_id))) return fail("Task not found.");
  if (task.status === "Done") return fail("Cannot extend due date on a finished task.");

  const canAny = hasPerm(ctx, "LIAISON_CASE_EDIT") || hasPerm(ctx, "LIAISON_MANAGE");
  const isOwner = task.owner_id === ctx.userId || task.created_by === ctx.userId || ((task.co_owner_ids as string[]) || []).includes(ctx.userId);
  if (!canAny && !isOwner) return fail("You can only extend activities you own or co-own.");

  const computed = computeDateExtensionPayload({
    todayStr: todayIST(),
    newExtendedEndDate: input.requestedDueDate,
    currentStartDate: task.start_date,
    currentEndDate: task.due_date,
    existingOriginalStart: task.original_start_date,
    existingOriginalEnd: task.original_end_date,
    existingExtensionCount: task.extension_count,
  });
  if ("error" in computed && computed.error) return fail(computed.error);
  const ext = computed as Exclude<typeof computed, { error: string }>;

  const extSettings = await readExtendedSettingsRaw();
  const { workflowId, steps: levelSteps, autoApproved, governance } = await resolveWorkflowAndSteps(
    "DUE_DATE_EXTENSION",
    String(task.project_id),
    { deltaDays: ext.added_days, settings: extSettings }
  );

  if (autoApproved) {
    // Immediate application when settings allow self-approval for this day threshold
    const nowIso = new Date().toISOString();
    await supabaseAdmin
      .from("liaison_tasks")
      .update({
        due_date: ext.extended_end_date,
        original_start_date: ext.original_start_date,
        original_end_date: ext.original_end_date,
        extended_start_date: ext.extended_start_date,
        extended_end_date: ext.extended_end_date,
        extended_days: ext.extended_days,
        extension_count: ext.extension_count,
        last_extended_at: nowIso,
        last_extended_by: ctx.userId,
        updated_by: ctx.userId,
        updated_at: nowIso,
      })
      .eq("id", task.id);
    await supabaseAdmin
      .from("liaison_daily_work_logs")
      .update({
        due_date: ext.extended_end_date,
        original_start_date: ext.original_start_date,
        original_end_date: ext.original_end_date,
        extended_start_date: ext.extended_start_date,
        extended_end_date: ext.extended_end_date,
        extended_days: ext.extended_days,
        extension_count: ext.extension_count,
        updated_at: nowIso,
      })
      .eq("task_id", task.id)
      .eq("is_deleted", false);
    await supabaseAdmin.from("liaison_task_audit_logs").insert({
      task_id: task.id,
      task_no: task.task_no,
      action: "Due date extended",
      field_name: "due_date",
      field_label: "Due date",
      old_display: formatTenantDate(String(task.due_date)),
      new_display: `${formatTenantDate(ext.extended_end_date)} (+${ext.added_days}d · ${governance?.reasonSummary || "self-approved"})`,
      reason,
      actor_id: ctx.userId,
      actor_name: ctx.name,
      actor_email: ctx.email,
      actor_role: ctx.roleName,
      source: "Web",
    });
    const stageExt = await syncLiaisonStageScheduleFromTaskExtension(ctx, {
      taskId: String(task.id),
      stageId: task.stage_id ? String(task.stage_id) : null,
      extStart: ext.extended_start_date,
      extEnd: ext.extended_end_date,
      origStart: ext.original_start_date,
      origEnd: ext.original_end_date,
      extDays: ext.extended_days,
      extCount: ext.extension_count,
      reason,
    });
    if (stageExt.case_id) {
      revalidatePath(`/liaison/cases/${stageExt.case_id}`);
      revalidatePath("/liaison/milestones");
    }
    revalidatePath("/liaison/daily-tracker");
    revalidatePath("/liaison/tasks");
    return ok({ request_id: "direct", auto_approved: true });
  }

  const { data: existingPending } = await supabaseAdmin
    .from("liaison_approval_requests")
    .select("id")
    .eq("task_id", task.id)
    .eq("request_type", "DUE_DATE_EXTENSION")
    .eq("status", "Pending")
    .maybeSingle();
  if (existingPending) return fail("A due date extension request is already pending approval for this task.");

  const steps = await assignStepApprovers(levelSteps, String(task.project_id), ctx.userId, "DUE_DATE_EXTENSION");
  const firstApprover = steps[0].approver_id;

  const { data: reqRow, error: reqErr } = await supabaseAdmin
    .from("liaison_approval_requests")
    .insert({
      request_type: "DUE_DATE_EXTENSION",
      workflow_id: workflowId,
      project_id: task.project_id,
      task_id: task.id,
      requester_id: ctx.userId,
      title: `T-${task.task_no} · ${task.title}`,
      reason,
      payload_json: {
        original_start_date: ext.original_start_date,
        original_end_date: ext.original_end_date,
        current_due_date: task.due_date,
        extended_start_date: ext.extended_start_date,
        extended_end_date: ext.extended_end_date,
        extended_days: ext.extended_days,
        added_days: ext.added_days,
        next_extension_count: ext.extension_count,
      },
      current_step_seq: 1,
      total_steps: steps.length,
      current_approver_id: firstApprover,
      status: "Pending",
    })
    .select("id, request_no")
    .single();
  if (reqErr) return fail(reqErr.message);

  const stepLogs = steps.map((s, i) => ({
    request_id: reqRow.id,
    step_seq: s.seq,
    step_label: s.step_label,
    approver_type: s.approver_type,
    approver_id: s.approver_id,
    decision: i === 0 ? "Pending" : "Waiting",
  }));
  await supabaseAdmin.from("liaison_approval_step_logs").insert(stepLogs);

  await supabaseAdmin.from("liaison_task_audit_logs").insert({
    task_id: task.id,
    task_no: task.task_no,
    action: "Extension requested",
    field_name: "due_date",
    field_label: "Due date extension",
    old_display: formatTenantDate(String(task.due_date)),
    new_display: `Requested ${formatTenantDate(ext.extended_end_date)} (+${ext.added_days}d)`,
    reason,
    actor_id: ctx.userId,
    actor_name: ctx.name,
    actor_email: ctx.email,
    actor_role: ctx.roleName,
    source: "Web",
  });

  if (firstApprover) {
    await notifyDaily(
      [firstApprover],
      ctx.userId,
      `Due date extension request: T-${task.task_no}`,
      `${ctx.name} requested extension to ${formatTenantDate(ext.extended_end_date)} (+${ext.added_days}d). Reason: ${reason}`,
      `/liaison/approvals`,
      "LIAISON_EXTENSION_REQUESTED"
    );
  }

  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/approvals");
  return ok({ request_id: String(reqRow.id), auto_approved: false });
}

export async function submitDailyWorkForApproval(logDate?: string): Promise<Result<{ count: number; request_id: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_CREATE") && !hasPerm(ctx, "LIAISON_TASK_CREATE")) return fail("Your role cannot send daily work for approval.");

  const date = logDate && DATE_RE.test(logDate) ? logDate : todayIST();
  const { data: draftLogs } = await supabaseAdmin
    .from("liaison_daily_work_logs")
    .select("id, project_id")
    .eq("is_deleted", false)
    .eq("log_date", date)
    .eq("user_id", ctx.userId)
    .eq("approval_status", "Draft");

  const drafts = (draftLogs || []).filter((l) => inScope(ctx, String(l.project_id)));
  if (!drafts.length) return fail(`No draft daily activities found for ${formatTenantDate(date)}.`);

  const primaryProjectId = String(drafts[0].project_id);
  if (!(await readExtendedSettingsRaw()).require_daily_signoff) {
    // Sign-off is switched off in Settings: the day is final as soon as it is submitted.
    const { error } = await supabaseAdmin
      .from("liaison_daily_work_logs")
      .update({ approval_status: "Approved", updated_by: ctx.userId, updated_at: new Date().toISOString() })
      .in("id", drafts.map((d) => d.id));
    if (error) return fail(error.message);
    revalidatePath("/liaison/daily-tracker");
    return ok({ count: drafts.length, request_id: "direct" });
  }

  const { workflowId, steps: levelSteps } = await resolveWorkflowAndSteps("DAILY_SIGNOFF", primaryProjectId);
  const steps = await assignStepApprovers(levelSteps, primaryProjectId, ctx.userId, "DAILY_SIGNOFF");
  const firstApprover = steps[0].approver_id;
  // Without an approver the request would wait forever with nobody to act on it (21 Dec 2026).
  if (!firstApprover) return fail("No manager was found to sign off your day for this project. Ask an admin to set the daily sign-off approver.");

  const { data: reqRow, error: reqErr } = await supabaseAdmin
    .from("liaison_approval_requests")
    .insert({
      request_type: "DAILY_SIGNOFF",
      workflow_id: workflowId,
      project_id: primaryProjectId,
      daily_log_date: date,
      requester_id: ctx.userId,
      title: `Daily work sheet · ${formatTenantDate(date)} (${drafts.length} ${drafts.length === 1 ? "entry" : "entries"})`,
      reason: `End-of-day submission by ${ctx.name}`,
      payload_json: {
        log_date: date,
        daily_log_ids: drafts.map((d) => d.id),
        entry_count: drafts.length,
      },
      current_step_seq: 1,
      total_steps: steps.length,
      current_approver_id: firstApprover,
      status: "Pending",
    })
    .select("id")
    .single();
  if (reqErr) return fail(reqErr.message);

  const stepLogs = steps.map((s, i) => ({
    request_id: reqRow.id,
    step_seq: s.seq,
    step_label: s.step_label,
    approver_type: s.approver_type,
    approver_id: s.approver_id,
    decision: i === 0 ? "Pending" : "Waiting",
  }));
  await supabaseAdmin.from("liaison_approval_step_logs").insert(stepLogs);

  await supabaseAdmin
    .from("liaison_daily_work_logs")
    .update({ approval_status: "Pending", approval_request_id: reqRow.id, updated_by: ctx.userId, updated_at: new Date().toISOString() })
    .in("id", drafts.map((d) => d.id));

  if (firstApprover) {
    await notifyDaily(
      [firstApprover],
      ctx.userId,
      `Daily work sign-off needed · ${formatTenantDate(date)}`,
      `${ctx.name} submitted ${drafts.length} daily work entries for approval.`,
      `/liaison/approvals`,
      "LIAISON_DAILY_SIGNOFF_NEEDED"
    );
  }

  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/approvals");
  return ok({ count: drafts.length, request_id: String(reqRow.id) });
}

/* ------------------------------------------------------------------ */
/* Workflow Approval Requests Inbox & Decisions                        */
/* ------------------------------------------------------------------ */

export async function listWorkflowApprovalRequests(
  statusFilter: "Pending" | "All" = "Pending"
): Promise<Result<LiaisonApprovalRequest[]>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_APPROVALS_VIEW")) return fail("Your role cannot view approvals.");

  let q = supabaseAdmin
    .from("liaison_approval_requests")
    .select(
      "*, project:liaison_projects(name), requester:user_master!liaison_approval_requests_requester_id_fkey(full_name), task:liaison_tasks(task_no, title)"
    )
    .order("created_at", { ascending: false })
    .limit(200);
  if (statusFilter === "Pending") q = q.eq("status", "Pending");

  const { data: reqs, error } = await q;
  if (error) return fail(error.message);

  const visible = (reqs || []).filter((r) => !r.project_id || inScope(ctx, String(r.project_id)));
  const ids = visible.map((r) => String(r.id));

  const { data: stepRows } = ids.length
    ? await supabaseAdmin
        .from("liaison_approval_step_logs")
        .select("*, approver:user_master!liaison_approval_step_logs_approver_id_fkey(full_name)")
        .in("request_id", ids)
        .order("step_seq", { ascending: true })
    : { data: [] as Record<string, unknown>[] };

  const stepMap = new Map<string, LiaisonApprovalRequest["steps"]>();
  for (const s of (stepRows || []) as Record<string, unknown>[]) {
    const rid = String(s.request_id);
    const list = stepMap.get(rid) || [];
    const ap = Array.isArray(s.approver) ? s.approver[0] : s.approver;
    list.push({
      id: String(s.id),
      step_seq: Number(s.step_seq),
      step_label: String(s.step_label),
      approver_type: s.approver_type as WorkflowApproverType,
      approver_id: s.approver_id ? String(s.approver_id) : null,
      approver_name: (ap as { full_name?: string } | null)?.full_name || null,
      decision: s.decision as "Pending" | "Approved" | "Rejected" | "Waiting",
      note: s.note ? String(s.note) : null,
      decided_at: s.decided_at ? String(s.decided_at) : null,
    });
    stepMap.set(rid, list);
  }

  const isAdmin = hasPerm(ctx, "LIAISON_MANAGE");
  const canApproveExt = isAdmin || hasPerm(ctx, "LIAISON_EXTENSION_APPROVE");
  const canApproveDaily = isAdmin || hasPerm(ctx, "LIAISON_DAILY_TRACKER_APPROVE");
  const canApproveTask = isAdmin || hasPerm(ctx, "LIAISON_TASK_APPROVE");

  const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

  return ok(
    visible.map((r) => {
      const pObj = one(r.project as { name?: string } | null);
      const rqObj = one(r.requester as { full_name?: string } | null);
      const tObj = one(r.task as { task_no?: number; title?: string } | null);
      const reqType = r.request_type as WorkflowTriggerType;
      const hasRolePerm =
        reqType === "DUE_DATE_EXTENSION"
          ? canApproveExt
          : reqType === "DAILY_SIGNOFF"
          ? canApproveDaily
          : canApproveTask;
      const canAct =
        r.status === "Pending" &&
        hasRolePerm &&
        (isAdmin || (r.requester_id !== ctx.userId && r.current_approver_id === ctx.userId));

      const payload = (r.payload_json || {}) as Record<string, unknown>;
      return {
        id: String(r.id),
        request_no: String(r.request_no),
        request_type: reqType,
        project_id: r.project_id ? String(r.project_id) : null,
        project_name: pObj?.name || null,
        task_id: r.task_id ? String(r.task_id) : null,
        task_no: tObj?.task_no !== undefined ? Number(tObj.task_no) : null,
        task_title: tObj?.title || null,
        case_id: r.case_id ? String(r.case_id) : typeof payload.case_id === "string" ? payload.case_id : null,
        case_no: typeof payload.case_no === "string" ? payload.case_no : null,
        case_title: typeof payload.case_title === "string" ? payload.case_title : null,
        stage_id: r.stage_id ? String(r.stage_id) : typeof payload.stage_id === "string" ? payload.stage_id : null,
        stage_seq: typeof payload.stage_seq === "number" ? payload.stage_seq : null,
        stage_name: typeof payload.stage_name === "string" ? payload.stage_name : null,
        daily_log_date: r.daily_log_date ? String(r.daily_log_date) : null,
        requester_id: String(r.requester_id),
        requester_name: rqObj?.full_name || "—",
        title: String(r.title),
        reason: r.reason ? String(r.reason) : null,
        payload_json: (r.payload_json || {}) as Record<string, unknown>,
        current_step_seq: Number(r.current_step_seq),
        total_steps: Number(r.total_steps),
        current_approver_id: r.current_approver_id ? String(r.current_approver_id) : null,
        status: r.status as LiaisonApprovalRequest["status"],
        decision_note: r.decision_note ? String(r.decision_note) : null,
        decided_at: r.decided_at ? String(r.decided_at) : null,
        created_at: String(r.created_at),
        can_act: canAct,
        steps: stepMap.get(String(r.id)) || [],
      };
    })
  );
}

export async function decideWorkflowApprovalRequest(
  requestId: string,
  decision: "Approved" | "Rejected",
  note?: string,
  approvedEndDate?: string | null
): Promise<Result<{ status: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");

  const { data: reqRow } = await supabaseAdmin
    .from("liaison_approval_requests")
    .select("*")
    .eq("id", requestId)
    .maybeSingle();
  if (!reqRow) return fail("Approval request not found.");
  if (reqRow.project_id && !inScope(ctx, String(reqRow.project_id))) return fail("Out of project scope.");
  if (reqRow.status !== "Pending") return fail("This request is already decided.");

  const reqType = reqRow.request_type as WorkflowTriggerType;
  const isAdmin = hasPerm(ctx, "LIAISON_MANAGE");
  const permOk =
    isAdmin ||
    (reqType === "DUE_DATE_EXTENSION" && (hasPerm(ctx, "LIAISON_EXTENSION_APPROVE"))) ||
    (reqType === "DAILY_SIGNOFF" && (hasPerm(ctx, "LIAISON_DAILY_TRACKER_APPROVE"))) ||
    (reqType === "TASK_COMPLETION" && (hasPerm(ctx, "LIAISON_TASK_APPROVE")));
  if (!permOk) return fail("Your role cannot approve this request.");
  if (!isAdmin && reqRow.requester_id === ctx.userId) return fail("You cannot approve your own request.");
  if (!isAdmin && String(reqRow.current_approver_id || "") !== ctx.userId) {
    return fail(reqRow.current_approver_id ? "This approval step is assigned to another approver." : "Only Management can decide this request.");
  }

  const cleanNote = String(note || "").trim();
  if (decision === "Rejected" && !cleanNote) return fail("Enter a reason when sending a request back.");

  const nowIso = new Date().toISOString();
  const { data: steps } = await supabaseAdmin
    .from("liaison_approval_step_logs")
    .select("*")
    .eq("request_id", requestId)
    .order("step_seq", { ascending: true });

  const curSeq = Number(reqRow.current_step_seq);
  const curStep = (steps || []).find((s) => Number(s.step_seq) === curSeq);

  if (curStep) {
    await supabaseAdmin
      .from("liaison_approval_step_logs")
      .update({ decision, note: cleanNote || null, decided_by: ctx.userId, decided_at: nowIso })
      .eq("id", curStep.id);
  }

  if (decision === "Rejected") {
    await supabaseAdmin
      .from("liaison_approval_requests")
      .update({ status: "Rejected", decision_note: cleanNote, decided_by: ctx.userId, decided_at: nowIso, updated_at: nowIso })
      .eq("id", requestId);

    if (reqType === "DAILY_SIGNOFF") {
      const logIds = Array.isArray((reqRow.payload_json as Record<string, unknown>)?.daily_log_ids)
        ? ((reqRow.payload_json as Record<string, unknown>).daily_log_ids as string[])
        : [];
      if (logIds.length) {
        await supabaseAdmin.from("liaison_daily_work_logs").update({ approval_status: "Rejected", updated_at: nowIso }).in("id", logIds);
      }
    }
    const rejPayload = (reqRow.payload_json || {}) as Record<string, unknown>;
    if (reqType === "DUE_DATE_EXTENSION" && rejPayload.kind === "STAGE_BOUNDARY_EXTENSION") {
      const targetStageId = (reqRow.stage_id || rejPayload.stage_id) as string | null;
      const targetCaseId = (reqRow.case_id || rejPayload.case_id) as string | null;
      if (targetStageId) {
        await supabaseAdmin
          .from("liaison_case_stages")
          .update({
            planned_start: typeof rejPayload.previous_start === "string" ? rejPayload.previous_start : null,
            planned_end: typeof rejPayload.previous_end === "string" ? rejPayload.previous_end : null,
            duration_days: typeof rejPayload.previous_duration_days === "number" ? rejPayload.previous_duration_days : null,
            pending_boundary_dates: null,
            updated_at: nowIso,
          })
          .eq("id", targetStageId);
      }
      if (targetCaseId) {
        revalidatePath(`/liaison/cases/${targetCaseId}`);
        revalidatePath(`/liaison/milestones/${targetCaseId}/edit`);
        revalidatePath("/liaison/milestones");
      }
    }
    if (reqRow.task_id) {
      await supabaseAdmin.from("liaison_task_audit_logs").insert({
        task_id: reqRow.task_id,
        action: "Request sent back",
        field_name: reqType === "DUE_DATE_EXTENSION" ? "due_date" : "approval_status",
        field_label: reqType === "DUE_DATE_EXTENSION" ? "Due date extension" : "Workflow approval",
        new_display: "Rejected",
        reason: cleanNote,
        actor_id: ctx.userId,
        actor_name: ctx.name,
        actor_email: ctx.email,
        actor_role: ctx.roleName,
        source: "Web",
      });
    }

    const notifyHref =
      rejPayload.kind === "STAGE_BOUNDARY_EXTENSION" && (reqRow.case_id || rejPayload.case_id)
        ? `/liaison/cases/${String(reqRow.case_id || rejPayload.case_id)}`
        : `/liaison/daily-tracker`;
    await notifyDaily(
      [String(reqRow.requester_id)],
      ctx.userId,
      `Sent back: ${reqRow.request_no}`,
      `${ctx.name} sent back "${reqRow.title}": ${cleanNote}`,
      notifyHref,
      "LIAISON_WORKFLOW_REJECTED"
    );

    revalidatePath("/liaison/approvals");
    revalidatePath("/liaison/daily-tracker");
    return ok({ status: "Rejected" });
  }

  // Track optional approver end-date override for DUE_DATE_EXTENSION requests
  let effectivePayload = { ...((reqRow.payload_json || {}) as Record<string, unknown>) };
  const cleanApprovedEnd =
    typeof approvedEndDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(approvedEndDate.trim())
      ? approvedEndDate.trim()
      : null;

  if (decision === "Approved" && reqType === "DUE_DATE_EXTENSION" && cleanApprovedEnd) {
    if (effectivePayload.kind === "STAGE_BOUNDARY_EXTENSION") {
      const origReqEnd = String(effectivePayload.original_requested_end_date || effectivePayload.requested_end || "");
      const reqStart = typeof effectivePayload.requested_start === "string" ? effectivePayload.requested_start : null;
      if (reqStart && cleanApprovedEnd < reqStart) {
        return fail("Approved end date cannot be earlier than the stage start date.");
      }
      effectivePayload.original_requested_end_date = origReqEnd;
      effectivePayload.requested_end = cleanApprovedEnd;
      effectivePayload.approved_end_date = cleanApprovedEnd;
      effectivePayload.date_modified_by_approver = Boolean(origReqEnd && cleanApprovedEnd !== origReqEnd);
      effectivePayload.approved_by_name = ctx.name;
      effectivePayload.approver_decision_note = cleanNote || null;
      if (reqStart) {
        effectivePayload.requested_duration_days = Math.max(1, diffCalendarDays(reqStart, cleanApprovedEnd));
      }
      const origEndForDays = typeof effectivePayload.original_end_date === "string" ? effectivePayload.original_end_date : null;
      if (origEndForDays) {
        effectivePayload.approved_days = Math.max(0, diffCalendarDays(origEndForDays, cleanApprovedEnd));
      }
    } else if (effectivePayload.kind === "CASE_TARGET_EXTENSION") {
      const origReqEnd = String(
        effectivePayload.original_requested_end_date || effectivePayload.requested_due_date || effectivePayload.extended_end_date || ""
      );
      const curDue = String(effectivePayload.current_due_date || effectivePayload.original_end_date || "");
      const origEnd = String(effectivePayload.original_end_date || curDue || cleanApprovedEnd);
      if (origEnd && cleanApprovedEnd < origEnd) {
        return fail(`Approved due date cannot be earlier than original date ${formatTenantDate(origEnd)}.`);
      }
      effectivePayload.original_requested_end_date = origReqEnd;
      effectivePayload.requested_due_date = cleanApprovedEnd;
      effectivePayload.extended_end_date = cleanApprovedEnd;
      effectivePayload.approved_end_date = cleanApprovedEnd;
      effectivePayload.approved_days = Math.max(0, diffCalendarDays(origEnd, cleanApprovedEnd));
      effectivePayload.extended_days = effectivePayload.approved_days;
      effectivePayload.date_modified_by_approver = Boolean(origReqEnd && cleanApprovedEnd !== origReqEnd);
      effectivePayload.approved_by_name = ctx.name;
      effectivePayload.approver_decision_note = cleanNote || null;
    } else if (reqRow.task_id && effectivePayload.extended_end_date) {
      const origReqEnd = String(
        effectivePayload.original_requested_end_date || effectivePayload.requested_due_date || effectivePayload.extended_end_date
      );
      const curDue = String(effectivePayload.current_due_date || effectivePayload.original_end_date || "");
      if (curDue && cleanApprovedEnd <= curDue) {
        return fail(`Approved due date must be later than ${formatTenantDate(curDue)}.`);
      }
      const origEnd = String(effectivePayload.original_end_date || curDue || cleanApprovedEnd);
      effectivePayload.original_requested_end_date = origReqEnd;
      effectivePayload.requested_due_date = cleanApprovedEnd;
      effectivePayload.extended_end_date = cleanApprovedEnd;
      effectivePayload.approved_end_date = cleanApprovedEnd;
      effectivePayload.extended_days = Math.max(0, diffCalendarDays(origEnd, cleanApprovedEnd));
      effectivePayload.date_modified_by_approver = Boolean(origReqEnd && cleanApprovedEnd !== origReqEnd);
      effectivePayload.approved_by_name = ctx.name;
      effectivePayload.approver_decision_note = cleanNote || null;
    }
    if (effectivePayload.date_modified_by_approver && !cleanNote) {
      return fail("Add an approver remark when reducing or increasing requested days.");
    }
  }

  // Approved current step — check if next step exists
  let nextStep = (steps || []).find((s) => Number(s.step_seq) === curSeq + 1);
  if (!nextStep && !isAdmin && reqType === "DUE_DATE_EXTENSION" && effectivePayload.date_modified_by_approver) {
    // The approver gave more days than L1 may approve alone, so L2 decides too.
    const days =
      effectivePayload.kind === "STAGE_BOUNDARY_EXTENSION"
        ? Number(effectivePayload.delta_days || 0) +
          diffCalendarDays(String(effectivePayload.original_requested_end_date), String(effectivePayload.approved_end_date))
        : Number(effectivePayload.extended_days || 0);
    nextStep = await addL2Step(reqRow, steps || [], ctx.userId, days, await readExtendedSettingsRaw());
  }
  // Someone who also holds the next level has already decided: do not ask them again.
  while (nextStep && String(nextStep.approver_id || "") === ctx.userId) {
    const done: typeof nextStep = nextStep;
    await supabaseAdmin
      .from("liaison_approval_step_logs")
      .update({ decision, note: cleanNote || null, decided_by: ctx.userId, decided_at: nowIso })
      .eq("id", done.id);
    nextStep = (steps || []).find((s) => Number(s.step_seq) === Number(done.step_seq) + 1);
  }
  if (nextStep) {
    await supabaseAdmin
      .from("liaison_approval_step_logs")
      .update({ decision: "Pending" })
      .eq("id", nextStep.id);

    await supabaseAdmin
      .from("liaison_approval_requests")
      .update({
        current_step_seq: Number(nextStep.step_seq),
        current_approver_id: nextStep.approver_id || null,
        payload_json: effectivePayload,
        updated_at: nowIso,
      })
      .eq("id", requestId);

    if (nextStep.approver_id) {
      await notifyDaily(
        [String(nextStep.approver_id)],
        ctx.userId,
        `Approval step L${nextStep.step_seq}: ${reqRow.request_no}`,
        `${ctx.name} approved L${curSeq}. "${reqRow.title}" is ready for your decision.`,
        `/liaison/approvals`,
        "LIAISON_APPROVAL_NEEDED"
      );
    }
    revalidatePath("/liaison/approvals");
    revalidatePath("/approvals/extensions");
    return ok({ status: `Pending L${nextStep.step_seq}` });
  }

  // Final step approved! Execute side effects atomically
  await supabaseAdmin
    .from("liaison_approval_requests")
    .update({
      status: "Approved",
      decision_note: cleanNote || "Approved",
      decided_by: ctx.userId,
      decided_at: nowIso,
      payload_json: effectivePayload,
      updated_at: nowIso,
    })
    .eq("id", requestId);

  const payload = effectivePayload;
  if (reqType === "DUE_DATE_EXTENSION" && payload.kind === "STAGE_BOUNDARY_EXTENSION") {
    const targetStageId = (reqRow.stage_id || payload.stage_id) as string | null;
    const targetCaseId = (reqRow.case_id || payload.case_id) as string | null;
    const nextStart = typeof payload.requested_start === "string" ? payload.requested_start : null;
    const nextEnd = typeof payload.requested_end === "string" ? payload.requested_end : null;
    const nextDur = typeof payload.requested_duration_days === "number" ? payload.requested_duration_days : null;

    if (targetStageId) {
      await supabaseAdmin
        .from("liaison_case_stages")
        .update({
          ...(nextStart ? { planned_start: nextStart } : {}),
          ...(nextEnd ? { planned_end: nextEnd } : {}),
          ...(nextDur ? { duration_days: nextDur } : {}),
          pending_boundary_dates: null,
          updated_at: nowIso,
        })
        .eq("id", targetStageId);

      const { data: stageRow } = await supabaseAdmin
        .from("liaison_case_stages")
        .select("task_id")
        .eq("id", targetStageId)
        .maybeSingle();
      if (stageRow?.task_id && nextEnd) {
        await supabaseAdmin
          .from("liaison_tasks")
          .update({
            ...(nextStart ? { start_date: nextStart } : {}),
            due_date: nextEnd,
            updated_by: ctx.userId,
            updated_at: nowIso,
          })
          .eq("id", stageRow.task_id)
          .eq("extension_count", 0);
      }
    }

    if (targetCaseId) {
      const [{ data: allStages }, { data: caseRow }] = await Promise.all([
        supabaseAdmin
          .from("liaison_case_stages")
          .select("id, seq, status, planned_start, planned_end, duration_days, depends_on_stage_ids, task_id")
          .eq("case_id", targetCaseId)
          .order("seq"),
        supabaseAdmin.from("liaison_cases").select("parent_case_id, parent_case_ids, start_date, end_date, target_date").eq("id", targetCaseId).maybeSingle(),
      ]);

      const parentMin = caseRow ? (await loadParents(caseRow)).latest?.min_start || null : null;

      const { stages: cascaded, changedKeys } = cascadeStageSchedules(
        (allStages || []).map((st) => ({
          key: String(st.id),
          planned_start: st.planned_start ? String(st.planned_start) : null,
          planned_end: st.planned_end ? String(st.planned_end) : null,
          duration_days: st.duration_days !== null && st.duration_days !== undefined ? Number(st.duration_days) : null,
          depends_on_keys: Array.isArray(st.depends_on_stage_ids) ? st.depends_on_stage_ids.map(String) : [],
          status: st.status ? String(st.status) : null,
          locked: st.status === "Done" || st.status === "Skipped",
        }))
      );

      for (const chKey of changedKeys) {
        const up = cascaded.find((x) => x.key === chKey);
        if (!up) continue;
        await supabaseAdmin
          .from("liaison_case_stages")
          .update({ planned_start: up.planned_start, planned_end: up.planned_end, updated_at: nowIso })
          .eq("id", chKey);
      }

      const env = evaluateMilestoneBoundary(caseRow?.start_date, caseRow?.end_date || caseRow?.target_date, cascaded);
      const nextCasePatch: Record<string, unknown> = { updated_at: nowIso };
      if (env.minStageStart && (!caseRow?.start_date || env.minStageStart < caseRow.start_date)) {
        nextCasePatch.start_date =
          parentMin && env.minStageStart < parentMin ? parentMin : env.minStageStart;
      }
      if (env.maxStageEnd && (!caseRow?.end_date || env.maxStageEnd > caseRow.end_date)) {
        nextCasePatch.end_date = env.maxStageEnd;
        nextCasePatch.target_date = env.maxStageEnd;
      }
      await supabaseAdmin.from("liaison_cases").update(nextCasePatch).eq("id", targetCaseId);
      const { data: verCase } = await supabaseAdmin
        .from("liaison_cases")
        .select("current_version_no")
        .eq("id", targetCaseId)
        .maybeSingle();
      const nextVer = Number((verCase as { current_version_no?: number } | null)?.current_version_no || 1) + 1;
      const reqDays = typeof payload.add_days === "number" ? payload.add_days : typeof payload.delta_days === "number" ? payload.delta_days : null;
      const apprDays = typeof payload.approved_days === "number" ? payload.approved_days : reqDays;
      await snapshotMilestoneVersion({
        caseId: targetCaseId,
        versionNo: nextVer,
        reason: cleanNote || reqRow.reason || `Stage extension approved (${reqRow.title})`,
        requestedDays: reqDays,
        approvedDays: apprDays,
        approvedBy: ctx.userId,
        approvedByName: ctx.name,
      });
      await supabaseAdmin.from("liaison_audit_logs").insert({
        entity_type: "case",
        entity_id: targetCaseId,
        case_id: targetCaseId,
        action: "Milestone boundary approved",
        field_label: reqRow.title,
        old_display: `${caseRow?.start_date ? formatTenantDate(String(caseRow.start_date)) : "—"} → ${caseRow?.end_date ? formatTenantDate(String(caseRow.end_date)) : "—"}`,
        new_display: `${nextCasePatch.start_date ? formatTenantDate(String(nextCasePatch.start_date)) : caseRow?.start_date ? formatTenantDate(String(caseRow.start_date)) : "—"} → ${nextCasePatch.end_date ? formatTenantDate(String(nextCasePatch.end_date)) : caseRow?.end_date ? formatTenantDate(String(caseRow.end_date)) : "—"}`,
        reason: reqRow.reason || cleanNote || null,
        actor_id: ctx.userId,
        actor_name: ctx.name,
        actor_role: ctx.roleName,
      });

      revalidatePath(`/liaison/cases/${targetCaseId}`);
      revalidatePath(`/liaison/milestones/${targetCaseId}/edit`);
      revalidatePath("/liaison/milestones");
      revalidatePath("/liaison/timeline");
      revalidatePath("/liaison/reports");
    }
  } else if (reqType === "DUE_DATE_EXTENSION" && payload.kind === "CASE_TARGET_EXTENSION") {
    const targetCaseId = (reqRow.case_id || payload.case_id) as string | null;
    const approvedEnd = String(payload.approved_end_date || payload.extended_end_date || payload.requested_due_date || "");
    if (targetCaseId && approvedEnd) {
      const { data: cRow } = await supabaseAdmin
        .from("liaison_cases")
        .select("start_date, target_date, end_date, original_start_date, original_end_date, extension_count, current_version_no")
        .eq("id", targetCaseId)
        .maybeSingle();
      const origStart = String(cRow?.original_start_date || cRow?.start_date || todayIST());
      const origEnd = String(payload.original_end_date || cRow?.original_end_date || cRow?.end_date || cRow?.target_date || approvedEnd);
      const reqDays = typeof payload.add_days === "number" ? payload.add_days : typeof payload.delta_days === "number" ? payload.delta_days : null;
      const approvedDays = Math.max(0, diffCalendarDays(origEnd, approvedEnd));
      const nextCount = Number(cRow?.extension_count || 0) + 1;
      const nextVer = Number((cRow as { current_version_no?: number } | null)?.current_version_no || 1) + 1;

      await supabaseAdmin
        .from("liaison_cases")
        .update({
          target_date: approvedEnd,
          end_date: approvedEnd,
          original_start_date: origStart,
          original_end_date: origEnd,
          extended_start_date: todayIST(),
          extended_end_date: approvedEnd,
          extended_days: approvedDays,
          extension_count: nextCount,
          last_extended_at: nowIso,
          last_extended_by: ctx.userId,
          updated_at: nowIso,
        })
        .eq("id", targetCaseId);

      await snapshotMilestoneVersion({
        caseId: targetCaseId,
        versionNo: nextVer,
        reason: cleanNote || reqRow.reason || `Target date extension approved (+${approvedDays}d)`,
        requestedDays: reqDays,
        approvedDays,
        approvedBy: ctx.userId,
        approvedByName: ctx.name,
      });

      const revisedNote =
        payload.date_modified_by_approver && typeof payload.original_requested_end_date === "string"
          ? ` (Revised by ${ctx.name} from ${formatTenantDate(payload.original_requested_end_date)})`
          : "";
      await supabaseAdmin.from("liaison_audit_logs").insert({
        entity_type: "case",
        entity_id: targetCaseId,
        case_id: targetCaseId,
        action: "Target date extended",
        field_label: "Target date",
        old_display: formatTenantDate(origEnd),
        new_display: `${formatTenantDate(approvedEnd)} (+${approvedDays}d vs original)${revisedNote} · v${nextVer}`,
        reason: cleanNote || reqRow.reason || null,
        actor_id: ctx.userId,
        actor_name: ctx.name,
        actor_role: ctx.roleName,
      });

      revalidatePath(`/liaison/cases/${targetCaseId}`);
      revalidatePath(`/liaison/milestones/${targetCaseId}/edit`);
      revalidatePath("/liaison/milestones");
      revalidatePath("/liaison/timeline");
      revalidatePath("/liaison/reports");
    }
  } else if (reqType === "DUE_DATE_EXTENSION" && reqRow.task_id && payload.extended_end_date) {
    const extEnd = String(payload.extended_end_date);
    const extStart = String(payload.extended_start_date || todayIST());
    const origStart = String(payload.original_start_date);
    const origEnd = String(payload.original_end_date);
    const extDays = Number(payload.extended_days || 0);
    const nextCount = Number(payload.next_extension_count || 1);

    await supabaseAdmin
      .from("liaison_tasks")
      .update({
        due_date: extEnd,
        original_start_date: origStart,
        original_end_date: origEnd,
        extended_start_date: extStart,
        extended_end_date: extEnd,
        extended_days: extDays,
        extension_count: nextCount,
        last_extended_at: nowIso,
        last_extended_by: ctx.userId,
        updated_by: ctx.userId,
        updated_at: nowIso,
      })
      .eq("id", reqRow.task_id);

    await supabaseAdmin
      .from("liaison_daily_work_logs")
      .update({
        due_date: extEnd,
        original_start_date: origStart,
        original_end_date: origEnd,
        extended_start_date: extStart,
        extended_end_date: extEnd,
        extended_days: extDays,
        extension_count: nextCount,
        updated_at: nowIso,
      })
      .eq("task_id", reqRow.task_id)
      .eq("is_deleted", false);

    await supabaseAdmin.from("liaison_task_audit_logs").insert({
      task_id: reqRow.task_id,
      action: "Due date extended",
      field_name: "due_date",
      field_label: "Due date",
      old_display: formatTenantDate(origEnd),
      new_display:
        payload.date_modified_by_approver && typeof payload.original_requested_end_date === "string"
          ? `${formatTenantDate(extEnd)} (+${extDays}d approved · Revised by ${ctx.name} from ${formatTenantDate(payload.original_requested_end_date)})`
          : `${formatTenantDate(extEnd)} (+${extDays}d approved)`,
      reason: cleanNote || reqRow.reason || null,
      actor_id: ctx.userId,
      actor_name: ctx.name,
      actor_email: ctx.email,
      actor_role: ctx.roleName,
      source: "Web",
    });

    const stageExt = await syncLiaisonStageScheduleFromTaskExtension(ctx, {
      taskId: String(reqRow.task_id),
      stageId: reqRow.stage_id ? String(reqRow.stage_id) : null,
      extStart,
      extEnd,
      origStart,
      origEnd,
      extDays,
      extCount: nextCount,
      reason: reqRow.reason || cleanNote || null,
    });
    if (stageExt.case_id) {
      revalidatePath(`/liaison/cases/${stageExt.case_id}`);
      revalidatePath("/liaison/milestones");
    }
  } else if (reqType === "DAILY_SIGNOFF") {
    const logIds = Array.isArray(payload.daily_log_ids) ? (payload.daily_log_ids as string[]) : [];
    if (logIds.length) {
      await supabaseAdmin.from("liaison_daily_work_logs").update({ approval_status: "Approved", updated_at: nowIso }).in("id", logIds);
    }
  } else if (reqType === "TASK_COMPLETION" && reqRow.task_id) {
    await supabaseAdmin
      .from("liaison_tasks")
      .update({ approval_status: "Approved", updated_by: ctx.userId, updated_at: nowIso })
      .eq("id", reqRow.task_id);
  }

  const appHref =
    payload.kind === "STAGE_BOUNDARY_EXTENSION" && (reqRow.case_id || payload.case_id)
      ? `/liaison/cases/${String(reqRow.case_id || payload.case_id)}`
      : reqRow.task_id
        ? `/liaison/tasks/${String(reqRow.task_id)}`
        : `/liaison/daily-tracker`;
  const revisedByApprover = Boolean(payload.date_modified_by_approver && payload.approved_end_date);
  const origReqEndStr = typeof payload.original_requested_end_date === "string" ? payload.original_requested_end_date : null;
  const approvedEndStr = typeof payload.approved_end_date === "string" ? payload.approved_end_date : null;
  const approvalBody = revisedByApprover && approvedEndStr
    ? `${ctx.name} revised & approved "${reqRow.title}" up to ${formatTenantDate(approvedEndStr)}${origReqEndStr ? ` (changed from requested ${formatTenantDate(origReqEndStr)})` : ""}.`
    : `${ctx.name} gave final approval for "${reqRow.title}".`;
  await notifyDaily(
    [String(reqRow.requester_id)],
    ctx.userId,
    revisedByApprover ? `Revised & Approved: ${reqRow.request_no}` : `Approved: ${reqRow.request_no}`,
    approvalBody,
    appHref,
    "LIAISON_WORKFLOW_APPROVED"
  );

  revalidatePath("/liaison/approvals");
  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/tasks");
  revalidatePath("/liaison/performance");
  revalidatePath("/approvals");
  revalidatePath("/approvals/extensions");
  return ok({ status: "Approved" });
}

/* ------------------------------------------------------------------ */
/* User Performance Scorecard + Workload Justification                 */
/* ------------------------------------------------------------------ */

export type PerformanceRange = "week" | "month" | "quarter" | "this_month" | "custom";

/** Reads every page of a query (the database returns at most 1,000 rows per request). */
async function allPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}

/** India calendar day of a timestamp ("2026-12-20T20:10:00Z" → "2026-12-21"). */
function istDayOf(ts: unknown): string | null {
  if (!ts) return null;
  const d = new Date(String(ts));
  if (Number.isNaN(d.getTime())) return String(ts).slice(0, 10);
  return new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
}

/**
 * Liaison tasks were removed (28 Dec 2026): performance counts each person's milestone stages instead
 * (stage owner, else the milestone owner; planned dates; "Done" category from the status master).
 * Rows carry the same fields the task-based figures read.
 */
const LIAISON_TASKS_ENABLED_PERF = false;
async function stagesAsPerformanceRows(projIn: string[]): Promise<Record<string, unknown>[]> {
  const { data: cases, error } = await supabaseAdmin
    .from("liaison_cases")
    .select("id, case_no, project_id, sub_project_id, owner_id, priority, project:liaison_projects(name), sub_project:liaison_sub_projects(name)")
    .eq("is_deleted", false)
    .in("project_id", projIn);
  if (error) throw new Error(error.message);
  const byId = new Map((cases || []).map((c) => [String(c.id), c]));
  if (!byId.size) return [];
  const [{ data: stages, error: sErr }, { data: masters }] = await Promise.all([
    supabaseAdmin
      .from("liaison_case_stages")
      .select("id, case_id, seq, name, status, owner_id, planned_start, planned_end, original_end_date, extended_days, extension_count, actual_end, updated_at, plan_status")
      .in("case_id", Array.from(byId.keys())),
    supabaseAdmin.from("liaison_task_statuses").select("name, category").eq("is_deleted", false),
  ]);
  if (sErr) throw new Error(sErr.message);
  const doneNames = new Set(["done", "skipped", ...(masters || []).filter((m) => m.category === "Done").map((m) => String(m.name).toLowerCase())]);
  const out: Record<string, unknown>[] = [];
  for (const st of stages || []) {
    const c = byId.get(String(st.case_id));
    if (!c || !st.planned_end) continue;
    const done = doneNames.has(String(st.status || "").toLowerCase());
    out.push({
      id: st.id,
      task_no: st.seq,
      title: `${c.case_no} · ${st.name}`,
      status: done ? "Done" : st.status || "Not Started",
      priority: c.priority || "Medium",
      project_id: c.project_id,
      sub_project_id: c.sub_project_id,
      case_id: c.id,
      owner_id: st.owner_id || c.owner_id,
      start_date: st.planned_start,
      due_date: st.planned_end,
      original_end_date: st.original_end_date,
      extended_days: st.extended_days,
      extension_count: st.extension_count,
      completed_at: done ? st.actual_end || st.updated_at : null,
      approval_status: st.plan_status === "Pending" ? "Pending" : null,
      parent_task_id: null,
      project: c.project,
      sub_project: c.sub_project,
      kase: { case_no: c.case_no },
    });
  }
  return out;
}

export async function getLiaisonUserPerformance(filters?: {
  projectId?: string;
  userId?: string;
  range?: PerformanceRange;
  /** India dates for range "custom". */
  from?: string;
  to?: string;
}): Promise<
  Result<{
    today: string;
    fromDate: string;
    toDate: string;
    /** Working days in the period (weekly offs and holidays from Settings left out). */
    workingDays: number;
    capacity: number;
    projects: { id: string; name: string }[];
    people: { id: string; name: string }[];
    rows: UserPerformanceRow[];
  }>
> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_PERFORMANCE_VIEW")) {
    return fail("Your role cannot view performance.");
  }

  const today = todayIST();
  let fromDate: string;
  let toDate = today;
  if (filters?.range === "custom" && filters.from && DATE_RE.test(filters.from)) {
    fromDate = filters.from <= today ? filters.from : today;
    toDate = filters.to && DATE_RE.test(filters.to) && filters.to >= fromDate && filters.to <= today ? filters.to : today;
  } else if (filters?.range === "this_month") {
    fromDate = `${today.slice(0, 7)}-01`;
  } else {
    const rangeDays = filters?.range === "quarter" ? 90 : filters?.range === "week" ? 7 : 30;
    fromDate = addDaysYYYYMMDD(today, -(rangeDays - 1)) || today;
  }

  let projQ = supabaseAdmin.from("liaison_projects").select("id, name").eq("is_deleted", false).order("name");
  if (ctx.projectIds) projQ = projQ.in("id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);

  const [extSettings, scopedUsers, { data: projRows }, { data: calRow }] = await Promise.all([
    readExtendedSettingsRaw(),
    getModuleScopedUsers("LIAISON", { includeSuperAdmins: true }),
    projQ,
    supabaseAdmin.from("liaison_settings").select("weekly_off, holidays").eq("id", 1).maybeSingle(),
  ]);

  // Working days in the period, from the calendar in Settings (Sunday off when nothing is set).
  const weeklyOff = new Set(((calRow?.weekly_off as number[] | null) ?? [0]).map(Number));
  const holidays = new Set(((calRow?.holidays as string[] | null) ?? []).map(String));
  let workingDays = 0;
  for (let d = fromDate; d <= toDate; d = addDaysYYYYMMDD(d, 1) || "9999-12-31") {
    if (!weeklyOff.has(new Date(`${d}T12:00:00Z`).getUTCDay()) && !holidays.has(d)) workingDays += 1;
  }
  workingDays = Math.max(1, workingDays);

  const projects = (projRows || []) as { id: string; name: string }[];
  // project and person filters can hold several ids (comma list from the URL)
  const pickProjects = splitList(filters?.projectId).filter((id) => inScope(ctx, id));
  const pickUsers = splitList(filters?.userId);
  const visibleProjectIds = pickProjects.length ? pickProjects : projects.map((p) => p.id);
  const none = ["00000000-0000-0000-0000-000000000000"];

  const projIn = visibleProjectIds.length ? visibleProjectIds : none;
  let tasks: Record<string, unknown>[];
  let dailyLogs: { user_id: string; log_date: string }[];
  let rejections: { requester_id: string }[];
  try {
    [tasks, dailyLogs, rejections] = await Promise.all([
      !LIAISON_TASKS_ENABLED_PERF ? stagesAsPerformanceRows(projIn) : allPages<Record<string, unknown>>((a, b) =>
        supabaseAdmin
          .from("liaison_tasks")
          .select(
            "id, task_no, title, status, priority, project_id, sub_project_id, case_id, owner_id, start_date, due_date, original_end_date, extended_days, extension_count, completed_at, approval_status, parent_task_id, project:liaison_projects(name), sub_project:liaison_sub_projects(name), kase:liaison_cases(case_no)"
          )
          .eq("is_deleted", false)
          .is("parent_task_id", null)
          .in("project_id", projIn)
          .order("id")
          .range(a, b)
      ),
      allPages<{ user_id: string; log_date: string }>((a, b) =>
        supabaseAdmin
          .from("liaison_daily_work_logs")
          .select("user_id, log_date")
          .eq("is_deleted", false)
          .gte("log_date", fromDate)
          .lte("log_date", toDate)
          .in("project_id", projIn)
          .order("id")
          .range(a, b)
      ),
      // Only rejections in these projects and this period count against "approved first time".
      allPages<{ requester_id: string }>((a, b) =>
        supabaseAdmin
          .from("liaison_approval_requests")
          .select("requester_id")
          .eq("status", "Rejected")
          .in("project_id", projIn)
          .gte("created_at", `${fromDate}T00:00:00+05:30`)
          .lte("created_at", `${toDate}T23:59:59+05:30`)
          .order("id")
          .range(a, b)
      ),
    ]);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not read performance data.");
  }

  const weekEnd = addDaysYYYYMMDD(today, 7) || today;
  const capacity = extSettings.user_capacity;
  const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

  const rejectedByUser = new Map<string, number>();
  for (const r of rejections) {
    rejectedByUser.set(String(r.requester_id), (rejectedByUser.get(String(r.requester_id)) || 0) + 1);
  }

  const logDatesByUser = new Map<string, Set<string>>();
  for (const dl of dailyLogs) {
    const uid = String(dl.user_id);
    if (!logDatesByUser.has(uid)) logDatesByUser.set(uid, new Set());
    logDatesByUser.get(uid)!.add(String(dl.log_date));
  }

  const eligibleUsers = scopedUsers.filter((u) => {
    if (pickUsers.length && !pickUsers.includes(u.id)) return false;
    return !pickProjects.length || coversLiaisonProject(u.scope, pickProjects);
  });

  const rows: UserPerformanceRow[] = [];
  for (const u of eligibleUsers) {
    const userTasks = tasks.filter((t) => String(t.owner_id) === u.id);
    const activeTasks = userTasks.filter((t) => String(t.status) !== "Done");
    const closedTasks = userTasks.filter((t) => {
      if (String(t.status) !== "Done") return false;
      const compDate = istDayOf(t.completed_at) || String(t.due_date);
      return compDate >= fromDate && compDate <= toDate;
    });

    if (!userTasks.length && (u.role_code === "STANDARD" || !pickUsers.includes(u.id))) {
      if (!activeTasks.length && !closedTasks.length) continue;
    }

    const highCount = activeTasks.filter((t) => String(t.priority) === "High").length;
    const overdueCount = activeTasks.filter((t) => String(t.due_date) < today).length;
    const dueWeekCount = activeTasks.filter((t) => String(t.due_date) >= today && String(t.due_date) <= weekEnd).length;
    const workload = computeWorkloadBand(activeTasks.length, overdueCount, capacity);

    let origOnTime = 0;
    let apprOnTime = 0;
    let sumTat = 0;
    let sumSla = 0;
    let extCount = 0;
    let extDays = 0;
    const projectMap = new Map<
      string,
      { name: string; closed: number; orig: number; ext: number; breached: number; tat: number; sla: number }
    >();
    const projectNames = new Set<string>();

    for (const t of userTasks) {
      const pn = one(t.project as { name?: string } | null)?.name;
      if (pn) projectNames.add(pn);
    }

    for (const t of closedTasks) {
      const pid = String(t.project_id);
      const pn = one(t.project as { name?: string } | null)?.name || "—";
      const start = String(t.start_date || t.due_date);
      const due = String(t.due_date);
      const origEnd = t.original_end_date ? String(t.original_end_date) : due;
      const comp = istDayOf(t.completed_at) || due;
      const eCount = Number(t.extension_count || 0);
      const eDays = Number(t.extended_days || 0);

      const sla = computeDateSla({
        startDate: start,
        dueDate: due,
        originalEndDate: origEnd,
        extendedDays: eDays,
        completedDate: comp,
        isDone: true,
        today,
      });
      if (sla.label === "On time") origOnTime += 1;
      if (sla.label !== "Breached") apprOnTime += 1;
      sumTat += sla.tatDays;
      sumSla += sla.planDays;
      extCount += eCount;
      extDays += eDays;

      const cur = projectMap.get(pid) || { name: pn, closed: 0, orig: 0, ext: 0, breached: 0, tat: 0, sla: 0 };
      cur.closed += 1;
      if (sla.label === "On time") cur.orig += 1;
      else if (sla.label === "Extended") cur.ext += 1;
      else cur.breached += 1;
      cur.tat += sla.tatDays;
      cur.sla += sla.planDays;
      projectMap.set(pid, cur);
    }

    const totalClosed = closedTasks.length;
    const origSlaPct = totalClosed ? Math.round((origOnTime / totalClosed) * 100) : 0;
    const approvedSlaPct = totalClosed ? Math.round((apprOnTime / totalClosed) * 100) : 0;
    const avgTat = totalClosed ? Number((sumTat / totalClosed).toFixed(1)) : 0;
    const avgSla = totalClosed ? Number((sumSla / totalClosed).toFixed(1)) : 0;
    const rejCount = rejectedByUser.get(u.id) || 0;
    const firstPassPct = totalClosed + rejCount > 0 ? Math.round((totalClosed / (totalClosed + rejCount)) * 100) : 0;
    const loggedDays = logDatesByUser.get(u.id)?.size || 0;
    const dailyLogPct = Math.min(100, Math.round((loggedDays / workingDays) * 100));

    const band: UserPerformanceRow["band"] =
      totalClosed === 0
        ? "No data"
        : approvedSlaPct >= 90 && origSlaPct >= 80
        ? "Exceeds"
        : approvedSlaPct >= 70
        ? "On track"
        : "Needs attention";

    const roleLabelMap: Record<string, string> = {
      LIAISON_ADMIN: "Liaison admin",
      LIAISON_MANAGEMENT: "Management",
      LIAISON_MANAGER: "Liaison manager",
      LIAISON_USER: "Officer",
      LIAISON_EXECUTION: "Execution officer",
      LIAISON_VIEWER: "Viewer",
      SUPER_ADMIN: "Super admin",
      ADMIN: "Admin",
      MANAGEMENT: "Management",
      STANDARD: "Standard user",
    };
    const rawRole = String(u.role_code || "").trim();
    const roleLabel =
      roleLabelMap[rawRole] ||
      (rawRole ? rawRole.toLowerCase().replace(/^liaison_/, "").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "Liaison user");

    rows.push({
      user_id: u.id,
      user_name: u.full_name,
      role_name: roleLabel,
      projects_label: Array.from(projectNames).join(", ") || "—",
      active_count: activeTasks.length,
      capacity,
      high_count: highCount,
      overdue_count: overdueCount,
      due_week_count: dueWeekCount,
      workload,
      completed: totalClosed,
      orig_sla_pct: origSlaPct,
      approved_sla_pct: approvedSlaPct,
      avg_tat: avgTat,
      avg_sla: avgSla,
      ext_count: extCount,
      ext_days: extDays,
      first_pass_pct: firstPassPct,
      daily_log_pct: dailyLogPct,
      orig_on_time: origOnTime,
      appr_on_time: apprOnTime,
      sum_tat: sumTat,
      sum_sla: sumSla,
      rejected_count: rejCount,
      logged_days: loggedDays,
      band,
      active_tasks: activeTasks.map((at) => ({
        id: String(at.id),
        code: LIAISON_TASKS_ENABLED_PERF ? `T-${at.task_no}` : `Stage ${at.task_no}`,
        title: String(at.title),
        project_name: one(at.project as { name?: string } | null)?.name || "—",
        sub_project_name: one(at.sub_project as { name?: string } | null)?.name || null,
        case_no: one(at.kase as { case_no?: string } | null)?.case_no || null,
        priority: String(at.priority),
        due_date: String(at.due_date),
        status: String(at.status),
      })),
      breakdown: Array.from(projectMap.entries()).map(([pid, v]) => ({
        project_id: pid,
        project_name: v.name,
        closed: v.closed,
        orig_on_time: v.orig,
        extended: v.ext,
        breached: v.breached,
        avg_tat: v.closed ? Number((v.tat / v.closed).toFixed(1)) : 0,
        avg_sla: v.closed ? Number((v.sla / v.closed).toFixed(1)) : 0,
      })),
    });
  }

  return ok({
    today,
    fromDate,
    toDate,
    workingDays,
    capacity,
    projects,
    // People who can work in the chosen project, for the Person filter.
    people: scopedUsers
      .filter((u) => !pickProjects.length || coversLiaisonProject(u.scope, pickProjects))
      .map((u) => ({ id: u.id, name: u.full_name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    rows: rows.sort((a, b) => b.active_count - a.active_count || b.completed - a.completed),
  });
}

/* ------------------------------------------------------------------ */
/* Smart Daily Tracker: Open Task Quick-Update, Carry-Forward & Batch */
/* ------------------------------------------------------------------ */

export interface QuickOpenTaskOption {
  task_id: string;
  task_no: number;
  title: string;
  task_type: string;
  project_id: string;
  project_name: string;
  sub_project_id: string | null;
  sub_project_name: string | null;
  case_id: string | null;
  case_no: string | null;
  stage_id: string | null;
  stage_seq: number | null;
  stage_name: string | null;
  authority_id: string | null;
  status_id: string | null;
  status: string;
  priority_id: string | null;
  priority: string;
  start_date: string;
  due_date: string;
  description: string | null;
  already_logged?: boolean;
  existing_first_half?: string | null;
  existing_second_half?: string | null;
}

export interface CarryForwardLogOption {
  log_id: string;
  last_log_date: string;
  task_id: string | null;
  task_no: number | null;
  activity_title: string;
  activity_type: string;
  project_id: string;
  project_name: string;
  sub_project_id: string | null;
  sub_project_name: string | null;
  case_id: string | null;
  case_no: string | null;
  stage_id: string | null;
  stage_seq: number | null;
  stage_name: string | null;
  status_id: string | null;
  status: string;
  priority_id: string | null;
  priority: string;
  start_date: string | null;
  due_date: string | null;
  notes: string | null;
}

export async function getDailyTrackerQuickOptions(targetDate?: string, forUserId?: string): Promise<
  Result<{
    /** whose open tasks these are */
    who: string;
    today: string;
    openTasks: QuickOpenTaskOption[];
    carryForwardLogs: CarryForwardLogOption[];
    carrySourceDate: string | null;
  }>
> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_VIEW")) return fail("Your role cannot view Daily Tracker.");

  const currentDay = todayIST();
  const validTarget = targetDate && DATE_RE.test(targetDate) && targetDate <= currentDay ? targetDate : currentDay;
  const today = validTarget;
  // A manager can open Quick update for someone on the team (the save already allows it). Others: their own.
  const canAny = hasPerm(ctx, "LIAISON_CASE_EDIT") || hasPerm(ctx, "LIAISON_MANAGE");
  const who = forUserId && canAny && UUID_RE.test(forUserId) ? forUserId : ctx.userId;
  const [statusesRes, tasksRes, todayLogsRes, prevLogsRes] = await Promise.all([
    supabaseAdmin.from("liaison_task_statuses").select("id, name, category").eq("is_deleted", false),
    supabaseAdmin
      .from("liaison_tasks")
      .select(
        "id, task_no, title, description, task_type, priority, priority_id, status, status_id, project_id, sub_project_id, case_id, stage_id, authority_id, owner_id, co_owner_ids, start_date, due_date, project:liaison_projects(name), sub_project:liaison_sub_projects(name), kase:liaison_cases(case_no), stage:liaison_case_stages!liaison_tasks_stage_id_fkey(seq, name)"
      )
      .eq("is_deleted", false)
      .is("parent_task_id", null)
      // only this person's tasks: before, the first 500 tasks of every project were read and then filtered,
      // so people with later due dates could see an empty list (21 Dec 2026)
      .or(`owner_id.eq.${who},co_owner_ids.cs.{${who}}`)
      .order("due_date", { ascending: true })
      .limit(1000),
    supabaseAdmin
      .from("liaison_daily_work_logs")
      .select("id, task_id, activity_title, project_id, first_half_log, second_half_log")
      .eq("log_date", today)
      .eq("user_id", who)
      .eq("is_deleted", false),
    supabaseAdmin
      .from("liaison_daily_work_logs")
      .select(
        "id, log_date, task_id, activity_title, activity_type, status, status_id, priority, priority_id, project_id, sub_project_id, case_id, stage_id, start_date, due_date, notes, project:liaison_projects(name), sub_project:liaison_sub_projects(name), kase:liaison_cases(case_no), stage:liaison_case_stages(seq, name), task:liaison_tasks(task_no)"
      )
      .eq("user_id", ctx.userId)
      .eq("is_deleted", false)
      .lt("log_date", today)
      .order("log_date", { ascending: false })
      .limit(40),
  ]);

  const doneStatusIds = new Set(
    (statusesRes.data || [])
      .filter((s) => s.category === "Done" || s.name === "Done" || s.name === "Cancelled")
      .map((s) => String(s.id))
  );
  const existingByTaskId = new Map<string, any>();
  for (const l of todayLogsRes.data || []) {
    if (l.task_id) existingByTaskId.set(String(l.task_id), l);
  }
  const loggedTaskIdsToday = new Set(Array.from(existingByTaskId.keys()));
  const loggedTitleToday = new Set(
    (todayLogsRes.data || []).map((l) => `${l.project_id}::${String(l.activity_title || "").trim().toLowerCase()}`)
  );

  const openTasks: QuickOpenTaskOption[] = [];
  for (const t of tasksRes.data || []) {
    const pid = String(t.project_id);
    if (!inScope(ctx, pid)) continue;
    const coOwners = Array.isArray(t.co_owner_ids) ? (t.co_owner_ids as string[]) : [];
    const mine = t.owner_id === who || coOwners.includes(who);
    if (!mine) continue;
    const isClosed =
      (t.status_id && doneStatusIds.has(String(t.status_id))) ||
      t.status === "Done" ||
      t.status === "Cancelled";
    if (isClosed) continue;

    const existingToday = existingByTaskId.get(String(t.id));

    const proj = Array.isArray(t.project) ? t.project[0] : (t.project as { name?: string } | null);
    const sub = Array.isArray(t.sub_project) ? t.sub_project[0] : (t.sub_project as { name?: string } | null);
    const kase = Array.isArray(t.kase) ? t.kase[0] : (t.kase as { case_no?: string } | null);
    const sg = Array.isArray(t.stage) ? t.stage[0] : (t.stage as { seq?: number; name?: string } | null);

    openTasks.push({
      task_id: String(t.id),
      task_no: Number(t.task_no),
      title: String(t.title),
      task_type: String(t.task_type || "Other"),
      project_id: pid,
      project_name: proj?.name || "—",
      sub_project_id: t.sub_project_id ? String(t.sub_project_id) : null,
      sub_project_name: sub?.name || null,
      case_id: t.case_id ? String(t.case_id) : null,
      case_no: kase?.case_no || null,
      stage_id: t.stage_id ? String(t.stage_id) : null,
      stage_seq: sg?.seq !== undefined ? Number(sg.seq) : null,
      stage_name: sg?.name || null,
      authority_id: t.authority_id ? String(t.authority_id) : null,
      status_id: t.status_id ? String(t.status_id) : null,
      status: String(t.status || "Open"),
      priority_id: t.priority_id ? String(t.priority_id) : null,
      priority: String(t.priority || "Medium"),
      start_date: String(t.start_date || today),
      due_date: String(t.due_date || today),
      description: t.description ? String(t.description) : null,
      already_logged: Boolean(existingToday),
      existing_first_half: existingToday?.first_half_log ? String(existingToday.first_half_log) : null,
      existing_second_half: existingToday?.second_half_log ? String(existingToday.second_half_log) : null,
    });
  }

  const prevRows = prevLogsRes.data || [];
  // A log keeps the status it had that day; the task may be done or deleted since. Check the task now.
  const prevTaskIds = Array.from(new Set(prevRows.map((l) => (l.task_id ? String(l.task_id) : "")).filter(Boolean)));
  const { data: prevTasksNow } = prevTaskIds.length
    ? await supabaseAdmin.from("liaison_tasks").select("id, status, status_id, is_deleted").in("id", prevTaskIds)
    : { data: [] as { id: string; status: string | null; status_id: string | null; is_deleted: boolean }[] };
  const closedTaskNow = new Set(
    (prevTasksNow || [])
      .filter((t) => t.is_deleted || (t.status_id && doneStatusIds.has(String(t.status_id))) || t.status === "Done" || t.status === "Cancelled")
      .map((t) => String(t.id))
  );
  const carrySourceDate = prevRows.length ? String(prevRows[0].log_date) : null;
  const carryForwardLogs: CarryForwardLogOption[] = [];
  if (carrySourceDate) {
    for (const l of prevRows) {
      if (String(l.log_date) !== carrySourceDate) continue;
      const pid = String(l.project_id);
      if (!inScope(ctx, pid)) continue;
      const isClosed =
        (l.status_id && doneStatusIds.has(String(l.status_id))) ||
        l.status === "Done" ||
        l.status === "Cancelled";
      if (isClosed) continue;
      if (l.task_id && closedTaskNow.has(String(l.task_id))) continue;
      if (l.task_id && loggedTaskIdsToday.has(String(l.task_id))) continue;
      const titleKey = `${pid}::${String(l.activity_title || "").trim().toLowerCase()}`;
      if (!l.task_id && loggedTitleToday.has(titleKey)) continue;

      const proj = Array.isArray(l.project) ? l.project[0] : (l.project as { name?: string } | null);
      const sub = Array.isArray(l.sub_project) ? l.sub_project[0] : (l.sub_project as { name?: string } | null);
      const kase = Array.isArray(l.kase) ? l.kase[0] : (l.kase as { case_no?: string } | null);
      const sg = Array.isArray(l.stage) ? l.stage[0] : (l.stage as { seq?: number; name?: string } | null);
      const tMeta = Array.isArray(l.task) ? l.task[0] : (l.task as { task_no?: number } | null);

      carryForwardLogs.push({
        log_id: String(l.id),
        last_log_date: carrySourceDate,
        task_id: l.task_id ? String(l.task_id) : null,
        task_no: tMeta?.task_no ? Number(tMeta.task_no) : null,
        activity_title: String(l.activity_title),
        activity_type: String(l.activity_type || "Other"),
        project_id: pid,
        project_name: proj?.name || "—",
        sub_project_id: l.sub_project_id ? String(l.sub_project_id) : null,
        sub_project_name: sub?.name || null,
        case_id: l.case_id ? String(l.case_id) : null,
        case_no: kase?.case_no || null,
        stage_id: l.stage_id ? String(l.stage_id) : null,
        stage_seq: sg?.seq !== undefined ? Number(sg.seq) : null,
        stage_name: sg?.name || null,
        status_id: l.status_id ? String(l.status_id) : null,
        status: String(l.status || "Open"),
        priority_id: l.priority_id ? String(l.priority_id) : null,
        priority: String(l.priority || "Medium"),
        start_date: l.start_date ? String(l.start_date) : null,
        due_date: l.due_date ? String(l.due_date) : null,
        notes: l.notes ? String(l.notes) : null,
      });
    }
  }

  // carry forward is always your own logs: when looking at someone else, leave it empty
  return ok({ who, today, openTasks, carryForwardLogs: who === ctx.userId ? carryForwardLogs : [], carrySourceDate });
}

export async function quickLogOpenTasksBatch(
  items: {
    task_id: string;
    status_id?: string | null;
    first_half_log?: string;
    second_half_log?: string;
    notes?: string;
  }[],
  targetDate?: string
): Promise<Result<{ logged: number; skipped: string[] }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_CREATE") && !hasPerm(ctx, "LIAISON_TASK_CREATE") && !hasPerm(ctx, "LIAISON_DAILY_TRACKER_EDIT")) {
    return fail("Your role cannot log daily activities.");
  }
  if (!Array.isArray(items) || !items.length) return fail("Select at least one open task.");

  // Work is always logged on today (India), the same lock as Log activity: no back-dated logs.
  void targetDate;
  const today = todayIST();
  const taskIds = Array.from(new Set(items.map((i) => i.task_id).filter((id) => id && UUID_RE.test(id))));
  const [{ data: statusRows }, { data: existingToday }] = await Promise.all([
    supabaseAdmin.from("liaison_task_statuses").select("id, name, category").eq("is_deleted", false),
    supabaseAdmin
      .from("liaison_daily_work_logs")
      .select("id, task_id, user_id, first_half_log, second_half_log, notes, approval_status")
      .eq("log_date", today)
      .in("task_id", taskIds.length ? taskIds : ["00000000-0000-0000-0000-000000000000"])
      .eq("is_deleted", false),
  ]);
  const statusMap = new Map((statusRows || []).map((s) => [String(s.id), s]));
  // Today's log for a task and person, so a second update merges into it instead of adding a row.
  const existingByKey = new Map<string, any>();
  for (const r of existingToday || []) {
    if (r.task_id) existingByKey.set(`${r.task_id}|${r.user_id}`, r);
  }
  const canAny = hasPerm(ctx, "LIAISON_CASE_EDIT") || hasPerm(ctx, "LIAISON_MANAGE");
  const nowIso = new Date().toISOString();
  let logged = 0;
  const skipped: string[] = [];

  for (const item of items) {
    if (!item.task_id) continue;
    const { data: t } = await supabaseAdmin
      .from("liaison_tasks")
      .select("*")
      .eq("id", item.task_id)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!t || !inScope(ctx, String(t.project_id))) continue;
    const coOwners = Array.isArray(t.co_owner_ids) ? (t.co_owner_ids as string[]).map(String) : [];
    const isOwner = t.owner_id === ctx.userId || t.created_by === ctx.userId || coOwners.includes(ctx.userId);
    if (!canAny && !isOwner) {
      skipped.push(`T-${t.task_no}: you can only update tasks you own or co-own.`);
      continue;
    }

    const statusObj = (item.status_id ? statusMap.get(item.status_id) : null) || (t.status_id ? statusMap.get(String(t.status_id)) : null);
    const statusName = statusObj?.name || String(t.status || "Open");
    const statusIdVal = statusObj?.id ? String(statusObj.id) : t.status_id ? String(t.status_id) : null;
    const isDone = statusObj?.category === "Done" || statusName === "Done";

    const blocker = await taskStatusChangeBlocker(t, statusName, statusObj?.category ? String(statusObj.category) : null);
    if (blocker) {
      skipped.push(blocker);
      continue;
    }

    const logUserId = loggerFor(ctx.userId, t);
    const existingLog = existingByKey.get(`${item.task_id}|${logUserId}`);
    if (existingLog && isSignOffLocked(existingLog.approval_status) && !hasPerm(ctx, "LIAISON_MANAGE")) {
      skipped.push(`T-${t.task_no}: today's log is already sent for sign-off.`);
      continue;
    }
    const firstHalf =
      item.first_half_log !== undefined
        ? String(item.first_half_log || "").trim().slice(0, 2000) || null
        : existingLog?.first_half_log ?? null;
    const secondHalf =
      item.second_half_log !== undefined
        ? String(item.second_half_log || "").trim().slice(0, 2000) || null
        : existingLog?.second_half_log ?? null;
    const cleanNotes =
      item.notes !== undefined
        ? String(item.notes || "").trim() || null
        : existingLog?.notes ?? (String(t.description || "").trim() || null);

    if (existingLog) {
      const { error: updErr } = await supabaseAdmin
        .from("liaison_daily_work_logs")
        .update({
          status: statusName,
          status_id: statusIdVal,
          completed_at: isDone ? nowIso : null,
          first_half_log: firstHalf,
          second_half_log: secondHalf,
          notes: cleanNotes,
          updated_by: ctx.userId,
          updated_at: nowIso,
        })
        .eq("id", existingLog.id);
      if (updErr) return fail(updErr.message);
    } else {
      const { error: insErr } = await supabaseAdmin.from("liaison_daily_work_logs").insert({
        log_date: today,
        user_id: logUserId,
        project_id: String(t.project_id),
        sub_project_id: t.sub_project_id || null,
        task_id: t.id,
        case_id: t.case_id || null,
        stage_id: t.stage_id || null,
        activity_title: String(t.title),
        activity_type: String(t.task_type || "Other"),
        status: statusName,
        status_id: statusIdVal,
        priority: String(t.priority || "Medium"),
        priority_id: t.priority_id || null,
        start_date: t.start_date || today,
        due_date: t.due_date || today,
        completed_at: isDone ? nowIso : null,
        approval_status: "Draft",
        notes: cleanNotes,
        ...(firstHalf ? { first_half_log: firstHalf } : {}),
        ...(secondHalf ? { second_half_log: secondHalf } : {}),
        created_by: ctx.userId,
        updated_by: ctx.userId,
      });
      if (insErr) return fail(insErr.message);
    }

    // Sync status back to liaison_tasks if changed
    if (statusIdVal !== (t.status_id ? String(t.status_id) : null) || statusName !== t.status) {
      await supabaseAdmin
        .from("liaison_tasks")
        .update({
          status: statusName,
          status_id: statusIdVal,
          completed_at: isDone ? nowIso : null,
          completed_by: isDone ? ctx.userId : null,
          updated_by: ctx.userId,
          updated_at: nowIso,
        })
        .eq("id", t.id);

      await supabaseAdmin.from("liaison_task_audit_logs").insert({
        task_id: t.id,
        task_no: t.task_no,
        action: "Status changed",
        field_name: "status",
        field_label: "Status",
        old_display: String(t.status || "Open"),
        new_display: statusName,
        actor_id: ctx.userId,
        actor_name: ctx.name,
        actor_email: ctx.email,
        actor_role: ctx.roleName,
        source: "Web",
      });

      if (t.stage_id) {
        const syncedStage = await syncLiaisonStageStatusFromTask(ctx, {
          id: String(t.id),
          stage_id: String(t.stage_id),
          status: statusName,
          status_category: statusObj?.category ? String(statusObj.category) : null,
          reviewer_id: t.reviewer_id ? String(t.reviewer_id) : null,
        });
        if (syncedStage) {
          revalidatePath(`/liaison/cases/${syncedStage.case_id}`);
          revalidatePath("/liaison/milestones");
        }
      }
    }
    logged += 1;
  }

  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/tasks");
  revalidatePath("/liaison/performance");
  revalidatePath("/liaison");
  if (!logged && skipped.length) return fail(skipped.join(" "));
  return ok({ logged, skipped });
}

export async function carryForwardYesterdayLogs(logIds: string[]): Promise<Result<{ copied: number }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_CREATE") && !hasPerm(ctx, "LIAISON_TASK_CREATE")) {
    return fail("Your role cannot log daily activities.");
  }
  if (!Array.isArray(logIds) || !logIds.length) return fail("Select at least one activity to carry forward.");

  const today = todayIST();
  const [{ data: sourceRows, error }, { data: existingToday }] = await Promise.all([
    supabaseAdmin
      .from("liaison_daily_work_logs")
      .select("*")
      .in("id", logIds)
      .eq("user_id", ctx.userId)
      .eq("is_deleted", false),
    supabaseAdmin
      .from("liaison_daily_work_logs")
      .select("task_id, project_id, activity_title")
      .eq("log_date", today)
      .eq("user_id", ctx.userId)
      .eq("is_deleted", false),
  ]);
  if (error) return fail(error.message);

  const todayTaskIds = new Set((existingToday || []).map((r) => String(r.task_id || "")).filter(Boolean));
  const todayTitles = new Set(
    (existingToday || []).map((r) => `${r.project_id}::${String(r.activity_title || "").trim().toLowerCase()}`)
  );

  const srcTaskIds = Array.from(new Set((sourceRows || []).map((r) => (r.task_id ? String(r.task_id) : "")).filter(Boolean)));
  const { data: srcTasks } = srcTaskIds.length
    ? await supabaseAdmin.from("liaison_tasks").select("id, status, is_deleted").in("id", srcTaskIds)
    : { data: [] as { id: string; status: string | null; is_deleted: boolean }[] };
  const goneOrDone = new Set((srcTasks || []).filter((t) => t.is_deleted || t.status === "Done" || t.status === "Cancelled").map((t) => String(t.id)));

  let copied = 0;
  for (const src of sourceRows || []) {
    if (!inScope(ctx, String(src.project_id))) continue;
    if (src.task_id && goneOrDone.has(String(src.task_id))) continue;
    if (src.task_id && todayTaskIds.has(String(src.task_id))) continue;
    const tKey = `${src.project_id}::${String(src.activity_title || "").trim().toLowerCase()}`;
    if (!src.task_id && todayTitles.has(tKey)) continue;

    const { error: insErr } = await supabaseAdmin.from("liaison_daily_work_logs").insert({
      log_date: today,
      user_id: ctx.userId,
      project_id: src.project_id,
      sub_project_id: src.sub_project_id || null,
      task_id: src.task_id || null,
      case_id: src.case_id || null,
      stage_id: src.stage_id || null,
      activity_title: src.activity_title,
      activity_type: src.activity_type,
      status: src.status,
      status_id: src.status_id || null,
      priority: src.priority,
      priority_id: src.priority_id || null,
      start_date: src.start_date || today,
      due_date: src.due_date || today,
      approval_status: "Draft",
      notes: src.notes || null,
      created_by: ctx.userId,
      updated_by: ctx.userId,
    });
    if (insErr) return fail(insErr.message);
    if (src.task_id) todayTaskIds.add(String(src.task_id));
    todayTitles.add(tKey);
    copied += 1;
  }

  revalidatePath("/liaison/daily-tracker");
  return ok({ copied });
}

export async function createDailyActivitiesBatch(
  rows: Parameters<typeof createDailyActivity>[0][]
): Promise<Result<{ created: number; taskNos: number[] }>> {
  if (!Array.isArray(rows) || !rows.length) return fail("Add at least one activity row.");
  const taskNos: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    const res = await createDailyActivity(rows[i]);
    if (!res.success) return fail(`Row ${i + 1}: ${res.error}`);
    taskNos.push(res.data.task_no);
  }
  return ok({ created: taskNos.length, taskNos });
}

export async function updateDailyWorkHalfLogs(
  rowId: string,
  input: { first_half_log?: string; second_half_log?: string; status_id?: string | null; log_date?: string }
): Promise<Result<{ id: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");

  // Fix 2: clicking 1st/2nd half directly on an auto-surfaced open task logs today/selected date seamlessly
  if (rowId.startsWith("task:")) {
    const taskId = rowId.slice(5);
    const res = await quickLogOpenTasksBatch(
      [
        {
          task_id: taskId,
          status_id: input.status_id,
          first_half_log: input.first_half_log,
          second_half_log: input.second_half_log,
        },
      ],
      input.log_date
    );
    if (!res.success) return fail(res.error);
    return ok({ id: taskId });
  }

  const { data: log } = await supabaseAdmin
    .from("liaison_daily_work_logs")
    .select("id, project_id, case_id, stage_id, user_id, created_by, status_id, log_date")
    .eq("id", rowId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!log || !inScope(ctx, String(log.project_id))) return fail("Activity log not found.");

  const passedDeadline = await checkParentDeadlinePassed(log.case_id, log.stage_id);
  if (passedDeadline) {
    return fail(`Parent deadline passed (${passedDeadline}) — this activity is view only and cannot be edited.`);
  }

  const canAny = hasPerm(ctx, "LIAISON_CASE_EDIT") || hasPerm(ctx, "LIAISON_MANAGE");
  const isOwner = log.user_id === ctx.userId || log.created_by === ctx.userId;
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_EDIT")) return fail("Your role cannot edit daily work logs.");
  if (!canAny && !isOwner) return fail("You can only edit your own daily logs.");

  const patch: Record<string, unknown> = {
    first_half_log: String(input.first_half_log || "").trim().slice(0, 2000) || null,
    second_half_log: String(input.second_half_log || "").trim().slice(0, 2000) || null,
    updated_by: ctx.userId,
    updated_at: new Date().toISOString(),
  };

  if (input.status_id && input.status_id !== log.status_id) {
    const res = await updateDailyTrackerStatus(rowId, input.status_id, String(log.log_date));
    if (!res.success) return fail(res.error);
  }

  const { error } = await supabaseAdmin.from("liaison_daily_work_logs").update(patch).eq("id", rowId);
  if (error) return fail(error.message);
  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/performance");
  return ok({ id: rowId });
}

export async function updateDailyActivity(
  rowId: string,
  input: {
    activity_title: string;
    activity_type?: string;
    priority_id?: string | null;
    status_id?: string | null;
    start_date?: string | null;
    due_date?: string | null;
    notes?: string | null;
    first_half_log?: string | null;
    second_half_log?: string | null;
    log_date?: string;
  }
): Promise<Result<{ id: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");

  if (rowId.startsWith("task:")) {
    const taskId = rowId.slice(5);
    const res = await quickLogOpenTasksBatch(
      [
        {
          task_id: taskId,
          status_id: input.status_id,
          first_half_log: input.first_half_log || "",
          second_half_log: input.second_half_log || "",
          notes: input.notes || undefined,
        },
      ],
      input.log_date
    );
    if (!res.success) return fail(res.error);
    return ok({ id: taskId });
  }

  const { data: log } = await supabaseAdmin
    .from("liaison_daily_work_logs")
    .select("id, project_id, case_id, stage_id, task_id, user_id, created_by, approval_status, activity_type, priority, priority_id, status_id, start_date, due_date, log_date")
    .eq("id", rowId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!log || !inScope(ctx, String(log.project_id))) return fail("Activity log not found.");

  const passedDeadline = await checkParentDeadlinePassed(log.case_id, log.stage_id);
  if (passedDeadline) {
    return fail(`Parent deadline passed (${passedDeadline}) — this activity is view only and cannot be edited.`);
  }

  const canAny = hasPerm(ctx, "LIAISON_CASE_EDIT") || hasPerm(ctx, "LIAISON_MANAGE");
  const isOwner = log.user_id === ctx.userId || log.created_by === ctx.userId;
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_EDIT")) return fail("Your role cannot edit daily work logs.");
  if (!canAny && !isOwner) return fail("You can only edit your own daily logs.");
  if (isSignOffLocked(log.approval_status) && !hasPerm(ctx, "LIAISON_MANAGE")) {
    return fail(log.approval_status === "Approved" ? "This log is already signed off, so it can no longer be changed." : "This log is waiting for sign-off. Ask the approver to send it back before you change it.");
  }

  const title = String(input.activity_title || "").trim();
  if (!title) return fail("Activity title is required.");

  const actType = (TASK_TYPES as readonly string[]).includes(String(input.activity_type || ""))
    ? String(input.activity_type)
    : String(log.activity_type || "Other");

  let prioId = log.priority_id ? String(log.priority_id) : null;
  let prioName = String(log.priority || "Medium");
  if (input.priority_id) {
    const { data: pRow } = await supabaseAdmin
      .from("liaison_task_priorities")
      .select("id, name")
      .eq("id", input.priority_id)
      .eq("is_deleted", false)
      .maybeSingle();
    if (pRow) {
      prioId = String(pRow.id);
      prioName = String(pRow.name);
    }
  }

  let nextStart = String(log.start_date);
  let nextDue = String(log.due_date);
  if (!log.task_id) {
    if (input.start_date && DATE_RE.test(input.start_date)) nextStart = input.start_date;
    if (input.due_date && DATE_RE.test(input.due_date)) nextDue = input.due_date;
    if (nextDue < nextStart) return fail("Due date cannot be before start date.");
  }

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {
    activity_title: title,
    activity_type: actType,
    priority: prioName,
    priority_id: prioId,
    start_date: nextStart,
    due_date: nextDue,
    notes: String(input.notes || "").trim().slice(0, 2000) || null,
    first_half_log: String(input.first_half_log || "").trim().slice(0, 2000) || null,
    second_half_log: String(input.second_half_log || "").trim().slice(0, 2000) || null,
    updated_by: ctx.userId,
    updated_at: nowIso,
  };

  if (input.status_id && input.status_id !== log.status_id) {
    const stRes = await updateDailyTrackerStatus(rowId, input.status_id, String(log.log_date));
    if (!stRes.success) return fail(stRes.error);
  }

  const { error } = await supabaseAdmin.from("liaison_daily_work_logs").update(patch).eq("id", rowId);
  if (error) return fail(error.message);

  // Sync updated title / priority to linked Liaison Task if user also holds LIAISON_TASK_EDIT
  if (log.task_id && hasPerm(ctx, "LIAISON_TASK_EDIT")) {
    await supabaseAdmin
      .from("liaison_tasks")
      .update({
        title,
        task_type: actType,
        priority: prioName,
        priority_id: prioId,
        updated_by: ctx.userId,
        updated_at: nowIso,
      })
      .eq("id", String(log.task_id))
      .eq("is_deleted", false);
  }

  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/tasks");
  revalidatePath("/liaison/performance");
  return ok({ id: rowId });
}

export async function deleteDailyActivity(rowId: string): Promise<Result<{ id: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (rowId.startsWith("task:")) return fail("Open the task record to delete a milestone/project task.");

  const { data: log } = await supabaseAdmin
    .from("liaison_daily_work_logs")
    .select("id, project_id, case_id, stage_id, user_id, created_by, approval_status")
    .eq("id", rowId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!log || !inScope(ctx, String(log.project_id))) return fail("Activity log not found.");

  const passedDeadline = await checkParentDeadlinePassed(log.case_id, log.stage_id);
  if (passedDeadline) {
    return fail(`Parent deadline passed (${passedDeadline}) — this activity is view only and cannot be deleted.`);
  }

  const canDeleteAny = hasPerm(ctx, "LIAISON_CASE_DELETE") || hasPerm(ctx, "LIAISON_MANAGE");
  const isOwner = log.user_id === ctx.userId || log.created_by === ctx.userId;
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_DELETE")) return fail("Your role cannot delete daily work logs.");
  if (!canDeleteAny && !isOwner) return fail("You can only delete your own daily logs.");
  if (isSignOffLocked(log.approval_status) && !hasPerm(ctx, "LIAISON_MANAGE")) {
    return fail(log.approval_status === "Approved" ? "This log is already signed off, so it cannot be deleted." : "This log is waiting for sign-off, so it cannot be deleted now.");
  }

  const { error } = await supabaseAdmin
    .from("liaison_daily_work_logs")
    .update({ is_deleted: true, updated_by: ctx.userId, updated_at: new Date().toISOString() })
    .eq("id", rowId);
  if (error) return fail(error.message);

  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/performance");
  return ok({ id: rowId });
}

export async function getLiaisonPerformanceTimeline(filters?: {
  range?: "7d" | "30d" | "90d" | "this_month" | "custom";
  from?: string;
  to?: string;
  month?: string;
  projectId?: string;
  userId?: string;
}): Promise<
  Result<{
    range: "7d" | "30d" | "90d" | "this_month" | "custom";
    month: string;
    fromDate: string;
    toDate: string;
    days: string[];
    logs: import("@/lib/liaison/constants").LiaisonPerformanceTimelineLog[];
  }>
> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_PERFORMANCE_VIEW")) {
    return fail("Your role cannot view performance.");
  }

  const today = todayIST();
  const isIsoDate = (v?: string) => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));
  const addDays = (iso: string, delta: number) => {
    const dt = new Date(`${iso}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + delta);
    return dt.toISOString().slice(0, 10);
  };

  const rawMonth = String(filters?.month || "").trim();
  const validRange =
    filters?.range === "7d" ||
    filters?.range === "30d" ||
    filters?.range === "90d" ||
    filters?.range === "this_month" ||
    filters?.range === "custom"
      ? filters.range
      : /^\d{4}-\d{2}$/.test(rawMonth)
      ? "this_month"
      : "7d";

  let fromDate: string;
  let toDate: string;
  const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : today.slice(0, 7);

  if (validRange === "custom" && isIsoDate(filters?.from) && isIsoDate(filters?.to)) {
    const a = filters!.from as string;
    const b = filters!.to as string;
    fromDate = a <= b ? a : b;
    toDate = a <= b ? b : a;
  } else if (validRange === "this_month") {
    const [yr, mo] = month.split("-").map(Number);
    const lastDay = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
    fromDate = `${month}-01`;
    toDate = `${month}-${String(lastDay).padStart(2, "0")}`;
  } else if (validRange === "90d") {
    fromDate = addDays(today, -89);
    toDate = today;
  } else if (validRange === "30d") {
    fromDate = addDays(today, -29);
    toDate = today;
  } else {
    fromDate = addDays(today, -6);
    toDate = today;
  }

  const days: string[] = [];
  let cursor = fromDate;
  while (cursor <= toDate && days.length < 366) {
    days.push(cursor);
    cursor = addDays(cursor, 1);
  }

  let q = supabaseAdmin
    .from("liaison_daily_work_logs")
    .select(
      "id, log_date, user_id, project_id, sub_project_id, case_id, stage_id, task_id, activity_title, activity_type, status, notes, first_half_log, second_half_log, created_at"
    )
    .gte("log_date", fromDate)
    .lte("log_date", toDate)
    .eq("is_deleted", false)
    .order("log_date", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(2000);

  if (ctx.projectIds) {
    q = q.in("project_id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);
  }
  const pickProjects = splitList(filters?.projectId);
  const pickUsers = splitList(filters?.userId);
  if (pickProjects.length) q = q.in("project_id", pickProjects);
  if (pickUsers.length) q = q.in("user_id", pickUsers);

  const { data: rawLogs, error } = await q;
  if (error) return fail(error.message);
  const rows = rawLogs || [];

  const projIds = Array.from(new Set(rows.map((r) => String(r.project_id)).filter(Boolean)));
  const subProjIds = Array.from(new Set(rows.map((r) => r.sub_project_id).filter(Boolean) as string[]));
  const caseIds = Array.from(new Set(rows.map((r) => r.case_id).filter(Boolean) as string[]));
  const stageIds = Array.from(new Set(rows.map((r) => r.stage_id).filter(Boolean) as string[]));
  const taskIds = Array.from(new Set(rows.map((r) => r.task_id).filter(Boolean) as string[]));

  const [scopedUsers, pRes, spRes, cRes, sgRes, tRes] = await Promise.all([
    getModuleScopedUsers("LIAISON", { includeSuperAdmins: true }),
    projIds.length
      ? supabaseAdmin.from("liaison_projects").select("id, name").in("id", projIds)
      : Promise.resolve({ data: [] as any[] }),
    subProjIds.length
      ? supabaseAdmin.from("liaison_sub_projects").select("id, name").in("id", subProjIds)
      : Promise.resolve({ data: [] as any[] }),
    caseIds.length
      ? supabaseAdmin.from("liaison_cases").select("id, case_no").in("id", caseIds)
      : Promise.resolve({ data: [] as any[] }),
    stageIds.length
      ? supabaseAdmin.from("liaison_case_stages").select("id, seq, name").in("id", stageIds)
      : Promise.resolve({ data: [] as any[] }),
    taskIds.length
      ? supabaseAdmin.from("liaison_tasks").select("id, task_no").in("id", taskIds)
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const origins = await loadTaskOrigins(taskIds, new Map(rows.filter((r) => r.task_id).map((r) => [String(r.task_id), r.stage_id ? String(r.stage_id) : null])));
  const userMap = new Map(scopedUsers.map((u) => [String(u.id), String(u.full_name || "Officer")]));
  const projMap = new Map((pRes.data || []).map((p: any) => [String(p.id), String(p.name || "—")]));
  const subProjMap = new Map((spRes.data || []).map((s: any) => [String(s.id), String(s.name)]));
  const caseMap = new Map((cRes.data || []).map((c: any) => [String(c.id), String(c.case_no)]));
  const stageMap = new Map((sgRes.data || []).map((g: any) => [String(g.id), { seq: g.seq, name: g.name }]));
  const taskNoMap = new Map((tRes.data || []).map((t: any) => [String(t.id), Number(t.task_no)]));

  const logs = rows.map((r: any) => {
    const sg = r.stage_id ? stageMap.get(String(r.stage_id)) : undefined;
    return {
      id: String(r.id),
      origin: r.task_id ? origins.get(String(r.task_id)) || "task" : "none",
      log_date: String(r.log_date),
      user_id: String(r.user_id),
      user_name: userMap.get(String(r.user_id)) || "Officer",
      project_id: String(r.project_id),
      project_name: projMap.get(String(r.project_id)) || "—",
      sub_project_name: r.sub_project_id ? subProjMap.get(String(r.sub_project_id)) || null : null,
      case_id: r.case_id ? String(r.case_id) : null,
      case_no: r.case_id ? caseMap.get(String(r.case_id)) || null : null,
      stage_seq: sg?.seq !== undefined ? Number(sg.seq) : null,
      stage_name: sg?.name ? String(sg.name) : null,
      task_id: r.task_id ? String(r.task_id) : null,
      task_no: r.task_id ? taskNoMap.get(String(r.task_id)) ?? null : null,
      activity_title: String(r.activity_title || "Untitled activity"),
      activity_type: String(r.activity_type || "Other"),
      status: String(r.status || "Open"),
      notes: r.notes ? String(r.notes) : null,
      first_half_log: r.first_half_log ? String(r.first_half_log) : null,
      second_half_log: r.second_half_log ? String(r.second_half_log) : null,
    };
  });

  return ok({ range: validRange, month, fromDate, toDate, days, logs });
}

/* ------------------------------------------------------------------ */
/* Quick 2-Mode Daily Activity (Task-Based vs General Activity)        */
/* ------------------------------------------------------------------ */

export interface QuickActivityOptions {
  projects: { id: string; name: string }[];
  milestones: { id: string; case_no: string; title: string; project_id: string }[];
  tasks: { id: string; task_no: number; title: string; status: string; project_id: string; case_id: string | null; stage_id: string | null }[];
}

export async function getQuickActivityOptions(
  projectId?: string | null
): Promise<Result<QuickActivityOptions>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_VIEW")) return fail("Your role cannot view Daily Tracker.");

  const none = ["00000000-0000-0000-0000-000000000000"];
  let projQ = supabaseAdmin.from("liaison_projects").select("id, name").eq("is_deleted", false).order("name");
  if (ctx.projectIds) projQ = projQ.in("id", ctx.projectIds.length ? ctx.projectIds : none);

  const { data: projs, error: pErr } = await projQ;
  if (pErr) return fail(pErr.message);

  const allowedProjIds = (projs || []).map((p) => String(p.id));
  const filterProjIds = projectId && allowedProjIds.includes(projectId) ? [projectId] : allowedProjIds;

  const [msRes, taskRes] = await Promise.all([
    supabaseAdmin
      .from("liaison_cases")
      .select("id, case_no, title, project_id")
      .eq("is_deleted", false)
      .in("project_id", filterProjIds.length ? filterProjIds : none)
      .order("case_no"),
    supabaseAdmin
      .from("liaison_tasks")
      .select("id, task_no, title, status, project_id, case_id, stage_id")
      .eq("is_deleted", false)
      .in("project_id", filterProjIds.length ? filterProjIds : none)
      .order("task_no", { ascending: false })
      .limit(200),
  ]);

  return ok({
    projects: (projs || []).map((p) => ({ id: String(p.id), name: String(p.name) })),
    milestones: (msRes.data || []).map((m) => ({
      id: String(m.id),
      case_no: String(m.case_no),
      title: String(m.title),
      project_id: String(m.project_id),
    })),
    tasks: (taskRes.data || []).map((t) => ({
      id: String(t.id),
      task_no: Number(t.task_no) || 0,
      title: String(t.title),
      status: String(t.status || "Open"),
      project_id: String(t.project_id),
      case_id: t.case_id ? String(t.case_id) : null,
      stage_id: t.stage_id ? String(t.stage_id) : null,
    })),
  });
}

export async function saveQuickTwoModeActivity(input: {
  mode: "task" | "general";
  activity_date: string;
  session: "1st half" | "2nd half" | "Full day";
  category: string;
  status: string;
  note: string;
  mark_done?: boolean;
  project_id?: string | null;
  case_id?: string | null;
  stage_id?: string | null;
  task_id?: string | null;
}): Promise<Result<{ log_id: string; updated_task_status?: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_CREATE") && !hasPerm(ctx, "LIAISON_TASK_CREATE")) {
    return fail("Your role cannot log daily activities.");
  }
  const cleanNote = String(input.note || "").trim().slice(0, 2000);
  if (!cleanNote) return fail("Enter what was done before saving.");

  const logDate = /^\d{4}-\d{2}-\d{2}$/.test(input.activity_date || "") ? input.activity_date : todayIST();
  const firstHalf = input.session === "1st half" || input.session === "Full day" ? cleanNote : null;
  const secondHalf = input.session === "2nd half" || input.session === "Full day" ? cleanNote : null;
  const finalStatus = input.mark_done ? "Done" : String(input.status || "In progress");
  const nowIso = new Date().toISOString();

  if (input.mode === "task") {
    if (!input.task_id) return fail("Select a linked task.");
    const { data: task } = await supabaseAdmin
      .from("liaison_tasks")
      .select("id, title, task_type, priority, priority_id, project_id, sub_project_id, case_id, stage_id, start_date, due_date, is_deleted")
      .eq("id", input.task_id)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!task) return fail("Linked task not found.");
    if (!inScope(ctx, String(task.project_id))) return fail("You do not have access to this project.");

    const { data: inserted, error: insErr } = await supabaseAdmin
      .from("liaison_daily_work_logs")
      .insert({
        log_date: logDate,
        user_id: ctx.userId,
        project_id: task.project_id,
        sub_project_id: task.sub_project_id || null,
        task_id: task.id,
        case_id: task.case_id || null,
        stage_id: task.stage_id || null,
        activity_title: String(task.title),
        activity_type: input.category || String(task.task_type || "Other"),
        status: finalStatus,
        priority: String(task.priority || "Medium"),
        priority_id: task.priority_id || null,
        start_date: task.start_date || logDate,
        due_date: task.due_date || logDate,
        notes: cleanNote,
        first_half_log: firstHalf,
        second_half_log: secondHalf,
        completed_at: finalStatus === "Done" ? nowIso : null,
        approval_status: "Draft",
        created_by: ctx.userId,
        updated_by: ctx.userId,
      })
      .select("id")
      .single();

    if (insErr || !inserted?.id) return fail(insErr?.message || "Could not save activity.");

    await supabaseAdmin
      .from("liaison_tasks")
      .update({
        status: finalStatus,
        completed_at: finalStatus === "Done" ? nowIso : null,
        updated_at: nowIso,
      })
      .eq("id", task.id);

    revalidatePath("/liaison/daily-tracker");
    revalidatePath("/liaison/tasks");
    revalidatePath("/liaison/milestones");
    return ok({ log_id: String(inserted.id), updated_task_status: finalStatus });
  }

  // General Activity mode
  const targetProjectId = input.project_id || null;
  if (!targetProjectId) return fail("Choose a project for this general activity.");
  if (!inScope(ctx, targetProjectId)) return fail("You do not have access to this project.");
  const targetErr = await activityTargetError(targetProjectId, input.case_id, input.stage_id);
  if (targetErr) return fail(targetErr);

  const { data: inserted, error: insErr } = await supabaseAdmin
    .from("liaison_daily_work_logs")
    .insert({
      log_date: logDate,
      user_id: ctx.userId,
      project_id: targetProjectId,
      task_id: input.task_id || null,
      case_id: input.case_id || null,
      stage_id: input.stage_id || null,
      activity_title: `${input.category || "General activity"}: ${cleanNote.slice(0, 80)}`,
      activity_type: input.category || "Other",
      status: finalStatus,
      priority: "Medium",
      start_date: logDate,
      due_date: logDate,
      notes: cleanNote,
      first_half_log: firstHalf,
      second_half_log: secondHalf,
      completed_at: finalStatus === "Done" ? nowIso : null,
      approval_status: "Draft",
      created_by: ctx.userId,
      updated_by: ctx.userId,
    })
    .select("id")
    .single();

  if (insErr || !inserted?.id) return fail(insErr?.message || "Could not save general activity.");

  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/milestones");
  return ok({ log_id: String(inserted.id) });
}

export interface MultiActivityOptions {
  projects: { id: string; name: string }[];
  milestones: { id: string; project_id: string; case_no: string; title: string; status: string; is_closed: boolean }[];
  stages: { id: string; case_id: string; seq: number; name: string; status: string; is_closed: boolean }[];
  can_reopen_milestone?: boolean;
  can_reopen_stage?: boolean;
  /** Active names from the Activity categories master, in its order. */
  categories?: string[];
  /** false until the database script for these two fields has been run: the form hides them. */
  extras_ready?: boolean;
  contacts?: { id: string; name: string; designation: string | null; authority: string }[];
  departments?: { id: string; name: string }[];
  can_add_contacts?: boolean;
}

export interface MultiActivityLineInput {
  project_id: string;
  case_id?: string | null;
  stage_id?: string | null;
  status?: string | null;
  first_half_category?: string;
  first_half?: string;
  second_half_category?: string;
  second_half?: string;
  full_day_category?: string;
  full_day?: string;
  /** Left out = not changed. */
  authority_contact_id?: string | null;
  internal_department_ids?: string[];
}

/** People who may log an activity need the form's lists even when their role hides the Daily tracker page. */
const canUseActivityForm = (ctx: DailyCtx) =>
  hasPerm(ctx, "LIAISON_DAILY_TRACKER_VIEW") || hasPerm(ctx, "LIAISON_DAILY_TRACKER_CREATE") || hasPerm(ctx, "LIAISON_TASK_CREATE");

/** The authority person and departments to save, or the reason they can't be. `was` keeps an archived pick on an old activity. */
async function activityExtrasPatch(
  input: Pick<MultiActivityLineInput, "authority_contact_id" | "internal_department_ids">,
  was: ActivityExtra = NO_ACTIVITY_EXTRA
): Promise<{ error: string } | { patch: { authority_contact_id?: string | null; internal_department_ids?: string[] } }> {
  const patch: { authority_contact_id?: string | null; internal_department_ids?: string[] } = {};
  if (input.authority_contact_id !== undefined) {
    const id = input.authority_contact_id || null;
    if (id && id !== was.authority_contact_id) {
      const { data } = UUID_RE.test(id)
        ? await supabaseAdmin.from("liaison_authority_contacts").select("id").eq("id", id).eq("is_deleted", false).maybeSingle()
        : { data: null };
      if (!data) return { error: "The authority person is no longer in the master. Select another one." };
    }
    patch.authority_contact_id = id;
  }
  if (input.internal_department_ids !== undefined) {
    const ids = Array.from(new Set((input.internal_department_ids || []).map(String)));
    const added = ids.filter((id) => !was.internal_department_ids.includes(id));
    if (added.length) {
      const { data } = added.every((id) => UUID_RE.test(id))
        ? await supabaseAdmin.from("departments").select("id").in("id", added).eq("is_deleted", false)
        : { data: [] };
      if ((data || []).length !== added.length) return { error: "An internal department is no longer in the list. Select the departments again." };
    }
    patch.internal_department_ids = ids;
  }
  return { patch };
}

/** The authority person and internal departments of one saved activity, for the form. */
export async function getActivityExtrasForForm(rowId: string): Promise<Result<ActivityExtra>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: log, error } = await supabaseAdmin
    .from("liaison_daily_work_logs")
    .select("id, project_id, authority_contact_id")
    .eq("id", rowId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (error || !log || !inScope(ctx, String(log.project_id))) return fail("Activity log not found.");
  return ok((await getActivityExtras([rowId])).get(rowId) || NO_ACTIVITY_EXTRA);
}

export async function getMultiActivityOptions(): Promise<Result<MultiActivityOptions>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!canUseActivityForm(ctx)) return fail("Your role cannot view Daily Tracker.");

  let projQ = supabaseAdmin.from("liaison_projects").select("id, name").eq("is_deleted", false).order("name");
  let caseQ = supabaseAdmin
    .from("liaison_cases")
    .select("id, project_id, case_no, title, status")
    .eq("is_deleted", false)
    .order("case_no");
  if (ctx.projectIds) {
    const ids = ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"];
    projQ = projQ.in("id", ids);
    caseQ = caseQ.in("project_id", ids);
  }

  const [pRes, cRes, cats, contactRes, deptRes] = await Promise.all([
    projQ,
    caseQ,
    getLiaisonActivityCategories(),
    supabaseAdmin.from("liaison_authority_contacts").select("id, name, designation, authority:liaison_authorities(name)").eq("is_deleted", false).order("name"),
    supabaseAdmin.from("departments").select("id, name").eq("is_deleted", false).order("name"),
  ]);
  const caseRows = cRes.data || [];
  const caseIds = caseRows.map((c: any) => String(c.id));
  const sRes = caseIds.length
    ? await supabaseAdmin
        .from("liaison_case_stages")
        .select("id, case_id, seq, name, status")
        .in("case_id", caseIds)
        .order("seq", { ascending: true })
    : { data: [] as any[] };

  return ok({
    categories: cats.rows.filter((c) => c.is_active).map((c) => c.name),
    extras_ready: cats.ready,
    contacts: ((contactRes.data || []) as any[]).map((c) => ({
      id: String(c.id),
      name: String(c.name || ""),
      designation: c.designation ? String(c.designation) : null,
      authority: String((Array.isArray(c.authority) ? c.authority[0] : c.authority)?.name || ""),
    })),
    departments: (deptRes.data || []).map((d: any) => ({ id: String(d.id), name: String(d.name || "") })),
    can_add_contacts: hasPerm(ctx, "LIAISON_MASTERS_CREATE") && hasPerm(ctx, "LIAISON_MASTERS_VIEW"),
    can_reopen_milestone: hasPerm(ctx, "LIAISON_CASE_EDIT"),
    can_reopen_stage: hasPerm(ctx, "LIAISON_STAGE_UPDATE"),
    projects: (pRes.data || []).map((p: any) => ({ id: String(p.id), name: String(p.name) })),
    milestones: caseRows.map((c: any) => {
      const st = String(c.status || "Open");
      return {
        id: String(c.id),
        project_id: String(c.project_id),
        case_no: String(c.case_no || ""),
        title: String(c.title || ""),
        status: st,
        is_closed: st === "Closed" || st === "Dropped" || st === "Done" || st === "Completed",
      };
    }),
    stages: (sRes.data || []).map((s: any) => {
      const st = String(s.status || "Not started");
      return {
        id: String(s.id),
        case_id: String(s.case_id),
        seq: Number(s.seq || 0),
        name: String(s.name || ""),
        status: st,
        is_closed: st === "Done" || st === "Completed" || st === "Closed" || st === "Approved" || st === "Dropped",
      };
    }),
  });
}

/** The active "work has started" status from the status master, for reopened milestones and stages. */
async function startedStatusName(): Promise<string> {
  const list = await getLiaisonMasterStatuses();
  return (
    list.find((m) => m.name.toLowerCase() === "in progress") ||
    list.find((m) => m.category === "In progress") ||
    list.find((m) => m.category !== "Done" && m.category !== "Dropped") ||
    list[0]
  )?.name || "In progress";
}

export async function reopenLiaisonMilestoneForActivity(caseId: string): Promise<Result<{ id: string; status: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_CASE_EDIT")) return fail("Your role cannot reopen milestones.");
  const status = await startedStatusName();
  const { updateLiaisonCaseStatus } = await import("@/lib/actions/liaison");
  const res = await updateLiaisonCaseStatus(caseId, status, "Reopened to log an activity");
  if (!res.success) return res;

  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/milestones");
  revalidatePath("/liaison/timeline");
  return ok({ id: String(caseId), status });
}

export async function reopenLiaisonStageForActivity(stageId: string): Promise<Result<{ id: string; status: string }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_STAGE_UPDATE")) return fail("Your role cannot reopen stages.");
  const status = await startedStatusName();
  const { updateLiaisonStage } = await import("@/lib/actions/liaison");
  const res = await updateLiaisonStage(stageId, { status });
  if (!res.success) return res;

  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/milestones");
  revalidatePath("/liaison/timeline");
  return ok({ id: String(stageId), status });
}

export interface ExistingDayActivityRef {
  id: string;
  log_date: string;
  project_id: string;
  case_id: string | null;
  stage_id: string | null;
  status: string;
  activity_type: string;
  notes: string | null;
  first_half_log: string | null;
  second_half_log: string | null;
  due_date: string | null;
  user_name: string;
  label: string;
  can_edit: boolean;
}

export async function getExistingActivitiesForDate(
  activityDate: string
): Promise<Result<ExistingDayActivityRef[]>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!canUseActivityForm(ctx)) return fail("Your role cannot view Daily Tracker.");
  const targetDate = DATE_RE.test(activityDate || "") ? activityDate : todayIST();
  let q = supabaseAdmin
    .from("liaison_daily_work_logs")
    .select(
      "id, log_date, user_id, created_by, project_id, case_id, stage_id, status, activity_type, notes, first_half_log, second_half_log, due_date, approval_status"
    )
    .eq("log_date", targetDate)
    .eq("is_deleted", false)
    .order("created_at", { ascending: false });
  if (ctx.projectIds) {
    q = q.in("project_id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);
  }
  const { data: logs, error } = await q;
  if (error) return fail(error.message);
  const rows = logs || [];
  if (!rows.length) return ok([]);

  const projIds = Array.from(new Set(rows.map((r: any) => r.project_id).filter(Boolean) as string[]));
  const caseIds = Array.from(new Set(rows.map((r: any) => r.case_id).filter(Boolean) as string[]));
  const stageIds = Array.from(new Set(rows.map((r: any) => r.stage_id).filter(Boolean) as string[]));
  const [pRes, cRes, sRes, scopedUsers] = await Promise.all([
    projIds.length
      ? supabaseAdmin.from("liaison_projects").select("id, name").in("id", projIds)
      : Promise.resolve({ data: [] as any[] }),
    caseIds.length
      ? supabaseAdmin.from("liaison_cases").select("id, case_no, title").in("id", caseIds)
      : Promise.resolve({ data: [] as any[] }),
    stageIds.length
      ? supabaseAdmin.from("liaison_case_stages").select("id, seq, name").in("id", stageIds)
      : Promise.resolve({ data: [] as any[] }),
    getModuleScopedUsers("LIAISON", { includeSuperAdmins: true }),
  ]);
  const projMap = new Map((pRes.data || []).map((p: any) => [String(p.id), String(p.name || "Project")]));
  const caseMap = new Map((cRes.data || []).map((c: any) => [String(c.id), `${c.case_no} · ${c.title}`]));
  const stageMap = new Map((sRes.data || []).map((s: any) => [String(s.id), `${s.seq}. ${s.name}`]));
  const userMap = new Map(scopedUsers.map((u) => [String(u.id), String(u.full_name || "Officer")]));
  const canEditAny = hasPerm(ctx, "LIAISON_CASE_EDIT") || hasPerm(ctx, "LIAISON_MANAGE");
  const canEdit = hasPerm(ctx, "LIAISON_DAILY_TRACKER_EDIT");

  return ok(
    rows.map((r: any) => {
      const pLabel = projMap.get(String(r.project_id)) || "Project";
      const cLabel = r.case_id ? caseMap.get(String(r.case_id)) || "Milestone" : "";
      const sLabel = r.stage_id ? stageMap.get(String(r.stage_id)) || "Stage" : "";
      const isOwner = r.user_id === ctx.userId || r.created_by === ctx.userId;
      return {
        id: String(r.id),
        log_date: String(r.log_date),
        project_id: String(r.project_id),
        case_id: r.case_id ? String(r.case_id) : null,
        stage_id: r.stage_id ? String(r.stage_id) : null,
        status: String(r.status || "Open"),
        activity_type: String(r.activity_type || "Other"),
        notes: r.notes ? String(r.notes) : null,
        first_half_log: r.first_half_log ? String(r.first_half_log) : null,
        second_half_log: r.second_half_log ? String(r.second_half_log) : null,
        due_date: r.due_date ? String(r.due_date) : null,
        user_name: userMap.get(String(r.user_id)) || "Officer",
        label: sLabel ? `${sLabel} (${cLabel})` : cLabel || `${pLabel} (Project level)`,
        can_edit: canEdit && (canEditAny || isOwner) && (!isSignOffLocked(r.approval_status) || hasPerm(ctx, "LIAISON_MANAGE")),
      };
    })
  );
}

export async function updateDailyActivityStructured(
  rowId: string,
  input: {
    activity_date: string;
    project_id: string;
    case_id?: string | null;
    stage_id?: string | null;
    status?: string | null;
    first_half_category?: string;
    first_half?: string;
    second_half_category?: string;
    second_half?: string;
    full_day_category?: string;
    full_day?: string;
    authority_contact_id?: string | null;
    internal_department_ids?: string[];
  }
): Promise<Result<{ id: string; status_notes: string[] }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");

  const { data: log } = await supabaseAdmin
    .from("liaison_daily_work_logs")
    .select("id, project_id, case_id, stage_id, user_id, created_by, approval_status, log_date, status")
    .eq("id", rowId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!log || !inScope(ctx, String(log.project_id))) return fail("Activity log not found.");

  const passedDeadline = await checkParentDeadlinePassed(log.case_id, log.stage_id);
  if (passedDeadline) {
    return fail(`Parent deadline passed (${passedDeadline}) — this activity is view only and cannot be edited.`);
  }

  const canAny = hasPerm(ctx, "LIAISON_CASE_EDIT") || hasPerm(ctx, "LIAISON_MANAGE");
  const isOwner = log.user_id === ctx.userId || log.created_by === ctx.userId;
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_EDIT")) return fail("Your role cannot edit daily work logs.");
  if (!canAny && !isOwner) return fail("You can only edit your own daily logs.");
  if (isSignOffLocked(log.approval_status) && !hasPerm(ctx, "LIAISON_MANAGE")) {
    return fail(
      log.approval_status === "Approved"
        ? "This log is already signed off, so it can no longer be changed."
        : "This log is waiting for sign-off. Ask the approver to send it back before you change it."
    );
  }

  if (!input.project_id || !inScope(ctx, input.project_id)) return fail("Select a valid project.");
  const logDate = DATE_RE.test(input.activity_date || "") ? input.activity_date : String(log.log_date);
  const caseId = input.case_id || null;
  const stageId = input.stage_id || null;
  const targetErr = await activityTargetError(input.project_id, caseId, stageId);
  if (targetErr) return fail(targetErr);

  const formatted = formatSessionNotes({
    h1Cat: input.first_half_category || "",
    h1Note: input.first_half || "",
    h2Cat: input.second_half_category || "",
    h2Note: input.second_half || "",
    fdCat: input.full_day_category || "",
    fdNote: input.full_day || "",
  });

  if (!formatted.hasHalf && !formatted.hasFull) {
    return fail("Fill at least 1st Half, 2nd Half, or Full Day note.");
  }
  if (formatted.hasConflict) {
    return fail("Cannot save both Half-day (1st/2nd) and Full Day notes together. Clear one side first.");
  }
  if (String(input.first_half || "").trim() && !String(input.first_half_category || "").trim()) {
    return fail("Select 1st Half Category.");
  }
  if (String(input.second_half || "").trim() && !String(input.second_half_category || "").trim()) {
    return fail("Select 2nd Half Category.");
  }
  if (String(input.full_day || "").trim() && !String(input.full_day_category || "").trim()) {
    return fail("Select Full Day Category.");
  }

  // Enforce 1 activity per day per Project-only / Milestone / Stage (excluding this row)
  {
    let dupQ = supabaseAdmin
      .from("liaison_daily_work_logs")
      .select("id")
      .eq("log_date", logDate)
      .eq("project_id", input.project_id)
      .eq("is_deleted", false)
      .neq("id", rowId)
      .limit(1);
    if (caseId) {
      dupQ = dupQ.eq("case_id", caseId);
      dupQ = stageId ? dupQ.eq("stage_id", stageId) : dupQ.is("stage_id", null);
    } else {
      dupQ = dupQ.is("case_id", null).is("stage_id", null);
    }
    const { data: dupRows } = await dupQ;
    if (dupRows && dupRows.length > 0) {
      return fail(
        stageId
          ? "An activity is already created for this stage on the selected date."
          : caseId
          ? "An activity is already created for this milestone on the selected date."
          : "An activity is already created for this project on the selected date."
      );
    }
  }

  const nowIso = new Date().toISOString();
  const targetStatus = stageId || caseId ? String(input.status || "Open").trim() : "Open";
  const extras = await activityExtrasPatch(input, (await getActivityExtras([rowId])).get(rowId));
  if ("error" in extras) return fail(extras.error);

  const { error: updErr } = await supabaseAdmin
    .from("liaison_daily_work_logs")
    .update({
      log_date: logDate,
      project_id: input.project_id,
      case_id: caseId,
      stage_id: stageId,
      activity_title: formatted.summaryText,
      activity_type: formatted.primaryCat,
      status: targetStatus,
      notes: formatted.combined,
      first_half_log: formatted.firstHalfLog,
      second_half_log: formatted.secondHalfLog,
      completed_at: targetStatus === "Done" || targetStatus === "Completed" || targetStatus === "Closed" ? nowIso : null,
      updated_by: ctx.userId,
      updated_at: nowIso,
      ...extras.patch,
    })
    .eq("id", rowId);
  if (updErr) return fail(updErr.message);

  // The milestone or stage follows only when this edit really changed the status, or moved the
  // activity to another milestone or stage. Correcting the text of an old activity changes nothing else.
  const sameTarget = (log.case_id || null) === caseId && (log.stage_id || null) === stageId;
  const changes: ActivityStatusChange[] =
    input.status && (caseId || stageId) && !(sameTarget && input.status === log.status)
      ? [{ project_id: input.project_id, case_id: caseId, stage_id: stageId, status: input.status, log_date: logDate, note: formatted.summaryText }]
      : [];
  const sync = await syncActivityStatuses(changes);

  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/milestones");
  revalidatePath("/liaison/timeline");
  revalidatePath("/liaison/performance");
  revalidatePath("/liaison/reports");
  return ok({ id: rowId, status_notes: sync.notes });
}

interface ActivityStatusChange {
  project_id: string;
  case_id: string | null;
  stage_id: string | null;
  status: string;
  log_date: string;
  note: string;
}

/** An activity's milestone must be in its project, and its stage in that milestone. */
async function activityTargetError(projectId: string, caseId?: string | null, stageId?: string | null): Promise<string | null> {
  if (!caseId) return stageId ? "Select the milestone of this stage." : null;
  const { data: cs } = await supabaseAdmin.from("liaison_cases").select("project_id").eq("id", caseId).eq("is_deleted", false).maybeSingle();
  if (!cs || String(cs.project_id) !== projectId) return "The selected milestone is not in this project. Select it again.";
  if (!stageId) return null;
  const { data: st } = await supabaseAdmin.from("liaison_case_stages").select("case_id").eq("id", stageId).maybeSingle();
  if (!st || String(st.case_id) !== caseId) return "The selected stage is not in this milestone. Select it again.";
  return null;
}

/**
 * Copies the status picked on an activity to its stage or milestone through the same actions as the
 * milestone page, so permissions, approval, stage order, actual dates and history all apply. The
 * activity keeps its own status either way. An activity older than the latest one on that stage or
 * milestone changes nothing. Returns, in words, every status that was not changed.
 */
async function syncActivityStatuses(changes: ActivityStatusChange[]): Promise<{ notes: string[] }> {
  const notes: string[] = [];
  if (!changes.length) return { notes };
  const { updateLiaisonStage, updateLiaisonCaseStatus } = await import("@/lib/actions/liaison");
  for (const u of changes) {
    const what = u.stage_id ? "Stage" : "Milestone";
    const { data: cur } = u.stage_id
      ? await supabaseAdmin.from("liaison_case_stages").select("status").eq("id", u.stage_id).maybeSingle()
      : await supabaseAdmin.from("liaison_cases").select("status").eq("id", String(u.case_id)).maybeSingle();
    if (!cur || cur.status === u.status) continue;

    let newerQ = supabaseAdmin
      .from("liaison_daily_work_logs")
      .select("id")
      .eq("case_id", String(u.case_id))
      .eq("is_deleted", false)
      .gt("log_date", u.log_date)
      .limit(1);
    newerQ = u.stage_id ? newerQ.eq("stage_id", u.stage_id) : newerQ.is("stage_id", null);
    const { data: newer } = await newerQ;
    if (newer?.length) {
      notes.push(`${what} status stays ${cur.status}, because a newer activity is already logged.`);
      continue;
    }

    const res = u.stage_id
      ? await updateLiaisonStage(u.stage_id, { status: u.status })
      : await updateLiaisonCaseStatus(String(u.case_id), u.status, `Activity of ${formatTenantDate(u.log_date)}: ${u.note}`);
    if (!res.success) notes.push(`${what} status stays ${cur.status}. ${res.error}`);
  }
  return { notes: Array.from(new Set(notes)) };
}

export async function saveMultiLineActivities(input: {
  activity_date: string;
  lines: MultiActivityLineInput[];
}): Promise<Result<{ saved: number; status_notes: string[] }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_CREATE") && !hasPerm(ctx, "LIAISON_TASK_CREATE")) return fail("Your role cannot log daily activities.");
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    return fail("Add at least one activity line.");
  }

  const logDate = /^\d{4}-\d{2}-\d{2}$/.test(input.activity_date || "") ? input.activity_date : todayIST();
  const nowIso = new Date().toISOString();
  const rowsToInsert: any[] = [];
  const statusChanges: ActivityStatusChange[] = [];
  const batchKeys = new Set<string>();

  // Load existing activities (Project-only, Milestone, and Stage) for this date once
  const { data: existingForDate } = await supabaseAdmin
    .from("liaison_daily_work_logs")
    .select("project_id, case_id, stage_id")
    .eq("log_date", logDate)
    .eq("is_deleted", false);

  const existingKeys = new Set(
    (existingForDate || []).map((r: any) => `${r.project_id}|${r.case_id || ""}|${r.stage_id || ""}`)
  );

  for (let i = 0; i < input.lines.length; i++) {
    const l = input.lines[i];
    if (!l.project_id) return fail(`Line #${i + 1}: Select a project.`);
    if (!inScope(ctx, l.project_id)) return fail(`Line #${i + 1}: You do not have access to this project.`);
    const targetErr = await activityTargetError(l.project_id, l.case_id, l.stage_id);
    if (targetErr) return fail(`Line #${i + 1}: ${targetErr}`);

    const h1 = String(l.first_half || "").trim();
    const h2 = String(l.second_half || "").trim();
    const fd = String(l.full_day || "").trim();
    const c1 = String(l.first_half_category || "").trim();
    const c2 = String(l.second_half_category || "").trim();
    const c3 = String(l.full_day_category || "").trim();

    if (!h1 && !h2 && !fd) {
      return fail(`Line #${i + 1}: Fill at least 1st Half, 2nd Half, or Full Day note.`);
    }
    if ((h1 || h2) && fd) {
      return fail(`Line #${i + 1}: Cannot enter both Half-day (1st/2nd) and Full Day notes together.`);
    }
    if (h1 && !c1) return fail(`Line #${i + 1}: Select 1st Half Category.`);
    if (h2 && !c2) return fail(`Line #${i + 1}: Select 2nd Half Category.`);
    if (fd && !c3) return fail(`Line #${i + 1}: Select Full Day Category.`);

    {
      const key = `${l.project_id}|${l.case_id || ""}|${l.stage_id || ""}`;
      if (existingKeys.has(key)) {
        return fail(
          l.stage_id
            ? `Line #${i + 1}: An activity is already created for this stage on ${logDate}. Please edit the existing activity.`
            : l.case_id
            ? `Line #${i + 1}: An activity is already created for this milestone on ${logDate}. Please edit the existing activity.`
            : `Line #${i + 1}: An activity is already created for this project on ${logDate}. Please edit the existing activity.`
        );
      }
      if (batchKeys.has(key)) {
        return fail(
          l.stage_id
            ? `Line #${i + 1}: Duplicate stage in this batch for ${logDate}. Only one activity per stage per day is allowed.`
            : l.case_id
            ? `Line #${i + 1}: Duplicate milestone in this batch for ${logDate}. Only one activity per milestone per day is allowed.`
            : `Line #${i + 1}: Duplicate project-level activity in this batch for ${logDate}. Only one project-level activity per day is allowed.`
        );
      }
      batchKeys.add(key);
    }

    const formatted = formatSessionNotes({
      h1Cat: c1,
      h1Note: h1,
      h2Cat: c2,
      h2Note: h2,
      fdCat: c3,
      fdNote: fd,
    });

    const extras = await activityExtrasPatch(l);
    if ("error" in extras) return fail(`Line #${i + 1}: ${extras.error}`);

    // Status applies strictly to Milestone or Stage — never standalone Activity status
    const targetStatus = l.stage_id || l.case_id ? String(l.status || "Open").trim() : "Open";

    rowsToInsert.push({
      log_date: logDate,
      user_id: ctx.userId,
      project_id: l.project_id,
      task_id: null,
      case_id: l.case_id || null,
      stage_id: l.stage_id || null,
      activity_title: formatted.summaryText,
      activity_type: formatted.primaryCat,
      status: targetStatus,
      priority: "Medium",
      start_date: logDate,
      due_date: logDate,
      notes: formatted.combined,
      first_half_log: formatted.firstHalfLog,
      second_half_log: formatted.secondHalfLog,
      completed_at: targetStatus === "Done" || targetStatus === "Completed" || targetStatus === "Closed" ? nowIso : null,
      approval_status: "Draft",
      created_by: ctx.userId,
      updated_by: ctx.userId,
      ...extras.patch,
    });

    if (l.status && (l.stage_id || l.case_id)) {
      statusChanges.push({ project_id: l.project_id, case_id: l.case_id || null, stage_id: l.stage_id || null, status: l.status, log_date: logDate, note: formatted.summaryText });
    }
  }

  const { error: insErr } = await supabaseAdmin.from("liaison_daily_work_logs").insert(rowsToInsert);
  if (insErr) return fail(insErr.message);

  // Sync status updates back to selected Milestone / Stage 
  const sync = await syncActivityStatuses(statusChanges);

  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/milestones");
  revalidatePath("/liaison/timeline");
  revalidatePath("/liaison/performance");
  revalidatePath("/liaison/reports");
  return ok({ saved: rowsToInsert.length, status_notes: sync.notes });
}

export interface OpenActivityForQuickUpdate {
  id: string;
  project_id: string;
  project_name: string;
  case_id: string | null;
  case_no: string | null;
  stage_id: string | null;
  stage_label: string | null;
  activity_type: string;
  status: string;
  log_date: string;
}

export async function getOpenActivitiesForQuickUpdate(): Promise<Result<OpenActivityForQuickUpdate[]>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_VIEW")) return fail("Your role cannot view Daily Tracker.");

  let q = supabaseAdmin
    .from("liaison_daily_work_logs")
    .select("id, project_id, case_id, stage_id, activity_type, status, log_date")
    .eq("is_deleted", false)
    .not("status", "in", "(Done,Completed,Closed,Dropped)")
    .order("log_date", { ascending: false })
    .limit(100);

  if (ctx.projectIds) {
    q = q.in("project_id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);
  }
  if (!hasPerm(ctx, "LIAISON_MANAGE") && !hasPerm(ctx, "LIAISON_PERFORMANCE_VIEW")) {
    q = q.eq("user_id", ctx.userId);
  }

  const { data: logs, error } = await q;
  if (error) return fail(error.message);
  const rows = logs || [];

  const projIds = Array.from(new Set(rows.map((r: any) => String(r.project_id)).filter(Boolean)));
  const caseIds = Array.from(new Set(rows.map((r: any) => r.case_id).filter(Boolean) as string[]));
  const stageIds = Array.from(new Set(rows.map((r: any) => r.stage_id).filter(Boolean) as string[]));

  const [pRes, cRes, sRes] = await Promise.all([
    projIds.length ? supabaseAdmin.from("liaison_projects").select("id, name").in("id", projIds) : Promise.resolve({ data: [] as any[] }),
    caseIds.length ? supabaseAdmin.from("liaison_cases").select("id, case_no").in("id", caseIds) : Promise.resolve({ data: [] as any[] }),
    stageIds.length ? supabaseAdmin.from("liaison_case_stages").select("id, seq, name").in("id", stageIds) : Promise.resolve({ data: [] as any[] }),
  ]);

  const pName = new Map((pRes.data || []).map((p: any) => [String(p.id), String(p.name)]));
  const cNo = new Map((cRes.data || []).map((c: any) => [String(c.id), String(c.case_no)]));
  const sLab = new Map((sRes.data || []).map((s: any) => [String(s.id), `${s.seq}. ${s.name}`]));

  return ok(
    rows.map((r: any) => ({
      id: String(r.id),
      project_id: String(r.project_id),
      project_name: pName.get(String(r.project_id)) || "Project",
      case_id: r.case_id ? String(r.case_id) : null,
      case_no: r.case_id ? cNo.get(String(r.case_id)) || null : null,
      stage_id: r.stage_id ? String(r.stage_id) : null,
      stage_label: r.stage_id ? sLab.get(String(r.stage_id)) || null : null,
      activity_type: String(r.activity_type || "Other"),
      status: String(r.status || "Open"),
      log_date: String(r.log_date || ""),
    }))
  );
}

async function checkParentDeadlinePassed(
  caseId?: string | null,
  stageId?: string | null
): Promise<string | null> {
  const today = todayIST();
  if (stageId) {
    const { data: st } = await supabaseAdmin
      .from("liaison_case_stages")
      .select("planned_end")
      .eq("id", stageId)
      .maybeSingle();
    const end = st?.planned_end ? String(st.planned_end).slice(0, 10) : null;
    if (end && end < today) return end;
  }
  if (caseId) {
    const { data: cs } = await supabaseAdmin
      .from("liaison_cases")
      .select("target_date")
      .eq("id", caseId)
      .maybeSingle();
    const end = cs?.target_date ? String(cs.target_date).slice(0, 10) : null;
    if (end && end < today) return end;
  }
  return null;
}

export async function saveQuickActivityBatchUpdates(
  updates: { id: string; status: string; first_half?: string; second_half?: string; full_day?: string }[]
): Promise<Result<{ saved: number; failed: string[]; status_notes: string[] }>> {
  const ctx = await loadDailyCtx();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DAILY_TRACKER_CREATE") && !hasPerm(ctx, "LIAISON_TASK_CREATE")) return fail("Your role cannot log daily activities.");
  if (!Array.isArray(updates) || updates.length === 0) return fail("Select at least one open activity.");

  const today = todayIST();
  const nowIso = new Date().toISOString();
  let saved = 0;
  const failed: string[] = [];
  const statusChanges: ActivityStatusChange[] = [];

  // Check every row before the first one is saved.
  for (const u of updates) {
    const half = String(u.first_half || "").trim() || String(u.second_half || "").trim();
    const full = String(u.full_day || "").trim();
    if (!half && !full) return fail("Fill at least 1st Half, 2nd Half, or Full Day for every selected activity.");
    if (half && full) return fail("Cannot enter both Half-day (1st/2nd) and Full Day notes together.");
  }

  for (let i = 0; i < updates.length; i++) {
    const u = updates[i];
    const h1 = String(u.first_half || "").trim();
    const h2 = String(u.second_half || "").trim();
    const fd = String(u.full_day || "").trim();

    const { data: orig } = await supabaseAdmin
      .from("liaison_daily_work_logs")
      .select("id, project_id, case_id, stage_id, activity_type, notes, first_half_log, second_half_log")
      .eq("id", u.id)
      .eq("is_deleted", false)
      .maybeSingle();
    const label = orig?.activity_type || "Activity";
    if (!orig || !inScope(ctx, String(orig.project_id))) {
      failed.push(`Row ${i + 1}: this activity is no longer available to you.`);
      continue;
    }

    // Each half keeps the category it had on the activity being updated. Leave is a day off, not a
    // category to carry over to the next day's work.
    const before = parseSessionNotes(orig.notes, orig.first_half_log, orig.second_half_log, orig.activity_type);
    const main = [orig.activity_type, before.h1Cat, before.h2Cat, before.fdCat].find((c) => c && c !== "Leave") || "Other";
    const keep = (c: string) => (c && c !== "Leave" ? c : main);
    const formatted = formatSessionNotes({
      h1Cat: keep(before.h1Cat),
      h1Note: h1,
      h2Cat: keep(before.h2Cat),
      h2Note: h2,
      fdCat: keep(before.fdCat),
      fdNote: fd,
    });

    const { error: insErr } = await supabaseAdmin
      .from("liaison_daily_work_logs")
      .insert({
        log_date: today,
        user_id: ctx.userId,
        project_id: orig.project_id,
        task_id: null,
        case_id: orig.case_id || null,
        stage_id: orig.stage_id || null,
        activity_title: formatted.summaryText,
        activity_type: formatted.primaryCat,
        status: u.status,
        priority: "Medium",
        start_date: today,
        due_date: today,
        notes: formatted.combined,
        first_half_log: formatted.firstHalfLog,
        second_half_log: formatted.secondHalfLog,
        completed_at: u.status === "Done" || u.status === "Completed" || u.status === "Closed" ? nowIso : null,
        approval_status: "Draft",
        created_by: ctx.userId,
        updated_by: ctx.userId,
      });

    if (insErr) {
      failed.push(`Row ${i + 1} (${label}): ${insErr.message}`);
      continue;
    }
    saved += 1;
    if (orig.case_id) {
      statusChanges.push({ project_id: String(orig.project_id), case_id: orig.case_id, stage_id: orig.stage_id || null, status: u.status, log_date: today, note: formatted.summaryText });
    }
  }
  if (!saved) return fail(failed[0] || "No activity was saved.");
  const sync = await syncActivityStatuses(statusChanges);

  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/performance");
  revalidatePath("/liaison/milestones");
  revalidatePath("/liaison/reports");
  return ok({ saved, failed, status_notes: sync.notes });
}
