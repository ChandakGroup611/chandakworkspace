import React from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import ListFilters from "@/components/hod-meet/shared/ListFilters";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { TaskTable, type TaskGroupBy } from "@/components/hod-meet/TaskTable";
import { ViewPicker } from "@/components/hod-meet/ViewPicker";
import { redirect } from "next/navigation";
import { HOD_PREDEFINED_VIEWS, hodViewHref, type HodViewChoice } from "@/lib/hod-meet/views";
import { TaskBoard } from "@/components/hod-meet/TaskBoard";
import { TaskTimeline } from "@/components/hod-meet/TaskTimeline";
import { Segmented, TabSwitch } from "@/components/hod-meet/ViewSwitch";
import { MoreMenu } from "@/components/hod-meet/MoreMenu";
import { daysLate, isDone } from "@/lib/hod-meet/constants";
import { todayIST } from "@/lib/utils/date-utils";
import { ExportTasksButton, ScheduleExportButton } from "@/components/hod-meet/ExportTasksButton";
import { BulkEditTable } from "@/components/hod-meet/BulkEditTable";
import { TaskShortcuts } from "@/components/hod-meet/Shortcuts";
import { getHodContext, getHodLists, getHodLookups, getHodReasonTypes, getHodTagList, getHodViewPrefs, listHodSavedViews, listHodTasks, listHodTeams } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Leadership Action Meeting tasks · Chandak Workspace" };

