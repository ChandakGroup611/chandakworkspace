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
      <section className="rounded-xl border border-border bg-surface px-4 py-4 shadow-sm sm:px-5">
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
          <Link href="/leadership-action-meeting/projects" className="inline-flex items-center gap-1 hover:text-foreground hover:underline">
            <ChevronLeft className="h-3.5 w-3.5" /> Back to projects
          </Link>
          <span>· {p.code}</span>
          {p.group_name && <span>· {p.group_name}</span>}
          {extras?.isArchived && <span>· Archived</span>}
        </div>
        <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
          <h1 className="min-w-0 basis-full text-[22px] font-semibold leading-tight text-heading sm:basis-auto sm:flex-1 sm:text-[24px]">{p.name}</h1>
          <div className="flex flex-wrap items-center gap-2">
            {can.editProject && (
              <Link href={`${base}/edit`} className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">
                Edit project
              </Link>
            )}
            {can.editProject && <AddTaskListButton projectId={p.id} />}
            {can.addTask && (
              <Link href={`/leadership-action-meeting/tasks/new?project=${p.id}`} className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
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
        {can.editProject && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <span className="text-[12.5px] text-muted">Group and company</span>
            <ProjectMoreActions projectId={p.id} archived={Boolean(extras?.isArchived)} groupId={p.group_id} groups={groups} company={companyRes.success && companyRes.data.ready ? companyRes.data : null} />
          </div>
        )}
      </section>

      <div className="-mx-1 overflow-x-auto px-1">
        <ViewSwitch base={base} params={{}} name="tab" value={tab} options={TABS.map((t) => ({ id: t.id, label: tabLabel(t) }))} label="Project sections" />
      </div>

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
