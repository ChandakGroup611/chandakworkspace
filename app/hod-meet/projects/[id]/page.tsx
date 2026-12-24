import React from "react";
import Link from "next/link";
import { ChevronLeft, Plus } from "lucide-react";
import { ErrorState, EmptyState } from "@/components/ui/feedback/States";
import { Card, HodStatus, Progress, fmtDate } from "@/components/hod-meet/bits";
import { TaskTable } from "@/components/hod-meet/TaskTable";
import { AddTaskListButton } from "@/components/hod-meet/ProjectActions";
import { getHodProject } from "@/lib/actions/hod-meet";
import { isDone } from "@/lib/hod-meet/constants";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await getHodProject(id);
  return { title: `${r.success ? r.data.project.name : "Project"} · HOD Meet · Chandak Workspace` };
}

export default async function HodProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const res = await getHodProject(id);
  if (!res.success) return <ErrorState message={res.error} />;
  const { project: p, tasklists, milestones, tasks, can } = res.data;
  const show = sp.show === "all" ? "all" : "open";
  const visible = show === "all" ? tasks : tasks.filter((t) => !isDone(t.status));
  const sections = [
    ...tasklists.map((l) => ({ id: l.id as string | null, name: l.name, rows: visible.filter((t) => t.tasklist_id === l.id) })),
    { id: null, name: "No task list", rows: visible.filter((t) => !t.tasklist_id || !tasklists.some((l) => l.id === t.tasklist_id)) },
  ].filter((s) => s.rows.length > 0 || (s.id && show === "all"));

  return (
    <div className="w-full space-y-4 pb-6">
      <section className="rounded-xl border border-border bg-surface px-4 py-4 shadow-sm sm:px-5">
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
          <Link href="/hod-meet/projects" className="inline-flex items-center gap-1 hover:text-foreground hover:underline">
            <ChevronLeft className="h-3.5 w-3.5" /> Back to projects
          </Link>
          <span>· {p.code}</span>
          {p.group_name && <span>· {p.group_name}</span>}
        </div>
        <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-[22px] font-semibold leading-tight text-heading sm:text-[24px]">{p.name}</h1>
          <div className="flex flex-wrap items-center gap-2">
            {can.editProject && (
              <Link href={`/hod-meet/projects/${p.id}/edit`} className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">
                Edit project
              </Link>
            )}
            {can.editProject && <AddTaskListButton projectId={p.id} />}
            {can.addTask && (
              <Link href={`/hod-meet/tasks/new?project=${p.id}`} className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
                <Plus className="h-4 w-4" /> New task
              </Link>
            )}
          </div>
        </div>
        <div className="mt-2"><HodStatus status={p.status} /></div>
        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3 text-[13px] sm:grid-cols-5">
          <div><dt className="text-[12px] text-muted">Owner</dt><dd className="font-medium">{p.owner_name || "—"}</dd></div>
          <div><dt className="text-[12px] text-muted">Start</dt><dd className="tabular-nums">{fmtDate(p.start_date)}</dd></div>
          <div><dt className="text-[12px] text-muted">End</dt><dd className="tabular-nums">{fmtDate(p.end_date)}</dd></div>
          <div><dt className="text-[12px] text-muted">Open tasks</dt><dd className="tabular-nums">{p.open}{p.overdue ? <span className="text-danger-text"> · {p.overdue} overdue</span> : null}</dd></div>
          <div><dt className="text-[12px] text-muted">Progress</dt><dd><Progress value={p.progress} /></dd></div>
        </dl>
        {p.description && <p className="mt-3 whitespace-pre-line text-[13.5px] text-subtle">{p.description}</p>}
      </section>

      {milestones.length > 0 && (
        <Card title="Milestones">
          <ul className="divide-y divide-border text-[13.5px]">
            {milestones.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span className="font-medium">{m.name}</span>
                <span className="flex flex-wrap items-center gap-3 text-[12.5px] text-subtle">
                  {m.owner_name && <span>{m.owner_name}</span>}
                  <span className="tabular-nums">{fmtDate(m.start_date)} to {fmtDate(m.end_date)}</span>
                  <HodStatus status={m.status} />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <Link href={`/hod-meet/projects/${p.id}`} className={`rounded-full border px-3 py-1 ${show === "open" ? "border-primary bg-primary/10 font-semibold text-primary" : "border-border"}`}>Open ({tasks.filter((t) => !isDone(t.status)).length})</Link>
        <Link href={`/hod-meet/projects/${p.id}?show=all`} className={`rounded-full border px-3 py-1 ${show === "all" ? "border-primary bg-primary/10 font-semibold text-primary" : "border-border"}`}>All ({tasks.length})</Link>
      </div>

      {sections.length === 0 ? (
        <EmptyState title={show === "open" ? "No open tasks" : "No tasks yet"} description={show === "open" ? "Every task in this project is closed." : "Add the first task to this project."} />
      ) : (
        sections.map((s) => (
          <section key={s.id || "none"} className="space-y-2">
            <h2 className="text-[14.5px] font-semibold text-heading">
              {s.name} <span className="font-normal text-muted">· {s.rows.length}</span>
            </h2>
            {s.rows.length ? <TaskTable rows={s.rows} showProject={false} /> : <p className="text-[13px] text-muted">No tasks in this list.</p>}
          </section>
        ))
      )}
    </div>
  );
}
