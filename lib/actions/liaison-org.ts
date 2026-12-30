"use server";

/**
 * Liaison Tracker: Org structure. Who sees and changes what is decided in lib/liaison/org-rules.ts.
 * People are read in one go and milestones in another; nothing is read per person.
 */

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getLiaisonContext } from "@/lib/actions/liaison";
import type { LiaisonPermission } from "@/lib/permissions/modules/liaison";
import { getLiaisonMasterStatuses } from "@/lib/liaison/masters";
import { getModuleRole, getModuleRoleRegistry, isSuperAdmin } from "@/lib/permissions/module-access";
import { canLiaison } from "@/lib/permissions/modules/liaison";
import { liaisonProjectIds } from "@/lib/liaison/project-scope";
import { assertUsersHaveModuleAccess, getModuleScopedUsers } from "@/lib/permissions/module-users";
import { MANAGER_LOCKED_MESSAGE, setUserManager } from "@/lib/users/manager";
import { diffCalendarDays } from "@/lib/liaison/constants";
import { countWork, isStageDone, workOf, type MilestoneState, type WorkMilestone } from "@/lib/liaison/org-work";
import { splitActivitySessions } from "@/lib/liaison/session-notes";
import { formatTenantDate, todayIST, toISTDateString } from "@/lib/utils/date-utils";
import { canChangeManagers, canChooseShown, canEditDescription, canSeeWork, canViewAs, cleanDescription, notShown, visiblePeople, type OrgPerson, type OrgRow, type OrgViewer } from "@/lib/liaison/org-rules";

type Result<T = undefined> = { success: true; data: T } | { success: false; error: string };
const ok = <T,>(data: T): Result<T> => ({ success: true, data });
const fail = (error: string): Result<never> => ({ success: false, error });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PATH = "/liaison/org-structure";
const LOAD_ERROR = "The org structure could not be loaded. Try again, or contact IT support.";
const NOT_VISIBLE = "You can't see this person's work.";
const RECENT_ACTIVITIES = 5;

export interface OrgStructure {
  /** Whose view this is: the signed-in person, or the one the Super Admin chose under "View as". */
  viewer: OrgViewer;
  /** The signed-in person. */
  meId: string;
  people: OrgPerson[];
  /** Super Admin only: everyone whose view can be opened. */
  viewAs: { id: string; name: string; role: string }[] | null;
  /** The viewer may choose who is shown. False until the database script for it has been run. */
  canChooseShown: boolean;
  /** The viewer may open the Timeline, so they also see the work of people outside their team. */
  canOpenTimeline: boolean;
  /** The work shown covers only some projects. */
  someProjects: boolean;
}

export interface OrgStageRow {
  id: string;
  name: string;
  status: string;
  dates: string;
  done: boolean;
  daysLate: number;
}

export interface OrgMilestoneRow {
  id: string;
  title: string;
  project: string;
  status: string;
  state: MilestoneState;
  href: string;
  dates: string;
  daysLate: number;
  closedOn: string | null;
  /** False when only a stage in it is theirs. */
  owns: boolean;
  /** Only this person's stages. */
  stages: OrgStageRow[];
}

export interface OrgActivityRow {
  id: string;
  date: string;
  /** The project, and the milestone when there is one. */
  about: string;
  text: string;
}

export interface OrgManagerChange {
  id: number;
  from: string | null;
  to: string | null;
  by: string;
  when: string;
}

export interface OrgPersonDetails {
  milestones: OrgMilestoneRow[];
  /** Newest first. Null when the viewer may not open the Activity Report. */
  activities: OrgActivityRow[] | null;
  /** Super Admin only, newest first. */
  changes: OrgManagerChange[];
  /** Super Admin only: the second approver (Level 2 manager), which a new manager does not change. */
  secondApprover: string | null;
}

const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

type Who = { projectIds: string[] | null; viewer: OrgViewer; meId: string; canOpenTimeline: boolean; canOpenReports: boolean };

