import { isClosedCaseStatus } from "@/lib/liaison/constants";
import React from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ErrorState, EmptyState } from "@/components/ui/feedback/States";
import { Card, DueChip, StatusBadge, fmtDate } from "@/components/liaison/bits";
import { Avatar, RecordHero } from "@/components/liaison/RecordHero";
import { BackButton } from "@/components/liaison/BackButton";
import { getLiaisonProject } from "@/lib/actions/liaison";
import { todayIST } from "@/lib/utils/date-utils";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const res = await getLiaisonProject(id);
  const name = res.success ? res.data.project.name : "Liaison project";
  return { title: `${name} · Chandak Workspace` };
}

export default async function LiaisonProjectPage({ params }: { params: Promise<{ id: string }> }) {
  await requireLiaisonPage("LIAISON_MILESTONE_VIEW");
  const { id } = await params;
  const res = await getLiaisonProject(id);
  if (!res.success) {
    return (
      <div className="space-y-4 pb-6">
        <div className="flex items-center gap-2">
          <BackButton fallback="/liaison/masters" />
          <nav aria-label="Breadcrumb" className="text-[12.5px] text-muted">
            <Link href="/liaison" className="hover:text-foreground hover:underline">Liaison</Link>
            <span className="mx-1.5">›</span>
            <Link href="/liaison/masters" className="hover:text-foreground hover:underline">Projects</Link>
          </nav>
        </div>
        <ErrorState title="Couldn't open this project" message={res.error} />
      </div>
    );
  }
  const { project: p, subProjects, cases, tasks, can_add_task, can_add_case } = res.data;
  const today = todayIST();
  const open = tasks.filter((t) => t.status !== "Done");
  const overdue = open.filter((t) => t.due_date && t.due_date < today);
  const activeCases = cases.filter((c) => !isClosedCaseStatus(c.status));

  return (
    <div className="space-y-4 pb-6">
      <RecordHero
        crumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Projects", href: "/liaison/masters" }, { label: p.name }]}
        title={p.name}
        chips={
          <>
            <StatusBadge status={p.status} />
          </>
        }
        facts={[
          ["Project head", p.head_name ? <span key="h" className="inline-flex items-center gap-1.5"><Avatar name={p.head_name} size={20} />{p.head_name}</span> : "—"],
          ["Active milestones", String(activeCases.length)],
          ["Overdue", <span key="o" className={overdue.length ? "text-danger-text" : undefined}>{overdue.length}</span>],
          ["Target", fmtDate(p.target_date)],
        ]}
      >
        {(p.company_name || p.developer) && (
          <p className="mt-1.5 text-[12.5px] text-subtle">{[p.company_name, p.developer && `Developer: ${p.developer}`].filter(Boolean).join(" · ")}</p>
        )}
      </RecordHero>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Card
            title={`Milestones (${cases.length})`}
            action={
              <span className="inline-flex flex-wrap items-center gap-3 text-[13px] font-medium">
                <Link href={`/liaison/projects/${id}/schedule`} className="text-primary hover:underline">
                  Edit linked schedule
                </Link>
                {can_add_case && (
                  <Link href={`/liaison/milestones/new?project=${id}`} className="text-primary hover:underline">
                    Create milestone
                  </Link>
                )}
              </span>
            }
          >
            {cases.length ? (
              <ul className="grid gap-3 sm:grid-cols-2">
                {cases.map((c) => {
                  const pct = c.stages_total ? Math.round((c.stages_done / c.stages_total) * 100) : 0;
                  return (
                    <li key={c.id}>
                      <Link href={`/liaison/cases/${c.id}`} className="flex h-full flex-col gap-2 rounded-xl border border-border p-3 hover:border-border-active hover:bg-surface-hover">
                        <span className="flex items-center justify-between gap-2 text-[12px] text-muted">
                          {c.case_no}
                          <StatusBadge status={c.status} />
                        </span>
                        <span className="text-[14px] font-semibold text-heading">{c.title}</span>
                        <span className="h-1.5 overflow-hidden rounded-full bg-sunken">
                          <span className={`block h-full ${c.overdue_stages ? "bg-danger" : "bg-success"}`} style={{ width: `${pct}%` }} />
                        </span>
                        <span className="text-[12.5px] text-subtle">
                          {c.current_stage ? `Now: ${c.current_stage}` : "All stages done"} · {c.open_tasks} open
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState compact title="No milestones in this project" description="Create a milestone to plan approvals stage by stage." />
            )}
          </Card>

          <Card title={`Open tasks (${open.length})`} action={<Link href={`/liaison/tasks?project=${p.id}`} className="text-[13px] font-medium text-primary hover:underline">All tasks</Link>}>
            {open.length ? (
              <ul className="-mx-1 divide-y divide-border">
                {open.slice(0, 25).map((t) => (
                  <li key={t.id}>
                    <Link href={`/liaison/tasks/${t.id}`} className="flex flex-col gap-1 rounded-md px-1 py-2.5 hover:bg-surface-hover sm:flex-row sm:items-center sm:justify-between">
                      <span className="min-w-0">
                        <span className="block truncate text-[13.5px] font-medium text-foreground">{t.title}</span>
                        <span className="text-[12px] text-muted">T-{t.task_no}{t.case_no ? ` · ${t.case_no}` : ""} · {t.owner_name}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-2 sm:shrink-0">
                        <StatusBadge status={t.status} />
                        <DueChip due={t.due_date} done={false} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState compact title="Nothing open" description="Every task in this project is done." />
            )}
          </Card>
        </div>

        <aside className="min-w-0 space-y-4">
          <Card title={`Sub-projects (${subProjects.length})`}>
            {subProjects.length ? (
              <ul className="space-y-2">
                {subProjects.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px] font-medium text-foreground">{s.name}</span>
                      <span className="text-[12px] text-muted">Target {fmtDate(s.target_date)}</span>
                    </span>
                    <span className="shrink-0 text-[12.5px] text-subtle">{s.open_tasks} open</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-muted">No sub-projects. Add them in Masters.</p>
            )}
          </Card>
          <Card title="Project details">
            <dl className="space-y-2 text-[13px]">
              {(
                [
                  ["Location", p.location],
                  ["Started", fmtDate(p.start_date)],
                ] as [string, string | null][]
              )
                .filter(([, v]) => v && v !== "—")
                .map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3">
                    <dt className="text-muted">{k}</dt>
                    <dd className="text-right text-foreground">{v}</dd>
                  </div>
                ))}
            </dl>
          </Card>
        </aside>
      </div>
    </div>
  );
}
