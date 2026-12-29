"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getSessionUser } from "@/lib/permissions/authorize";
import { getModuleRole, isSuperAdmin } from "@/lib/permissions/module-access";
import { canLiaison } from "@/lib/permissions/modules/liaison";
import { getApprovalLevels } from "@/lib/liaison/approval-chain";
import { isClosedCaseStatus } from "@/lib/liaison/constants";
import { isClosedStageStatus } from "@/lib/liaison/schedule-batch";
import { liaisonProjectIds } from "@/lib/liaison/project-scope";
import { getOpenEscalationMarks } from "@/lib/liaison/escalations";
import {
  ESCALATION_TEXT_MAX,
  canReadEscalation,
  escalationLink,
  escalationRights,
  type EscalationLevel,
  type EscalationMarks,
  type EscalationRow,
  type EscalationStatus,
} from "@/lib/liaison/escalation-rules";

type Result<T = undefined> = { success: true; data: T } | { success: false; error: string };
const ok = <T,>(data: T): Result<T> => ({ success: true, data });
const fail = (error: string): Result<never> => ({ success: false, error });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_ACCESS = "You do not have access to Liaison Tracker.";
const NOT_READY = "Escalations are not set up yet. Ask your administrator to run the database script.";
const RECENT_DAYS = 30;

interface Ctx {
  userId: string;
  name: string;
  projectIds: string[] | null;
  isManager: boolean;
  canTimeline: boolean;
  canApprovals: boolean;
  canAddContacts: boolean;
}

async function loadCtx(): Promise<Ctx | null> {
  const user = await getSessionUser();
  if (!user) return null;
  const [role, superAdmin, profile] = await Promise.all([
    getModuleRole(user.id, "LIAISON"),
    isSuperAdmin(user.id),
    supabaseAdmin.from("user_master").select("full_name").eq("id", user.id).maybeSingle(),
  ]);
  if (!role && !superAdmin) return null;
  if (role?.scope?.type === "none") return null;
  if (!(await canLiaison(user.id, "LIAISON_VIEW"))) return null;
  const [isManager, canTimeline, canApprovals, seesMasters, addsMasters] = await Promise.all([
    canLiaison(user.id, "LIAISON_MANAGE"),
    canLiaison(user.id, "LIAISON_TIMELINE_VIEW"),
    canLiaison(user.id, "LIAISON_APPROVALS_VIEW"),
    canLiaison(user.id, "LIAISON_MASTERS_VIEW"),
    canLiaison(user.id, "LIAISON_MASTERS_CREATE"),
  ]);
  return {
    userId: user.id,
    name: (profile.data?.full_name as string) || user.email,
    projectIds: superAdmin ? null : liaisonProjectIds(role?.scope),
    isManager: superAdmin || isManager,
    canTimeline: isManager || canTimeline,
    canApprovals: isManager || canApprovals,
    canAddContacts: isManager || (seesMasters && addsMasters),
  };
}

const inScope = (ctx: Ctx, projectId: string) => ctx.projectIds === null || ctx.projectIds.includes(projectId);

/** In-app always; by email too when Liaison settings turn email alerts on. */
async function notify(userId: string, title: string, message: string, link: string, eventCode: string) {
  try {
    const [{ dispatchNotification }, { data: s }] = await Promise.all([
      import("@/lib/actions/notifications"),
      supabaseAdmin.from("liaison_settings").select("email_alerts").eq("id", 1).maybeSingle(),
    ]);
    await dispatchNotification(userId, title, message, link, "LIAISON", eventCode, { _disableEmail: !s?.email_alerts });
  } catch (e) {
    console.warn("[liaison-escalations] notification not sent:", e);
  }
}

interface Line {
  case_id: string;
  stage_id: string | null;
  project_id: string;
  label: string;
  title: string;
  where: string;
  closed: boolean;
}