/** The signed-in person. Every save uses this one, never the "View as" choice. */
async function viewerContext(): Promise<Who | null> {
  const res = await getLiaisonContext();
  if (!res.success) return null;
  const { permissions, userId, projectIds } = res.data;
  const may = (p: LiaisonPermission) => permissions.includes(p) || permissions.includes("LIAISON_MANAGE");
  if (!may("LIAISON_ORG_VIEW")) return null;
  return { projectIds, viewer: { id: userId, isSuperAdmin: await isSuperAdmin(userId) }, meId: userId, canOpenTimeline: may("LIAISON_TIMELINE_VIEW"), canOpenReports: may("LIAISON_REPORT_VIEW") };
}

/** For reading only: the page as the chosen person sees it, with their projects and their reporting line. */
async function readerContext(viewAs?: string | null): Promise<Result<Who>> {
  const who = await viewerContext();
  if (!who) return fail("You do not have access to the org structure.");
  if (!viewAs || viewAs === who.meId) return ok(who);
  if (!canViewAs(who.viewer)) return fail("Only the Super Admin can view this page as someone else.");
  if (!UUID_RE.test(viewAs)) return fail("Choose a person from the list.");
  const [target, role, superAdmin, mayOpen, canOpenTimeline, canOpenReports] = await Promise.all([
    assertUsersHaveModuleAccess("LIAISON", [viewAs], { includeSuperAdmins: true, label: "This person" }),
    getModuleRole(viewAs, "LIAISON"),
    isSuperAdmin(viewAs),
    canLiaison(viewAs, "LIAISON_ORG_VIEW"),
    canLiaison(viewAs, "LIAISON_TIMELINE_VIEW"),
    canLiaison(viewAs, "LIAISON_REPORT_VIEW"),
  ]);
  if (!target.ok || !mayOpen) return fail("This person can't open Org structure, so there is nothing to show.");
  return ok({ projectIds: superAdmin ? null : liaisonProjectIds(role?.scope), viewer: { id: viewAs, isSuperAdmin: superAdmin }, meId: who.meId, canOpenTimeline, canOpenReports });
}

type UserRow = {
  id: string;
  full_name: string | null;
  email: string | null;
  profile_photo: string | null;
  job_title: string | null;
  short_description: string | null;
  manager_id: string | null;
  is_active: boolean | null;
  is_deleted: boolean | null;
  designation: { name: string } | { name: string }[] | null;
  role: { code: string; name: string } | { code: string; name: string }[] | null;
};

async function readUsers(ids: string[]): Promise<UserRow[]> {
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += 150) parts.push(ids.slice(i, i + 150));
  const results = await Promise.all(
    parts.map((part) =>
      supabaseAdmin
        .from("user_master")
        .select("id, full_name, email, profile_photo, job_title, short_description, manager_id, is_active, is_deleted, designation:designations!fk_user_master_designation(name), role:role_id(code, name)")
        .in("id", part)
    )
  );
  const bad = results.find((r) => r.error);
  if (bad?.error) throw new Error(bad.error.message);
  return results.flatMap((r) => (r.data || []) as unknown as UserRow[]);
}

/** People chosen not to be shown on this page. Null while the table does not exist yet. */
async function readHidden(): Promise<Set<string> | null> {
  const { data, error } = await supabaseAdmin.from("liaison_org_hidden").select("user_id");
  if (error?.code === "42P01" || error?.code === "PGRST205") return null;
  if (error) throw new Error(error.message);
  return new Set((data || []).map((r) => String(r.user_id)));
}

