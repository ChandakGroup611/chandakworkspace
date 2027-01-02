import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import Link from "next/link";
import ListFilters from "@/components/hod-meet/shared/ListFilters";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { getHodWorkload } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Owner Summary · Leadership Action Meeting · Chandak Workspace" };

/** Shade a cell by how many tasks fall due in it. */
function Cell({ n, max, href, danger }: { n: number; max: number; href: string; danger?: boolean }) {
  if (!n) return <td className="px-2 py-2 text-center text-muted">·</td>;
  const level = Math.min(4, Math.ceil((n / Math.max(max, 1)) * 4));
  const bg = danger ? "bg-danger-soft text-danger-text" : ["", "bg-primary/10", "bg-primary/20", "bg-primary/30", "bg-primary/45"][level];
  return (
    <td className="px-1 py-1 text-center">
      <Link href={href} className={`block rounded px-2 py-1 tabular-nums font-medium hover:underline ${bg}`}>{n}</Link>
    </td>
  );
}

export default async function HodWorkloadPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_WORKLOAD_VIEW", "HOD_MEET_MANAGE"], noAccessModuleCode: "HOD_MEET" });
  const sp = await searchParams;
  const res = await getHodWorkload({ project: sp.project, group: sp.group });
  if (!res.success) return <ErrorState message={res.error} />;
  const { weeks, rows, projects, groups } = res.data;
  const max = Math.max(1, ...rows.flatMap((r) => r.weeks));
  const qs = (owner: string, extra = "") => `/leadership-action-meeting/tasks?owner=${owner}${sp.project ? `&project=${sp.project}` : ""}${sp.group ? `&group=${sp.group}` : ""}${extra}`;
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader title="Owner Summary" description="Open tasks per person by due week, so you can see who is overloaded before you assign more." breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Owner Summary" }]} />
      <ListFilters
        action="/leadership-action-meeting/workload"
        resultLabel={`${rows.length} people`}
        fields={[
          { name: "group", label: "Group", type: "select", value: sp.group, anyLabel: "Any group", options: groups.map((g) => ({ id: g.id, label: g.name })) },
          { name: "project", label: "Project", type: "select", value: sp.project, anyLabel: "Any project", options: projects.map((p) => ({ id: p.id, label: p.name })) },
        ]}
      />
      {rows.length === 0 ? (
        <EmptyState title="No open tasks" description="Nobody has open tasks in these projects." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
          <table className="w-full min-w-[860px] text-[13px]">
            <thead className="border-b border-border text-left text-[12px] text-muted">
              <tr>
                <th className="px-3 py-2">Person</th>
                <th className="px-2 py-2 text-right">Open</th>
                <th className="px-2 py-2 text-center">Overdue</th>
                {weeks.map((w) => <th key={w.from} className="px-2 py-2 text-center font-medium">{w.label}</th>)}
                <th className="px-2 py-2 text-center">Later</th>
                <th className="px-2 py-2 text-center">No date</th>
                <th className="px-2 py-2 text-right">High</th>
                <th className="px-2 py-2 text-right">At risk</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2 font-medium"><Link href={qs(r.id)} className="hover:underline">{r.name}</Link></td>
                  <td className="px-2 py-2 text-right tabular-nums">{r.open}</td>
                  <Cell n={r.overdue} max={max} href={qs(r.id, "&due=overdue")} danger />
                  {r.weeks.slice(0, 6).map((n, i) => <Cell key={i} n={n} max={max} href={qs(r.id)} />)}
                  <Cell n={r.weeks[6]} max={max} href={qs(r.id)} />
                  <Cell n={r.noDate} max={max} href={qs(r.id, "&due=none")} />
                  <td className="px-2 py-2 text-right tabular-nums">{r.high || ""}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-warning-text">{r.atRisk || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-border px-3 py-2 text-[12px] text-muted">Darker cells have more tasks due. Weeks run Monday to Sunday. Each task counts once, under its first owner.</p>
        </div>
      )}
    </div>
  );
}
