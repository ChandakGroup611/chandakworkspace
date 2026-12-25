import React from "react";
import Link from "next/link";
import { ChevronRight, Plus } from "lucide-react";
import { RowLink } from "@/components/liaison/RowLink";
import ListFilters from "@/components/meet/lists/ListFilters";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { DueChip, PriorityBadge, StatusBadge } from "@/components/liaison/bits";
import { extractDateExtension } from "@/lib/utils/date-extension";
import { getLiaisonContext, getLiaisonLookups, listDeletedLiaisonTasks, listLiaisonTasks, type TaskFilters } from "@/lib/actions/liaison";
import { PRIORITIES, TASK_STATUSES, TASK_TYPES } from "@/lib/liaison/constants";
import { todayIST } from "@/lib/utils/date-utils";
import { DeletedTasks, ExportButton, QuickFilters, TaskBoard, TaskCalendar, TaskRowActions, ViewSwitch } from "@/components/liaison/TaskViews";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison tasks · Chandak Workspace" };

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (d: string) => `${d.slice(8, 10)} ${MON[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
function rangeLabel(what: string, text?: string) {
  if (!text) return null;
  const [a, b = a] = text.split("..");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return null;
  return a === b ? `${what} on ${day(a)}` : `${what} ${day(a)} to ${day(b)}`;
}
function lookupsPeople(res: Awaited<ReturnType<typeof getLiaisonLookups>>) {
  return res.success ? res.data.people.map((p) => ({ id: p.id, label: p.name })) : [];
}

export default async function LiaisonTasksPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctxRes = await getLiaisonContext();
  if (!ctxRes.success) return <ErrorState message={ctxRes.error} />;
  const ctx = ctxRes.data;
  const has = (p: (typeof ctx.permissions)[number]) => ctx.permissions.includes(p) || ctx.permissions.includes("LIAISON_MANAGE");
  // Someone who only views sees everyone's tasks; people who work tasks start on their own.
  const viewOnly = !has("LIAISON_TASK_CREATE") && !has("LIAISON_TASK_EDIT");
  const defaultOwner = ctx.view === "user" && !viewOnly ? "me" : "all";
  const canDelete = has("LIAISON_TASK_DELETE");
  const canExport = has("LIAISON_EXPORT");
  const showDeleted = canDelete && sp.status === "deleted";
  const view = sp.view === "board" || sp.view === "calendar" ? sp.view : "list";
  const defaultStatus = view === "list" && !sp.completed ? "open" : "all";
  const month = /^\d{4}-\d{2}$/.test(sp.month || "") ? (sp.month as string) : todayIST().slice(0, 7);
  const filters: TaskFilters = {
    owner: sp.owner || defaultOwner,
    status: sp.status || defaultStatus,
    project_id: sp.project,
    case_id: sp.milestone,
    task_type: sp.type,
    due: (sp.due as TaskFilters["due"]) || undefined,
    authority: sp.authority,
    approval: sp.approval,
    priority: sp.priority,
    created: sp.created,
    completed: sp.completed,
    q: sp.q,
  };
  const lookupsRes = await getLiaisonLookups();
  const people = lookupsPeople(lookupsRes);
  // A person picked from a chart may not be in the "Whose" list (left the module): keep them selectable.
  const ownerOptions = [{ id: "me", label: "Mine" }, { id: "all", label: "Everyone's" }, ...people];
  if (filters.owner && !ownerOptions.some((o) => o.id === filters.owner)) ownerOptions.push({ id: filters.owner, label: filters.owner.includes(",") ? "Selected people" : "Selected person" });
  const rangeNote = rangeLabel("Created", sp.created) || rangeLabel("Done", sp.completed);
  const [res, lookups, deleted] = await Promise.all([
    showDeleted ? listLiaisonTasks({ ...filters, status: "all" }) : listLiaisonTasks(filters),
    Promise.resolve(lookupsRes),
    showDeleted ? listDeletedLiaisonTasks() : Promise.resolve(null),
  ]);
  const canAdd = ctx.permissions.includes("LIAISON_TASK_CREATE") || ctx.permissions.includes("LIAISON_MANAGE");
  const rows = res.success ? res.data : [];
  const query = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === "string" && v) as [string, string][]).toString();
  const returnTo = sp.returnTo && sp.returnTo.startsWith("/liaison/timeline") ? sp.returnTo : null;

  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader
        title="Tasks"
        description="Visits, letters, follow-ups and payments with an authority."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Tasks" }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {returnTo && (
              <>
                <Link
                  href={returnTo}
                  className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13.5px] font-semibold text-foreground hover:bg-surface-hover sm:h-9"
                >
                  ← Back to Timeline
                </Link>
                <Link
                  href="/liaison/reports?tab=daily"
                  className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13.5px] font-semibold text-primary hover:bg-primary/5 sm:h-9"
                >
                  Activity report
                </Link>
              </>
            )}
            {canExport && <ExportButton rows={rows} />}
            {canAdd && (
              <Link href="/liaison/tasks/new" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
                <Plus className="h-4 w-4" /> New task
              </Link>
            )}
          </div>
        }
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <ViewSwitch current={view} query={query} />
        <QuickFilters
          query={query}
          items={[
            ...(viewOnly ? [] : [{ label: "Mine", set: { owner: "me" } }]),
            { label: "Overdue", set: { status: "open", due: "overdue" } },
            { label: "Due this week", set: { status: "open", due: "week" } },
            { label: "Waiting on authority", set: { status: "Waiting on authority" } },
            { label: "High priority", set: { priority: "High" } },
          ]}
        />
      </div>

      <ListFilters
        compact
        action="/liaison/tasks"
        hidden={{ view: view === "list" ? "" : view, month: view === "calendar" ? month : "", created: sp.created || "", completed: sp.completed || "" }}
        search={sp.q}
        searchPlaceholder="Search title or task number (T-12)"
        resultLabel={showDeleted ? `${deleted?.success ? deleted.data.length : 0} deleted` : `${rows.length} task${rows.length === 1 ? "" : "s"}`}
        fields={[
          { name: "owner", label: "Whose", type: "select", value: filters.owner, defaultValue: defaultOwner, options: ownerOptions },
          { name: "status", label: "Status", type: "select", value: filters.status, defaultValue: defaultStatus, options: [{ id: "open", label: "All open" }, ...TASK_STATUSES.map((s) => ({ id: s, label: s })), { id: "all", label: "Any status" }, ...(canDelete ? [{ id: "deleted", label: "Deleted" }] : [])] },
          { name: "project", label: "Project", type: "multi", value: sp.project, anyLabel: "Any project", options: lookups.success ? lookups.data.projects.map((p) => ({ id: p.id, label: p.name })) : [] },
          {
            name: "milestone",
            label: "Milestone",
            type: "select",
            value: sp.milestone,
            anyLabel: "Any milestone",
            options: lookups.success
              ? lookups.data.cases.filter((c) => !sp.project || sp.project.split(",").includes(c.project_id)).map((c) => ({ id: c.id, label: `${c.case_no} · ${c.title}` }))
              : [],
          },
          { name: "type", label: "Type", type: "multi", value: sp.type, anyLabel: "Any type", options: TASK_TYPES.map((t) => ({ id: t, label: t })) },
          { name: "due", label: "Due", type: "select", value: sp.due, anyLabel: "Any time", options: [{ id: "overdue", label: "Overdue" }, { id: "upcoming", label: "Not yet due" }, { id: "today", label: "Due today" }, { id: "week", label: "Next 7 days" }, { id: "fortnight", label: "Next 14 days" }, { id: "attention", label: "Needs attention" }] },
          { name: "authority", label: "Authority", type: "multi", value: sp.authority, anyLabel: "Any authority", options: [{ id: "none", label: "No authority" }, ...(lookups.success ? lookups.data.authorities.map((a) => ({ id: a.id, label: a.name })) : [])] },
          { name: "priority", label: "Priority", type: "multi", value: sp.priority, anyLabel: "Any priority", options: PRIORITIES.map((p) => ({ id: p, label: p })) },
          { name: "approval", label: "Approval", type: "select", value: sp.approval, anyLabel: "Any", options: [{ id: "pending", label: "Waiting for approval" }] },
        ]}
      />

      {rangeNote && (
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-subtle">
          <span className="rounded-full border border-border bg-surface px-3 py-1">{rangeNote}</span>
          <Link href={`/liaison/tasks?${new URLSearchParams(Object.entries(sp).filter(([k, v]) => k !== "created" && k !== "completed" && typeof v === "string" && v) as [string, string][]).toString()}`} className="text-primary hover:underline">Clear date range</Link>
        </p>
      )}

      {showDeleted ? (
        deleted && !deleted.success ? <ErrorState message={deleted.error} /> : <DeletedTasks rows={deleted?.success ? deleted.data : []} />
      ) : !res.success ? (
        <ErrorState message={res.error} />
      ) : view === "board" ? (
        <TaskBoard key={rows.map((r) => r.id + r.status).join()} rows={rows} />
      ) : view === "calendar" ? (
        <TaskCalendar rows={rows} month={month} query={query} />
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState title="No tasks match" description={canAdd ? "Change the filters, or add the first task for this project." : "Change the filters to see more."} />
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface shadow-sm md:block">
            <table className="w-full text-left text-[13.5px]">
              <thead className="border-b border-border bg-sunken text-[12px] font-semibold text-subtle">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Task</th>
                  <th className="px-3 py-2.5 font-semibold">Project</th>
                  <th className="px-3 py-2.5 font-semibold">Authority</th>
                  <th className="px-3 py-2.5 font-semibold">Owner</th>
                  <th className="px-3 py-2.5 font-semibold">Priority</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold">Due</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => (
                  <RowLink key={t.id} href={`/liaison/tasks/${t.id}`} className="border-b border-border last:border-0">
                    <td className="max-w-[360px] px-4 py-2.5">
                      <Link href={`/liaison/tasks/${t.id}`} className="block truncate font-medium text-foreground hover:underline">{t.title}</Link>
                      <span className="text-[12px] text-muted">
                        T-{t.task_no} · {t.task_type}
                        {t.case_no && t.case_id ? <> · <Link href={`/liaison/cases/${t.case_id}`} className="hover:text-foreground hover:underline">{t.case_no}</Link></> : null}
                        {t.checklist.length ? ` · ${t.checklist.filter((c) => c.done).length}/${t.checklist.length} checklist` : ""}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-subtle"><Link href={`/liaison/projects/${t.project_id}`} className="hover:text-foreground hover:underline">{t.project_name}</Link></td>
                    <td className="px-3 py-2.5 text-subtle">{t.authority_name || "—"}</td>
                    <td className="px-3 py-2.5 text-subtle">{t.owner_name}</td>
                    <td className="px-3 py-2.5"><PriorityBadge priority={t.priority} /></td>
                    <td className="px-3 py-2.5"><StatusBadge status={t.status} /></td>
                    <td className="px-4 py-2.5"><DueChip due={t.due_date} done={t.status === "Done"} extension={extractDateExtension(t)} /></td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <TaskRowActions taskId={t.id} taskNo={t.task_no} title={t.title} canEdit={t.can_edit} canDelete={t.can_delete} />
                        <Link href={`/liaison/tasks/${t.id}`} aria-label={`Open T-${t.task_no}`} className="inline-flex h-9 w-6 items-center justify-center text-muted hover:text-foreground">
                          <ChevronRight className="h-4 w-4" aria-hidden />
                        </Link>
                      </div>
                    </td>
                  </RowLink>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="space-y-2 md:hidden">
            {rows.map((t) => (
              <li key={t.id} className="rounded-xl border border-border bg-surface p-3 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/liaison/tasks/${t.id}`} className="min-w-0 flex-1">
                    <p className="text-[12px] text-muted">T-{t.task_no} · {t.project_name}</p>
                    <p className="mt-0.5 text-[14px] font-medium text-foreground">{t.title}</p>
                  </Link>
                  <TaskRowActions taskId={t.id} taskNo={t.task_no} title={t.title} canEdit={t.can_edit} canDelete={t.can_delete} />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <StatusBadge status={t.status} />
                  <DueChip due={t.due_date} done={t.status === "Done"} extension={extractDateExtension(t)} />
                  <span className="text-[12.5px] text-subtle">{t.owner_name}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