/** Everyone with Liaison access, plus any manager above them, so that a line is never broken. */
async function readPeople(viewerId: string): Promise<{ rows: OrgRow[]; hiding: boolean }> {
  const [hidden, scoped, registry] = await Promise.all([readHidden(), getModuleScopedUsers("LIAISON", { includeSuperAdmins: true, limit: 2000 }), getModuleRoleRegistry()]);
  const members = new Map(scoped.map((u) => [u.id, u.role_code]));
  if (!members.has(viewerId)) members.set(viewerId, null);
  const roleName = (u: UserRow) => {
    const main = one(u.role);
    if (/^(ROLE_)?SUPER_ADMIN$/i.test(main?.code || "") || members.get(u.id) === "SUPER_ADMIN") return "Super Admin";
    return registry.get(`LIAISON:${members.get(u.id)}`)?.name || null;
  };
  const rows = new Map<string, UserRow>();
  // Each round goes one level up, and only for managers not read yet
  for (let need = Array.from(members.keys()); need.length; ) {
    for (const u of await readUsers(need)) rows.set(u.id, u);
    const asked = new Set(need);
    need = Array.from(new Set(Array.from(rows.values()).map((u) => u.manager_id).filter((id): id is string => Boolean(id) && !rows.has(id!) && !asked.has(id!))));
  }
  const people = Array.from(rows.values())
    .map((u) => ({
      id: u.id,
      name: u.full_name || u.email || "—",
      title: one(u.designation)?.name || u.job_title || null,
      role: roleName(u),
      description: u.short_description || null,
      // A picture saved inside the row itself would be sent for everyone at once, so initials are shown instead
      photo: u.profile_photo && u.profile_photo.length < 1000 ? u.profile_photo : null,
      managerId: u.manager_id,
      active: u.is_active !== false && u.is_deleted !== true,
      hasAccess: members.has(u.id),
      hidden: hidden?.has(u.id) ?? false,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { rows: people, hiding: hidden !== null };
}

async function readAll(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data || []) as Record<string, unknown>[]));
    if (!data || data.length < 1000) return out;
  }
}

const text = (v: unknown) => (v ? String(v) : null);

/** Every milestone in the viewer's projects with its stages, and the status names that count as done. */
async function readWork(ctx: Pick<Who, "projectIds">): Promise<{ milestones: WorkMilestone[]; done: Set<string> }> {
  if (ctx.projectIds && !ctx.projectIds.length) return { milestones: [], done: new Set() };
  const [statuses, cases, stages] = await Promise.all([
    getLiaisonMasterStatuses(),
    readAll((from, to) => {
      let q = supabaseAdmin.from("liaison_cases").select("id, case_no, title, status, owner_id, start_date, target_date, closed_at, project:liaison_projects(name)").eq("is_deleted", false);
      if (ctx.projectIds) q = q.in("project_id", ctx.projectIds);
      return q.order("id").range(from, to);
    }),
    readAll((from, to) => {
      let q = supabaseAdmin
        .from("liaison_case_stages")
        .select("id, case_id, seq, name, status, planned_start, planned_end, owner_id, kase:liaison_cases!inner(project_id, is_deleted)")
        .eq("kase.is_deleted", false);
      if (ctx.projectIds) q = q.in("kase.project_id", ctx.projectIds);
      return q.order("case_id").order("seq").order("id").range(from, to);
    }),
  ]);
  const milestones = new Map<string, WorkMilestone>();
  for (const c of cases)
    milestones.set(String(c.id), {
      id: String(c.id),
      no: String(c.case_no || ""),
      title: String(c.title || ""),
      project: one(c.project as { name: string } | { name: string }[] | null)?.name || "—",
      status: String(c.status || ""),
      ownerId: text(c.owner_id),
      start: text(c.start_date),
      end: text(c.target_date),
      closedOn: c.closed_at ? toISTDateString(String(c.closed_at)) || null : null,
      stages: [],
    });
  for (const s of stages)
    milestones.get(String(s.case_id))?.stages.push({ id: String(s.id), name: String(s.name || ""), status: String(s.status || "Not started"), start: text(s.planned_start), end: text(s.planned_end), ownerId: text(s.owner_id) });
  return { milestones: Array.from(milestones.values()), done: new Set(statuses.filter((m) => m.category === "Done").map((m) => m.name.trim().toLowerCase())) };
}

