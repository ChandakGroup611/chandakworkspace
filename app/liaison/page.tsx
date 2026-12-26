import React from "react";
import Link from "next/link";
import { Plus, Sparkles } from "lucide-react";
import { getLiaisonContext, getLiaisonDashboard, type LiaisonDashboard } from "@/lib/actions/liaison";
import { ErrorState, EmptyState } from "@/components/ui/feedback/States";
import { Card, DueChip, PriorityBadge, StatusBadge, fmtDate, fmtDateTime } from "@/components/liaison/bits";
import { AppBadge } from "@/components/ui/AppBadge";
import type { CaseTimelineData, TaskListRow } from "@/lib/actions/liaison";
import { todayIST } from "@/lib/utils/date-utils";
import { CaseTimelinePanel } from "@/components/liaison/CaseTimeline";
import { DashboardCharts } from "@/components/liaison/DashboardCharts";
import { CaseProgress } from "@/components/liaison/CaseProgress";
import ListFilters from "@/components/meet/lists/ListFilters";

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

export default async function LiaisonHomePage({ searchParams }: { searchParams: Promise<{ project?: string; owner?: string }> }) {
  const sp = await searchParams;
  const [ctxRes, res] = await Promise.all([getLiaisonContext(), getLiaisonDashboard({ project: sp.project, owner: sp.owner })]);
  if (!res.success || !ctxRes.success) return <ErrorState message={!res.success ? res.error : !ctxRes.success ? ctxRes.error : undefined} />;
  const d = res.data;
  const ctx = ctxRes.data;
  const canAdd = ctx.permissions.includes("LIAISON_TASK_CREATE") || ctx.permissions.includes("LIAISON_MANAGE");
  const firstName = ctx.name.split(" ")[0];
  // Task-list links that keep the dashboard's filters; keys given here win.
  const tasksLink = (o: Record<string, string>) => {
    const p = new URLSearchParams(d.scope);
    for (const [k, v] of Object.entries(o)) p.set(k, v);
    return `/liaison/tasks?${p.toString()}`;
  };
  const filterNote = [
    // several picks read as "3 projects"
    d.filters.project ? (d.filters.project.includes(",") ? `${d.filters.project.split(",").length} projects` : d.filterOptions.projects.find((p) => p.id === d.filters.project)?.name) : null,
    d.filters.owner ? (d.filters.owner.includes(",") ? `${d.filters.owner.split(",").length} people` : d.filterOptions.owners.find((o) => o.id === d.filters.owner)?.name) : null,
  ].filter(Boolean).join(" · ");
  const kpi = (label: string) => d.kpis.find((k) => k.label === label)?.value ?? 0;
  const overdue = kpi("Overdue");
  const waiting = kpi("Waiting on authority");
  // Milestone steps past their planned end: management and managers see these beside overdue tasks.
  const lateSteps = d.timelines
    .filter((t) => t.id !== "tasks")
    .flatMap((t) => t.stages.filter((st) => st.status !== "Done" && st.status !== "Skipped" && st.planned_end && st.planned_end < d.today).map((st) => ({ t, st })));
  const headline = [
    overdue ? `${overdue} ${overdue === 1 ? "task is" : "tasks are"} overdue` : lateSteps.length ? null : "Nothing is overdue",
    lateSteps.length ? `${lateSteps.length} milestone ${lateSteps.length === 1 ? "step is" : "steps are"} behind plan` : null,
    waiting ? `${waiting} waiting on an authority` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-4 pb-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[13px] text-muted">Hello {firstName} · {ctx.roleName}</p>
          <h1 className="text-[22px] font-bold text-heading sm:text-[24px]">{VIEW_TITLE[d.view]}</h1>
          {headline && <p className={`mt-0.5 text-[13.5px] ${overdue || lateSteps.length ? "font-medium text-danger-text" : "text-subtle"}`}>{headline}</p>}
        </div>
        {canAdd && (
          <Link href="/liaison/tasks/new" className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
            <Plus className="h-4 w-4" /> New task
          </Link>
        )}
      </div>

      {(d.filterOptions.projects.length > 1 || d.view !== "user") && (
        <ListFilters
          compact
          noSearch
          action="/liaison"
          resultLabel={filterNote ? `Showing ${filterNote}. Every number and chart below follows these filters.` : "Showing all your projects. Pick a project or a person to narrow every number and chart."}
          fields={[
            { name: "project", label: "Project", type: "multi", value: d.filters.project, anyLabel: "All projects", options: d.filterOptions.projects.map((p) => ({ id: p.id, label: p.name })) },
            ...(d.view !== "user"
              ? [{ name: "owner", label: "Person", type: "multi" as const, value: d.filters.owner, anyLabel: "Everyone", options: d.filterOptions.owners.map((o) => ({ id: o.id, label: o.name })) }]
              : []),
          ]}
        />
      )}

      <div className={`grid grid-cols-2 gap-3 ${d.kpis.length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
        {d.kpis.map((k) => {
          const alarm = k.tone === "danger" && k.value > 0;
          return (
            <Link key={k.label} href={k.href} className={`group rounded-xl border p-4 shadow-sm ${alarm ? "border-danger-border bg-danger-soft hover:border-danger" : "border-border bg-surface hover:border-border-active hover:bg-surface-hover"}`}>
              <p className={`text-[12.5px] group-hover:underline ${alarm ? "text-danger-text" : "text-subtle"}`}>{k.label}</p>
              <p className={`mt-1 text-[28px] font-bold leading-tight tabular-nums ${TONE[k.tone]}`}>{k.value}</p>
              <p className={`text-[12px] ${alarm ? "text-danger-text" : "text-muted"}`}>{k.hint}</p>
            </Link>
          );
        })}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {d.view === "user" ? (
          <Card title="My open tasks" action={<Link href={d.links.mine} className="text-[13px] font-medium text-primary hover:underline">View all →</Link>}>
            <TaskList rows={d.myTasks} empty="Nothing open on your name." />
          </Card>
        ) : (
          <Card title="Needs attention" action={<Link href={d.links.attention} className="text-[13px] font-medium text-primary hover:underline">View all →</Link>}>
            {lateSteps.length > 0 && (
              <ul className="-mx-1 mb-2 divide-y divide-border border-b border-border pb-2">
                {lateSteps.slice(0, 6).map(({ t, st }) => (
                  <li key={st.id}>
                    <Link href={`/liaison/cases/${t.id}`} className="flex items-start justify-between gap-3 rounded-md px-1 py-2.5 hover:bg-surface-hover">
                      <span className="min-w-0">
                        <span className="block truncate text-[13.5px] font-medium text-foreground">Step {st.seq}. {st.name}</span>
                        <span className="block truncate text-[12px] text-muted">{t.case_no} · {t.title}</span>
                      </span>
                      <span className="shrink-0 rounded-full bg-danger-soft px-2 py-0.5 text-[12px] font-semibold text-danger-text">Plan {fmtDate(st.planned_end)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <TaskList rows={d.needsAttention} empty={lateSteps.length ? "No overdue or urgent tasks this week." : "Nothing overdue or urgent this week."} />
          </Card>
        )}
        <Card title="Milestones in progress" action={<Link href={d.filters.project ? `/liaison/milestones?status=open&project=${encodeURIComponent(d.filters.project)}` : "/liaison/milestones?status=open"} className="text-[13px] font-medium text-primary hover:underline">View all →</Link>}>
          <CaseProgress cases={d.timelines.filter((t) => t.id !== "tasks" && t.stages.length > 0).slice(0, 5)} />
        </Card>
      </div>

      {d.insights.length > 0 && (
        <section className="rounded-xl border border-border bg-surface p-4 shadow-sm">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold text-heading">
            <Sparkles className="h-4 w-4 text-primary" aria-hidden /> What needs a look
          </h2>
          <ul className="mt-2 space-y-1.5 text-[13.5px] text-foreground">
            {d.insights.map((i) => (
              <li key={i.text} className="flex gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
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
      )}

      <DashboardCharts a={d.analytics} showTeam={d.view !== "user"} scope={d.scope} />

      <CaseTimelinePanel timelines={d.timelines} calendar={d.calendar} moreHref="/liaison/timeline" />

      {d.view !== "user" && d.pendingApprovals.length > 0 ? (
        <Card title="Waiting for approval" action={<Link href={d.links.approvals} className="text-[13px] font-medium text-primary hover:underline">View all →</Link>}>
          <TaskList rows={d.pendingApprovals} empty="" />
        </Card>
      ) : (
        <Card title="Next 14 days" action={<Link href={d.links.upcoming} className="text-[13px] font-medium text-primary hover:underline">View all →</Link>}>
          <TaskList rows={d.upcoming} empty="Nothing due in the next two weeks." />
        </Card>
      )}

      {d.view !== "user" && (
        <div>
          <Card title="Projects">
            {d.projects.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-border bg-sunken text-[12px] font-semibold text-subtle">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Project</th>
                      <th className="px-3 py-2 text-right font-semibold">Open tasks</th>
                      <th className="px-3 py-2 text-right font-semibold">Overdue tasks</th>
                      <th className="px-3 py-2 text-right font-semibold">Milestones closed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.projects.map((p) => (
                      <tr key={p.id} className="border-b border-border last:border-0">
                        <td className="py-2 pr-3">
                          <Link href={`/liaison/projects/${p.id}`} className="font-medium text-foreground hover:underline">{p.name}</Link>
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">
                          <Link href={tasksLink({ status: "open", project: p.id })} className="hover:underline">{p.open}</Link>
                        </td>
                        <td className={`py-2 pr-3 text-right tabular-nums ${p.overdue ? "font-semibold text-danger-text" : ""}`}>
                          <Link href={tasksLink({ status: "open", due: "overdue", project: p.id })} className="hover:underline">{p.overdue}</Link>
                        </td>
                        <td className="py-2 text-right tabular-nums">
                          <Link href={`/liaison/milestones?status=all&project=${p.id}`} className="hover:underline">{p.casesClosed} of {p.cases}</Link>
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
                    const showField = field && field !== "task" && field !== "case" && !act.includes(field);
                    const showNew = nd && a.action !== "Created" && nd !== a.task_title && !act.startsWith(nd.toLowerCase());
                    return (
                      <>
                        <span className="font-medium">{a.actor_name || "Someone"}</span> · {act}
                        {showField ? ` ${field}` : ""} on{" "}
                        <Link href={a.href} className="font-medium hover:underline">{a.task_title}</Link>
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
            <span className="flex flex-wrap items-center gap-2 sm:shrink-0">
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

/** One row per open case: its stages as a segmented bar (done, current, next) and where it is now. */
