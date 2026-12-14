import React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { NewCaseButton } from "@/components/liaison/CaseClient";
import { PriorityBadge, StatusBadge, fmtDate } from "@/components/liaison/bits";
import { DueDateCell } from "@/components/ui/data";
import { extractDateExtension } from "@/lib/utils/date-extension";
import { getLiaisonContext, getLiaisonLookups, listLiaisonCases } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison cases · Chandak Workspace" };

export default async function LiaisonCasesPage({ searchParams }: { searchParams: Promise<{ new?: string; project?: string }> }) {
  const sp = await searchParams;
  const [ctx, res, lookups] = await Promise.all([getLiaisonContext(), listLiaisonCases(), getLiaisonLookups()]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!res.success) return <ErrorState message={res.error} />;
  const canCreate = ctx.data.permissions.includes("LIAISON_CASE_CREATE") || ctx.data.permissions.includes("LIAISON_MANAGE");
  const rows = res.data;

  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="Cases"
        description="Each approval or permission with an authority, stage by stage."
        actions={canCreate && lookups.success && lookups.data.projects.length ? <NewCaseButton lookups={lookups.data} me={ctx.data.userId} initialOpen={sp.new === "1"} initialProject={sp.project} /> : undefined}
      />
      <p className="text-[13px] text-muted">{rows.length} case{rows.length === 1 ? "" : "s"}</p>
      {rows.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState title="No cases yet" description={canCreate ? "Open a case to plan its stages from a process template." : "Cases opened by your manager will show up here."} />
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((c) => {
            const pct = c.stages_total ? Math.round((c.stages_done / c.stages_total) * 100) : 0;
            return (
              <Link key={c.id} href={`/liaison/cases/${c.id}`} className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4 shadow-sm hover:border-border-active">
                <p className="text-[12px] text-muted">{c.case_no} · {c.project_name}{c.type_name ? ` · ${c.type_name}` : ""}</p>
                <p className="text-[15px] font-semibold text-heading">{c.title}</p>
                <div className="flex flex-wrap gap-2">
                  <StatusBadge status={c.status} />
                  {c.priority === "High" && <PriorityBadge priority={c.priority} />}
                </div>
                <div>
                  <div className="flex justify-between text-[12.5px] text-subtle">
                    <span>{c.stages_done} of {c.stages_total} stages</span>
                    <span className="tabular-nums">{pct}%</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-sunken">
                    <div className={c.overdue_stages ? "h-full bg-danger" : "h-full bg-success"} style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <p className="text-[12.5px] text-subtle">
                  {c.current_stage ? `Now: ${c.current_stage}` : "All stages done"}
                  {c.overdue_stages ? <span className="text-danger-text"> · {c.overdue_stages} behind plan</span> : null}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
                  <span>{c.owner_name || "No owner"} · {c.open_tasks} open task{c.open_tasks === 1 ? "" : "s"} · Target</span>
                  {c.target_date ? (
                    <DueDateCell value={c.target_date} done={c.status === "Closed" || c.status === "Dropped"} extension={extractDateExtension(c)} />
                  ) : (
                    <span>—</span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