const datesText = (start: string | null, end: string | null) => (start || end ? `${start ? formatTenantDate(start) : "No start date"} – ${end ? formatTenantDate(end) : "no end date"}` : "No dates");
const daysPast = (end: string | null, today: string) => (end ? Math.max(0, diffCalendarDays(end, today)) : 0);

/** The person's latest activities in the viewer's projects, as the Activity Report shows them. */
async function recentActivities(ctx: Pick<Who, "projectIds">, personId: string): Promise<OrgActivityRow[]> {
  if (ctx.projectIds && !ctx.projectIds.length) return [];
  let q = supabaseAdmin
    .from("liaison_daily_work_logs")
    .select("id, log_date, activity_title, activity_type, notes, first_half_log, second_half_log, kase:liaison_cases(title), project:liaison_projects(name)")
    .eq("is_deleted", false)
    .eq("user_id", personId);
  if (ctx.projectIds) q = q.in("project_id", ctx.projectIds);
  const { data, error } = await q.order("log_date", { ascending: false }).order("id").limit(RECENT_ACTIVITIES);
  if (error) throw new Error(error.message);
  return (data || []).map((a) => {
    const s = splitActivitySessions(a);
    const parts = [[s.h1_kind, s.h1_note], [s.h2_kind, s.h2_note], [s.fd_kind, s.fd_note]].filter(([kind, note]) => kind || note).map(([kind, note]) => [kind, note].filter(Boolean).join(": "));
    const project = one(a.project as { name: string } | { name: string }[] | null)?.name;
    const milestone = one(a.kase as { title: string } | { title: string }[] | null)?.title;
    return { id: String(a.id), date: formatTenantDate(a.log_date), about: [project, milestone].filter(Boolean).join(", ") || "—", text: parts.join(" · ") || "—" };
  });
}

export async function getLiaisonOrg(viewAs?: string | null): Promise<Result<OrgStructure>> {
  try {
    const reader = await readerContext(viewAs);
    if (!reader.success) return reader;
    const who = reader.data;
    const [{ rows, hiding }, { milestones, done }] = await Promise.all([readPeople(who.viewer.id), readWork(who)]);
    const people = visiblePeople(who.viewer, rows);
    const work = countWork(milestones, todayIST(), done);
    for (const p of people) {
      if (!canSeeWork(who.viewer, p.side, who.canOpenTimeline)) continue;
      const w = work.get(p.id);
      p.milestones = w?.milestones ?? 0;
      p.stages = w?.stages ?? 0;
      p.late = w?.late ?? 0;
      p.current = w?.current ?? null;
    }
    // Only the Super Admin gets here with a choice, or as themselves
    const choosing = who.viewer.id !== who.meId || canViewAs(who.viewer);
    return ok({
      viewer: who.viewer,
      meId: who.meId,
      people,
      viewAs: choosing ? rows.filter((r) => r.active && r.hasAccess).map((r) => ({ id: r.id, name: r.name, role: r.role || "Liaison Tracker" })) : null,
      canChooseShown: hiding && canChooseShown(who.viewer),
      canOpenTimeline: who.canOpenTimeline,
      someProjects: who.projectIds !== null,
    });
  } catch (e) {
    console.error("[getLiaisonOrg]", e);
    return fail(LOAD_ERROR);
  }
}

