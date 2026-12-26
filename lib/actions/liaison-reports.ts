"use server";

import { revalidatePath } from "next/cache";
import { getLiaisonContext, type LiaisonContext } from "@/lib/actions/liaison";
import {
  badEmails,
  cleanEmails,
  nextSend,
  readSchedules,
  renderSchedule,
  revokeSnapshot,
  sendScheduleWithToken,
  slotToSkip,
  withRun,
  writeSchedules,
  type Frequency,
  type ReportSchedule,
} from "@/lib/liaison/report-schedules";

type Result<T> = { success: true; data: T } | { success: false; error: string };
const ok = <T,>(data: T): Result<T> => ({ success: true, data });
const fail = <T,>(error: string): Result<T> => ({ success: false, error });

const PATH = "/liaison/settings";

async function scheduleContext(): Promise<Result<LiaisonContext>> {
  const res = await getLiaisonContext();
  if (!res.success) return res;
  const p = res.data.permissions;
  if (!p.includes("LIAISON_REPORT_SCHEDULE") && !p.includes("LIAISON_MANAGE")) {
    return fail("You need the \"Manage email report schedules\" permission. Ask an admin in Access and roles.");
  }
  return res;
}

/** People limited to some projects only see and change schedules that stay inside those projects. */
function inScope(ctx: LiaisonContext, s: ReportSchedule): boolean {
  if (!ctx.projectIds) return true;
  return s.filters.project_ids.length > 0 && s.filters.project_ids.every((id) => ctx.projectIds!.includes(id));
}

export type ScheduleRow = ReportSchedule & { next_send: string | null };

export async function listLiaisonReportSchedules(): Promise<Result<{ schedules: ScheduleRow[]; me: { email: string; name: string } }>> {
  const c = await scheduleContext();
  if (!c.success) return c;
  const list = (await readSchedules()).filter((s) => inScope(c.data, s));
  return ok({ schedules: list.map((s) => ({ ...s, next_send: nextSend(s) })), me: { email: c.data.email, name: c.data.name } });
}

export interface ScheduleInput {
  id?: string;
  name: string;
  active: boolean;
  to: string[];
  cc: string[];
  frequency: Frequency;
  days: number[];
  day_of_month: number;
  time: string;
  filters: ReportSchedule["filters"];
  sections: ReportSchedule["sections"];
  tasks: ReportSchedule["tasks"];
  link_view?: ReportSchedule["link_view"];
}

