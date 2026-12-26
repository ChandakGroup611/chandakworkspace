import React from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import ListFilters from "@/components/hod-meet/shared/ListFilters";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { TaskTable, type TaskGroupBy } from "@/components/hod-meet/TaskTable";
import { QuickViews } from "@/components/hod-meet/QuickViews";
import { TaskBoard } from "@/components/hod-meet/TaskBoard";
import { TaskTimeline } from "@/components/hod-meet/TaskTimeline";
import { ViewSwitch } from "@/components/hod-meet/ViewSwitch";
import { ExportTasksButton, ScheduleExportButton } from "@/components/hod-meet/ExportTasksButton";
import { BulkEditTable } from "@/components/hod-meet/BulkEditTable";
import { SavedViews } from "@/components/hod-meet/SavedViews";
import { TaskShortcuts } from "@/components/hod-meet/Shortcuts";
import { getHodContext, getHodLists, getHodLookups, getHodReasonTypes, getHodTagList, listHodSavedViews, listHodTasks, listHodTeams } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Leadership Action Meeting tasks · Chandak Workspace" };

export default async function HodTasksPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctxRes = await getHodContext();
  if (!ctxRes.success) return <ErrorState message={ctxRes.error} />;
  const ctx = ctxRes.data;
  const can = (p: string) => ctx.permissions.includes(p as never) || ctx.permissions.includes("HOD_MEET_MANAGE");
  const filters = { owner: sp.owner || "all", status: sp.status || "open", project: sp.project, group: sp.group, due: sp.due, q: sp.q, health: sp.health, team: sp.team, tag: sp.tag, followup: sp.followup, priority: sp.priority };
  const [res, lookups, reasonTypes, views, statusList, tagList, teams] = await Promise.all([listHodTasks(filters), getHodLookups(), getHodReasonTypes(), listHodSavedViews(), getHodLists(), getHodTagList(), listHodTeams()]);
  const tagOptions = tagList.success ? tagList.data.map((g) => ({ id: g, label: g })) : [];
  if (sp.tag && !tagOptions.some((o) => o.id === sp.tag)) tagOptions.unshift({ id: sp.tag, label: sp.tag });
  const teamOptions = teams.success ? teams.data.teams.map((t) => ({ id: t.id, label: t.name })) : [];
  const rows = res.success ? res.data : [];
  const view = sp.view === "board" || sp.view === "timeline" || (sp.view === "bulk" && can("HOD_MEET_TASK_EDIT")) ? sp.view : "list";
  const grp: TaskGroupBy = sp.grp === "tasklist" || sp.grp === "project" ? sp.grp : "none";
  const meetingQs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== "view") as [string, string][]).toString();
  const people = lookups.success ? lookups.data.people.map((p) => ({ id: p.id, label: p.name })) : [];
  const ownerOptions = [{ id: "all", label: "Everyone's" }, { id: "me", label: "Mine" }, { id: "following", label: "Tasks I follow" }, { id: "unassigned", label: "No owner" }, { id: "created", label: "Tasks I added" }, { id: "reports", label: "My team's tasks" }, ...people];
  if (!ownerOptions.some((o) => o.id === filters.owner)) ownerOptions.push({ id: filters.owner, label: "Selected person" });

  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader
        title="Tasks"
        breadcrumbs={[{ label: "Leadership Action Meeting", href: "/hod-meet" }, { label: "Tasks" }]}
        actions={
          can("HOD_MEET_TASK_CREATE") ? (
            <Link href="/hod-meet/tasks/new" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
              <Plus className="h-4 w-4" /> New task
            </Link>
          ) : undefined
        }
      />
      <QuickViews current={new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && !["view", "grp", "by", "export"].includes(k)) as [string, string][]).toString() || "status=open"} />
      <ListFilters
        compact
        hidden={sp.view ? { view: sp.view } : {}}
        action="/hod-meet/tasks"
        search={sp.q}
        searchPlaceholder="Search tasks by title, code or tag"
        resultLabel={`${rows.length} task${rows.length === 1 ? "" : "s"}`}
        fields={[
          { name: "owner", label: "Whose", type: "select", value: filters.owner, defaultValue: "all", options: ownerOptions },
          { name: "status", label: "Status", type: "select", value: filters.status, defaultValue: "open", options: [{ id: "open", label: "All open" }, ...(statusList.success ? statusList.data.statuses : []).map((s) => ({ id: s, label: s })), { id: "all", label: "Any status" }] },
          { name: "due", label: "Due", type: "select", value: sp.due, anyLabel: "Any time", options: [{ id: "overdue", label: "Overdue" }, { id: "today", label: "Due today" }, { id: "week", label: "Next 7 days" }, { id: "none", label: "No due date" }, { id: "slipped", label: "Due date moved" }] },
          { name: "health", label: "Check-in", type: "select", value: sp.health, anyLabel: "Any", options: [{ id: "risk", label: "At risk or blocked" }, { id: "blocked", label: "Blocked" }, { id: "stale", label: "No check-in this week" }] },
          { name: "group", label: "Group", type: "select", value: sp.group, anyLabel: "Any group", options: lookups.success ? lookups.data.groups.map((g) => ({ id: g.id, label: g.name })) : [] },
          { name: "project", label: "Project", type: "select", value: sp.project, anyLabel: "Any project", options: lookups.success ? lookups.data.projects.map((p) => ({ id: p.id, label: p.name })) : [] },
          ...(tagOptions.length ? [{ name: "tag", label: "Tag", type: "select" as const, value: sp.tag, anyLabel: "Any tag", options: tagOptions }] : []),
          ...(teamOptions.length ? [{ name: "team", label: "Team", type: "select" as const, value: sp.team, anyLabel: "Any team", options: teamOptions }] : []),
          { name: "followup", label: "Follow-up", type: "select", value: sp.followup, anyLabel: "Any", options: [{ id: "1", label: "Follow-up required" }] },
          { name: "priority", label: "Priority", type: "select", value: sp.priority, anyLabel: "Any priority", options: (statusList.success ? statusList.data.priorities : []).map((p) => ({ id: p, label: p })) },
        ]}
      />
      {views.success && views.data.ready && <SavedViews views={views.data.views} canShare={can("HOD_MEET_PROJECT_EDIT")} canRemoveAny={can("HOD_MEET_MANAGE")} />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ViewSwitch base="/hod-meet/tasks" params={sp} name="view" value={view} options={[{ id: "list", label: "List" }, { id: "board", label: "Board" }, { id: "timeline", label: "Timeline" }, ...(can("HOD_MEET_TASK_EDIT") ? [{ id: "bulk", label: "Bulk edit" }] : [])]} label="Task view" />
        <div className="flex flex-wrap items-center gap-2">
          <TaskShortcuts canCreate={can("HOD_MEET_TASK_CREATE")} meetingHref={`/hod-meet/meeting${meetingQs ? `?${meetingQs}` : ""}`} />
          <Link href={`/hod-meet/meeting${meetingQs ? `?${meetingQs}` : ""}`} className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">Start review meeting</Link>
          {can("HOD_MEET_TASK_CREATE") && <Link href={`/hod-meet/import${sp.project ? `?project=${sp.project}` : ""}`} className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">Import from Excel</Link>}
          {can("HOD_MEET_EXPORT") && <ExportTasksButton rows={rows} fileLabel="tasks" autoStart={sp.export === "1"} />}
          {can("HOD_MEET_EXPORT") && <ScheduleExportButton />}
        </div>
      </div>
      {!res.success ? (
        <ErrorState message={res.error} />
      ) : rows.length === 0 ? (
        <EmptyState title="No tasks match" description="Change the filters to see more tasks." />
      ) : view === "bulk" ? (
        <BulkEditTable rows={rows} people={lookups.success ? lookups.data.people : []} reasonTypes={reasonTypes.success ? reasonTypes.data.types : []} />
      ) : view === "board" ? (
        <div className="space-y-2">
          <ViewSwitch base="/hod-meet/tasks" params={sp} name="by" value={sp.by === "priority" || sp.by === "progress" ? sp.by : "status"} options={[{ id: "status", label: "By status" }, { id: "priority", label: "By priority" }, { id: "progress", label: "By % done" }]} label="Group board by" />
          <TaskBoard rows={rows} groupBy={sp.by === "priority" || sp.by === "progress" ? sp.by : "status"} />
        </div>
      ) : view === "timeline" ? (
        <TaskTimeline rows={rows} />
      ) : (
        <div className="space-y-2">
          <ViewSwitch base="/hod-meet/tasks" params={sp} name="grp" value={grp} options={[{ id: "none", label: "No grouping" }, { id: "tasklist", label: "By task list" }, { id: "project", label: "By project" }]} label="Group list by" />
          <TaskTable rows={rows} inlineEdit={can("HOD_MEET_TASK_EDIT")} canAdd={can("HOD_MEET_TASK_CREATE")} groupBy={grp} people={lookups.success ? lookups.data.people : []} />
        </div>
      )}
    </div>
  );
}
