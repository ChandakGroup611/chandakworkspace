import React from "react";
import Link from "next/link";
import { AlarmClock, CalendarX, ChevronRight, Flag as FlagLucide, Plus, TriangleAlert, UserX } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState, EmptyState } from "@/components/ui/feedback/States";
import { Avatar, Card, Progress, fmtDate } from "@/components/hod-meet/bits";
import { CloseTaskButton, RowLinkButton } from "@/components/hod-meet/HomeActions";
import { getHodHome, type HodHomeItem } from "@/lib/actions/hod-meet";
import { addDaysYYYYMMDD, todayIST } from "@/lib/utils/date-utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Leadership Action Meeting · Chandak Workspace" };

function Tile({ label, value, note, href, tone, share }: { label: string; value: number; note: string; href: string; tone?: "danger" | "warning" | "success"; share?: number }) {
  const color = tone === "danger" ? "var(--hod-tone-red)" : tone === "warning" ? "var(--hod-tone-amber)" : tone === "success" ? "var(--success)" : "var(--color-heading)";
  return (
    <Link href={href} className="flex min-h-[112px] flex-col justify-between gap-2 rounded-xl border border-border bg-surface px-4 py-3.5 shadow-sm hover:border-border-active">
      <span className="text-[13px] font-medium text-subtle">{label}</span>
      <span className="text-[30px] font-bold leading-none tabular-nums" style={{ color }}>{value}</span>
      <span className="h-1.5 overflow-hidden rounded-full bg-surface-hover" aria-hidden><span className="block h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, share ?? 100))}%`, background: color }} /></span>
      <span className="text-[12px] text-muted">{note}</span>
    </Link>
  );
}

/** One thing that needs doing, with the button that does it (owner's Home sample). */
function Todo({ icon, tone, count, text, sub, href, action, primary }: { icon: React.ReactNode; tone: string; count: number; text: string; sub: string; href: string; action: string; primary?: boolean }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]" style={{ background: `color-mix(in srgb, ${tone} 14%, transparent)`, color: tone }} aria-hidden>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px]"><b className="text-[16px] tabular-nums">{count}</b> {text}</span>
        <span className="block truncate text-[12px] text-muted">{sub}</span>
      </span>
      <Link href={href} className={`inline-flex h-8 shrink-0 items-center rounded-lg px-3 text-[12.5px] font-semibold ${primary ? "bg-primary text-primary-foreground hover:bg-primary-hover" : "border border-border bg-surface hover:bg-surface-hover"}`}>{action}</Link>
    </div>
  );
}