export async function saveLiaisonReportSchedule(input: ScheduleInput): Promise<Result<{ id: string }>> {
  const c = await scheduleContext();
  if (!c.success) return c;
  const ctx = c.data;

  const name = String(input.name || "").trim();
  if (!name) return fail("Give the schedule a name.");
  const to = cleanEmails(input.to);
  const cc = cleanEmails(input.cc).filter((e) => !to.includes(e));
  if (!to.length) return fail("Add at least one person in To.");
  const bad = badEmails([...to, ...cc]);
  if (bad.length) return fail(`These emails don't look right: ${bad.join(", ")}`);
  const { evaluateEmailRecipients } = await import("@/lib/email/recipient-policy");
  const emailCheck = await evaluateEmailRecipients([...to, ...cc]);
  if (emailCheck.blocked.length > 0) {
    const details = emailCheck.blocked.map((b) => `${b.email} (${b.reason})`).join("; ");
    return fail(`Ineligible recipient(s): ${details}`);
  }
  if (to.length + cc.length > 50) return fail("A schedule can go to at most 50 people.");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(input.time))) return fail("Pick a time of day.");
  if (input.frequency === "weekly" && !(input.days || []).length) return fail("Pick at least one day of the week.");
  if (!input.sections?.summary && !input.sections?.stages && !input.sections?.tasks && !input.sections?.daily_tracker && !input.sections?.extensions && !input.sections?.performance) {
    return fail("Pick at least one part to include.");
  }
  if (input.sections?.tasks && !input.tasks?.overdue && !input.tasks?.due_soon && !input.tasks?.open) return fail("Pick which tasks to include.");

  // No filters: every milestone, closed too. People limited to some projects report on those projects.
  const filters = { project_ids: ctx.projectIds ? [...ctx.projectIds] : [], owner_ids: [] as string[], case_ids: [] as string[], include_closed: true };
  if (ctx.projectIds && !filters.project_ids.length) return fail("You have no projects to report on.");

  const list = await readSchedules();
  const old = input.id ? list.find((s) => s.id === input.id) : undefined;
  if (input.id && !old) return fail("This schedule was deleted.");
  if (old && !inScope(ctx, old)) return fail("You can't change this schedule.");

  const now = new Date().toISOString();
  const next: ReportSchedule = {
    id: old?.id || crypto.randomUUID(),
    name: name.slice(0, 120),
    active: input.active !== false,
    to,
    cc,
    frequency: input.frequency === "weekly" || input.frequency === "monthly" ? input.frequency : "daily",
    days: (input.days || []).map(Number).filter((d) => d >= 0 && d <= 6).sort(),
    day_of_month: Math.min(31, Math.max(1, Number(input.day_of_month) || 1)),
    time: input.time,
    filters,
    sections: {
      summary: Boolean(input.sections.summary),
      stages: Boolean(input.sections.stages),
      tasks: Boolean(input.sections.tasks),
      daily_tracker: Boolean(input.sections.daily_tracker),
      extensions: Boolean(input.sections.extensions),
      performance: Boolean(input.sections.performance),
      attach_excel: Boolean(input.sections.attach_excel),
    },
    tasks: { overdue: Boolean(input.tasks?.overdue), due_soon: Boolean(input.tasks?.due_soon), open: Boolean(input.tasks?.open) },
    link_view:
      input.link_view === "dashboard" || input.link_view === "list" || input.link_view === "daily-tracker" || input.link_view === "performance"
        ? input.link_view
        : "timeline",
    created_by: old?.created_by ?? ctx.userId,
    created_by_name: old?.created_by_name ?? ctx.name,
    updated_at: now,
    last_slot: old?.last_slot ?? null,
    last_sent_at: old?.last_sent_at ?? null,
    history: old?.history ?? [],
  };
  // Saved after today's time: the first send is the next one, not straight away.
  const timingChanged = !old || old.time !== next.time || old.frequency !== next.frequency || !old.active;
  if (timingChanged) next.last_slot = slotToSkip(next) ?? next.last_slot;

  const err = await writeSchedules(old ? list.map((s) => (s.id === old.id ? next : s)) : [...list, next], ctx.userId);
  if (err) return fail(err);
  revalidatePath(PATH);
  return ok({ id: next.id });
}

export async function setLiaisonReportScheduleActive(id: string, active: boolean): Promise<Result<null>> {
  const c = await scheduleContext();
  if (!c.success) return c;
  const list = await readSchedules();
  const s = list.find((x) => x.id === id);
  if (!s || !inScope(c.data, s)) return fail("Schedule not found.");
  const next = { ...s, active, updated_at: new Date().toISOString() };
  if (active) next.last_slot = slotToSkip(next) ?? s.last_slot;
  const err = await writeSchedules(list.map((x) => (x.id === id ? next : x)), c.data.userId);
  if (err) return fail(err);
  revalidatePath(PATH);
  return ok(null);
}

export async function deleteLiaisonReportSchedule(id: string): Promise<Result<null>> {
  const c = await scheduleContext();
  if (!c.success) return c;
  const list = await readSchedules();
  const s = list.find((x) => x.id === id);
  if (!s || !inScope(c.data, s)) return fail("Schedule not found.");
  const err = await writeSchedules(list.filter((x) => x.id !== id), c.data.userId);
  if (err) return fail(err);
  revalidatePath(PATH);
  return ok(null);
}

