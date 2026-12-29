"use server";

/**
 * Liaison Tracker: Org structure. Who sees and changes what is decided in lib/liaison/org-rules.ts.
 * People are read in one go and open stages in another; nothing is read per person.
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
import { formatTenantDate, todayIST } from "@/lib/utils/date-utils";
import { canChangeManagers, canEditDescription, canSeeEveryone, canViewAs, cleanDescription, visiblePeople, type OrgPerson, type OrgRow, type OrgViewer } from "@/lib/liaison/org-rules";

type Result<T = undefined> = { success: true; data: T } | { success: false; error: string };
const ok = <T,>(data: T): Result<T> => ({ success: true, data });
const fail = (error: string): Result<never> => ({ success: false, error });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PATH = "/liaison/org-structure";
const LOAD_ERROR = "The org structure could not be loaded. Try again, or contact IT support.";
const NOT_VISIBLE = "This person is not in your reporting line.";

export interface OrgStructure {
  /** Whose view this is: the signed-in person, or the one the Super Admin chose under "View as". */
  viewer: OrgViewer;
  /** The signed-in person. */
  meId: string;
  people: OrgPerson[];
  /** Super Admin only: everyone whose view can be opened. */
  viewAs: { id: string; name: string; role: string }[] | null;
  /** The viewer may open the Timeline, where the open stages are listed. */
  canOpenTimeline: boolean;
}

export interface OrgStageRow {
  id: string;
  name: string;
  milestone: string;
  href: string;
  due: string;
  daysLate: number;
}

export interface OrgManagerChange {
  id: number;
  from: string | null;
  to: string | null;
  by: string;
  when: string;
}

export interface OrgPersonDetails {
  stages: OrgStageRow[];
  /** Super Admin only, newest first. */
  changes: OrgManagerChange[];
  /** Super Admin only: the second approver (Level 2 manager), which a new manager does not change. */
  secondApprover: string | null;
}

const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

type Who = { projectIds: string[] | null; viewer: OrgViewer; meId: string; canOpenTimeline: boolean };

/** The signed-in person. Every save uses this one, never the "View as" choice. */
async function viewerContext(): Promise<Who | null> {
  const res = await getLiaisonContext();
  if (!res.success) return null;
  const { permissions, userId, projectIds } = res.data;
  const may = (p: LiaisonPermission) => permissions.includes(p) || permissions.includes("LIAISON_MANAGE");
  if (!may("LIAISON_ORG_VIEW")) return null;
  return { projectIds, viewer: { id: userId, isSuperAdmin: await isSuperAdmin(userId) }, meId: userId, canOpenTimeline: may("LIAISON_TIMELINE_VIEW") };
}