export async function getLiaisonOrgPerson(personId: string, viewAs?: string | null): Promise<Result<OrgPersonDetails>> {
  try {
    if (!UUID_RE.test(personId)) return fail(NOT_VISIBLE);
    const reader = await readerContext(viewAs);
    if (!reader.success) return reader;
    const who = reader.data;
    if (!who.viewer.isSuperAdmin && personId !== who.viewer.id) {
      const person = visiblePeople(who.viewer, (await readPeople(who.viewer.id)).rows).find((p) => p.id === personId);
      if (!person || !canSeeWork(who.viewer, person.side, who.canOpenTimeline)) return fail(NOT_VISIBLE);
    }
    const showsChanges = canChangeManagers(who.viewer);
    const [work, activities, history, user] = await Promise.all([
      readWork(who),
      who.canOpenReports ? recentActivities(who, personId) : null,
      showsChanges
        ? supabaseAdmin.from("user_manager_history").select("id, old_manager_id, new_manager_id, changed_by, source, changed_at").eq("user_id", personId).order("id", { ascending: false }).limit(20)
        : null,
      showsChanges ? supabaseAdmin.from("user_master").select("level2_manager_id").eq("id", personId).maybeSingle() : null,
    ]);
    if (history?.error) throw new Error(history.error.message);
    const rows = history?.data || [];
    const secondId = (user?.data?.level2_manager_id as string | null) || null;
    const ids = Array.from(new Set([secondId, ...rows.flatMap((h) => [h.old_manager_id, h.new_manager_id, h.changed_by])].filter(Boolean))) as string[];
    const { data: names } = ids.length ? await supabaseAdmin.from("user_master").select("id, full_name").in("id", ids) : { data: [] };
    const nameOf = new Map((names || []).map((n) => [String(n.id), String(n.full_name || "Unknown")]));
    const name = (id: unknown) => (id ? nameOf.get(String(id)) || "Unknown" : null);
    const today = todayIST();
    return ok({
      milestones: workOf(personId, work.milestones, today, work.done).map((m) => ({
        id: m.id,
        title: m.title,
        project: m.project,
        status: m.status,
        state: m.state,
        href: `/liaison/cases/${m.id}`,
        dates: datesText(m.start, m.end),
        daysLate: m.state === "late" ? daysPast(m.end, today) : 0,
        closedOn: m.closedOn ? formatTenantDate(m.closedOn) : null,
        owns: m.ownerId === personId,
        stages: m.stages.map((s) => {
          const finished = m.state === "closed" || isStageDone(s.status, work.done);
          return { id: s.id, name: s.name, status: s.status, dates: datesText(s.start, s.end), done: finished, daysLate: finished ? 0 : daysPast(s.end, today) };
        }),
      })),
      activities,
      changes: rows.map((h) => ({
        id: Number(h.id),
        from: name(h.old_manager_id),
        to: name(h.new_manager_id),
        by: name(h.changed_by) || (h.source === "microsoft" ? "Microsoft sync" : "Not recorded"),
        when: formatTenantDate(h.changed_at, { withTime: true }),
      })),
      secondApprover: name(secondId),
    });
  } catch (e) {
    console.error("[getLiaisonOrgPerson]", e);
    return fail("These details could not be loaded. Try again.");
  }
}

function refreshPages() {
  revalidatePath(PATH);
  revalidatePath("/users");
}

/** Super Admin only. `expectedManagerId` is the saved manager the page was showing. */
export async function setLiaisonManager(input: { personId: string; managerId: string | null; expectedManagerId: string | null }): Promise<Result> {
  const who = await viewerContext();
  if (!who) return fail("You do not have access to the org structure.");
  if (!canChangeManagers(who.viewer)) return fail(MANAGER_LOCKED_MESSAGE);
  const { personId, managerId, expectedManagerId } = input;
  if (![personId, managerId, expectedManagerId].every((id) => id === null || UUID_RE.test(String(id))) || !personId) return fail("Choose a person from the list.");
  const [target, person] = await Promise.all([
    assertUsersHaveModuleAccess("LIAISON", [managerId], { includeSuperAdmins: true, label: "The new manager" }),
    supabaseAdmin.from("user_master").select("id").eq("id", personId).eq("is_active", true).eq("is_deleted", false).maybeSingle(),
  ]);
  if (!target.ok) return fail("Choose an active person with Liaison Tracker access as the manager.");
  if (!person.data) return fail("This person is no longer active.");
  const res = await setUserManager({ userId: personId, managerId, actorId: who.viewer.id, source: "org_structure", expectedManagerId });
  if (!res.ok) return fail(res.error);
  refreshPages();
  return ok(undefined);
}

