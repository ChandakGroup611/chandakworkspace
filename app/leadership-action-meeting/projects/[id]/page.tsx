import React, { cache } from "react";
import { FilesPanel } from "@/components/hod-meet/FilesPanel";
import { SaveAsTemplateButton } from "@/components/hod-meet/Templates";
import { ApprovalsTable } from "@/components/hod-meet/Approvals";
import Link from "next/link";
import { ChevronLeft, Plus } from "lucide-react";
import { ErrorState, EmptyState } from "@/components/ui/feedback/States";
import { HodStatus, Progress, fmtDate } from "@/components/hod-meet/bits";
import { TaskTable } from "@/components/hod-meet/TaskTable";
import { TaskBoard } from "@/components/hod-meet/TaskBoard";
import { GANTT_SCALES, GanttChart } from "@/components/hod-meet/GanttChart";
import { GanttTools } from "@/components/hod-meet/GanttTools";
import { TaskShortcuts } from "@/components/hod-meet/Shortcuts";
import { ViewSwitch } from "@/components/hod-meet/ViewSwitch";
import { ExportTasksButton } from "@/components/hod-meet/ExportTasksButton";
import { AddTaskListButton } from "@/components/hod-meet/ProjectActions";
import { FeedPanel, MilestonesPanel, ProjectMoreActions, TaskListControls } from "@/components/hod-meet/ProjectPanels";
import { MembersPanel, ProjectDashboard } from "@/components/hod-meet/ProjectOverview";
import { getHodLookups, getHodProject, getHodLists, getHodProjectCompany, getHodProjectExtras, listHodApprovals, listHodFiles } from "@/lib/actions/hod-meet";
import { isDone } from "@/lib/hod-meet/constants";

export const dynamic = "force-dynamic";

// the title and the page both need the record: load it once per request
const load = cache(getHodProject);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await load(id);
  return { title: `${r.success ? r.data.project.name : "Project"} · Leadership Action Meeting · Chandak Workspace` };
}

const TABS = [
  { id: "tasks", label: "Tasks" },
  { id: "dashboard", label: "Dashboard" },
  { id: "details", label: "Details" },
  { id: "milestones", label: "Milestones" },
  { id: "members", label: "Members" },
  { id: "feed", label: "Feed" },
  { id: "files", label: "Files" },
  { id: "approvals", label: "Approvals" },
];