/** The milestone or stage behind a line id, when the person may see its project. */
async function loadLine(ctx: Ctx, lineId: string): Promise<Line | null> {
  if (!UUID_RE.test(String(lineId || ""))) return null;
  const { data: st } = await supabaseAdmin.from("liaison_case_stages").select("id, case_id, name, status").eq("id", lineId).maybeSingle();
  const { data: c } = await supabaseAdmin
    .from("liaison_cases")
    .select("id, project_id, case_no, title, status, project:liaison_projects(name)")
    .eq("id", st ? st.case_id : lineId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!c || !inScope(ctx, String(c.project_id))) return null;
  const project = (Array.isArray(c.project) ? c.project[0] : c.project) as { name: string } | null;
  const milestone = `${c.case_no} · ${c.title}`;
  return {
    case_id: String(c.id),
    stage_id: st ? String(st.id) : null,
    project_id: String(c.project_id),
    label: st ? `${st.name} (${milestone})` : milestone,
    title: String(st ? st.name : c.title),
    where: [st ? `Stage of ${milestone}` : `Milestone ${c.case_no}`, project?.name].filter(Boolean).join(" · "),
    closed: isClosedCaseStatus(String(c.status || "")) || (!!st && isClosedStageStatus(String(st.status || ""))),
  };
}

const COLUMNS = "id, project_id, case_id, stage_id, level, help_text, authority_contact_id, raised_by, assigned_to, status, replies, closed_by, closed_at, created_at, updated_at";
type Raw = {
  id: string;
  project_id: string;
  case_id: string;
  stage_id: string | null;
  level: EscalationLevel;
  help_text: string;
  authority_contact_id: string | null;
  raised_by: string;
  assigned_to: string;
  status: EscalationStatus;
  replies: { by: string; at: string; text: string }[] | null;
  closed_by: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
};

async function byId<T extends { id: string }>(ids: (string | null)[], load: (part: string[]) => PromiseLike<{ data: unknown }>): Promise<Map<string, T>> {
  const all = Array.from(new Set(ids.filter((x): x is string => !!x)));
  const parts: string[][] = [];
  for (let i = 0; i < all.length; i += 150) parts.push(all.slice(i, i + 150));
  const out = await Promise.all(parts.map(load));
  return new Map(out.flatMap((r) => (r.data || []) as T[]).map((r) => [String(r.id), r]));
}

/** Adds names, and drops rows this person may not read or whose milestone was deleted. */
async function toRows(ctx: Ctx, raw: Raw[]): Promise<EscalationRow[]> {
  if (!raw.length) return [];
  const [cases, stages, contacts, people] = await Promise.all([
    byId<{ id: string; case_no: string; title: string; owner_id: string | null; project: { name: string } | { name: string }[] | null }>(raw.map((r) => r.case_id), (ids) =>
      supabaseAdmin.from("liaison_cases").select("id, case_no, title, owner_id, project:liaison_projects(name)").in("id", ids).eq("is_deleted", false)
    ),
    byId<{ id: string; name: string; owner_id: string | null }>(raw.map((r) => r.stage_id), (ids) => supabaseAdmin.from("liaison_case_stages").select("id, name, owner_id").in("id", ids)),
    byId<{ id: string; name: string; designation: string | null; authority: { name: string } | { name: string }[] | null }>(raw.map((r) => r.authority_contact_id), (ids) =>
      supabaseAdmin.from("liaison_authority_contacts").select("id, name, designation, authority:liaison_authorities(name)").in("id", ids)
    ),
    byId<{ id: string; full_name: string | null }>(
      raw.flatMap((r) => [r.raised_by, r.assigned_to, r.closed_by, ...(r.replies || []).map((x) => x.by)]),
      (ids) => supabaseAdmin.from("user_master").select("id, full_name").in("id", ids)
    ),
  ]);
  const one = <T,>(v: T | T[] | null | undefined) => (Array.isArray(v) ? v[0] : v) || null;
  const person = (id: string | null) => (id && people.get(String(id))?.full_name) || "Unknown user";
  return raw.flatMap((r) => {
    const c = cases.get(String(r.case_id));
    const st = r.stage_id ? stages.get(String(r.stage_id)) : null;
    if (!c || !canReadEscalation(r, [c.owner_id, st?.owner_id], ctx.userId, ctx.isManager)) return [];
    const contact = r.authority_contact_id ? contacts.get(String(r.authority_contact_id)) : null;
    return [
      {
        id: r.id,
        case_id: r.case_id,
        stage_id: r.stage_id,
        case_no: c.case_no,
        case_title: c.title,
        stage_name: st?.name || null,
        project_name: one(c.project)?.name || "—",
        level: r.level,
        help_text: r.help_text,
        authority_person: contact ? [contact.name, contact.designation, one(contact.authority)?.name].filter(Boolean).join(", ") : null,
        raised_by: r.raised_by,
        raised_by_name: person(r.raised_by),
        assigned_to: r.assigned_to,
        assigned_to_name: person(r.assigned_to),
        status: r.status,
        replies: (r.replies || []).map((x) => ({ by: x.by, by_name: person(x.by), at: x.at, text: x.text })),
        closed_by_name: r.closed_by ? person(r.closed_by) : null,
        closed_at: r.closed_at,
        created_at: r.created_at,
        ...escalationRights(r, ctx.userId, ctx.isManager),
      },
    ];
  });
}