/** For reading only: the page as the chosen person sees it, with their projects and their reporting line. */
async function readerContext(viewAs?: string | null): Promise<Result<Who>> {
  const who = await viewerContext();
  if (!who) return fail("You do not have access to the org structure.");
  if (!viewAs || viewAs === who.meId) return ok(who);
  if (!canViewAs(who.viewer)) return fail("Only the Super Admin can view this page as someone else.");
  if (!UUID_RE.test(viewAs)) return fail("Choose a person from the list.");
  const [target, role, superAdmin, mayOpen, canOpenTimeline] = await Promise.all([
    assertUsersHaveModuleAccess("LIAISON", [viewAs], { includeSuperAdmins: true, label: "This person" }),
    getModuleRole(viewAs, "LIAISON"),
    isSuperAdmin(viewAs),
    canLiaison(viewAs, "LIAISON_ORG_VIEW"),
    canLiaison(viewAs, "LIAISON_TIMELINE_VIEW"),
  ]);
  if (!target.ok || !mayOpen) return fail("This person can't open Org structure, so there is nothing to show.");
  return ok({ projectIds: superAdmin ? null : liaisonProjectIds(role?.scope), viewer: { id: viewAs, isSuperAdmin: superAdmin }, meId: who.meId, canOpenTimeline });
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

/** Everyone with Liaison access, plus any manager above them, so that a line is never broken. */
async function readPeople(viewerId: string): Promise<OrgRow[]> {
  const [scoped, registry] = await Promise.all([getModuleScopedUsers("LIAISON", { includeSuperAdmins: true, limit: 2000 }), getModuleRoleRegistry()]);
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
  return Array.from(rows.values())
    .map((u) => ({
      id: u.id,
      name: u.full_name || u.email || "—",
      title: one(u.designation)?.name || u.job_title || roleName(u),
      role: roleName(u),
      description: u.short_description || null,
      // A picture saved inside the row itself would be sent for everyone at once, so initials are shown instead
      photo: u.profile_photo && u.profile_photo.length < 1000 ? u.profile_photo : null,
      managerId: u.manager_id,
      active: u.is_active !== false && u.is_deleted !== true,
      hasAccess: members.has(u.id),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

type StageRow = {
  id: string;
  name: string;
  status: string | null;
  planned_end: string;
  owner_id: string | null;
  kase: { id: string; case_no: string; title: string; owner_id: string | null } | null;
};

/** Open milestone stages in the viewer's projects, counted the same way as the Liaison dashboard. */
async function openStages(ctx: Pick<Who, "projectIds">, ownerId?: string): Promise<(StageRow & { owner: string })[]> {
  if (ctx.projectIds && !ctx.projectIds.length) return [];
  const read = async (who: "all" | "stage" | "milestone") => {
    const out: StageRow[] = [];
    for (let from = 0; ; from += 1000) {
      let q = supabaseAdmin
        .from("liaison_case_stages")
        .select("id, name, status, planned_end, owner_id, kase:liaison_cases!inner(id, case_no, title, owner_id, project_id, is_deleted)")
        .eq("kase.is_deleted", false)
        .not("planned_end", "is", null);
      if (ctx.projectIds) q = q.in("kase.project_id", ctx.projectIds);
      if (who === "stage") q = q.eq("owner_id", ownerId!);
      if (who === "milestone") q = q.is("owner_id", null).eq("kase.owner_id", ownerId!);
      const { data, error } = await q.order("id").range(from, from + 999);
      if (error) throw new Error(error.message);
      out.push(...((data || []) as unknown as StageRow[]).map((s) => ({ ...s, kase: one(s.kase) })));
      if (!data || data.length < 1000) return out;
    }
  };
  const [statuses, ...parts] = await Promise.all([getLiaisonMasterStatuses(), ...(ownerId ? [read("stage"), read("milestone")] : [read("all")])]);
  const done = new Set(["done", "skipped", ...statuses.filter((m) => m.category === "Done").map((m) => m.name.toLowerCase())]);
  return parts
    .flat()
    .filter((s) => s.kase && !done.has(String(s.status || "").toLowerCase()))
    .map((s) => ({ ...s, owner: String(s.owner_id || s.kase!.owner_id || "") }));
}

export async function getLiaisonOrg(viewAs?: string | null): Promise<Result<OrgStructure>> {
  try {
    const reader = await readerContext(viewAs);
    if (!reader.success) return reader;
    const who = reader.data;
    const [rows, stages] = await Promise.all([readPeople(who.viewer.id), openStages(who)]);
    const people = visiblePeople(who.viewer, rows);
    const today = todayIST();
    const work = new Map<string, { open: number; late: number; first: (typeof stages)[number] }>();
    for (const s of stages) {
      const w = work.get(s.owner) || { open: 0, late: 0, first: s };
      w.open += 1;
      if (s.planned_end < today) w.late += 1;
      if (s.planned_end < w.first.planned_end) w.first = s;
      work.set(s.owner, w);
    }
    // Numbers only for the viewer's own team, never for the managers above
    for (const p of people) {
      if (p.side !== "team") continue;
      const w = work.get(p.id);
      p.open = w?.open ?? 0;
      p.late = w?.late ?? 0;
      p.current = w ? { name: w.first.name, milestone: w.first.kase!.case_no } : null;
    }
    // Only the Super Admin gets here with a choice, or as themselves
    const choosing = who.viewer.id !== who.meId || canViewAs(who.viewer);
    return ok({
      viewer: who.viewer,
      meId: who.meId,
      people,
      viewAs: choosing ? rows.filter((r) => r.active && r.hasAccess).map((r) => ({ id: r.id, name: r.name, role: r.role || "Liaison Tracker" })) : null,
      canOpenTimeline: who.canOpenTimeline,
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
    if (!canSeeEveryone(who.viewer) && personId !== who.viewer.id) {
      const person = visiblePeople(who.viewer, await readPeople(who.viewer.id)).find((p) => p.id === personId);
      if (person?.side !== "team") return fail(NOT_VISIBLE);
    }
    const showsChanges = canChangeManagers(who.viewer);
    const [stages, history, user] = await Promise.all([
      openStages(who, personId),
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
      stages: stages
        .map((s) => ({
          id: s.id,
          name: s.name,
          milestone: `${s.kase!.case_no} · ${s.kase!.title}`,
          href: `/liaison/cases/${s.kase!.id}`,
          due: formatTenantDate(s.planned_end),
          daysLate: Math.max(0, diffCalendarDays(s.planned_end, today)),
          end: s.planned_end,
        }))
        .sort((a, b) => a.end.localeCompare(b.end) || a.name.localeCompare(b.name))
        .map(({ end: _end, ...s }) => s),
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

export async function saveLiaisonDescription(personId: string, text: string): Promise<Result<string | null>> {
  const who = await viewerContext();
  if (!who) return fail("You do not have access to the org structure.");
  if (!UUID_RE.test(personId) || !canEditDescription(who.viewer, personId)) return fail("You can edit only your own description.");
  const clean = cleanDescription(text);
  if (!clean.ok) return fail(clean.error);
  const { data, error } = await supabaseAdmin
    .from("user_master")
    .update({ short_description: clean.value, updated_at: new Date().toISOString() })
    .eq("id", personId)
    .eq("is_deleted", false)
    .select("id");
  if (error || !data?.length) return fail("The description could not be saved. Try again.");
  revalidatePath(PATH);
  return ok(clean.value);
}
