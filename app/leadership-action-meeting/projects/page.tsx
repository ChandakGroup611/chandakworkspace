import React from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import ListFilters from "@/components/hod-meet/shared/ListFilters";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { RowLink } from "@/components/hod-meet/shared/RowLink";
import { Avatar, HodStatus, Progress, fmtDate } from "@/components/hod-meet/bits";
import { GroupButton } from "@/components/hod-meet/ProjectActions";
import { ViewSwitch } from "@/components/hod-meet/ViewSwitch";
import { getHodContext, listHodProjects, getHodSetup } from "@/lib/actions/hod-meet";
import { PROJECT_STATUSES, type HodProjectRow } from "@/lib/hod-meet/constants";
import { todayIST } from "@/lib/utils/date-utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Leadership Action Meeting projects · Chandak Workspace" };

/** "95 days to go" or "12 days past the end date", as Zoho shows next to the end date. */
function EndNote({ end, status }: { end: string | null; status: string }) {
  if (!end || status === "Completed") return null;
  const d = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${todayIST()}T00:00:00Z`)) / 86400000);
  return <span className={`block text-[11.5px] ${d < 0 ? "text-danger-text" : "text-muted"}`}>{d === 0 ? "Ends today" : d > 0 ? `${d} day${d === 1 ? "" : "s"} to go` : `${-d} day${d === -1 ? "" : "s"} past the end date`}</span>;
}

function Rows({ rows }: { rows: HodProjectRow[] }) {
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-[13.5px]">
          <thead className="border-b border-border bg-surface-hover/60 text-left text-[12px] text-subtle">
            <tr>
              <th className="px-3 py-2 font-semibold">Project</th>
              <th className="px-3 py-2 font-semibold">Status</th>
              <th className="px-3 py-2 font-semibold">Owner</th>
              <th className="px-3 py-2 font-semibold">Dates</th>
              <th className="px-3 py-2 font-semibold">Tasks (closed / open)</th>
              <th className="px-3 py-2 text-right font-semibold">Overdue</th>
              <th className="px-3 py-2 font-semibold">Milestones</th>
              <th className="px-3 py-2 font-semibold">Progress</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((p) => {
              const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
              return (
              <RowLink key={p.id} href={`/leadership-action-meeting/projects/${p.id}`}>
                <td className="px-3 py-2.5">
                  <Link href={`/leadership-action-meeting/projects/${p.id}`} className="font-semibold text-heading hover:text-primary hover:underline">{p.name}</Link>
                  <span className="ml-2 tabular-nums text-[12.5px] font-medium text-muted">{p.code}</span>
                  {p.stage && <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-[11px] text-subtle">{p.stage}</span>}
                </td>
                <td className="px-3 py-2.5"><HodStatus status={p.status} /></td>
                <td className="px-3 py-2.5 text-subtle">{p.owner_name || "—"}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-[12.5px] tabular-nums text-subtle">
                  {p.start_date || p.end_date ? `${fmtDate(p.start_date)} to ${fmtDate(p.end_date)}` : "No dates"}
                  <EndNote end={p.end_date} status={p.status} />
                </td>
                <td className="px-3 py-2.5">
                  <span className="inline-flex items-center gap-2 text-[12px] font-semibold tabular-nums text-subtle" title={`${p.done} closed · ${p.open} open (${pct}%)`}>
                    <span className="text-heading">{p.done}</span>
                    <span className="relative h-4 w-20 overflow-hidden rounded bg-surface-hover border border-border">
                      <span className="block h-full bg-success" style={{ width: `${pct}%` }} />
                      <span className={`absolute inset-0 flex items-center justify-center text-[10px] font-bold ${pct >= 50 ? "text-white" : "text-heading"}`}>{pct}%</span>
                    </span>
                    <span className="text-muted">{p.open}</span>
                  </span>
                </td>
                <td className={`px-3 py-2.5 text-right tabular-nums ${p.overdue ? "font-semibold text-danger-text" : "text-muted"}`}>{p.overdue}</td>
                <td className="px-3 py-2.5 text-[12.5px] tabular-nums text-subtle">{p.milestones_total ? `${p.milestones_open} open of ${p.milestones_total}` : "—"}</td>
                <td className="px-3 py-2.5"><Progress value={p.progress} /></td>
              </RowLink>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-border md:hidden">
        {rows.map((p) => (
          <li key={p.id}>
            <Link href={`/leadership-action-meeting/projects/${p.id}`} className="block px-1 py-2.5">
              <span className="block text-[14px] font-medium">{p.name}</span>
              <span className="block text-[12px] text-muted">{p.code}{p.owner_name ? ` · ${p.owner_name}` : ""}</span>
              <span className="mt-1.5 flex flex-wrap items-center gap-3 text-[12.5px]">
                <span className="tabular-nums">{p.open} open</span>
                {p.overdue > 0 && <span className="font-medium tabular-nums text-danger-text">{p.overdue} overdue</span>}
                <Progress value={p.progress} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

const dayN = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86400000;

/** Projects on a timeline (Zoho's Gantt view of projects): planned start to end, with progress filled in. */
function ProjectTimeline({ rows }: { rows: HodProjectRow[] }) {
  const dated = rows.filter((r) => r.start_date || r.end_date).sort((a, b) => (a.start_date || a.end_date || "").localeCompare(b.start_date || b.end_date || ""));
  if (!dated.length) return <EmptyState title="No dates to draw" description="None of these projects has a start or end date." />;
  const today = todayIST();
  const min = Math.min(...dated.map((r) => dayN(r.start_date || r.end_date!)), dayN(today)) - 10;
  const max = Math.max(...dated.map((r) => dayN(r.end_date || r.start_date!)), dayN(today)) + 10;
  const pct = (v: number) => `${((v - min) / Math.max(max - min, 1)) * 100}%`;
  const years: number[] = [];
  for (let y = new Date(min * 86400000).getUTCFullYear(); y <= new Date(max * 86400000).getUTCFullYear(); y++) years.push(y);
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-surface">
      <div className="min-w-[760px]">
        <div className="relative ml-[240px] h-7 border-b border-border text-[11px] text-muted">
          {years.map((y) => {
            const v = Date.UTC(y, 0, 1) / 86400000;
            return v >= min && v <= max ? <span key={y} className="absolute top-1.5 -translate-x-1/2" style={{ left: pct(v) }}>{y}</span> : null;
          })}
        </div>
        <ul>
          {dated.map((r) => {
            const s = dayN(r.start_date || r.end_date!);
            const e = Math.max(dayN(r.end_date || r.start_date!), s) + 1;
            return (
              <li key={r.id} className="flex items-center border-b border-border last:border-b-0">
                <Link href={`/leadership-action-meeting/projects/${r.id}`} className="w-[240px] shrink-0 truncate px-3 py-2 text-[13px] hover:underline" title={r.name}>
                  <span className="block truncate font-medium">{r.name}</span>
                  <span className="block truncate text-[11.5px] text-muted">{r.code} · {fmtDate(r.start_date)} to {fmtDate(r.end_date)}</span>
                </Link>
                <div className="relative h-10 flex-1">
                  <span className="absolute inset-y-0 w-px bg-danger-text/60" style={{ left: pct(dayN(today)) }} aria-hidden="true" />
                  <span className="absolute top-3 h-4 overflow-hidden rounded-full border border-primary/40 bg-primary/10" style={{ left: pct(s), width: `max(6px, calc(${pct(e)} - ${pct(s)}))` }} title={`${r.progress}% done, ${r.overdue} overdue`}>
                    <span className="block h-full bg-primary/60" style={{ width: `${r.progress}%` }} />
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        <p className="border-t border-border px-3 py-2 text-[12px] text-muted">The filled part of each bar is the share of tasks done. The red line is today.{rows.length > dated.length ? ` ${rows.length - dated.length} project${rows.length - dated.length === 1 ? " has" : "s have"} no dates and ${rows.length - dated.length === 1 ? "is" : "are"} not shown.` : ""}</p>
      </div>
    </div>
  );
}

export default async function HodProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctxRes = await getHodContext();
  if (!ctxRes.success) return <ErrorState message={ctxRes.error} />;
  const ctx = ctxRes.data;
  const canCreate = ctx.permissions.includes("HOD_MEET_PROJECT_CREATE") || ctx.permissions.includes("HOD_MEET_MANAGE");
  const [res, setup] = await Promise.all([listHodProjects({ group: sp.group, status: sp.status || "all", q: sp.q, stage: sp.stage }), getHodSetup()]);
  const stages = setup.success ? setup.data.stages : [];
  if (!res.success) return <ErrorState message={res.error} />;
  const { groups, rows } = res.data;
  const view = sp.view === "list" || sp.view === "timeline" || sp.view === "groups" ? sp.view : "group";
  const sections = [
    ...groups.map((g) => ({ id: g.id as string | null, name: g.name, rows: rows.filter((r) => r.group_id === g.id) })),
    { id: null, name: "Not in a group", rows: rows.filter((r) => !r.group_id || !groups.some((g) => g.id === r.group_id)) },
  ].filter((s) => s.rows.length > 0 || (s.id && canCreate && !sp.q && !sp.group));

  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader
        title="Projects"
        breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Projects" }]}
        actions={
          canCreate ? (
            <div className="flex flex-wrap items-center gap-2">
              <GroupButton />
              <Link href="/leadership-action-meeting/projects/new" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
                <Plus className="h-4 w-4" /> New project
              </Link>
            </div>
          ) : undefined
        }
      />
      <ListFilters
        compact
        hidden={sp.view ? { view: sp.view } : {}}
        action="/leadership-action-meeting/projects"
        search={sp.q}
        searchPlaceholder="Search projects by name or code"
        resultLabel={`${rows.length} project${rows.length === 1 ? "" : "s"}`}
        fields={[
          { name: "group", label: "Group", type: "select", value: sp.group, anyLabel: "Any group", options: [...groups.map((g) => ({ id: g.id, label: g.name })), { id: "none", label: "Not in a group" }] },
          ...(stages.length ? [{ name: "stage", label: "Stage", type: "select" as const, value: sp.stage, anyLabel: "Any stage", options: [...stages.map((x) => ({ id: x, label: x })), { id: "none", label: "No stage" }] }] : []),
          { name: "status", label: "Status", type: "select", value: sp.status || "all", defaultValue: "all", options: [{ id: "all", label: "Any status" }, ...PROJECT_STATUSES.map((s) => ({ id: s, label: s })), { id: "archived", label: "Archived" }] },
        ]}
      />
      <ViewSwitch base="/leadership-action-meeting/projects" params={{ group: sp.group, status: sp.status, q: sp.q, stage: sp.stage }} name="view" value={view} options={[{ id: "group", label: "By group" }, { id: "list", label: "List" }, { id: "groups", label: "Groups" }, { id: "timeline", label: "Timeline" }]} label="Project view" />
      {view === "timeline" ? (
        <ProjectTimeline rows={rows} />
      ) : view === "groups" ? (
        sections.length === 0 ? (
          <EmptyState title="No project groups" description="Create a group to organise projects." />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {sections.map((s) => (
              <Link
                key={s.id || "none"}
                href={s.id ? `/leadership-action-meeting/projects?group=${s.id}` : "/leadership-action-meeting/projects?group=none"}
                className="flex items-center gap-3 rounded-lg border border-border bg-surface p-4 transition-colors hover:border-primary"
              >
                <Avatar name={s.name} size={40} />
                <div className="min-w-0">
                  <div className="truncate text-[14px] font-semibold text-heading">{s.name}</div>
                  <div className="text-[12.5px] text-subtle tabular-nums">
                    {s.rows.length === 0 ? "No projects" : `${s.rows.length} project${s.rows.length === 1 ? "" : "s"}`}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )
      ) : view === "list" ? (
        rows.length ? <section className="overflow-hidden rounded-lg border border-border bg-surface"><Rows rows={rows} /></section> : <EmptyState title="No projects match" description="Change the filters to see more projects." />
      ) : sections.length === 0 ? (
        <EmptyState title="No projects match" description="Change the filters to see more projects." />
      ) : (
        sections.map((s) => (
          <section key={s.id || "none"} className="overflow-hidden rounded-lg border border-border bg-surface">
            <div className="flex items-center justify-between gap-3 border-b border-border bg-surface-hover/50 px-4 py-2">
              <h2 className="text-[14px] font-semibold text-heading">
                {s.name} <span className="font-normal text-subtle">· {s.rows.length}</span>
              </h2>
              {canCreate && s.id && <GroupButton id={s.id} name={s.name} />}
            </div>
            <div>{s.rows.length ? <Rows rows={s.rows} /> : <p className="px-4 py-3 text-[13px] text-muted">No projects in this group.</p>}</div>
          </section>
        ))
      )}
    </div>
  );
}