/** Which milestones and stages have an open escalation, for the Timeline. */
export async function getTimelineEscalations(): Promise<{ ready: boolean; marks: EscalationMarks }> {
  const ctx = await loadCtx();
  if (!ctx || !ctx.canTimeline) return { ready: false, marks: {} };
  return getOpenEscalationMarks(ctx.projectIds);
}

export interface EscalationForm {
  title: string;
  where: string;
  closed: boolean;
  is_stage: boolean;
  l1: { name: string } | null;
  l2: { name: string } | null;
  contacts: { id: string; label: string }[];
  can_add_contacts: boolean;
  /** Newest first; only those this person may read. */
  history: EscalationRow[];
  /** Levels already asked and still open, also by someone else. */
  open_levels: EscalationLevel[];
}

export async function getEscalationForm(lineId: string): Promise<Result<EscalationForm>> {
  const ctx = await loadCtx();
  if (!ctx) return fail(NO_ACCESS);
  if (!ctx.canTimeline) return fail("Your role cannot view the timeline.");
  const line = await loadLine(ctx, lineId);
  if (!line) return fail("This milestone or stage was not found in your projects.");

  let q = supabaseAdmin.from("liaison_escalations").select(COLUMNS).eq("case_id", line.case_id).order("created_at", { ascending: false });
  q = line.stage_id ? q.eq("stage_id", line.stage_id) : q.is("stage_id", null);
  const [found, levels, contactRes] = await Promise.all([
    q,
    getApprovalLevels(ctx.userId, line.project_id, "ESCALATION"),
    line.stage_id
      ? Promise.resolve({ data: [] })
      : supabaseAdmin.from("liaison_authority_contacts").select("id, name, designation, authority:liaison_authorities(name)").eq("is_deleted", false).order("name"),
  ]);
  if (found.error) return fail(NOT_READY);
  const raw = (found.data || []) as Raw[];
  const names = await byId<{ id: string; full_name: string | null }>([levels.l1.id, levels.l2.id], (ids) => supabaseAdmin.from("user_master").select("id, full_name").in("id", ids));
  const who = (id: string | null) => (id ? { name: names.get(id)?.full_name || "Unknown user" } : null);
  return ok({
    title: line.title,
    where: line.where,
    closed: line.closed,
    is_stage: !!line.stage_id,
    l1: who(levels.l1.id),
    l2: who(levels.l2.id),
    contacts: ((contactRes.data || []) as { id: string; name: string; designation: string | null; authority: { name: string } | { name: string }[] | null }[]).map((c) => ({
      id: String(c.id),
      label: [c.name, c.designation, (Array.isArray(c.authority) ? c.authority[0] : c.authority)?.name].filter(Boolean).join(", "),
    })),
    can_add_contacts: ctx.canAddContacts,
    history: await toRows(ctx, raw),
    open_levels: Array.from(new Set(raw.filter((r) => r.status === "Open").map((r) => r.level))),
  });
}

