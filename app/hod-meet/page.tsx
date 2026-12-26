import React from "react";
import Link from "next/link";
import { ChevronRight, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState, EmptyState } from "@/components/ui/feedback/States";
import { Card, Progress, fmtDate } from "@/components/hod-meet/bits";
import { getHodHome, type HodHomeItem } from "@/lib/actions/hod-meet";
import { todayIST } from "@/lib/utils/date-utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Leadership Action Meeting · Chandak Workspace" };

function Tile({ label, value, note, href, tone }: { label: string; value: number; note: string; href: string; tone?: "danger" | "warning" }) {
  return (
    <Link href={href} className="flex min-h-[96px] flex-col justify-between rounded-xl border border-border bg-surface px-4 py-3 shadow-sm hover:border-border-active">
      <span className="text-[12.5px] font-medium text-subtle">{label}</span>
      <span className={`text-[26px] font-semibold tabular-nums leading-tight ${tone === "danger" ? "text-danger-text" : tone === "warning" ? "text-warning-text" : "text-heading"}`}>{value}</span>
      <span className="text-[12px] text-muted">{note}</span>
    </Link>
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
              <Link href={`/hod-meet/tasks/${t.id}`} className="flex items-start gap-2 py-1.5 hover:bg-surface-hover">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium text-foreground">{t.title}</span>
                  <span className="block truncate text-[12px] text-muted">{t.code} · {t.project_name}{showOwner && t.owner_name ? ` · ${t.owner_name}` : ""}</span>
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
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader
        title={`Hello, ${first}`}
        description="Projects and tasks for the leadership review."
        actions={
          canAdd ? (
            <Link href="/hod-meet/tasks/new" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
              <Plus className="h-4 w-4" /> New task
            </Link>
          ) : undefined
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="My open tasks" value={h.myOpen} note={h.myOverdue ? `${h.myOverdue} overdue` : "None overdue"} href="/hod-meet/tasks?owner=me" tone={h.myOverdue ? "danger" : undefined} />
        <Tile label="Overdue" value={h.overdue} note={`of ${h.open} open tasks`} href="/hod-meet/tasks?due=overdue" tone={h.overdue ? "danger" : undefined} />
        <Tile label="Due in 7 days" value={h.dueWeek} note={`${h.noDueDate} open with no due date`} href="/hod-meet/tasks?due=week" tone={h.dueWeek ? "warning" : undefined} />
        <Tile label="Closed in 30 days" value={h.closedMonth} note={`${h.slipped} open tasks had their due date moved`} href="/hod-meet/tasks?status=Closed" />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <TaskList title="My tasks" items={h.lists.mine} href="/hod-meet/tasks?owner=me" empty="No open tasks on your name." today={today} />
        <TaskList title="Due today" items={h.lists.dueToday} href="/hod-meet/tasks?owner=me&due=today" empty="Nothing of yours is due today." today={today} />
        <TaskList title="My overdue" items={h.lists.myOverdue} href="/hod-meet/tasks?owner=me&due=overdue" empty="Nothing of yours is overdue. Keep it up." today={today} />
        <Card title={`My milestones · ${h.milestonesOpen} open, ${h.milestonesClosed} completed in all`} action={<Link href="/hod-meet/milestones?owner=me" className="text-[13px] font-medium text-primary hover:underline">View all →</Link>}>
          {h.lists.milestones.length === 0 ? (
            <p className="text-[13px] text-muted">No open milestones on your name.</p>
          ) : (
            <ul className="divide-y divide-border">
              {h.lists.milestones.map((m) => (
                <li key={m.id}>
                  <Link href={`/hod-meet/projects/${m.project_id}?tab=milestones`} className="flex items-start gap-2 py-1.5 hover:bg-surface-hover">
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
        {h.lists.team.length > 0 && <TaskList title="My team's tasks" items={h.lists.team} href="/hod-meet/tasks?owner=reports" empty="" showOwner today={today} />}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card title="Projects" action={<Link href="/hod-meet/projects" className="text-[13px] font-medium text-primary hover:underline">View all →</Link>}>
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
                        <Link href={`/hod-meet/projects/${p.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 hover:bg-surface-hover sm:flex-nowrap">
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

        <Card title="Overdue by owner" action={<Link href="/hod-meet/tasks?due=overdue" className="text-[13px] font-medium text-primary hover:underline">View all →</Link>}>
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
                        <Link href={`/hod-meet/tasks?owner=${o.owner_id}`} className="hover:underline">{o.name}</Link>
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