/** "test" sends only to you; "now" sends to the schedule's To and CC straight away. */
export async function sendLiaisonReportSchedule(id: string, kind: "test" | "now"): Promise<Result<{ sentTo: string }>> {
  const c = await scheduleContext();
  if (!c.success) return c;
  const list = await readSchedules();
  const s = list.find((x) => x.id === id);
  if (!s || !inScope(c.data, s)) return fail("Schedule not found.");
  const to = kind === "test" ? cleanEmails([c.data.email]) : s.to;
  const cc = kind === "test" ? [] : s.cc;
  if (!to.length) return fail("Your user has no email address.");
  const { error: e, snapshotToken } = await sendScheduleWithToken(s, to, cc);
  const fresh = await readSchedules();
  await writeSchedules(
    fresh.map((x) =>
      x.id === id
        ? withRun(x, {
            at: new Date().toISOString(),
            kind,
            ok: !e,
            recipients: to.length + cc.length,
            ...(e ? { error: e.slice(0, 300) } : {}),
            ...(snapshotToken ? { snapshot_token: snapshotToken } : {}),
          })
        : x
    ),
    c.data.userId
  );
  revalidatePath(PATH);
  if (e) return fail(`The email was not sent: ${e}`);
  return ok({ sentTo: kind === "test" ? to[0] : `${to.length + cc.length} ${to.length + cc.length === 1 ? "person" : "people"}` });
}

/** Revokes a previously sent read-only report snapshot link immediately. */
export async function revokeLiaisonReportSnapshot(scheduleId: string, token: string): Promise<Result<null>> {
  const c = await scheduleContext();
  if (!c.success) return c;
  const list = await readSchedules();
  const s = list.find((x) => x.id === scheduleId);
  if (!s || !inScope(c.data, s)) return fail("Schedule not found.");
  const target = s.history.find((h) => h.snapshot_token === token);
  if (!target) return fail("Report link not found in this schedule's history.");
  if (target.revoked_at) return ok(null);
  const delErr = await revokeSnapshot(token);
  if (delErr) return fail(delErr);
  const revokedAt = new Date().toISOString();
  const err = await writeSchedules(
    list.map((x) =>
      x.id === scheduleId
        ? {
            ...x,
            history: x.history.map((h) => (h.snapshot_token === token ? { ...h, revoked_at: revokedAt } : h)),
          }
        : x
    ),
    c.data.userId
  );
  if (err) return fail(err);
  revalidatePath(PATH);
  return ok(null);
}

/** Preview of the email for the form as it is now, saved or not. Sends nothing. */
export async function previewLiaisonReportSchedule(input: ScheduleInput): Promise<Result<{ subject: string; html: string; to: string[]; cc: string[] }>> {
  const c = await scheduleContext();
  if (!c.success) return c;
  const ctx = c.data;
  if (!input.sections?.summary && !input.sections?.stages && !input.sections?.tasks && !input.sections?.daily_tracker && !input.sections?.extensions && !input.sections?.performance) {
    return fail("Pick at least one part to include.");
  }
  const project_ids = ctx.projectIds ? [...ctx.projectIds] : [];
  const s: ReportSchedule = {
    id: input.id || "preview",
    name: String(input.name || "").trim() || "Liaison report",
    active: true,
    to: cleanEmails(input.to),
    cc: cleanEmails(input.cc),
    frequency: input.frequency,
    days: input.days || [],
    day_of_month: Number(input.day_of_month) || 1,
    time: input.time || "09:00",
    filters: { project_ids, owner_ids: [], case_ids: [], include_closed: true },
    sections: {
      summary: Boolean(input.sections.summary),
      stages: Boolean(input.sections.stages),
      tasks: Boolean(input.sections.tasks),
      daily_tracker: Boolean(input.sections.daily_tracker),
      extensions: Boolean(input.sections.extensions),
      performance: Boolean(input.sections.performance),
      attach_excel: Boolean(input.sections.attach_excel),
    },
    tasks: { overdue: Boolean(input.tasks?.overdue), due_soon: Boolean(input.tasks?.due_soon), open: Boolean(input.tasks?.open) },
    link_view:
      input.link_view === "dashboard" || input.link_view === "list" || input.link_view === "daily-tracker" || input.link_view === "performance"
        ? input.link_view
        : "timeline",
    created_by: ctx.userId,
    created_by_name: ctx.name,
    updated_at: new Date().toISOString(),
    last_slot: null,
    last_sent_at: null,
    history: [],
  };
  try {
    // A preview's read-only link works for a day only.
    const { subject, html } = await renderSchedule(s, { snapshotDays: 1 });
    return ok({ subject, html, to: s.to, cc: s.cc });
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}