/**
 * Puts back the manager from before the person's latest change. Only the Super Admin who made that
 * change can undo it, and only while it is still the latest. Undoing is kept in the history too.
 */
export async function undoLiaisonManagerChange(personId: string): Promise<Result> {
  const who = await viewerContext();
  if (!who) return fail("You do not have access to the org structure.");
  if (!canChangeManagers(who.viewer)) return fail(MANAGER_LOCKED_MESSAGE);
  if (!UUID_RE.test(personId)) return fail("Choose a person from the list.");
  const { data: last, error } = await supabaseAdmin
    .from("user_manager_history")
    .select("old_manager_id, new_manager_id, changed_by, source")
    .eq("user_id", personId)
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !last || last.changed_by !== who.viewer.id || last.source !== "org_structure") return fail("This change can no longer be undone here. Choose the manager again.");
  const res = await setUserManager({ userId: personId, managerId: last.old_manager_id, actorId: who.viewer.id, source: "undo", expectedManagerId: last.new_manager_id });
  if (!res.ok) return fail(res.error);
  refreshPages();
  return ok(undefined);
}

/**
 * Shows or hides a person on this page, and with them everyone under them. Super Admin only.
 * Nothing else changes: their access, managers, milestones and approvals stay as they are.
 */
export async function setLiaisonOrgShown(personId: string, shown: boolean): Promise<Result> {
  const who = await viewerContext();
  if (!who) return fail("You do not have access to the org structure.");
  if (!canChooseShown(who.viewer)) return fail("Only the Super Admin can choose who is shown.");
  if (!UUID_RE.test(personId)) return fail("Choose a person from the list.");
  try {
    const { rows, hiding } = await readPeople(who.viewer.id);
    if (!hiding) return fail("Run the database script for this first.");
    if (!shown) {
      const after = visiblePeople(who.viewer, rows.map((r) => (r.id === personId ? { ...r, hidden: true } : r)));
      if (!after.some((p) => p.id === personId)) return fail("This person is no longer active.");
      if (notShown(after).size === after.length) return fail("At least one person has to stay in the structure.");
    }
    const { error } = shown
      ? await supabaseAdmin.from("liaison_org_hidden").delete().eq("user_id", personId)
      : await supabaseAdmin.from("liaison_org_hidden").upsert({ user_id: personId, hidden_by: who.viewer.id, hidden_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
  } catch (e) {
    console.error("[setLiaisonOrgShown]", e);
    return fail("This choice could not be saved. Try again.");
  }
  revalidatePath(PATH);
  return ok(undefined);
}

export async function saveLiaisonDescription(personId: string, text: string): Promise<Result<string | null>> {
  const who = await viewerContext();
  if (!who) return fail("You do not have access to the org structure.");
  if (!UUID_RE.test(personId) || !canEditDescription(who.viewer, personId)) return fail("You can edit only your own description.");
  const value = cleanDescription(text);
  const { data, error } = await supabaseAdmin
    .from("user_master")
    .update({ short_description: value, updated_at: new Date().toISOString() })
    .eq("id", personId)
    .eq("is_deleted", false)
    .select("id");
  // The 70 character limit of the database goes with the script of 30 Dec 2026
  if (error?.code === "23514") return fail("Longer descriptions need the latest database script. Ask your administrator to run it.");
  if (error || !data?.length) return fail("The description could not be saved. Try again.");
  revalidatePath(PATH);
  return ok(value);
}