export default async function HodTasksPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctxRes = await getHodContext();
  if (!ctxRes.success) return <ErrorState message={ctxRes.error} />;
  const ctx = ctxRes.data;
  const can = (p: string) => ctx.permissions.includes(p as never) || ctx.permissions.includes("HOD_MEET_MANAGE");
  // Views (owner, 28 Dec 2026, as in Zoho): predefined, my views, shared views; favourites and a default view
  const [views, prefsRes] = await Promise.all([listHodSavedViews(), getHodViewPrefs()]);
  const prefs = prefsRes.success ? prefsRes.data : { ready: false, favourites: [] as string[], myDefault: null, allDefault: null };
  const choices: HodViewChoice[] = [
    ...HOD_PREDEFINED_VIEWS.map((v) => ({ key: `p:${v.id}`, label: v.label, qs: v.qs, kind: "predefined" as const })),
    ...(views.success ? views.data.views : []).map((v) => ({
      key: `v:${v.id}`,
      id: v.id,
      label: v.name,
      qs: v.query,
      kind: v.mine ? ("mine" as const) : ("shared" as const),
      owner_name: v.owner_name,
      shared: v.shared,
      canChange: v.mine || can("HOD_MEET_MANAGE"),
    })),
  ];
  const listKeys = Object.keys(sp).filter((k) => sp[k] && !["view", "grp", "by", "export"].includes(k));
  if (listKeys.length === 0 && !sp.view) {
    const def = choices.find((c) => c.key === (prefs.myDefault || prefs.allDefault));
    if (def) redirect(hodViewHref(def));
  }
  const norm = (qs: string) => new URLSearchParams(qs).toString().split("&").filter((x) => x && !x.startsWith("vw=")).sort().join("&");
  const currentQs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && !["view", "grp", "by", "export", "vw"].includes(k)) as [string, string][]).toString() || "status=open";
  const active = choices.find((c) => c.key === sp.vw && norm(c.qs) === norm(currentQs)) || choices.find((c) => c.kind === "predefined" && norm(c.qs) === norm(currentQs)) || null;
  const filters = { owner: sp.owner || "all", status: sp.status || "open", project: sp.project, group: sp.group, due: sp.due, q: sp.q, health: sp.health, team: sp.team, tag: sp.tag, followup: sp.followup, priority: sp.priority };
  const [res, lookups, reasonTypes, statusList, tagList, teams] = await Promise.all([listHodTasks(filters), getHodLookups(), getHodReasonTypes(), getHodLists(), getHodTagList(), listHodTeams()]);
  const tagOptions = tagList.success ? tagList.data.map((g) => ({ id: g, label: g })) : [];
  if (sp.tag && !tagOptions.some((o) => o.id === sp.tag)) tagOptions.unshift({ id: sp.tag, label: sp.tag });
  const teamOptions = teams.success ? teams.data.teams.map((t) => ({ id: t.id, label: t.name })) : [];
  const rows = res.success ? res.data : [];
  const view = sp.view === "board" || sp.view === "timeline" || (sp.view === "bulk" && can("HOD_MEET_TASK_EDIT")) ? sp.view : "list";
  const grp: TaskGroupBy = sp.grp === "none" || sp.grp === "tasklist" ? sp.grp : "project";
  const meetingQs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== "view") as [string, string][]).toString();
  const people = lookups.success ? lookups.data.people.map((p) => ({ id: p.id, label: p.name })) : [];
  const ownerOptions = [{ id: "all", label: "Everyone's" }, { id: "me", label: "Mine" }, { id: "following", label: "Tasks I follow" }, { id: "unassigned", label: "No owner" }, { id: "created", label: "Tasks I added" }, { id: "reports", label: "My team's tasks" }, ...people];
  if (!ownerOptions.some((o) => o.id === filters.owner)) ownerOptions.push({ id: filters.owner, label: "Selected person" });

  const todayStr = todayIST();
  const openRows = rows.filter((t) => !isDone(t.status));
  const lateRows = openRows.filter((t) => t.due_date && t.due_date < todayStr);
  const lateBy = (t: (typeof rows)[number]) => (typeof t.work_days === "number" ? -t.work_days : daysLate(t.due_date, todayStr, false));
  const worst = lateRows.reduce<(typeof rows)[number] | null>((w, t) => (!w || lateBy(t) > lateBy(w) ? t : w), null);
  const summary = !res.success
    ? undefined
    : rows.length === 0
      ? "No tasks match these filters."
      : lateRows.length === 0
        ? `${rows.length} task${rows.length === 1 ? "" : "s"}, none late.`
        : `${lateRows.length} of ${rows.length} tasks are late. ${worst?.title} has waited longest, ${lateBy(worst!)} ${typeof worst?.work_days === "number" ? "working " : ""}days past its due date.`;
  const meetingHref = `/hod-meet/meeting${meetingQs ? `?${meetingQs}` : ""}`;

  return (
    <div className="w-full space-y-2.5 pb-6">
      <PageHeader
        title="Tasks"
        description={summary}
        breadcrumbs={[{ label: "Leadership Action Meeting", href: "/hod-meet" }, { label: "Tasks" }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href={meetingHref} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover">Start review meeting</Link>
            {can("HOD_MEET_TASK_CREATE") && (
              <Link href="/hod-meet/tasks/new" className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-surface px-4 text-[14px] font-semibold hover:bg-surface-hover">
                <Plus className="h-4 w-4" /> Add task
              </Link>
            )}
            <MoreMenu>
              {can("HOD_MEET_TASK_CREATE") && <Link href={`/hod-meet/import${sp.project ? `?project=${sp.project}` : ""}`} className="flex min-h-9 items-center rounded-md px-3 text-[13.5px] hover:bg-surface-hover">Import from Excel</Link>}
              {can("HOD_MEET_EXPORT") && <ExportTasksButton rows={rows} fileLabel="tasks" autoStart={sp.export === "1"} />}
              {can("HOD_MEET_EXPORT") && <ScheduleExportButton />}
              <TaskShortcuts canCreate={can("HOD_MEET_TASK_CREATE")} meetingHref={meetingHref} />
            </MoreMenu>
          </div>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border">
        <TabSwitch base="/hod-meet/tasks" params={sp} name="view" value={view} options={[{ id: "list", label: "List" }, { id: "board", label: "Board" }, { id: "timeline", label: "Timeline" }, ...(can("HOD_MEET_TASK_EDIT") ? [{ id: "bulk", label: "Bulk edit" }] : [])]} label="Task view" />
        {view === "list" && (
          <div className="mb-1.5 flex items-center gap-2">
            <span className="text-[13px] text-muted">Group by</span>
            <Segmented base="/hod-meet/tasks" params={sp} name="grp" value={grp} options={[{ id: "project", label: "Project" }, { id: "tasklist", label: "Task list" }, { id: "none", label: "No grouping" }]} label="Group list by" />
          </div>
        )}
        {view === "board" && (
          <div className="mb-2 flex items-center gap-2">
            <span className="text-[13px] text-muted">Group by</span>
            <Segmented base="/hod-meet/tasks" params={sp} name="by" value={sp.by === "priority" || sp.by === "progress" ? sp.by : "status"} options={[{ id: "status", label: "Status" }, { id: "priority", label: "Priority" }, { id: "progress", label: "% done" }]} label="Group board by" />
          </div>
        )}
      </div>
      <ViewPicker
        choices={choices}
        activeKey={active?.key || null}
        activeLabel={active?.label || "Custom filters"}
        favourites={prefs.favourites}
        myDefault={prefs.myDefault}
        allDefault={prefs.allDefault}
        prefsReady={prefs.ready}
        canManage={can("HOD_MEET_MANAGE")}
        createHref={`/hod-meet/tasks/views/new?from=${encodeURIComponent(currentQs)}`}
      />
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
      {!res.success ? (
        <ErrorState message={res.error} />
      ) : rows.length === 0 ? (
        <EmptyState title="No tasks match" description="Change the filters to see more tasks." />
      ) : view === "bulk" ? (
        <BulkEditTable rows={rows} people={lookups.success ? lookups.data.people : []} reasonTypes={reasonTypes.success ? reasonTypes.data.types : []} />
      ) : view === "board" ? (
        <div className="space-y-2">
          <TaskBoard rows={rows} groupBy={sp.by === "priority" || sp.by === "progress" ? sp.by : "status"} />
        </div>
      ) : view === "timeline" ? (
        <TaskTimeline rows={rows} />
      ) : (
        <div className="space-y-2">
          <TaskTable rows={rows} inlineEdit={can("HOD_MEET_TASK_EDIT")} canAdd={can("HOD_MEET_TASK_CREATE")} groupBy={grp} people={lookups.success ? lookups.data.people : []} />
        </div>
      )}
    </div>
  );
}