export default async function HodProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const [res, extrasRes, lookups, companyRes, filesRes, statusList, apprRes] = await Promise.all([load(id), getHodProjectExtras(id), getHodLookups(id), getHodProjectCompany(id), sp.tab === "files" ? listHodFiles({ projectId: id }) : Promise.resolve(null), getHodLists(), sp.tab === "approvals" ? listHodApprovals({ project: id }) : Promise.resolve(null)]);
  if (!res.success) return <ErrorState message={res.error} />;
  const { project: p, tasklists, milestones, tasks, can, groups } = res.data;
  const extras = extrasRes.success ? extrasRes.data : null;
  const tab = TABS.some((t) => t.id === sp.tab) ? (sp.tab as string) : "tasks";
  const view = sp.view === "board" || sp.view === "timeline" ? sp.view : "list";
  const show = sp.show === "all" ? "all" : "open";
  const base = `/leadership-action-meeting/projects/${p.id}`;
  const visible = show === "all" || view === "board" ? tasks : tasks.filter((t) => !isDone(t.status));
  const topLevel = visible.filter((t) => !t.parent_task_id || !visible.some((x) => x.id === t.parent_task_id));
  const sections = [
    ...tasklists.map((l, i) => ({ list: l, index: i, rows: topLevel.filter((t) => t.tasklist_id === l.id) })),
    { list: null, index: -1, rows: topLevel.filter((t) => !t.tasklist_id || !tasklists.some((l) => l.id === t.tasklist_id)) },
  ].filter((s) => s.rows.length > 0 || (s.list && (show === "all" || can.editProject)));
  const msRows = milestones.map((m) => {
    const listIds = tasklists.filter((l) => l.milestone_id === m.id).map((l) => l.id);
    const inMs = tasks.filter((t) => t.tasklist_id && listIds.includes(t.tasklist_id));
    return { ...m, lists: listIds.length, open: inMs.filter((t) => !isDone(t.status)).length, done: inMs.filter((t) => isDone(t.status)).length };
  });
  const tabLabel = (t: { id: string; label: string }) =>
    t.id === "milestones" ? `Milestones (${milestones.length})` : t.id === "members" && extras ? `Members (${extras.members.length})` : t.id === "feed" && extras?.feed.length ? `Feed (${extras.feed.length})` : t.label;

  return (
    <div className="w-full space-y-4 pb-6">
      <section className="rounded-lg border border-border bg-surface px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-subtle">
          <Link href="/leadership-action-meeting/projects" className="inline-flex items-center gap-1 font-medium hover:text-heading hover:underline">
            <ChevronLeft className="h-3.5 w-3.5" /> Back to projects
          </Link>
          <span className="text-border">|</span>
          {p.group_name && <span>{p.group_name}</span>}
          {extras?.isArchived && <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-semibold text-warning-text">Archived</span>}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center" title={`${p.progress}% complete`}>
              <svg className="h-12 w-12 -rotate-90" viewBox="0 0 44 44" aria-hidden>
                <circle cx="22" cy="22" r="18" fill="none" strokeWidth="4" className="stroke-border" />
                <circle
                  cx="22"
                  cy="22"
                  r="18"
                  fill="none"
                  strokeWidth="4"
                  strokeLinecap="round"
                  className="stroke-primary"
                  strokeDasharray={113.1}
                  strokeDashoffset={113.1 * (1 - Math.max(0, Math.min(100, p.progress)) / 100)}
                />
              </svg>
              <span className="absolute text-[10.5px] font-bold text-heading tabular-nums">
                {p.progress}%
              </span>
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded bg-info/15 px-2 py-0.5 text-[10.5px] font-bold text-info">Project</span>
                <span className="rounded border border-border bg-surface-hover px-2 py-0.5 font-mono text-[11px] font-semibold text-heading">{p.code}</span>
                <HodStatus status={p.status} />
              </div>
              <h1 className="mt-1 truncate text-[20px] font-bold leading-tight text-heading sm:text-[22px]">{p.name}</h1>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {can.editProject && (
              <Link href={`${base}/edit`} className="inline-flex h-9 items-center rounded-md border border-border bg-surface px-3 text-[13px] font-semibold hover:bg-surface-hover">
                Edit project
              </Link>
            )}
            {can.editProject && <AddTaskListButton projectId={p.id} />}
            {can.addTask && (
              <Link href={`/leadership-action-meeting/tasks/new?project=${p.id}`} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground hover:bg-primary-hover">
                <Plus className="h-4 w-4" /> New task
              </Link>
            )}
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3 text-[13px] sm:grid-cols-5">
          <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-subtle">Owner</dt><dd className="font-semibold text-heading">{p.owner_name || "—"}</dd></div>
          <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-subtle">Start</dt><dd className="font-semibold tabular-nums text-heading">{fmtDate(p.start_date)}</dd></div>
          <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-subtle">End</dt><dd className="font-semibold tabular-nums text-heading">{fmtDate(p.end_date)}</dd></div>
          <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-subtle">Open tasks</dt><dd className="font-semibold tabular-nums text-heading">{p.open}{p.overdue ? <span className="text-danger-text"> · {p.overdue} overdue</span> : null}</dd></div>
          <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-subtle">Progress</dt><dd><Progress value={p.progress} /></dd></div>
        </dl>
        {can.editProject && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <span className="text-[12px] font-medium text-subtle">Group and company</span>
            <ProjectMoreActions projectId={p.id} archived={Boolean(extras?.isArchived)} groupId={p.group_id} groups={groups} company={companyRes.success && companyRes.data.ready ? companyRes.data : null} />
          </div>
        )}
      </section>

      <div className="-mx-1 overflow-x-auto px-1">
        <ViewSwitch base={base} params={{}} name="tab" value={tab} options={TABS.map((t) => ({ id: t.id, label: tabLabel(t) }))} label="Project sections" />
      </div>

      {tab === "details" && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_310px]">
          <div className="space-y-3">
            <section className="overflow-hidden rounded-lg border border-border bg-surface">
              <div className="flex items-center justify-between border-b border-border bg-surface-hover/50 px-4 py-2.5 text-[13.5px] font-semibold text-heading">
                Description
                {can.editProject && <Link href={`${base}/edit`} className="text-[12px] font-semibold text-primary hover:underline">Edit</Link>}
              </div>
              <div className="p-4 text-[13.5px]">
                {p.description ? (
                  <p className="whitespace-pre-line text-foreground">{p.description}</p>
                ) : (
                  <p className="text-[12px] uppercase tracking-wide text-muted">No description available</p>
                )}
              </div>
            </section>

            <section className="overflow-hidden rounded-lg border border-border bg-surface">
              <div className="border-b border-border bg-surface-hover/50 px-4 py-2.5 text-[13.5px] font-semibold text-heading">Project information</div>
              <dl className="grid grid-cols-1 gap-x-8 gap-y-3 p-4 sm:grid-cols-2">
                {[
                  { k: "Owner", v: p.owner_name || "—" },
                  { k: "Status", v: <HodStatus status={p.status} /> },
                  { k: "Start date", v: fmtDate(p.start_date) },
                  { k: "End date", v: fmtDate(p.end_date) },
                  { k: "Project prefix", v: p.code },
                  { k: "Project group", v: p.group_name || "Ungrouped" },
                  { k: "Open tasks", v: String(p.open) },
                  { k: "Overdue tasks", v: String(p.overdue || 0) },
                ].map((row) => (
                  <div key={row.k} className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-2">
                    <dt className="text-[12px] font-medium text-subtle">{row.k}</dt>
                    <dd className="min-h-7 border-b border-border pb-1 text-[13px] font-semibold text-heading">{row.v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>

          <aside className="overflow-hidden rounded-lg border border-border bg-surface">
            <div className="border-b border-border bg-surface-hover/50 px-4 py-2.5 text-[13.5px] font-semibold text-heading">Project settings</div>
            <dl className="divide-y divide-border px-4 py-1 text-[13px]">
              <div className="py-2.5">
                <dt className="text-[10px] font-bold uppercase tracking-wider text-muted">Business hours</dt>
                <dd className="mt-0.5 font-semibold text-heading">Standard Business Hours</dd>
              </div>
              <div className="py-2.5">
                <dt className="text-[10px] font-bold uppercase tracking-wider text-muted">Schedule type</dt>
                <dd className="mt-0.5 font-semibold text-heading">Flexible</dd>
              </div>
              <div className="py-2.5">
                <dt className="text-[10px] font-bold uppercase tracking-wider text-muted">Task hierarchy</dt>
                <dd className="mt-0.5 text-[12.5px] font-semibold text-heading">Milestones / Task lists / Tasks / Subtasks</dd>
              </div>
              <div className="py-2.5">
                <dt className="text-[10px] font-bold uppercase tracking-wider text-muted">Archive state</dt>
                <dd className="mt-0.5 font-semibold text-heading">{extras?.isArchived ? "Archived" : "Active"}</dd>
              </div>
            </dl>
          </aside>
        </div>
      )}

      {tab === "dashboard" && <ProjectDashboard tasks={tasks} members={extras?.members || []} statuses={statusList.success ? statusList.data.statuses : undefined} />}

      {tab === "milestones" && (
        <MilestonesPanel projectId={p.id} milestones={msRows} people={lookups.success ? lookups.data.people : []} canEdit={can.editProject} />
      )}

      {tab === "members" && (extras ? <MembersPanel members={extras.members} canManage={extras.canManageAccess} /> : <ErrorState message="Couldn't load the members." />)}

      {tab === "feed" && (extras ? <FeedPanel projectId={p.id} feed={extras.feed} ready={extras.feedReady} canDeleteAny={extras.canManageAccess} /> : <ErrorState message="Couldn't load the feed." />)}

      {tab === "files" &&
        (filesRes && filesRes.success ? (
          <section className="rounded-xl border border-border bg-surface p-4 shadow-sm">
            <p className="mb-3 text-[13px] text-subtle">Drawings, approvals and documents for the whole project. Files added on tasks are listed here too.</p>
            <FilesPanel asCard={false} files={filesRes.data.files} ready={filesRes.data.ready} canUpload={filesRes.data.canUpload} projectId={p.id} canRemoveAny={can.editProject} />
          </section>
        ) : (
          <ErrorState message={filesRes && !filesRes.success ? filesRes.error : "Couldn't load the files."} />
        ))}

      {tab === "approvals" &&
        (apprRes && apprRes.success && apprRes.data.ready ? (
          <ApprovalsTable rows={apprRes.data.rows} canEdit={apprRes.data.canEdit} projects={[{ id: p.id, name: p.name }]} people={lookups.success ? lookups.data.people : []} defaultProject={p.id} />
        ) : (
          <ErrorState message={apprRes && !apprRes.success ? apprRes.error : "The approval tracker is not set up in the database yet."} />
        ))}

      {tab === "tasks" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <ViewSwitch base={base} params={{ show: sp.show }} name="view" value={view} options={[{ id: "list", label: "List" }, { id: "board", label: "Board" }, { id: "timeline", label: "Gantt" }]} label="Task view" />
              {view !== "board" && (
                <ViewSwitch base={base} params={{ view: sp.view }} name="show" value={show} options={[{ id: "open", label: `Open (${tasks.filter((t) => !isDone(t.status)).length})` }, { id: "all", label: `All (${tasks.length})` }]} label="Which tasks" />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {can.editProject && <SaveAsTemplateButton projectId={p.id} projectName={p.name} />}
              {can.addTask && <Link href={`/leadership-action-meeting/import?project=${p.id}`} className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">Import from Excel</Link>}
              {can.export && <ExportTasksButton rows={visible} fileLabel={p.code} />}
              <TaskShortcuts canCreate={can.addTask} />
            </div>
          </div>

          {view === "board" ? (
            tasks.length ? (
              <div className="space-y-2">
                <ViewSwitch base={base} params={{ view: "board", show: sp.show }} name="by" value={sp.by === "priority" || sp.by === "progress" ? sp.by : "status"} options={[{ id: "status", label: "By status" }, { id: "priority", label: "By priority" }, { id: "progress", label: "By % done" }]} label="Group board by" />
                <TaskBoard rows={tasks} showProject={false} groupBy={sp.by === "priority" || sp.by === "progress" ? sp.by : "status"} />
              </div>
            ) : <EmptyState title="No tasks yet" description="Add the first task to this project." />
          ) : view === "timeline" ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <ViewSwitch base={base} params={{ view: "timeline", show: sp.show, labels: sp.labels }} name="scale" defaultId="month" value={GANTT_SCALES.some((s) => s.id === sp.scale) ? (sp.scale as string) : "month"} options={GANTT_SCALES.map((s) => ({ id: s.id, label: s.label }))} label="Gantt scale" />
                <ViewSwitch base={base} params={{ view: "timeline", show: sp.show, scale: sp.scale }} name="labels" value={sp.labels === "on" ? "on" : "off"} options={[{ id: "off", label: "No bar labels" }, { id: "on", label: "Bar labels" }]} label="Bar labels" />
              </div>
              <GanttTools projectId={p.id} projectName={p.name} baselineAt={p.baseline_at} baselineBy={p.baseline_by_name} canBaseline={can.editProject}>
                <GanttChart tasks={visible} lists={tasklists} milestones={milestones} dependencies={res.data.dependencies} scale={sp.scale} calendar={res.data.calendar} showBaseline={!!p.baseline_at} labels={sp.labels === "on"} />
              </GanttTools>
            </div>
          ) : sections.length === 0 ? (
            <EmptyState title={show === "open" ? "No open tasks" : "No tasks yet"} description={show === "open" ? "Every task in this project is closed." : "Add the first task to this project."} />
          ) : (
            sections.map((s) => (
              <section key={s.list?.id || "none"} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-[14.5px] font-semibold text-heading">
                    {s.list?.name || "No task list"} <span className="font-normal text-muted">· {s.rows.length}</span>
                    {s.list?.milestone_id && <span className="ml-2 text-[12.5px] font-normal text-muted">in {milestones.find((m) => m.id === s.list?.milestone_id)?.name}</span>}
                  </h2>
                  {s.list && can.editProject && (
                    <TaskListControls
                      projectId={p.id}
                      list={s.list}
                      milestones={milestones.map((m) => ({ id: m.id, name: m.name }))}
                      first={s.index === 0}
                      last={s.index === tasklists.length - 1}
                      canDelete={can.deleteTask}
                    />
                  )}
                </div>
                {s.rows.length ? <TaskTable rows={s.rows} showProject={false} inlineEdit={can.editAnyTask} canAdd={can.addTask} /> : <p className="text-[13px] text-muted">No {show === "open" ? "open " : ""}tasks in this list.</p>}
              </section>
            ))
          )}
        </>
      )}
    </div>
  );
}