export async function raiseEscalation(input: { line_id: string; level: EscalationLevel; help_text: string; authority_contact_id?: string | null }): Promise<Result<{ assigned_to_name: string }>> {
  const ctx = await loadCtx();
  if (!ctx) return fail(NO_ACCESS);
  if (!ctx.canTimeline) return fail("Your role cannot view the timeline.");
  if (input.level !== "L1" && input.level !== "L2") return fail("Choose L1 or L2.");
  const text = String(input.help_text || "").trim();
  if (!text) return fail("Write what help you need.");
  if (text.length > ESCALATION_TEXT_MAX) return fail(`Keep it within ${ESCALATION_TEXT_MAX} characters.`);
  const line = await loadLine(ctx, input.line_id);
  if (!line) return fail("This milestone or stage was not found in your projects.");
  if (line.closed) return fail("This is already closed, so it cannot be escalated.");

  let contactId: string | null = null;
  if (!line.stage_id && input.authority_contact_id) {
    const { data } = UUID_RE.test(input.authority_contact_id)
      ? await supabaseAdmin.from("liaison_authority_contacts").select("id").eq("id", input.authority_contact_id).eq("is_deleted", false).maybeSingle()
      : { data: null };
    if (!data) return fail("This authority person is no longer in the master. Choose another.");
    contactId = String(data.id);
  }

  const levels = await getApprovalLevels(ctx.userId, line.project_id, "ESCALATION");
  const to = input.level === "L1" ? levels.l1.id : levels.l2.id;
  if (!to) return fail(`No ${input.level} manager can open this project's approvals. Ask your administrator to set your managers in Users.`);

  const { error } = await supabaseAdmin.from("liaison_escalations").insert({
    project_id: line.project_id,
    case_id: line.case_id,
    stage_id: line.stage_id,
    level: input.level,
    help_text: text,
    authority_contact_id: contactId,
    raised_by: ctx.userId,
    assigned_to: to,
  });
  if (error?.code === "23505") return fail(`This is already escalated to ${input.level} and waiting for an answer.`);
  if (error) {
    console.warn("[liaison-escalations] not saved:", error.message);
    return fail(error.code === "PGRST205" || error.code === "42P01" ? NOT_READY : "The escalation was not saved. Try again.");
  }
  const { data: u } = await supabaseAdmin.from("user_master").select("full_name").eq("id", to).maybeSingle();
  await notify(to, `Help needed: ${line.label}`, `${ctx.name} escalated this to you as ${input.level}: ${text.slice(0, 200)}`, "/liaison/approvals#escalations", "LIAISON_ESCALATION_RAISED");
  revalidatePath("/liaison/timeline");
  revalidatePath("/liaison/approvals");
  return ok({ assigned_to_name: (u?.full_name as string) || "your manager" });
}

