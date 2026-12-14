import React from "react";
import Link from "next/link";
import { Plus, Sparkles } from "lucide-react";
import { getLiaisonContext, getLiaisonDashboard, type LiaisonDashboard } from "@/lib/actions/liaison";
import { ErrorState, EmptyState } from "@/components/ui/feedback/States";
import { Card, DueChip, PriorityBadge, StatusBadge, fmtDateTime } from "@/components/liaison/bits";
import type { TaskListRow } from "@/lib/actions/liaison";
import { CaseTimelinePanel } from "@/components/liaison/CaseTimeline";
import { DashboardCharts } from "@/components/liaison/DashboardCharts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison home · Chandak Workspace" };

const TONE: Record<string, string> = {
  neutral: "text-heading",
  danger: "text-danger-text",
  warning: "text-warning-text",
  success: "text-success-text",
  info: "text-info-text",
};

const VIEW_TITLE: Record<LiaisonDashboard["view"], string> = {
  user: "My liaison work",
  manager: "Team liaison work",
  management: "Liaison command center",
};

export default async function LiaisonHomePage() {
  const [ctxRes, res] = await Promise.all([getLiaisonContext(), getLiaisonDashboard()]);
  if (!res.success || !ctxRes.success) return <ErrorState message={!res.success ? res.error : !ctxRes.success ? ctxRes.error : undefined} />;
  const d = res.data;
  const ctx = ctxRes.data;
  const canAdd = ctx.permissions.includes("LIAISON_TASK_CREATE") || ctx.permissions.includes("LIAISON_MANAGE");
  const firstName = ctx.name.split(" ")[0];

  return (
    <div className="space-y-4 pb-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[13px] text-muted">Hello {firstName} · {ctx.roleName}</p>
          <h1 className="text-[22px] font-bold text-heading sm:text-[24px]">{VIEW_TITLE[d.view]}</h1>
        </div>
        {canAdd && (
          <Link href="/liaison/tasks/new" className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
            <Plus className="h-4 w-4" /> New task
          </Link>
        )}
      </div>

      <div className={`grid grid-cols-2 gap-3 ${d.kpis.length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
        {d.kpis.map((k) => (
          <Link key={k.label} href={k.href} className="group rounded-xl border border-border bg-surface p-4 shadow-sm hover:border-border-active hover:bg-surface-hover">
            <p className="text-[12.5px] text-subtle group-hover:underline">{k.label}</p>
            <p className={`mt-1 text-[26px] font-bold tabular-nums ${TONE[k.tone]}`}>{k.value}</p>
            <p className="text-[12px] text-muted">{k.hint}</p>
          </Link>
        ))}
      </div>

      <CaseTimelinePanel timelines={d.timelines} calendar={d.calendar} moreHref="/liaison/reports?tab=timeline" />

      <DashboardCharts a={d.analytics} showTeam={d.view !== "user"} scope={d.scope} />

      <section className="rounded-xl border border-border bg-surface p-4 shadow-sm">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold text-heading">
          <Sparkles className="h-4 w-4 text-accent" aria-hidden /> What needs a look
        </h2>
        <ul className="mt-2 space-y-1.5 text-[13.5px] text-foreground">
          {d.insights.map((i) => (
            <li key={i.text} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
              {i.href ? (
                <Link href={i.href} className="hover:underline">
                  {i.text} <span className="whitespace-nowrap font-medium text-primary">Show them →</span>
                </Link>
              ) : (
                i.text
              )}
            </li>
          ))}
        </ul>
      </section>


      <div className="grid gap-4 lg:grid-cols-2">
        {d.view === "user" ? (
          <Card title="My open tasks" action={<Link href={d.links.mine} className="text-[13px] text-accent-soft-text hover:underline">View all →</Link>}>
            <TaskList rows={d.myTasks} empty="Nothing open on your name." />
          </Card>
        ) : (
          <Card title="Needs attention" action={<Link href={d.links.attention} className="text-[13px] text-accent-soft-text hover:underline">View all →</Link>}>
            <TaskList rows={d.needsAttention} empty="Nothing overdue or urgent this week." />
          </Card>
        )}

        {d.view !== "user" && d.pendingApprovals.length > 0 ? (
          <Card title="Waiting for approval" action={<Link href={d.links.approvals} className="text-[13px] text-accent-soft-text hover:underline">View all →</Link>}>
            <TaskList rows={d.pendingApprovals} empty="" />
          </Card>
        ) : (
          <Card title="Next 14 days" action={<Link href={d.links.upcoming} className="text-[13px] text-accent-soft-text hover:underline">View all →</Link>}>
            <TaskList rows={d.upcoming} empty="Nothing due in the next two weeks." />
          </Card>
        )}
      </div>

      {d.view !== "user" && (
        <div>
          <Card title="Projects">
            {d.projects.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="text-[12px] text-muted">
                    <tr className="border-b border-border">
                      <th className="py-2 pr-3 font-medium">Project</th>
                      <th className="py-2 pr-3 text-right font-medium">Open</th>
                      <th className="py-2 pr-3 text-right font-medium">Overdue</th>
                      <th className="py-2 text-right font-medium">Cases closed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.projects.map((p) => (
                      <tr key={p.id} className="border-b border-border last:border-0">
                        <td className="py-2 pr-3">
                          <Link href={`/liaison/projects/${p.id}`} className="font-medium text-foreground hover:underline">{p.name}</Link>
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">
                          <Link href={`/liaison/tasks?${d.scope}&status=open&project=${p.id}`} className="hover:underline">{p.open}</Link>
                        </td>
                        <td className={`py-2 pr-3 text-right tabular-nums ${p.overdue ? "font-semibold text-danger-text" : ""}`}>
                          <Link href={`/liaison/tasks?${d.scope}&status=open&due=overdue&project=${p.id}`} className="hover:underline">{p.overdue}</Link>
                        </td>
                        <td className="py-2 text-right tabular-nums">
                          <Link href={`/liaison/cases?status=all&project=${p.id}`} className="hover:underline">{p.casesClosed} of {p.cases}</Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState compact title="No project activity yet" />
            )}
          </Card>
        </div>
      )}

      <Card title="Recent activity">
        {d.recentActivity.length ? (
          <ol className="space-y-2.5">
            {d.recentActivity.map((a, i) => (
              <li key={i} className="flex flex-col gap-0.5 text-[13px] sm:flex-row sm:items-baseline sm:gap-3">
                <span className="shrink-0 tabular-nums text-[12px] text-muted sm:w-40">{fmtDateTime(a.created_at)}</span>
                <span className="text-foreground">
                  {(() => {
                    // Say each thing once: "approved", not "approved approval … → Approved".
                    const act = a.action.toLowerCase();
                    const field = (a.field_label || "").toLowerCase();
                    const nd = a.new_display || "";
                    const showField = field && field !== "task" && !act.includes(field);
                    const showNew = nd && a.action !== "Created" && nd !== a.task_title && !act.startsWith(nd.toLowerCase());
                    return (
                      <>
                        <span className="font-medium">{a.actor_name || "Someone"}</span> · {act}
                        {showField ? ` ${field}` : ""} on{" "}
                        <Link href={`/liaison/tasks/${a.task_id}`} className="font-medium hover:underline">{a.task_title}</Link>
                        {showNew ? <span className="text-subtle"> → {nd}</span> : null}
                      </>
                    );
                  })()}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState compact title="No activity yet" />
        )}
      </Card>
    </div>
  );
}

function TaskList({ rows, empty }: { rows: TaskListRow[]; empty: string }) {
  if (!rows.length) return <EmptyState compact title={empty} />;
  return (
    <ul className="divide-y divide-border">
      {rows.map((t) => (
        <li key={t.id}>
          <Link href={`/liaison/tasks/${t.id}`} className="flex flex-col gap-1 py-2.5 hover:bg-surface-hover sm:flex-row sm:items-center sm:justify-between">
            <span className="min-w-0">
              <span className="block truncate text-[13.5px] font-medium text-foreground">{t.title}</span>
              <span className="block truncate text-[12px] text-muted">
                T-{t.task_no} · {t.project_name} · {t.owner_name}
                {t.authority_name ? ` · ${t.authority_name}` : ""}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              {t.priority === "High" && <PriorityBadge priority={t.priority} />}
              {t.status !== "Open" && <StatusBadge status={t.status} />}
              <DueChip due={t.due_date} done={t.status === "Done"} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
