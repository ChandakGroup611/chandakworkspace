import React from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import ListFilters from "@/components/meet/lists/ListFilters";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { RowLink } from "@/components/liaison/RowLink";
import { HodStatus, Progress, fmtDate } from "@/components/hod-meet/bits";
import { GroupButton } from "@/components/hod-meet/ProjectActions";
import { getHodContext, listHodProjects } from "@/lib/actions/hod-meet";
import { PROJECT_STATUSES, type HodProjectRow } from "@/lib/hod-meet/constants";

export const dynamic = "force-dynamic";
export const metadata = { title: "HOD Meet projects · Chandak Workspace" };

function Rows({ rows }: { rows: HodProjectRow[] }) {
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-[13.5px]">
          <thead className="text-left text-[12px] text-muted">
            <tr>
              <th className="px-3 py-1.5 font-medium">Project</th>
              <th className="px-3 py-1.5 font-medium">Owner</th>
              <th className="px-3 py-1.5 font-medium">Dates</th>
              <th className="px-3 py-1.5 text-right font-medium">Open</th>
              <th className="px-3 py-1.5 text-right font-medium">Overdue</th>
              <th className="px-3 py-1.5 font-medium">Progress</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((p) => (
              <RowLink key={p.id} href={`/hod-meet/projects/${p.id}`}>
                <td className="px-3 py-2">
                  <Link href={`/hod-meet/projects/${p.id}`} className="font-medium hover:underline">{p.name}</Link>
                  <span className="ml-2 text-[12px] text-muted">{p.code}</span>
                  {p.status !== "Active" && <span className="ml-2"><HodStatus status={p.status} /></span>}
                </td>
                <td className="px-3 py-2 text-subtle">{p.owner_name || "—"}</td>
                <td className="whitespace-nowrap px-3 py-2 text-[12.5px] tabular-nums text-subtle">{p.start_date || p.end_date ? `${fmtDate(p.start_date)} to ${fmtDate(p.end_date)}` : "No dates"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{p.open}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${p.overdue ? "font-semibold text-danger-text" : "text-muted"}`}>{p.overdue}</td>
                <td className="px-3 py-2"><Progress value={p.progress} /></td>
              </RowLink>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-border md:hidden">
        {rows.map((p) => (
          <li key={p.id}>
            <Link href={`/hod-meet/projects/${p.id}`} className="block px-1 py-2.5">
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

export default async function HodProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctxRes = await getHodContext();
  if (!ctxRes.success) return <ErrorState message={ctxRes.error} />;
  const ctx = ctxRes.data;
  const canCreate = ctx.permissions.includes("HOD_MEET_PROJECT_CREATE") || ctx.permissions.includes("HOD_MEET_MANAGE");
  const res = await listHodProjects({ group: sp.group, status: sp.status || "all", q: sp.q });
  if (!res.success) return <ErrorState message={res.error} />;
  const { groups, rows } = res.data;
  const sections = [
    ...groups.map((g) => ({ id: g.id as string | null, name: g.name, rows: rows.filter((r) => r.group_id === g.id) })),
    { id: null, name: "Not in a group", rows: rows.filter((r) => !r.group_id || !groups.some((g) => g.id === r.group_id)) },
  ].filter((s) => s.rows.length > 0 || (s.id && canCreate && !sp.q && !sp.group));

  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader
        title="Projects"
        breadcrumbs={[{ label: "HOD Meet", href: "/hod-meet" }, { label: "Projects" }]}
        actions={
          canCreate ? (
            <div className="flex flex-wrap items-center gap-2">
              <GroupButton />
              <Link href="/hod-meet/projects/new" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
                <Plus className="h-4 w-4" /> New project
              </Link>
            </div>
          ) : undefined
        }
      />
      <ListFilters
        compact
        action="/hod-meet/projects"
        search={sp.q}
        searchPlaceholder="Search projects by name or code"
        resultLabel={`${rows.length} project${rows.length === 1 ? "" : "s"}`}
        fields={[
          { name: "group", label: "Group", type: "select", value: sp.group, anyLabel: "Any group", options: [...groups.map((g) => ({ id: g.id, label: g.name })), { id: "none", label: "Not in a group" }] },
          { name: "status", label: "Status", type: "select", value: sp.status || "all", defaultValue: "all", options: [{ id: "all", label: "Any status" }, ...PROJECT_STATUSES.map((s) => ({ id: s, label: s }))] },
        ]}
      />
      {sections.length === 0 ? (
        <EmptyState title="No projects match" description="Change the filters to see more projects." />
      ) : (
        sections.map((s) => (
          <section key={s.id || "none"} className="rounded-xl border border-border bg-surface shadow-sm">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
              <h2 className="text-[14.5px] font-semibold text-heading">
                {s.name} <span className="font-normal text-muted">· {s.rows.length}</span>
              </h2>
              {canCreate && s.id && <GroupButton id={s.id} name={s.name} />}
            </div>
            <div className="px-2 py-1">{s.rows.length ? <Rows rows={s.rows} /> : <p className="px-2 py-3 text-[13px] text-muted">No projects in this group.</p>}</div>
          </section>
        ))
      )}
    </div>
  );
}