/** A short list of tasks for the home page, like Zoho's "My tasks" widgets. */
function TaskList({ title, items, href, empty, showOwner, today }: { title: string; items: HodHomeItem[]; href: string; empty: string; showOwner?: boolean; today: string }) {
  return (
    <Card title={title} action={<Link href={href} className="text-[13px] font-medium text-primary hover:underline">View all →</Link>}>
      {items.length === 0 ? (
        <p className="text-[13px] text-muted">{empty}</p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((t) => (
            <li key={t.id}>
              <Link href={`/leadership-action-meeting/tasks/${t.id}`} className="flex items-start gap-2 py-1.5 hover:bg-surface-hover">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium text-foreground">{t.title}</span>
                  <span className="block truncate text-[12px] text-muted">{t.project_name}{showOwner && t.owner_name ? ` · ${t.owner_name}` : ""}</span>
                </span>
                <span className={`shrink-0 text-[12px] tabular-nums ${t.due_date && t.due_date < today ? "font-medium text-danger-text" : "text-subtle"}`}>{t.due_date ? fmtDate(t.due_date) : "No date"}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default async function HodMeetHome() {
  const res = await getHodHome();
  if (!res.success) return <ErrorState message={res.error} />;
  const h = res.data;
  const canAdd = h.context.permissions.includes("HOD_MEET_TASK_CREATE") || h.context.permissions.includes("HOD_MEET_MANAGE");
  const first = h.context.name.split(" ")[0];
  const today = todayIST();
  const tomorrow = addDaysYYYYMMDD(today, 1);
  const hour = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date()));
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const worstOwner = h.overdueByOwner.find((o) => o.overdue > 0);
  const pct = (n: number) => (h.open ? Math.round((n / h.open) * 100) : 0);
  const todoTotal = h.todo.myOverdue + h.todo.dueToday + h.todo.noOwner + h.todo.noDueDate + h.todo.followUp + h.todo.veryLate;
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader
        title={`${greet}, ${first}`}
        description={h.open === 0 ? "No open tasks." : h.overdue === 0 ? `${h.open} open tasks, none late.` : `${h.overdue} of ${h.open} open tasks are late.${worstOwner ? ` ${worstOwner.name} has the most, ${worstOwner.overdue}.` : ""}`}
        actions={
          canAdd ? (
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/leadership-action-meeting/tasks/new" className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover">
                <Plus className="h-4 w-4" /> Add task
              </Link>
            </div>
          ) : undefined
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Open tasks" value={h.open} note={`${h.myOpen} on your name`} href="/leadership-action-meeting/tasks" />
        <Tile label="Late" value={h.overdue} note={`${h.myOverdue} of them yours`} href="/leadership-action-meeting/tasks?due=overdue" tone={h.overdue ? "danger" : undefined} share={pct(h.overdue)} />
        <Tile label="Due in 7 days" value={h.dueWeek} note={`${h.noDueDate} open with no due date`} href="/leadership-action-meeting/tasks?due=week" tone="warning" share={pct(h.dueWeek)} />
        <Tile label="Closed in 30 days" value={h.closedMonth} note={`${h.slipped} open tasks had their due date moved`} href="/leadership-action-meeting/tasks?status=Closed" tone="success" share={pct(h.closedMonth)} />
      </div>

      {todoTotal > 0 && (
        <section className="rounded-xl border border-border bg-surface shadow-sm">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3">
            <h2 className="text-[15px] font-bold text-heading">Needs your action</h2>
            <span className="rounded-full bg-danger-soft px-2 text-[12px] font-bold leading-[22px] text-danger-text tabular-nums">{todoTotal}</span>
            <Link href="/leadership-action-meeting/tasks?due=overdue" className="ml-auto text-[13px] font-semibold text-primary hover:underline">View overdue tasks</Link>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-px overflow-hidden rounded-b-xl bg-border [&>*]:bg-surface">
            {h.todo.myOverdue > 0 && <Todo icon={<AlarmClock className="h-[18px] w-[18px]" />} tone="var(--hod-tone-red)" count={h.todo.myOverdue} text="of your tasks are late" sub="Post an update or move the date" href="/leadership-action-meeting/tasks?owner=me&status=open&due=overdue" action="Review" primary />}
            {h.todo.dueToday > 0 && <Todo icon={<CalendarX className="h-[18px] w-[18px]" />} tone="var(--hod-tone-amber)" count={h.todo.dueToday} text={`task${h.todo.dueToday === 1 ? " is" : "s are"} due today`} sub="Close them or say what is left" href="/leadership-action-meeting/tasks?due=today&status=open" action="Open" primary />}
            {h.todo.noOwner > 0 && <Todo icon={<UserX className="h-[18px] w-[18px]" />} tone="var(--hod-tone-red)" count={h.todo.noOwner} text={`task${h.todo.noOwner === 1 ? " has" : "s have"} no owner`} sub="Nobody is answerable for these" href="/leadership-action-meeting/tasks?owner=unassigned&status=open" action="Assign" primary />}
            {h.todo.noDueDate > 0 && <Todo icon={<CalendarX className="h-[18px] w-[18px]" />} tone="var(--hod-blue)" count={h.todo.noDueDate} text={`task${h.todo.noDueDate === 1 ? " has" : "s have"} no due date`} sub="They never show as late" href="/leadership-action-meeting/tasks?due=none&status=open" action="Set dates" />}
            {h.todo.followUp > 0 && <Todo icon={<FlagLucide className="h-[18px] w-[18px]" />} tone="var(--hod-tone-purple)" count={h.todo.followUp} text={`task${h.todo.followUp === 1 ? " needs" : "s need"} a follow-up`} sub="Marked for follow-up" href="/leadership-action-meeting/tasks?followup=1&status=open" action="Open" />}
            {h.todo.veryLate > 0 && <Todo icon={<TriangleAlert className="h-[18px] w-[18px]" />} tone="var(--hod-late-hard)" count={h.todo.veryLate} text="tasks over 300 days late" sub="Long overdue — needs attention" href="/leadership-action-meeting/tasks?due=overdue" action="View late" />}
          </div>
        </section>
      )}

      <section className="rounded-xl border border-border bg-surface shadow-sm">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <h2 className="text-[15px] font-bold text-heading">Due this week</h2>
          <span className="text-[12.5px] font-semibold text-muted tabular-nums">{h.dueWeek}</span>
          <Link href="/leadership-action-meeting/tasks?due=week" className="ml-auto text-[13px] font-semibold text-primary hover:underline">All {h.dueWeek}</Link>
        </div>
        {h.lists.dueWeek.length === 0 ? (
          <p className="px-4 py-4 text-[13px] text-muted">Nothing is due in the next 7 days.</p>
        ) : (
          <ul className="divide-y divide-border">
            {h.lists.dueWeek.map((t) => (
              <li key={t.id} className="grid grid-cols-1 items-center gap-2 px-4 py-2.5 md:grid-cols-[minmax(220px,2fr)_minmax(160px,1fr)_120px_auto] md:gap-4">
                <Link href={`/leadership-action-meeting/tasks/${t.id}`} className="min-w-0">
                  <span className="block truncate text-[13.5px] font-semibold text-foreground hover:underline">{t.title}</span>
                  <span className="block truncate text-[12px] text-muted">{t.project_name}</span>
                </Link>
                <span className="flex items-center gap-2 text-[13px]">{t.owner_name ? <><Avatar name={t.owner_name} size={26} />{t.owner_name}</> : <span className="text-muted">No owner</span>}</span>
                <span className="justify-self-start rounded-md px-2.5 py-1 text-[12px] font-bold" style={t.due_date === today ? { background: "var(--hod-soon)", color: "var(--hod-soon-text)" } : { background: "var(--color-surface-hover)", color: "var(--color-subtle)" }}>{t.due_date === today ? "Today" : t.due_date === tomorrow ? "Tomorrow" : fmtDate(t.due_date)}</span>
                <span className="flex flex-wrap gap-1.5 md:justify-end">
                  <RowLinkButton href={`/leadership-action-meeting/tasks/${t.id}#sec-updates`}>Post update</RowLinkButton>
                  <RowLinkButton href={`/leadership-action-meeting/tasks/${t.id}`}>Move date</RowLinkButton>
                  <CloseTaskButton id={t.id} title={t.title} status={t.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <TaskList title="My tasks" items={h.lists.mine} href="/leadership-action-meeting/tasks?owner=me" empty="No open tasks on your name." today={today} />
        <TaskList title="Due today" items={h.lists.dueToday} href="/leadership-action-meeting/tasks?owner=me&due=today" empty="Nothing of yours is due today." today={today} />
        <TaskList title="My overdue" items={h.lists.myOverdue} href="/leadership-action-meeting/tasks?owner=me&due=overdue" empty="Nothing of yours is overdue. Keep it up." today={today} />
        <Card title={`My milestones · ${h.milestonesOpen} open, ${h.milestonesClosed} completed in all`} action={<Link href="/leadership-action-meeting/milestones?owner=me" className="text-[13px] font-medium text-primary hover:underline">View all →</Link>}>
          {h.lists.milestones.length === 0 ? (
            <p className="text-[13px] text-muted">No open milestones on your name.</p>
          ) : (
            <ul className="divide-y divide-border">
              {h.lists.milestones.map((m) => (
                <li key={m.id}>
                  <Link href={`/leadership-action-meeting/projects/${m.project_id}?tab=milestones`} className="flex items-start gap-2 py-1.5 hover:bg-surface-hover">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{m.name}</span>
                      <span className="block truncate text-[12px] text-muted">{m.project_name}</span>
                    </span>
                    <span className={`shrink-0 text-[12px] tabular-nums ${m.end_date && m.end_date < today ? "font-medium text-danger-text" : "text-subtle"}`}>{m.end_date ? fmtDate(m.end_date) : "No date"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {h.lists.team.length > 0 && <TaskList title="My team's tasks" items={h.lists.team} href="/leadership-action-meeting/tasks?owner=reports" empty="" showOwner today={today} />}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card title="Projects" action={<Link href="/leadership-action-meeting/projects" className="text-[13px] font-medium text-primary hover:underline">View all →</Link>}>
          {h.groups.length === 0 ? (
            <EmptyState compact title="No projects yet" description="Projects you have access to show here." />
          ) : (
            <div className="space-y-4">
              {h.groups.map((g) => (
                <div key={g.id || "none"}>
                  <h3 className="mb-1.5 text-[13px] font-semibold text-heading">
                    {g.name} <span className="font-normal text-muted">· {g.projects.length}</span>
                  </h3>
                  <ul className="divide-y divide-border rounded-lg border border-border">
                    {g.projects.map((p) => (
                      <li key={p.id}>
                        <Link href={`/leadership-action-meeting/projects/${p.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 hover:bg-surface-hover sm:flex-nowrap">
                          <span className="min-w-0 flex-1 basis-56">
                            <span className="block truncate text-[13.5px] font-medium text-foreground">{p.name}</span>
                            <span className="block text-[12px] text-muted">
                              {p.code}
                              {p.owner_name ? ` · ${p.owner_name}` : ""}
                              {p.status !== "Active" ? ` · ${p.status}` : ""}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-x-4">
                            <span className="text-[12.5px] tabular-nums text-subtle">{p.open} open</span>
                            {p.overdue > 0 && <span className="text-[12.5px] font-medium tabular-nums text-danger-text">{p.overdue} overdue</span>}
                            <Progress value={p.progress} />
                            <ChevronRight className="hidden h-4 w-4 text-muted sm:block" />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Overdue by owner" action={<Link href="/leadership-action-meeting/tasks?due=overdue" className="text-[13px] font-medium text-primary hover:underline">View all →</Link>}>
          {h.overdueByOwner.length === 0 ? (
            <EmptyState compact title="Nothing open" description="Open tasks show here by owner." />
          ) : (
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[12px] text-muted">
                  <th className="py-1 font-medium">Owner</th>
                  <th className="py-1 text-right font-medium">Overdue</th>
                  <th className="py-1 text-right font-medium">Open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {h.overdueByOwner.map((o) => (
                  <tr key={o.owner_id || o.name}>
                    <td className="py-1.5 pr-2">
                      {o.owner_id ? (
                        <Link href={`/leadership-action-meeting/tasks?owner=${o.owner_id}`} className="hover:underline">{o.name}</Link>
                      ) : (
                        <span className="text-subtle">{o.name}</span>
                      )}
                    </td>
                    <td className={`py-1.5 text-right tabular-nums ${o.overdue ? "font-semibold text-danger-text" : "text-muted"}`}>{o.overdue}</td>
                    <td className="py-1.5 text-right tabular-nums">{o.open}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}