/** Reply, resolve (with or without a reply) or withdraw. */
export async function answerEscalation(id: string, action: "reply" | "resolve" | "withdraw", reply?: string): Promise<Result<{ status: EscalationStatus }>> {
  const ctx = await loadCtx();
  if (!ctx) return fail(NO_ACCESS);
  if (!UUID_RE.test(String(id || ""))) return fail("This escalation was not found.");
  if (!["reply", "resolve", "withdraw"].includes(action)) return fail("Choose reply, resolve or withdraw.");
  const { data, error } = await supabaseAdmin.from("liaison_escalations").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) return fail(NOT_READY);
  const e = data as Raw | null;
  if (!e || !inScope(ctx, String(e.project_id))) return fail("This escalation was not found.");
  if (e.status !== "Open") return fail(`This escalation is already ${e.status.toLowerCase()}.`);
  const rights = escalationRights(e, ctx.userId, ctx.isManager);
  if (action === "reply" ? !rights.can_reply : action === "resolve" ? !rights.can_resolve : !rights.can_withdraw) {
    return fail(action === "resolve" && e.raised_by === ctx.userId ? "You raised this, so your manager resolves it. You can withdraw it instead." : "This escalation is with someone else.");
  }
  const text = String(reply || "").trim();
  if (action === "reply" && !text) return fail("Write a reply first.");
  if (text.length > ESCALATION_TEXT_MAX) return fail(`Keep it within ${ESCALATION_TEXT_MAX} characters.`);

  const now = new Date().toISOString();
  const status: EscalationStatus = action === "resolve" ? "Resolved" : action === "withdraw" ? "Withdrawn" : "Open";
  const { data: saved, error: saveError } = await supabaseAdmin
    .from("liaison_escalations")
    .update({
      status,
      updated_at: now,
      ...(text ? { replies: [...(e.replies || []), { by: ctx.userId, at: now, text }] } : {}),
      ...(status === "Open" ? {} : { closed_by: ctx.userId, closed_at: now }),
    })
    .eq("id", id)
    // Someone else answered in between: their reply is kept and this one is sent again.
    .eq("updated_at", e.updated_at)
    .select("id");
  if (saveError) return fail("The escalation was not saved. Try again.");
  if (!saved?.length) return fail("Someone answered this just now. Refresh the page and try again.");

  const lineId = e.stage_id || e.case_id;
  const line = await loadLine(ctx, lineId);
  const label = line?.label || "Escalation";
  const byRaiser = ctx.userId === e.raised_by;
  const to = byRaiser ? e.assigned_to : e.raised_by;
  const did = action === "reply" ? "replied" : action === "resolve" ? "resolved this" : "withdrew this";
  await notify(
    to,
    `${action === "reply" ? "Escalation reply" : action === "resolve" ? "Escalation resolved" : "Escalation withdrawn"}: ${label}`,
    `${ctx.name} ${did}${text ? `: ${text.slice(0, 200)}` : "."}`,
    byRaiser ? "/liaison/approvals#escalations" : escalationLink(lineId),
    action === "resolve" ? "LIAISON_ESCALATION_RESOLVED" : action === "withdraw" ? "LIAISON_ESCALATION_WITHDRAWN" : "LIAISON_ESCALATION_REPLIED"
  );
  revalidatePath("/liaison/timeline");
  revalidatePath("/liaison/approvals");
  return ok({ status });
}

/** The Approvals page: escalations sent to this person or raised by them; all of their projects' for those who manage Liaison. */
export async function listEscalations(): Promise<Result<EscalationRow[]>> {
  const ctx = await loadCtx();
  if (!ctx) return fail(NO_ACCESS);
  if (!ctx.canApprovals) return fail("Your role cannot view approvals.");
  const since = new Date(Date.now() - RECENT_DAYS * 86400000).toISOString();
  let q = supabaseAdmin
    .from("liaison_escalations")
    .select(COLUMNS)
    .or(`status.eq.Open,closed_at.gte.${since}`)
    .order("created_at", { ascending: false })
    .limit(1000);
  if (!ctx.isManager) q = q.or(`assigned_to.eq.${ctx.userId},raised_by.eq.${ctx.userId}`);
  if (ctx.projectIds) q = q.in("project_id", ctx.projectIds.length ? ctx.projectIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data, error } = await q;
  // Script not run yet: the page shows no Escalations section.
  if (error) return ok([]);
  return ok(await toRows(ctx, (data || []) as Raw[]));
}
