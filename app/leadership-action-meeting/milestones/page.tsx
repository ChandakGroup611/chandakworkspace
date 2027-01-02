import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import Link from "next/link";
import ListFilters from "@/components/hod-meet/shared/ListFilters";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { RowLink } from "@/components/hod-meet/shared/RowLink";
import { HodStatus, Progress, fmtDate } from "@/components/hod-meet/bits";
import { getHodLookups, listHodMilestonesAll, type HodMilestoneRow } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Milestones · Leadership Action Meeting · Chandak Workspace" };

function EndNote({ m }: { m: HodMilestoneRow }) {
  if (m.late === null) return null;
  if (m.late > 0) return <span className="block text-[11.5px] font-medium text-danger-text">{m.late} day{m.late === 1 ? "" : "s"} late</span>;
  if (m.late === 0) return <span className="block text-[11.5px] text-warning-text">Ends today</span>;
  return <span className="block text-[11.5px] text-muted">{-m.late} day{m.late === -1 ? "" : "s"} to go</span>;
}

export default async function HodMilestonesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_MILESTONES_VIEW", "HOD_MEET_MANAGE"], noAccessModuleCode: "HOD_MEET" });
  const sp = await searchParams;
  const status = sp.status || "active";
  const [res, lookups] = await Promise.all([listHodMilestonesAll({ status, owner: sp.owner, project: sp.project }), getHodLookups()]);
  if (!res.success) return <ErrorState message={res.error} />;
  const q = (sp.q || "").trim().toLowerCase();
  const rows = q ? res.data.filter((m) => `${m.name} ${m.project_name} ${m.owner_name || ""}`.toLowerCase().includes(q)) : res.data;
  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader title="Milestones" description="Milestones from every project you can see. Open a project to add or change one." breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Milestones" }]} />
      <ListFilters
        compact
        action="/leadership-action-meeting/milestones"
        search={sp.q}
        searchPlaceholder="Search milestones, projects or owners"
        resultLabel={`${rows.length} milestone${rows.length === 1 ? "" : "s"}`}
        fields={[
          { name: "status", label: "Status", type: "select", value: status, defaultValue: "active", options: [{ id: "active", label: "Active" }, { id: "late", label: "Late" }, { id: "completed", label: "Completed" }, { id: "all", label: "Any status" }] },
          { name: "owner", label: "Whose", type: "select", value: sp.owner, anyLabel: "Everyone's", options: [{ id: "me", label: "Mine" }] },
          { name: "project", label: "Project", type: "select", value: sp.project, anyLabel: "Any project", options: lookups.success ? lookups.data.projects.map((p) => ({ id: p.id, label: p.name })) : [] },
        ]}
      />
      {rows.length === 0 ? (
        <EmptyState title="No milestones match" description="Change the filters, or add milestones inside a project." />
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface shadow-sm md:block">
            <table className="w-full text-[13.5px]">
              <thead className="border-b border-border bg-surface-hover/50 text-left text-[12px] text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Milestone</th>
                  <th className="px-3 py-2 font-medium">Project</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Owner</th>
                  <th className="px-3 py-2 font-medium">Start</th>
                  <th className="px-3 py-2 font-medium">End</th>
                  <th className="px-3 py-2 font-medium">Tasks</th>
                  <th className="px-3 py-2 font-medium">Progress</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((m) => (
                  <RowLink key={m.id} href={`/leadership-action-meeting/projects/${m.project_id}?tab=milestones`}>
                    <td className="px-3 py-2 font-medium"><Link href={`/leadership-action-meeting/projects/${m.project_id}?tab=milestones`} className={`hover:underline ${m.status === "Completed" ? "text-subtle line-through" : ""}`}>{m.name}</Link></td>
                    <td className="px-3 py-2 text-subtle">{m.project_name}</td>
                    <td className="px-3 py-2"><HodStatus status={m.status} /></td>
                    <td className="px-3 py-2 text-subtle">{m.owner_name || "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-subtle">{fmtDate(m.start_date)}</td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmtDate(m.end_date)}<EndNote m={m} /></td>
                    <td className="whitespace-nowrap px-3 py-2 text-[12.5px] tabular-nums text-subtle">{m.done + m.open ? `${m.done} closed, ${m.open} open` : "No tasks"}</td>
                    <td className="px-3 py-2"><Progress value={m.pct} /></td>
                  </RowLink>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="space-y-2 md:hidden">
            {rows.map((m) => (
              <li key={m.id}>
                <Link href={`/leadership-action-meeting/projects/${m.project_id}?tab=milestones`} className="block rounded-xl border border-border bg-surface p-3 shadow-sm">
                  <span className="block text-[12px] text-muted">{m.project_name}</span>
                  <span className="mt-0.5 block text-[14px] font-medium">{m.name}</span>
                  <span className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px] text-subtle">
                    <HodStatus status={m.status} />
                    <span className="tabular-nums">Ends {fmtDate(m.end_date)}</span>
                    <span className="tabular-nums">{m.pct}%</span>
                  </span>
                  <EndNote m={m} />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
