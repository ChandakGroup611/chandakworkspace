"use server";

import { isClosedCaseStatus } from "@/lib/liaison/constants";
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
import { addDaysYYYYMMDD, todayIST, formatTenantDate, toISTDateString } from "@/lib/utils/date-utils";
import { computeDateExtensionPayload } from "@/lib/utils/date-extension";
import { buildTracker, type StepKind } from "@/lib/liaison/tracker";
import { loadCaseRows, type CaseRow } from "@/lib/liaison/case-rows";
import {
  diffDaysIso,
  effectiveMilestoneDays,
  isProjectPackDescription,
  serializeProjectPack,
  schedulePackMilestones,
  type PackMilestoneDraft,
  type PackStageDraft,
} from "@/lib/liaison/project-pack";
import { readExtendedSettingsRaw } from "@/lib/actions/liaison-daily";
import {
  getDefaultLiaisonPriorityName,
  getDefaultLiaisonStatusName,
  getLiaisonMasterPriorities,
  getLiaisonMasterStatuses,
  isValidLiaisonMasterStatus,
} from "@/lib/liaison/masters";
import { parseSessionNotes, formatSessionCell } from "@/lib/liaison/session-notes";
import { processStageBoundaryGovernance } from "@/lib/liaison/extension-workflow";
import {
  findOpenStageDependencies,
  rescheduleLiaisonDependents,
  syncDailyLogsFromTaskUpdate,
  syncLiaisonMilestoneTargetDates,
  syncLiaisonStageStatusFromTask,
} from "@/lib/liaison/stage-sync";
import {
  addCalendarDays,
  computeInclusiveDurationDays,
  computeInclusiveEndDate,
  computeStartAfterDate,
  evaluateMilestoneBoundary,
  recalculateMilestoneEnvelope,
  resolveLiaisonExtensionGovernance,
  wouldCreateStageCycle,
} from "@/lib/liaison/schedule-rules";
import {
  fetchMilestoneVersionsForCase,
  getRequesterManagerChain,
  isLiaisonAdminOrManagement,
  snapshotMilestoneVersion,
  type MilestoneVersionRow,
} from "@/lib/liaison/milestone-versions";
import {
  AUTHORITY_TYPES,
  BIN_LABEL,
  CASE_STATUSES,
  DEFAULT_EXTENDED_SETTINGS,
  DEFAULT_SETTINGS,
  projectHolidays,
  type HolidayEntry,
  EDITABLE_TASK_FIELDS,
  LIAISON_CATEGORIES,
  PRIORITIES,
  PROJECT_STATUSES,
  REMINDERS,
  REPEAT_RULES,
  RISK_LEVELS,
  RISK_STATUSES,
  STAGE_STATUSES,
  TASK_FIELD_LABELS,
  TASK_STATUSES,
  LIAISON_TASKS_ENABLED,
  TASK_TYPES,
  nextRepeatDate,
  stageHealth,
  type BinKind,
  type ChecklistItem,
  type LiaisonAuditRow,
  type LiaisonExtendedSettings,
  type LiaisonSettings,
  type LiaisonTask,
} from "@/lib/liaison/constants";

type Result<T = undefined> = { success: true; data: T } | { success: false; error: string };

const ok = <T,>(data: T): Result<T> => ({ success: true, data });
const fail = (error: string): Result<never> => ({ success: false, error });

const ALL_PERMISSIONS: LiaisonPermission[] = [
  "LIAISON_VIEW",
  "LIAISON_DASHBOARD_VIEW",
  "LIAISON_MILESTONE_VIEW",
  "LIAISON_APPROVALS_VIEW",
  "LIAISON_TIMELINE_VIEW",
  "LIAISON_PACK_VIEW",
  "LIAISON_REPORT_VIEW",
  "LIAISON_MASTERS_VIEW",
  "LIAISON_TEMPLATE_VIEW",
  "LIAISON_SETTINGS_VIEW",
  "LIAISON_LEARNING_VIEW",
  "LIAISON_PACK_CREATE",
  "LIAISON_PACK_DELETE",
  "LIAISON_SETTINGS_EDIT",
  "LIAISON_CASE_CREATE",
  "LIAISON_CASE_EDIT",
  "LIAISON_CASE_DELETE",
  "LIAISON_APPROVE",
  "LIAISON_STAGE_CREATE",
  "LIAISON_STAGE_UPDATE",
  "LIAISON_STAGE_DELETE",
  "LIAISON_STAGE_APPROVE",
  "LIAISON_TASK_CREATE",
  "LIAISON_TASK_EDIT",
  "LIAISON_TASK_DELETE",
  "LIAISON_TASK_APPROVE",
  "LIAISON_DAILY_TRACKER_VIEW",
  "LIAISON_DAILY_TRACKER_CREATE",
  "LIAISON_DAILY_TRACKER_EDIT",
  "LIAISON_DAILY_TRACKER_DELETE",
  "LIAISON_DAILY_TRACKER_APPROVE",
  "LIAISON_EXTENSION_APPROVE",
  "LIAISON_PERFORMANCE_VIEW",
  "LIAISON_LETTER_CREATE",
  "LIAISON_LETTER_EDIT",
  "LIAISON_LETTER_DELETE",
  "LIAISON_DOC_UPLOAD",
  "LIAISON_DOC_EDIT",
  "LIAISON_DOC_DELETE",
  "LIAISON_PAYMENT_RECORD",
  "LIAISON_PAYMENT_EDIT",
  "LIAISON_PAYMENT_DELETE",
  "LIAISON_FOLLOWUP",
  "LIAISON_FOLLOWUP_EDIT",
  "LIAISON_FOLLOWUP_DELETE",
  "LIAISON_RISK_CREATE",
  "LIAISON_RISK_EDIT",
  "LIAISON_RISK_DELETE",
  "LIAISON_EXPORT",
  "LIAISON_REPORT_SCHEDULE",
  "LIAISON_DELETE",
  "LIAISON_PURGE",
  "LIAISON_TEMPLATE_CREATE",
  "LIAISON_TEMPLATE_EDIT",
  "LIAISON_TEMPLATE_DELETE",
  "LIAISON_MASTERS_CREATE",
  "LIAISON_MASTERS",
  "LIAISON_MASTERS_DELETE",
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
  /** Same-department user IDs for manager Timeline scoping. */
  teamIds?: string[];
}

async function loadContext(): Promise<LiaisonContext | null> {
  const user = await getSessionUser();
  if (!user) return null;

  const [role, superAdmin, profile] = await Promise.all([
    getModuleRole(user.id, "LIAISON"),
    isSuperAdmin(user.id),
    supabaseAdmin
      .from("user_master")
      .select("full_name, email, department_id, department:departments(name)")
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
  const roleCodeUpper = String(role?.role_code || (superAdmin ? "SUPER_ADMIN" : "STANDARD")).toUpperCase();
  const isMgmtRole =
    has("LIAISON_MANAGE") ||
    ["SUPER_ADMIN", "LIAISON_ADMIN", "LIAISON_MANAGEMENT"].includes(roleCodeUpper);
  const view: LiaisonView = isMgmtRole
    ? "management"
    : has("LIAISON_APPROVE") || has("LIAISON_CASE_CREATE")
      ? "manager"
      : "user";

  const dept = profile.data?.department as { name?: string } | { name?: string }[] | null | undefined;
  const departmentName = Array.isArray(dept) ? dept[0]?.name ?? null : dept?.name ?? null;
  const departmentId = (profile.data as { department_id?: string | null } | null)?.department_id ?? null;

  let teamIds: string[] | undefined;
  if (view === "manager" && departmentId) {
    const { data: deptUsers } = await supabaseAdmin
      .from("user_master")
      .select("id")
      .eq("department_id", departmentId)
      .eq("is_deleted", false)
      .eq("is_active", true);
    teamIds = (deptUsers || []).map((u) => String(u.id));
  }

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
    teamIds,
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
/* Settings: approval mandatory, email alerts, working days            */
/* ------------------------------------------------------------------ */

/** Holiday names, regions and each project's region: kept as JSON in core_module_settings (liaison, holiday_calendar). */
const CALENDAR_KEY = { module_key: "liaison", key: "holiday_calendar" } as const;
type HolidayCalendar = { holidays: HolidayEntry[]; regions: string[]; project_region: Record<string, string> };

async function readCalendar(legacy: string[]): Promise<HolidayCalendar> {
  const { data } = await supabaseAdmin.from("core_module_settings").select("value_json").eq("module_key", CALENDAR_KEY.module_key).eq("key", CALENDAR_KEY.key).maybeSingle();
  const v = (data?.value_json || {}) as Partial<HolidayCalendar>;
  const list: HolidayEntry[] = (Array.isArray(v.holidays) ? v.holidays : [])
    .filter((h) => h && DAY_RE.test(String(h.date)))
    .map((h) => ({ date: String(h.date), name: String(h.name || ""), region: h.region ? String(h.region) : null }));
  // Dates saved before regions existed apply to all regions.
  for (const d of legacy) if (!list.some((h) => h.date === d && !h.region)) list.push({ date: d, name: "", region: null });
  list.sort((a, b) => a.date.localeCompare(b.date) || (a.region || "").localeCompare(b.region || ""));
  const regions = Array.from(new Set((Array.isArray(v.regions) ? v.regions : []).map((x) => String(x).trim()).filter(Boolean))).sort();
  const project_region: Record<string, string> = {};
  for (const [k, x] of Object.entries(v.project_region || {})) if (x && regions.includes(String(x))) project_region[k] = String(x);
  return { holidays: list, regions, project_region };
}

/** Settings; with a project, its holidays also take in its region's own. */
async function readSettings(projectId?: string | null): Promise<LiaisonSettings> {
  const { data, error } = await supabaseAdmin.from("liaison_settings").select("approval_mandatory, email_alerts, weekly_off, holidays, updated_at, updated_by").eq("id", 1).maybeSingle();
  if (error || !data) return { ...DEFAULT_SETTINGS };
  const cal = await readCalendar(((data.holidays as string[]) || []).map(String));
  let updatedByName: string | null = null;
  if (data.updated_by) {
    const { data: u } = await supabaseAdmin.from("user_master").select("full_name").eq("id", data.updated_by).maybeSingle();
    updatedByName = (u?.full_name as string) || null;
  }
  return {
    approval_mandatory: Boolean(data.approval_mandatory),
    email_alerts: Boolean(data.email_alerts),
    weekly_off: ((data.weekly_off as number[]) || []).map(Number),
    holidays: projectHolidays({ holiday_list: cal.holidays, project_region: cal.project_region }, projectId),
    holiday_list: cal.holidays,
    regions: cal.regions,
    project_region: cal.project_region,
    updated_at: (data.updated_at as string) || null,
    updated_by_name: updatedByName,
  };
}

export async function getLiaisonSettings(): Promise<Result<LiaisonSettings & { can_edit: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const s = await readSettings();
  return ok({ ...s, can_edit: hasPerm(ctx, "LIAISON_SETTINGS_EDIT") });
}

export async function saveLiaisonSettings(patch: Partial<Pick<LiaisonSettings, "approval_mandatory" | "email_alerts" | "weekly_off" | "holidays">>): Promise<Result<LiaisonSettings>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_SETTINGS_EDIT")) return fail("Your role cannot change settings.");
  const before = await readSettings();
  const next: Record<string, unknown> = {};
  if (patch.approval_mandatory !== undefined) next.approval_mandatory = Boolean(patch.approval_mandatory);
  if (patch.email_alerts !== undefined) next.email_alerts = Boolean(patch.email_alerts);
  if (patch.weekly_off !== undefined) {
    const days = Array.from(new Set(patch.weekly_off.map(Number))).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
    if (days.length > 5) return fail("Keep at least two working days in the week.");
    next.weekly_off = days;
  }
  if (patch.holidays !== undefined) {
    const days = Array.from(new Set(patch.holidays.map(String))).sort();
    if (days.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d))) return fail("Enter holidays as dates.");
    next.holidays = days;
  }
  const { error } = await supabaseAdmin.from("liaison_settings").upsert({ id: 1, ...next, updated_by: ctx.userId, updated_at: new Date().toISOString() });
  if (error) return fail(/does not exist|schema cache/i.test(error.message) ? "Settings need the latest Liaison database script. Ask your admin to run it." : error.message);
  const after = await readSettings();
  const yesNo = (b: boolean) => (b ? "Yes" : "No");
  const days = (xs: number[]) => (xs.length ? xs.map((d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(", ") : "None");
  const entries: AuditInput[] = [];
  if (before.approval_mandatory !== after.approval_mandatory) entries.push({ field_label: "Approval mandatory", old_display: yesNo(before.approval_mandatory), new_display: yesNo(after.approval_mandatory) });
  if (before.email_alerts !== after.email_alerts) entries.push({ field_label: "Email alerts", old_display: yesNo(before.email_alerts), new_display: yesNo(after.email_alerts) });
  if (before.weekly_off.join() !== after.weekly_off.join()) entries.push({ field_label: "Weekly off", old_display: days(before.weekly_off), new_display: days(after.weekly_off) });
  if (before.holidays.join() !== after.holidays.join()) entries.push({ field_label: "Holidays", old_display: before.holidays.map((d) => formatTenantDate(d)).join(", ") || "None", new_display: after.holidays.map((d) => formatTenantDate(d)).join(", ") || "None" });
  await writeAudit(ctx, entries.map((e) => ({ ...e, entity_type: "settings", entity_id: null, case_id: null, action: "Settings changed" })));
  revalidatePath("/liaison");
  return ok(after);
}

/** Saves the holiday list with names and regions, the regions, and each project's region. Liaison admin only. */
export async function saveLiaisonHolidayCalendar(input: HolidayCalendar): Promise<Result<LiaisonSettings>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_SETTINGS_EDIT")) return fail("Your role cannot change settings.");
  const regions = Array.from(new Set((input.regions || []).map((x) => String(x).trim()).filter(Boolean))).sort();
  if (regions.some((x) => x.length > 60)) return fail("Keep region names under 60 characters.");
  const seen = new Set<string>();
  const holidays: HolidayEntry[] = [];
  for (const h of input.holidays || []) {
    const date = String(h.date || "");
    if (!DAY_RE.test(date)) return fail("Enter holidays as dates.");
    const region = h.region ? String(h.region) : null;
    if (region && !regions.includes(region)) return fail(`Add the region ${region} first.`);
    const name = String(h.name || "").trim().slice(0, 80);
    const k = `${date}|${region || ""}`;
    if (seen.has(k)) return fail(`${formatTenantDate(date)} is already a holiday ${region ? `in ${region}` : "for all regions"}.`);
    seen.add(k);
    holidays.push({ date, name, region });
  }
  const project_region: Record<string, string> = {};
  for (const [k, x] of Object.entries(input.project_region || {})) if (x && regions.includes(String(x))) project_region[k] = String(x);
  const before = await readSettings();
  const { error } = await supabaseAdmin
    .from("core_module_settings")
    .upsert({ ...CALENDAR_KEY, value_json: { holidays, regions, project_region }, updated_by: ctx.userId, updated_at: new Date().toISOString() }, { onConflict: "module_key,key" });
  if (error) return fail(error.message);
  // All-region dates stay in liaison_settings too, for anything that reads them there.
  const allRegion = Array.from(new Set(holidays.filter((h) => !h.region).map((h) => h.date))).sort();
  const { error: e2 } = await supabaseAdmin.from("liaison_settings").upsert({ id: 1, holidays: allRegion, updated_by: ctx.userId, updated_at: new Date().toISOString() });
  if (e2) return fail(e2.message);
  const after = await readSettings();
  const show = (xs: HolidayEntry[]) => xs.map((h) => `${formatTenantDate(h.date)}${h.name ? ` ${h.name}` : ""} (${h.region || "All regions"})`).join(", ") || "None";
  const entries: AuditInput[] = [];
  if (show(before.holiday_list) !== show(after.holiday_list)) entries.push({ field_label: "Holidays", old_display: show(before.holiday_list), new_display: show(after.holiday_list) });
  if (before.regions.join() !== after.regions.join()) entries.push({ field_label: "Regions", old_display: before.regions.join(", ") || "None", new_display: after.regions.join(", ") || "None" });
  if (JSON.stringify(before.project_region) !== JSON.stringify(after.project_region)) entries.push({ field_label: "Project regions", old_display: `${Object.keys(before.project_region).length} projects set`, new_display: `${Object.keys(after.project_region).length} projects set` });
  await writeAudit(ctx, entries.map((e) => ({ ...e, entity_type: "settings", entity_id: null, case_id: null, action: "Settings changed" })));
  revalidatePath("/liaison");
  return ok(after);
}

/** Open stages whose planned window runs over a holiday from today on: the plan to check after adding a holiday. */
export async function getLiaisonHolidayImpact(): Promise<Result<{ date: string; case_id: string; case_no: string; seq: number; name: string }[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const settings = await readSettings();
  const today = todayIST();
  const upcoming = Array.from(new Set(settings.holiday_list.map((h) => h.date))).filter((h) => h >= today).sort();
  if (!upcoming.length) return ok([]);
  const { data, error } = await supabaseAdmin
    .from("liaison_case_stages")
    .select("case_id, seq, name, status, planned_start, planned_end, case:liaison_cases!inner(case_no, status, is_deleted, project_id)")
    .not("status", "in", "(Done,Skipped)")
    .lte("planned_start", upcoming[upcoming.length - 1])
    .gte("planned_end", upcoming[0]);
  if (error) return fail(error.message);
  const out: { date: string; case_id: string; case_no: string; seq: number; name: string }[] = [];
  for (const r of (data || []) as Record<string, unknown>[]) {
    const c = (Array.isArray(r.case) ? r.case[0] : r.case) as { case_no: string; status: string; is_deleted: boolean; project_id: string } | null;
    if (!c || c.is_deleted || isClosedCaseStatus(c.status) || !inScope(ctx, c.project_id)) continue;
    const mine = new Set(projectHolidays(settings, c.project_id));
    for (const h of upcoming) if (mine.has(h)) if (String(r.planned_start) <= h && h <= String(r.planned_end)) out.push({ date: h, case_id: String(r.case_id), case_no: c.case_no, seq: Number(r.seq), name: String(r.name) });
  }
  return ok(out.sort((a, b) => (a.date + a.case_no).localeCompare(b.date + b.case_no) || a.seq - b.seq));
}

/** True when this task must be approved before it is done: the task asks for it, or settings make approval mandatory. */
function approvalRequired(task: { needs_approval?: boolean | null }, settings: LiaisonSettings): boolean {
  return settings.approval_mandatory || Boolean(task.needs_approval);
}

/* ------------------------------------------------------------------ */
/* Audit log for cases, stages, registers, templates and settings     */
/* ------------------------------------------------------------------ */

interface AuditInput {
  entity_type?: string;
  entity_id?: string | null;
  case_id?: string | null;
  action?: string;
  field_label?: string;
  old_display?: string | null;
  new_display?: string | null;
  reason?: string | null;
}

async function writeAudit(ctx: LiaisonContext, entries: AuditInput[]) {
  if (!entries.length) return;
  let ip: string | null = null;
  let ua: string | null = null;
  try {
    const h = await headers();
    ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip");
    ua = h.get("user-agent");
  } catch {
    /* outside a request */
  }
  const rows = entries.map((e) => ({
    entity_type: e.entity_type || "case",
    entity_id: e.entity_id ?? null,
    case_id: e.case_id ?? null,
    action: e.action || "Updated",
    field_label: e.field_label || "",
    old_display: e.old_display ?? null,
    new_display: e.new_display ?? null,
    reason: e.reason ?? null,
    actor_id: ctx.userId,
    actor_name: ctx.name,
    actor_role: ctx.roleName,
    ip_address: ip,
    user_agent: ua,
  }));
  const { error } = await supabaseAdmin.from("liaison_audit_logs").insert(rows);
  if (error) console.error("[liaison] audit insert failed", error.message);
}

/* ------------------------------------------------------------------ */
/* Planning: template stages to planned dates                          */
/* ------------------------------------------------------------------ */

interface PlanStage {
  seq?: number;
  default_days: number;
  start_offset_days?: number | null;
  unscheduled?: boolean | null;
  /** Earlier stages (by position) that must finish first. */
  depends_on_seqs?: number[] | null;
}

function isWorkingDay(d: string, s: LiaisonSettings): boolean {
  const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
  return !s.weekly_off.includes(dow) && !s.holidays.includes(d);
}

/** First working day on or after d (looks at most 60 days ahead). */
function onOrNextWorkingDay(d: string, s: LiaisonSettings): string {
  let cur = d;
  for (let i = 0; i < 60 && !isWorkingDay(cur, s); i++) cur = addDaysYYYYMMDD(cur, 1) || cur;
  return cur;
}

/** Adds n working days to a working day (n = 0 returns it). */
function addWorkingDays(d: string, n: number, s: LiaisonSettings): string {
  let cur = d;
  let left = n;
  for (let i = 0; i < 400 && left > 0; i++) {
    cur = addDaysYYYYMMDD(cur, 1) || cur;
    if (isWorkingDay(cur, s)) left -= 1;
  }
  return cur;
}

/**
 * Planned dates for template stages from a case start date.
 * - A stage with a start day (start_offset_days) starts that many calendar days after the case
 *   start, so stages can run side by side as in the approved timeline; it is moved to the next
 *   working day if it lands on a weekly off day or holiday, and lasts default_days calendar days.
 * - A stage without one starts on the working day after the latest planned end so far and lasts
 *   default_days working days.
 * - An unscheduled stage (such as renewal at lease end) gets no planned dates.
 * - A stage that depends on earlier stages starts no sooner than the working day after the
 *   latest of their planned ends. Without a start day it starts right then, so stages that
 *   depend only on stage 1 can run side by side.
 */
function planTemplateStages<T extends PlanStage>(start: string, stages: T[], s: LiaisonSettings): (T & { planned_start: string | null; planned_end: string | null })[] {
  let latestEnd: string | null = null;
  const endBySeq = new Map<number, string>();
  return stages.map((st, i) => {
    const seq = Number(st.seq ?? i + 1);
    if (st.unscheduled) return { ...st, planned_start: null, planned_end: null };
    const days = Math.max(1, Number(st.default_days) || 1);
    const deps = (st.depends_on_seqs || []).map((d) => endBySeq.get(Number(d))).filter((d): d is string => !!d);
    const afterDeps = deps.length ? addWorkingDays(onOrNextWorkingDay(deps.reduce((m, d) => (d > m ? d : m)), s), 1, s) : null;
    let ps: string;
    let pe: string;
    if (st.start_offset_days !== null && st.start_offset_days !== undefined) {
      ps = onOrNextWorkingDay(addDaysYYYYMMDD(start, Number(st.start_offset_days)) || start, s);
      if (afterDeps && afterDeps > ps) ps = afterDeps;
      pe = onOrNextWorkingDay(addDaysYYYYMMDD(ps, days - 1) || ps, s);
    } else {
      ps = afterDeps || (latestEnd ? addWorkingDays(onOrNextWorkingDay(latestEnd, s), 1, s) : onOrNextWorkingDay(start, s));
      pe = addWorkingDays(ps, days - 1, s);
    }
    if (!latestEnd || pe > latestEnd) latestEnd = pe;
    endBySeq.set(seq, pe);
    return { ...st, planned_start: ps, planned_end: pe };
  });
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
  projectIds?: string[] | null;
}

export interface LiaisonLookups {
  projects: { id: string; code: string; name: string; status: string }[];
  subProjects: { id: string; project_id: string; name: string }[];
  authorities: { id: string; name: string; authority_type: string }[];
  contacts: { id: string; authority_id: string; name: string; designation: string | null }[];
  types: { id: string; name: string; category: string }[];
  templates: { id: string; name: string; liaison_type_id: string | null }[];
  cases: { id: string; case_no: string; title: string; project_id: string; start_date?: string | null; end_date?: string | null; target_date?: string | null; parent_case_id?: string | null }[];
  stages: { id: string; case_id: string; seq: number; name: string; planned_start?: string | null; planned_end?: string | null }[];
  people: LiaisonPerson[];
}

/** Users with LIAISON access (optionally narrowed by project scope). */
async function liaisonPeople(projectId?: string): Promise<LiaisonPerson[]> {
  const users = await getModuleScopedUsers("LIAISON", {
    includeSuperAdmins: true,
    entityScope: projectId ? { projectId } : undefined,
  });
  return users.map((u) => {
    const scopeType = String(u.scope?.type || "all").toLowerCase();
    const projectIds =
      scopeType === "projects" && Array.isArray(u.scope?.project_ids)
        ? u.scope.project_ids.map(String)
        : null;
    return {
      id: u.id,
      name: u.full_name,
      email: u.email,
      department: u.department_name,
      roleCode: u.role_code,
      projectIds,
    };
  });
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
    supabaseAdmin.from("liaison_cases").select("id, case_no, title, project_id, start_date, end_date, target_date, parent_case_id").eq("is_deleted", false).in("project_id", projectIds.length ? projectIds : none).order("case_no"),
  ]);
  const safeCases = cases.error
    ? (await supabaseAdmin.from("liaison_cases").select("id, case_no, title, project_id, start_date, target_date").eq("is_deleted", false).in("project_id", projectIds.length ? projectIds : none).order("case_no")).data || []
    : cases.data || [];
  const caseIds = safeCases.map((c) => c.id);
  const stages = await supabaseAdmin.from("liaison_case_stages").select("id, case_id, seq, name, planned_start, planned_end").in("case_id", caseIds.length ? caseIds : none).order("seq");

  return ok({
    projects: projects.data || [],
    subProjects: subProjects.data || [],
    authorities: authorities.data || [],
    contacts: contacts.data || [],
    types: types.data || [],
    templates: templates.data || [],
    cases: safeCases,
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
  if ("priority" in v && !String(v.priority || "").trim()) errors.push("Choose a priority.");
  if ("status" in v && !String(v.status || "").trim()) errors.push("Choose a status.");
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
    const { data: projectTasks } = await supabaseAdmin.from("liaison_tasks").select("id, project_id, depends_on_task_id, is_deleted").eq("project_id", projectId).eq("is_deleted", false);
    const byId = new Map((projectTasks || []).map((t) => [String(t.id), t.depends_on_task_id ? String(t.depends_on_task_id) : null]));
    if (!byId.has(String(v.depends_on_task_id))) return "The task it depends on is not in this project.";
    if (selfId) {
      let cur: string | null = String(v.depends_on_task_id);
      const seen = new Set<string>();
      while (cur) {
        if (cur === selfId) return "That would make a dependency loop between tasks.";
        if (seen.has(cur)) break;
        seen.add(cur);
        cur = byId.get(cur) || null;
      }
    }
  }
  const people = [v.owner_id, v.reviewer_id, ...((v.co_owner_ids as string[]) || []), ...((v.watcher_ids as string[]) || [])].filter(Boolean).map(String);
  if (people.length) {
    const allowed = new Set((await liaisonPeople(projectId)).map((p) => p.id));
    if (people.some((id) => !allowed.has(id))) return "Owners, reviewers and watchers must have Liaison Tracker access for this project.";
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
  /** "me" (owner or co-owner), "all", or one person's id (main owner). */
  owner?: string;
  case_id?: string;
  /** Due window. "upcoming" = due today or later (on time); "attention" = overdue, or high priority due in the next 7 days. */
  due?: "overdue" | "upcoming" | "today" | "week" | "fortnight" | "attention" | "all";
  /** Authority id, or "none" for tasks with no authority. */
  authority?: string;
  /** "pending": open tasks that need internal approval and have none yet. */
  approval?: string;
  priority?: string;
  /** India date range "YYYY-MM-DD..YYYY-MM-DD" on the day the task was created. */
  created?: string;
  /** India date range "YYYY-MM-DD..YYYY-MM-DD" on the day the task was marked done. */
  completed?: string;
  /** One task type (Visit, Letter, ...). */
  task_type?: string;
  /** Title words, or a task number such as "T-12" or "12". */
  q?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** "a,b" → ["a","b"]: list filters can carry several values, as a comma list in the URL (21 Dec 2026). */
function splitList(v?: string | null): string[] {
  return v ? v.split(",").map((x) => x.trim()).filter(Boolean) : [];
}
const uuidList = (v?: string | null) => splitList(v).filter((x) => UUID_RE.test(x));
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-12-07..2026-12-13" → India-midnight bounds for a timestamp column, or null when the text is not a range. */
function parseDayRange(text: string | undefined): { from: string; to: string; gte: string; lt: string } | null {
  if (!text) return null;
  const [from, to = from] = text.split("..");
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || to < from) return null;
  return { from, to, gte: `${from}T00:00:00+05:30`, lt: `${addDaysYYYYMMDD(to, 1) || to}T00:00:00+05:30` };
}

/** Reads every row of a query in pages of 1000 (the API's row cap), so counts are never cut short. */
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<{ data: T[]; error: string | null }> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) return { data: out, error: error.message };
    out.push(...(data || []));
    if (!data || data.length < 1000) return { data: out, error: null };
  }
}

export interface TaskListRow extends LiaisonTask {
  project_name: string;
  owner_name: string;
  authority_name: string | null;
  case_no: string | null;
  can_edit: boolean;
  can_delete: boolean;
  /** Must be approved before it can be done (the task asks for it, or settings make approval mandatory). */
  approval_required: boolean;
}

export async function listLiaisonTasks(filters: TaskFilters = {}): Promise<Result<TaskListRow[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");

  const today = todayIST();
  const weekEnd = addDaysYYYYMMDD(today, 7) || today;
  const created = parseDayRange(filters.created);
  const completed = parseDayRange(filters.completed);
  const build = () => {
    let q = supabaseAdmin
      .from("liaison_tasks")
      .select("*, project:liaison_projects(name), owner:user_master!liaison_tasks_owner_id_fkey(full_name), authority:liaison_authorities(name), kase:liaison_cases(case_no)")
      .eq("is_deleted", false)
      .order("due_date", { ascending: true })
      .order("id", { ascending: true });
    if (ctx.projectIds) q = q.in("project_id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);
    const projectIds = uuidList(filters.project_id);
    if (projectIds.length) q = q.in("project_id", projectIds);
    if (filters.case_id && UUID_RE.test(filters.case_id)) q = q.eq("case_id", filters.case_id);
    // A "done in this period" list is about done work, so the status filter does not apply to it.
    if (completed) q = q.eq("status", "Done").gte("completed_at", completed.gte).lt("completed_at", completed.lt);
    else if (filters.status === "open") q = q.neq("status", "Done");
    else if (filters.status && filters.status !== "all") q = q.eq("status", filters.status);
    if (created) q = q.gte("created_at", created.gte).lt("created_at", created.lt);
    if (filters.owner === "me") q = q.or(`owner_id.eq.${ctx.userId},co_owner_ids.cs.{${ctx.userId}}`);
    else if (uuidList(filters.owner).length) q = q.in("owner_id", uuidList(filters.owner));
    // authority: several picks, where "none" means "no authority"
    const auth = splitList(filters.authority);
    const authIds = auth.filter((x) => UUID_RE.test(x));
    if (auth.includes("none") && authIds.length) q = q.or(`authority_id.is.null,authority_id.in.(${authIds.join(",")})`);
    else if (auth.includes("none")) q = q.is("authority_id", null);
    else if (authIds.length) q = q.in("authority_id", authIds);
    const prios = splitList(filters.priority).filter((x) => x !== "all");
    if (prios.length) q = q.in("priority", prios);
    if (filters.due === "overdue") q = q.lt("due_date", today).neq("status", "Done");
    if (filters.due === "upcoming") q = q.gte("due_date", today);
    if (filters.due === "today") q = q.eq("due_date", today);
    if (filters.due === "week") q = q.gte("due_date", today).lte("due_date", weekEnd);
    if (filters.due === "fortnight") q = q.gte("due_date", today).lte("due_date", addDaysYYYYMMDD(today, 14) || today);
    if (filters.due === "attention") q = q.neq("status", "Done").or(`due_date.lt.${today},and(priority.eq.High,due_date.gte.${today},due_date.lte.${weekEnd})`);
    const types = splitList(filters.task_type).filter((x) => (TASK_TYPES as readonly string[]).includes(x));
    if (types.length) q = q.in("task_type", types);
    if (filters.q?.trim()) {
      const text = filters.q.trim();
      const no = /^t-?(\d+)$/i.exec(text) || /^(\d+)$/.exec(text);
      q = no ? q.eq("task_no", Number(no[1])) : q.ilike("title", `%${text.replace(/[%_,()]/g, "")}%`);
    }
    return q;
  };

  const [{ data, error }, settings] = await Promise.all([allRows<Record<string, unknown>>((from, to) => build().range(from, to)), readSettings()]);
  if (error) return fail(error);
  const extUserIds = Array.from(new Set(data.map((r) => r?.last_extended_by as string | null).filter(Boolean))) as string[];
  const extUserMap = new Map<string, string>();
  for (let i = 0; i < extUserIds.length; i += 300) {
    const { data: extUsers } = await supabaseAdmin.from("user_master").select("id, full_name").in("id", extUserIds.slice(i, i + 300));
    (extUsers || []).forEach((u: { id: string; full_name: string | null }) => {
      if (u?.id && u?.full_name) extUserMap.set(String(u.id), String(u.full_name));
    });
  }
  const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
  const canDeleteTask = hasPerm(ctx, "LIAISON_TASK_DELETE");
  const rows: TaskListRow[] = data.map((r: Record<string, unknown>) => {
    const t = r as unknown as LiaisonTask;
    const needs = approvalRequired(t, settings);
    return {
      ...t,
      last_extended_by_name: t.last_extended_by ? extUserMap.get(String(t.last_extended_by)) || null : null,
      project_name: one(r.project as { name: string } | null)?.name || "—",
      owner_name: one(r.owner as { full_name: string } | null)?.full_name || "—",
      authority_name: one(r.authority as { name: string } | null)?.name || null,
      case_no: one(r.kase as { case_no: string } | null)?.case_no || null,
      can_edit: mayEditTask(ctx, t),
      can_delete: canDeleteTask,
      approval_required: needs,
      approval_status: needs ? t.approval_status || "Pending" : t.approval_status,
    };
  });
  return ok(filters.approval === "pending" ? rows.filter((t) => t.status !== "Done" && t.approval_required && t.approval_status === "Pending") : rows);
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
  /** Must be approved before it can be done. */
  approval_required: boolean;
  approval_mandatory: boolean;
  /** Open task this one waits for, if any. */
  blocked_by: { id: string; task_no: number; title: string } | null;
  next_task: { id: string; task_no: number } | null;
  /** The milestone and stage this task belongs to. */
  milestone: TaskMilestoneCard | null;
}

export async function getLiaisonTask(id: string): Promise<Result<TaskDetail>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: task, error } = await supabaseAdmin.from("liaison_tasks").select("*").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (error) return fail(error.message);
  if (!task || !inScope(ctx, task.project_id)) return fail("This task was not found, or it is in a project you cannot see.");

  const [comments, audit, resolve, settings] = await Promise.all([
    supabaseAdmin.from("liaison_task_comments").select("id, body, created_at, author:user_master(full_name)").eq("task_id", id).order("created_at"),
    supabaseAdmin
      .from("liaison_task_audit_logs")
      .select("id, action, field_label, old_display, new_display, reason, actor_name, actor_role, actor_department_name, source, created_at")
      .eq("task_id", id)
      .order("created_at", { ascending: false })
      .limit(500),
    displayResolver([task]),
    readSettings(),
  ]);
  const needs = approvalRequired(task, settings);
  if (needs && !task.approval_status) task.approval_status = "Pending";
  let blocked_by: TaskDetail["blocked_by"] = null;
  if (task.depends_on_task_id) {
    const { data: dep } = await supabaseAdmin.from("liaison_tasks").select("id, task_no, title, status, is_deleted").eq("id", task.depends_on_task_id).maybeSingle();
    if (dep && !dep.is_deleted && dep.status !== "Done") blocked_by = { id: dep.id, task_no: dep.task_no, title: dep.title };
  }
  let next_task: TaskDetail["next_task"] = null;
  if (task.next_task_id) {
    const { data: nx } = await supabaseAdmin.from("liaison_tasks").select("id, task_no").eq("id", task.next_task_id).eq("is_deleted", false).maybeSingle();
    if (nx) next_task = { id: nx.id, task_no: nx.task_no };
  }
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

  let last_extended_by_name: string | null = null;
  if (task.last_extended_by) {
    const { data: extActor } = await supabaseAdmin.from("user_master").select("full_name").eq("id", task.last_extended_by).maybeSingle();
    if (extActor?.full_name) last_extended_by_name = String(extActor.full_name);
  }

  return ok({
    task: { ...(task as LiaisonTask), last_extended_by_name },
    display,
    comments: (comments.data || []).map((c: Record<string, unknown>) => {
      const a = c.author as { full_name?: string } | { full_name?: string }[] | null;
      return { id: String(c.id), body: String(c.body), created_at: String(c.created_at), author_name: (Array.isArray(a) ? a[0]?.full_name : a?.full_name) || "—" };
    }),
    audit: (audit.data || []) as LiaisonAuditRow[],
    case_summary,
    can_edit: mayEditTask(ctx, task as LiaisonTask),
    can_delete: hasPerm(ctx, "LIAISON_TASK_DELETE"),
    // Same rule as decideLiaisonTaskApproval: with approval mandatory, never the owner and only once a reviewer is named.
    can_approve:
      hasPerm(ctx, "LIAISON_TASK_APPROVE") &&
      (settings.approval_mandatory ? task.owner_id !== ctx.userId && Boolean(task.reviewer_id) : task.owner_id !== ctx.userId || hasPerm(ctx, "LIAISON_MANAGE")),
    approval_required: needs,
    approval_mandatory: settings.approval_mandatory,
    blocked_by,
    next_task,
    milestone: await taskMilestoneCard(task),
  });
}

/** Notice to the people on a task, never to the person who acted. In-app always; by email too when Settings turn email alerts on. */
async function notifyLiaison(userIds: (string | null | undefined)[], actorId: string, title: string, message: string, link: string, eventCode: string) {
  const to = Array.from(new Set(userIds.filter((u): u is string => !!u && u !== actorId)));
  if (!to.length) return;
  try {
    const [{ dispatchNotification }, settings] = await Promise.all([import("@/lib/actions/notifications"), readSettings()]);
    await Promise.all(to.map((u) => dispatchNotification(u, title, message, link, "LIAISON", eventCode, { _disableEmail: !settings.email_alerts })));
  } catch (e) {
    console.warn("[liaison] notification not sent:", e);
  }
}

export async function createLiaisonTask(input: TaskInput): Promise<Result<{ id: string; task_no: number }>> {
  if (!LIAISON_TASKS_ENABLED) return fail("Liaison tasks were removed. Track the work on the milestone's stages.");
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

  const settings = await readSettings();
  if (settings.approval_mandatory) values.needs_approval = true;
  const needs = approvalRequired(values, settings);
  if (needs && !values.reviewer_id) return fail("Choose who approves this task (Reviewer).");
  if (needs && values.status === "Done") return fail("This task needs approval before it can be done. Add it as open, then ask the reviewer to approve.");
  if (values.status === "Done" && values.depends_on_task_id) {
    const { data: dep } = await supabaseAdmin.from("liaison_tasks").select("task_no, status").eq("id", values.depends_on_task_id).maybeSingle();
    if (dep && dep.status !== "Done") return fail(`Finish T-${dep.task_no} first. This task depends on it.`);
  }

  const now = new Date().toISOString();
  const [{ data: statusRow }, { data: priorityRow }] = await Promise.all([
    supabaseAdmin.from("liaison_task_statuses").select("id, name, category").ilike("name", String(values.status || "Open")).eq("is_deleted", false).maybeSingle(),
    supabaseAdmin.from("liaison_task_priorities").select("id, name").ilike("name", String(values.priority || "Medium")).eq("is_deleted", false).maybeSingle(),
  ]);
  const resolvedStatus = statusRow?.name || String(values.status || "Open");
  const resolvedPriority = priorityRow?.name || String(values.priority || "Medium");
  const row = {
    ...values,
    status: resolvedStatus,
    priority: resolvedPriority,
    status_id: statusRow?.id ?? null,
    priority_id: priorityRow?.id ?? null,
    approval_status: needs ? "Pending" : null,
    created_by: ctx.userId,
    updated_by: ctx.userId,
    completed_at: resolvedStatus === "Done" || statusRow?.category === "Done" ? now : null,
    completed_by: resolvedStatus === "Done" || statusRow?.category === "Done" ? ctx.userId : null,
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
  if (needs && values.reviewer_id) {
    await notifyLiaison([values.reviewer_id as string], ctx.userId, `Approval needed: T-${data.task_no}`, `"${values.title}" needs your approval.`, `/liaison/tasks/${data.id}`, "LIAISON_APPROVAL_NEEDED");
  }

  revalidatePath("/liaison");
  return ok({ id: data.id, task_no: data.task_no });
}

/** What changed, plus follow-ups the screen may offer: the next repeat, or closing the linked stage. */
export interface TaskUpdateResult {
  changed: number;
  /** A repeating task created its next occurrence. */
  next_task?: { id: string; task_no: number; due_date: string };
  /** Every task on the linked stage is now done; offer to mark the stage done. */
  stage_ready?: { id: string; seq: number; name: string };
  /** The stage this task was made from moved with it (in progress, waiting or done). */
  stage_moved?: { id: string; seq: number; name: string; status: string };
}

/**
 * Updates any task fields. A reason is required when the due date moves or the task is
 * reopened. A task that needs approval (its own setting, or approval mandatory in Settings)
 * cannot be done until approved, from any screen. A task cannot be done while the task it
 * depends on is open. Writes one audit row per changed field.
 */
export async function updateLiaisonTask(id: string, patch: Partial<TaskInput>, reason?: string): Promise<Result<TaskUpdateResult>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: current, error: readErr } = await supabaseAdmin.from("liaison_tasks").select("*").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (readErr) return fail(readErr.message);
  if (!current || !inScope(ctx, current.project_id)) return fail("This task was not found, or it is in a project you cannot see.");
  if (!mayEditTask(ctx, current as LiaisonTask)) return fail("You can only edit tasks you own, co-own or created.");

  const { values, errors } = cleanTaskInput(patch);
  if (errors.length) return fail(errors[0]);

  const settings = await readSettings();
  if (settings.approval_mandatory && "needs_approval" in values) values.needs_approval = true;

  const changed = Object.keys(values).filter((k) => !sameValue(values[k], current[k]));
  if (!changed.length) return ok({ changed: 0 });

  if (
    ((Number(current.extension_count || 0) > 0 || Boolean(current.start_date)) && changed.includes("start_date")) ||
    ((Number(current.extension_count || 0) > 0 || Boolean(current.due_date)) && changed.includes("due_date"))
  ) {
    return fail("Existing dates are locked. Use Extend due date on the task page.");
  }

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

  const needs = approvalRequired(merged, settings);
  const mayApprove = hasPerm(ctx, "LIAISON_TASK_APPROVE") && (current.owner_id !== ctx.userId || hasPerm(ctx, "LIAISON_MANAGE"));
  if (approvalRequired(current, settings) && !needs && !mayApprove) return fail("Only an approver can remove the approval step from this task.");
  const turningDone = changed.includes("status") && values.status === "Done";
  if (needs && changed.includes("needs_approval") && !merged.reviewer_id) return fail("Choose who approves this task (Reviewer).");
  if (turningDone && needs) {
    const status = changed.includes("needs_approval") ? "Pending" : current.approval_status || "Pending";
    if (status !== "Approved") return fail(status === "Rejected" ? "The approval was rejected. Fix the task and send it for approval again before marking it done." : "This task needs approval before it can be marked done.");
  }
  if (turningDone && merged.depends_on_task_id) {
    const { data: dep } = await supabaseAdmin.from("liaison_tasks").select("task_no, title, status, is_deleted").eq("id", merged.depends_on_task_id).maybeSingle();
    if (dep && !dep.is_deleted && dep.status !== "Done") return fail(`${OUT_OF_ORDER} Finish T-${dep.task_no} "${dep.title}" first. This task depends on it.`);
  }
  const turningActive = changed.includes("status") && (values.status === "Done" || values.status === "In progress" || values.status === "Waiting on authority");
  if (turningActive && merged.stage_id) {
    const { data: st } = await supabaseAdmin.from("liaison_case_stages").select("depends_on_stage_ids").eq("id", merged.stage_id).maybeSingle();
    const waitingStages = await openDependencies(st?.depends_on_stage_ids);
    if (waitingStages.length) {
      return fail(`${OUT_OF_ORDER} This task's stage waits for stage${waitingStages.length === 1 ? "" : "s"} ${waitingStages.map((w) => `${w.seq}. ${w.name}`).join(", ")}. Finish ${waitingStages.length === 1 ? "it" : "them"} first, or mark ${waitingStages.length === 1 ? "it" : "them"} skipped.`);
    }
  }

  const update: Record<string, unknown> = { updated_by: ctx.userId, updated_at: new Date().toISOString() };
  for (const k of changed) update[k] = values[k];
  if (changed.includes("priority") && values.priority) {
    const { data: prRow } = await supabaseAdmin.from("liaison_task_priorities").select("id, name").ilike("name", String(values.priority)).eq("is_deleted", false).maybeSingle();
    if (prRow) {
      update.priority = prRow.name;
      update.priority_id = prRow.id;
    }
  }
  let updatedStatusCategory: string | null = null;
  if (changed.includes("status")) {
    const { data: stRow } = await supabaseAdmin.from("liaison_task_statuses").select("id, name, category").ilike("name", String(values.status)).eq("is_deleted", false).maybeSingle();
    if (stRow) {
      update.status = stRow.name;
      update.status_id = stRow.id;
      updatedStatusCategory = stRow.category ? String(stRow.category) : null;
    }
    const isDoneCat = values.status === "Done" || stRow?.category === "Done";
    update.completed_at = isDoneCat ? new Date().toISOString() : null;
    update.completed_by = isDoneCat ? ctx.userId : null;
  }
  if (changed.includes("needs_approval")) update.approval_status = needs ? "Pending" : null;
  else if (needs && !current.approval_status) update.approval_status = "Pending";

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
  if (changed.includes("needs_approval") && needs && merged.reviewer_id) {
    await notifyLiaison([merged.reviewer_id], ctx.userId, `Approval needed: T-${current.task_no}`, `"${merged.title}" needs your approval.`, link, "LIAISON_APPROVAL_NEEDED");
  }

  // Mirror edited task fields onto today's / upcoming Daily Tracker snapshots cleanly
  await syncDailyLogsFromTaskUpdate(ctx.userId, id, {
    ...(changed.includes("title") && update.title ? { activity_title: String(update.title) } : {}),
    ...(changed.includes("status") ? { status: String(update.status || values.status), status_id: (update.status_id as string | null | undefined) ?? undefined, completed_at: (update.completed_at as string | null | undefined) ?? null } : {}),
    ...(changed.includes("priority") ? { priority: String(update.priority || values.priority), priority_id: (update.priority_id as string | null | undefined) ?? undefined } : {}),
    ...(changed.includes("start_date") ? { start_date: (update.start_date as string | null) ?? null } : {}),
    ...(changed.includes("due_date") ? { due_date: (update.due_date as string | null) ?? null } : {}),
  });

  const result: TaskUpdateResult = { changed: changed.length };
  if (changed.includes("status") && merged.stage_id) {
    const moved = await syncStageFromTask(ctx, { id, stage_id: merged.stage_id, status: String(update.status || merged.status), status_category: updatedStatusCategory, reviewer_id: merged.reviewer_id });
    if (moved) result.stage_moved = moved;
  }
  if (turningDone) {
    const next = await createNextRepeat(ctx, { ...current, ...update } as LiaisonTask & { next_task_id?: string | null });
    if (next) result.next_task = next;
    if (merged.stage_id) {
      const [{ data: st }, { count }] = await Promise.all([
        supabaseAdmin.from("liaison_case_stages").select("id, seq, name, status").eq("id", merged.stage_id).maybeSingle(),
        supabaseAdmin.from("liaison_tasks").select("id", { count: "exact", head: true }).eq("stage_id", merged.stage_id).eq("is_deleted", false).neq("status", "Done"),
      ]);
      if (st && !result.stage_moved && st.status !== "Done" && st.status !== "Skipped" && (count || 0) === 0) result.stage_ready = { id: st.id, seq: st.seq, name: st.name };
    }
  }

  revalidatePath("/liaison");
  revalidatePath("/liaison/daily-tracker");
  return ok(result);
}

/** For a repeating task that was just done: adds the next one (once), moved by the repeat rule. */
async function createNextRepeat(ctx: LiaisonContext, t: LiaisonTask & { next_task_id?: string | null }): Promise<TaskUpdateResult["next_task"] | null> {
  if (!t.repeat_rule || t.repeat_rule === "Does not repeat" || t.next_task_id) return null;
  const due = nextRepeatDate(t.due_date, t.repeat_rule);
  if (!due) return null;
  const start = t.start_date ? nextRepeatDate(t.start_date, t.repeat_rule) : null;
  const settings = await readSettings();
  const needs = approvalRequired(t, settings);
  const row = {
    title: t.title,
    description: t.description,
    task_type: t.task_type,
    priority: t.priority,
    status: "Open",
    project_id: t.project_id,
    sub_project_id: t.sub_project_id,
    case_id: t.case_id,
    stage_id: t.stage_id,
    authority_id: t.authority_id,
    contact_id: t.contact_id,
    owner_id: t.owner_id,
    co_owner_ids: t.co_owner_ids || [],
    watcher_ids: t.watcher_ids || [],
    reviewer_id: t.reviewer_id,
    start_date: start,
    due_date: due,
    due_time: t.due_time,
    reminder: t.reminder,
    repeat_rule: t.repeat_rule,
    estimated_hours: t.estimated_hours,
    needs_approval: t.needs_approval,
    approval_status: needs ? "Pending" : null,
    expected_outcome: t.expected_outcome,
    location: t.location,
    expected_cost: t.expected_cost,
    tags: t.tags || [],
    checklist: (t.checklist || []).map((c) => ({ text: c.text, done: false })),
    linked_documents: t.linked_documents || [],
    created_by: ctx.userId,
    updated_by: ctx.userId,
  };
  const { data, error } = await supabaseAdmin.from("liaison_tasks").insert(row).select("id, task_no").single();
  if (error || !data) {
    console.error("[liaison] next repeat not created", error?.message);
    return null;
  }
  await supabaseAdmin.from("liaison_tasks").update({ next_task_id: data.id }).eq("id", t.id);
  await writeTaskAudit(ctx, data.id, data.task_no, [{ action: "Created", field_label: "Task", new_display: `Repeat (${t.repeat_rule.toLowerCase()}) of T-${t.task_no}, due ${formatTenantDate(due)}` }]);
  await writeTaskAudit(ctx, t.id, t.task_no, [{ action: "Next repeat added", field_label: "Repeat", new_display: `T-${data.task_no}, due ${formatTenantDate(due)}` }]);
  await notifyLiaison([t.owner_id, ...(t.co_owner_ids || [])], ctx.userId, `Liaison task assigned: T-${data.task_no}`, `Next "${t.title}" is due ${formatTenantDate(due)}.`, `/liaison/tasks/${data.id}`, "LIAISON_TASK_ASSIGNED");
  return { id: data.id, task_no: data.task_no, due_date: due };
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
  const { data: task } = await supabaseAdmin
    .from("liaison_tasks")
    .select("id, task_no, title, project_id, status, owner_id, co_owner_ids, reviewer_id, needs_approval, approval_status")
    .eq("id", id)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!task || !inScope(ctx, task.project_id)) return fail("This task was not found.");
  if (!(await canLiaison(ctx.userId, "LIAISON_TASK_APPROVE", { project_id: task.project_id }))) return fail("Your role cannot approve tasks.");
  const settings = await readSettings();
  if (!approvalRequired(task, settings)) return fail("This task does not need approval.");
  if (task.status === "Done") return fail("This task is already done.");
  if (settings.approval_mandatory) {
    // Mandatory approval is a four-eyes rule: a named reviewer, and never the owner, whatever their role.
    if (!task.reviewer_id) return fail("Choose who approves this task (Reviewer) in Edit first. Approval is mandatory.");
    if (task.owner_id === ctx.userId) return fail("Approval is mandatory, so someone other than the owner must approve this task.");
  } else if (task.owner_id === ctx.userId && !hasPerm(ctx, "LIAISON_MANAGE")) return fail("Someone other than the owner must approve this task.");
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

/** After a rejection, the owner (or anyone who may edit the task) sends it for approval again. */
export async function resubmitLiaisonTaskApproval(id: string, note?: string): Promise<Result<{ changed: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: task } = await supabaseAdmin
    .from("liaison_tasks")
    .select("id, task_no, title, project_id, owner_id, co_owner_ids, created_by, reviewer_id, approval_status")
    .eq("id", id)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!task || !inScope(ctx, task.project_id)) return fail("This task was not found.");
  if (!mayEditTask(ctx, task as LiaisonTask)) return fail("You can only send tasks you own, co-own or created.");
  if (task.approval_status !== "Rejected") return fail("Only a rejected task can be sent for approval again.");
  if (!task.reviewer_id) return fail("Choose who approves this task (Reviewer) in Edit first.");
  const text = (note || "").trim();
  const { error } = await supabaseAdmin.from("liaison_tasks").update({ approval_status: "Pending", updated_by: ctx.userId, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return fail(error.message);
  await writeTaskAudit(ctx, id, task.task_no, [{ action: "Sent for approval again", field_name: "approval_status", field_label: "Approval", old_display: "Rejected", new_display: "Pending", reason: text || null }]);
  await notifyLiaison([task.reviewer_id], ctx.userId, `Approval needed again: T-${task.task_no}`, `${ctx.name} sent "${task.title}" for approval again${text ? `: ${text}` : "."}`, `/liaison/tasks/${id}`, "LIAISON_APPROVAL_NEEDED");
  revalidatePath(`/liaison/tasks/${id}`);
  return ok({ changed: 1 });
}

export interface DeletedTaskRow {
  id: string;
  task_no: number;
  title: string;
  project_name: string;
  deleted_at: string | null;
  deleted_by_name: string | null;
  delete_reason: string | null;
}

/** Deleted tasks in the person's projects, newest first. For people who may delete tasks. */
export async function listDeletedLiaisonTasks(): Promise<Result<DeletedTaskRow[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_TASK_DELETE")) return fail("Your role cannot see deleted tasks.");
  let q = supabaseAdmin
    .from("liaison_tasks")
    .select("id, task_no, title, deleted_at, delete_reason, project:liaison_projects(name), deleter:user_master!liaison_tasks_deleted_by_fkey(full_name)")
    .eq("is_deleted", true)
    .order("deleted_at", { ascending: false })
    .limit(500);
  if (ctx.projectIds) q = q.in("project_id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data, error } = await q;
  if (error) return fail(error.message);
  const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
  return ok(
    (data || []).map((r: Record<string, unknown>) => ({
      id: String(r.id),
      task_no: Number(r.task_no),
      title: String(r.title),
      project_name: one(r.project as { name: string } | null)?.name || "—",
      deleted_at: (r.deleted_at as string) || null,
      deleted_by_name: one(r.deleter as { full_name: string } | null)?.full_name || null,
      delete_reason: (r.delete_reason as string) || null,
    }))
  );
}

/** Brings a deleted task back into the lists. */
export async function restoreLiaisonTask(id: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: task } = await supabaseAdmin.from("liaison_tasks").select("id, task_no, title, project_id, stage_id, is_deleted").eq("id", id).maybeSingle();
  if (!task || !task.is_deleted || !inScope(ctx, task.project_id)) return fail("This deleted task was not found.");
  if (!(await canLiaison(ctx.userId, "LIAISON_TASK_DELETE", { project_id: task.project_id }))) return fail("Your role cannot restore tasks.");
  const { error } = await supabaseAdmin.from("liaison_tasks").update({ is_deleted: false, deleted_at: null, deleted_by: null, delete_reason: null, updated_by: ctx.userId, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return fail(error.message);
  if (task.stage_id) {
    await supabaseAdmin.from("liaison_case_stages").update({ task_id: id }).eq("id", task.stage_id).is("task_id", null);
  }
  await writeTaskAudit(ctx, id, task.task_no, [{ action: "Restored", field_label: "Task", old_display: "Deleted", new_display: task.title }]);
  revalidatePath("/liaison");
  return ok({ id });
}

/** Soft delete with a mandatory reason. Blocks deleting if active tasks depend on it; clears stage.task_id cleanly. */
export async function deleteLiaisonTask(id: string, reason: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const why = (reason || "").trim();
  if (!why) return fail("Give a reason for deleting this task.");
  const { data: task } = await supabaseAdmin.from("liaison_tasks").select("id, task_no, title, project_id, case_id").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!task || !inScope(ctx, task.project_id)) return fail("This task was not found.");
  if (!(await canLiaison(ctx.userId, "LIAISON_TASK_DELETE", { project_id: task.project_id }))) return fail("Your role cannot delete tasks.");
  const { data: dependents } = await supabaseAdmin.from("liaison_tasks").select("task_no").eq("depends_on_task_id", id).eq("is_deleted", false).order("task_no");
  if (dependents?.length) {
    return fail(`T-${dependents.map((d) => d.task_no).join(", T-")} depend${dependents.length === 1 ? "s" : ""} on this task. Delete or unlink dependent task${dependents.length === 1 ? "" : "s"} first.`);
  }
  // sub-tasks would be left without a parent: they go first (21 Dec 2026)
  const { data: children } = await supabaseAdmin.from("liaison_tasks").select("task_no").eq("parent_task_id", id).eq("is_deleted", false).order("task_no");
  if (children?.length) {
    return fail(`Sub-task${children.length === 1 ? "" : "s"} T-${children.map((d) => d.task_no).join(", T-")} must be deleted first.`);
  }
  const { error } = await supabaseAdmin
    .from("liaison_tasks")
    .update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: ctx.userId, delete_reason: why })
    .eq("id", id);
  if (error) return fail(error.message);
  await supabaseAdmin.from("liaison_case_stages").update({ task_id: null, updated_at: new Date().toISOString() }).eq("task_id", id);
  await writeTaskAudit(ctx, id, task.task_no, [{ action: "Deleted", field_label: "Task", old_display: task.title, new_display: "Deleted", reason: why }]);
  revalidatePath("/liaison");
  if (task.case_id) revalidatePath(`/liaison/cases/${task.case_id}`);
  return ok({ id });
}

export interface TaskDeletePlan {
  taskId: string;
  taskNo: number;
  title: string;
  canDeleteTask: boolean;
  /** Records that must go first, in the order to delete them (deepest first). */
  blockers: { id: string; taskNo: number; title: string; status: string; link: "Sub-task" | "Waits on it"; of: number; canDelete: boolean }[];
  /** Kept as history: daily logs written against the task. */
  dailyLogs: number;
  /** Milestone step this task does; it is unlinked, not deleted. */
  stage: string | null;
}

/**
 * Everything that hangs off a task, so the delete dialog can show it on the same page and the user
 * can clear it in order: sub-tasks and tasks that wait on it (and theirs), deepest first (21 Dec 2026).
 */
export async function getLiaisonTaskDeletePlan(id: string): Promise<Result<TaskDeletePlan>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!UUID_RE.test(id)) return fail("This task was not found.");
  const { data: task } = await supabaseAdmin.from("liaison_tasks").select("id, task_no, title, project_id").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!task || !inScope(ctx, task.project_id)) return fail("This task was not found.");

  type Node = { id: string; task_no: number; title: string; status: string; project_id: string };
  const found: { node: Node; link: "Sub-task" | "Waits on it"; of: number; depth: number }[] = [];
  const seen = new Set<string>([id]);
  let frontier: { id: string; no: number }[] = [{ id, no: task.task_no }];
  for (let depth = 1; frontier.length && depth <= 20 && found.length < 300; depth++) {
    const ids = frontier.map((f) => f.id);
    const noOf = new Map(frontier.map((f) => [f.id, f.no]));
    const [kids, waiters] = await Promise.all([
      supabaseAdmin.from("liaison_tasks").select("id, task_no, title, status, project_id, parent_task_id").in("parent_task_id", ids).eq("is_deleted", false),
      supabaseAdmin.from("liaison_tasks").select("id, task_no, title, status, project_id, depends_on_task_id").in("depends_on_task_id", ids).eq("is_deleted", false),
    ]);
    const next: { id: string; no: number }[] = [];
    const add = (rows: Record<string, unknown>[] | null, link: "Sub-task" | "Waits on it", key: string) => {
      for (const r of rows || []) {
        const rid = String(r.id);
        if (seen.has(rid)) continue;
        seen.add(rid);
        const node = { id: rid, task_no: Number(r.task_no), title: String(r.title || ""), status: String(r.status || ""), project_id: String(r.project_id) };
        found.push({ node, link, of: noOf.get(String(r[key])) ?? task.task_no, depth });
        next.push({ id: rid, no: node.task_no });
      }
    };
    add(kids.data as Record<string, unknown>[] | null, "Sub-task", "parent_task_id");
    add(waiters.data as Record<string, unknown>[] | null, "Waits on it", "depends_on_task_id");
    frontier = next;
  }

  const canDel = new Map<string, boolean>();
  for (const pid of new Set([task.project_id, ...found.map((f) => f.node.project_id)])) {
    canDel.set(pid, inScope(ctx, pid) && (await canLiaison(ctx.userId, "LIAISON_TASK_DELETE", { project_id: pid })));
  }

  const [{ count: logs }, { data: stageRow }] = await Promise.all([
    supabaseAdmin.from("liaison_daily_work_logs").select("id", { count: "exact", head: true }).eq("task_id", id).eq("is_deleted", false),
    supabaseAdmin.from("liaison_case_stages").select("seq, name, kase:liaison_cases(case_no)").eq("task_id", id).limit(1).maybeSingle(),
  ]);
  const kase = stageRow ? (Array.isArray(stageRow.kase) ? stageRow.kase[0] : stageRow.kase) : null;

  return ok({
    taskId: id,
    taskNo: task.task_no,
    title: task.title,
    canDeleteTask: canDel.get(task.project_id) ?? false,
    blockers: found
      .sort((a, b) => b.depth - a.depth || a.node.task_no - b.node.task_no)
      .map((f) => ({ id: f.node.id, taskNo: f.node.task_no, title: f.node.title, status: f.node.status, link: f.link, of: f.of, canDelete: canDel.get(f.node.project_id) ?? false })),
    dailyLogs: logs || 0,
    stage: stageRow ? `${(kase as { case_no?: string } | null)?.case_no || "Milestone"} · Step ${stageRow.seq} ${stageRow.name || ""}`.trim() : null,
  });
}

/* ------------------------------------------------------------------ */
/* Cases and stages                                                    */
/* ------------------------------------------------------------------ */

export type { CaseRow } from "@/lib/liaison/case-rows";

export async function listLiaisonCases(): Promise<Result<CaseRow[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const res = await loadCaseRows(ctx.projectIds);
  return res.error ? fail(res.error) : ok(res.rows);
}

export interface CaseInput {
  title: string;
  project_id: string;
  sub_project_id?: string | null;
  parent_case_id?: string | null;
  liaison_type_id?: string | null;
  template_id?: string | null;
  company_name?: string | null;
  route?: string | null;
  owner_id?: string | null;
  manager_id?: string | null;
  start_date?: string | null;
  priority?: string;
}

/** Rule 2 helper: validates one or more parent Milestone links (same project, acyclic DAG) and enforces SubMilestone.startDate >= MAX(Parent.endDate). */
async function validateParentMilestoneLink(
  projectId: string,
  parentCaseInput: string | string[] | null | undefined,
  childStartDate: string | null | undefined,
  selfCaseId?: string
): Promise<{ error?: string; parent?: { id: string; case_no: string; title: string; start_date: string | null; end_date: string | null }; normalizedIds?: string[] }> {
  const rawList = Array.isArray(parentCaseInput)
    ? parentCaseInput
    : parentCaseInput
      ? [parentCaseInput]
      : [];
  const parentIds = Array.from(
    new Set(rawList.map((v) => nullIfBlank(v) as string | null).filter((v): v is string => Boolean(v)))
  );
  if (!parentIds.length) return { normalizedIds: [] };
  for (const pid of parentIds) {
    if (!UUID_RE.test(pid)) return { error: "Choose valid parent milestones." };
    if (selfCaseId && pid === selfCaseId) return { error: "A milestone cannot be its own parent." };
  }

  const { data: projectCases, error } = await supabaseAdmin
    .from("liaison_cases")
    .select("id, case_no, title, project_id, parent_case_id, parent_case_ids, start_date, end_date, target_date")
    .eq("project_id", projectId)
    .eq("is_deleted", false);

  if (error && /parent_case_id/.test(error.message)) {
    return { normalizedIds: parentIds };
  }
  const byId = new Map((projectCases || []).map((c: any) => [String(c.id), c]));
  const getParentsOf = (node: any): string[] => {
    if (Array.isArray(node?.parent_case_ids) && node.parent_case_ids.length) {
      return node.parent_case_ids.map(String);
    }
    return node?.parent_case_id ? [String(node.parent_case_id)] : [];
  };

  let latestParent: { id: string; case_no: string; title: string; start_date: string | null; end_date: string | null } | undefined;

  for (const pid of parentIds) {
    const parent = byId.get(pid) as Record<string, any> | undefined;
    if (!parent) return { error: "One of the selected parent milestones was not found in this project." };

    if (selfCaseId) {
      const stack: string[] = [pid];
      const seen = new Set<string>();
      while (stack.length) {
        const cur = stack.pop()!;
        if (cur === selfCaseId) return { error: "Selected parent milestones would create a circular sub-milestone loop." };
        if (seen.has(cur)) continue;
        seen.add(cur);
        for (const nextP of getParentsOf(byId.get(cur))) stack.push(nextP);
      }
    }

    const parentEnd = (parent.end_date || parent.target_date || parent.start_date) as string | null;
    if (parentEnd && (!latestParent || !latestParent.end_date || parentEnd > latestParent.end_date)) {
      latestParent = {
        id: String(parent.id),
        case_no: String(parent.case_no),
        title: String(parent.title),
        start_date: parent.start_date ? String(parent.start_date) : null,
        end_date: parentEnd,
      };
    }
  }

  if (latestParent?.end_date && childStartDate && childStartDate < latestParent.end_date) {
    return {
      error: `Sub-milestone start date (${formatTenantDate(childStartDate)}) must be on or after the latest parent milestone end date (${latestParent.case_no}: ${formatTenantDate(latestParent.end_date)}).`,
    };
  }
  return {
    parent: latestParent,
    normalizedIds: parentIds,
  };
}

/** Enforces parent milestone floor on Sub-milestone child stages: no stage can start/end before Parent.end_date. */
function checkStageAgainstParentFloor(
  parent: { case_no: string; end_date: string | null } | undefined,
  stageLabel: string,
  plannedStart: string | null | undefined,
  plannedEnd: string | null | undefined
): string | null {
  const pEnd = parent?.end_date;
  if (!pEnd) return null;
  if (plannedStart && plannedStart < pEnd) {
    return `${stageLabel}: start date (${formatTenantDate(plannedStart)}) cannot be before Parent milestone ${parent.case_no}'s end date (${formatTenantDate(pEnd)}).`;
  }
  if (plannedEnd && plannedEnd < pEnd) {
    return `${stageLabel}: due date (${formatTenantDate(plannedEnd)}) cannot be before Parent milestone ${parent.case_no}'s end date (${formatTenantDate(pEnd)}).`;
  }
  return null;
}

/** Reads policy + whether an active DUE_DATE_EXTENSION workflow exists for a project. */
export async function getLiaisonExtensionPolicyInfo(projectId?: string | null): Promise<{
  settings: LiaisonExtendedSettings;
  hasCustomWorkflow: boolean;
}> {
  const [settings, { data: wfs }] = await Promise.all([
    readExtendedSettingsRaw(),
    supabaseAdmin
      .from("liaison_approval_workflows")
      .select("id, project_id")
      .eq("trigger_type", "DUE_DATE_EXTENSION")
      .eq("is_deleted", false)
      .eq("is_active", true),
  ]);
  const hasCustomWorkflow = (wfs || []).some(
    (w) => !w.project_id || (projectId && String(w.project_id) === String(projectId))
  );
  return { settings, hasCustomWorkflow };
}

/** Opens a case. With a process template, its stages are copied in with planned dates. */
export async function createLiaisonCase(input: CaseInput): Promise<Result<{ id: string; case_no: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const title = (input.title || "").trim();
  if (!title) return fail("Add a milestone title.");
  if (!input.project_id || !inScope(ctx, input.project_id)) return fail("Choose a project you can work in.");
  if (!(await canLiaison(ctx.userId, "LIAISON_CASE_CREATE", { project_id: input.project_id }))) return fail("Your role cannot open milestones.");
  const priority = (PRIORITIES as readonly string[]).includes(String(input.priority)) ? input.priority : "Medium";
  const start = input.start_date || todayIST();
  const parentCheck = await validateParentMilestoneLink(input.project_id, input.parent_case_id, start);
  if (parentCheck.error) return fail(parentCheck.error);
  const normalizedParentIds = parentCheck.normalizedIds ?? [];

  const settings = await readSettings(input.project_id);
  const templateStages = input.template_id ? await readTemplateStages(input.template_id) : [];
  const caseUserIds = [
    nullIfBlank(input.owner_id),
    nullIfBlank(input.manager_id),
    ...templateStages.map((s) => s.default_owner_id),
  ].filter(Boolean) as string[];
  if (caseUserIds.length) {
    const allowed = new Set((await liaisonPeople(input.project_id)).map((p) => p.id));
    if (caseUserIds.some((uid) => !allowed.has(uid))) {
      return fail("Owner, manager, and stage owners must have Liaison Tracker access for this project.");
    }
  }
  const planned = planTemplateStages(start, templateStages, settings);
  const lastEnd = planned.reduce<string | null>((m, st) => (st.planned_end && (!m || st.planned_end > m) ? st.planned_end : m), null);

  const { data, error } = await supabaseAdmin
    .from("liaison_cases")
    .insert({
      title,
      project_id: input.project_id,
      sub_project_id: nullIfBlank(input.sub_project_id),
      ...(normalizedParentIds.length
        ? { parent_case_id: normalizedParentIds[0], parent_case_ids: normalizedParentIds }
        : {}),
      liaison_type_id: nullIfBlank(input.liaison_type_id),
      template_id: nullIfBlank(input.template_id),
      company_name: nullIfBlank(input.company_name),
      route: nullIfBlank(input.route),
      owner_id: nullIfBlank(input.owner_id) || ctx.userId,
      manager_id: nullIfBlank(input.manager_id),
      start_date: start,
      target_date: lastEnd,
      priority,
      approval_status: "DRAFT",
      current_version_no: 1,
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
        ...(s.default_owner_id ? { owner_id: s.default_owner_id } : {}),
      }))
    );
    if (stErr) return fail(stErr.message);
    await linkStageDependencies(data.id, planned);
  }
  if (input.template_id) await copyTemplateExtras(ctx, data.id, input.template_id);
  await writeAudit(ctx, [{ entity_type: "case", entity_id: data.id, case_id: data.id, action: "Case opened", field_label: "Case", new_display: `${data.case_no} ${title}${planned.length ? ` · ${planned.length} stages, target ${lastEnd ? formatTenantDate(lastEnd) : "—"}` : ""}` }]);
  revalidatePath("/liaison/cases");
  revalidatePath("/liaison/milestones");
  return ok({ id: data.id, case_no: data.case_no });
}

type TemplateStageRow = { seq: number; name: string; responsible_party: string | null; authority_id: string | null; default_days: number; start_offset_days: number | null; unscheduled: boolean; is_milestone: boolean; needs_approval: boolean; default_owner_id: string | null; depends_on_seqs: number[] };

/** Template stages, with the planning, owner and dependency columns when their scripts have run. */
async function readTemplateStages(templateId: string): Promise<TemplateStageRow[]> {
  const withLinks = await supabaseAdmin
    .from("liaison_template_stages")
    .select("seq, name, responsible_party, authority_id, default_days, start_offset_days, unscheduled, is_milestone, needs_approval, default_owner_id, depends_on_seqs")
    .eq("template_id", templateId)
    .order("seq");
  if (!withLinks.error) return ((withLinks.data || []) as TemplateStageRow[]).map((r) => ({ ...r, depends_on_seqs: (r.depends_on_seqs || []).map(Number) }));
  return (await readTemplateStagesBasic(templateId)).map((r) => ({ ...r, default_owner_id: null, depends_on_seqs: [] }));
}

/** Copies template dependencies (by position) onto a case's stages (by id). */
async function linkStageDependencies(caseId: string, stages: { seq: number; depends_on_seqs?: number[] | null }[]) {
  if (!stages.some((s) => s.depends_on_seqs?.length)) return;
  const { data: rows } = await supabaseAdmin.from("liaison_case_stages").select("id, seq").eq("case_id", caseId);
  const idBySeq = new Map((rows || []).map((r) => [Number(r.seq), String(r.id)]));
  for (const st of stages) {
    const ids = (st.depends_on_seqs || []).map((d) => idBySeq.get(Number(d))).filter((x): x is string => !!x);
    const id = idBySeq.get(Number(st.seq));
    if (id && ids.length) await supabaseAdmin.from("liaison_case_stages").update({ depends_on_stage_ids: ids }).eq("id", id);
  }
}

async function readTemplateStagesBasic(templateId: string): Promise<Omit<TemplateStageRow, "default_owner_id" | "depends_on_seqs">[]> {
  const full = await supabaseAdmin
    .from("liaison_template_stages")
    .select("seq, name, responsible_party, authority_id, default_days, start_offset_days, unscheduled, is_milestone, needs_approval")
    .eq("template_id", templateId)
    .order("seq");
  if (!full.error) return (full.data || []) as Omit<TemplateStageRow, "default_owner_id" | "depends_on_seqs">[];
  const basic = await supabaseAdmin.from("liaison_template_stages").select("seq, name, responsible_party, authority_id, default_days, is_milestone, needs_approval").eq("template_id", templateId).order("seq");
  return ((basic.data || []) as Omit<TemplateStageRow, "start_offset_days" | "unscheduled" | "default_owner_id" | "depends_on_seqs">[]).map((r) => ({ ...r, start_offset_days: null, unscheduled: false }));
}

/** Copies a template's documents checklist and risks into a newly opened case. */
async function copyTemplateExtras(ctx: LiaisonContext, caseId: string, templateId: string) {
  const [docs, risks, stages] = await Promise.all([
    supabaseAdmin.from("liaison_template_documents").select("seq, name, stage_seq").eq("template_id", templateId).order("seq"),
    supabaseAdmin.from("liaison_template_risks").select("seq, risk, mitigation, impact").eq("template_id", templateId).order("seq"),
    supabaseAdmin.from("liaison_case_stages").select("id, seq, planned_start").eq("case_id", caseId),
  ]);
  const bySeq = new Map((stages.data || []).map((x) => [Number(x.seq), x]));
  if (docs.data?.length) {
    const { error } = await supabaseAdmin.from("liaison_case_documents").insert(
      docs.data.map((d) => {
        const st = d.stage_seq ? bySeq.get(Number(d.stage_seq)) : undefined;
        return { case_id: caseId, stage_id: st?.id || null, name: d.name, status: "Needed", needed_by: st?.planned_start || null, created_by: ctx.userId };
      })
    );
    if (error) console.warn("[liaison] template documents not copied:", error.message);
  }
  if (risks.data?.length) {
    const { error } = await supabaseAdmin.from("liaison_case_risks").insert(
      risks.data.map((r) => ({ case_id: caseId, risk: r.risk, mitigation: r.mitigation, impact: r.impact, created_by: ctx.userId }))
    );
    if (error) console.warn("[liaison] template risks not copied:", error.message);
  }
}

export interface CaseEditInput {
  title?: string;
  sub_project_id?: string | null;
  liaison_type_id?: string | null;
  company_name?: string | null;
  route?: string | null;
  owner_id?: string | null;
  manager_id?: string | null;
  start_date?: string | null;
  target_date?: string | null;
  priority?: string;
}

const CASE_FIELD_LABELS: Record<keyof CaseEditInput, string> = {
  title: "Title",
  sub_project_id: "Sub-project",
  liaison_type_id: "Liaison type",
  company_name: "Company name",
  route: "Route",
  owner_id: "Owner",
  manager_id: "Manager",
  start_date: "Start date",
  target_date: "Target date",
  priority: "Priority",
};

/** Edits a case's details. Every change is written to the case history. */
export async function updateLiaisonCase(id: string, patch: CaseEditInput, reason?: string): Promise<Result<{ changed: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: c } = await supabaseAdmin.from("liaison_cases").select("*").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!c || !inScope(ctx, c.project_id)) return fail("This milestone was not found.");
  if (!(await canLiaison(ctx.userId, "LIAISON_CASE_EDIT", { project_id: c.project_id }))) return fail("Your role cannot edit milestones.");
  const v: Record<string, unknown> = {};
  for (const k of Object.keys(CASE_FIELD_LABELS) as (keyof CaseEditInput)[]) {
    if (!(k in patch)) continue;
    const raw = patch[k];
    v[k] = typeof raw === "string" ? raw.trim() || null : raw ?? null;
  }
  if ("title" in v && !v.title) return fail("Add a milestone title.");
  if ("priority" in v && !(PRIORITIES as readonly string[]).includes(String(v.priority))) return fail("Choose a priority.");
  for (const k of ["start_date", "target_date"]) if (v[k] && !/^\d{4}-\d{2}-\d{2}$/.test(String(v[k]))) return fail("Enter dates as dates.");
  const start = (v.start_date ?? c.start_date) as string | null;
  const target = (v.target_date ?? c.target_date) as string | null;
  if (start && target && target < start) return fail("The target date cannot be before the start date.");
  if (v.sub_project_id) {
    const { data: sp } = await supabaseAdmin.from("liaison_sub_projects").select("project_id").eq("id", v.sub_project_id).maybeSingle();
    if (!sp || sp.project_id !== c.project_id) return fail("The sub-project belongs to another project.");
  }
  const people = [
    v.owner_id && v.owner_id !== c.owner_id ? v.owner_id : null,
    v.manager_id && v.manager_id !== c.manager_id ? v.manager_id : null,
  ].filter(Boolean).map(String);
  if (people.length) {
    const allowed = new Set((await liaisonPeople(c.project_id)).map((p) => p.id));
    if (people.some((pid) => !allowed.has(pid))) return fail("Owner and manager must have Liaison Tracker access for this project.");
  }
  if (
    String((c as Record<string, unknown>).approval_status || "APPROVED").toUpperCase() === "APPROVED" &&
    !isLiaisonAdminOrManagement(ctx)
  ) {
    return fail("This milestone is approved and read-only. Use Extend due date to request schedule changes.");
  }
  const changed = Object.keys(v).filter((k) => !sameValue(v[k], c[k]));
  if (!changed.length) return ok({ changed: 0 });
  if (
    ((Number((c as any).extension_count || 0) > 0 || Boolean(c.start_date)) && changed.includes("start_date")) ||
    ((Number((c as any).extension_count || 0) > 0 || Boolean(c.target_date)) && changed.includes("target_date"))
  ) {
    return fail("Existing dates are locked. Tick 'Extend target date' to extend the schedule.");
  }
  const why = (reason || "").trim();
  if (changed.includes("target_date") && c.target_date && !why) return fail("Give a reason for moving the target date.");
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const k of changed) update[k] = v[k];
  const { error } = await supabaseAdmin.from("liaison_cases").update(update).eq("id", id);
  if (error) return fail(error.message);

  const ids = new Set<string>();
  for (const k of ["owner_id", "manager_id"]) for (const x of [c[k], v[k]]) if (x) ids.add(String(x));
  const [{ data: users }, { data: subs }, { data: types }] = await Promise.all([
    ids.size ? supabaseAdmin.from("user_master").select("id, full_name").in("id", Array.from(ids)) : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
    supabaseAdmin.from("liaison_sub_projects").select("id, name").in("id", [c.sub_project_id, v.sub_project_id].filter(Boolean) as string[]),
    supabaseAdmin.from("liaison_types").select("id, name").in("id", [c.liaison_type_id, v.liaison_type_id].filter(Boolean) as string[]),
  ]);
  const names = new Map<string, string>([...(users || []), ...(subs || []).map((x) => ({ id: x.id, full_name: x.name })), ...(types || []).map((x) => ({ id: x.id, full_name: x.name }))].map((x) => [String(x.id), String(x.full_name)]));
  const show = (k: string, val: unknown) => (val === null || val === undefined || val === "" ? "—" : k.endsWith("_date") ? formatTenantDate(String(val)) : k.endsWith("_id") ? names.get(String(val)) || String(val) : String(val));
  await writeAudit(
    ctx,
    changed.map((k) => ({ entity_type: "case", entity_id: id, case_id: id, action: "Case updated", field_label: CASE_FIELD_LABELS[k as keyof CaseEditInput], old_display: show(k, c[k]), new_display: show(k, v[k]), reason: why || null }))
  );
  if (changed.includes("owner_id") && v.owner_id) {
    await notifyLiaison([String(v.owner_id)], ctx.userId, `Liaison case assigned: ${c.case_no}`, `${ctx.name} made you owner of "${v.title || c.title}".`, `/liaison/cases/${id}`, "LIAISON_TASK_ASSIGNED");
  }
  revalidatePath(`/liaison/cases/${id}`);
  return ok({ changed: changed.length });
}

/**
 * Plans the case's stages again from its template and start date (working days and holidays
 * from Settings). Only planned dates change; status, actual dates and approvals stay.
 */
export async function replanLiaisonCase(id: string, reason: string): Promise<Result<{ stages: number; target_date: string | null }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const why = (reason || "").trim();
  if (!why) return fail("Give a reason for planning the dates again.");
  const { data: c } = await supabaseAdmin.from("liaison_cases").select("id, project_id, template_id, start_date, target_date").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!c || !inScope(ctx, c.project_id)) return fail("This milestone was not found.");
  if (!(await canLiaison(ctx.userId, "LIAISON_CASE_EDIT", { project_id: c.project_id }))) return fail("Your role cannot edit milestones.");
  if (!c.template_id) return fail("This milestone was not opened from a template. Change stage dates one by one instead.");
  const [tpl, settings, { data: stages }] = await Promise.all([
    readTemplateStages(c.template_id),
    readSettings(c.project_id),
    supabaseAdmin.from("liaison_case_stages").select("id, seq, planned_start, planned_end").eq("case_id", id),
  ]);
  const planned = planTemplateStages(c.start_date || todayIST(), tpl, settings);
  const bySeq = new Map(planned.map((p) => [p.seq, p]));
  let n = 0;
  for (const st of stages || []) {
    const p = bySeq.get(Number(st.seq));
    if (!p || (p.planned_start === st.planned_start && p.planned_end === st.planned_end)) continue;
    const { error } = await supabaseAdmin.from("liaison_case_stages").update({ planned_start: p.planned_start, planned_end: p.planned_end, updated_at: new Date().toISOString() }).eq("id", st.id);
    if (error) return fail(error.message);
    n += 1;
  }
  const { data: after } = await supabaseAdmin.from("liaison_case_stages").select("planned_end").eq("case_id", id);
  const target = (after || []).reduce<string | null>((m, x) => (x.planned_end && (!m || x.planned_end > m) ? x.planned_end : m), null);
  await supabaseAdmin.from("liaison_cases").update({ target_date: target, updated_at: new Date().toISOString() }).eq("id", id);
  await writeAudit(ctx, [{ entity_type: "case", entity_id: id, case_id: id, action: "Plan dates recalculated", field_label: "Target date", old_display: c.target_date ? formatTenantDate(c.target_date) : "—", new_display: target ? formatTenantDate(target) : "—", reason: `${why} (${n} stage${n === 1 ? "" : "s"} moved)` }]);
  revalidatePath(`/liaison/cases/${id}`);
  return ok({ stages: n, target_date: target });
}

/** Changes a case's status. Closing or dropping a case needs the approve permission ("Approve marked stages and close cases"). */
export async function updateLiaisonCaseStatus(id: string, status: string, reason?: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: c } = await supabaseAdmin.from("liaison_cases").select("project_id, status").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!c || !inScope(ctx, c.project_id)) return fail("This milestone was not found.");
  if (status !== c.status && !(await isValidLiaisonMasterStatus(status))) return fail("Choose an active status from Masters.");
  if (!(await canLiaison(ctx.userId, "LIAISON_CASE_EDIT", { project_id: c.project_id }))) return fail("Your role cannot change milestones.");
  const closingMaster = (await getLiaisonMasterStatuses()).find((m) => m.name.toLowerCase() === status.toLowerCase())?.category === "Done";
  const closing = status === "Closed" || status === "Dropped" || closingMaster;
  if (closing && !(await canLiaison(ctx.userId, "LIAISON_APPROVE", { project_id: c.project_id }))) return fail("Only someone who can approve may close or drop a milestone.");
  if (c.status === status) return ok({ id });
  const why = (reason || "").trim();
  if (closing && !why) return fail(`Give a reason for marking the milestone ${status.toLowerCase()}.`);
  const { error } = await supabaseAdmin
    .from("liaison_cases")
    .update({ status, closed_at: status === "Closed" || closingMaster ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return fail(error.message);
  await writeAudit(ctx, [{ entity_type: "case", entity_id: id, case_id: id, action: "Status changed", field_label: "Case status", old_display: c.status, new_display: status, reason: why || null }]);
  revalidatePath(`/liaison/cases/${id}`);
  return ok({ id });
}

export interface CaseHistoryRow {
  id: string;
  entity_type: string;
  action: string;
  field_label: string;
  old_display: string | null;
  new_display: string | null;
  reason: string | null;
  actor_name: string | null;
  actor_role: string | null;
  created_at: string;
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
    duration_days: number | null;
    pending_boundary_dates: Record<string, unknown> | null;
    actual_end: string | null;
    status: string;
    is_milestone: boolean;
    needs_approval: boolean;
    approved_at: string | null;
    approved_by_name: string | null;
    actual_start: string | null;
    authority_id: string | null;
    remarks: string | null;
    original_start_date: string | null;
    original_end_date: string | null;
    extended_start_date: string | null;
    extended_end_date: string | null;
    extended_days: number;
    extension_count: number;
    last_extended_at: string | null;
    last_extended_by_name: string | null;
    /** The person answerable for this stage. */
    owner_id: string | null;
    owner_name: string | null;
    /** Stages that must be done (or skipped) before this one can start. */
    depends_on_stage_ids: string[];
    /** Whose approval the stage needs before its task is made, and where that stands. */
    approver_id: string | null;
    approver_name: string | null;
    plan_status: string | null;
    plan_note: string | null;
    task_id: string | null;
  }[];
  /** The signed-in user, to offer Approve on stages waiting for them. */
  me: string;
  can_stage_approve: boolean;
  tasks: TaskListRow[];
  history: CaseHistoryRow[];
  can_add_stage: boolean;
  can_update_stage: boolean;
  can_delete_stage: boolean;
  can_delete_case: boolean;
  can_approve: boolean;
  can_edit_case: boolean;
  can_close: boolean;
  can_export: boolean;
  /** Active statuses and priorities from Liaison masters (Settings > Masters), in their set order. */
  master_statuses: { name: string; category: string }[];
  master_priorities: string[];
  approval_mandatory: boolean;
  has_template: boolean;
  parent_case?: { id: string; case_no: string; title: string; start_date: string | null; end_date: string | null } | null;
  extension_policy?: { settings: LiaisonExtendedSettings; hasCustomWorkflow: boolean };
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
  if (!c || !inScope(ctx, c.project_id)) return fail("This milestone was not found, or it is in a project you cannot see.");
  const [stages, tasks, history, settings, extPolicy] = await Promise.all([
    supabaseAdmin.from("liaison_case_stages").select("*, authority:liaison_authorities(name), approver:user_master!liaison_case_stages_approved_by_fkey(full_name)").eq("case_id", id).order("seq"),
    listLiaisonTasks({ case_id: id, status: "all" }),
    supabaseAdmin
      .from("liaison_audit_logs")
      .select("id, entity_type, action, field_label, old_display, new_display, reason, actor_name, actor_role, created_at")
      .eq("case_id", id)
      .order("created_at", { ascending: false })
      .limit(200),
    readSettings(),
    getLiaisonExtensionPolicyInfo(c.project_id),
  ]);
  let parentCaseInfo: { id: string; case_no: string; title: string; start_date: string | null; end_date: string | null } | null = null;
  if ((c as any).parent_case_id) {
    const { data: pc } = await supabaseAdmin
      .from("liaison_cases")
      .select("id, case_no, title, start_date, end_date, target_date")
      .eq("id", (c as any).parent_case_id)
      .maybeSingle();
    if (pc) {
      parentCaseInfo = {
        id: String(pc.id),
        case_no: String(pc.case_no),
        title: String(pc.title),
        start_date: pc.start_date ? String(pc.start_date) : null,
        end_date: (pc.end_date || pc.target_date || null) as string | null,
      };
    }
  }
  const extActorIds = Array.from(
    new Set(
      [c.last_extended_by, ...(stages.data || []).flatMap((s: any) => [s?.last_extended_by, s?.owner_id, s?.approver_id])].filter(Boolean)
    )
  );
  const extActorMap = new Map<string, string>();
  if (extActorIds.length > 0) {
    const { data: extUsers } = await supabaseAdmin.from("user_master").select("id, full_name").in("id", extActorIds);
    (extUsers || []).forEach((u: any) => {
      if (u?.id && u?.full_name) extActorMap.set(String(u.id), String(u.full_name));
    });
  }
  // A stage keeps task_id after its task is deleted: treat a deleted task as no task, so no dead link
  // is offered and the stage can get a new task. Restoring the task brings the link back.
  const stageTaskIds = (stages.data || []).map((s: any) => s?.task_id).filter(Boolean) as string[];
  const liveTaskIds = new Set<string>();
  if (stageTaskIds.length) {
    const { data: live } = await supabaseAdmin.from("liaison_tasks").select("id").in("id", stageTaskIds).eq("is_deleted", false);
    (live || []).forEach((t: { id: string }) => liveTaskIds.add(String(t.id)));
  }
  const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
  const [masterStatuses, masterPriorities] = await Promise.all([getLiaisonMasterStatuses(), getLiaisonMasterPriorities()]);
  return ok({
    master_statuses: masterStatuses.map((m) => ({ name: m.name, category: m.category })),
    master_priorities: masterPriorities.map((m) => m.name),
    case: { ...c, last_extended_by_name: c.last_extended_by ? (extActorMap.get(String(c.last_extended_by)) || null) : null },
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
      duration_days: s.duration_days !== null && s.duration_days !== undefined ? Number(s.duration_days) : computeInclusiveDurationDays((s.planned_start as string) || null, (s.planned_end as string) || null),
      pending_boundary_dates: (s.pending_boundary_dates as Record<string, unknown>) || null,
      actual_end: (s.actual_end as string) || null,
      status: String(s.status),
      is_milestone: Boolean(s.is_milestone),
      needs_approval: Boolean(s.needs_approval),
      approved_at: (s.approved_at as string) || null,
      approved_by_name: one(s.approver as { full_name: string } | null)?.full_name || null,
      actual_start: (s.actual_start as string) || null,
      authority_id: (s.authority_id as string) || null,
      remarks: (s.remarks as string) || null,
      original_start_date: (s.original_start_date as string) || null,
      original_end_date: (s.original_end_date as string) || null,
      extended_start_date: (s.extended_start_date as string) || null,
      extended_end_date: (s.extended_end_date as string) || null,
      extended_days: Number(s.extended_days || 0),
      extension_count: Number(s.extension_count || 0),
      last_extended_at: (s.last_extended_at as string) || null,
      last_extended_by_name: s.last_extended_by ? (extActorMap.get(String(s.last_extended_by)) || null) : null,
      owner_id: (s.owner_id as string) || null,
      owner_name: s.owner_id ? extActorMap.get(String(s.owner_id)) || null : null,
      depends_on_stage_ids: Array.isArray(s.depends_on_stage_ids) ? (s.depends_on_stage_ids as string[]).map(String) : [],
      approver_id: (s.approver_id as string) || null,
      approver_name: s.approver_id ? extActorMap.get(String(s.approver_id)) || null : null,
      plan_status: (s.plan_status as string) || null,
      plan_note: (s.plan_note as string) || null,
      task_id: s.task_id && liveTaskIds.has(String(s.task_id)) ? String(s.task_id) : null,
    })),
    me: ctx.userId,
    can_stage_approve: hasPerm(ctx, "LIAISON_STAGE_APPROVE"),
    tasks: tasks.success ? tasks.data : [],
    history: (history.data || []) as CaseHistoryRow[],
    can_add_stage: hasPerm(ctx, "LIAISON_STAGE_CREATE"),
    can_update_stage: hasPerm(ctx, "LIAISON_STAGE_UPDATE"),
    can_delete_stage: hasPerm(ctx, "LIAISON_STAGE_DELETE"),
    can_delete_case: hasPerm(ctx, "LIAISON_CASE_DELETE"),
    can_approve: hasPerm(ctx, "LIAISON_APPROVE"),
    can_edit_case: hasPerm(ctx, "LIAISON_CASE_EDIT"),
    can_close: hasPerm(ctx, "LIAISON_CASE_EDIT") && hasPerm(ctx, "LIAISON_APPROVE"),
    can_export: hasPerm(ctx, "LIAISON_EXPORT"),
    approval_mandatory: settings.approval_mandatory,
    has_template: Boolean(c.template_id),
    parent_case: parentCaseInfo,
    extension_policy: extPolicy,
  });
}

/**
 * Moves a stage's status, approves it, or saves remarks. A stage that needs approval (its own
 * setting, or approval mandatory in Settings) can be marked done only after it is approved.
 * Every change is written to the case history.
 */
export async function updateLiaisonStage(stageId: string, patch: { status?: string; remarks?: string; approve?: boolean }): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: s } = await supabaseAdmin.from("liaison_case_stages").select("*, kase:liaison_cases(project_id)").eq("id", stageId).maybeSingle();
  const kase = s ? (Array.isArray(s.kase) ? s.kase[0] : s.kase) : null;
  if (!s || !kase || !inScope(ctx, kase.project_id)) return fail("This stage was not found.");
  const settings = await readSettings();
  const needsApproval = settings.approval_mandatory || Boolean(s.needs_approval);
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const audit: AuditInput[] = [];
  const base = { entity_type: "stage", entity_id: stageId, case_id: s.case_id as string };
  const label = `Stage ${s.seq}: ${s.name}`;

  if (patch.approve) {
    if (!(await canLiaison(ctx.userId, "LIAISON_STAGE_APPROVE", { project_id: kase.project_id })) && !(await canLiaison(ctx.userId, "LIAISON_APPROVE", { project_id: kase.project_id }))) {
      return fail("Your role cannot approve stages.");
    }
    if (s.approved_at) return fail("This stage is already approved.");
    update.approved_by = ctx.userId;
    update.approved_at = new Date().toISOString();
    audit.push({ ...base, action: "Stage approved", field_label: label, old_display: "Waiting for approval", new_display: "Approved" });
  }
  if (patch.status !== undefined && patch.status !== s.status) {
    if (!(await isValidLiaisonMasterStatus(patch.status))) return fail("Choose an active stage status from Masters.");
    if (!(await canLiaison(ctx.userId, "LIAISON_STAGE_UPDATE", { project_id: kase.project_id }))) return fail("Your role cannot update stages.");
    if (patch.status === "Done" && needsApproval && !s.approved_at && !patch.approve) return fail("This stage needs approval before it can be marked done.");
    if (patch.status === "In progress" || patch.status === "Done" || patch.status === "Waiting on authority") {
      const waiting = await openDependencies(s.depends_on_stage_ids);
      if (waiting.length) return fail(`${OUT_OF_ORDER} Stage ${s.seq} waits for ${waiting.map((w) => `stage ${w.seq}. ${w.name}`).join(", ")}. Finish ${waiting.length === 1 ? "it" : "them"} first, or mark ${waiting.length === 1 ? "it" : "them"} skipped.`);
    }
    const reopening = (s.status === "Done" || s.status === "Skipped") && patch.status !== "Done" && patch.status !== "Skipped";
    if (reopening) {
      const { data: dependents } = await supabaseAdmin
        .from("liaison_case_stages")
        .select("seq, name, status")
        .eq("case_id", s.case_id)
        .contains("depends_on_stage_ids", [stageId])
        .order("seq");
      const activeDeps = (dependents || []).filter((d) => d.status === "In progress" || d.status === "Waiting on authority" || d.status === "Done");
      if (activeDeps.length) {
        return fail(`Stage${activeDeps.length === 1 ? "" : "s"} ${activeDeps.map((d) => `${d.seq}. ${d.name}`).join(", ")} depend${activeDeps.length === 1 ? "s" : ""} on this stage and ${activeDeps.length === 1 ? "is" : "are"} already started or done. Reset ${activeDeps.length === 1 ? "that stage" : "those stages"} first.`);
      }
    }
    update.status = patch.status;
    if (patch.status === "In progress" && !s.actual_start) update.actual_start = todayIST();
    if (patch.status === "Done") {
      if (!s.actual_start) update.actual_start = todayIST();
      update.actual_end = s.actual_end || todayIST();
    } else update.actual_end = null;
    audit.push({ ...base, action: "Stage status changed", field_label: label, old_display: s.status, new_display: patch.status });
  }
  if (patch.remarks !== undefined && (patch.remarks.trim() || null) !== (s.remarks || null)) {
    if (!(await canLiaison(ctx.userId, "LIAISON_STAGE_UPDATE", { project_id: kase.project_id }))) return fail("Your role cannot update stages.");
    update.remarks = patch.remarks.trim() || null;
    audit.push({ ...base, action: "Stage remarks", field_label: label, old_display: s.remarks || "—", new_display: (update.remarks as string) || "—" });
  }
  if (!audit.length) return ok({ id: stageId });

  const { error } = await supabaseAdmin.from("liaison_case_stages").update(update).eq("id", stageId);
  if (error) return fail(error.message);
  await writeAudit(ctx, audit);
  if (update.status === "Done" || update.status === "Skipped") await rescheduleDependents(ctx, s.case_id as string);
  revalidatePath(`/liaison/cases/${s.case_id}`);
  return ok({ id: stageId });
}

/** The stages in the list that are not done or skipped yet, in order. */
/** Starts every "not in order yet" error, so screens can show it as a popup instead of a toast. */
const OUT_OF_ORDER = "Not in order yet.";

async function openDependencies(ids: unknown): Promise<{ id: string; seq: number; name: string }[]> {
  return findOpenStageDependencies(ids);
}

/**
 * When a stage ends later than planned, moves the stages that wait on it (and the ones that wait
 * on those) later by the same number of days. Returns how many stages moved.
 */
async function rescheduleDependents(ctx: LiaisonContext, caseId: string): Promise<number> {
  return rescheduleLiaisonDependents(ctx, caseId);
}

/** Keeps each stage task's depends_on_task_id in sync with its stage's depends_on_stage_ids. */
async function syncStageTaskDependencies(caseId: string) {
  const { data: stages } = await supabaseAdmin
    .from("liaison_case_stages")
    .select("id, seq, task_id, depends_on_stage_ids")
    .eq("case_id", caseId)
    .order("seq");
  if (!stages?.length) return;
  const stageIds = stages.map((s) => String(s.id));
  const byStage = new Map(stages.map((s) => [String(s.id), s]));
  const taskIds = stages.map((s) => s.task_id).filter(Boolean).map(String);
  if (!taskIds.length) return;
  const { data: taskRows } = await supabaseAdmin
    .from("liaison_tasks")
    .select("id, stage_id, status, depends_on_task_id, is_deleted")
    .in("id", taskIds);
  const activeTask = new Map((taskRows || []).filter((t) => !t.is_deleted).map((t) => [String(t.id), t]));
  const stageTaskIdSet = new Set((taskRows || []).map((t) => String(t.id)));
  void stageIds;
  for (const s of stages) {
    if (!s.task_id) continue;
    const t = activeTask.get(String(s.task_id));
    if (!t || t.status === "Done") continue;
    const parentTasks = (Array.isArray(s.depends_on_stage_ids) ? (s.depends_on_stage_ids as string[]) : [])
      .map((did) => byStage.get(String(did)))
      .filter((p) => p && p.task_id && p.task_id !== s.task_id && activeTask.has(String(p.task_id)))
      .sort((a, b) => Number(b!.seq) - Number(a!.seq));
    const expectedDepTaskId = parentTasks[0]?.task_id ? String(parentTasks[0].task_id) : null;
    if (expectedDepTaskId) {
      if (t.depends_on_task_id !== expectedDepTaskId) {
        await supabaseAdmin.from("liaison_tasks").update({ depends_on_task_id: expectedDepTaskId, updated_at: new Date().toISOString() }).eq("id", t.id);
      }
    } else if (t.depends_on_task_id && stageTaskIdSet.has(String(t.depends_on_task_id))) {
      await supabaseAdmin.from("liaison_tasks").update({ depends_on_task_id: null, updated_at: new Date().toISOString() }).eq("id", t.id);
    }
  }
}

/**
 * Checks a stage's owner and dependencies: the owner must have Liaison access, and each stage it
 * depends on must be in the same case, not the stage itself, and must not lead back to it.
 */
async function checkStageLinks(caseId: string, stageId: string | null, v: Record<string, unknown>): Promise<string | null> {
  if (v.owner_id) {
    const { data: caseRow } = await supabaseAdmin.from("liaison_cases").select("project_id").eq("id", caseId).maybeSingle();
    const people = await liaisonPeople(caseRow?.project_id ? String(caseRow.project_id) : undefined);
    if (!people.some((p) => p.id === v.owner_id)) return "Choose a stage owner who has Liaison access for this project.";
  }
  if (!("depends_on_stage_ids" in v)) return null;
  const deps = (v.depends_on_stage_ids as string[]) || [];
  if (!deps.length) return null;
  if (stageId && deps.includes(stageId)) return "A stage cannot depend on itself.";
  const { data } = await supabaseAdmin.from("liaison_case_stages").select("id, seq, depends_on_stage_ids").eq("case_id", caseId);
  const graph = new Map((data || []).map((r) => [String(r.id), (Array.isArray(r.depends_on_stage_ids) ? r.depends_on_stage_ids : []) as string[]]));
  if (deps.some((d) => !graph.has(d))) return "A stage can depend only on stages of the same case.";
  if (stageId) {
    graph.set(stageId, deps);
    // Walk back from each dependency: reaching this stage again means a loop.
    const seen = new Set<string>();
    const stack = [...deps];
    while (stack.length) {
      const cur = stack.pop()!;
      if (cur === stageId) {
        const seqOf = new Map((data || []).map((r) => [String(r.id), Number(r.seq)]));
        return `That would make a loop: a stage it depends on already waits for stage ${seqOf.get(stageId)}.`;
      }
      if (seen.has(cur)) continue;
      seen.add(cur);
      stack.push(...(graph.get(cur) || []));
    }
  }
  return null;
}

export interface StageInput {
  name?: string;
  responsible_party?: string | null;
  authority_id?: string | null;
  planned_start?: string | null;
  planned_end?: string | null;
  duration_days?: number | null;
  actual_start?: string | null;
  actual_end?: string | null;
  is_milestone?: boolean;
  needs_approval?: boolean;
  remarks?: string | null;
  owner_id?: string | null;
  depends_on_stage_ids?: string[];
  confirm_boundary_extension?: boolean;
  boundary_reason?: string | null;
}

const STAGE_FIELD_LABELS: Record<Exclude<keyof StageInput, "confirm_boundary_extension" | "boundary_reason">, string> = {
  name: "Name",
  responsible_party: "Responsibility",
  authority_id: "Authority",
  planned_start: "Planned start",
  planned_end: "Planned end",
  duration_days: "Duration (days)",
  actual_start: "Actual start",
  actual_end: "Actual end",
  is_milestone: "Milestone",
  needs_approval: "Needs approval",
  remarks: "Remarks",
  owner_id: "Stage owner",
  depends_on_stage_ids: "Depends on",
};
/** Fields that change the plan; the rest record what happened. */
const STAGE_PLAN_FIELDS = ["name", "responsible_party", "authority_id", "planned_start", "planned_end", "duration_days", "is_milestone", "needs_approval", "owner_id", "depends_on_stage_ids"];

function cleanStageInput(input: StageInput): { v: Record<string, unknown>; error: string | null } {
  const v: Record<string, unknown> = {};
  for (const k of Object.keys(STAGE_FIELD_LABELS) as (keyof typeof STAGE_FIELD_LABELS)[]) {
    if (!(k in input)) continue;
    const raw = input[k];
    if (k === "depends_on_stage_ids") {
      v[k] = Array.from(new Set((Array.isArray(raw) ? raw : []).map((x) => String(x).trim()).filter((x) => UUID_RE.test(x)))).sort();
      continue;
    }
    if (k === "duration_days") {
      if (raw === null || raw === undefined || raw === "") {
        v[k] = null;
      } else {
        const d = Math.floor(Number(raw));
        if (!Number.isFinite(d) || d < 0) return { v, error: "Duration (days) must be 0 or more." };
        v[k] = d >= 1 ? d : null;
      }
      continue;
    }
    v[k] = typeof raw === "string" ? raw.trim() || null : raw ?? null;
  }
  if (v.owner_id && !UUID_RE.test(String(v.owner_id))) return { v, error: "Choose a stage owner from the list." };
  if ("name" in v && !v.name) return { v, error: "Add a stage name." };
  for (const k of ["planned_start", "planned_end", "actual_start", "actual_end"]) if (v[k] && !/^\d{4}-\d{2}-\d{2}$/.test(String(v[k]))) return { v, error: "Enter dates as dates." };
  if ("is_milestone" in v) v.is_milestone = Boolean(v.is_milestone);
  if ("needs_approval" in v) v.needs_approval = Boolean(v.needs_approval);
  return { v, error: null };
}

async function stageCaseContext(ctx: LiaisonContext, caseId: string, perm: LiaisonPermission): Promise<{ project_id: string } | string> {
  const { data: c } = await supabaseAdmin.from("liaison_cases").select("project_id").eq("id", caseId).eq("is_deleted", false).maybeSingle();
  if (!c || !inScope(ctx, c.project_id)) return "This milestone was not found.";
  if (!(await canLiaison(ctx.userId, perm, { project_id: c.project_id }))) {
    if (perm === "LIAISON_STAGE_CREATE") return "Your role cannot add stages.";
    if (perm === "LIAISON_STAGE_DELETE") return "Your role cannot remove stages.";
    if (perm === "LIAISON_CASE_EDIT") return "Your role cannot change a case's stages.";
    return "Your role cannot update stages.";
  }
  return c;
}

/** Keeps the Milestone's start, end and target dates synced cleanly to its active Stage envelope + baseline. */
async function syncCaseTarget(caseId: string) {
  return syncLiaisonMilestoneTargetDates(caseId);
}

/** Adds a stage at the end of a case, evaluating Rules 1, 3 & 4 against the immediate Milestone / Sub-Milestone. */
export async function addLiaisonStage(caseId: string, input: StageInput): Promise<Result<{ id: string; pending_approval?: boolean; request_no?: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const c = await stageCaseContext(ctx, caseId, "LIAISON_STAGE_CREATE");
  if (typeof c === "string") return fail(c);
  const { v, error: err } = cleanStageInput(input);
  if (err) return fail(err);
  if (!v.name) return fail("Add a stage name.");
  const linkErr = await checkStageLinks(caseId, null, v);
  if (linkErr) return fail(linkErr);

  const [{ data: kase }, { data: existingStages }] = await Promise.all([
    supabaseAdmin
      .from("liaison_cases")
      .select("id, case_no, title, project_id, sub_project_id, parent_case_id, owner_id, priority, start_date, end_date, target_date, original_start_date, original_end_date")
      .eq("id", caseId)
      .maybeSingle(),
    supabaseAdmin
      .from("liaison_case_stages")
      .select("id, seq, planned_start, planned_end, actual_end, status")
      .eq("case_id", caseId)
      .order("seq"),
  ]);
  if (!kase) return fail("This milestone was not found.");

  const kaseStart = kase.start_date ? String(kase.start_date) : todayIST();
  const kaseEnd = (kase.end_date || kase.target_date || kaseStart) as string;
  const stageMap = new Map((existingStages || []).map((st) => [String(st.id), st]));

  // Rule 4 ("Start After") + Rule 3 (First stage default start + inclusive duration_days)
  const deps = Array.isArray(v.depends_on_stage_ids) ? (v.depends_on_stage_ids as string[]) : [];
  if (deps.length > 0) {
    const depEnds = deps
      .map((did) => stageMap.get(did))
      .filter(Boolean)
      .map((d) => (d!.status === "Done" ? d!.actual_end || d!.planned_end : d!.planned_end));
    const chainedStart = computeStartAfterDate(depEnds);
    if (chainedStart) v.planned_start = chainedStart;
  } else if (!v.planned_start && (existingStages || []).length === 0) {
    v.planned_start = kaseStart;
  }

  const reqDuration = typeof v.duration_days === "number" ? v.duration_days : null;
  if (v.planned_start && reqDuration !== null && reqDuration >= 0) {
    v.planned_end = computeInclusiveEndDate(String(v.planned_start), reqDuration);
  } else if (v.planned_start && v.planned_end && !reqDuration) {
    const calcDur = computeInclusiveDurationDays(String(v.planned_start), String(v.planned_end));
    v.duration_days = calcDur && calcDur >= 1 ? calcDur : null;
  }

  if (v.planned_start && v.planned_end && String(v.planned_end) < String(v.planned_start)) {
    return fail("The planned end cannot be before the planned start.");
  }

  const requestedStart = (v.planned_start as string | null) || null;
  const requestedEnd = (v.planned_end as string | null) || null;
  if ((kase as Record<string, unknown>).parent_case_id) {
    const pCheck = await validateParentMilestoneLink(
      String(kase.project_id),
      String((kase as Record<string, unknown>).parent_case_id),
      undefined,
      caseId
    );
    if (pCheck.error) return fail(pCheck.error);
    const floorErr = checkStageAgainstParentFloor(pCheck.parent, String(v.name || "New stage"), requestedStart, requestedEnd);
    if (floorErr) return fail(floorErr);
  }
  const boundary = evaluateMilestoneBoundary(kaseStart, kaseEnd, [
    { planned_start: requestedStart, planned_end: requestedEnd, status: "Not started" },
  ]);

  if (boundary.exceedsStart || boundary.exceedsEnd) {
    if (!input.confirm_boundary_extension) {
      return fail(
        boundary.exceedsStart
          ? "Start date is going to be less than the Milestone start date. Confirm to continue."
          : "End date is going to be greater than the Milestone end date. Confirm to continue."
      );
    }
  }

  const lastSeq = (existingStages || []).reduce((m, x) => Math.max(m, Number(x.seq || 0)), 0);
  const seq = lastSeq + 1;

  // Prepare insert row; if workflow approval is needed for boundary, insert clamped within bounds & attach pending request
  const insertPayload: Record<string, unknown> = {
    ...v,
    case_id: caseId,
    seq,
    original_start_date: requestedStart,
    original_end_date: requestedEnd,
  };
  let needsPendingApproval = false;
  if (boundary.exceedsStart || boundary.exceedsEnd) {
    const { autoApproved } = await (await import("@/lib/actions/liaison-daily")).resolveWorkflowAndSteps(
      "DUE_DATE_EXTENSION",
      String(kase.project_id),
      { deltaDays: boundary.maxExtensionDays }
    );
    if (!autoApproved) {
      needsPendingApproval = true;
      const clampedStart = requestedStart && requestedStart < kaseStart ? kaseStart : requestedStart;
      const clampedEnd = requestedEnd && requestedEnd > kaseEnd ? kaseEnd : requestedEnd;
      insertPayload.planned_start = clampedStart && clampedEnd && clampedStart > clampedEnd ? clampedEnd : clampedStart;
      insertPayload.planned_end = clampedEnd;
      insertPayload.duration_days = computeInclusiveDurationDays(
        insertPayload.planned_start as string | null,
        insertPayload.planned_end as string | null
      );
    }
  }

  let insRes = await supabaseAdmin.from("liaison_case_stages").insert(insertPayload).select("*").single();
  if (insRes.error && /duration_days|pending_boundary_dates/.test(insRes.error.message)) {
    delete insertPayload.duration_days;
    insRes = await supabaseAdmin.from("liaison_case_stages").insert(insertPayload).select("*").single();
  }
  const { data, error } = insRes;
  if (error || !data) return fail(error?.message || "Could not add stage.");

  let pendingReqNo: string | undefined;
  if (needsPendingApproval && requestedStart && requestedEnd) {
    const govRes = await processStageBoundaryGovernance({
      actorUserId: ctx.userId,
      actorName: ctx.name,
      projectId: String(kase.project_id),
      caseId,
      caseNo: String(kase.case_no),
      caseTitle: String(kase.title),
      stageId: String(data.id),
      stageSeq: seq,
      stageName: String(v.name),
      previousStart: (insertPayload.planned_start as string | null) || kaseStart,
      previousEnd: (insertPayload.planned_end as string | null) || kaseEnd,
      previousDurationDays: (insertPayload.duration_days as number | null) ?? null,
      requestedStart,
      requestedEnd,
      requestedDurationDays: reqDuration ?? computeInclusiveDurationDays(requestedStart, requestedEnd),
      milestoneStart: kaseStart,
      milestoneEnd: kaseEnd,
      deltaDays: boundary.maxExtensionDays,
      boundaryType: boundary.exceedsStart && boundary.exceedsEnd ? "both" : boundary.exceedsStart ? "start" : "end",
      reason: (input.boundary_reason || "").trim() || `Stage ${seq} schedule extension`,
    });
    if ("error" in govRes) return fail(govRes.error);
    if (govRes.mode === "PENDING_APPROVAL") pendingReqNo = govRes.requestNo;
  } else {
    if (boundary.exceedsStart && boundary.minStageStart) {
      await supabaseAdmin.from("liaison_cases").update({ start_date: boundary.minStageStart, updated_at: new Date().toISOString() }).eq("id", caseId);
    }
    if (boundary.exceedsEnd && boundary.maxStageEnd) {
      const endPatch: Record<string, unknown> = { end_date: boundary.maxStageEnd, target_date: boundary.maxStageEnd, updated_at: new Date().toISOString() };
      const up = await supabaseAdmin.from("liaison_cases").update(endPatch).eq("id", caseId);
      if (up.error && /end_date/.test(up.error.message)) {
        await supabaseAdmin.from("liaison_cases").update({ target_date: boundary.maxStageEnd, updated_at: new Date().toISOString() }).eq("id", caseId);
      }
    }
    await syncCaseTarget(caseId);
  }

  const audit: AuditInput[] = [{ entity_type: "stage", entity_id: data.id, case_id: caseId, action: "Stage added", field_label: `Stage ${seq}`, new_display: String(v.name) }];
  if (!needsPendingApproval && boundary.exceedsStart && boundary.minStageStart) {
    audit.push({
      entity_type: "case",
      entity_id: caseId,
      case_id: caseId,
      action: "Milestone start adjusted",
      field_label: "Start date",
      old_display: kaseStart ? formatTenantDate(kaseStart) : "—",
      new_display: formatTenantDate(boundary.minStageStart),
      reason: (input.boundary_reason || "").trim() || `Milestone start date changed automatically based on Stage ${seq} start date.`,
    });
  }
  if (!needsPendingApproval && boundary.exceedsEnd && boundary.maxStageEnd) {
    audit.push({
      entity_type: "case",
      entity_id: caseId,
      case_id: caseId,
      action: "Milestone end extended",
      field_label: "End date",
      old_display: kaseEnd ? formatTenantDate(kaseEnd) : "—",
      new_display: formatTenantDate(boundary.maxStageEnd),
      reason: (input.boundary_reason || "").trim() || `Milestone end date extended automatically based on Stage ${seq} due date.`,
    });
  }
  const row = data as StageRow;
  if (row.owner_id) {
    if (row.needs_approval && row.approver_id) {
      await sendStageForApproval(ctx, kase, row.id, row.approver_id, row.name, false);
      audit.push({ entity_type: "stage", entity_id: row.id, case_id: caseId, action: "Sent for approval", field_label: `Stage ${seq}: ${row.name}`, new_display: "Waiting for approval" });
    } else if (LIAISON_TASKS_ENABLED) {
      const made = await createStageTask(ctx, kase, { ...row, plan_status: null }, await readSettings());
      if (typeof made !== "string") audit.push({ entity_type: "stage", entity_id: row.id, case_id: caseId, action: "Task made", field_label: `Stage ${seq}: ${row.name}`, new_display: `T-${made.task_no}` });
    }
  }
  await writeAudit(ctx, audit);
  if (!needsPendingApproval) await rescheduleDependents(ctx, caseId);
  await syncStageTaskDependencies(caseId);
  revalidatePath(`/liaison/cases/${caseId}`);
  revalidatePath("/liaison/approvals");
  return ok({ id: data.id, ...(pendingReqNo ? { pending_approval: true, request_no: pendingReqNo } : {}) });
}

/**
 * Edits a stage. Enforces Rules 1, 3, and 4 (durationDays inclusive calculation, "Start After" chaining,
 * boundary confirmation & tiered approval routing, and clean MIN/MAX shrinkage recalculation).
 */
export async function editLiaisonStage(stageId: string, input: StageInput, reason?: string): Promise<Result<{ changed: number; moved: number; pending_approval?: boolean; request_no?: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: s } = await supabaseAdmin.from("liaison_case_stages").select("*").eq("id", stageId).maybeSingle();
  if (!s) return fail("This stage was not found.");
  const { v, error: err } = cleanStageInput(input);
  if (err) return fail(err);
  const c = await stageCaseContext(ctx, s.case_id, "LIAISON_STAGE_UPDATE");
  if (typeof c === "string") return fail(c);

  const linkErr = await checkStageLinks(s.case_id, stageId, v);
  if (linkErr) return fail(linkErr);

  const [{ data: kase }, { data: allStages }] = await Promise.all([
    supabaseAdmin
      .from("liaison_cases")
      .select("id, case_no, title, project_id, parent_case_id, start_date, end_date, target_date, original_start_date, original_end_date")
      .eq("id", s.case_id)
      .maybeSingle(),
    supabaseAdmin
      .from("liaison_case_stages")
      .select("id, seq, planned_start, planned_end, actual_end, status")
      .eq("case_id", s.case_id),
  ]);
  if (!kase) return fail("This milestone was not found.");

  // Rule 4 & Rule 3 calculation on merged planned values
  const effDeps = ("depends_on_stage_ids" in v ? (v.depends_on_stage_ids as string[]) : (s.depends_on_stage_ids as string[]) || []);
  const stageMap = new Map((allStages || []).map((st) => [String(st.id), st]));
  if (effDeps.length > 0) {
    const depEnds = effDeps
      .map((did) => stageMap.get(did))
      .filter(Boolean)
      .map((d) => (d!.status === "Done" ? d!.actual_end || d!.planned_end : d!.planned_end));
    const chainedStart = computeStartAfterDate(depEnds);
    if (chainedStart) v.planned_start = chainedStart;
  }

  const effStart = ("planned_start" in v ? v.planned_start : s.planned_start) as string | null;
  const effDur = ("duration_days" in v ? v.duration_days : s.duration_days) as number | null;
  if (effStart && effDur !== null && effDur >= 0 && ("duration_days" in v || "planned_start" in v || effDeps.length > 0)) {
    v.planned_end = computeInclusiveEndDate(effStart, effDur);
  } else if (effStart && ("planned_end" in v ? v.planned_end : s.planned_end) && !("duration_days" in v)) {
    const calcDur = computeInclusiveDurationDays(effStart, ("planned_end" in v ? v.planned_end : s.planned_end) as string | null);
    v.duration_days = calcDur && calcDur >= 1 ? calcDur : null;
  }

  const current = (k: string) => (k === "depends_on_stage_ids" ? [...((s.depends_on_stage_ids as string[]) || [])].sort() : s[k]);
  const changed = Object.keys(v).filter((k) => !sameValue(v[k], current(k)));
  if (!changed.length) return ok({ changed: 0, moved: 0 });
  if (
    Number((s as any).extension_count || 0) > 0 &&
    (changed.includes("planned_start") || changed.includes("planned_end"))
  ) {
    return fail("Extended dates are locked. Use Extend plan end on the milestone page.");
  }
  const merged = { ...s, ...v };
  if (merged.planned_start && merged.planned_end && merged.planned_end < merged.planned_start) return fail("The planned end cannot be before the planned start.");
  if (merged.actual_start && merged.actual_end && merged.actual_end < merged.actual_start) return fail("The actual end cannot be before the actual start.");
  if (merged.actual_end && merged.actual_end > todayIST()) return fail("The actual end cannot be in the future.");
  const why = (reason || input.boundary_reason || "").trim();
  if (changed.some((k) => (k === "planned_start" || k === "planned_end") && s[k]) && !why) return fail("Give a reason for moving the planned dates.");

  const kaseStart = kase.start_date ? String(kase.start_date) : null;
  const kaseEnd = (kase.end_date || kase.target_date || null) as string | null;
  if ((kase as Record<string, unknown>).parent_case_id) {
    const pCheck = await validateParentMilestoneLink(
      String(kase.project_id),
      String((kase as Record<string, unknown>).parent_case_id),
      undefined,
      String(s.case_id)
    );
    if (pCheck.error) return fail(pCheck.error);
    const floorErr = checkStageAgainstParentFloor(
      pCheck.parent,
      `Stage ${s.seq}`,
      merged.planned_start ? String(merged.planned_start) : null,
      merged.planned_end ? String(merged.planned_end) : null
    );
    if (floorErr) return fail(floorErr);
  }
  const boundary = evaluateMilestoneBoundary(kaseStart, kaseEnd, [
    { planned_start: merged.planned_start, planned_end: merged.planned_end, status: merged.status },
  ]);

  let pendingReqNo: string | undefined;
  let heldForApproval = false;
  if ((changed.includes("planned_start") || changed.includes("planned_end") || changed.includes("duration_days")) && (boundary.exceedsStart || boundary.exceedsEnd)) {
    if (!input.confirm_boundary_extension) {
      return fail(
        boundary.exceedsStart
          ? "Start date is going to be less than the Milestone start date. Confirm to continue."
          : "End date is going to be greater than the Milestone end date. Confirm to continue."
      );
    }
    const govRes = await processStageBoundaryGovernance({
      actorUserId: ctx.userId,
      actorName: ctx.name,
      projectId: String(kase.project_id),
      caseId: String(kase.id),
      caseNo: String(kase.case_no),
      caseTitle: String(kase.title),
      stageId,
      stageSeq: Number(s.seq),
      stageName: String(merged.name || s.name),
      previousStart: s.planned_start ? String(s.planned_start) : null,
      previousEnd: s.planned_end ? String(s.planned_end) : null,
      previousDurationDays: s.duration_days !== null && s.duration_days !== undefined ? Number(s.duration_days) : null,
      requestedStart: String(merged.planned_start || kaseStart || todayIST()),
      requestedEnd: String(merged.planned_end || kaseEnd || todayIST()),
      requestedDurationDays: merged.duration_days ? Number(merged.duration_days) : null,
      milestoneStart: kaseStart || String(merged.planned_start),
      milestoneEnd: kaseEnd || String(merged.planned_end),
      deltaDays: boundary.maxExtensionDays,
      boundaryType: boundary.exceedsStart && boundary.exceedsEnd ? "both" : boundary.exceedsStart ? "start" : "end",
      reason: why || `Stage ${s.seq} schedule extension`,
    });
    if ("error" in govRes) return fail(govRes.error);
    if (govRes.mode === "PENDING_APPROVAL") {
      heldForApproval = true;
      pendingReqNo = govRes.requestNo;
    }
  }

  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const k of changed) {
    if (heldForApproval && (k === "planned_start" || k === "planned_end" || k === "duration_days")) continue;
    update[k] = v[k];
  }
  if (!heldForApproval && !(boundary.exceedsStart || boundary.exceedsEnd) && (changed.includes("planned_start") || changed.includes("planned_end"))) {
    update.pending_boundary_dates = null;
  }

  let { error } = await supabaseAdmin.from("liaison_case_stages").update(update).eq("id", stageId);
  if (error && /duration_days|pending_boundary_dates/.test(error.message)) {
    delete update.duration_days;
    delete update.pending_boundary_dates;
    ({ error } = await supabaseAdmin.from("liaison_case_stages").update(update).eq("id", stageId));
  }
  if (error) return fail(error.message);

  if (!heldForApproval && (changed.includes("planned_start") || changed.includes("planned_end") || changed.includes("duration_days"))) {
    const boundaryAudit: AuditInput[] = [];
    if (boundary.exceedsStart && boundary.minStageStart) {
      await supabaseAdmin.from("liaison_cases").update({ start_date: boundary.minStageStart, updated_at: new Date().toISOString() }).eq("id", s.case_id);
      boundaryAudit.push({
        entity_type: "case",
        entity_id: s.case_id,
        case_id: s.case_id,
        action: "Milestone start adjusted",
        field_label: "Start date",
        old_display: kaseStart ? formatTenantDate(kaseStart) : "—",
        new_display: formatTenantDate(boundary.minStageStart),
        reason: why || `Milestone start date changed automatically based on Stage ${s.seq} start date.`,
      });
    }
    if (boundary.exceedsEnd && boundary.maxStageEnd) {
      const endPatch: Record<string, unknown> = { end_date: boundary.maxStageEnd, target_date: boundary.maxStageEnd, updated_at: new Date().toISOString() };
      const up = await supabaseAdmin.from("liaison_cases").update(endPatch).eq("id", s.case_id);
      if (up.error && /end_date/.test(up.error.message)) {
        await supabaseAdmin.from("liaison_cases").update({ target_date: boundary.maxStageEnd, updated_at: new Date().toISOString() }).eq("id", s.case_id);
      }
      boundaryAudit.push({
        entity_type: "case",
        entity_id: s.case_id,
        case_id: s.case_id,
        action: "Milestone end extended",
        field_label: "End date",
        old_display: kaseEnd ? formatTenantDate(kaseEnd) : "—",
        new_display: formatTenantDate(boundary.maxStageEnd),
        reason: why || `Milestone end date extended automatically based on Stage ${s.seq} due date.`,
      });
    }
    if (boundaryAudit.length) await writeAudit(ctx, boundaryAudit);
    await syncCaseTarget(s.case_id);
    // Sync updated stage schedule directly onto linked non-extended task
    if (s.task_id && merged.planned_end) {
      await supabaseAdmin
        .from("liaison_tasks")
        .update({
          ...(merged.planned_start && merged.planned_start <= merged.planned_end ? { start_date: merged.planned_start } : {}),
          due_date: merged.planned_end,
          updated_by: ctx.userId,
          updated_at: new Date().toISOString(),
        })
        .eq("id", s.task_id)
        .eq("extension_count", 0);
    }
  }
  let authNames = new Map<string, string>();
  if (changed.includes("authority_id")) {
    const { data: a } = await supabaseAdmin.from("liaison_authorities").select("id, name").in("id", [s.authority_id, v.authority_id].filter(Boolean) as string[]);
    authNames = new Map((a || []).map((x) => [x.id as string, x.name as string]));
  }
  let ownerNames = new Map<string, string>();
  if (changed.includes("owner_id")) {
    const { data: u } = await supabaseAdmin.from("user_master").select("id, full_name").in("id", [s.owner_id, v.owner_id].filter(Boolean) as string[]);
    ownerNames = new Map((u || []).map((x) => [String(x.id), String(x.full_name)]));
  }
  let stageSeqs = new Map<string, number>();
  if (changed.includes("depends_on_stage_ids")) {
    const { data: st } = await supabaseAdmin.from("liaison_case_stages").select("id, seq").eq("case_id", s.case_id);
    stageSeqs = new Map((st || []).map((x) => [String(x.id), Number(x.seq)]));
  }
  const show = (k: string, val: unknown) => {
    if (k === "depends_on_stage_ids") {
      const seqs = ((val as string[]) || []).map((id) => stageSeqs.get(String(id))).filter((x): x is number => !!x).sort((a, b) => a - b);
      return seqs.length ? `Stage ${seqs.join(", ")}` : "—";
    }
    if (val === null || val === undefined || val === "") return "—";
    if (k === "owner_id") return ownerNames.get(String(val)) || String(val);
    if (k.includes("start") || k.includes("end")) return formatTenantDate(String(val));
    if (typeof val === "boolean") return val ? "Yes" : "No";
    if (k === "authority_id") return authNames.get(String(val)) || String(val);
    return String(val);
  };
  await writeAudit(
    ctx,
    changed.map((k) => ({ entity_type: "stage", entity_id: stageId, case_id: s.case_id, action: "Stage updated", field_label: `Stage ${s.seq} · ${STAGE_FIELD_LABELS[k as keyof typeof STAGE_FIELD_LABELS]}`, old_display: show(k, current(k)), new_display: show(k, v[k]), reason: why || null }))
  );
  if (changed.includes("depends_on_stage_ids")) await syncStageTaskDependencies(s.case_id);
  const moved = changed.some((k) => ["planned_start", "planned_end", "actual_end", "depends_on_stage_ids"].includes(k)) ? await rescheduleDependents(ctx, s.case_id) : 0;
  revalidatePath(`/liaison/cases/${s.case_id}`);
  return ok({ changed: changed.length, moved });
}

/** Moves a stage one place up or down, respecting dependency order. */
export async function moveLiaisonStage(stageId: string, direction: "up" | "down"): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: s } = await supabaseAdmin.from("liaison_case_stages").select("id, case_id, seq, name, depends_on_stage_ids").eq("id", stageId).maybeSingle();
  if (!s) return fail("This stage was not found.");
  const c = await stageCaseContext(ctx, s.case_id, "LIAISON_STAGE_UPDATE");
  if (typeof c === "string") return fail(c);
  const q = supabaseAdmin.from("liaison_case_stages").select("id, seq, name, depends_on_stage_ids").eq("case_id", s.case_id);
  const { data: other } = await (direction === "up" ? q.lt("seq", s.seq).order("seq", { ascending: false }) : q.gt("seq", s.seq).order("seq", { ascending: true })).limit(1).maybeSingle();
  if (!other) return fail(direction === "up" ? "This is already the first stage." : "This is already the last stage.");
  const sDeps = Array.isArray(s.depends_on_stage_ids) ? (s.depends_on_stage_ids as string[]).map(String) : [];
  const otherDeps = Array.isArray(other.depends_on_stage_ids) ? (other.depends_on_stage_ids as string[]).map(String) : [];
  if (direction === "up" && sDeps.includes(String(other.id))) {
    return fail(`Stage ${s.seq} depends on stage ${other.seq} (${other.name}), so it cannot move above it.`);
  }
  if (direction === "down" && otherDeps.includes(String(s.id))) {
    return fail(`Stage ${other.seq} (${other.name}) depends on stage ${s.seq}, so stage ${s.seq} cannot move below it.`);
  }
  const tmp = -1 * (Number(s.seq) + 100000);
  const steps = [
    supabaseAdmin.from("liaison_case_stages").update({ seq: tmp }).eq("id", s.id),
    supabaseAdmin.from("liaison_case_stages").update({ seq: s.seq }).eq("id", other.id),
    supabaseAdmin.from("liaison_case_stages").update({ seq: other.seq }).eq("id", s.id),
  ];
  for (const step of steps) {
    const { error } = await step;
    if (error) return fail(error.message);
  }
  await writeAudit(ctx, [{ entity_type: "stage", entity_id: s.id, case_id: s.case_id, action: "Stage moved", field_label: s.name, old_display: `Position ${s.seq}`, new_display: `Position ${other.seq}` }]);
  revalidatePath(`/liaison/cases/${s.case_id}`);
  return ok({ id: s.id });
}

/** Removes a stage that has no active work recorded against it. */
export async function deleteLiaisonStage(stageId: string, reason: string, options?: { allowDone?: boolean }): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const why = (reason || "").trim();
  if (!why) return fail("Give a reason for removing this stage.");
  const { data: s } = await supabaseAdmin.from("liaison_case_stages").select("id, case_id, seq, name, status").eq("id", stageId).maybeSingle();
  if (!s) return fail("This stage was not found.");
  const c = await stageCaseContext(ctx, s.case_id, "LIAISON_STAGE_DELETE");
  if (typeof c === "string") return fail(c);
  if (s.status === "Done" && !options?.allowDone) return fail("A done stage cannot be removed. Mark it skipped instead, or use Delete milestone.");
  if (options?.allowDone) {
    const { data: blocking } = await supabaseAdmin
      .from("liaison_case_stages")
      .select("seq, name")
      .eq("case_id", s.case_id)
      .contains("depends_on_stage_ids", [stageId])
      .order("seq");
    if (blocking?.length) {
      return fail(`Stage${blocking.length === 1 ? "" : "s"} ${blocking.map((b) => `${b.seq}. ${b.name}`).join(", ")} depend${blocking.length === 1 ? "s" : ""} on this stage. Remove ${blocking.length === 1 ? "it" : "them"} first.`);
    }
  }
  const uses = await Promise.all(
    ["liaison_letters", "liaison_case_documents", "liaison_payments", "liaison_followups", "liaison_case_risks"].map(async (t) => {
      const { count } = await supabaseAdmin.from(t).select("id", { count: "exact", head: true }).eq("stage_id", stageId).eq("is_deleted", false);
      return count || 0;
    })
  );
  const used = uses.reduce((a, b) => a + b, 0);
  if (used) return fail(`${used} register entr${used === 1 ? "y is" : "ies are"} linked to this stage (letter, document, payment, visit, or risk). Move or delete them first.`);
  // Unlink any legacy liaison_tasks rows & soft-deleted register entries pointing at this stage so it can be removed cleanly.
  await supabaseAdmin.from("liaison_tasks").update({ stage_id: null }).eq("stage_id", stageId);
  for (const t of ["liaison_letters", "liaison_case_documents", "liaison_payments", "liaison_followups", "liaison_case_risks"]) {
    await supabaseAdmin.from(t).update({ stage_id: null }).eq("stage_id", stageId).eq("is_deleted", true);
  }
  const { error } = await supabaseAdmin.from("liaison_case_stages").delete().eq("id", stageId);
  if (error) return fail(error.message);
  // Stages that waited on the removed one stop waiting on it.
  const { data: waiting } = await supabaseAdmin.from("liaison_case_stages").select("id, depends_on_stage_ids").eq("case_id", s.case_id).contains("depends_on_stage_ids", [stageId]);
  for (const w of waiting || []) {
    await supabaseAdmin.from("liaison_case_stages").update({ depends_on_stage_ids: ((w.depends_on_stage_ids as string[]) || []).filter((x) => x !== stageId) }).eq("id", w.id);
  }
  // Close the gap so stages stay numbered 1, 2, 3… (each slot below is free by the time it is used).
  const { data: later } = await supabaseAdmin.from("liaison_case_stages").select("id, seq").eq("case_id", s.case_id).gt("seq", s.seq).order("seq", { ascending: true });
  for (const row of later || []) {
    const { error: seqErr } = await supabaseAdmin.from("liaison_case_stages").update({ seq: Number(row.seq) - 1 }).eq("id", row.id);
    if (seqErr) return fail(seqErr.message);
  }
  await syncCaseTarget(s.case_id);
  await syncStageTaskDependencies(s.case_id);
  await writeAudit(ctx, [{ entity_type: "stage", entity_id: s.id, case_id: s.case_id, action: "Stage removed", field_label: `Stage ${s.seq}`, old_display: s.name, new_display: "Removed", reason: why }]);
  revalidatePath(`/liaison/cases/${s.case_id}`);
  return ok({ id: s.id });
}

export interface CaseDeletePlan {
  caseId: string;
  caseNo: string;
  caseTitle: string;
  files: { id: string; entityType: "letters" | "documents"; title: string; parentTitle: string; canDelete: boolean }[];
  registers: { id: string; kind: RegisterKind; kindLabel: string; title: string; stageLabel: string | null; canDelete: boolean }[];
  tasks: { id: string; taskNo: number; title: string; status: string; dependsOnTaskNo: number | null; canDelete: boolean }[];
  stages: { id: string; seq: number; name: string; status: string; dependsOnSeqs: number[]; canDelete: boolean }[];
  canDeleteCase: boolean;
}

/**
 * Inspects every active record referencing a milestone so the user can delete them in strict
 * bottom-up sequence: Files -> Registers (visits -> payments -> letters -> documents -> risks)
 * -> Tasks (dependents first) -> Stages (dependents first) -> Milestone.
 */
export async function getLiaisonCaseDeletePlan(caseId: string): Promise<Result<CaseDeletePlan>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: kase } = await supabaseAdmin.from("liaison_cases").select("id, case_no, title, project_id").eq("id", caseId).eq("is_deleted", false).maybeSingle();
  if (!kase || !inScope(ctx, kase.project_id)) return fail("This milestone was not found.");
  const projectId = String(kase.project_id);

  const [filesRes, followupsRes, paymentsRes, lettersRes, docsRes, risksRes, tasksRes, stagesRes] = await Promise.all([
    supabaseAdmin.from("liaison_files").select("id, entity_type, entity_id, file_name, uploaded_by").eq("case_id", caseId).eq("is_deleted", false).order("created_at"),
    supabaseAdmin.from("liaison_followups").select("id, stage_id, kind, held_on, outcome, created_by").eq("case_id", caseId).eq("is_deleted", false).order("created_at", { ascending: false }),
    supabaseAdmin.from("liaison_payments").select("id, stage_id, purpose, amount, status, created_by").eq("case_id", caseId).eq("is_deleted", false).order("created_at", { ascending: false }),
    supabaseAdmin.from("liaison_letters").select("id, stage_id, direction, ref_no, subject, created_by").eq("case_id", caseId).eq("is_deleted", false).order("created_at", { ascending: false }),
    supabaseAdmin.from("liaison_case_documents").select("id, stage_id, name, status, created_by").eq("case_id", caseId).eq("is_deleted", false).order("created_at", { ascending: false }),
    supabaseAdmin.from("liaison_case_risks").select("id, stage_id, risk, impact, status, created_by").eq("case_id", caseId).eq("is_deleted", false).order("created_at", { ascending: false }),
    supabaseAdmin.from("liaison_tasks").select("id, task_no, title, status, depends_on_task_id").eq("case_id", caseId).eq("is_deleted", false).order("task_no", { ascending: false }),
    supabaseAdmin.from("liaison_case_stages").select("id, seq, name, status, depends_on_stage_ids").eq("case_id", caseId).order("seq", { ascending: false }),
  ]);

  const stageRows = (stagesRes.data || []) as { id: string; seq: number; name: string; status: string; depends_on_stage_ids: unknown }[];
  const stageById = new Map(stageRows.map((s) => [String(s.id), s]));
  const stageLabelOf = (sid: unknown) => {
    const s = sid ? stageById.get(String(sid)) : undefined;
    return s ? `Stage ${s.seq}: ${s.name}` : null;
  };

  const parentTitleById = new Map<string, string>();
  for (const l of lettersRes.data || []) parentTitleById.set(String(l.id), String(l.subject || l.ref_no || "Letter"));
  for (const d of docsRes.data || []) parentTitleById.set(String(d.id), String(d.name || "Document"));

  const [canDelLetterFile, canDelDocFile, canUpLetter, canUpDoc, canDelTask, canDelStage, canDelCase] = await Promise.all([
    canLiaison(ctx.userId, "LIAISON_LETTER_DELETE", { project_id: projectId }),
    canLiaison(ctx.userId, "LIAISON_DOC_DELETE", { project_id: projectId }),
    canLiaison(ctx.userId, "LIAISON_LETTER_CREATE", { project_id: projectId }),
    canLiaison(ctx.userId, "LIAISON_DOC_UPLOAD", { project_id: projectId }),
    canLiaison(ctx.userId, "LIAISON_TASK_DELETE", { project_id: projectId }),
    canLiaison(ctx.userId, "LIAISON_STAGE_DELETE", { project_id: projectId }),
    canLiaison(ctx.userId, "LIAISON_CASE_DELETE", { project_id: projectId }),
  ]);

  const files = (filesRes.data || []).map((f) => {
    const et = f.entity_type === "letters" ? "letters" : "documents";
    const canDel = et === "letters" ? canDelLetterFile || (f.uploaded_by === ctx.userId && canUpLetter) : canDelDocFile || (f.uploaded_by === ctx.userId && canUpDoc);
    return {
      id: String(f.id),
      entityType: et as "letters" | "documents",
      title: String(f.file_name),
      parentTitle: parentTitleById.get(String(f.entity_id)) || (et === "letters" ? "Letter" : "Document"),
      canDelete: canDel,
    };
  });

  const regPerms: Record<RegisterKind, boolean> = {
    followups: await canLiaison(ctx.userId, "LIAISON_FOLLOWUP_DELETE", { project_id: projectId }),
    payments: await canLiaison(ctx.userId, "LIAISON_PAYMENT_DELETE", { project_id: projectId }),
    letters: canDelLetterFile,
    documents: canDelDocFile,
    risks: await canLiaison(ctx.userId, "LIAISON_RISK_DELETE", { project_id: projectId }),
  };
  const regCreatePerms: Record<RegisterKind, boolean> = {
    followups: await canLiaison(ctx.userId, "LIAISON_FOLLOWUP", { project_id: projectId }),
    payments: await canLiaison(ctx.userId, "LIAISON_PAYMENT_RECORD", { project_id: projectId }),
    letters: canUpLetter,
    documents: canUpDoc,
    risks: await canLiaison(ctx.userId, "LIAISON_RISK_CREATE", { project_id: projectId }),
  };
  const mapReg = (kind: RegisterKind, kindLabel: string, rows: Record<string, unknown>[]) =>
    rows.map((r) => ({
      id: String(r.id),
      kind,
      kindLabel,
      title: registerSummary(kind, r),
      stageLabel: stageLabelOf(r.stage_id),
      canDelete: regPerms[kind] || (r.created_by === ctx.userId && regCreatePerms[kind]),
    }));

  // Order registers safely: Visits (link to tasks) -> Payments -> Letters -> Documents -> Risks.
  const registers = [
    ...mapReg("followups", "Visit / follow-up", (followupsRes.data || []) as Record<string, unknown>[]),
    ...mapReg("payments", "Payment", (paymentsRes.data || []) as Record<string, unknown>[]),
    ...mapReg("letters", "Letter", (lettersRes.data || []) as Record<string, unknown>[]),
    ...mapReg("documents", "Document", (docsRes.data || []) as Record<string, unknown>[]),
    ...mapReg("risks", "Risk", (risksRes.data || []) as Record<string, unknown>[]),
  ];

  // Reverse topological order for tasks: leaves (no other task depends on them) come first.
  const taskList = (tasksRes.data || []).map((t) => ({
    id: String(t.id),
    taskNo: Number(t.task_no),
    title: String(t.title),
    status: String(t.status),
    dependsOnTaskId: t.depends_on_task_id ? String(t.depends_on_task_id) : null,
  }));
  const taskById = new Map(taskList.map((t) => [t.id, t]));
  const orderedTasks: CaseDeletePlan["tasks"] = [];
  const remainingTasks = new Set(taskList.map((t) => t.id));
  while (remainingTasks.size > 0) {
    const referenced = new Set<string>();
    for (const id of remainingTasks) {
      const dep = taskById.get(id)?.dependsOnTaskId;
      if (dep && remainingTasks.has(dep)) referenced.add(dep);
    }
    const leaves = Array.from(remainingTasks).filter((id) => !referenced.has(id));
    const pick = leaves.length ? leaves[0] : Array.from(remainingTasks)[0];
    remainingTasks.delete(pick);
    const t = taskById.get(pick)!;
    orderedTasks.push({
      id: t.id,
      taskNo: t.taskNo,
      title: t.title,
      status: t.status,
      dependsOnTaskNo: t.dependsOnTaskId ? taskById.get(t.dependsOnTaskId)?.taskNo ?? null : null,
      canDelete: canDelTask,
    });
  }

  // Reverse topological order for stages: stages nobody else waits on come first, then reverse seq.
  const orderedStages: CaseDeletePlan["stages"] = [];
  const remainingStages = new Set(stageRows.map((s) => String(s.id)));
  while (remainingStages.size > 0) {
    const referenced = new Set<string>();
    for (const id of remainingStages) {
      const deps = Array.isArray(stageById.get(id)?.depends_on_stage_ids) ? (stageById.get(id)!.depends_on_stage_ids as string[]) : [];
      for (const d of deps) if (remainingStages.has(String(d))) referenced.add(String(d));
    }
    const leaves = Array.from(remainingStages).filter((id) => !referenced.has(id));
    const pick = leaves.length ? leaves[0] : Array.from(remainingStages)[0];
    remainingStages.delete(pick);
    const s = stageById.get(pick)!;
    const deps = Array.isArray(s.depends_on_stage_ids) ? (s.depends_on_stage_ids as string[]) : [];
    orderedStages.push({
      id: String(s.id),
      seq: Number(s.seq),
      name: String(s.name),
      status: String(s.status),
      dependsOnSeqs: deps.map((d) => stageById.get(String(d))?.seq).filter((x): x is number => typeof x === "number").sort((a, b) => a - b),
      canDelete: canDelStage,
    });
  }

  return ok({
    caseId: String(kase.id),
    caseNo: String(kase.case_no),
    caseTitle: String(kase.title),
    files,
    registers,
    tasks: orderedTasks,
    stages: orderedStages,
    canDeleteCase: canDelCase,
  });
}

/**
 * Soft-deletes a milestone into Recycle Bin once zero active child files, registers, tasks, or stages remain.
 */
export async function deleteLiaisonCase(caseId: string, reason: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const why = (reason || "").trim();
  if (!why) return fail("Give a reason for deleting this milestone.");
  const { data: c } = await supabaseAdmin.from("liaison_cases").select("id, case_no, title, project_id").eq("id", caseId).eq("is_deleted", false).maybeSingle();
  if (!c || !inScope(ctx, c.project_id)) return fail("This milestone was not found.");
  if (!(await canLiaison(ctx.userId, "LIAISON_CASE_DELETE", { project_id: c.project_id }))) return fail("Your role cannot delete milestones.");

  const checks: [string, string, boolean][] = [
    ["liaison_files", "attached file", true],
    ["liaison_followups", "visit / follow-up", true],
    ["liaison_payments", "payment", true],
    ["liaison_letters", "letter", true],
    ["liaison_case_documents", "document", true],
    ["liaison_case_risks", "risk", true],
    ["liaison_tasks", "task", true],
    ["liaison_case_stages", "stage", false],
  ];
  for (const [table, label, softFlag] of checks) {
    let q = supabaseAdmin.from(table).select("id", { count: "exact", head: true }).eq("case_id", caseId);
    if (softFlag) q = q.eq("is_deleted", false);
    const { count } = await q;
    if ((count || 0) > 0) {
      return fail(`Delete all ${label}${count === 1 ? "" : "s"} (${count} remaining) first in sequence before deleting the milestone.`);
    }
  }

  const now = new Date().toISOString();
  let error = (await supabaseAdmin.from("liaison_cases").update({ is_deleted: true, deleted_at: now, deleted_by: ctx.userId, delete_reason: why, updated_at: now }).eq("id", caseId)).error;
  if (error && /deleted_(at|by)|delete_reason/.test(error.message)) {
    error = (await supabaseAdmin.from("liaison_cases").update({ is_deleted: true, updated_at: now }).eq("id", caseId)).error;
  }
  if (error) return fail(error.message);

  await writeAudit(ctx, [{ entity_type: "case", entity_id: caseId, case_id: caseId, action: "Milestone deleted", field_label: "Milestone", old_display: `${c.case_no} ${c.title}`, new_display: "Deleted", reason: why }]);
  revalidatePath("/liaison");
  revalidatePath("/liaison/milestones");
  revalidatePath("/liaison/recycle-bin");
  return ok({ id: caseId });
}

export interface BulkDeleteMilestonePreviewItem {
  id: string;
  case_no: string;
  title: string;
  stagesCount: number;
  activitiesCount: number;
}

export interface BulkDeleteMilestonePreview {
  items: BulkDeleteMilestonePreviewItem[];
  totalStages: number;
  totalActivities: number;
}

/** Previews exact Stage and Daily Activity counts that will be removed when bulk-deleting milestones. */
export async function previewBulkDeleteLiaisonCases(
  caseIds: string[]
): Promise<Result<BulkDeleteMilestonePreview>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const uniqueIds = Array.from(new Set((caseIds || []).filter((id) => UUID_RE.test(String(id)))));
  if (uniqueIds.length === 0) return fail("Select at least one milestone.");

  const { data: cases, error } = await supabaseAdmin
    .from("liaison_cases")
    .select("id, case_no, title, project_id")
    .in("id", uniqueIds)
    .eq("is_deleted", false);
  if (error) return fail(error.message);
  if (!cases || cases.length === 0) return fail("No matching milestones found.");

  const authorized: { id: string; case_no: string; title: string; project_id: string }[] = [];
  for (const c of cases) {
    if (!inScope(ctx, c.project_id)) continue;
    const allowed = await canLiaison(ctx.userId, "LIAISON_CASE_DELETE", { project_id: c.project_id });
    if (!allowed) return fail(`Your role cannot delete milestone ${c.case_no}.`);
    authorized.push({
      id: String(c.id),
      case_no: String(c.case_no),
      title: String(c.title),
      project_id: String(c.project_id),
    });
  }
  if (authorized.length === 0) return fail("You do not have permission to delete these milestones.");

  const authIds = authorized.map((c) => c.id);
  const [{ data: stageRows }, { data: logRows }] = await Promise.all([
    supabaseAdmin.from("liaison_case_stages").select("id, case_id").in("case_id", authIds),
    supabaseAdmin
      .from("liaison_daily_work_logs")
      .select("id, case_id, stage_id")
      .in("case_id", authIds)
      .eq("is_deleted", false),
  ]);

  const stagesByCase = new Map<string, number>();
  const stageToCase = new Map<string, string>();
  for (const s of stageRows || []) {
    const cid = String(s.case_id);
    stagesByCase.set(cid, (stagesByCase.get(cid) || 0) + 1);
    stageToCase.set(String(s.id), cid);
  }

  const seenLogIds = new Set<string>();
  const activitiesByCase = new Map<string, number>();
  for (const l of logRows || []) {
    const lid = String(l.id);
    if (seenLogIds.has(lid)) continue;
    seenLogIds.add(lid);
    const cid = (l.case_id && String(l.case_id)) || (l.stage_id ? stageToCase.get(String(l.stage_id)) : undefined);
    if (cid) activitiesByCase.set(cid, (activitiesByCase.get(cid) || 0) + 1);
  }

  // Also count activities linked solely via stage_id (where case_id might be null)
  const stageIds = Array.from(stageToCase.keys());
  if (stageIds.length > 0) {
    const { data: stageLogs } = await supabaseAdmin
      .from("liaison_daily_work_logs")
      .select("id, stage_id")
      .in("stage_id", stageIds)
      .eq("is_deleted", false);
    for (const l of stageLogs || []) {
      const lid = String(l.id);
      if (seenLogIds.has(lid)) continue;
      seenLogIds.add(lid);
      const cid = l.stage_id ? stageToCase.get(String(l.stage_id)) : undefined;
      if (cid) activitiesByCase.set(cid, (activitiesByCase.get(cid) || 0) + 1);
    }
  }

  let totalStages = 0;
  let totalActivities = 0;
  const items: BulkDeleteMilestonePreviewItem[] = authorized.map((c) => {
    const sc = stagesByCase.get(c.id) || 0;
    const ac = activitiesByCase.get(c.id) || 0;
    totalStages += sc;
    totalActivities += ac;
    return {
      id: c.id,
      case_no: c.case_no,
      title: c.title,
      stagesCount: sc,
      activitiesCount: ac,
    };
  });

  return ok({ items, totalStages, totalActivities });
}

/** Bulk-deletes selected milestones along with all their linked stages and daily activity logs. */
export async function bulkDeleteLiaisonCases(
  caseIds: string[],
  reason: string
): Promise<Result<{ deletedMilestones: number; deletedStages: number; deletedActivities: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const why = (reason || "").trim();
  if (!why) return fail("Give a reason for deleting these milestones.");
  const uniqueIds = Array.from(new Set((caseIds || []).filter((id) => UUID_RE.test(String(id)))));
  if (uniqueIds.length === 0) return fail("Select at least one milestone.");

  const { data: cases, error } = await supabaseAdmin
    .from("liaison_cases")
    .select("id, case_no, title, project_id")
    .in("id", uniqueIds)
    .eq("is_deleted", false);
  if (error) return fail(error.message);
  if (!cases || cases.length === 0) return fail("No matching milestones found.");

  const authorized: { id: string; case_no: string; title: string; project_id: string }[] = [];
  for (const c of cases) {
    if (!inScope(ctx, c.project_id)) continue;
    const allowed = await canLiaison(ctx.userId, "LIAISON_CASE_DELETE", { project_id: c.project_id });
    if (!allowed) return fail(`Your role cannot delete milestone ${c.case_no}.`);
    authorized.push({
      id: String(c.id),
      case_no: String(c.case_no),
      title: String(c.title),
      project_id: String(c.project_id),
    });
  }
  if (authorized.length === 0) return fail("You do not have permission to delete these milestones.");

  const authIds = authorized.map((c) => c.id);
  const now = new Date().toISOString();

  // 1. Collect linked stage IDs
  const { data: stageRows } = await supabaseAdmin
    .from("liaison_case_stages")
    .select("id")
    .in("case_id", authIds);
  const stageIds = (stageRows || []).map((s: any) => String(s.id));

  // 2. Soft-delete linked daily activity logs (by case_id OR stage_id)
  let deletedActivities = 0;
  const { data: delByCase } = await supabaseAdmin
    .from("liaison_daily_work_logs")
    .update({ is_deleted: true, updated_at: now })
    .in("case_id", authIds)
    .eq("is_deleted", false)
    .select("id");
  deletedActivities += (delByCase || []).length;

  if (stageIds.length > 0) {
    const { data: delByStage } = await supabaseAdmin
      .from("liaison_daily_work_logs")
      .update({ is_deleted: true, updated_at: now })
      .in("stage_id", stageIds)
      .eq("is_deleted", false)
      .select("id");
    deletedActivities += (delByStage || []).length;
  }

  // 3. Delete linked stages (matches single deleteLiaisonCase sequence)
  let deletedStages = 0;
  if (stageIds.length > 0) {
    const { error: stageDelErr } = await supabaseAdmin
      .from("liaison_case_stages")
      .delete()
      .in("id", stageIds);
    if (stageDelErr) return fail(stageDelErr.message);
    deletedStages = stageIds.length;
  }

  // 4. Soft-delete milestones (safe for Recycle Bin)
  let caseDelErr = (
    await supabaseAdmin
      .from("liaison_cases")
      .update({ is_deleted: true, deleted_at: now, deleted_by: ctx.userId, delete_reason: why, updated_at: now })
      .in("id", authIds)
  ).error;
  if (caseDelErr && /deleted_(at|by)|delete_reason/.test(caseDelErr.message)) {
    caseDelErr = (
      await supabaseAdmin
        .from("liaison_cases")
        .update({ is_deleted: true, updated_at: now })
        .in("id", authIds)
    ).error;
  }
  if (caseDelErr) return fail(caseDelErr.message);

  // 5. Write audit trail
  await writeAudit(
    ctx,
    authorized.map((c) => ({
      entity_type: "case",
      entity_id: c.id,
      case_id: c.id,
      action: "Milestone bulk deleted",
      field_label: "Milestone",
      old_display: `${c.case_no} ${c.title}`,
      new_display: "Deleted (with linked stages & activities)",
      reason: why,
    }))
  );

  revalidatePath("/liaison");
  revalidatePath("/liaison/milestones");
  revalidatePath("/liaison/daily-tracker");
  revalidatePath("/liaison/reports");
  revalidatePath("/liaison/timeline");
  revalidatePath("/liaison/recycle-bin");
  return ok({
    deletedMilestones: authorized.length,
    deletedStages,
    deletedActivities,
  });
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

const MASTER_ENTITY: Record<MasterKind, string> = { projects: "project", sub_projects: "sub_project", authorities: "authority", contacts: "contact", types: "liaison_type" };
const MASTER_LABEL: Record<MasterKind, string> = { projects: "Project", sub_projects: "Sub-project", authorities: "Authority", contacts: "Authority contact", types: "Liaison type" };

/**
 * Soft delete that also records who removed the row and when. Before the recycle-bin script has run the
 * deleted_at / deleted_by columns do not exist yet, so it falls back to the plain flag.
 */
async function markDeleted(table: string, match: Record<string, string>, ctx: LiaisonContext, extra: Record<string, unknown> = {}) {
  const run = async (who: Record<string, unknown>) => {
    let q = supabaseAdmin.from(table).update({ is_deleted: true, ...who, ...extra });
    for (const [k, v] of Object.entries(match)) q = q.eq(k, v);
    return (await q).error;
  };
  const error = await run({ deleted_at: new Date().toISOString(), deleted_by: ctx.userId });
  if (error && /deleted_(at|by)/.test(error.message)) return run({});
  return error;
}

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
  if (!hasPerm(ctx, "LIAISON_MASTERS_VIEW")) return fail("Your role cannot view masters.");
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
  if (!hasPerm(ctx, id ? "LIAISON_MASTERS" : "LIAISON_MASTERS_CREATE")) return fail("Your role cannot change masters.");
  const table = MASTER_TABLE[kind];
  if (!table) return fail("Unknown master.");
  const v: Record<string, unknown> = {};
  for (const f of MASTER_FIELDS[kind]) if (f in payload) v[f] = nullIfBlank(typeof payload[f] === "string" ? (payload[f] as string).trim() : payload[f]);
  // Project & Sub-project code is no longer required in UI; auto-generate a unique code on create when omitted.
  if (!id && (kind === "projects" || kind === "sub_projects") && !v.code && v.name) {
    const slug = String(v.name)
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 14) || (kind === "projects" ? "PRJ" : "SUB");
    v.code = `${slug}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  }
  const err = validateMaster(kind, id ? { name: "x", code: "x", project_id: "x", authority_id: "x", ...v } : v);
  if (err) return fail(err);
  if (kind === "sub_projects" && v.project_id && !inScope(ctx, String(v.project_id))) return fail("You cannot add sub-projects to that project.");
  if (kind === "projects" && id && !inScope(ctx, id)) return fail("This project was not found.");

  if (kind !== "types") v.updated_at = new Date().toISOString();
  if (id) {
    if (kind === "projects") {
      const { data: curProj } = await supabaseAdmin
        .from("liaison_projects")
        .select("extension_count, start_date, target_date, project_head_id")
        .eq("id", id)
        .eq("is_deleted", false)
        .maybeSingle();
      if (curProj) {
        if (v.project_head_id && v.project_head_id !== curProj.project_head_id) {
          const allowed = new Set((await liaisonPeople(id)).map((p) => p.id));
          if (!allowed.has(String(v.project_head_id))) {
            return fail("Project head must have Liaison Tracker access for this project.");
          }
        }
        const isExt = Number((curProj as any)?.extension_count || 0) > 0;
        const startMoved = "start_date" in v && !sameValue(v.start_date, curProj.start_date);
        const targetMoved = "target_date" in v && !sameValue(v.target_date, curProj.target_date);
        if (((isExt || Boolean(curProj.start_date)) && startMoved) || ((isExt || Boolean(curProj.target_date)) && targetMoved)) {
          return fail("Existing project dates are locked. Use Extend target date to update.");
        }
      }
    }
    const { error } = await supabaseAdmin.from(table).update(v).eq("id", id).eq("is_deleted", false);
    if (error) return fail(error.code === "23505" ? "That name or code is already used." : error.message);
    revalidatePath("/liaison/masters");
    return ok({ id });
  }
  if (kind === "projects" || kind === "sub_projects") {
    if (kind === "projects" && v.project_head_id) {
      const allowed = new Set((await liaisonPeople()).map((p) => p.id));
      if (!allowed.has(String(v.project_head_id))) {
        return fail("Project head must have Liaison Tracker access.");
      }
    }
    v.created_by = ctx.userId;
  }
  const { data, error } = await supabaseAdmin.from(table).insert(v).select("id").single();
  if (error) return fail(error.code === "23505" ? "That name or code is already used." : error.message);
  revalidatePath("/liaison/masters");
  return ok({ id: data.id });
}

/** Archives a master row. Refused while open work still uses it. */
export async function archiveLiaisonMaster(kind: MasterKind, id: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_MASTERS_DELETE")) return fail("Your role cannot archive masters.");
  const usage: Record<MasterKind, [string, string][]> = {
    projects: [["liaison_tasks", "project_id"], ["liaison_cases", "project_id"], ["liaison_sub_projects", "project_id"]],
    sub_projects: [["liaison_tasks", "sub_project_id"], ["liaison_cases", "sub_project_id"]],
    authorities: [["liaison_tasks", "authority_id"], ["liaison_authority_contacts", "authority_id"], ["liaison_letters", "authority_id"]],
    contacts: [["liaison_tasks", "contact_id"], ["liaison_followups", "contact_id"]],
    types: [["liaison_cases", "liaison_type_id"], ["liaison_process_templates", "liaison_type_id"]],
  };
  for (const [table, col] of usage[kind]) {
    // Only open work blocks archiving: done tasks and closed or dropped cases keep their link to the archived row.
    let q = supabaseAdmin.from(table).select("id", { count: "exact", head: true }).eq(col, id).eq("is_deleted", false);
    if (table === "liaison_tasks") q = q.neq("status", "Done");
    if (table === "liaison_cases") q = q.not("status", "in", "(Closed,Dropped)");
    const { count } = await q;
    if ((count || 0) > 0) {
      const what = table === "liaison_tasks" ? (count === 1 ? "open task" : "open tasks") : table === "liaison_cases" ? (count === 1 ? "open case" : "open cases") : table.replace("liaison_", "").replace(/_/g, " ");
      return fail(`This is still used by ${count} ${what}. Close or move those first.`);
    }
  }
  if (kind === "authorities") {
    const [{ data: stageRefs }, { data: tplRefs }] = await Promise.all([
      supabaseAdmin.from("liaison_case_stages").select("id, kase:liaison_cases!inner(status, is_deleted)").eq("authority_id", id).not("status", "in", "(Done,Skipped)").eq("liaison_cases.is_deleted", false).not("liaison_cases.status", "in", "(Closed,Dropped)"),
      supabaseAdmin.from("liaison_template_stages").select("id, tpl:liaison_process_templates!inner(is_deleted)").eq("authority_id", id).eq("liaison_process_templates.is_deleted", false),
    ]);
    if ((stageRefs?.length || 0) > 0) return fail(`This is still used by ${stageRefs!.length} open stage${stageRefs!.length === 1 ? "" : "s"}. Close or move those first.`);
    if ((tplRefs?.length || 0) > 0) return fail(`This is still used by ${tplRefs!.length} saved route stage${tplRefs!.length === 1 ? "" : "s"}. Update or archive those routes first.`);
  }
  const { data: row } = await supabaseAdmin.from(MASTER_TABLE[kind]).select("*").eq("id", id).maybeSingle();
  const error = await markDeleted(MASTER_TABLE[kind], { id }, ctx);
  if (error) return fail(error.message);
  await writeAudit(ctx, [{ entity_type: MASTER_ENTITY[kind], entity_id: id, case_id: null, action: "Archived", field_label: MASTER_LABEL[kind], old_display: String(row?.name || row?.full_name || ""), new_display: "Archived" }]);
  revalidatePath("/liaison/masters");
  revalidatePath("/liaison/recycle-bin");
  return ok({ id });
}

/* ------------------------------------------------------------------ */
/* Dashboards: one call, shaped for the person's view                  */
/* ------------------------------------------------------------------ */

export interface LiaisonDashboard {
  view: LiaisonView;
  today: string;
  /** Every number opens the list it counts. */
  kpis: { label: string; value: number; tone: "neutral" | "danger" | "warning" | "success" | "info"; hint: string; href: string }[];
  myTasks: TaskListRow[];
  needsAttention: TaskListRow[];
  pendingApprovals: TaskListRow[];
  team: { id: string; name: string; open: number; overdue: number; doneThisWeek: number }[];
  projects: { id: string; name: string; open: number; overdue: number; done: number; cases: number; casesClosed: number }[];
  upcoming: TaskListRow[];
  /** Task and milestone events together, newest first; href opens the record. */
  recentActivity: { task_id: string; task_title: string; href: string; action: string; field_label: string; new_display: string | null; actor_name: string | null; created_at: string }[];
  insights: { text: string; href: string | null }[];
  timelines: CaseTimelineData[];
  analytics: LiaisonAnalytics;
  /** Working calendar from Settings, used to shade days off on the timeline. */
  calendar: TimelineCalendar;
  /** Base query for task links: "owner=me" on a personal dashboard, "owner=all" otherwise, plus the project filter. */
  scope: string;
  /** Filters in use (empty string when not set). */
  filters: { project: string; owner: string };
  /** Choices for the filter bar. */
  filterOptions: { projects: { id: string; name: string }[]; owners: { id: string; name: string }[] };
  /** Lists behind the cards: where "View all" goes. */
  links: { mine: string; attention: string; upcoming: string; approvals: string };
}

/** Numbers behind the dashboard charts. All counts are over the tasks this person can see. */
export interface LiaisonAnalytics {
  byStatus: { status: string; count: number }[];
  /** Weeks run Monday to Sunday, India dates; from/to are the first and last day. */
  weekly: { week: string; to: string; label: string; created: number; completed: number }[];
  byAuthority: { id: string; name: string; onTime: number; overdue: number }[];
  byProject: { id: string; name: string; done: number; onTime: number; overdue: number }[];
  byOwner: { id: string; name: string; onTime: number; overdue: number }[];
}

/** One case's stages, for the Gantt timeline on the dashboard, the case page and Reports. */
export interface CaseTimelineData {
  id: string;
  case_no: string;
  title: string;
  project_id?: string;
  project_name: string;
  /** The milestone owner's id and name. */
  owner_id?: string | null;
  owner_name?: string | null;
  /** Holidays for this milestone's project: all-region ones plus its region's. */
  holidays?: string[];
  status?: string;
  route: string | null;
  start_date?: string | null;
  target_date: string | null;
  original_end_date?: string | null;
  extended_days?: number | null;
  extension_count?: number | null;
  approval_status?: string | null;
  current_version_no?: number | null;
  versions?: MilestoneVersionRow[];
  stages: { id: string; seq: number; name: string; responsible_party: string | null; planned_start: string | null; planned_end: string | null; actual_end: string | null; original_end_date?: string | null; extended_days?: number | null; status: string; is_milestone: boolean; href?: string; /** Statuses of the stage's open and done tasks, for its colour. */ task_statuses?: string[] }[];
}

const istDay = (ts: string | null | undefined) => (ts ? toISTDateString(ts) || ts.slice(0, 10) : null);
const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();

/** A list link that keeps the dashboard's scope (owner, project); keys in o win, so no key appears twice. */
function withScope(scope: string, o: Record<string, string>, path: string): string {
  const p = new URLSearchParams(scope);
  for (const [k, v] of Object.entries(o)) p.set(k, v);
  return `${path}?${p.toString()}`;
}
const isOpenCase = (status: string) => status !== "Closed" && status !== "Dropped";

/** Dashboard filters, from the address: one project, and (team views) one person's work. */
export interface LiaisonDashboardFilters {
  project?: string;
  owner?: string;
}

/**
 * With Liaison tasks removed (28 Dec 2026) the dashboard counts milestone stages as the work:
 * a stage's owner (or its milestone's owner), its planned dates, and its status from the status master
 * ("Done" category counts as done). Shaped like task rows so the dashboard sums stay the same.
 */
async function listStagesAsWorkRows(ctx: NonNullable<Awaited<ReturnType<typeof loadContext>>>): Promise<Result<TaskListRow[]>> {
  let cq = supabaseAdmin
    .from("liaison_cases")
    .select("id, case_no, title, project_id, sub_project_id, owner_id, priority, status, project:liaison_projects(name)")
    .eq("is_deleted", false);
  if (ctx.projectIds) cq = cq.in("project_id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data: cases, error: cErr } = await cq;
  if (cErr) return fail(cErr.message);
  const caseById = new Map((cases || []).map((c) => [String(c.id), c]));
  if (!caseById.size) return ok([]);
  const ids = Array.from(caseById.keys());
  const [stagesRes, masters] = await Promise.all([
    supabaseAdmin
      .from("liaison_case_stages")
      .select("id, case_id, seq, name, authority_id, planned_start, planned_end, actual_end, status, owner_id, needs_approval, plan_status, updated_at, authority:liaison_authorities(name)")
      .in("case_id", ids),
    getLiaisonMasterStatuses(),
  ]);
  if (stagesRes.error) return fail(stagesRes.error.message);
  const doneNames = new Set(masters.filter((m) => m.category === "Done").map((m) => m.name.toLowerCase()));
  doneNames.add("done");
  doneNames.add("skipped");
  const ownerIds = Array.from(new Set((stagesRes.data || []).map((st) => String(st.owner_id || caseById.get(String(st.case_id))?.owner_id || "")).filter(Boolean)));
  const { data: users } = ownerIds.length ? await supabaseAdmin.from("user_master").select("id, full_name").in("id", ownerIds) : { data: [] as { id: string; full_name: string | null }[] };
  const nameOf = new Map((users || []).map((u) => [String(u.id), String(u.full_name || "Unknown")]));
  const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
  const rows: TaskListRow[] = [];
  for (const st of stagesRes.data || []) {
    const c = caseById.get(String(st.case_id));
    if (!c || !st.planned_end) continue;
    const done = doneNames.has(String(st.status || "").toLowerCase());
    const owner = String(st.owner_id || c.owner_id || "");
    rows.push({
      id: String(st.id),
      task_no: Number(st.seq),
      title: `${c.case_no} · ${st.name}`,
      description: null,
      task_type: "Stage",
      priority: (String(c.priority || "Medium") as TaskListRow["priority"]),
      status: (done ? "Done" : String(st.status || "Not Started")) as TaskListRow["status"],
      project_id: String(c.project_id),
      sub_project_id: (c.sub_project_id as string) || null,
      case_id: String(c.id),
      stage_id: String(st.id),
      authority_id: (st.authority_id as string) || null,
      contact_id: null,
      owner_id: owner,
      co_owner_ids: [],
      watcher_ids: [],
      reviewer_id: null,
      start_date: (st.planned_start as string) || null,
      due_date: String(st.planned_end),
      due_time: null,
      reminder: "None",
      repeat_rule: "None",
      estimated_hours: null,
      depends_on_task_id: null,
      needs_approval: Boolean(st.needs_approval),
      approval_status: st.plan_status === "Pending" ? "Pending" : null,
      expected_outcome: null,
      location: null,
      expected_cost: null,
      tags: [],
      checklist: [],
      linked_documents: [],
      completed_at: done ? ((st.actual_end as string) || (st.updated_at as string) || null) : null,
      created_by: null,
      created_at: String(st.updated_at || st.planned_start || ""),
      updated_at: String(st.updated_at || ""),
      project_name: one(c.project as unknown as { name: string } | null)?.name || "—",
      owner_name: owner ? nameOf.get(owner) || "Unknown" : "Unassigned",
      authority_name: one(st.authority as unknown as { name: string } | null)?.name || null,
      case_no: String(c.case_no),
      can_edit: false,
      can_delete: false,
      approval_required: st.plan_status === "Pending",
    });
  }
  return ok(rows);
}

export async function getLiaisonDashboard(filters: LiaisonDashboardFilters = {}): Promise<Result<LiaisonDashboard>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const [tasksRes, casesRes, settings] = await Promise.all([LIAISON_TASKS_ENABLED ? listLiaisonTasks({ status: "all" }) : listStagesAsWorkRows(ctx), listLiaisonCases(), readSettings()]);
  if (!tasksRes.success) return fail(tasksRes.error);
  const everyTask = tasksRes.data;
  const everyCase = casesRes.success ? casesRes.data : [];
  // Filter choices come from everything this person can see, before the filters apply.
  const filterOptions: LiaisonDashboard["filterOptions"] = {
    projects: Array.from(new Map([...everyTask.map((t) => [t.project_id, t.project_name] as const), ...everyCase.map((c) => [c.project_id, c.project_name] as const)]).entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    owners: Array.from(new Map(everyTask.map((t) => [t.owner_id, t.owner_name] as const)).entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
  // project and person can each hold several ids (comma list); kept as a comma list for the links
  const projectPick = uuidList(filters.project);
  const projectFilter = projectPick.join(",");
  // A personal view is always one's own work, so the owner filter is for team views only.
  const ownerPick = ctx.view !== "user" ? uuidList(filters.owner) : [];
  const ownerFilter = ownerPick.join(",");
  const all = everyTask.filter((t) => (!projectPick.length || projectPick.includes(t.project_id)) && (!ownerPick.length || ownerPick.some((o) => t.owner_id === o || t.co_owner_ids.includes(o))));
  const ownerCaseIds = ownerPick.length ? new Set(all.map((t) => t.case_id).filter(Boolean)) : null;
  const cases = everyCase.filter((c) => (!projectPick.length || projectPick.includes(c.project_id)) && (!ownerCaseIds || ownerCaseIds.has(c.id)));
  const today = todayIST();
  const weekEnd = addDaysYYYYMMDD(today, 7) || today;
  // "This week" for done work = the last 7 days including today, India dates.
  const weekAgo = addDaysYYYYMMDD(today, -6) || today;
  const doneRange = `${weekAgo}..${today}`;
  // A viewer owns no work, so "mine" is everything open in their projects.
  const viewerOnly = !hasPerm(ctx, "LIAISON_TASK_CREATE") && !hasPerm(ctx, "LIAISON_TASK_EDIT");
  const personal = ctx.view === "user" && !viewerOnly;
  const isMine = (t: TaskListRow) => t.owner_id === ctx.userId || t.co_owner_ids.includes(ctx.userId);
  const scopeAll = personal ? all.filter(isMine) : all;
  // Every number opens the task list with the same filters the dashboard is showing.
  const scopeParams = new URLSearchParams({ owner: personal ? "me" : ownerFilter || "all" });
  if (projectFilter) scopeParams.set("project", projectFilter);
  const scope = scopeParams.toString();
  const tasksHref = (o: Record<string, string> = {}) => withScope(scope, o, LIAISON_TASKS_ENABLED ? "/liaison/tasks" : "/liaison/milestones");
  const milestonesHref = (o: Record<string, string>) => `/liaison/milestones?${qs({ ...o, ...(projectFilter ? { project: projectFilter } : {}) })}`;

  const open = all.filter((t) => t.status !== "Done");
  const scopeOpen = scopeAll.filter((t) => t.status !== "Done");
  const overdue = open.filter((t) => t.due_date < today);
  const isDoneThisWeek = (t: TaskListRow) => t.status === "Done" && !!t.completed_at && (istDay(t.completed_at) as string) >= weekAgo && (istDay(t.completed_at) as string) <= today;
  const pendingApprovals = scopeOpen.filter((t) => t.approval_required && t.approval_status === "Pending");
  const waiting = scopeOpen.filter((t) => t.status === "Waiting on authority");
  const openCases = cases.filter((c) => isOpenCase(c.status));

  const kpis: LiaisonDashboard["kpis"] =
    ctx.view === "user"
      ? [
          { label: viewerOnly ? "Open tasks" : "My open tasks", value: scopeOpen.length, tone: "neutral", hint: viewerOnly ? "In your projects" : "Owned or co-owned by you", href: tasksHref({ status: "open" }) },
          { label: "Overdue", value: scopeOpen.filter((t) => t.due_date < today).length, tone: "danger", hint: "Past the due date", href: tasksHref({ status: "open", due: "overdue" }) },
          { label: "Due this week", value: scopeOpen.filter((t) => t.due_date >= today && t.due_date <= weekEnd).length, tone: "warning", hint: "Today and the next 7 days", href: tasksHref({ status: "open", due: "week" }) },
          { label: "Done this week", value: scopeAll.filter(isDoneThisWeek).length, tone: "success", hint: "Last 7 days", href: tasksHref({ status: "all", completed: doneRange }) },
        ]
      : [
          { label: "Open tasks", value: open.length, tone: "neutral", hint: "Across your projects", href: tasksHref({ status: "open" }) },
          { label: "Overdue", value: overdue.length, tone: "danger", hint: "Past the due date", href: tasksHref({ status: "open", due: "overdue" }) },
          { label: "Waiting on authority", value: waiting.length, tone: "warning", hint: "Ball is in their court", href: tasksHref({ status: "Waiting on authority" }) },
          ctx.view === "management"
            ? { label: "Open milestones", value: openCases.length, tone: "info", hint: "Liaison files in motion", href: milestonesHref({ status: "open" }) }
            : { label: "Waiting for approval", value: pendingApprovals.length, tone: "info", hint: "Need internal approval", href: tasksHref({ status: "open", approval: "pending" }) },
          { label: "Done this week", value: all.filter(isDoneThisWeek).length, tone: "success", hint: "Last 7 days", href: tasksHref({ status: "all", completed: doneRange }) },
        ];

  const teamMap = new Map<string, LiaisonDashboard["team"][number]>();
  for (const t of all) {
    const row = teamMap.get(t.owner_id) || { id: t.owner_id, name: t.owner_name, open: 0, overdue: 0, doneThisWeek: 0 };
    if (t.status !== "Done") row.open += 1;
    if (t.status !== "Done" && t.due_date < today) row.overdue += 1;
    if (isDoneThisWeek(t)) row.doneThisWeek += 1;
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

  // Latest activity on any task this person can see: ask in chunks of ids so no task is left out.
  const take = ctx.view === "user" ? 10 : 25;
  const visibleIds = all.map((t) => t.id);
  const chunks: string[][] = [];
  for (let i = 0; i < visibleIds.length; i += 300) chunks.push(visibleIds.slice(i, i + 300));
  const activityParts = await Promise.all(
    chunks.map((ids) =>
      supabaseAdmin
        .from("liaison_task_audit_logs")
        .select("task_id, action, field_label, new_display, actor_name, created_at")
        .in("task_id", ids)
        .order("created_at", { ascending: false })
        .limit(take)
    )
  );
  const activity = activityParts
    .flatMap((r) => (r.data || []) as Record<string, unknown>[])
    .sort((a, b) => (String(a.created_at) < String(b.created_at) ? 1 : -1))
    .slice(0, take);
  const titleById = new Map(all.map((t) => [t.id, t.title]));
  // Milestone and stage events (status, approvals, plan changes) from the milestones this person can see.
  const caseIdsSeen = cases.map((c) => c.id);
  const caseTitle = new Map(cases.map((c) => [c.id, `${c.case_no} ${c.title}`]));
  const { data: caseLog } = caseIdsSeen.length
    ? await supabaseAdmin
        .from("liaison_audit_logs")
        .select("case_id, action, field_label, new_display, actor_name, created_at")
        .in("case_id", caseIdsSeen.slice(0, 500))
        .order("created_at", { ascending: false })
        .limit(take)
    : { data: [] as Record<string, unknown>[] };

  // Rule-based insights. Each rule comes from the data itself (due dates, plans, approvals), with no fixed thresholds.
  const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
  const insights: LiaisonDashboard["insights"] = [];
  const stuck = waiting.filter((t) => t.due_date < today);
  if (stuck.length) insights.push({ text: `${stuck.length} ${plural(stuck.length, "task is", "tasks are")} waiting on an authority past the due date. A follow-up visit or letter may move ${plural(stuck.length, "it", "them")}.`, href: tasksHref({ status: "Waiting on authority", due: "overdue" }) });
  if (ctx.view !== "user") {
    const team = Array.from(teamMap.values()).filter((r) => r.open > 0);
    const totalOverdue = team.reduce((n, r) => n + r.overdue, 0);
    const average = team.length ? totalOverdue / team.length : 0;
    const busiest = [...team].sort((a, b) => b.overdue - a.overdue)[0];
    // Only worth saying when one person carries more overdue work than the team's average.
    if (busiest && busiest.overdue > 0 && team.length > 1 && busiest.overdue > average)
      insights.push({ text: `${busiest.name} has ${busiest.overdue} overdue ${plural(busiest.overdue, "task", "tasks")}, against a team average of ${average.toFixed(1)}. Consider moving some to a co-owner.`, href: tasksHref({ owner: busiest.id, status: "open", due: "overdue" }) });
    const slipping = openCases.filter((c) => c.overdue_stages > 0);
    if (slipping.length) insights.push({ text: `${slipping.length} ${plural(slipping.length, "milestone is", "milestones are")} behind plan on at least one stage.`, href: milestonesHref({ status: "open", behind: "1" }) });
    if (pendingApprovals.length) insights.push({ text: `${pendingApprovals.length} ${plural(pendingApprovals.length, "task is", "tasks are")} waiting for internal approval.`, href: tasksHref({ status: "open", approval: "pending" }) });
  }
  const caseIds = openCases.map((c) => c.id);
  if (caseIds.length) {
    const [lateLetters, dueVisits] = await Promise.all([
      supabaseAdmin.from("liaison_letters").select("id", { count: "exact", head: true }).eq("is_deleted", false).eq("status", "Open").lt("reply_due", today).in("case_id", caseIds),
      supabaseAdmin.from("liaison_followups").select("id", { count: "exact", head: true }).eq("is_deleted", false).lte("next_date", today).gte("next_date", weekAgo).in("case_id", caseIds),
    ]);
    if (lateLetters.count) insights.push({ text: `${lateLetters.count} ${plural(lateLetters.count, "letter is", "letters are")} past the reply-due date with no reply logged.`, href: "/liaison/reports?tab=letters" });
    if (dueVisits.count) insights.push({ text: `${dueVisits.count} visit or call next ${plural(dueVisits.count, "step was", "steps were")} due in the last 7 days. Check the case registers.`, href: "/liaison/reports?tab=followups" });
  }
  if (!insights.length) insights.push(open.length ? { text: "Nothing is stuck right now. Overdue and waiting work will show up here.", href: null } : { text: "No open work yet. Add a project in Masters, then your first task.", href: null });

  const attention = [...overdue, ...open.filter((t) => t.priority === "High" && t.due_date >= today && t.due_date <= weekEnd)];
  const caseTimelines = (await loadTimelines(openCases.filter((c) => c.stages_total > 0))).filter((t) => t.stages.some((st) => st.planned_start && st.planned_end));

  return ok({
    view: ctx.view,
    today,
    kpis,
    myTasks: scopeOpen.slice(0, 12),
    needsAttention: attention.slice(0, 12),
    pendingApprovals: pendingApprovals.slice(0, 10),
    team: Array.from(teamMap.values()).sort((a, b) => b.open - a.open),
    projects: Array.from(projMap.values()).sort((a, b) => b.overdue - a.overdue || b.open - a.open),
    upcoming: scopeOpen.filter((t) => t.due_date >= today && t.due_date <= (addDaysYYYYMMDD(today, 14) || today)).slice(0, 15),
    recentActivity: [
      ...activity.map((a) => ({
        task_id: String(a.task_id),
        task_title: titleById.get(String(a.task_id)) || "Task",
        href: `/liaison/tasks/${a.task_id}`,
        action: String(a.action),
        field_label: String(a.field_label || ""),
        new_display: (a.new_display as string) || null,
        actor_name: (a.actor_name as string) || null,
        created_at: String(a.created_at),
      })),
      ...((caseLog || []) as Record<string, unknown>[]).map((a) => ({
        task_id: "",
        task_title: caseTitle.get(String(a.case_id)) || "Milestone",
        href: `/liaison/cases/${a.case_id}`,
        action: String(a.action),
        field_label: String(a.field_label || ""),
        new_display: (a.new_display as string) || null,
        actor_name: (a.actor_name as string) || null,
        created_at: String(a.created_at),
      })),
    ]
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
      .slice(0, take),
    insights,
    timelines: [...caseTimelines, ...taskTimeline(personal || viewerOnly ? scopeOpen : open)],
    analytics: buildAnalytics(scopeAll, today),
    calendar: calendarOf(settings),
    scope,
    filters: { project: projectFilter, owner: ownerFilter },
    filterOptions,
    links: {
      mine: tasksHref({ status: "open" }),
      attention: tasksHref({ due: "attention" }),
      upcoming: tasksHref({ status: "open", due: "fortnight" }),
      approvals: tasksHref({ status: "open", approval: "pending" }),
    },
  });
}

/** Everything for the Timeline page: every case this person can see with its stages, their open tasks, and the working calendar. */
export async function getLiaisonTimeline(): Promise<Result<{ timelines: CaseTimelineData[]; calendar: TimelineCalendar }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_TIMELINE_VIEW")) return fail("Your role cannot view the timeline.");
  const viewerOnly = !hasPerm(ctx, "LIAISON_TASK_CREATE") && !hasPerm(ctx, "LIAISON_TASK_EDIT");
  const isSuperOrMgmt =
    ["SUPER_ADMIN", "LIAISON_ADMIN", "LIAISON_MANAGEMENT"].includes(String(ctx.roleCode || "").toUpperCase()) ||
    (ctx.view !== "user" && ctx.view !== "manager");
  const personal = ctx.view === "user" && !viewerOnly && !isSuperOrMgmt;
  const [casesRes, tasksRes, settings] = await Promise.all([
    listLiaisonCases(),
    listLiaisonTasks({ status: "open", owner: personal ? "me" : "all" }),
    readSettings(),
  ]);
  if (!casesRes.success) return fail(casesRes.error);
  if (!tasksRes.success) return fail(tasksRes.error);

  let cases = await loadTimelines(casesRes.data);

  // Role-based Timeline visibility:
  // - Standard user: milestones/stages where logged-in user is owner
  // - Manager: own + team/department members (when teamIds exist)
  // - Management & Super Admin: all accessible data
  if (!isSuperOrMgmt) {
    const allowedOwners = new Set<string>([ctx.userId]);
    if (ctx.view === "manager" && Array.isArray((ctx as { teamIds?: string[] }).teamIds)) {
      for (const tid of (ctx as { teamIds?: string[] }).teamIds || []) allowedOwners.add(tid);
    }
    if (ctx.view === "user" || ctx.view === "manager") {
      cases = cases
        .map((c) => {
          const ownsCase = Boolean(c.owner_id && allowedOwners.has(c.owner_id));
          const matchingStages = c.stages.filter((s) =>
            Boolean((s as { owner_id?: string | null }).owner_id && allowedOwners.has(String((s as { owner_id?: string | null }).owner_id)))
          );
          if (ownsCase) return c;
          if (matchingStages.length > 0) return { ...c, stages: matchingStages };
          return null;
        })
        .filter((x): x is CaseTimelineData => x !== null);
    }
  }

  return ok({ timelines: [...cases, ...taskTimeline(tasksRes.data)], calendar: calendarOf(settings) });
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
    const inWeek = (d: string | null | undefined) => {
      const day = istDay(d);
      return !!day && day >= start && day <= end;
    };
    return {
      week: start,
      to: end,
      label: `${start.slice(8, 10)} ${MON[+start.slice(5, 7) - 1]}`,
      created: tasks.filter((t) => inWeek(t.created_at)).length,
      completed: tasks.filter((t) => t.status === "Done" && inWeek(t.completed_at)).length,
    };
  });

  const group = (key: (t: TaskListRow) => { id: string; name: string }) => {
    const m = new Map<string, { id: string; name: string; onTime: number; overdue: number }>();
    for (const t of open) {
      const k = key(t);
      const row = m.get(k.id) || { ...k, onTime: 0, overdue: 0 };
      if (late(t)) row.overdue += 1;
      else row.onTime += 1;
      m.set(k.id, row);
    }
    return Array.from(m.values()).sort((a, b) => b.overdue + b.onTime - (a.overdue + a.onTime) || b.overdue - a.overdue);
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
    byAuthority: group((t) => (t.authority_id ? { id: t.authority_id, name: t.authority_name || "—" } : { id: "none", name: "No authority" })),
    byProject: Array.from(pm.values()).sort((a, b) => b.overdue - a.overdue || b.onTime - a.onTime || b.done - a.done),
    byOwner: group((t) => ({ id: t.owner_id, name: t.owner_name })),
  };
}

/** Open tasks as one timeline: start (or created) date to due date, by owner. Shown even when no case has a plan. */
function taskTimeline(tasks: TaskListRow[]): CaseTimelineData[] {
  const rows = (LIAISON_TASKS_ENABLED ? tasks : []).filter((t) => t.due_date).sort((a, b) => (a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : a.task_no - b.task_no));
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
        const begin = (t.start_date || istDay(t.created_at) || t.due_date) as string;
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

/** Days off for the charts: weekly off, all-region holidays, and every holiday's name. */
export interface TimelineCalendar {
  weekly_off: number[];
  holidays: string[];
  /** Holiday names by date, with the region when it is not for all regions. */
  names?: Record<string, string>;
}

function calendarOf(settings: LiaisonSettings): TimelineCalendar {
  const names: Record<string, string> = {};
  for (const h of settings.holiday_list) {
    const label = [h.name || "Holiday", h.region ? `(${h.region})` : ""].filter(Boolean).join(" ");
    names[h.date] = names[h.date] ? `${names[h.date]}, ${label}` : label;
  }
  return { weekly_off: settings.weekly_off, holidays: projectHolidays(settings, null), names };
}

async function loadTimelines(cases: CaseRow[]): Promise<CaseTimelineData[]> {
  if (!cases.length) return [];
  const settings = await readSettings();
  const ids = cases.map((c) => c.id);
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
  const parts = await Promise.all(
    chunks.map((part) =>
      Promise.all([
        allRows<Record<string, unknown>>((from, to) =>
          supabaseAdmin
            .from("liaison_case_stages")
            .select("id, case_id, seq, name, responsible_party, owner_id, planned_start, planned_end, actual_end, original_end_date, extended_days, status, is_milestone")
            .in("case_id", part)
            .order("case_id")
            .order("seq")
            .range(from, to)
        ),
        supabaseAdmin.from("liaison_cases").select("id, route, start_date, original_end_date, extended_days, extension_count, approval_status, current_version_no").in("id", part),
        supabaseAdmin
          .from("liaison_milestone_versions")
          .select("id, case_id, version_no, start_date, end_date, target_date, stages_snapshot, reason, requested_days, approved_days, approved_by, approved_by_name, approved_at, created_at")
          .in("case_id", part)
          .order("version_no", { ascending: false }),
        allRows<Record<string, unknown>>((from, to) =>
          supabaseAdmin.from("liaison_tasks").select("stage_id, status").in("case_id", part).eq("is_deleted", false).not("stage_id", "is", null).order("stage_id").range(from, to)
        ),
      ])
    )
  );
  const stagesByCase = new Map<string, Record<string, unknown>[]>();
  const routes = new Map<string, string | null>();
  const starts = new Map<string, string | null>();
  const caseExt = new Map<string, { origEnd: string | null; extDays: number | null; extCount: number | null; approvalStatus: string; versionNo: number }>();
  const versionsByCase = new Map<string, MilestoneVersionRow[]>();
  const taskStatuses = new Map<string, string[]>();
  for (const [st, extra, vers, tk] of parts) {
    for (const v of (vers?.data || []) as MilestoneVersionRow[]) {
      const list = versionsByCase.get(String(v.case_id)) || [];
      list.push(v);
      versionsByCase.set(String(v.case_id), list);
    }
    for (const r of tk.data) {
      const list = taskStatuses.get(String(r.stage_id)) || [];
      list.push(String(r.status));
      taskStatuses.set(String(r.stage_id), list);
    }
    for (const r of st.data) {
      const list = stagesByCase.get(String(r.case_id)) || [];
      list.push(r);
      stagesByCase.set(String(r.case_id), list);
    }
    for (const r of extra.data || []) {
      routes.set(r.id as string, (r.route as string) || null);
      starts.set(r.id as string, (r.start_date as string) || null);
      caseExt.set(r.id as string, {
        origEnd: (r.original_end_date as string) || null,
        extDays: r.extended_days != null ? Number(r.extended_days) : null,
        extCount: r.extension_count != null ? Number(r.extension_count) : null,
        approvalStatus: String((r as Record<string, unknown>).approval_status || "APPROVED"),
        versionNo: Number((r as Record<string, unknown>).current_version_no || 1),
      });
    }
  }
  // Responsibility on the chart: the stage's responsible party, else its owner's name.
  const ownerIds = Array.from(new Set(Array.from(stagesByCase.values()).flat().map((r) => r.owner_id).filter(Boolean).map(String)));
  const ownerName = new Map<string, string>();
  if (ownerIds.length) {
    const { data: us } = await supabaseAdmin.from("user_master").select("id, full_name").in("id", ownerIds);
    (us || []).forEach((u: { id: string; full_name: string | null }) => u.full_name && ownerName.set(String(u.id), u.full_name));
  }
  return cases.map((c) => ({
    id: c.id,
    case_no: c.case_no,
    title: c.title,
    project_id: c.project_id,
    project_name: c.project_name,
    owner_id: c.owner_id || null,
    owner_name: c.owner_name,
    holidays: projectHolidays(settings, c.project_id),
    status: c.status,
    route: routes.get(c.id) || null,
    start_date: starts.get(c.id) || null,
    target_date: c.target_date,
    original_end_date: caseExt.get(c.id)?.origEnd || null,
    extended_days: caseExt.get(c.id)?.extDays ?? null,
    extension_count: caseExt.get(c.id)?.extCount ?? null,
    approval_status: caseExt.get(c.id)?.approvalStatus || "APPROVED",
    current_version_no: caseExt.get(c.id)?.versionNo || 1,
    versions: versionsByCase.get(c.id) || [],
    stages: (stagesByCase.get(c.id) || [])
      .sort((a, b) => Number(a.seq) - Number(b.seq))
      .map((st) => ({
        id: String(st.id),
        seq: Number(st.seq),
        name: String(st.name),
        responsible_party: (st.responsible_party as string) || (st.owner_id ? ownerName.get(String(st.owner_id)) || null : null),
        planned_start: (st.planned_start as string) || null,
        planned_end: (st.planned_end as string) || null,
        actual_end: (st.actual_end as string) || null,
        original_end_date: (st.original_end_date as string) || null,
        extended_days: st.extended_days != null ? Number(st.extended_days) : null,
        status: String(st.status),
        is_milestone: Boolean(st.is_milestone),
        href: `/liaison/cases/${c.id}`,
        task_statuses: taskStatuses.get(String(st.id)) || [],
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

export type RegisterKind = "letters" | "documents" | "payments" | "followups" | "risks";

const REGISTER: Record<RegisterKind, { table: string; createPerm: LiaisonPermission; editPerm: LiaisonPermission; deletePerm: LiaisonPermission; label: string; fields: string[]; required: string[] }> = {
  letters: {
    table: "liaison_letters",
    createPerm: "LIAISON_LETTER_CREATE",
    editPerm: "LIAISON_LETTER_EDIT",
    deletePerm: "LIAISON_LETTER_DELETE",
    label: "Letter",
    fields: ["stage_id", "direction", "ref_no", "letter_date", "subject", "party", "authority_id", "mode", "reply_due", "status", "file_link", "remarks"],
    required: ["direction", "letter_date", "subject"],
  },
  documents: {
    table: "liaison_case_documents",
    createPerm: "LIAISON_DOC_UPLOAD",
    editPerm: "LIAISON_DOC_EDIT",
    deletePerm: "LIAISON_DOC_DELETE",
    label: "Document",
    fields: ["stage_id", "name", "status", "needed_by", "owner_id", "file_link", "remarks"],
    required: ["name"],
  },
  payments: {
    table: "liaison_payments",
    createPerm: "LIAISON_PAYMENT_RECORD",
    editPerm: "LIAISON_PAYMENT_EDIT",
    deletePerm: "LIAISON_PAYMENT_DELETE",
    label: "Payment",
    fields: ["stage_id", "purpose", "payee", "amount", "gst_rate", "tds_rate", "status", "due_date", "paid_on", "mode", "reference_no", "receipt_no", "remarks"],
    required: ["purpose", "amount"],
  },
  followups: {
    table: "liaison_followups",
    createPerm: "LIAISON_FOLLOWUP",
    editPerm: "LIAISON_FOLLOWUP_EDIT",
    deletePerm: "LIAISON_FOLLOWUP_DELETE",
    label: "Visit",
    fields: ["stage_id", "task_id", "kind", "held_on", "met_with", "contact_id", "outcome", "next_action", "next_date"],
    required: ["held_on", "outcome"],
  },
  risks: {
    table: "liaison_case_risks",
    createPerm: "LIAISON_RISK_CREATE",
    editPerm: "LIAISON_RISK_EDIT",
    deletePerm: "LIAISON_RISK_DELETE",
    label: "Risk",
    fields: ["stage_id", "risk", "impact", "likelihood", "mitigation", "owner_id", "status"],
    required: ["risk"],
  },
};

/** Date rules for a register entry, checked on add and on edit. Returns the message to show, or null. */
function registerDateRule(kind: RegisterKind, r: Record<string, unknown>): string | null {
  if (kind === "payments" && r.status === "Paid" && !r.paid_on) return "Add the date it was paid.";
  if (kind === "letters" && r.reply_due && r.letter_date && String(r.reply_due) < String(r.letter_date)) return "Reply due cannot be before the letter date.";
  return null;
}

/** Short line naming an entry in the case history. */
function registerSummary(kind: RegisterKind, r: Record<string, unknown>): string {
  const t = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  switch (kind) {
    case "letters":
      return `${t(r.direction)} ${t(r.ref_no)} ${t(r.subject)}`.replace(/\s+/g, " ").trim();
    case "documents":
      return `${t(r.name)} (${t(r.status) || "Needed"})`;
    case "payments":
      return `${t(r.purpose)} ₹${Number(r.amount || 0).toLocaleString("en-IN")} (${t(r.status) || "Planned"})`;
    case "followups":
      return `${t(r.kind) || "Visit"} on ${r.held_on ? formatTenantDate(t(r.held_on)) : "—"}: ${t(r.outcome).slice(0, 120)}`;
    case "risks":
      return `${t(r.risk).slice(0, 120)} (${t(r.impact) || "Medium"} impact, ${t(r.status) || "Open"})`;
  }
}

const REGISTER_FIELD_LABELS: Record<string, string> = {
  stage_id: "Stage", direction: "In or out", ref_no: "Ref no.", letter_date: "Letter date", subject: "Subject", party: "From / to", authority_id: "Authority", mode: "Mode",
  reply_due: "Reply due", status: "Status", file_link: "Link", remarks: "Remarks", name: "Document", needed_by: "Needed by", owner_id: "Owner", purpose: "For", payee: "Paid to",
  amount: "Amount", gst_rate: "GST %", tds_rate: "TDS %", due_date: "Due", paid_on: "Paid on", reference_no: "UTR / cheque no.", receipt_no: "Receipt no.", task_id: "Linked task",
  kind: "Type", held_on: "Date", met_with: "Met with", contact_id: "Contact", outcome: "What happened", next_action: "Next step", next_date: "Next step by",
  risk: "Risk", impact: "Impact", likelihood: "Likelihood", mitigation: "Mitigation",
};

export interface LiaisonFileRow {
  id: string;
  entity_type: "letters" | "documents";
  entity_id: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  created_at: string;
  uploaded_by: string | null;
  uploader_name: string | null;
}

export interface CaseRegisters {
  letters: Record<string, unknown>[];
  documents: Record<string, unknown>[];
  payments: Record<string, unknown>[];
  followups: Record<string, unknown>[];
  risks: Record<string, unknown>[];
  /** Files attached to letters and documents, by entry id. */
  files: Record<string, LiaisonFileRow[]>;
  can: Record<RegisterKind, { create: boolean; edit: boolean; delete: boolean }>;
  can_upload: { letters: boolean; documents: boolean };
  can_delete_file: { letters: boolean; documents: boolean };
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
  if (!(await caseInScope(ctx, caseId))) return fail("This milestone was not found, or it is in a project you cannot see.");
  const q = (table: string, order: string) => supabaseAdmin.from(table).select("*").eq("case_id", caseId).eq("is_deleted", false).order(order, { ascending: false });
  const [letters, documents, payments, followups, risks, files] = await Promise.all([
    q("liaison_letters", "letter_date"),
    supabaseAdmin.from("liaison_case_documents").select("*").eq("case_id", caseId).eq("is_deleted", false).order("created_at", { ascending: true }),
    q("liaison_payments", "created_at"),
    q("liaison_followups", "held_on"),
    supabaseAdmin.from("liaison_case_risks").select("*").eq("case_id", caseId).eq("is_deleted", false).order("created_at", { ascending: true }),
    supabaseAdmin.from("liaison_files").select("id, entity_type, entity_id, file_name, mime_type, size_bytes, created_at, uploaded_by").eq("case_id", caseId).eq("is_deleted", false).order("created_at"),
  ]);
  const missing = [letters, documents, payments, followups].some((r) => r.error && /does not exist|schema cache/i.test(r.error.message));
  const all = [letters, documents, payments, followups, risks].flatMap((r) => (r.data || []) as Record<string, unknown>[]);
  for (const f of (files.data || []) as Record<string, unknown>[]) all.push({ created_by: f.uploaded_by });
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
    risks: flat(risks.data),
    files: ((files.data || []) as Record<string, unknown>[]).reduce<Record<string, LiaisonFileRow[]>>((m, f) => {
      const row: LiaisonFileRow = {
        id: String(f.id),
        entity_type: f.entity_type as LiaisonFileRow["entity_type"],
        entity_id: String(f.entity_id),
        file_name: String(f.file_name),
        mime_type: (f.mime_type as string) || null,
        size_bytes: f.size_bytes === null || f.size_bytes === undefined ? null : Number(f.size_bytes),
        created_at: String(f.created_at),
        uploaded_by: (f.uploaded_by as string) || null,
        uploader_name: nameOf.get(f.uploaded_by as string) || null,
      };
      (m[row.entity_id] ||= []).push(row);
      return m;
    }, {}),
    can: {
      letters: { create: hasPerm(ctx, "LIAISON_LETTER_CREATE"), edit: hasPerm(ctx, "LIAISON_LETTER_EDIT"), delete: hasPerm(ctx, "LIAISON_LETTER_DELETE") },
      documents: { create: hasPerm(ctx, "LIAISON_DOC_UPLOAD"), edit: hasPerm(ctx, "LIAISON_DOC_EDIT"), delete: hasPerm(ctx, "LIAISON_DOC_DELETE") },
      payments: { create: hasPerm(ctx, "LIAISON_PAYMENT_RECORD"), edit: hasPerm(ctx, "LIAISON_PAYMENT_EDIT"), delete: hasPerm(ctx, "LIAISON_PAYMENT_DELETE") },
      followups: { create: hasPerm(ctx, "LIAISON_FOLLOWUP"), edit: hasPerm(ctx, "LIAISON_FOLLOWUP_EDIT"), delete: hasPerm(ctx, "LIAISON_FOLLOWUP_DELETE") },
      risks: { create: hasPerm(ctx, "LIAISON_RISK_CREATE"), edit: hasPerm(ctx, "LIAISON_RISK_EDIT"), delete: hasPerm(ctx, "LIAISON_RISK_DELETE") },
    },
    can_upload: {
      letters: hasPerm(ctx, "LIAISON_LETTER_CREATE") || hasPerm(ctx, "LIAISON_LETTER_EDIT"),
      documents: hasPerm(ctx, "LIAISON_DOC_UPLOAD") || hasPerm(ctx, "LIAISON_DOC_EDIT"),
    },
    can_delete_file: {
      letters: hasPerm(ctx, "LIAISON_LETTER_DELETE"),
      documents: hasPerm(ctx, "LIAISON_DOC_DELETE"),
    },
    ready: !missing,
  });
}

export async function saveCaseRegisterEntry(kind: RegisterKind, caseId: string, input: Record<string, unknown>, id?: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const def = REGISTER[kind];
  if (!def) return fail("Unknown register.");
  const reqPerm = id ? def.editPerm : def.createPerm;
  if (!hasPerm(ctx, reqPerm)) return fail(`Your role cannot ${id ? "edit" : "add"} ${def.label.toLowerCase()}s.`);
  if (!(await caseInScope(ctx, caseId))) return fail("This milestone was not found, or it is in a project you cannot see.");
  const { data: regCase } = await supabaseAdmin.from("liaison_cases").select("project_id").eq("id", caseId).maybeSingle();

  const row: Record<string, unknown> = {};
  for (const f of def.fields) {
    if (!(f in input)) continue;
    const v = input[f];
    row[f] = v === "" || v === undefined ? null : typeof v === "string" ? v.trim() || null : v;
  }
  // New entry: every required field. Edit: a required field that is sent must not be blank.
  const missing = def.required.filter((f) => (id ? f in row : true) && (row[f] === null || row[f] === undefined || row[f] === ""));
  if (missing.length) return fail(`Fill in ${missing.map((m) => (REGISTER_FIELD_LABELS[m] || m).toLowerCase()).join(", ")}.`);
  if ("amount" in row && row.amount !== null) {
    const n = Number(String(row.amount).replace(/[₹,\s]/g, ""));
    if (!Number.isFinite(n) || n < 0) return fail("Enter the amount in rupees, for example 25000.");
    row.amount = n;
  }
  for (const k of ["gst_rate", "tds_rate"]) {
    if (k in row && row[k] !== null) {
      const n = Number(String(row[k]).replace(/[%\s]/g, ""));
      if (!Number.isFinite(n) || n < 0 || n > 100) return fail(`${REGISTER_FIELD_LABELS[k]} must be between 0 and 100.`);
      row[k] = n;
    }
  }
  if (kind === "risks") {
    if (row.impact && !(RISK_LEVELS as readonly string[]).includes(String(row.impact))) return fail("Choose the impact.");
    if (row.likelihood && !(RISK_LEVELS as readonly string[]).includes(String(row.likelihood))) return fail("Choose the likelihood.");
    if (row.status && !(RISK_STATUSES as readonly string[]).includes(String(row.status))) return fail("Choose a status.");
  }
  if (row.stage_id) {
    const { data: st } = await supabaseAdmin.from("liaison_case_stages").select("case_id").eq("id", row.stage_id as string).maybeSingle();
    if (!st || st.case_id !== caseId) return fail("That stage is not on this milestone.");
  }
  if (row.task_id) {
    const { data: tk } = await supabaseAdmin.from("liaison_tasks").select("case_id").eq("id", row.task_id as string).eq("is_deleted", false).maybeSingle();
    if (!tk || tk.case_id !== caseId) return fail("That task is not on this milestone.");
  }

  if (id) {
    const { data: cur } = await supabaseAdmin.from(def.table).select("*").eq("id", id).eq("case_id", caseId).eq("is_deleted", false).maybeSingle();
    if (!cur) return fail("This entry was not found on this milestone.");
    if (row.owner_id && row.owner_id !== cur.owner_id) {
      const allowed = new Set((await liaisonPeople(regCase?.project_id ? String(regCase.project_id) : undefined)).map((p) => p.id));
      if (!allowed.has(String(row.owner_id))) {
        return fail("Owner must have Liaison Tracker access for this project.");
      }
    }
    const merged = { ...cur, ...row };
    const rule = registerDateRule(kind, merged);
    if (rule) return fail(rule);
    const changed = Object.keys(row).filter((k) => !sameValue(row[k], cur[k]) && !(typeof cur[k] === "string" && row[k] !== null && Number(cur[k]) === row[k]));
    if (!changed.length) return ok({ id });
    const { data: upd, error } = await supabaseAdmin.from(def.table).update({ ...row, updated_at: new Date().toISOString() }).eq("id", id).eq("case_id", caseId).select("id");
    if (error) return fail(error.message);
    if (!upd?.length) return fail("This entry was not found on this milestone.");
    await writeAudit(
      ctx,
      changed.map((k) => ({
        entity_type: kind,
        entity_id: id,
        case_id: caseId,
        action: `${def.label} updated`,
        field_label: `${registerSummary(kind, merged).slice(0, 60)} · ${REGISTER_FIELD_LABELS[k] || k}`,
        old_display: cur[k] === null || cur[k] === undefined || cur[k] === "" ? "—" : String(cur[k]),
        new_display: row[k] === null || row[k] === undefined || row[k] === "" ? "—" : String(row[k]),
      }))
    );
    revalidatePath(`/liaison/cases/${caseId}`);
    return ok({ id });
  }
  if (row.owner_id) {
    const allowed = new Set((await liaisonPeople(regCase?.project_id ? String(regCase.project_id) : undefined)).map((p) => p.id));
    if (!allowed.has(String(row.owner_id))) {
      return fail("Owner must have Liaison Tracker access for this project.");
    }
  }
  const rule = registerDateRule(kind, row);
  if (rule) return fail(rule);
  const { data, error } = await supabaseAdmin.from(def.table).insert({ ...row, case_id: caseId, created_by: ctx.userId }).select("id").single();
  if (error) return fail(/does not exist|schema cache/i.test(error.message) ? "Registers are not set up yet. Run the Liaison database scripts first." : error.message);
  await writeAudit(ctx, [{ entity_type: kind, entity_id: data.id as string, case_id: caseId, action: `${def.label} added`, field_label: def.label, new_display: registerSummary(kind, row) }]);
  revalidatePath(`/liaison/cases/${caseId}`);
  return ok({ id: data.id as string });
}

export async function deleteCaseRegisterEntry(kind: RegisterKind, caseId: string, id: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const def = REGISTER[kind];
  if (!def) return fail("Unknown register.");
  if (!(await caseInScope(ctx, caseId))) return fail("This milestone was not found, or it is in a project you cannot see.");
  const { data: cur } = await supabaseAdmin.from(def.table).select("*").eq("id", id).eq("case_id", caseId).eq("is_deleted", false).maybeSingle();
  if (!cur) return fail("This entry was not found.");
  if (!hasPerm(ctx, def.deletePerm) && !(cur.created_by === ctx.userId && hasPerm(ctx, def.createPerm))) return fail("Only the person who added it, or a user with delete access, can remove this.");
  const error = await markDeleted(def.table, { id, case_id: caseId }, ctx, { updated_at: new Date().toISOString() });
  if (error) return fail(error.message);
  await writeAudit(ctx, [{ entity_type: kind, entity_id: id, case_id: caseId, action: `${def.label} removed`, field_label: def.label, old_display: registerSummary(kind, cur), new_display: "Removed" }]);
  revalidatePath(`/liaison/cases/${caseId}`);
  return ok({ id });
}

/* ------------------------------------------------------------------ */
/* Files on letters and documents (private bucket "liaison-files")     */
/* ------------------------------------------------------------------ */

const LIAISON_BUCKET = "liaison-files";
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const FILE_MIME: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  heic: "image/heic",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  txt: "text/plain",
  zip: "application/zip",
  msg: "application/vnd.ms-outlook",
  eml: "message/rfc822",
};

function fileMime(name: string, given?: string | null): string {
  if (given && given !== "application/octet-stream") return given;
  return FILE_MIME[(name.split(".").pop() || "").toLowerCase()] || "application/octet-stream";
}

/** Uploads one file to a letter or a document on a case. FormData: case_id, entity_type, entity_id, file. */
export async function uploadLiaisonFile(form: FormData): Promise<Result<LiaisonFileRow>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const caseId = String(form.get("case_id") || "");
  const entityType = String(form.get("entity_type") || "");
  const entityId = String(form.get("entity_id") || "");
  const file = form.get("file");
  if (entityType !== "letters" && entityType !== "documents") return fail("Files can be added to letters and documents.");
  const canUpload =
    entityType === "letters"
      ? hasPerm(ctx, "LIAISON_LETTER_CREATE") || hasPerm(ctx, "LIAISON_LETTER_EDIT")
      : hasPerm(ctx, "LIAISON_DOC_UPLOAD") || hasPerm(ctx, "LIAISON_DOC_EDIT");
  if (!canUpload) return fail("Your role cannot upload files.");
  if (!(file instanceof File) || !file.size) return fail("Choose a file to upload.");
  if (file.size > MAX_FILE_BYTES) return fail("Keep each file under 25 MB.");
  if (!(await caseInScope(ctx, caseId))) return fail("This milestone was not found, or it is in a project you cannot see.");
  const table = REGISTER[entityType].table;
  const { data: entry } = await supabaseAdmin.from(table).select("id").eq("id", entityId).eq("case_id", caseId).eq("is_deleted", false).maybeSingle();
  if (!entry) return fail("Save the entry first, then add files to it.");

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120) || "file";
  const path = `${caseId}/${entityType}/${entityId}/${Date.now()}-${safeName}`;
  const mime = fileMime(file.name, file.type);
  const bytes = Buffer.from(await file.arrayBuffer());
  const { error: upErr } = await supabaseAdmin.storage.from(LIAISON_BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
  if (upErr) return fail(/bucket/i.test(upErr.message) ? "File storage is not set up yet. Run the latest Liaison database script." : `Upload failed: ${upErr.message}`);
  const { data, error } = await supabaseAdmin
    .from("liaison_files")
    .insert({ case_id: caseId, entity_type: entityType, entity_id: entityId, file_name: file.name, mime_type: mime, size_bytes: file.size, storage_path: path, uploaded_by: ctx.userId })
    .select("id, created_at")
    .single();
  if (error) {
    await supabaseAdmin.storage.from(LIAISON_BUCKET).remove([path]);
    return fail(error.message);
  }
  await writeAudit(ctx, [{ entity_type: entityType, entity_id: entityId, case_id: caseId, action: "File added", field_label: entityType === "letters" ? "Letter" : "Document", new_display: file.name }]);
  revalidatePath(`/liaison/cases/${caseId}`);
  return ok({ id: data.id, entity_type: entityType, entity_id: entityId, file_name: file.name, mime_type: mime, size_bytes: file.size, created_at: data.created_at, uploaded_by: ctx.userId, uploader_name: ctx.name });
}

/** A short-lived link to view or download a file, after checking the person can see its case. */
export async function getLiaisonFileLink(id: string, download = false): Promise<Result<{ url: string; file_name: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: f } = await supabaseAdmin.from("liaison_files").select("case_id, file_name, storage_path, is_deleted").eq("id", id).maybeSingle();
  if (!f || f.is_deleted || !(await caseInScope(ctx, f.case_id))) return fail("This file was not found.");
  const { data, error } = await supabaseAdmin.storage.from(LIAISON_BUCKET).createSignedUrl(f.storage_path, 300, download ? { download: f.file_name } : undefined);
  if (error || !data?.signedUrl) return fail(error?.message || "This file could not be opened.");
  return ok({ url: data.signedUrl, file_name: f.file_name });
}

/** Removes a file from its entry. The stored copy is kept for audit. */
export async function deleteLiaisonFile(id: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: f } = await supabaseAdmin.from("liaison_files").select("case_id, entity_type, entity_id, file_name, uploaded_by, is_deleted").eq("id", id).maybeSingle();
  if (!f || f.is_deleted || !(await caseInScope(ctx, f.case_id))) return fail("This file was not found.");
  const delPerm = f.entity_type === "letters" ? "LIAISON_LETTER_DELETE" : "LIAISON_DOC_DELETE";
  const upPerm = f.entity_type === "letters" ? "LIAISON_LETTER_CREATE" : "LIAISON_DOC_UPLOAD";
  if (!hasPerm(ctx, delPerm) && !(f.uploaded_by === ctx.userId && hasPerm(ctx, upPerm))) return fail("Only the person who added it, or a user with delete access, can remove this file.");
  const error = await markDeleted("liaison_files", { id }, ctx);
  if (error) return fail(error.message);
  await writeAudit(ctx, [{ entity_type: f.entity_type, entity_id: f.entity_id, case_id: f.case_id, action: "File removed", field_label: f.entity_type === "letters" ? "Letter" : "Document", old_display: f.file_name, new_display: "Removed" }]);
  revalidatePath(`/liaison/cases/${f.case_id}`);
  return ok({ id });
}

/* ------------------------------------------------------------------ */
/* Process templates (Masters)                                         */
/* ------------------------------------------------------------------ */

export interface TemplateStageInput {
  name: string;
  responsible_party?: string | null;
  authority_id?: string | null;
  default_days: number;
  start_offset_days?: number | null;
  unscheduled?: boolean;
  is_milestone?: boolean;
  needs_approval?: boolean;
  /** Who usually owns this stage; copied to new cases. */
  default_owner_id?: string | null;
  /** Who usually approves this stage, when it needs approval; filled in on Create milestone. */
  default_approver_id?: string | null;
  /** Earlier stages (by position, from 1) that must finish first. */
  depends_on_seqs?: number[];
}
export interface TemplateDocumentInput {
  name: string;
  party?: string | null;
  stage_seq?: number | null;
}
export interface TemplateRiskInput {
  risk: string;
  mitigation?: string | null;
  impact?: string;
}
export interface TemplateDetail {
  id: string;
  name: string;
  description: string | null;
  liaison_type_id: string | null;
  is_active: boolean;
  stages: (TemplateStageInput & { seq: number })[];
  documents: (TemplateDocumentInput & { seq: number })[];
  risks: (TemplateRiskInput & { seq: number })[];
  cases_using: number;
}

export async function listLiaisonTemplates(): Promise<Result<{ templates: TemplateDetail[]; can_edit: boolean; can_create: boolean; can_delete: boolean; can_create_pack: boolean; can_delete_pack: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: tpls, error } = await supabaseAdmin.from("liaison_process_templates").select("id, name, description, liaison_type_id, is_active, is_deleted").order("name");
  if (error) return fail(error.message);
  const live = (tpls || []).filter((t) => !t.is_deleted);
  const ids = live.map((t) => t.id);
  const none = ["00000000-0000-0000-0000-000000000000"];
  const [stages, docs, risks, cases] = await Promise.all([
    supabaseAdmin.from("liaison_template_stages").select("*").in("template_id", ids.length ? ids : none).order("seq"),
    supabaseAdmin.from("liaison_template_documents").select("*").in("template_id", ids.length ? ids : none).order("seq"),
    supabaseAdmin.from("liaison_template_risks").select("*").in("template_id", ids.length ? ids : none).order("seq"),
    supabaseAdmin.from("liaison_cases").select("template_id").eq("is_deleted", false).in("template_id", ids.length ? ids : none),
  ]);
  return ok({
    can_edit: hasPerm(ctx, "LIAISON_TEMPLATE_EDIT"),
    can_create: hasPerm(ctx, "LIAISON_TEMPLATE_CREATE"),
    can_delete: hasPerm(ctx, "LIAISON_TEMPLATE_DELETE"),
    can_create_pack: hasPerm(ctx, "LIAISON_PACK_CREATE"),
    can_delete_pack: hasPerm(ctx, "LIAISON_PACK_DELETE"),
    templates: live.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      liaison_type_id: t.liaison_type_id,
      is_active: t.is_active,
      stages: (stages.data || [])
        .filter((x) => x.template_id === t.id)
        .map((x) => ({ seq: x.seq, name: x.name, responsible_party: x.responsible_party, authority_id: x.authority_id, default_days: x.default_days, start_offset_days: x.start_offset_days ?? null, unscheduled: Boolean(x.unscheduled), is_milestone: x.is_milestone, needs_approval: x.needs_approval, default_owner_id: x.default_owner_id ?? null, default_approver_id: x.needs_approval ? x.default_approver_id ?? null : null, depends_on_seqs: Array.isArray(x.depends_on_seqs) ? x.depends_on_seqs.map(Number) : [] })),
      documents: (docs.data || []).filter((x) => x.template_id === t.id).map((x) => ({ seq: x.seq, name: x.name, party: x.party, stage_seq: x.stage_seq })),
      risks: (risks.data || []).filter((x) => x.template_id === t.id).map((x) => ({ seq: x.seq, risk: x.risk, mitigation: x.mitigation, impact: x.impact })),
      cases_using: (cases.data || []).filter((c) => c.template_id === t.id).length,
    })),
  });
}

/**
 * Creates or replaces a process template with its stages, documents and risks. Cases already
 * opened keep their own copy of the stages, so editing a template never changes them.
 */
export async function saveLiaisonTemplate(
  input: { name: string; description?: string | null; liaison_type_id?: string | null; is_active?: boolean; stages: TemplateStageInput[]; documents: TemplateDocumentInput[]; risks: TemplateRiskInput[] },
  id?: string
): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, id ? "LIAISON_TEMPLATE_EDIT" : "LIAISON_TEMPLATE_CREATE")) return fail("Your role cannot change saved routes.");
  const name = (input.name || "").trim();
  if (!name) return fail("Add a template name.");
  // Stages left without a name are dropped, so positions used by "depends on" are renumbered to match.
  const named = (input.stages || []).map((st, i) => ({ ...st, name: (st.name || "").trim(), inputSeq: i + 1 })).filter((st) => st.name);
  const newSeq = new Map(named.map((st, i) => [st.inputSeq, i + 1]));
  const stages = named.map((st) => ({ ...st, depends_on_seqs: Array.from(new Set((st.depends_on_seqs || []).map((d) => newSeq.get(Number(d))).filter((d): d is number => !!d))).sort((a, b) => a - b) }));
  if (!stages.length) return fail("Add at least one stage.");
  for (const st of stages) if (!st.needs_approval) st.default_approver_id = null;
  const people = stages.some((st) => st.default_owner_id || st.default_approver_id) ? await liaisonPeople() : [];
  for (const [i, st] of stages.entries()) {
    if (st.depends_on_seqs.some((d) => d >= i + 1)) return fail(`Stage ${i + 1}: it can depend only on stages above it.`);
    if (st.default_owner_id && !people.some((p) => p.id === st.default_owner_id)) return fail(`Stage ${i + 1}: choose an owner who has access to Liaison.`);
    if (st.default_approver_id && !(people.some((p) => p.id === st.default_approver_id) && (await canLiaison(st.default_approver_id, "LIAISON_STAGE_APPROVE")))) {
      return fail(`Stage ${i + 1}: the approver's role cannot approve stages. Choose someone else, or give their role "Approve milestone stages".`);
    }
  }
  for (const [i, st] of stages.entries()) {
    const d = Number(st.default_days);
    if (!Number.isInteger(d) || d < 1 || d > 365) return fail(`Stage ${i + 1}: days must be a whole number from 1 to 365.`);
    if (st.start_offset_days !== null && st.start_offset_days !== undefined && String(st.start_offset_days) !== "") {
      const o = Number(st.start_offset_days);
      if (!Number.isInteger(o) || o < 0 || o > 3650) return fail(`Stage ${i + 1}: start day must be a whole number, 0 or more.`);
    }
  }
  const docs = (input.documents || []).map((d) => ({ ...d, name: (d.name || "").trim() })).filter((d) => d.name);
  for (const d of docs) if (d.stage_seq && (d.stage_seq < 1 || d.stage_seq > stages.length)) return fail(`Document "${d.name}" points to a stage that does not exist.`);
  const risks = (input.risks || []).map((r) => ({ ...r, risk: (r.risk || "").trim() })).filter((r) => r.risk);

  const head = { name, description: (input.description || "").trim() || null, liaison_type_id: input.liaison_type_id || null, is_active: input.is_active !== false, updated_at: new Date().toISOString() };
  let tplId = id;
  if (id) {
    const { data, error } = await supabaseAdmin.from("liaison_process_templates").update(head).eq("id", id).eq("is_deleted", false).select("id");
    if (error) return fail(error.message);
    if (!data?.length) return fail("This template was not found.");
  } else {
    const { data, error } = await supabaseAdmin.from("liaison_process_templates").insert(head).select("id").single();
    if (error) return fail(error.message);
    tplId = data.id;
  }
  const t = tplId as string;
  for (const table of ["liaison_template_stages", "liaison_template_documents", "liaison_template_risks"]) {
    const { error } = await supabaseAdmin.from(table).delete().eq("template_id", t);
    if (error) return fail(error.message);
  }
  const useLinks = stages.some((st) => st.default_owner_id || st.depends_on_seqs.length);
  // Sent only when a stage names an approver, so routes still save before its script has run.
  const useApprover = stages.some((st) => st.default_approver_id);
  const ins = await supabaseAdmin.from("liaison_template_stages").insert(
    stages.map((st, i) => ({
      template_id: t,
      seq: i + 1,
      name: st.name,
      responsible_party: (st.responsible_party || "").trim() || null,
      authority_id: st.authority_id || null,
      default_days: Number(st.default_days),
      start_offset_days: st.start_offset_days === null || st.start_offset_days === undefined || String(st.start_offset_days) === "" ? null : Number(st.start_offset_days),
      unscheduled: Boolean(st.unscheduled),
      is_milestone: Boolean(st.is_milestone),
      needs_approval: Boolean(st.needs_approval),
      // Only sent when used, so templates still save before the stage-owner script has run. When
      // sent, every row carries both keys: a bulk insert fills a missing key with null, not the default.
      ...(useLinks ? { default_owner_id: st.default_owner_id || null, depends_on_seqs: st.depends_on_seqs } : {}),
      ...(useApprover ? { default_approver_id: st.default_approver_id || null } : {}),
    }))
  );
  if (ins.error) return fail(ins.error.message);
  if (docs.length) {
    const r = await supabaseAdmin.from("liaison_template_documents").insert(docs.map((d, i) => ({ template_id: t, seq: i + 1, name: d.name, party: (d.party || "").trim() || null, stage_seq: d.stage_seq || null })));
    if (r.error) return fail(r.error.message);
  }
  if (risks.length) {
    const r = await supabaseAdmin.from("liaison_template_risks").insert(risks.map((x, i) => ({ template_id: t, seq: i + 1, risk: x.risk, mitigation: (x.mitigation || "").trim() || null, impact: (RISK_LEVELS as readonly string[]).includes(String(x.impact)) ? x.impact : "Medium" })));
    if (r.error) return fail(r.error.message);
  }
  await writeAudit(ctx, [{ entity_type: "template", entity_id: t, case_id: null, action: id ? "Template updated" : "Template added", field_label: name, new_display: `${stages.length} stages, ${docs.length} documents, ${risks.length} risks` }]);
  revalidatePath("/liaison/masters/templates");
  return ok({ id: t });
}

export async function archiveLiaisonTemplate(id: string): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: t } = await supabaseAdmin.from("liaison_process_templates").select("name, description").eq("id", id).maybeSingle();
  if (!t) return fail("This template was not found.");
  const isPack = isProjectPackDescription(t.description);
  if (!hasPerm(ctx, isPack ? "LIAISON_PACK_DELETE" : "LIAISON_TEMPLATE_DELETE")) return fail(isPack ? "Your role cannot archive Pre Defined Templates." : "Your role cannot archive saved routes.");
  const error = await markDeleted("liaison_process_templates", { id }, ctx, { is_active: false, updated_at: new Date().toISOString() });
  if (error) return fail(error.message);
  await writeAudit(ctx, [{ entity_type: "template", entity_id: id, case_id: null, action: "Template archived", field_label: t.name, new_display: "Archived" }]);
  revalidatePath("/liaison/masters/templates");
  return ok({ id });
}

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

export interface LiaisonReports {
  daily_activities: {
    id: string;
    project_id: string;
    case_id: string | null;
    case_no: string;
    case_title: string;
    case_status: string;
    case_start: string | null;
    case_end: string | null;
    original_end_date?: string | null;
    extended_end_date?: string | null;
    extended_days?: number;
    extension_count?: number;
    stage_id: string | null;
    stage_name: string;
    stage_status: string;
    project_name: string;
    task_id: string | null;
    log_date: string;
    session: "1st half" | "2nd half" | "Full day";
    mode: "Task-Based" | "General";
    category: string;
    status: string;
    user_name: string;
    note: string;
    h1_cat: string;
    h1_note: string;
    h2_cat: string;
    h2_note: string;
    fd_cat: string;
    fd_note: string;
    notes: string | null;
    first_half_log: string | null;
    second_half_log: string | null;
    due_date: string | null;
    can_edit: boolean;
  }[];
  stages: { case_id: string; case_no: string; case_title: string; project_name: string; seq: number; name: string; responsible_party: string | null; status: string; planned_start: string | null; planned_end: string | null; actual_end: string | null; delay_days: number | null; original_start_date: string | null; original_end_date: string | null; extended_start_date: string | null; extended_end_date: string | null; extended_days: number; extension_count: number; last_extended_at: string | null; last_extended_by_name: string | null }[];
  letters: { case_id: string; case_no: string; direction: string; ref_no: string | null; letter_date: string; subject: string; party: string | null; reply_due: string | null; status: string; days_overdue: number | null }[];
  payments: { case_id: string; case_no: string; case_title: string; planned: number; paid: number; gst: number; tds: number; refunded: number }[];
  followups: { case_id: string; case_no: string; held_on: string; kind: string; met_with: string | null; outcome: string; next_action: string | null; next_date: string | null }[];
  risks: { case_id: string; case_no: string; risk: string; impact: string; likelihood: string; status: string; mitigation: string | null }[];
  /** Every case this person can see, with its stages, for the Timeline tab. */
  timelines: CaseTimelineData[];
  calendar: TimelineCalendar;
  can_export: boolean;
  today: string;
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86400000);

export async function getLiaisonReports(): Promise<Result<LiaisonReports>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_REPORT_VIEW")) return fail("Your role cannot view the activity report.");
  const casesRes = await listLiaisonCases();
  if (!casesRes.success) return fail(casesRes.error);
  const cases = casesRes.data;
  const ids = cases.map((c) => c.id);
  const none = ["00000000-0000-0000-0000-000000000000"];
  const inIds = ids.length ? ids : none;
  const byId = new Map(cases.map((c) => [c.id, c]));
  const today = todayIST();
  const { data: allActiveProjects } = await supabaseAdmin
    .from("liaison_projects")
    .select("id, name")
    .eq("is_deleted", false);
  const scopedProjects = (allActiveProjects || []).filter((p) => inScope(ctx, String(p.id)));
  const projIds = Array.from(
    new Set([
      ...cases.map((c) => c.project_id).filter(Boolean),
      ...scopedProjects.map((p) => String(p.id)),
    ])
  );
  const inProjIds = projIds.length ? projIds : none;
  const [stages, letters, payments, followups, risks, dailyLogs, timelines, settings, scopedUsers] = await Promise.all([
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    allRows<any>((from, to) =>
      supabaseAdmin.from("liaison_case_stages").select("id, case_id, seq, name, responsible_party, owner_id, status, planned_start, planned_end, actual_end, original_start_date, original_end_date, extended_start_date, extended_end_date, extended_days, extension_count, last_extended_at, last_extended_by").in("case_id", inIds).order("case_id").order("seq").range(from, to)
    ),
    supabaseAdmin.from("liaison_letters").select("case_id, direction, ref_no, letter_date, subject, party, reply_due, status").eq("is_deleted", false).in("case_id", inIds).order("letter_date", { ascending: false }),
    supabaseAdmin.from("liaison_payments").select("case_id, amount, gst_rate, tds_rate, status").eq("is_deleted", false).in("case_id", inIds),
    supabaseAdmin.from("liaison_followups").select("case_id, held_on, kind, met_with, outcome, next_action, next_date").eq("is_deleted", false).in("case_id", inIds).order("held_on", { ascending: false }).limit(500),
    supabaseAdmin.from("liaison_case_risks").select("case_id, risk, impact, likelihood, status, mitigation").eq("is_deleted", false).in("case_id", inIds),
    supabaseAdmin
      .from("liaison_daily_work_logs")
      .select("id, log_date, user_id, created_by, project_id, case_id, stage_id, task_id, activity_title, activity_type, status, notes, first_half_log, second_half_log, due_date")
      .eq("is_deleted", false)
      .in("project_id", inProjIds)
      .order("log_date", { ascending: false })
      .limit(2000),
    loadTimelines(cases),
    readSettings(),
    getModuleScopedUsers("LIAISON", { includeSuperAdmins: true }),
  ]);
  const cn = (id: string) => byId.get(id)?.case_no || "—";
  const pay = new Map<string, LiaisonReports["payments"][number]>();
  for (const p of payments.data || []) {
    const c = byId.get(p.case_id);
    if (!c) continue;
    const row = pay.get(p.case_id) || { case_id: p.case_id, case_no: c.case_no, case_title: c.title, planned: 0, paid: 0, gst: 0, tds: 0, refunded: 0 };
    const amt = Number(p.amount || 0);
    if (p.status === "Planned") row.planned += amt;
    if (p.status === "Paid") {
      row.paid += amt;
      row.gst += (amt * Number(p.gst_rate || 0)) / 100;
      row.tds += (amt * Number(p.tds_rate || 0)) / 100;
    }
    if (p.status === "Refunded") row.refunded += amt;
    pay.set(p.case_id, row);
  }
  const stageExtIds = Array.from(
    new Set([
      ...(stages.data || []).flatMap((s: any) => [s?.last_extended_by, s?.owner_id]),
      ...(dailyLogs.data || []).map((l: any) => l?.user_id),
    ].filter(Boolean))
  );
  const stageExtMap = new Map<string, string>();
  if (stageExtIds.length > 0) {
    const { data: extUsers } = await supabaseAdmin.from("user_master").select("id, full_name").in("id", stageExtIds);
    (extUsers || []).forEach((u: any) => {
      if (u?.id && u?.full_name) stageExtMap.set(String(u.id), String(u.full_name));
    });
  }
  const projNameById = new Map<string, string>([
    ...scopedProjects.map((p) => [String(p.id), String(p.name)] as const),
    ...cases.map((c) => [c.project_id, c.project_name] as const),
  ]);
  const scopedUserMap = new Map(scopedUsers.map((u) => [String(u.id), String(u.full_name || "Officer")]));
  const stageById = new Map<
    string,
    {
      name: string;
      status: string;
      original_end_date?: string | null;
      extended_end_date?: string | null;
      extended_days?: number;
      extension_count?: number;
    }
  >();
  for (const s of stages.data || []) {
    if (s?.id) {
      stageById.set(String(s.id), {
        name: String(s.name || ""),
        status: String(s.status || "Not started"),
        original_end_date: s.original_end_date ? String(s.original_end_date) : null,
        extended_end_date: s.extended_end_date ? String(s.extended_end_date) : null,
        extended_days: Number(s.extended_days || 0),
        extension_count: Number(s.extension_count || 0),
      });
    }
  }
  const canEditDailyAny = hasPerm(ctx, "LIAISON_CASE_EDIT") || hasPerm(ctx, "LIAISON_MANAGE");
  const canEditDaily = hasPerm(ctx, "LIAISON_DAILY_TRACKER_EDIT");
  const daily_activities: LiaisonReports["daily_activities"] = (dailyLogs.data || []).map((l: any) => {
    const parsed = parseSessionNotes(
      l.notes,
      l.first_half_log,
      l.second_half_log,
      l.activity_type || undefined
    );
    const has1 = Boolean(parsed.h1Note);
    const has2 = Boolean(parsed.h2Note);
    const has3 = Boolean(parsed.fdNote);
    const session: "1st half" | "2nd half" | "Full day" =
      has3 || (has1 && has2) ? "Full day" : has2 ? "2nd half" : "1st half";
    const summaryParts = [
      parsed.h1Note ? formatSessionCell(parsed.h1Cat, parsed.h1Note) : "",
      parsed.h2Note ? formatSessionCell(parsed.h2Cat, parsed.h2Note) : "",
      parsed.fdNote ? formatSessionCell(parsed.fdCat, parsed.fdNote) : "",
    ].filter(Boolean);
    const note = summaryParts.join(" | ") || String(l.activity_title || "").trim();
    const cs = l.case_id ? byId.get(String(l.case_id)) : undefined;
    const sg = l.stage_id ? stageById.get(String(l.stage_id)) : undefined;
    const ownerId = l.user_id ? String(l.user_id) : "";
    const resolvedOwner =
      (ownerId && (scopedUserMap.get(ownerId) || stageExtMap.get(ownerId))) || "—";
    const isOwner = ownerId === ctx.userId || String(l.created_by || "") === ctx.userId;
    return {
      id: String(l.id),
      project_id: String(l.project_id),
      case_id: l.case_id ? String(l.case_id) : null,
      case_no: l.case_id ? cn(String(l.case_id)) : "—",
      case_title: cs?.title || "",
      case_status: cs?.status || (l.case_id ? String(l.status || "Open") : ""),
      case_start:
        (cs as { start_date?: string | null } | undefined)?.start_date ||
        cs?.original_start_date ||
        cs?.extended_start_date ||
        null,
      case_end: cs?.target_date || cs?.extended_end_date || null,
      original_end_date: sg?.original_end_date || cs?.original_end_date || null,
      extended_end_date: sg?.extended_end_date || cs?.extended_end_date || null,
      extended_days: Number(sg?.extended_days || cs?.extended_days || 0),
      extension_count: Number(sg?.extension_count || cs?.extension_count || 0),
      stage_id: l.stage_id ? String(l.stage_id) : null,
      stage_name: sg?.name || "",
      stage_status: sg?.status || (l.stage_id ? String(l.status || "Not started") : ""),
      project_name: projNameById.get(String(l.project_id)) || "—",
      task_id: l.task_id ? String(l.task_id) : null,
      log_date: String(l.log_date || today).slice(0, 10),
      session,
      mode: l.task_id ? "Task-Based" : "General",
      category: String(l.activity_type || "Other"),
      status: l.stage_id ? sg?.status || String(l.status || "Not started") : l.case_id ? cs?.status || String(l.status || "Open") : "—",
      user_name: resolvedOwner,
      note,
      h1_cat: parsed.h1Cat,
      h1_note: parsed.h1Note,
      h2_cat: parsed.h2Cat,
      h2_note: parsed.h2Note,
      fd_cat: parsed.fdCat,
      fd_note: parsed.fdNote,
      notes: l.notes ? String(l.notes) : null,
      first_half_log: l.first_half_log ? String(l.first_half_log) : null,
      second_half_log: l.second_half_log ? String(l.second_half_log) : null,
      due_date: l.due_date ? String(l.due_date) : null,
      can_edit: canEditDaily && (canEditDailyAny || isOwner),
    };
  });
  return ok({
    today,
    can_export: hasPerm(ctx, "LIAISON_EXPORT"),
    daily_activities,
    stages: stages.data.map((s) => {
      const c = byId.get(s.case_id);
      const end = s.actual_end || (s.status === "Done" || s.status === "Skipped" ? null : today);
      const delay = s.planned_end && end ? Math.max(0, dayDiff(end, s.planned_end)) : null;
      return {
        case_id: s.case_id,
        case_no: c?.case_no || "—",
        case_title: c?.title || "—",
        project_name: c?.project_name || "—",
        seq: s.seq,
        name: s.name,
        responsible_party: s.responsible_party || ((s as { owner_id?: string | null }).owner_id ? stageExtMap.get(String((s as { owner_id?: string | null }).owner_id)) || null : null),
        status: s.status,
        planned_start: s.planned_start,
        planned_end: s.planned_end,
        actual_end: s.actual_end,
        delay_days: delay,
        original_start_date: s.original_start_date || null,
        original_end_date: s.original_end_date || null,
        extended_start_date: s.extended_start_date || null,
        extended_end_date: s.extended_end_date || null,
        extended_days: Number(s.extended_days || 0),
        extension_count: Number(s.extension_count || 0),
        last_extended_at: s.last_extended_at || null,
        last_extended_by_name: s.last_extended_by ? (stageExtMap.get(String(s.last_extended_by)) || null) : null,
      };
    }),
    letters: (letters.data || []).map((l) => ({ ...l, case_no: cn(l.case_id), days_overdue: l.status === "Open" && l.reply_due && l.reply_due < today ? dayDiff(today, l.reply_due) : null })),
    payments: Array.from(pay.values()),
    followups: (followups.data || []).map((f) => ({ ...f, case_no: cn(f.case_id) })),
    risks: (risks.data || []).map((r) => ({ ...r, case_no: cn(r.case_id) })),
    timelines,
    calendar: calendarOf(settings),
  });
}

/* ------------------------------------------------------------------ */
/* Recycle bin: every removed or archived record in one place          */
/* ------------------------------------------------------------------ */


export interface BinRow {
  kind: BinKind;
  id: string;
  title: string;
  /** Where it belonged: project, case, or the master list. */
  context: string;
  case_id: string | null;
  deleted_at: string | null;
  deleted_by_name: string | null;
  reason: string | null;
}

export interface BinItem { kind: BinKind; id: string }
export interface BinOutcome { done: number; failed: { kind: BinKind; id: string; title: string; error: string }[] }

const BIN_REGISTER: Partial<Record<BinKind, RegisterKind>> = { letters: "letters", documents: "documents", payments: "payments", followups: "followups", risks: "risks" };

/** Who may see and restore which kinds. Permanent delete additionally needs LIAISON_PURGE. */
function binKindsFor(ctx: LiaisonContext): BinKind[] {
  const kinds: BinKind[] = [];
  if (hasPerm(ctx, "LIAISON_CASE_DELETE") || hasPerm(ctx, "LIAISON_DELETE")) kinds.push("cases");
  if (LIAISON_TASKS_ENABLED && (hasPerm(ctx, "LIAISON_TASK_DELETE") || hasPerm(ctx, "LIAISON_DELETE"))) kinds.push("tasks");
  if (hasPerm(ctx, "LIAISON_LETTER_DELETE") || hasPerm(ctx, "LIAISON_DELETE")) kinds.push("letters");
  if (hasPerm(ctx, "LIAISON_DOC_DELETE") || hasPerm(ctx, "LIAISON_DELETE")) kinds.push("documents", "files");
  if (hasPerm(ctx, "LIAISON_PAYMENT_DELETE") || hasPerm(ctx, "LIAISON_DELETE")) kinds.push("payments");
  if (hasPerm(ctx, "LIAISON_FOLLOWUP_DELETE") || hasPerm(ctx, "LIAISON_DELETE")) kinds.push("followups");
  if (hasPerm(ctx, "LIAISON_RISK_DELETE") || hasPerm(ctx, "LIAISON_DELETE")) kinds.push("risks");
  if (hasPerm(ctx, "LIAISON_TEMPLATE_DELETE") || (hasPerm(ctx, "LIAISON_DELETE") && hasPerm(ctx, "LIAISON_MASTERS"))) kinds.push("templates");
  if (hasPerm(ctx, "LIAISON_MASTERS_DELETE") || (hasPerm(ctx, "LIAISON_DELETE") && hasPerm(ctx, "LIAISON_MASTERS"))) {
    kinds.push("projects", "sub_projects", "authorities", "contacts", "types");
  }
  return kinds;
}

function binTitle(kind: BinKind, r: Record<string, unknown>): string {
  const t = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  switch (kind) {
    case "cases": return `${t(r.case_no)} ${t(r.title)}`.trim();
    case "tasks": return `T-${t(r.task_no)} ${t(r.title)}`;
    case "letters": return `${t(r.direction)} letter${r.ref_no ? ` ${t(r.ref_no)}` : ""}: ${t(r.subject)}`;
    case "documents": return t(r.name);
    case "payments": return `${t(r.purpose)} ₹${Number(r.amount || 0).toLocaleString("en-IN")}`;
    case "followups": return `${t(r.kind) || "Visit"} on ${r.held_on ? formatTenantDate(t(r.held_on)) : "—"}: ${t(r.outcome).slice(0, 100)}`;
    case "risks": return t(r.risk).slice(0, 140);
    case "files": return t(r.file_name);
    case "projects": return `${t(r.code)} ${t(r.name)}`.trim();
    default: return t(r.name);
  }
}

const BIN_TABLE: Record<BinKind, string> = {
  cases: "liaison_cases",
  tasks: "liaison_tasks",
  letters: "liaison_letters",
  documents: "liaison_case_documents",
  payments: "liaison_payments",
  followups: "liaison_followups",
  risks: "liaison_case_risks",
  files: "liaison_files",
  templates: "liaison_process_templates",
  projects: "liaison_projects",
  sub_projects: "liaison_sub_projects",
  authorities: "liaison_authorities",
  contacts: "liaison_authority_contacts",
  types: "liaison_types",
};


/** Everything removed or archived that this person may bring back, newest first. */
export async function listRecycleBin(): Promise<Result<{ rows: BinRow[]; can_purge: boolean; kinds: BinKind[] }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DELETE")) return fail("Your role cannot open the recycle bin.");
  const kinds = binKindsFor(ctx);
  if (!kinds.length) return fail("Your role cannot see removed records.");

  const rows: BinRow[] = [];
  const userIds = new Set<string>();
  const caseIds = new Set<string>();
  const raw: { kind: BinKind; r: Record<string, unknown> }[] = [];

  await Promise.all(
    kinds.map(async (kind) => {
      const { data, error } = await supabaseAdmin.from(BIN_TABLE[kind]).select("*").eq("is_deleted", true).limit(1000);
      if (error) return; // a table from a script that has not run yet: nothing to show for it
      for (const r of (data || []) as Record<string, unknown>[]) raw.push({ kind, r });
    })
  );

  for (const { r } of raw) {
    if (r.deleted_by) userIds.add(String(r.deleted_by));
    if (r.case_id) caseIds.add(String(r.case_id));
  }
  const [users, cases, projects] = await Promise.all([
    userIds.size ? supabaseAdmin.from("user_master").select("id, full_name").in("id", Array.from(userIds)) : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
    caseIds.size ? supabaseAdmin.from("liaison_cases").select("id, case_no, project_id").in("id", Array.from(caseIds)) : Promise.resolve({ data: [] as { id: string; case_no: string; project_id: string }[] }),
    supabaseAdmin.from("liaison_projects").select("id, name"),
  ]);
  const userName = new Map((users.data || []).map((u) => [String(u.id), String(u.full_name)]));
  const caseOf = new Map((cases.data || []).map((c) => [String(c.id), c as { id: string; case_no: string; project_id: string }]));
  const projectName = new Map((projects.data || []).map((p) => [String(p.id), String(p.name)]));

  for (const { kind, r } of raw) {
    const kase = r.case_id ? caseOf.get(String(r.case_id)) : undefined;
    const projectId = (r.project_id as string) || kase?.project_id || null;
    // Project-scoped people only see what belongs to their projects. Authorities, contacts, types and templates are shared lists.
    if (kind === "cases" || kind === "tasks" || kind === "files" || BIN_REGISTER[kind]) {
      if (!inScope(ctx, projectId)) continue;
    } else if (ctx.projectIds !== null && kind === "projects" && !inScope(ctx, String(r.id))) continue;
    else if (ctx.projectIds !== null && kind === "sub_projects" && !inScope(ctx, String(r.project_id))) continue;
    const context =
      kind === "cases" ? projectName.get(String(r.project_id)) || "—"
      : kind === "tasks" ? `${projectName.get(String(r.project_id)) || "—"}${kase ? ` · ${kase.case_no}` : ""}`
      : kase ? `${kase.case_no} · ${projectName.get(kase.project_id) || "—"}`
      : kind === "sub_projects" ? projectName.get(String(r.project_id)) || "—"
      : "Masters";
    rows.push({
      kind,
      id: String(r.id),
      title: binTitle(kind, r),
      context,
      case_id: kind === "cases" ? String(r.id) : (r.case_id as string) || null,
      deleted_at: (r.deleted_at as string) || (r.updated_at as string) || null,
      deleted_by_name: r.deleted_by ? userName.get(String(r.deleted_by)) || null : null,
      reason: (r.delete_reason as string) || null,
    });
  }
  rows.sort((a, b) => String(b.deleted_at || "").localeCompare(String(a.deleted_at || "")));
  return ok({ rows, can_purge: hasPerm(ctx, "LIAISON_PURGE"), kinds });
}

async function loadBinRow(ctx: LiaisonContext, item: BinItem): Promise<Record<string, unknown> | string> {
  if (!binKindsFor(ctx).includes(item.kind)) return "Your role cannot handle this kind of record.";
  const { data } = await supabaseAdmin.from(BIN_TABLE[item.kind]).select("*").eq("id", item.id).eq("is_deleted", true).maybeSingle();
  if (!data) return "It is no longer in the recycle bin.";
  const r = data as Record<string, unknown>;
  if ((item.kind === "cases" || item.kind === "tasks") && !inScope(ctx, r.project_id as string)) return "It is in a project you cannot see.";
  if (r.case_id && !(await caseInScope(ctx, String(r.case_id)))) return "It is in a project you cannot see.";
  return r;
}

/** Brings records back. Each one is checked on its own; the rest still go through if one fails. */
export async function restoreRecycleItems(items: BinItem[]): Promise<Result<BinOutcome>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_DELETE")) return fail("Your role cannot restore records.");
  if (!items.length) return fail("Choose at least one record.");
  if (items.length > 200) return fail("Restore up to 200 records at a time.");
  const out: BinOutcome = { done: 0, failed: [] };
  // Always restore parents first → children last so restoring "All" succeeds in one click.
  const RESTORE_ORDER: BinKind[] = [
    "projects",
    "sub_projects",
    "types",
    "authorities",
    "contacts",
    "templates",
    "cases",
    "tasks",
    "risks",
    "documents",
    "letters",
    "payments",
    "followups",
    "files",
  ];
  const restoreRank = (k: BinKind) => {
    const idx = RESTORE_ORDER.indexOf(k);
    return idx === -1 ? RESTORE_ORDER.length : idx;
  };
  const sortedItems = [...items].sort((a, b) => restoreRank(a.kind) - restoreRank(b.kind));

  for (const item of sortedItems) {
    const r = await loadBinRow(ctx, item);
    if (typeof r === "string") { out.failed.push({ ...item, title: item.id, error: r }); continue; }
    const title = binTitle(item.kind, r);
    let error: string | null = null;
    if (item.kind === "tasks") {
      const res = await restoreLiaisonTask(item.id);
      if (!res.success) error = res.error;
    } else {
      if (item.kind === "files") {
        const reg = REGISTER[r.entity_type as RegisterKind];
        const { data: parent } = reg ? await supabaseAdmin.from(reg.table).select("id").eq("id", String(r.entity_id)).eq("is_deleted", false).maybeSingle() : { data: null };
        if (!parent) error = `Restore its ${r.entity_type === "letters" ? "letter" : "document"} first.`;
      }
      if (item.kind === "sub_projects" || item.kind === "contacts") {
        const parentTable = item.kind === "sub_projects" ? "liaison_projects" : "liaison_authorities";
        const parentId = String(item.kind === "sub_projects" ? r.project_id : r.authority_id);
        const { data: parent } = await supabaseAdmin.from(parentTable).select("id").eq("id", parentId).eq("is_deleted", false).maybeSingle();
        if (!parent) error = `Restore its ${item.kind === "sub_projects" ? "project" : "authority"} first.`;
      }
      if (!error) {
        const patch: Record<string, unknown> = { is_deleted: false };
        if (item.kind === "templates") patch.is_active = true;
        if (item.kind === "cases") patch.delete_reason = null;
        let res = await supabaseAdmin.from(BIN_TABLE[item.kind]).update({ ...patch, deleted_at: null, deleted_by: null }).eq("id", item.id);
        if (res.error && /deleted_(at|by)|delete_reason/.test(res.error.message)) {
          delete patch.delete_reason;
          res = await supabaseAdmin.from(BIN_TABLE[item.kind]).update(patch).eq("id", item.id);
        }
        if (res.error) error = res.error.code === "23505" ? "Another active record already uses this name or code. Rename one of them first." : res.error.message;
      }
      if (!error) {
        const auditCaseId = item.kind === "cases" ? item.id : (r.case_id as string) || null;
        await writeAudit(ctx, [{ entity_type: item.kind === "cases" ? "case" : BIN_REGISTER[item.kind] || item.kind, entity_id: item.id, case_id: auditCaseId, action: "Restored", field_label: BIN_LABEL[item.kind], old_display: "Removed", new_display: title }]);
      }
    }
    if (error) out.failed.push({ ...item, title, error });
    else out.done++;
  }
  revalidatePath("/liaison", "layout");
  return ok(out);
}

/**
 * Deletes records for good. Only for people with Manage and Delete. The audit trail is kept: a
 * "Permanently deleted" line is written first, and earlier audit lines stay.
 */
export async function purgeRecycleItems(items: BinItem[], reason: string): Promise<Result<BinOutcome>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_PURGE")) return fail("Only a user with permanent purge permission can delete records permanently.");
  const why = (reason || "").trim();
  if (!why) return fail("Give a reason for deleting permanently.");
  if (!items.length) return fail("Choose at least one record.");
  if (items.length > 200) return fail("Delete up to 200 records at a time.");
  const out: BinOutcome = { done: 0, failed: [] };
  const linked = "It is still linked to other records, so it stays in the recycle bin.";

  // Always purge in dependency order (children first → Milestones → Saved routes → Masters → Sub-projects → Projects last)
  // so selecting "All" in Recycle Bin succeeds in one click without false FK/dependency errors.
  const PURGE_ORDER: BinKind[] = [
    "files",
    "followups",
    "payments",
    "letters",
    "documents",
    "risks",
    "tasks",
    "cases",
    "templates",
    "contacts",
    "authorities",
    "types",
    "sub_projects",
    "projects",
  ];
  const purgeRank = (k: BinKind) => {
    const idx = PURGE_ORDER.indexOf(k);
    return idx === -1 ? PURGE_ORDER.length : idx;
  };
  const sortedItems = [...items].sort((a, b) => purgeRank(a.kind) - purgeRank(b.kind));

  for (const item of sortedItems) {
    const r = await loadBinRow(ctx, item);
    if (typeof r === "string") { out.failed.push({ ...item, title: item.id, error: r }); continue; }
    const title = binTitle(item.kind, r);
    let error: string | null = null;

    if (item.kind === "tasks") {
      // The recycle-bin script makes comments go with the task, unlinks dependants and visits, and lets the
      // task's audit lines outlive it. Before that script has run, the delete is refused and nothing changes.
      const { error: e } = await supabaseAdmin.from("liaison_tasks").delete().eq("id", item.id);
      if (e) error = e.code === "23503" ? "Run the latest Liaison database script first, so the task's audit log can outlive it." : e.message;
      else await writeTaskAudit(ctx, item.id, Number(r.task_no) || null, [{ action: "Permanently deleted", field_label: "Task", old_display: String(r.title), new_display: "Permanently deleted", reason: why }]);
    } else if (item.kind === "cases") {
      // Block only if ACTIVE (non-deleted) records are still linked. Already soft-deleted child rows
      // (including hidden payments/versions/daily logs) are cleaned up automatically so bulk purge
      // from the Recycle Bin "All" tab succeeds cleanly in one click.
      const softTables = [
        "liaison_tasks",
        "liaison_letters",
        "liaison_case_documents",
        "liaison_payments",
        "liaison_followups",
        "liaison_case_risks",
        "liaison_files",
      ];
      for (const tbl of softTables) {
        const { count: activeCount } = await supabaseAdmin
          .from(tbl)
          .select("id", { count: "exact", head: true })
          .eq("case_id", item.id)
          .eq("is_deleted", false);
        if ((activeCount || 0) > 0) {
          error = "Restore or remove its active tasks, files, or registers first.";
          break;
        }
      }
      if (!error) {
        // Unlink child sub-milestones pointing to this milestone and clean soft-deleted children
        await supabaseAdmin.from("liaison_cases").update({ parent_case_id: null }).eq("parent_case_id", item.id);
        await supabaseAdmin.from("liaison_daily_work_logs").delete().eq("case_id", item.id).eq("is_deleted", true);
        await supabaseAdmin.from("liaison_daily_work_logs").update({ case_id: null }).eq("case_id", item.id);
        await supabaseAdmin.from("liaison_milestone_versions").delete().eq("case_id", item.id);
        const { data: caseFiles } = await supabaseAdmin
          .from("liaison_files")
          .select("id, storage_path")
          .eq("case_id", item.id)
          .eq("is_deleted", true);
        const filePaths = (caseFiles || []).map((f) => String(f.storage_path || "")).filter(Boolean);
        if (filePaths.length) await supabaseAdmin.storage.from(LIAISON_BUCKET).remove(filePaths).catch(() => undefined);
        for (const tbl of softTables) {
          await supabaseAdmin.from(tbl).delete().eq("case_id", item.id).eq("is_deleted", true);
        }
      }
    } else if (item.kind === "projects") {
      // Block only if ACTIVE (non-deleted) records still belong to this project.
      // Hidden soft-deleted children (daily work logs, sub-projects, tasks, milestones)
      // are cleaned up automatically so permanent delete succeeds cleanly.
      const projTables = ["liaison_cases", "liaison_tasks", "liaison_daily_work_logs", "liaison_sub_projects"];
      for (const tbl of projTables) {
        const { count: activeCount } = await supabaseAdmin
          .from(tbl)
          .select("id", { count: "exact", head: true })
          .eq("project_id", item.id)
          .eq("is_deleted", false);
        if ((activeCount || 0) > 0) {
          error = "Restore or remove its active milestones, daily logs, or sub-projects first.";
          break;
        }
      }
      if (!error) {
        await supabaseAdmin.from("liaison_approval_requests").delete().eq("project_id", item.id);
        await supabaseAdmin.from("liaison_daily_work_logs").delete().eq("project_id", item.id).eq("is_deleted", true);
        await supabaseAdmin.from("liaison_tasks").delete().eq("project_id", item.id).eq("is_deleted", true);
        await supabaseAdmin.from("liaison_cases").update({ parent_case_id: null }).eq("project_id", item.id);
        await supabaseAdmin.from("liaison_cases").delete().eq("project_id", item.id).eq("is_deleted", true);
        await supabaseAdmin.from("liaison_sub_projects").delete().eq("project_id", item.id).eq("is_deleted", true);
      }
    } else if (item.kind === "templates") {
      const { count } = await supabaseAdmin.from("liaison_cases").select("id", { count: "exact", head: true }).eq("template_id", item.id);
      if ((count || 0) > 0) error = `${count} ${count === 1 ? "case was" : "cases were"} opened from it, so it stays archived.`;
    } else {
      if (item.kind === "letters" || item.kind === "documents") {
        // Its files go with it: stored copies first, then their rows.
        const { data: files } = await supabaseAdmin.from("liaison_files").select("id, storage_path").eq("entity_type", item.kind).eq("entity_id", item.id);
        const paths = (files || []).map((f) => String(f.storage_path)).filter(Boolean);
        if (paths.length) await supabaseAdmin.storage.from(LIAISON_BUCKET).remove(paths);
        if (files?.length) await supabaseAdmin.from("liaison_files").delete().in("id", files.map((f) => f.id));
      }
      if (item.kind === "files" && r.storage_path) await supabaseAdmin.storage.from(LIAISON_BUCKET).remove([String(r.storage_path)]);
    }

    if (!error && item.kind !== "tasks") {
      const { error: e } = await supabaseAdmin.from(BIN_TABLE[item.kind]).delete().eq("id", item.id);
      if (e) error = e.code === "23503" ? linked : e.message;
    }
    if (!error && item.kind !== "tasks") {
      await writeAudit(ctx, [{ entity_type: BIN_REGISTER[item.kind] || item.kind, entity_id: item.id, case_id: (r.case_id as string) || null, action: "Permanently deleted", field_label: BIN_LABEL[item.kind], old_display: title, new_display: "Permanently deleted", reason: why }]);
    }
    if (error) out.failed.push({ ...item, title, error });
    else out.done++;
  }
  revalidatePath("/liaison", "layout");
  return ok(out);
}

async function logLiaisonActivityEvent(
  moduleType: string,
  recordId: string,
  oldValue: Record<string, unknown>,
  newValue: Record<string, unknown>,
  performedBy: string,
  performedAt: string
) {
  try {
    await supabaseAdmin.from("activity_events").insert([{
      module_type: moduleType,
      record_id: recordId,
      event_type: "DATE_EXTENDED",
      old_value: oldValue,
      new_value: newValue,
      performed_by: performedBy,
      performed_at: performedAt,
    }]);
  } catch (err) {
    console.error("[liaison] Non-fatal activity_events DATE_EXTENDED error:", err);
  }
}

export async function extendLiaisonTaskDueDate(
  id: string,
  extendedEndDate: string,
  reason?: string
): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: current, error: readErr } = await supabaseAdmin.from("liaison_tasks").select("*").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (readErr) return fail(readErr.message);
  if (!current || !inScope(ctx, current.project_id)) return fail("This task was not found, or it is in a project you cannot see.");
  if (!mayEditTask(ctx, current as LiaisonTask)) return fail("You can only extend tasks you own, co-own or created.");
  if (current.status === "Done") return fail("Cannot extend due date on a finished task.");

  const computed = computeDateExtensionPayload({
    todayStr: todayIST(),
    newExtendedEndDate: extendedEndDate,
    currentStartDate: current.start_date,
    currentEndDate: current.due_date,
    existingOriginalStart: current.original_start_date,
    existingOriginalEnd: current.original_end_date,
    existingExtensionCount: current.extension_count,
  });
  if ("error" in computed && computed.error) return fail(computed.error);
  const ext = computed as Exclude<typeof computed, { error: string }>;

  const nowIso = new Date().toISOString();
  const cleanReason = (reason || "").trim() || null;
  const { error } = await supabaseAdmin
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
    .eq("id", id);
  if (error) return fail(error.message);

  const prevDisp = formatTenantDate(current.due_date || ext.original_end_date);
  const newDisp = `${formatTenantDate(ext.extended_end_date)} (+${ext.extended_days}d vs original ${formatTenantDate(ext.original_end_date)})`;
  await writeTaskAudit(ctx, id, current.task_no, [{
    action: "Due date extended",
    field_name: "due_date",
    field_label: "Due date",
    old_display: prevDisp,
    new_display: newDisp,
    reason: cleanReason,
    details: {
      original_start_date: ext.original_start_date,
      original_end_date: ext.original_end_date,
      extended_start_date: ext.extended_start_date,
      extended_end_date: ext.extended_end_date,
      extended_days: ext.extended_days,
      added_days: ext.added_days,
      extension_count: ext.extension_count,
    },
  }]);
  await logLiaisonActivityEvent(
    "LIAISON_TASK",
    id,
    { previous_due_date: current.due_date, original_start_date: ext.original_start_date, original_end_date: ext.original_end_date },
    { extended_start_date: ext.extended_start_date, extended_end_date: ext.extended_end_date, extended_days: ext.extended_days, added_days: ext.added_days, extension_count: ext.extension_count, remark: cleanReason },
    ctx.userId,
    nowIso
  );

  revalidatePath("/liaison/tasks");
  revalidatePath(`/liaison/tasks/${id}`);
  revalidatePath("/liaison");
  revalidatePath("/liaison/reports");
  if (current.case_id) revalidatePath(`/liaison/cases/${current.case_id}`);
  return ok({ id });
}

export async function extendLiaisonCaseTargetDate(
  id: string,
  extendedEndDate: string,
  reason?: string
): Promise<Result<{ id: string; auto_approved?: boolean; approval_tier?: string; message?: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: c } = await supabaseAdmin.from("liaison_cases").select("*").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!c || !inScope(ctx, c.project_id)) return fail("This milestone was not found.");
  if (!(await canLiaison(ctx.userId, "LIAISON_CASE_EDIT", { project_id: c.project_id }))) return fail("Your role cannot edit milestones.");
  if (isClosedCaseStatus(c.status)) return fail("Cannot extend target date on a closed or dropped milestone.");

  const computed = computeDateExtensionPayload({
    todayStr: todayIST(),
    newExtendedEndDate: extendedEndDate,
    currentStartDate: c.start_date,
    currentEndDate: c.target_date,
    existingOriginalStart: c.original_start_date,
    existingOriginalEnd: c.original_end_date,
    existingExtensionCount: c.extension_count,
  });
  if ("error" in computed && computed.error) return fail(computed.error);
  const ext = computed as Exclude<typeof computed, { error: string }>;

  const nowIso = new Date().toISOString();
  const cleanReason = (reason || "").trim() || null;

  // Enforce existing Settings → extension_policy approval tiers (Self / L1 Manager / L2 Management)
  const extPolicy = await getLiaisonExtensionPolicyInfo(c.project_id);
  const gov = resolveLiaisonExtensionGovernance(ext.extended_days, extPolicy.settings, extPolicy.hasCustomWorkflow);
  if (gov.requiresWorkflow) {
    const tierLabel = gov.tier === "MANAGEMENT" ? "L2 · Management" : "L1 · Liaison manager";
    const { resolveWorkflowAndSteps, resolveApproverUserId } = await import("@/lib/actions/liaison-daily");
    const { workflowId, steps } = await resolveWorkflowAndSteps("DUE_DATE_EXTENSION", c.project_id, {
      deltaDays: ext.extended_days,
      settings: extPolicy.settings,
    });
    const firstApprover = steps[0]
      ? await resolveApproverUserId(steps[0].approver_type, steps[0].specific_user_id, c.project_id, ctx.userId)
      : null;

    const { data: reqRow, error: reqErr } = await supabaseAdmin
      .from("liaison_approval_requests")
      .insert({
        workflow_id: workflowId,
        project_id: c.project_id,
        case_id: id,
        request_type: "DUE_DATE_EXTENSION",
        status: "Pending",
        current_step_seq: 1,
        total_steps: Math.max(1, steps.length),
        current_approver_id: firstApprover,
        requester_id: ctx.userId,
        title: `${c.case_no} · ${c.title}`,
        reason: cleanReason || `Milestone ${c.case_no} target date extension (+${ext.extended_days}d)`,
        payload_json: {
          kind: "CASE_TARGET_EXTENSION",
          case_id: id,
          case_no: c.case_no,
          case_title: c.title,
          original_end_date: ext.original_end_date,
          current_due_date: c.target_date,
          requested_due_date: ext.extended_end_date,
          extended_end_date: ext.extended_end_date,
          extended_days: ext.extended_days,
          add_days: ext.added_days,
          delta_days: ext.extended_days,
          tier: gov.tier,
          tier_label: tierLabel,
        },
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select("id, request_no")
      .single();
    if (reqErr || !reqRow) return fail(reqErr?.message || "Could not submit extension approval request.");

    if (steps.length) {
      const stepLogs = await Promise.all(
        steps.map(async (st, i) => ({
          request_id: reqRow.id,
          step_seq: st.seq,
          step_label: st.step_label,
          approver_type: st.approver_type,
          approver_id:
            i === 0
              ? firstApprover
              : await resolveApproverUserId(st.approver_type, st.specific_user_id, c.project_id, ctx.userId),
          decision: i === 0 ? "Pending" : "Waiting",
        }))
      );
      await supabaseAdmin.from("liaison_approval_step_logs").insert(stepLogs);
    }

    if (firstApprover) {
      await notifyLiaison(
        [firstApprover],
        ctx.userId,
        `Extension approval: ${c.case_no}`,
        `${ctx.name} requested +${ext.extended_days}d on "${c.title}" (${formatTenantDate(ext.extended_end_date)}). Review in Approvals.`,
        `/liaison/approvals?filter=DUE_DATE_EXTENSION`,
        "LIAISON_EXTENSION_REQUESTED"
      );
    }

    revalidatePath("/liaison/approvals");
    revalidatePath(`/liaison/cases/${id}`);
    revalidatePath(`/liaison/milestones/${id}/edit`);
    return ok({
      id,
      auto_approved: false,
      approval_tier: gov.tier,
      message: `Extension (+${ext.extended_days}d) submitted for ${tierLabel} approval.`,
    });
  }

  const nextVer = Number((c as Record<string, unknown>).current_version_no || 1) + 1;
  const { error } = await supabaseAdmin
    .from("liaison_cases")
    .update({
      target_date: ext.extended_end_date,
      original_start_date: ext.original_start_date,
      original_end_date: ext.original_end_date,
      extended_start_date: ext.extended_start_date,
      extended_end_date: ext.extended_end_date,
      extended_days: ext.extended_days,
      extension_count: ext.extension_count,
      last_extended_at: nowIso,
      last_extended_by: ctx.userId,
      updated_at: nowIso,
    })
    .eq("id", id);
  if (error) return fail(error.message);
  await snapshotMilestoneVersion({
    caseId: id,
    versionNo: nextVer,
    reason: cleanReason || `Self-approved target date extension (+${ext.added_days}d)`,
    requestedDays: ext.added_days,
    approvedDays: ext.added_days,
    approvedBy: ctx.userId,
    approvedByName: ctx.name,
  });

  await writeAudit(ctx, [{
    entity_type: "case",
    entity_id: id,
    case_id: id,
    action: "Target date extended",
    field_label: "Target date",
    old_display: formatTenantDate(c.target_date || ext.original_end_date),
    new_display: `${formatTenantDate(ext.extended_end_date)} (+${ext.extended_days}d vs original ${formatTenantDate(ext.original_end_date)})`,
    reason: cleanReason,
  }]);
  await logLiaisonActivityEvent(
    "LIAISON_CASE",
    id,
    { previous_target_date: c.target_date, original_start_date: ext.original_start_date, original_end_date: ext.original_end_date },
    { extended_start_date: ext.extended_start_date, extended_end_date: ext.extended_end_date, extended_days: ext.extended_days, added_days: ext.added_days, extension_count: ext.extension_count, remark: cleanReason },
    ctx.userId,
    nowIso
  );

  revalidatePath("/liaison/cases");
  revalidatePath("/liaison/milestones");
  revalidatePath(`/liaison/cases/${id}`);
  revalidatePath("/liaison/reports");
  return ok({ id });
}

export async function extendLiaisonStagePlanEnd(
  stageId: string,
  extendedEndDate: string,
  reason?: string
): Promise<Result<{ id: string; auto_approved?: boolean; approval_tier?: string; message?: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: s } = await supabaseAdmin.from("liaison_case_stages").select("*").eq("id", stageId).maybeSingle();
  if (!s) return fail("This stage was not found.");
  const c = await stageCaseContext(ctx, s.case_id, "LIAISON_CASE_EDIT");
  if (typeof c === "string") return fail(c);
  if (s.status === "Done" || s.status === "Skipped") return fail("Cannot extend plan end on a completed or skipped stage.");

  const computed = computeDateExtensionPayload({
    todayStr: todayIST(),
    newExtendedEndDate: extendedEndDate,
    currentStartDate: s.planned_start,
    currentEndDate: s.planned_end,
    existingOriginalStart: s.original_start_date,
    existingOriginalEnd: s.original_end_date,
    existingExtensionCount: s.extension_count,
  });
  if ("error" in computed && computed.error) return fail(computed.error);
  const ext = computed as Exclude<typeof computed, { error: string }>;

  const nowIso = new Date().toISOString();
  const cleanReason = (reason || "").trim() || null;

  // Enforce existing Settings → extension_policy approval tiers (Self / L1 Manager / L2 Management)
  const extPolicy = await getLiaisonExtensionPolicyInfo(c.project_id);
  const gov = resolveLiaisonExtensionGovernance(ext.extended_days, extPolicy.settings, extPolicy.hasCustomWorkflow);
  if (gov.requiresWorkflow) {
    const tierLabel = gov.tier === "MANAGEMENT" ? "L2 · Management" : "L1 · Liaison manager";
    const { resolveWorkflowAndSteps, resolveApproverUserId } = await import("@/lib/actions/liaison-daily");
    const { workflowId, steps } = await resolveWorkflowAndSteps("DUE_DATE_EXTENSION", c.project_id, {
      deltaDays: ext.extended_days,
      settings: extPolicy.settings,
    });
    const firstApprover = steps[0]
      ? await resolveApproverUserId(steps[0].approver_type, steps[0].specific_user_id, c.project_id, ctx.userId)
      : null;

    const { data: reqRow, error: reqErr } = await supabaseAdmin
      .from("liaison_approval_requests")
      .insert({
        workflow_id: workflowId,
        project_id: c.project_id,
        case_id: s.case_id,
        stage_id: stageId,
        request_type: "DUE_DATE_EXTENSION",
        status: "Pending",
        current_step_seq: 1,
        total_steps: Math.max(1, steps.length),
        current_approver_id: firstApprover,
        requester_id: ctx.userId,
        title: `Stage ${s.seq} · ${s.name}`,
        reason: cleanReason || `Stage ${s.seq} (${s.name}) plan end extension (+${ext.extended_days}d)`,
        payload_json: {
          kind: "STAGE_BOUNDARY_EXTENSION",
          case_id: s.case_id,
          stage_id: stageId,
          stage_seq: s.seq,
          stage_name: s.name,
          original_end_date: ext.original_end_date,
          current_due_date: s.planned_end,
          requested_due_date: ext.extended_end_date,
          requested_start: s.planned_start,
          requested_end: ext.extended_end_date,
          extended_days: ext.extended_days,
          add_days: ext.added_days,
          delta_days: ext.extended_days,
          tier: gov.tier,
          tier_label: tierLabel,
        },
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select("id, request_no")
      .single();
    if (reqErr || !reqRow) return fail(reqErr?.message || "Could not submit stage extension approval request.");

    if (steps.length) {
      const stepLogs = await Promise.all(
        steps.map(async (st, i) => ({
          request_id: reqRow.id,
          step_seq: st.seq,
          step_label: st.step_label,
          approver_type: st.approver_type,
          approver_id:
            i === 0
              ? firstApprover
              : await resolveApproverUserId(st.approver_type, st.specific_user_id, c.project_id, ctx.userId),
          decision: i === 0 ? "Pending" : "Waiting",
        }))
      );
      await supabaseAdmin.from("liaison_approval_step_logs").insert(stepLogs);
    }

    if (firstApprover) {
      await notifyLiaison(
        [firstApprover],
        ctx.userId,
        `Stage extension approval: Stage ${s.seq}`,
        `${ctx.name} requested +${ext.extended_days}d on Stage ${s.seq} "${s.name}" (${formatTenantDate(ext.extended_end_date)}). Review in Approvals.`,
        `/liaison/approvals?filter=DUE_DATE_EXTENSION`,
        "LIAISON_EXTENSION_REQUESTED"
      );
    }

    revalidatePath("/liaison/approvals");
    revalidatePath(`/liaison/cases/${s.case_id}`);
    revalidatePath(`/liaison/milestones/${s.case_id}/edit`);
    return ok({
      id: stageId,
      auto_approved: false,
      approval_tier: gov.tier,
      message: `Extension (+${ext.extended_days}d) submitted for ${tierLabel} approval.`,
    });
  }

  const { error } = await supabaseAdmin
    .from("liaison_case_stages")
    .update({
      planned_end: ext.extended_end_date,
      original_start_date: ext.original_start_date,
      original_end_date: ext.original_end_date,
      extended_start_date: ext.extended_start_date,
      extended_end_date: ext.extended_end_date,
      extended_days: ext.extended_days,
      extension_count: ext.extension_count,
      last_extended_at: nowIso,
      last_extended_by: ctx.userId,
      updated_at: nowIso,
    })
    .eq("id", stageId);
  if (error) return fail(error.message);

  await syncCaseTarget(s.case_id);
  await writeAudit(ctx, [{
    entity_type: "stage",
    entity_id: stageId,
    case_id: s.case_id,
    action: "Plan end extended",
    field_label: `Stage ${s.seq} · Planned end`,
    old_display: formatTenantDate(s.planned_end || ext.original_end_date),
    new_display: `${formatTenantDate(ext.extended_end_date)} (+${ext.extended_days}d vs original ${formatTenantDate(ext.original_end_date)})`,
    reason: cleanReason,
  }]);
  await rescheduleDependents(ctx, s.case_id);
  await logLiaisonActivityEvent(
    "LIAISON_STAGE",
    stageId,
    { previous_planned_end: s.planned_end, original_start_date: ext.original_start_date, original_end_date: ext.original_end_date },
    { extended_start_date: ext.extended_start_date, extended_end_date: ext.extended_end_date, extended_days: ext.extended_days, added_days: ext.added_days, extension_count: ext.extension_count, remark: cleanReason },
    ctx.userId,
    nowIso
  );

  revalidatePath(`/liaison/cases/${s.case_id}`);
  revalidatePath("/liaison/reports");
  return ok({ id: stageId });
}

export async function extendLiaisonProjectTargetDate(
  projectId: string,
  extendedEndDate: string,
  reason?: string
): Promise<Result<{ id: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_MASTERS")) return fail("Your role cannot extend project dates.");
  if (!inScope(ctx, projectId)) return fail("This project was not found.");
  const { data: p } = await supabaseAdmin
    .from("liaison_projects")
    .select("id, start_date, target_date, original_start_date, original_end_date, extension_count")
    .eq("id", projectId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!p) return fail("This project was not found.");

  const computed = computeDateExtensionPayload({
    todayStr: todayIST(),
    newExtendedEndDate: extendedEndDate,
    currentStartDate: p.start_date,
    currentEndDate: p.target_date,
    existingOriginalStart: p.original_start_date,
    existingOriginalEnd: p.original_end_date,
    existingExtensionCount: p.extension_count,
  });
  if ("error" in computed && computed.error) return fail(computed.error);
  const ext = computed as Exclude<typeof computed, { error: string }>;

  const nowIso = new Date().toISOString();
  const cleanReason = (reason || "").trim() || null;
  const { error } = await supabaseAdmin
    .from("liaison_projects")
    .update({
      target_date: ext.extended_end_date,
      original_start_date: ext.original_start_date,
      original_end_date: ext.original_end_date,
      extended_start_date: ext.extended_start_date,
      extended_end_date: ext.extended_end_date,
      extended_days: ext.extended_days,
      extension_count: ext.extension_count,
      last_extended_at: nowIso,
      last_extended_by: ctx.userId,
      updated_at: nowIso,
    })
    .eq("id", projectId)
    .eq("is_deleted", false);
  if (error) return fail(error.message);

  await writeAudit(ctx, [{
    entity_type: "project",
    entity_id: projectId,
    case_id: null,
    action: "Target date extended",
    field_label: "Target date",
    old_display: formatTenantDate(p.target_date || ext.original_end_date),
    new_display: `${formatTenantDate(ext.extended_end_date)} (+${ext.extended_days}d vs original ${formatTenantDate(ext.original_end_date)})`,
    reason: cleanReason,
  }]);
  await logLiaisonActivityEvent(
    "LIAISON_PROJECT",
    projectId,
    { previous_target_date: p.target_date, original_start_date: ext.original_start_date, original_end_date: ext.original_end_date },
    { extended_start_date: ext.extended_start_date, extended_end_date: ext.extended_end_date, extended_days: ext.extended_days, added_days: ext.added_days, extension_count: ext.extension_count, remark: cleanReason },
    ctx.userId,
    nowIso
  );

  revalidatePath("/liaison/masters");
  revalidatePath(`/liaison/projects/${projectId}`);
  return ok({ id: projectId });
}

/* ------------------------------------------------------------------ */
/* Milestones: a case planned stage by stage. A stage that needs       */
/* approval waits for its named approver; then its task is made.       */
/* ------------------------------------------------------------------ */

export interface MilestoneDocInput {
  id?: string | null;
  /** Stays with the document on the form, so files chosen before saving can be added after. */
  key?: string;
  name: string;
}

export interface MilestoneStageInput {
  /** Set for a stage that is already saved. */
  id?: string | null;
  /** Stays with the stage on the form, so "Starts after" follows the stage, not its position. */
  key: string;
  name: string;
  owner_id?: string | null;
  authority_id?: string | null;
  task_type?: string | null;
  planned_start?: string | null;
  planned_end?: string | null;
  duration_days?: number | null;
  depends_on_keys?: string[];
  is_milestone?: boolean;
  needs_approval?: boolean;
  approver_id?: string | null;
  documents?: MilestoneDocInput[];
}

export interface MilestoneInput {
  title: string;
  description?: string | null;
  project_id: string;
  sub_project_id?: string | null;
  parent_case_id?: string | null;
  parent_case_ids?: string[];
  liaison_type_id?: string | null;
  owner_id?: string | null;
  priority?: string;
  start_date?: string | null;
  /** When the milestone must be achieved by. Every stage is due on or before it. */
  end_date?: string | null;
  stages: MilestoneStageInput[];
  /** Needed when a saved stage's dates move. */
  reason?: string | null;
  /** Optional saved route (process template) this milestone was built from. */
  template_id?: string | null;
  /** True when user clicked Yes to extend Milestone bounds on stage boundary popup. */
  confirm_boundary_extension?: boolean;
}

export interface MilestoneStageDetail {
  id: string;
  key: string;
  seq: number;
  name: string;
  owner_id: string | null;
  authority_id: string | null;
  task_type: string;
  planned_start: string | null;
  planned_end: string | null;
  duration_days: number | null;
  pending_boundary_dates: Record<string, unknown> | null;
  depends_on_keys: string[];
  is_milestone: boolean;
  needs_approval: boolean;
  approver_id: string | null;
  documents: { id: string; name: string; status: string; files: { id: string; file_name: string }[] }[];
  status: string;
  /** Pending, Approved or Rejected; null when the stage does not need approval. */
  plan_status: string | null;
  plan_note: string | null;
  task: { id: string; task_no: number; status: string } | null;
  /** Done or skipped: shown, but not changed from the milestone form. */
  locked: boolean;
  /** Dates were extended, so they change only through Extend. */
  dates_locked: boolean;
}

export interface MilestoneDetail {
  id: string;
  case_no: string;
  title: string;
  description: string | null;
  project_id: string;
  sub_project_id: string | null;
  parent_case_id: string | null;
  parent_case_ids?: string[];
  parent_case?: { id: string; case_no: string; title: string; start_date: string | null; end_date: string | null } | null;
  liaison_type_id: string | null;
  owner_id: string | null;
  priority: string;
  start_date: string | null;
  end_date: string | null;
  target_date: string | null;
  original_start_date: string | null;
  original_end_date: string | null;
  status: string;
  approval_status?: string;
  current_version_no?: number;
  can_edit_approved?: boolean;
  versions?: MilestoneVersionRow[];
  extension_policy?: { settings: LiaisonExtendedSettings; hasCustomWorkflow: boolean };
  stages: MilestoneStageDetail[];
}

export interface MilestoneSaveResult {
  id: string;
  case_no: string;
  tasks_made: number;
  sent_for_approval: number;
  pending_boundary_requests: number;
  /** Saved document ids by the form's document key, to add files after saving. */
  document_ids: Record<string, string>;
}

type StageRow = Record<string, any> & { id: string; case_id: string; seq: number; name: string; status: string; planned_end: string | null };

/** A milestone with its stages, documents and tasks, for the milestone form. */
export async function getLiaisonMilestone(id: string): Promise<Result<MilestoneDetail>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: c } = await supabaseAdmin.from("liaison_cases").select("*").eq("id", id).eq("is_deleted", false).maybeSingle();
  if (!c || !inScope(ctx, c.project_id)) return fail("This milestone was not found, or it is in a project you cannot see.");
  const [{ data: stages }, { data: docs }, extPolicy] = await Promise.all([
    supabaseAdmin.from("liaison_case_stages").select("*").eq("case_id", id).order("seq"),
    supabaseAdmin.from("liaison_case_documents").select("id, stage_id, name, status").eq("case_id", id).eq("is_deleted", false).order("created_at"),
    getLiaisonExtensionPolicyInfo(c.project_id),
  ]);
  let parentCase: MilestoneDetail["parent_case"] = null;
  if ((c as any).parent_case_id) {
    const { data: pc } = await supabaseAdmin
      .from("liaison_cases")
      .select("id, case_no, title, start_date, end_date, target_date")
      .eq("id", (c as any).parent_case_id)
      .maybeSingle();
    if (pc) {
      parentCase = {
        id: String(pc.id),
        case_no: String(pc.case_no),
        title: String(pc.title),
        start_date: pc.start_date ? String(pc.start_date) : null,
        end_date: (pc.end_date || pc.target_date || null) as string | null,
      };
    }
  }
  const rows = (stages || []) as StageRow[];
  const docIds = (docs || []).map((d) => String(d.id));
  const { data: files } = docIds.length ? await supabaseAdmin.from("liaison_files").select("id, entity_id, file_name").eq("entity_type", "documents").in("entity_id", docIds).eq("is_deleted", false).order("created_at") : { data: [] as { id: string; entity_id: string; file_name: string }[] };
  const taskIds = rows.map((s) => s.task_id).filter(Boolean) as string[];
  const { data: tasks } = taskIds.length ? await supabaseAdmin.from("liaison_tasks").select("id, task_no, status, is_deleted").in("id", taskIds) : { data: [] as { id: string; task_no: number; status: string; is_deleted: boolean }[] };
  const taskById = new Map((tasks || []).map((t) => [String(t.id), t]));
  const versions = await fetchMilestoneVersionsForCase(id);
  const approvalStatus = String((c as Record<string, unknown>).approval_status || "APPROVED").toUpperCase();
  const currentVersionNo = Number((c as Record<string, unknown>).current_version_no || (versions[0]?.version_no ?? 1));
  return ok({
    id: c.id,
    case_no: c.case_no,
    title: c.title,
    description: c.description ?? null,
    project_id: c.project_id,
    sub_project_id: c.sub_project_id,
    parent_case_id: (c as any).parent_case_id ? String((c as any).parent_case_id) : null,
    parent_case_ids: Array.isArray((c as any).parent_case_ids) && (c as any).parent_case_ids.length
      ? (c as any).parent_case_ids.map(String)
      : (c as any).parent_case_id
        ? [String((c as any).parent_case_id)]
        : [],
    parent_case: parentCase,
    liaison_type_id: c.liaison_type_id,
    owner_id: c.owner_id,
    priority: c.priority,
    start_date: c.start_date,
    end_date: c.end_date || c.target_date || null,
    target_date: c.target_date,
    original_start_date: (c as any).original_start_date || c.start_date || null,
    original_end_date: (c as any).original_end_date || c.end_date || c.target_date || null,
    status: c.status,
    approval_status: approvalStatus,
    current_version_no: currentVersionNo,
    can_edit_approved: approvalStatus !== "APPROVED" || isLiaisonAdminOrManagement(ctx),
    versions,
    extension_policy: extPolicy,
    stages: rows.map((s) => {
      const t = s.task_id ? taskById.get(String(s.task_id)) : null;
      return {
        id: s.id,
        key: s.id,
        seq: s.seq,
        name: s.name,
        owner_id: s.owner_id ?? null,
        authority_id: s.authority_id ?? null,
        task_type: s.task_type || "Other",
        planned_start: s.planned_start ?? null,
        planned_end: s.planned_end ?? null,
        duration_days: s.duration_days !== null && s.duration_days !== undefined ? Number(s.duration_days) : computeInclusiveDurationDays(s.planned_start ?? null, s.planned_end ?? null),
        pending_boundary_dates: (s.pending_boundary_dates as Record<string, unknown>) || null,
        depends_on_keys: Array.isArray(s.depends_on_stage_ids) ? s.depends_on_stage_ids.map(String) : [],
        is_milestone: Boolean(s.is_milestone),
        needs_approval: Boolean(s.needs_approval),
        approver_id: s.approver_id ?? null,
        documents: (docs || []).filter((d) => d.stage_id === s.id).map((d) => ({ id: String(d.id), name: String(d.name), status: String(d.status), files: (files || []).filter((f) => f.entity_id === d.id).map((f) => ({ id: String(f.id), file_name: String(f.file_name) })) })),
        status: s.status,
        plan_status: s.plan_status ?? null,
        plan_note: s.plan_note ?? null,
        task: t && !t.is_deleted ? { id: String(t.id), task_no: Number(t.task_no), status: String(t.status) } : null,
        locked: s.status === "Done" || s.status === "Skipped",
        dates_locked: Number(s.extension_count || 0) > 0,
      };
    }),
  });
}

/** Makes the task for a stage: same fields as any task, filled from the stage and its milestone. */
async function createStageTask(
  ctx: LiaisonContext,
  kase: { id: string; case_no: string; title: string; project_id: string; sub_project_id: string | null; owner_id: string | null; priority: string; target_date: string | null },
  st: StageRow,
  settings: LiaisonSettings
): Promise<{ id: string; task_no: number } | string> {
  const [{ data: docs }, { data: all }] = await Promise.all([
    supabaseAdmin.from("liaison_case_documents").select("name").eq("stage_id", st.id).eq("is_deleted", false).order("created_at"),
    supabaseAdmin.from("liaison_case_stages").select("id, seq, task_id").eq("case_id", kase.id),
  ]);
  const due = st.planned_end || kase.target_date || todayIST();
  const start = st.planned_start && st.planned_start <= due ? st.planned_start : null;
  const deps = ((st.depends_on_stage_ids as string[]) || []).map((d) => (all || []).find((x) => x.id === d)).filter((x) => x && x.task_id).sort((a, b) => Number(b!.seq) - Number(a!.seq));
  const needs = Boolean(st.needs_approval) || settings.approval_mandatory;
  const ownerId = st.owner_id || kase.owner_id || ctx.userId;
  const reviewer = st.needs_approval ? st.approver_id : needs ? (kase.owner_id && kase.owner_id !== ownerId ? kase.owner_id : null) : null;
  const total = (all || []).length;
  const row = {
    title: st.name,
    description: `Stage ${st.seq} of ${total} in milestone ${kase.case_no} ${kase.title}.`,
    task_type: (TASK_TYPES as readonly string[]).includes(String(st.task_type)) ? st.task_type : "Other",
    priority: kase.priority || "Medium",
    status: "Open",
    project_id: kase.project_id,
    sub_project_id: kase.sub_project_id,
    case_id: kase.id,
    stage_id: st.id,
    authority_id: st.authority_id || null,
    owner_id: ownerId,
    reviewer_id: reviewer || null,
    start_date: start,
    due_date: due,
    needs_approval: needs,
    approval_status: needs ? "Pending" : null,
    depends_on_task_id: deps[0]?.task_id || null,
    checklist: (docs || []).map((d) => ({ text: String(d.name), done: false })),
    linked_documents: [],
    created_by: ctx.userId,
    updated_by: ctx.userId,
  };
  const { data, error } = await supabaseAdmin.from("liaison_tasks").insert(row).select("id, task_no").single();
  if (error) return error.message;
  await supabaseAdmin.from("liaison_case_stages").update({ task_id: data.id, updated_at: new Date().toISOString() }).eq("id", st.id);
  await writeTaskAudit(ctx, data.id, data.task_no, [
    { action: "Created", field_label: "Task", new_display: `Made from stage ${st.seq} "${st.name}" of milestone ${kase.case_no}, due ${formatTenantDate(due)}`, details: { stage_id: st.id, case_id: kase.id } },
  ]);
  await notifyLiaison([ownerId], ctx.userId, `Liaison task assigned: T-${data.task_no}`, `Stage ${st.seq} "${st.name}" of ${kase.case_no} ${kase.title} is yours, due ${formatTenantDate(due)}.`, `/liaison/tasks/${data.id}`, "LIAISON_TASK_ASSIGNED");
  return { id: data.id, task_no: data.task_no };
}

async function sendStageForApproval(ctx: LiaisonContext, kase: { id: string; case_no: string; title: string }, stageId: string, approverId: string, name: string, again: boolean) {
  await supabaseAdmin
    .from("liaison_case_stages")
    .update({ plan_status: "Pending", plan_decided_by: null, plan_decided_at: null, plan_note: null, updated_at: new Date().toISOString() })
    .eq("id", stageId);
  await notifyLiaison(
    [approverId],
    ctx.userId,
    `Stage approval needed: ${kase.case_no}`,
    `${ctx.name} ${again ? "sent again" : "sent"} "${name}" in ${kase.case_no} ${kase.title} for your approval. Its task is made once you approve.`,
    `/liaison/approvals`,
    "LIAISON_APPROVAL_NEEDED"
  );
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Creates a milestone (id omitted) or saves changes to one. Stages are saved in the order given.
 * A stage that needs approval is sent to its approver, and its task is made once approved; any
 * other stage gets its task straight away. A stage that already has a task passes its changes
 * on to the task. Done and skipped stages are kept as they are.
 */
export async function saveLiaisonMilestone(input: MilestoneInput, id?: string): Promise<Result<MilestoneSaveResult>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const title = String(input.title || "").trim();
  if (!title) return fail("Add a milestone name.");
  if (title.length > 200) return fail("Keep the milestone name under 200 characters.");

  let existing: Record<string, any> | null = null;
  if (id) {
    const { data } = await supabaseAdmin.from("liaison_cases").select("*").eq("id", id).eq("is_deleted", false).maybeSingle();
    if (!data || !inScope(ctx, data.project_id)) return fail("This milestone was not found.");
    if (!(await canLiaison(ctx.userId, "LIAISON_CASE_EDIT", { project_id: data.project_id }))) return fail("Your role cannot edit milestones.");
    if (isClosedCaseStatus(data.status)) return fail(`This milestone is ${String(data.status).toLowerCase()}. Reopen it before changing it.`);
    if (
      String((data as Record<string, unknown>).approval_status || "APPROVED").toUpperCase() === "APPROVED" &&
      !isLiaisonAdminOrManagement(ctx)
    ) {
      return fail("This milestone is approved and read-only. Only Management or Super Admin can edit fields directly; use Extend due date for schedule changes.");
    }
    existing = data;
  } else {
    if (!input.project_id || !inScope(ctx, input.project_id)) return fail("Choose a project you can work in.");
    if (!(await canLiaison(ctx.userId, "LIAISON_CASE_CREATE", { project_id: input.project_id }))) return fail("Your role cannot create milestones.");
  }
  let projectId = existing ? String(existing.project_id) : input.project_id;
  // Moving a milestone to another project: the person must be able to edit milestones there too.
  if (existing && input.project_id && input.project_id !== projectId) {
    if (!inScope(ctx, input.project_id)) return fail("Choose a project you can work in.");
    if (!(await canLiaison(ctx.userId, "LIAISON_CASE_EDIT", { project_id: input.project_id }))) return fail("Your role cannot move milestones to that project.");
    projectId = input.project_id;
  }
  const priority = (PRIORITIES as readonly string[]).includes(String(input.priority)) ? String(input.priority) : "Medium";
  const start = input.start_date && DAY_RE.test(input.start_date) ? input.start_date : existing?.start_date || todayIST();
  if (input.sub_project_id) {
    const { data } = await supabaseAdmin.from("liaison_sub_projects").select("project_id").eq("id", input.sub_project_id).maybeSingle();
    if (!data || data.project_id !== projectId) return fail("The sub-project belongs to another project.");
  }
  const endDate = String(input.end_date || "");
  if (!DAY_RE.test(endDate)) return fail("Choose the milestone's end date.");
  if (endDate < start) return fail("The end date cannot be before the start date.");
  const requestedParents = Array.isArray(input.parent_case_ids)
    ? input.parent_case_ids
    : input.parent_case_id !== undefined
      ? (input.parent_case_id ? [input.parent_case_id] : [])
      : undefined;
  const parentCheck = await validateParentMilestoneLink(projectId, requestedParents, start, id);
  if (parentCheck.error) return fail(parentCheck.error);
  const normalizedParentIds = parentCheck.normalizedIds ?? [];
  const savedEnd = existing ? existing.end_date || existing.target_date || null : null;
  const savedStart = existing ? existing.start_date || null : null;
  // Milestone start/end dates must only change via the Linked Schedule editor so dependent milestones cascade cleanly.
  if (existing && ((savedStart && start !== savedStart) || (savedEnd && endDate !== savedEnd))) {
    return fail("Milestone dates cannot be changed in Change in details. Use the linked schedule editor so dependent milestones stay aligned.");
  }

  // Saved stages, and the documents and tasks on them.
  const { data: savedRows } = id ? await supabaseAdmin.from("liaison_case_stages").select("*").eq("case_id", id).order("seq") : { data: [] as StageRow[] };
  const saved = new Map(((savedRows || []) as StageRow[]).map((r) => [String(r.id), r]));

  // 1. Check every stage before anything is written.
  const settings = await readSettings(projectId);
  const people = new Set((await liaisonPeople(projectId)).map((p) => p.id));
  const ownerId = nullIfBlank(input.owner_id) as string | null;
  if (ownerId && !people.has(ownerId)) return fail("Choose a milestone owner who has access to Liaison.");
  // Stages are optional: a milestone can be opened first and its stages added later.
  const list = Array.isArray(input.stages) ? input.stages : [];
  const keys = new Set<string>();
  for (const st of list) {
    if (!st.key || keys.has(st.key)) return fail("Two stages have the same key. Reload the page and try again.");
    keys.add(st.key);
    if (st.id && !saved.has(String(st.id))) return fail("A stage on the form is no longer in this milestone. Reload the page.");
  }
  const approverOk = new Map<string, boolean>();
  type Clean = {
    input: MilestoneStageInput;
    row: StageRow | null;
    seq: number;
    name: string;
    owner_id: string;
    authority_id: string | null;
    task_type: string;
    planned_start: string | null;
    planned_end: string;
    duration_days: number | null;
    deps: string[];
    is_milestone: boolean;
    needs_approval: boolean;
    approver_id: string | null;
    docs: { id: string | null; key: string | null; name: string }[];
    exceedsStart: boolean;
    exceedsEnd: boolean;
    extDeltaDays: number;
    requestedStart: string | null;
    requestedEnd: string | null;
    requestedDuration: number | null;
  };
  const clean: Clean[] = [];
  const endByKey = new Map<string, string>();
  const why = String(input.reason || "").trim();
  const stageKeySet = new Set(list.map((s) => s.key));
  const stageNodes = list.map((s) => ({
    key: s.key,
    depends_on_keys: (s.depends_on_keys || []).filter((k) => stageKeySet.has(k)),
  }));

  for (let i = 0; i < list.length; i++) {
    const st = list[i];
    const n = i + 1;
    const row = st.id ? saved.get(String(st.id)) || null : null;
    if (row && (row.status === "Done" || row.status === "Skipped")) {
      const doneEnd = row.actual_end || row.planned_end || start;
      clean.push({
        input: st,
        row,
        seq: n,
        name: row.name,
        owner_id: row.owner_id,
        authority_id: row.authority_id,
        task_type: row.task_type || "Other",
        planned_start: row.planned_start,
        planned_end: row.planned_end || doneEnd,
        duration_days: row.duration_days ?? computeInclusiveDurationDays(row.planned_start, row.planned_end || doneEnd),
        deps: (row.depends_on_stage_ids || []).map(String),
        is_milestone: Boolean(row.is_milestone),
        needs_approval: Boolean(row.needs_approval),
        approver_id: row.approver_id,
        docs: [],
        exceedsStart: false,
        exceedsEnd: false,
        extDeltaDays: 0,
        requestedStart: null,
        requestedEnd: null,
        requestedDuration: null,
      });
      endByKey.set(st.key, doneEnd);
      continue;
    }
    const name = String(st.name || "").trim();
    if (!name) return fail(`Stage ${n}: add a stage name.`);
    if (name.length > 200) return fail(`Stage ${n}: keep the name under 200 characters.`);
    const owner = String(st.owner_id || "").trim();
    if (!owner) return fail(`Stage ${n}: choose who does this stage.`);
    if (!people.has(owner)) return fail(`Stage ${n}: the person doing it must have access to Liaison.`);

    const deps: string[] = [];
    for (const k of st.depends_on_keys || []) {
      const at = list.findIndex((x) => x.key === k);
      if (at < 0) continue;
      if (at >= i) return fail(`Stage ${n} can start after stages above it only.`);
      deps.push(k);
    }
    if (wouldCreateStageCycle(stageNodes, st.key, deps)) {
      return fail(`Stage ${n}: that "Starts after" link would create a circular dependency.`);
    }

    // Rule 4 ("Start After" -> Predecessor.end + 1 day) & Rule 3 (First stage default start + inclusive duration_days)
    let ps = st.planned_start && DAY_RE.test(st.planned_start) ? st.planned_start : null;
    const depEnds = deps.map((k) => endByKey.get(k)).filter((x): x is string => !!x);
    if (depEnds.length > 0) {
      ps = computeStartAfterDate(depEnds);
    } else if (!ps && i === 0) {
      ps = start;
    }

    let durDays = st.duration_days !== null && st.duration_days !== undefined ? Math.floor(Number(st.duration_days)) : null;
    if (durDays !== null && (!Number.isFinite(durDays) || durDays < 0)) {
      return fail(`Stage ${n}: duration must be 0 days or more.`);
    }

    let end = st.planned_end && DAY_RE.test(st.planned_end) ? st.planned_end : "";
    if (ps && durDays !== null && durDays >= 0) {
      end = computeInclusiveEndDate(ps, durDays);
      if (durDays === 0) durDays = null;
    } else if (ps && end && durDays === null) {
      const calcDur = computeInclusiveDurationDays(ps, end);
      durDays = calcDur && calcDur >= 1 ? calcDur : null;
    }

    if (!DAY_RE.test(end)) return fail(`Stage ${n}: choose a due date (or enter duration days).`);
    const resolvedStart = ps || String(start);
    if (end < resolvedStart) return fail(`Stage ${n}: the due date cannot be before its start date.`);

    const parentFloorErr = checkStageAgainstParentFloor(parentCheck.parent, `Stage ${n}`, resolvedStart, end);
    if (parentFloorErr) return fail(parentFloorErr);

    const boundary = evaluateMilestoneBoundary(start, endDate, [{ planned_start: resolvedStart, planned_end: end, status: "Not started" }]);
    if ((boundary.exceedsStart || boundary.exceedsEnd) && !input.confirm_boundary_extension) {
      return fail(
        boundary.exceedsStart
          ? `Stage ${n}: Start date is going to be less than the Milestone start date. Confirm to continue.`
          : `Stage ${n}: End date is going to be greater than the Milestone end date. Confirm to continue.`
      );
    }

    const needs = Boolean(st.needs_approval);
    const approver = needs ? String(st.approver_id || "").trim() : "";
    if (needs && !approver) return fail(`Stage ${n}: choose whose approval it needs.`);
    if (approver) {
      if (!approverOk.has(approver)) approverOk.set(approver, people.has(approver) && (await canLiaison(approver, "LIAISON_STAGE_APPROVE", { project_id: projectId })));
      if (!approverOk.get(approver)) return fail(`Stage ${n}: the approver's role cannot approve stages in this project. Choose someone else, or give their role "Approve milestone stages".`);
    }
    if (row && Number(row.extension_count || 0) > 0 && (row.planned_start !== resolvedStart || row.planned_end !== end)) return fail(`Stage ${n}: its dates were extended, so change them with Extend plan end on the milestone page.`);
    if (row && ((row.planned_start && row.planned_start !== resolvedStart) || (row.planned_end && row.planned_end !== end)) && !why) return fail("Give a reason for moving the dates of saved stages.");

    const docs = (st.documents || []).map((d) => ({ id: d.id ? String(d.id) : null, key: d.key ? String(d.key) : null, name: String(d.name || "").trim() })).filter((d) => d.name);
    const authority = st.authority_id && UUID_RE.test(st.authority_id) ? st.authority_id : null;
    clean.push({
      input: st,
      row,
      seq: n,
      name,
      owner_id: owner,
      authority_id: authority,
      task_type: (TASK_TYPES as readonly string[]).includes(String(st.task_type)) ? String(st.task_type) : "Other",
      planned_start: resolvedStart,
      planned_end: end,
      duration_days: durDays,
      deps,
      is_milestone: Boolean(st.is_milestone),
      needs_approval: needs,
      approver_id: approver || null,
      docs,
      exceedsStart: boundary.exceedsStart,
      exceedsEnd: boundary.exceedsEnd,
      extDeltaDays: boundary.maxExtensionDays,
      requestedStart: resolvedStart,
      requestedEnd: end,
      requestedDuration: durDays,
    });
    endByKey.set(st.key, end);
  }

  // Rule 1 Evaluation on confirmed boundary-extending stages: determine Direct MIN/MAX sync vs Workflow Approval Hold.
  const maxExtDelta = clean.reduce((m, c) => Math.max(m, c.extDeltaDays), 0);
  let boundaryAutoApproved = true;
  if (maxExtDelta > 0) {
    const policy = await getLiaisonExtensionPolicyInfo(projectId);
    const { autoApproved } = await (await import("@/lib/actions/liaison-daily")).resolveWorkflowAndSteps(
      "DUE_DATE_EXTENSION",
      projectId,
      { deltaDays: maxExtDelta, settings: policy.settings }
    );
    boundaryAutoApproved = autoApproved;
  }

  // Recalculate effective Milestone start/end (new milestones only; existing milestones keep their linked schedule dates)
  let effectiveStart = existing && savedStart ? savedStart : start;
  let effectiveEnd = existing && savedEnd ? savedEnd : endDate;
  if (!existing && boundaryAutoApproved) {
    const env = recalculateMilestoneEnvelope({
      stages: clean.map((c) => ({ planned_start: c.planned_start, planned_end: c.planned_end, status: c.row?.status || "Not started" })),
      baselineStart: start,
      baselineEnd: endDate,
    });
    if (env.start_date) effectiveStart = env.start_date;
    if (env.end_date) effectiveEnd = env.end_date;
    // Check Sub-Milestone constraint after start shrinkage/shift
    if (effectiveStart !== start) {
      const recheckParent = await validateParentMilestoneLink(projectId, input.parent_case_id, effectiveStart, id);
      if (recheckParent.error) return fail(recheckParent.error);
    }
  } else {
    // Hold Milestone start/end untouched until boundary approval finishes
    if (existing && savedEnd && savedEnd !== endDate && !why) {
      return fail("Give a reason for moving the milestone's end date.");
    }
  }
  if (existing && savedEnd && savedEnd !== effectiveEnd && !boundaryAutoApproved && !why) {
    return fail("Give a reason for moving the milestone's end date.");
  }

  // 2. Saved stages left off the form are removed, if nothing was done on them yet.
  const keptIds = new Set(clean.map((c) => c.row?.id).filter(Boolean) as string[]);
  const removed = Array.from(saved.values()).filter((r) => !keptIds.has(r.id));
  for (const r of removed) {
    if (r.status === "Done") return fail(`Stage ${r.seq} "${r.name}" is done, so it cannot be removed. Mark it skipped on the milestone page.`);
    const { data: t } = await supabaseAdmin.from("liaison_tasks").select("task_no").eq("stage_id", r.id).eq("is_deleted", false).limit(1).maybeSingle();
    if (t) return fail(`Stage ${r.seq} "${r.name}" has task T-${t.task_no}. Delete or move the task first, or keep the stage.`);
    for (const table of ["liaison_letters", "liaison_payments", "liaison_followups", "liaison_case_risks"]) {
      const { count } = await supabaseAdmin.from(table).select("id", { count: "exact", head: true }).eq("stage_id", r.id).eq("is_deleted", false);
      if (count) return fail(`Stage ${r.seq} "${r.name}" has letters, payments, visits or risks linked to it. Move them to another stage first, or keep the stage.`);
    }
    const { data: docRows } = await supabaseAdmin.from("liaison_case_documents").select("id").eq("stage_id", r.id).eq("is_deleted", false);
    if (docRows?.length) {
      const { count: fileCount } = await supabaseAdmin.from("liaison_files").select("id", { count: "exact", head: true }).eq("entity_type", "documents").in("entity_id", docRows.map((d) => String(d.id))).eq("is_deleted", false);
      if (fileCount) return fail(`Stage ${r.seq} "${r.name}" has uploaded files on its documents. Remove those files first, or keep the stage.`);
    }
  }

  // 3. The milestone itself.
  let templateId: string | null = null;
  if (!existing && input.template_id && UUID_RE.test(String(input.template_id))) {
    const { data: tpl } = await supabaseAdmin
      .from("liaison_process_templates")
      .select("id")
      .eq("id", String(input.template_id))
      .eq("is_deleted", false)
      .eq("is_active", true)
      .maybeSingle();
    if (tpl) templateId = String(tpl.id);
  }
  const target = effectiveEnd;
  let caseId: string;
  let caseNo: string;
  const caseAudit: AuditInput[] = [];
  if (!existing) {
    const caseRow: Record<string, unknown> = {
      title,
      description: nullIfBlank(String(input.description || "").trim()),
      project_id: projectId,
      sub_project_id: nullIfBlank(input.sub_project_id),
      ...(normalizedParentIds.length
        ? { parent_case_id: normalizedParentIds[0], parent_case_ids: normalizedParentIds }
        : {}),
      liaison_type_id: nullIfBlank(input.liaison_type_id),
      template_id: templateId,
      owner_id: ownerId || ctx.userId,
      start_date: boundaryAutoApproved ? effectiveStart : start,
      end_date: boundaryAutoApproved ? effectiveEnd : endDate,
      target_date: target,
      original_start_date: start,
      original_end_date: endDate,
      priority,
      approval_status: "DRAFT",
      current_version_no: 1,
      created_by: ctx.userId,
    };
    let ins = await supabaseAdmin.from("liaison_cases").insert(caseRow).select("id, case_no").single();
    if (ins.error && /end_date|parent_case_id/.test(ins.error.message)) {
      if (/end_date/.test(ins.error.message)) delete caseRow.end_date;
      if (/parent_case_id/.test(ins.error.message)) delete caseRow.parent_case_id;
      ins = await supabaseAdmin.from("liaison_cases").insert(caseRow).select("id, case_no").single();
    }
    const { data, error } = ins;
    if (error || !data) return fail(error?.message || "The milestone was not saved.");
    caseId = data.id;
    caseNo = data.case_no;
    caseAudit.push({
      entity_type: "case",
      entity_id: caseId,
      case_id: caseId,
      action: "Milestone created",
      field_label: "Milestone",
      new_display: `${caseNo} ${title} · ${clean.length} stage${clean.length === 1 ? "" : "s"}, ${boundaryAutoApproved && effectiveStart !== start ? `start ${formatTenantDate(effectiveStart)}, ` : ""}target ${target ? formatTenantDate(target) : "—"}`,
      reason:
        why ||
        (boundaryAutoApproved && (effectiveStart !== start || effectiveEnd !== endDate)
          ? "Milestone dates updated automatically based on selected stage schedule."
          : null),
    });
  } else {
    caseId = existing.id;
    caseNo = existing.case_no;
    const patch: Record<string, unknown> = {};
    const next: Record<string, unknown> = {
      title,
      description: nullIfBlank(String(input.description || "").trim()),
      project_id: projectId,
      sub_project_id: nullIfBlank(input.sub_project_id),
      ...(requestedParents !== undefined
        ? { parent_case_id: normalizedParentIds[0] || null, parent_case_ids: normalizedParentIds }
        : {}),
      liaison_type_id: nullIfBlank(input.liaison_type_id),
      owner_id: ownerId || existing.owner_id,
      priority,
      start_date: boundaryAutoApproved ? effectiveStart : existing.start_date || start,
      end_date: boundaryAutoApproved ? effectiveEnd : savedEnd || endDate,
    };
    const labels: Record<string, string> = { title: "Name", description: "Description", project_id: "Project", sub_project_id: "Sub-project", parent_case_id: "Parent milestone", liaison_type_id: "Liaison type", owner_id: "Owner", priority: "Priority", start_date: "Start date", end_date: "End date" };
    for (const k of Object.keys(next)) if (!sameValue(next[k], k === "end_date" ? savedEnd : existing[k])) patch[k] = next[k];
    if (patch.end_date && !existing.original_end_date) patch.original_end_date = savedEnd || endDate;
    if (Object.keys(patch).length) {
      let { error } = await supabaseAdmin.from("liaison_cases").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", caseId);
      if (error && (/end_date/.test(error.message) || /parent_case_id/.test(error.message))) {
        const rest: Record<string, unknown> = { ...patch };
        if (/parent_case_id/.test(error.message)) delete rest.parent_case_id;
        if (/end_date/.test(error.message) && "end_date" in rest) {
          const endOnly = rest.end_date;
          delete rest.end_date;
          rest.target_date = endOnly;
        }
        ({ error } = await supabaseAdmin.from("liaison_cases").update({ ...rest, updated_at: new Date().toISOString() }).eq("id", caseId));
      }
      if (error) return fail(error.message);
      if ("project_id" in patch || "sub_project_id" in patch) {
        await supabaseAdmin.from("liaison_tasks").update({ project_id: projectId, sub_project_id: next.sub_project_id, updated_at: new Date().toISOString() }).eq("case_id", caseId);
      }
      if (
        ("start_date" in patch || "end_date" in patch) &&
        String((existing as Record<string, unknown>).approval_status || "APPROVED").toUpperCase() === "APPROVED"
      ) {
        const nextVer = Number((existing as Record<string, unknown>).current_version_no || 1) + 1;
        await snapshotMilestoneVersion({
          caseId,
          versionNo: nextVer,
          reason: why || "Direct date edit by Management / Super Admin",
          approvedBy: ctx.userId,
          approvedByName: ctx.name,
        });
      }
      const resolve = await displayResolver([existing, patch].map((x) => ({ project_id: x.project_id, sub_project_id: x.sub_project_id, owner_id: x.owner_id })));
      for (const k of Object.keys(patch)) {
        if (k === "original_end_date") continue;
        const show = (v: unknown) => (k === "start_date" || k === "end_date" ? (v ? formatTenantDate(String(v)) : "—") : k === "project_id" || k === "sub_project_id" || k === "owner_id" ? resolve(k, v) : v ? String(v) : "—");
        const autoNote =
          k === "start_date"
            ? why || "Milestone start date updated automatically based on stage start date."
            : k === "end_date"
              ? why || "Milestone end date updated automatically based on stage due date."
              : null;
        caseAudit.push({ entity_type: "case", entity_id: caseId, case_id: caseId, action: "Milestone updated", field_label: labels[k] || k, old_display: show(k === "end_date" ? savedEnd : existing[k]), new_display: show(patch[k]), reason: autoNote });
      }
    }
  }
  const kase = { id: caseId, case_no: caseNo, title, project_id: projectId, sub_project_id: (nullIfBlank(input.sub_project_id) as string | null) ?? null, owner_id: ownerId || existing?.owner_id || ctx.userId, priority, target_date: target };

  // 4. Remove stages taken off the form (their unused documents go to the recycle bin).
  const audit: AuditInput[] = [];
  for (const r of removed) {
    await supabaseAdmin.from("liaison_case_documents").update({ is_deleted: true, updated_at: new Date().toISOString() }).eq("stage_id", r.id).eq("is_deleted", false);
    for (const t of ["liaison_tasks", "liaison_letters", "liaison_case_documents", "liaison_payments", "liaison_followups", "liaison_case_risks"]) {
      await supabaseAdmin.from(t).update({ stage_id: null }).eq("stage_id", r.id).eq("is_deleted", true);
    }
    const { error } = await supabaseAdmin.from("liaison_case_stages").delete().eq("id", r.id);
    if (error) return fail(error.message);
    const { data: waiting } = await supabaseAdmin.from("liaison_case_stages").select("id, depends_on_stage_ids").eq("case_id", caseId).contains("depends_on_stage_ids", [r.id]);
    for (const w of waiting || []) {
      await supabaseAdmin.from("liaison_case_stages").update({ depends_on_stage_ids: ((w.depends_on_stage_ids as string[]) || []).filter((x) => x !== r.id) }).eq("id", w.id);
    }
    audit.push({ entity_type: "stage", entity_id: r.id, case_id: caseId, action: "Stage removed", field_label: `Stage ${r.seq}`, old_display: r.name, new_display: "Removed", reason: why || null });
  }

  // 5. Free the positions, then write each stage at its place.
  for (const c of clean) if (c.row) await supabaseAdmin.from("liaison_case_stages").update({ seq: -100000 - Number(c.row.seq) }).eq("id", c.row.id);
  const idByKey = new Map<string, string>();
  const isNew = new Set<string>();
  const changedPlan = new Set<string>();
  let pendingBoundaryRequests = 0;
  for (const c of clean) {
    if (c.row && (c.row.status === "Done" || c.row.status === "Skipped")) {
      const { error } = await supabaseAdmin.from("liaison_case_stages").update({ seq: c.seq }).eq("id", c.row.id);
      if (error) return fail(error.message);
      idByKey.set(c.input.key, c.row.id);
      continue;
    }
    const holdThisStage = !boundaryAutoApproved && (c.exceedsStart || c.exceedsEnd);
    const storedStart = holdThisStage
      ? (c.row?.planned_start ? String(c.row.planned_start) : (c.planned_start && c.planned_start < start ? start : c.planned_start))
      : c.planned_start;
    const storedEnd = holdThisStage
      ? (c.row?.planned_end ? String(c.row.planned_end) : (c.planned_end > endDate ? endDate : c.planned_end))
      : c.planned_end;
    const safeStoredStart = storedStart && storedEnd && storedStart > storedEnd ? storedEnd : storedStart;
    const storedDur = holdThisStage
      ? (c.row?.duration_days ?? computeInclusiveDurationDays(safeStoredStart, storedEnd))
      : c.duration_days;

    const values = { seq: c.seq, name: c.name, owner_id: c.owner_id, authority_id: c.authority_id, task_type: c.task_type, planned_start: safeStoredStart, planned_end: storedEnd, duration_days: storedDur, is_milestone: c.is_milestone, needs_approval: c.needs_approval, approver_id: c.approver_id };
    let stageIdSaved = c.row?.id ? String(c.row.id) : "";
    if (!c.row) {
      let insStage = await supabaseAdmin
        .from("liaison_case_stages")
        .insert({ ...values, case_id: caseId, original_start_date: safeStoredStart, original_end_date: storedEnd })
        .select("id")
        .single();
      if (insStage.error && /duration_days/.test(insStage.error.message)) {
        const { duration_days: _d, ...withoutDur } = values;
        insStage = await supabaseAdmin
          .from("liaison_case_stages")
          .insert({ ...withoutDur, case_id: caseId, original_start_date: safeStoredStart, original_end_date: storedEnd })
          .select("id")
          .single();
      }
      if (insStage.error || !insStage.data) return fail(insStage.error?.message || "Could not add stage.");
      stageIdSaved = insStage.data.id;
      idByKey.set(c.input.key, stageIdSaved);
      isNew.add(stageIdSaved);
      audit.push({ entity_type: "stage", entity_id: stageIdSaved, case_id: caseId, action: "Stage added", field_label: `Stage ${c.seq}`, new_display: `${c.name}, due ${formatTenantDate(storedEnd)}${c.needs_approval ? " · needs approval" : ""}` });
    } else {
      const r = c.row;
      stageIdSaved = r.id;
      const update: Record<string, unknown> = { seq: c.seq, updated_at: new Date().toISOString() };
      const fields: [keyof typeof values, string][] = [["name", "Name"], ["owner_id", "Stage owner"], ["authority_id", "Authority"], ["task_type", "Task type"], ["planned_start", "Planned start"], ["planned_end", "Due date"], ["duration_days", "Duration (days)"], ["is_milestone", "Key milestone"], ["needs_approval", "Needs approval"], ["approver_id", "Approver"]];
      const resolve = await displayResolver([{ owner_id: r.owner_id, reviewer_id: r.approver_id, authority_id: r.authority_id }, { owner_id: c.owner_id, reviewer_id: c.approver_id, authority_id: c.authority_id }]);
      for (const [k, label] of fields) {
        const before = k === "task_type" ? r.task_type || "Other" : r[k] ?? null;
        if (sameValue(values[k], before)) continue;
        update[k] = values[k];
        if (k !== "task_type" || r.task_type) changedPlan.add(r.id);
        const show = (v: unknown) =>
          v === null || v === undefined || v === "" ? "—" : typeof v === "boolean" ? (v ? "Yes" : "No") : k === "planned_start" || k === "planned_end" ? formatTenantDate(String(v)) : k === "owner_id" ? resolve("owner_id", v) : k === "approver_id" ? resolve("reviewer_id", v) : k === "authority_id" ? resolve("authority_id", v) : String(v);
        audit.push({ entity_type: "stage", entity_id: r.id, case_id: caseId, action: "Stage updated", field_label: `Stage ${c.seq} · ${label}`, old_display: show(before), new_display: show(values[k]), reason: k.startsWith("planned") ? why || null : null });
      }
      if (update.planned_start !== undefined && !r.original_start_date) update.original_start_date = r.planned_start;
      if (update.planned_end !== undefined && !r.original_end_date) update.original_end_date = r.planned_end;
      if (r.seq !== c.seq) audit.push({ entity_type: "stage", entity_id: r.id, case_id: caseId, action: "Stage moved", field_label: c.name, old_display: `Position ${r.seq}`, new_display: `Position ${c.seq}` });
      let upStage = await supabaseAdmin.from("liaison_case_stages").update(update).eq("id", r.id);
      if (upStage.error && /duration_days/.test(upStage.error.message)) {
        delete update.duration_days;
        upStage = await supabaseAdmin.from("liaison_case_stages").update(update).eq("id", r.id);
      }
      if (upStage.error) return fail(upStage.error.message);
      idByKey.set(c.input.key, r.id);
    }

    if (holdThisStage && stageIdSaved && c.requestedStart && c.requestedEnd) {
      const gov = await processStageBoundaryGovernance({
        actorUserId: ctx.userId,
        actorName: ctx.name,
        projectId,
        caseId,
        caseNo,
        caseTitle: title,
        stageId: stageIdSaved,
        stageSeq: c.seq,
        stageName: c.name,
        previousStart: safeStoredStart,
        previousEnd: storedEnd,
        previousDurationDays: storedDur,
        requestedStart: c.requestedStart,
        requestedEnd: c.requestedEnd,
        requestedDurationDays: c.requestedDuration,
        milestoneStart: savedStart || start,
        milestoneEnd: savedEnd || endDate,
        deltaDays: c.extDeltaDays,
        boundaryType: c.exceedsStart && c.exceedsEnd ? "both" : c.exceedsStart ? "start" : "end",
        reason: why || `Stage ${c.seq} schedule extension`,
      });
      if ("error" in gov) return fail(gov.error);
      if (gov.mode === "PENDING_APPROVAL") pendingBoundaryRequests += 1;
    }
  }

  // 6. Dependencies, now that every stage has an id; then each stage's documents.
  const docName = new Map<string, string>();
  const docIds: Record<string, string> = {};
  for (const c of clean) {
    const sid = idByKey.get(c.input.key)!;
    if (c.row && (c.row.status === "Done" || c.row.status === "Skipped")) continue;
    const deps = c.deps.map((k) => idByKey.get(k)).filter((x): x is string => !!x).sort();
    const before = c.row ? [...((c.row.depends_on_stage_ids as string[]) || [])].map(String).sort() : [];
    if (!sameValue(deps, before)) {
      await supabaseAdmin.from("liaison_case_stages").update({ depends_on_stage_ids: deps }).eq("id", sid);
      if (c.row) changedPlan.add(sid);
    }
    const { data: have } = await supabaseAdmin.from("liaison_case_documents").select("id, name").eq("stage_id", sid).eq("is_deleted", false);
    const haveById = new Map((have || []).map((d) => [String(d.id), String(d.name)]));
    const keepIds = new Set(c.docs.map((d) => d.id).filter((x): x is string => !!x && haveById.has(x)));
    const gone = (have || []).filter((d) => !keepIds.has(String(d.id)));
    if (gone.length) {
      await supabaseAdmin.from("liaison_case_documents").update({ is_deleted: true, updated_at: new Date().toISOString() }).in("id", gone.map((d) => d.id));
      gone.forEach((d) => audit.push({ entity_type: "document", entity_id: String(d.id), case_id: caseId, action: "Document removed", field_label: `Stage ${c.seq} · Document`, old_display: String(d.name), new_display: "Removed" }));
    }
    for (const d of c.docs) {
      if (d.id && haveById.has(d.id)) {
        if (d.key) docIds[d.key] = d.id;
        if (haveById.get(d.id) !== d.name) {
          await supabaseAdmin.from("liaison_case_documents").update({ name: d.name, updated_at: new Date().toISOString() }).eq("id", d.id);
          audit.push({ entity_type: "document", entity_id: d.id, case_id: caseId, action: "Document renamed", field_label: `Stage ${c.seq} · Document`, old_display: haveById.get(d.id) || "—", new_display: d.name });
        }
        continue;
      }
      const { data: added, error } = await supabaseAdmin
        .from("liaison_case_documents")
        .insert({ case_id: caseId, stage_id: sid, name: d.name, status: "Needed", needed_by: c.planned_start, owner_id: c.owner_id, created_by: ctx.userId })
        .select("id")
        .single();
      if (error) return fail(error.message);
      docName.set(added.id, d.name);
      if (d.key) docIds[d.key] = added.id;
      if (c.row) audit.push({ entity_type: "document", entity_id: added.id, case_id: caseId, action: "Document added", field_label: `Stage ${c.seq} · Document`, new_display: d.name });
    }
  }

  // 7. Approvals and tasks.
  let tasksMade = 0;
  let sent = 0;
  const problems: string[] = [];
  const { data: fresh } = await supabaseAdmin.from("liaison_case_stages").select("*").eq("case_id", caseId).order("seq");
  const freshTaskIds = Array.from(new Set(((fresh || []) as StageRow[]).map((s) => s.task_id).filter(Boolean) as string[]));
  const { data: freshTaskRows } = freshTaskIds.length
    ? await supabaseAdmin
        .from("liaison_tasks")
        .select("id, task_no, is_deleted, status, title, owner_id, authority_id, task_type, extension_count, due_date, start_date, reviewer_id, needs_approval, approval_status")
        .in("id", freshTaskIds)
    : { data: [] as Record<string, any>[] };
  const freshTaskById = new Map<string, Record<string, any>>((freshTaskRows || []).map((t) => [String(t.id), t]));
  for (const st of (fresh || []) as StageRow[]) {
    if (st.status === "Done" || st.status === "Skipped") continue;
    const before = saved.get(st.id);
    const task = st.task_id ? freshTaskById.get(String(st.task_id)) || null : null;
    if (task) {
      if (task.is_deleted || task.status === "Done" || !changedPlan.has(st.id)) continue;
      // Pass the stage's changes on to its task.
      const t: Record<string, unknown> = {};
      if (task.title !== st.name) t.title = st.name;
      if (task.owner_id !== st.owner_id && st.owner_id) t.owner_id = st.owner_id;
      if ((task.authority_id || null) !== (st.authority_id || null)) t.authority_id = st.authority_id || null;
      if (st.task_type && task.task_type !== st.task_type) t.task_type = st.task_type;
      if (Number(task.extension_count || 0) === 0 && st.planned_end && task.due_date !== st.planned_end) {
        t.due_date = st.planned_end;
        t.start_date = st.planned_start && st.planned_start <= st.planned_end ? st.planned_start : null;
      }
      if (st.needs_approval && st.approver_id && (task.reviewer_id !== st.approver_id || !task.needs_approval)) {
        t.reviewer_id = st.approver_id;
        if (!task.needs_approval) {
          t.needs_approval = true;
          t.approval_status = "Pending";
        }
      }
      if (!Object.keys(t).length) continue;
      const { error } = await supabaseAdmin.from("liaison_tasks").update({ ...t, updated_by: ctx.userId, updated_at: new Date().toISOString() }).eq("id", task.id);
      if (error) {
        problems.push(`T-${task.task_no}: ${error.message}`);
        continue;
      }
      const resolve = await displayResolver([task, t]);
      await writeTaskAudit(
        ctx,
        task.id,
        task.task_no,
        Object.keys(t)
          .filter((k) => k !== "approval_status")
          .map((k) => ({ action: k === "due_date" ? "Due date changed" : k === "owner_id" ? "Reassigned" : "Updated", field_name: k, field_label: TASK_FIELD_LABELS[k] || k, old_display: resolve(k, task[k]), new_display: resolve(k, t[k]), reason: `Changed on milestone ${caseNo}${why ? `: ${why}` : ""}` }))
      );
      if (t.owner_id) await notifyLiaison([t.owner_id as string], ctx.userId, `Liaison task assigned: T-${task.task_no}`, `${ctx.name} moved "${st.name}" to you.`, `/liaison/tasks/${task.id}`, "LIAISON_TASK_ASSIGNED");
      continue;
    }
    if (st.task_id) continue; // Its task was deleted; it is not made again.
    if (st.needs_approval && st.approver_id) {
      const waiting = st.plan_status === "Pending" && !isNew.has(st.id) && before?.approver_id === st.approver_id && !changedPlan.has(st.id);
      if (waiting || (st.plan_status === "Approved" && !changedPlan.has(st.id))) continue;
      await sendStageForApproval(ctx, kase, st.id, st.approver_id, st.name, Boolean(before));
      audit.push({ entity_type: "stage", entity_id: st.id, case_id: caseId, action: "Sent for approval", field_label: `Stage ${st.seq}: ${st.name}`, new_display: "Waiting for approval" });
      sent += 1;
      continue;
    }
    if (!LIAISON_TASKS_ENABLED) {
      if (st.plan_status) await supabaseAdmin.from("liaison_case_stages").update({ plan_status: null }).eq("id", st.id);
      continue;
    }
    const made = await createStageTask(ctx, kase, { ...st, plan_status: null }, settings);
    if (typeof made === "string") problems.push(`Stage ${st.seq}: ${made}`);
    else {
      if (st.plan_status) await supabaseAdmin.from("liaison_case_stages").update({ plan_status: null }).eq("id", st.id);
      audit.push({ entity_type: "stage", entity_id: st.id, case_id: caseId, action: "Task made", field_label: `Stage ${st.seq}: ${st.name}`, new_display: `T-${made.task_no}` });
      tasksMade += 1;
    }
  }

  await rescheduleDependents(ctx, caseId);
  await syncStageTaskDependencies(caseId);
  await syncCaseTarget(caseId);
  if (!existing && templateId) {
    const [tplDocs, tplRisks] = await Promise.all([
      supabaseAdmin.from("liaison_template_documents").select("name, stage_seq").eq("template_id", templateId).is("stage_seq", null).order("seq"),
      supabaseAdmin.from("liaison_template_risks").select("risk, mitigation, impact").eq("template_id", templateId).order("seq"),
    ]);
    if (tplDocs.data?.length) {
      const { error } = await supabaseAdmin
        .from("liaison_case_documents")
        .insert(tplDocs.data.map((d) => ({ case_id: caseId, stage_id: null, name: d.name, status: "Needed", needed_by: null, created_by: ctx.userId })));
      if (error) console.warn("[liaison] general template documents not copied:", error.message);
    }
    if (tplRisks.data?.length) {
      const { error } = await supabaseAdmin
        .from("liaison_case_risks")
        .insert(tplRisks.data.map((r) => ({ case_id: caseId, risk: r.risk, mitigation: r.mitigation, impact: r.impact, created_by: ctx.userId })));
      if (error) console.warn("[liaison] template risks not copied:", error.message);
    }
  }
  await writeAudit(ctx, [...caseAudit, ...audit]);
  revalidatePath("/liaison");
  revalidatePath("/liaison/approvals");
  if (problems.length) return fail(`The milestone was saved, but ${problems.length === 1 ? "a task was" : "some tasks were"} not made: ${problems.join("; ")}`);
  return ok({ id: caseId, case_no: caseNo, tasks_made: tasksMade, sent_for_approval: sent, pending_boundary_requests: pendingBoundaryRequests, document_ids: docIds });
}

/** The approver approves a stage (its task is made now) or sends it back with a reason. */
export async function decideLiaisonStagePlan(stageId: string, approve: boolean, note?: string): Promise<Result<{ task_no: number | null }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: st } = await supabaseAdmin.from("liaison_case_stages").select("*").eq("id", stageId).maybeSingle();
  if (!st) return fail("This stage was not found.");
  const { data: c } = await supabaseAdmin.from("liaison_cases").select("*").eq("id", st.case_id).eq("is_deleted", false).maybeSingle();
  if (!c || !inScope(ctx, c.project_id)) return fail("This stage was not found.");
  if (st.plan_status !== "Pending") return fail(st.plan_status === "Approved" ? "This stage is already approved." : "This stage is not waiting for approval.");
  if (!(await canLiaison(ctx.userId, "LIAISON_STAGE_APPROVE", { project_id: c.project_id }))) return fail("Your role cannot approve stages.");
  if (st.approver_id !== ctx.userId && !hasPerm(ctx, "LIAISON_MANAGE")) return fail("Only the approver named on this stage can decide it.");
  const why = String(note || "").trim();
  if (!approve && !why) return fail("Give a reason for sending it back.");
  const now = new Date().toISOString();
  const { error } = await supabaseAdmin
    .from("liaison_case_stages")
    .update({ plan_status: approve ? "Approved" : "Rejected", plan_decided_by: ctx.userId, plan_decided_at: now, plan_note: why || null, updated_at: now })
    .eq("id", stageId)
    .eq("plan_status", "Pending");
  if (error) return fail(error.message);
  const label = `Stage ${st.seq}: ${st.name}`;
  await writeAudit(ctx, [{ entity_type: "stage", entity_id: stageId, case_id: c.id, action: approve ? "Stage approved to start" : "Stage sent back", field_label: label, old_display: "Waiting for approval", new_display: approve ? "Approved" : "Sent back", reason: why || null }]);
  let taskNo: number | null = null;
  if (approve && LIAISON_TASKS_ENABLED) {
    const made = await createStageTask(ctx, c, { ...st, plan_status: "Approved" } as StageRow, await readSettings());
    if (typeof made === "string") return fail(`Approved, but the task was not made: ${made}`);
    taskNo = made.task_no;
    await syncStageTaskDependencies(c.id);
    await writeAudit(ctx, [{ entity_type: "stage", entity_id: stageId, case_id: c.id, action: "Task made", field_label: label, new_display: `T-${made.task_no}` }]);
  }
  await notifyLiaison(
    [c.owner_id, c.created_by, st.owner_id],
    ctx.userId,
    approve ? `Stage approved: ${c.case_no}` : `Stage sent back: ${c.case_no}`,
    approve ? `${ctx.name} approved "${st.name}".${taskNo ? ` Its task T-${taskNo} is made.` : " It can start now."}` : `${ctx.name} sent back "${st.name}". Reason: ${why}`,
    approve ? `/liaison/cases/${c.id}` : `/liaison/milestones/${c.id}/edit`,
    approve ? "LIAISON_TASK_UPDATED" : "LIAISON_APPROVAL_NEEDED"
  );
  revalidatePath("/liaison");
  return ok({ task_no: taskNo });
}

export interface StageApprovalRow {
  stage_id: string;
  seq: number;
  name: string;
  case_id: string;
  case_no: string;
  case_title: string;
  project_name: string;
  owner_name: string | null;
  approver_id: string | null;
  approver_name: string | null;
  planned_start: string | null;
  planned_end: string | null;
  documents: number;
  sent_at: string;
  plan_status: string;
  plan_note: string | null;
}

/** Stages waiting for approval (yours, or everyone's for module admins), and ones sent back. */
export async function listLiaisonStageApprovals(): Promise<Result<{ mine: StageApprovalRow[]; sent_back: StageApprovalRow[]; can_approve: boolean }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data, error } = await supabaseAdmin
    .from("liaison_case_stages")
    .select("id, seq, name, case_id, approver_id, owner_id, planned_start, planned_end, plan_status, plan_note, updated_at, kase:liaison_cases(case_no, title, project_id, owner_id, created_by, is_deleted, status, project:liaison_projects(name))")
    .in("plan_status", ["Pending", "Rejected"])
    .order("planned_start", { ascending: true });
  if (error) return fail(error.message);
  const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
  const rows = (data || []).filter((r) => {
    const k = one(r.kase as any) as any;
    return k && !k.is_deleted && !isClosedCaseStatus(k.status) && inScope(ctx, k.project_id);
  });
  const userIds = Array.from(new Set(rows.flatMap((r) => [r.approver_id, r.owner_id]).filter(Boolean))) as string[];
  const stageIds = rows.map((r) => r.id);
  const [{ data: users }, { data: docs }] = await Promise.all([
    userIds.length ? supabaseAdmin.from("user_master").select("id, full_name").in("id", userIds) : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
    stageIds.length ? supabaseAdmin.from("liaison_case_documents").select("stage_id").in("stage_id", stageIds).eq("is_deleted", false) : Promise.resolve({ data: [] as { stage_id: string }[] }),
  ]);
  const name = new Map((users || []).map((u) => [String(u.id), String(u.full_name)]));
  const admin = hasPerm(ctx, "LIAISON_MANAGE");
  const toRow = (r: (typeof rows)[number]): StageApprovalRow => {
    const k = one(r.kase as any) as any;
    return {
      stage_id: r.id,
      seq: r.seq,
      name: r.name,
      case_id: r.case_id,
      case_no: k.case_no,
      case_title: k.title,
      project_name: one(k.project as { name: string } | null)?.name || "—",
      owner_name: r.owner_id ? name.get(String(r.owner_id)) || null : null,
      approver_id: r.approver_id,
      approver_name: r.approver_id ? name.get(String(r.approver_id)) || null : null,
      planned_start: r.planned_start,
      planned_end: r.planned_end,
      documents: (docs || []).filter((d) => d.stage_id === r.id).length,
      sent_at: r.updated_at,
      plan_status: r.plan_status,
      plan_note: r.plan_note,
    };
  };
  const canApprove = hasPerm(ctx, "LIAISON_STAGE_APPROVE");
  return ok({
    mine: rows.filter((r) => r.plan_status === "Pending" && canApprove && (r.approver_id === ctx.userId || admin)).map(toRow),
    sent_back: rows
      .filter((r) => {
        const k = one(r.kase as any) as any;
        return r.plan_status === "Rejected" && (admin || k.owner_id === ctx.userId || k.created_by === ctx.userId || r.owner_id === ctx.userId);
      })
      .map(toRow),
    can_approve: canApprove,
  });
}

/**
 * Keeps a stage in step with the task made from it: the task started, so the stage is in progress;
 * the task is done, so the stage is done (signed off by the task's approver when it needs approval).
 * Waits quietly while a stage it depends on is still open.
 */
async function syncStageFromTask(ctx: LiaisonContext, task: { id: string; stage_id: string | null; status: string; status_category?: string | null; reviewer_id?: string | null }): Promise<{ id: string; seq: number; name: string; status: string } | null> {
  const moved = await syncLiaisonStageStatusFromTask(ctx, task);
  return moved ? { id: moved.id, seq: moved.seq, name: moved.name, status: moved.status } : null;
}

export interface TaskMilestoneCard {
  case_id: string;
  case_no: string;
  title: string;
  owner_name: string | null;
  target_date: string | null;
  original_target: string | null;
  stages_total: number;
  stages_done: number;
  stage: { seq: number; name: string; status: string; planned_start: string | null; planned_end: string | null; original_end: string | null; is_milestone: boolean; approver_name: string | null; plan_status: string | null } | null;
  waits_on: { seq: number; name: string; status: string; planned_end: string | null }[];
  next: { seq: number; name: string } | null;
  documents: { name: string; status: string }[];
  health: string;
  health_reason: string;
}

/** The milestone a task belongs to, as the task page shows it. */
async function taskMilestoneCard(task: { case_id: string | null; stage_id: string | null }): Promise<TaskMilestoneCard | null> {
  if (!task.case_id) return null;
  const [{ data: c }, { data: st }] = await Promise.all([
    supabaseAdmin.from("liaison_cases").select("id, case_no, title, owner_id, target_date, original_end_date").eq("id", task.case_id).maybeSingle(),
    supabaseAdmin
      .from("liaison_case_stages")
      .select("id, case_id, seq, name, status, planned_start, planned_end, original_end_date, is_milestone, approver_id, plan_status, depends_on_stage_ids")
      .eq("case_id", task.case_id)
      .order("seq"),
  ]);
  if (!c) return null;
  const stages = (st || []) as StageRow[];
  const me = task.stage_id ? stages.find((s) => s.id === task.stage_id) || null : null;
  const ids = [c.owner_id, me?.approver_id].filter(Boolean) as string[];
  const [{ data: users }, { data: docs }] = await Promise.all([
    ids.length ? supabaseAdmin.from("user_master").select("id, full_name").in("id", ids) : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
    me ? supabaseAdmin.from("liaison_case_documents").select("name, status").eq("stage_id", me.id).eq("is_deleted", false).order("created_at") : Promise.resolve({ data: [] as { name: string; status: string }[] }),
  ]);
  const name = new Map((users || []).map((u) => [String(u.id), String(u.full_name)]));
  const today = todayIST();
  const waits = me ? stages.filter((s) => ((me.depends_on_stage_ids as string[]) || []).includes(s.id)) : [];
  const lateDep = waits.find((w) => stageHealth(w, today) === "Late");
  const health = me ? stageHealth(me, today, Boolean(lateDep)) : "On track";
  const reason = !me
    ? "This task is not tied to a stage."
    : health === "Done"
      ? "This stage is done."
      : health === "Late"
        ? `This stage was due ${formatTenantDate(me.planned_end)}.`
        : lateDep
          ? `It waits for stage ${lateDep.seq}, which is late.`
          : health === "At risk"
            ? `Due ${formatTenantDate(me.planned_end)} and not started.`
            : me.planned_end
              ? `Due ${formatTenantDate(me.planned_end)}.`
              : "No due date.";
  const next = me ? stages.find((s) => ((s.depends_on_stage_ids as string[]) || []).includes(me.id)) || stages.find((s) => s.seq === me.seq + 1) || null : null;
  return {
    case_id: c.id,
    case_no: c.case_no,
    title: c.title,
    owner_name: c.owner_id ? name.get(String(c.owner_id)) || null : null,
    target_date: c.target_date,
    original_target: c.original_end_date,
    stages_total: stages.length,
    stages_done: stages.filter((s) => s.status === "Done" || s.status === "Skipped").length,
    stage: me
      ? { seq: me.seq, name: me.name, status: me.status, planned_start: me.planned_start, planned_end: me.planned_end, original_end: me.original_end_date, is_milestone: Boolean(me.is_milestone), approver_name: me.approver_id ? name.get(String(me.approver_id)) || null : null, plan_status: me.plan_status }
      : null,
    waits_on: waits.map((w) => ({ seq: w.seq, name: w.name, status: w.status, planned_end: w.planned_end })),
    next: next ? { seq: next.seq, name: next.name } : null,
    documents: (docs || []).map((d) => ({ name: String(d.name), status: String(d.status) })),
    health,
    health_reason: reason,
  };
}

/* ------------------------------------------------------------------ */
/* Approval review panel (14 Dec 2026, round 2 redesign)               */
/* ------------------------------------------------------------------ */

export interface StageReview {
  stage_id: string;
  seq: number;
  name: string;
  case_id: string;
  case_no: string;
  case_title: string;
  project_name: string;
  responsible_party: string | null;
  authority_name: string | null;
  owner_name: string | null;
  approver_name: string | null;
  planned_start: string | null;
  planned_end: string | null;
  remarks: string | null;
  plan_status: string | null;
  plan_note: string | null;
  task_type: string | null;
  documents: { id: string; name: string; status: string; file_link: string | null; remarks: string | null }[];
  history: { action: string; field_label: string | null; old_display: string | null; new_display: string | null; reason: string | null; actor_name: string | null; created_at: string }[];
}

/** Everything an approver needs to decide on one stage: what it is, who did it, its documents and its history. Read-only. */
export async function getLiaisonStageReview(stageId: string): Promise<Result<StageReview>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data: s, error } = await supabaseAdmin
    .from("liaison_case_stages")
    .select("id, seq, name, case_id, responsible_party, authority_id, owner_id, approver_id, planned_start, planned_end, remarks, plan_status, plan_note, task_type, kase:liaison_cases(case_no, title, project_id, is_deleted, project:liaison_projects(name))")
    .eq("id", stageId)
    .maybeSingle();
  if (error) return fail(error.message);
  const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
  const k = one((s as any)?.kase) as any;
  if (!s || !k || k.is_deleted || !inScope(ctx, k.project_id)) return fail("This stage was not found, or it is in a project you cannot see.");
  const userIds = [s.owner_id, s.approver_id].filter(Boolean) as string[];
  const [{ data: users }, { data: auth }, { data: docs }, { data: logs }] = await Promise.all([
    userIds.length ? supabaseAdmin.from("user_master").select("id, full_name").in("id", userIds) : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
    s.authority_id ? supabaseAdmin.from("liaison_authorities").select("name").eq("id", s.authority_id).maybeSingle() : Promise.resolve({ data: null as { name: string } | null }),
    supabaseAdmin.from("liaison_case_documents").select("id, name, status, file_link, remarks").eq("stage_id", stageId).eq("is_deleted", false).order("created_at"),
    supabaseAdmin
      .from("liaison_audit_logs")
      .select("action, field_label, old_display, new_display, reason, actor_name, created_at")
      .eq("entity_id", stageId)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);
  const name = new Map((users || []).map((u) => [String(u.id), String(u.full_name)]));
  return ok({
    stage_id: s.id,
    seq: s.seq,
    name: s.name,
    case_id: s.case_id,
    case_no: k.case_no,
    case_title: k.title,
    project_name: one(k.project as { name: string } | null)?.name || "—",
    responsible_party: s.responsible_party,
    authority_name: (auth as { name: string } | null)?.name || null,
    owner_name: s.owner_id ? name.get(String(s.owner_id)) || null : null,
    approver_name: s.approver_id ? name.get(String(s.approver_id)) || null : null,
    planned_start: s.planned_start,
    planned_end: s.planned_end,
    remarks: s.remarks,
    plan_status: s.plan_status,
    plan_note: s.plan_note,
    task_type: s.task_type,
    documents: (docs || []) as StageReview["documents"],
    history: (logs || []) as StageReview["history"],
  });
}

export type CloneMilestonesInput = {
  sourceCaseIds: string[];
  targetProjectId: string;
  targetSubProjectId?: string | null;
  includeStages?: boolean;
  newStartDate?: string | null;
  titleSuffix?: string | null;
};

export type CloneMilestonesResult = {
  clonedCount: number;
  stagesCount: number;
  createdIds: string[];
  targetProjectName: string;
};

function shiftIsoDateByDays(dateStr: string | null | undefined, deltaDays: number): string | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}/.test(dateStr)) return dateStr || null;
  if (!deltaDays) return dateStr.slice(0, 10);
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr.slice(0, 10);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

/** Clones one or many milestones (optionally with child stages & proportional date shift) into a target project. */
export async function cloneLiaisonMilestones(input: CloneMilestonesInput): Promise<Result<CloneMilestonesResult>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");

  const uniqueIds = Array.from(new Set((input.sourceCaseIds || []).filter(Boolean)));
  if (uniqueIds.length === 0) return fail("Select at least one milestone to clone.");
  if (!input.targetProjectId || !inScope(ctx, input.targetProjectId)) {
    return fail("Choose a target project you can work in.");
  }
  if (!(await canLiaison(ctx.userId, "LIAISON_CASE_CREATE", { project_id: input.targetProjectId }))) {
    return fail("Your role cannot create milestones in the selected project.");
  }

  const { data: targetProj, error: projErr } = await supabaseAdmin
    .from("liaison_projects")
    .select("id, name")
    .eq("id", input.targetProjectId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (projErr || !targetProj) return fail("Target project not found.");

  const { data: sources, error: srcErr } = await supabaseAdmin
    .from("liaison_cases")
    .select(
      "id, case_no, title, description, project_id, sub_project_id, liaison_type_id, template_id, company_name, route, owner_id, manager_id, start_date, target_date, end_date, priority"
    )
    .in("id", uniqueIds)
    .eq("is_deleted", false)
    .order("case_no", { ascending: true });

  if (srcErr) return fail(srcErr.message);
  if (!sources || sources.length === 0) return fail("Selected milestones were not found.");

  // Verify caller can view every source milestone's project
  for (const s of sources) {
    if (!inScope(ctx, String(s.project_id))) {
      return fail("You do not have access to one or more selected milestones.");
    }
  }

  // Optional proportional date shift from the earliest selected milestone start_date
  let deltaDays = 0;
  const newStart = (input.newStartDate || "").trim();
  if (newStart && /^\d{4}-\d{2}-\d{2}$/.test(newStart)) {
    const earliest = sources
      .map((s) => s.start_date)
      .filter((d): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}/.test(d)))
      .sort()[0];
    if (earliest) {
      const fromMs = new Date(`${earliest.slice(0, 10)}T00:00:00Z`).getTime();
      const toMs = new Date(`${newStart}T00:00:00Z`).getTime();
      deltaDays = Math.round((toMs - fromMs) / 86400000);
    }
  }

  const includeStages = input.includeStages !== false;
  const stagesBySource = new Map<string, any[]>();
  if (includeStages) {
    const { data: stageRows } = await supabaseAdmin
      .from("liaison_case_stages")
      .select(
        "case_id, seq, name, responsible_party, authority_id, planned_start, planned_end, is_milestone, needs_approval, remarks, owner_id, approver_id, task_type"
      )
      .in("case_id", sources.map((s) => s.id))
      .order("seq", { ascending: true });
    for (const st of stageRows || []) {
      const arr = stagesBySource.get(String(st.case_id)) || [];
      arr.push(st);
      stagesBySource.set(String(st.case_id), arr);
    }
  }

  const suffix = typeof input.titleSuffix === "string" ? input.titleSuffix : "";
  const createdIds: string[] = [];
  let stagesCount = 0;

  for (const s of sources) {
    const shiftedStart = shiftIsoDateByDays(s.start_date, deltaDays);
    const shiftedTarget = shiftIsoDateByDays(s.target_date, deltaDays);
    const shiftedEnd = shiftIsoDateByDays(s.end_date, deltaDays);
    const title = suffix ? `${s.title}${suffix}` : s.title;

    const { data: inserted, error: insErr } = await supabaseAdmin
      .from("liaison_cases")
      .insert({
        title,
        description: s.description || null,
        project_id: input.targetProjectId,
        sub_project_id: nullIfBlank(input.targetSubProjectId),
        liaison_type_id: s.liaison_type_id || null,
        template_id: s.template_id || null,
        company_name: s.company_name || null,
        route: s.route || null,
        owner_id: s.owner_id || ctx.userId,
        manager_id: s.manager_id || null,
        start_date: shiftedStart,
        target_date: shiftedTarget,
        end_date: shiftedEnd,
        status: "Open",
        priority: s.priority || "Medium",
        created_by: ctx.userId,
      })
      .select("id")
      .single();

    if (insErr || !inserted?.id) {
      return fail(insErr?.message || `Failed to clone milestone ${s.case_no}.`);
    }
    createdIds.push(String(inserted.id));

    const srcStages = stagesBySource.get(String(s.id)) || [];
    if (includeStages && srcStages.length > 0) {
      const { error: stInsErr } = await supabaseAdmin.from("liaison_case_stages").insert(
        srcStages.map((st) => ({
          case_id: inserted.id,
          seq: st.seq,
          name: st.name,
          responsible_party: st.responsible_party,
          authority_id: st.authority_id,
          planned_start: shiftIsoDateByDays(st.planned_start, deltaDays),
          planned_end: shiftIsoDateByDays(st.planned_end, deltaDays),
          is_milestone: st.is_milestone,
          needs_approval: st.needs_approval,
          remarks: st.remarks || null,
          owner_id: st.owner_id || null,
          approver_id: st.approver_id || null,
          task_type: st.task_type || null,
          status: "Not started",
        }))
      );
      if (!stInsErr) {
        stagesCount += srcStages.length;
      } else {
        console.warn("[Liaison Clone] Stage insert warning:", stInsErr.message);
      }
    }
  }

  revalidatePath("/liaison");
  revalidatePath("/liaison/milestones");
  revalidatePath("/liaison/timeline");

  return ok({
    clonedCount: createdIds.length,
    stagesCount,
    createdIds,
    targetProjectName: String(targetProj.name),
  });
}

/**
 * Saves an existing milestone's stages, relative date offsets, owners, authorities,
 * approvers, dependencies, and documents as a reusable Saved Route template.
 * Zero new DB tables — reuses liaison_process_templates via saveLiaisonTemplate().
 */
export async function saveMilestoneAsTemplate(
  caseId: string,
  templateName: string
): Promise<Result<{ id: string; name: string; stageCount: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_TEMPLATE_CREATE")) {
    return fail("Your role cannot create saved routes / templates.");
  }
  const cleanName = (templateName || "").trim();
  if (!cleanName) return fail("Enter a template name.");

  const { data: kase, error: kErr } = await supabaseAdmin
    .from("liaison_cases")
    .select("id, case_no, title, description, liaison_type_id, project_id, is_deleted")
    .eq("id", caseId)
    .eq("is_deleted", false)
    .maybeSingle();

  if (kErr || !kase) return fail("Milestone not found.");
  if (!inScope(ctx, kase.project_id)) return fail("You do not have access to this project.");

  const { data: stages, error: sErr } = await supabaseAdmin
    .from("liaison_case_stages")
    .select("id, seq, name, responsible_party, authority_id, owner_id, approver_id, planned_start, planned_end, is_milestone, needs_approval, depends_on_stage_ids")
    .eq("case_id", caseId)
    .order("seq", { ascending: true });

  if (sErr) return fail(sErr.message);
  if (!stages || stages.length === 0) return fail("This milestone has no stages to save as a template.");

  const dayDiff = (fromIso: string, toIso: string): number => {
    const a = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
    const b = new Date(`${toIso.slice(0, 10)}T00:00:00Z`).getTime();
    if (Number.isNaN(a) || Number.isNaN(b)) return 0;
    return Math.round((b - a) / 86400000);
  };

  const datedStarts = stages.map((st) => st.planned_start).filter((d): d is string => Boolean(d)).sort();
  const baseStart = datedStarts[0] || todayIST();
  const seqById = new Map<string, number>();
  stages.forEach((st, idx) => seqById.set(st.id, idx + 1));

  const templateStages: TemplateStageInput[] = stages.map((st, idx) => {
    const ps = st.planned_start ? st.planned_start.slice(0, 10) : null;
    const pe = st.planned_end ? st.planned_end.slice(0, 10) : null;
    const duration = ps && pe && pe >= ps ? Math.min(365, Math.max(1, dayDiff(ps, pe) + 1)) : 1;
    const offset = ps ? Math.min(3650, Math.max(0, dayDiff(baseStart, ps))) : idx;
    const deps = Array.isArray(st.depends_on_stage_ids)
      ? st.depends_on_stage_ids
          .map((depId: string) => seqById.get(depId))
          .filter((n: number | undefined): n is number => typeof n === "number" && n < idx + 1)
      : [];
    return {
      name: st.name || `Stage ${idx + 1}`,
      responsible_party: st.responsible_party || null,
      authority_id: st.authority_id || null,
      default_days: duration,
      start_offset_days: offset,
      unscheduled: false,
      is_milestone: Boolean(st.is_milestone),
      needs_approval: Boolean(st.needs_approval),
      default_owner_id: st.owner_id || null,
      default_approver_id: st.needs_approval ? st.approver_id || null : null,
      depends_on_seqs: deps,
    };
  });

  const { data: docs } = await supabaseAdmin
    .from("liaison_case_documents")
    .select("stage_id, name")
    .eq("case_id", caseId)
    .eq("is_deleted", false);

  const templateDocs: TemplateDocumentInput[] = (docs || [])
    .filter((d) => Boolean(d.name))
    .map((d) => ({
      name: String(d.name),
      stage_seq: d.stage_id ? seqById.get(d.stage_id) || null : null,
    }));

  const saved = await saveLiaisonTemplate({
    name: cleanName,
    description: kase.description || `Saved from milestone ${kase.case_no} (${kase.title})`,
    liaison_type_id: kase.liaison_type_id || null,
    is_active: true,
    stages: templateStages,
    documents: templateDocs,
    risks: [],
  });

  if (!saved.success) return saved;
  return ok({ id: saved.data.id, name: cleanName, stageCount: templateStages.length });
}

/* ------------------------------------------------------------------ */
/* Multi-milestone Pre Defined Templates & Stages Drawer               */
/* ------------------------------------------------------------------ */

export interface DrawerStageRow {
  id: string;
  seq: number;
  name: string;
  status: string;
  responsible_party: string | null;
  owner_id: string | null;
  owner_name: string | null;
  planned_start: string | null;
  planned_end: string | null;
  duration_days: number;
  open_tasks: number;
}

export async function getMilestoneStagesForDrawer(
  caseId: string
): Promise<Result<{ case_id: string; case_no: string; title: string; project_id: string; stages: DrawerStageRow[] }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");

  const { data: kase, error: kErr } = await supabaseAdmin
    .from("liaison_cases")
    .select("id, case_no, title, project_id, is_deleted")
    .eq("id", caseId)
    .eq("is_deleted", false)
    .maybeSingle();

  if (kErr || !kase) return fail("Milestone not found.");
  if (!inScope(ctx, String(kase.project_id))) return fail("You do not have access to this project.");

  const { data: stages, error: sErr } = await supabaseAdmin
    .from("liaison_case_stages")
    .select("id, seq, name, status, responsible_party, owner_id, planned_start, planned_end")
    .eq("case_id", caseId)
    .order("seq", { ascending: true });

  if (sErr) return fail(sErr.message);

  const stageIds = (stages || []).map((s) => String(s.id));
  const ownerIds = [...new Set((stages || []).map((s) => s.owner_id).filter(Boolean).map(String))];

  const [peopleRes, tasksRes] = await Promise.all([
    ownerIds.length
      ? supabaseAdmin.from("user_master").select("id, full_name").in("id", ownerIds)
      : Promise.resolve({ data: [] as { id: string; full_name: string | null }[] }),
    stageIds.length
      ? supabaseAdmin
          .from("liaison_tasks")
          .select("stage_id")
          .in("stage_id", stageIds)
          .eq("is_deleted", false)
          .neq("status", "Done")
      : Promise.resolve({ data: [] as { stage_id: string | null }[] }),
  ]);

  const ownerMap = new Map<string, string>();
  for (const p of peopleRes.data || []) {
    if (p.id && p.full_name) ownerMap.set(String(p.id), String(p.full_name));
  }
  const taskCounts = new Map<string, number>();
  for (const t of tasksRes.data || []) {
    if (t.stage_id) {
      const key = String(t.stage_id);
      taskCounts.set(key, (taskCounts.get(key) || 0) + 1);
    }
  }

  const dayDiff = (a: string | null, b: string | null) => {
    if (!a || !b) return 0;
    const msA = new Date(`${a.slice(0, 10)}T00:00:00Z`).getTime();
    const msB = new Date(`${b.slice(0, 10)}T00:00:00Z`).getTime();
    if (Number.isNaN(msA) || Number.isNaN(msB)) return 0;
    return Math.max(0, Math.round((msB - msA) / 86400000));
  };

  return ok({
    case_id: String(kase.id),
    case_no: String(kase.case_no),
    title: String(kase.title),
    project_id: String(kase.project_id),
    stages: (stages || []).map((s) => ({
      id: String(s.id),
      seq: Number(s.seq) || 0,
      name: String(s.name || ""),
      status: String(s.status || "Open"),
      responsible_party: s.responsible_party ? String(s.responsible_party) : null,
      owner_id: s.owner_id ? String(s.owner_id) : null,
      owner_name: s.owner_id ? ownerMap.get(String(s.owner_id)) || null : null,
      planned_start: s.planned_start ? String(s.planned_start).slice(0, 10) : null,
      planned_end: s.planned_end ? String(s.planned_end).slice(0, 10) : null,
      duration_days: dayDiff(s.planned_start, s.planned_end),
      open_tasks: taskCounts.get(String(s.id)) || 0,
    })),
  });
}

export interface ProjectTemplateMilestonePreview {
  id: string;
  case_no: string;
  title: string;
  owner_name: string | null;
  stage_count: number;
  stages: { seq: number; name: string; duration_days: number; owner_name: string | null }[];
}

export async function getProjectMilestonesForTemplate(
  projectId: string
): Promise<Result<ProjectTemplateMilestonePreview[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!inScope(ctx, projectId)) return fail("You do not have access to this project.");

  const { data: cases, error: cErr } = await supabaseAdmin
    .from("liaison_cases")
    .select("id, case_no, title, owner_id, start_date, created_at")
    .eq("project_id", projectId)
    .eq("is_deleted", false)
    .order("start_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });

  if (cErr) return fail(cErr.message);
  if (!cases || cases.length === 0) return ok([]);

  const caseIds = cases.map((c) => String(c.id));
  const { data: stages, error: sErr } = await supabaseAdmin
    .from("liaison_case_stages")
    .select("case_id, seq, name, owner_id, planned_start, planned_end")
    .in("case_id", caseIds)
    .order("seq", { ascending: true });

  if (sErr) return fail(sErr.message);

  const ownerIds = [
    ...new Set(
      [...cases.map((c) => c.owner_id), ...(stages || []).map((s) => s.owner_id)]
        .filter(Boolean)
        .map(String)
    ),
  ];
  const { data: people } = ownerIds.length
    ? await supabaseAdmin.from("user_master").select("id, full_name").in("id", ownerIds)
    : { data: [] as { id: string; full_name: string | null }[] };
  const ownerMap = new Map<string, string>();
  for (const p of people || []) {
    if (p.id && p.full_name) ownerMap.set(String(p.id), String(p.full_name));
  }

  const dayDiff = (a?: string | null, b?: string | null) => {
    if (!a || !b) return 1;
    const msA = new Date(`${a.slice(0, 10)}T00:00:00Z`).getTime();
    const msB = new Date(`${b.slice(0, 10)}T00:00:00Z`).getTime();
    if (Number.isNaN(msA) || Number.isNaN(msB)) return 1;
    return Math.max(1, Math.round((msB - msA) / 86400000) + 1);
  };

  const stagesByCase = new Map<string, { seq: number; name: string; duration_days: number; owner_name: string | null }[]>();
  for (const st of stages || []) {
    const cid = String(st.case_id);
    const list = stagesByCase.get(cid) || [];
    list.push({
      seq: Number(st.seq) || list.length + 1,
      name: String(st.name || `Stage ${list.length + 1}`),
      duration_days: dayDiff(st.planned_start, st.planned_end),
      owner_name: st.owner_id ? ownerMap.get(String(st.owner_id)) || null : null,
    });
    stagesByCase.set(cid, list);
  }

  return ok(
    cases.map((c) => {
      const list = stagesByCase.get(String(c.id)) || [];
      return {
        id: String(c.id),
        case_no: String(c.case_no),
        title: String(c.title),
        owner_name: c.owner_id ? ownerMap.get(String(c.owner_id)) || null : null,
        stage_count: list.length,
        stages: list,
      };
    })
  );
}

export async function saveProjectAsPreDefinedTemplate(
  projectId: string,
  templateName: string,
  selectedCaseIds?: string[]
): Promise<Result<{ id: string; name: string; milestoneCount: number; stageCount: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_PACK_CREATE")) {
    return fail("Your role cannot create Pre Defined Templates.");
  }
  const cleanName = (templateName || "").trim();
  if (!cleanName) return fail("Enter a template name.");
  if (!inScope(ctx, projectId)) return fail("You do not have access to this project.");

  const { data: project } = await supabaseAdmin
    .from("liaison_projects")
    .select("id, name")
    .eq("id", projectId)
    .maybeSingle();
  if (!project) return fail("Project not found.");

  let casesQuery = supabaseAdmin
    .from("liaison_cases")
    .select("id, case_no, title, liaison_type_id, priority, owner_id, start_date, target_date, end_date, parent_case_id, parent_case_ids, created_at")
    .eq("project_id", projectId)
    .eq("is_deleted", false)
    .order("start_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });

  if (selectedCaseIds && selectedCaseIds.length > 0) {
    casesQuery = casesQuery.in("id", selectedCaseIds);
  }

  const { data: cases, error: cErr } = await casesQuery;

  if (cErr) return fail(cErr.message);
  if (!cases || cases.length === 0) return fail("Select at least one milestone to save.");

  const caseIds = cases.map((c) => String(c.id));
  const { data: allStages, error: sErr } = await supabaseAdmin
    .from("liaison_case_stages")
    .select("case_id, seq, name, responsible_party, authority_id, owner_id, approver_id, needs_approval, planned_start, planned_end")
    .in("case_id", caseIds)
    .order("seq", { ascending: true });

  if (sErr) return fail(sErr.message);

  // Exclusive day difference (end - start), minimum 1 day for durations.
  const dayDiff = (a?: string | null, b?: string | null) => {
    const d = diffDaysIso(a, b);
    return Math.min(365, Math.max(1, d));
  };

  const caseIdToKey = new Map<string, string>();
  const caseById = new Map<string, (typeof cases)[number]>();
  cases.forEach((c, idx) => {
    const cid = String(c.id);
    caseIdToKey.set(cid, `m-${idx + 1}`);
    caseById.set(cid, c);
  });

  const earliestStart = cases
    .map((c) => (c.start_date ? String(c.start_date).slice(0, 10) : ""))
    .filter(Boolean)
    .sort()[0] || todayIST();

  const stagesByCase = new Map<string, PackStageDraft[]>();
  let totalStages = 0;
  for (const st of allStages || []) {
    const cid = String(st.case_id);
    const parentCase = caseById.get(cid);
    const list = stagesByCase.get(cid) || [];
    const offset =
      parentCase?.start_date && st.planned_start
        ? Math.max(0, diffDaysIso(String(parentCase.start_date), String(st.planned_start)))
        : 0;
    list.push({
      key: `s-${cid}-${st.seq}`,
      name: String(st.name || `Stage ${list.length + 1}`),
      responsible_party: String(st.responsible_party || "Internal"),
      authority_id: st.authority_id ? String(st.authority_id) : null,
      owner_id: st.owner_id ? String(st.owner_id) : null,
      duration_days: dayDiff(st.planned_start, st.planned_end),
      start_offset_days: offset,
      needs_approval: Boolean(st.needs_approval),
      approver_id: st.needs_approval && st.approver_id ? String(st.approver_id) : null,
    });
    stagesByCase.set(cid, list);
    totalStages += 1;
  }

  const milestones: PackMilestoneDraft[] = cases.map((c, idx) => {
    const cid = String(c.id);
    const key = `m-${idx + 1}`;
    const stList = stagesByCase.get(cid) || [];
    const fallbackDays = dayDiff(c.start_date, c.end_date || c.target_date);

    const rawParents: string[] = Array.isArray(c.parent_case_ids) && c.parent_case_ids.length > 0
      ? c.parent_case_ids.map((id: unknown) => String(id))
      : c.parent_case_id
        ? [String(c.parent_case_id)]
        : [];
    const seenParentKeys = new Set<string>();
    const parentKeys: string[] = [];
    const validParentEnds: string[] = [];
    for (const pid of rawParents) {
      const pKey = caseIdToKey.get(pid);
      if (!pKey || pKey === key || seenParentKeys.has(pKey)) continue;
      seenParentKeys.add(pKey);
      parentKeys.push(pKey);
      const pCase = caseById.get(pid);
      const pEnd = pCase ? String(pCase.end_date || pCase.target_date || "").slice(0, 10) : "";
      if (pEnd) validParentEnds.push(pEnd);
    }

    const cStart = c.start_date ? String(c.start_date).slice(0, 10) : earliestStart;
    const maxParentEnd = validParentEnds.length > 0 ? validParentEnds.sort().pop()! : null;
    const gapDays = maxParentEnd ? Math.max(0, diffDaysIso(maxParentEnd, cStart)) : 0;
    const startOffsetDays = parentKeys.length === 0 ? Math.max(0, diffDaysIso(earliestStart, cStart)) : 0;

    return {
      key,
      title: String(c.title || `Milestone ${idx + 1}`),
      liaison_type_id: c.liaison_type_id ? String(c.liaison_type_id) : null,
      priority: String(c.priority || "Medium"),
      owner_id: c.owner_id ? String(c.owner_id) : null,
      default_owner_id: c.owner_id ? String(c.owner_id) : null,
      duration_days: effectiveMilestoneDays({ duration_days: fallbackDays, stages: stList }),
      parent_keys: parentKeys,
      gap_days: gapDays,
      start_offset_days: startOffsetDays,
      stages: stList,
    };
  });

  const { data: insertedTpl, error: tplErr } = await supabaseAdmin
    .from("liaison_process_templates")
    .insert({
      name: cleanName,
      description: serializeProjectPack({
        kind: "project_pack",
        source_project_name: String(project.name || ""),
        milestones,
      }),
      liaison_type_id: milestones[0]?.liaison_type_id || null,
      is_active: true,
      updated_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (tplErr || !insertedTpl?.id) {
    return fail(tplErr?.message || "Could not save Pre Defined Template.");
  }

  await writeAudit(ctx, [
    {
      entity_type: "template",
      entity_id: String(insertedTpl.id),
      case_id: null,
      action: "Pre Defined Template created",
      field_label: cleanName,
      new_display: `${milestones.length} milestone${milestones.length === 1 ? "" : "s"} · ${totalStages} stage${totalStages === 1 ? "" : "s"}`,
    },
  ]);

  revalidatePath("/liaison/pre-defined-templates");
  revalidatePath("/liaison/masters/templates");
  revalidatePath("/liaison/milestones");
  revalidatePath("/liaison/milestones/new");
  return ok({
    id: String(insertedTpl.id),
    name: cleanName,
    milestoneCount: milestones.length,
    stageCount: totalStages,
  });
}

export async function applyProjectPackTemplate(input: {
  projectId: string;
  subProjectId?: string | null;
  templateId?: string | null;
  startDate: string;
  milestones: PackMilestoneDraft[];
}): Promise<Result<{ createdCount: number; stageCount: number; firstCaseId: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!hasPerm(ctx, "LIAISON_CASE_CREATE")) {
    return fail("Your role cannot create milestones.");
  }
  if (!inScope(ctx, input.projectId)) return fail("You do not have access to this project.");
  if (!input.milestones || input.milestones.length === 0) {
    return fail("Include at least one milestone to save.");
  }
  const cleanStart = (input.startDate || "").slice(0, 10) || todayIST();
  const scheduled = schedulePackMilestones(cleanStart, input.milestones);

  // Order milestones topologically so parents are always inserted before children.
  const byKey = new Map(scheduled.map((m) => [m.key, m]));
  const ordered: typeof scheduled = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const visit = (key: string) => {
    if (visited.has(key) || visiting.has(key)) return;
    const item = byKey.get(key);
    if (!item) return;
    visiting.add(key);
    for (const pk of item.parent_keys || []) {
      if (byKey.has(pk)) visit(pk);
    }
    visiting.delete(key);
    visited.add(key);
    ordered.push(item);
  };
  for (const m of scheduled) visit(m.key);

  const keyToCreatedId = new Map<string, string>();
  const createdIds: string[] = [];
  let stageCount = 0;
  const [defaultStatus, defaultPriority] = await Promise.all([
    getDefaultLiaisonStatusName(),
    getDefaultLiaisonPriorityName(),
  ]);

  for (const m of ordered) {
    const title = (m.title || "").trim();
    if (!title) continue;

    const mappedParentIds = Array.from(
      new Set(
        (m.parent_keys || [])
          .map((pk) => keyToCreatedId.get(pk))
          .filter((id): id is string => Boolean(id))
      )
    );

    const { data: inserted, error: insErr } = await supabaseAdmin
      .from("liaison_cases")
      .insert({
        title,
        description: null,
        project_id: input.projectId,
        sub_project_id: nullIfBlank(input.subProjectId),
        liaison_type_id: m.liaison_type_id || null,
        template_id: input.templateId || null,
        owner_id: m.owner_id || ctx.userId,
        parent_case_id: mappedParentIds[0] || null,
        parent_case_ids: mappedParentIds,
        start_date: m.planned_start,
        target_date: m.planned_end,
        end_date: m.planned_end,
        status: defaultStatus,
        approval_status: "DRAFT",
        priority: m.priority || defaultPriority,
        created_by: ctx.userId,
      })
      .select("id")
      .single();

    if (insErr || !inserted?.id) {
      return fail(insErr?.message || `Failed to create milestone "${title}".`);
    }
    const createdId = String(inserted.id);
    keyToCreatedId.set(m.key, createdId);
    createdIds.push(createdId);

    if (m.scheduled_stages.length > 0) {
      const { error: stErr } = await supabaseAdmin.from("liaison_case_stages").insert(
        m.scheduled_stages.map((st, sIdx) => ({
          case_id: inserted.id,
          seq: sIdx + 1,
          name: (st.name || `Stage ${sIdx + 1}`).trim(),
          responsible_party: st.responsible_party || "Internal",
          authority_id: st.authority_id || null,
          planned_start: st.planned_start,
          planned_end: st.planned_end,
          is_milestone: false,
          needs_approval: Boolean(st.needs_approval),
          owner_id: st.owner_id || m.owner_id || ctx.userId,
          approver_id: st.needs_approval ? st.approver_id || null : null,
          status: defaultStatus,
        }))
      );
      if (stErr) return fail(stErr.message);
      stageCount += m.scheduled_stages.length;
    }
  }

  if (createdIds.length === 0) return fail("No valid milestones were provided.");

  revalidatePath("/liaison/milestones");
  revalidatePath("/liaison/timeline");
  revalidatePath("/liaison/cases");
  return ok({ createdCount: createdIds.length, stageCount, firstCaseId: createdIds[0] });
}

/* ------------------------------------------------------------------ */
/* Milestone Approvals (Bulk) & Version History                        */
/* ------------------------------------------------------------------ */

export interface PendingApprovalMilestoneRow {
  id: string;
  case_no: string;
  title: string;
  project_id: string;
  project_name: string;
  start_date: string | null;
  target_date: string | null;
  created_by_name: string;
  created_at: string;
  approval_status: string;
  /** 1 = waiting for the requester's L1 manager, 2 = L1 approved, waiting for the L2 manager. */
  approval_level: number;
}

/** Lists milestones currently awaiting approval (scoped to the signed-in user's accessible projects). */
export async function listPendingApprovalMilestones(): Promise<Result<PendingApprovalMilestoneRow[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const { data, error } = await supabaseAdmin
    .from("liaison_cases")
    .select("id, case_no, title, project_id, start_date, target_date, end_date, created_by, created_at, approval_status, approval_level")
    .eq("is_deleted", false)
    .eq("approval_status", "PENDING")
    .order("created_at", { ascending: false });
  if (error) {
    // Graceful fallback if migration has not run yet
    if (/approval_status/.test(error.message)) return ok([]);
    return fail(error.message);
  }
  const canApproveQueue =
    isLiaisonAdminOrManagement(ctx) ||
    hasPerm(ctx, "LIAISON_APPROVE") ||
    hasPerm(ctx, "LIAISON_STAGE_APPROVE");
  const scoped = (data || []).filter(
    (r) =>
      inScope(ctx, String(r.project_id)) &&
      (canApproveQueue || String(r.created_by || "") === ctx.userId)
  );
  if (!scoped.length) return ok([]);

  const projIds = Array.from(new Set(scoped.map((r) => String(r.project_id))));
  const userIds = Array.from(new Set(scoped.map((r) => r.created_by).filter(Boolean).map(String)));
  const [{ data: projs }, { data: users }] = await Promise.all([
    supabaseAdmin.from("liaison_projects").select("id, name").in("id", projIds),
    userIds.length ? supabaseAdmin.from("user_master").select("id, full_name").in("id", userIds) : Promise.resolve({ data: [] as { id: string; full_name: string | null }[] }),
  ]);
  const projName = new Map((projs || []).map((p) => [String(p.id), String(p.name)]));
  const userName = new Map((users || []).map((u) => [String(u.id), String(u.full_name || "Unknown")]));

  return ok(
    scoped.map((r) => ({
      id: String(r.id),
      case_no: String(r.case_no),
      title: String(r.title),
      project_id: String(r.project_id),
      project_name: projName.get(String(r.project_id)) || "—",
      start_date: r.start_date ? String(r.start_date) : null,
      target_date: (r.end_date || r.target_date || null) as string | null,
      created_by_name: r.created_by ? userName.get(String(r.created_by)) || "Unknown" : "Unknown",
      created_at: String(r.created_at),
      approval_status: String(r.approval_status || "PENDING"),
      approval_level: Number((r as Record<string, unknown>).approval_level || 1),
    }))
  );
}

/** Bulk approve or send back newly submitted milestones. Sending back returns them to DRAFT with the remark logged. */
export async function bulkDecideLiaisonMilestones(
  caseIds: string[],
  decision: "APPROVED" | "SEND_BACK",
  note?: string
): Promise<Result<{ updated: number; skipped: number }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  const canApprove =
    isLiaisonAdminOrManagement(ctx) ||
    hasPerm(ctx, "LIAISON_APPROVE") ||
    hasPerm(ctx, "LIAISON_STAGE_APPROVE");
  if (!canApprove) return fail("Your role cannot approve milestones.");

  const uniqueIds = Array.from(new Set(caseIds.filter((x) => UUID_RE.test(String(x)))));
  if (!uniqueIds.length) return fail("Select at least one milestone.");
  const cleanNote = String(note || "").trim();
  if (decision === "SEND_BACK" && !cleanNote) return fail("Give a reason before sending milestones back to Draft.");
  const nextStatus = decision === "APPROVED" ? "APPROVED" : "DRAFT";

  const { data: rows, error: loadErr } = await supabaseAdmin
    .from("liaison_cases")
    .select("id, case_no, title, project_id, owner_id, approval_status, approval_level, approval_requested_by, created_by, project:liaison_projects(name)")
    .in("id", uniqueIds)
    .eq("is_deleted", false);
  if (loadErr) return fail(loadErr.message);

  const isAdmin = isLiaisonAdminOrManagement(ctx);
  let updated = 0;
  let skipped = 0;
  const nowIso = new Date().toISOString();

  for (const r of rows || []) {
    if (!inScope(ctx, String(r.project_id))) {
      skipped += 1;
      continue;
    }
    if (!isAdmin && String(r.created_by || "") === ctx.userId) {
      skipped += 1;
      continue;
    }
    if (String(r.approval_status || "").toUpperCase() !== "PENDING") {
      skipped += 1;
      continue;
    }
    // Two levels (28 Dec 2026): L1 is the requester's manager, L2 their level-2 manager (user settings).
    // L1 approval only hands the milestone to L2; it becomes Approved, and version 1 is made, after L2.
    const level = Number((r as Record<string, unknown>).approval_level || 1) === 2 ? 2 : 1;
    const requesterId = String((r as Record<string, unknown>).approval_requested_by || r.created_by || "");
    const chain = await getRequesterManagerChain(requesterId);
    const levelApprover = level === 1 ? chain.l1Id : chain.l2Id;
    if (!isAdmin && levelApprover && levelApprover !== ctx.userId) {
      skipped += 1;
      continue;
    }
    const toL2 = decision === "APPROVED" && level === 1 && !!chain.l2Id && chain.l2Id !== ctx.userId;
    const { error: upErr } = await supabaseAdmin
      .from("liaison_cases")
      .update(
        toL2
          ? {
              approval_level: 2,
              approval_l1_by: ctx.userId,
              approval_l1_at: nowIso,
              approval_note: cleanNote || "Approved at L1",
              updated_at: nowIso,
            }
          : {
              approval_status: nextStatus,
              approval_level: 1,
              ...(decision === "APPROVED" && level === 1 ? { approval_l1_by: ctx.userId, approval_l1_at: nowIso } : {}),
              ...(decision !== "APPROVED" ? { approval_l1_by: null, approval_l1_at: null } : {}),
              approval_note: cleanNote || (decision === "APPROVED" ? "Approved" : null),
              approved_by: ctx.userId,
              approved_at: nowIso,
              updated_at: nowIso,
            }
      )
      .eq("id", r.id);
    if (upErr) {
      skipped += 1;
      continue;
    }
    if (toL2) {
      await writeAudit(ctx, [
        {
          entity_type: "case",
          entity_id: String(r.id),
          case_id: String(r.id),
          action: "Approved at L1",
          field_label: "Approval status",
          old_display: "Pending L1",
          new_display: "Pending L2",
          reason: cleanNote || null,
        },
      ]);
      try {
        const { dispatchNotification } = await import("@/lib/actions/notifications");
        await dispatchNotification(
          String(chain.l2Id),
          `Milestone waiting for your approval: ${r.case_no}`,
          `${ctx.name} approved "${r.title}" at L1. It now needs your L2 approval.`,
          "/liaison/approvals",
          "LIAISON",
          "LIAISON_EXTENSION_REQUESTED",
          { _disableEmail: false }
        );
      } catch {
        // Non-blocking notification
      }
      updated += 1;
      continue;
    }
    if (decision === "APPROVED") {
      await snapshotMilestoneVersion({
        caseId: String(r.id),
        versionNo: 1,
        reason: cleanNote || "Milestone approved (v1 Baseline)",
        approvedBy: ctx.userId,
        approvedByName: ctx.name,
      });
    }
    await writeAudit(ctx, [
      {
        entity_type: "case",
        entity_id: String(r.id),
        case_id: String(r.id),
        action: decision === "APPROVED" ? "Milestone approved" : "Sent back to Draft",
        field_label: "Approval status",
        old_display: level === 2 ? "Pending L2" : "Pending L1",
        new_display: decision === "APPROVED" ? "APPROVED (v1 Baseline)" : "DRAFT",
        reason: cleanNote || null,
      },
    ]);
    const recipientIds = Array.from(
      new Set([r.owner_id, r.created_by].map((v) => (v ? String(v) : "")).filter((id) => id && id !== ctx.userId))
    );
    if (recipientIds.length) {
      try {
        const { dispatchNotification } = await import("@/lib/actions/notifications");
        const projName = String(((r as Record<string, unknown>).project as { name?: string } | null)?.name || "");
        const eventCode = decision === "APPROVED" ? "LIAISON_MILESTONE_APPROVED" : "LIAISON_MILESTONE_REJECTED";
        const decisionLabel = decision === "APPROVED" ? "Approved (v1 Baseline)" : "Sent back to Draft";
        await Promise.all(
          recipientIds.map((uid) =>
            dispatchNotification(
              uid,
              `Milestone ${decision === "APPROVED" ? "approved" : "sent back to Draft"}: ${r.case_no}`,
              `${ctx.name} ${decision === "APPROVED" ? "approved" : "sent back to Draft"} "${r.title}".${cleanNote ? ` Remark: ${cleanNote}` : ""}`,
              `/liaison/cases/${r.id}`,
              "LIAISON",
              eventCode,
              {
                case_no: String(r.case_no || ""),
                milestone_title: String(r.title || ""),
                project_name: projName,
                decision: decisionLabel,
                approver_name: ctx.name,
                remark: cleanNote || (decision === "APPROVED" ? "Approved" : ""),
                version: decision === "APPROVED" ? "v1" : "",
              }
            )
          )
        );
      } catch {
        // Non-blocking notification
      }
    }
    updated += 1;
  }

  revalidatePath("/liaison/approvals");
  revalidatePath("/liaison/milestones");
  revalidatePath("/liaison/timeline");
  revalidatePath("/liaison/reports");
  return ok({ updated, skipped });
}

/** Returns immutable version history rows for a single milestone (newest first). */
export async function getMilestoneVersions(caseId: string): Promise<Result<MilestoneVersionRow[]>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!UUID_RE.test(String(caseId))) return fail("Invalid milestone id.");
  const { data: c } = await supabaseAdmin.from("liaison_cases").select("id, project_id").eq("id", caseId).eq("is_deleted", false).maybeSingle();
  if (!c || !inScope(ctx, String(c.project_id))) return fail("Milestone not found.");
  return ok(await fetchMilestoneVersionsForCase(caseId));
}

/** Manually submits a DRAFT or REJECTED milestone for approval so it enters the Approvals queue. */
export async function submitLiaisonMilestoneForApproval(caseId: string): Promise<Result<{ approval_status: string }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("You do not have access to Liaison Tracker.");
  if (!UUID_RE.test(String(caseId))) return fail("Invalid milestone id.");
  const { data: c } = await supabaseAdmin
    .from("liaison_cases")
    .select("id, case_no, title, project_id, approval_status, status")
    .eq("id", caseId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!c || !inScope(ctx, String(c.project_id))) return fail("Milestone not found.");
  if (!(await canLiaison(ctx.userId, "LIAISON_CASE_EDIT", { project_id: String(c.project_id) }))) {
    return fail("Your role cannot submit milestones for approval.");
  }
  if (isClosedCaseStatus(c.status)) {
    return fail("Closed or dropped milestones cannot be sent for approval.");
  }
  const cur = String(c.approval_status || "DRAFT").toUpperCase();
  if (cur === "PENDING") return fail("This milestone is already pending approval.");
  if (cur === "APPROVED") return fail("This milestone is already approved.");

  const { error } = await supabaseAdmin
    .from("liaison_cases")
    .update({ approval_status: "PENDING", approval_level: 1, approval_requested_by: ctx.userId, approval_l1_by: null, approval_l1_at: null, updated_at: new Date().toISOString() })
    .eq("id", caseId);
  if (error) return fail(error.message);

  revalidatePath("/liaison/milestones");
  revalidatePath(`/liaison/cases/${caseId}`);
  revalidatePath("/liaison/approvals");
  return ok({ approval_status: "PENDING" });
}
