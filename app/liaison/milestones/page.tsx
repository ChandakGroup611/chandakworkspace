import React from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { StageApprovals } from "@/components/liaison/StageApprovals";
import { PriorityBadge, StatusBadge } from "@/components/liaison/bits";
import { DueDateCell } from "@/components/ui/data";
import { extractDateExtension } from "@/lib/utils/date-extension";
import { getLiaisonContext, listLiaisonCases, listLiaisonStageApprovals } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";
export const metadata = { title: "Milestones · Liaison · Chandak Workspace" };

export default async function LiaisonMilestonesPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const sp = await searchParams;
  const [ctx, res, approvals] = await Promise.all([getLiaisonContext(), listLiaisonCases(), listLiaisonStageApprovals()]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!res.success) return <ErrorState message={res.error} />;
  const perms = ctx.data.permissions;
  const canCreate = perms.includes("LIAISON_CASE_CREATE") || perms.includes("LIAISON_MANAGE");
  const showAll = sp.show === "all";
  const rows = res.data.filter((c) => showAll || (c.status !== "Closed" && c.status !== "Dropped"));

  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="Milestones"
        description="What has to be achieved, stage by stage. Each stage becomes a task, after approval where it needs one."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Milestones" }]}
        actions={
          canCreate ? (
            <Link href="/liaison/milestones/new" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-medium text-primary-foreground hover:bg-primary/90">
              <Plus className="h-4 w-4" aria-hidden /> Create milestone
            </Link>
          ) : undefined
        }
      />

      {approvals.success && <StageApprovals mine={approvals.data.mine} sentBack={approvals.data.sent_back} />}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-heading">
          {showAll ? "All milestones" : "Open milestones"} <span className="text-[13px] font-normal tabular-nums text-muted">({rows.length})</span>
        </h2>
        <Link href={showAll ? "/liaison/milestones" : "/liaison/milestones?show=all"} className="text-[13px] font-medium text-primary hover:underline">
          {showAll ? "Show open only" : "Show closed too"}
        </Link>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState title="No milestones yet" description={canCreate ? "Create a milestone and add its stages. Tasks are made for you." : "Milestones your manager creates show up here."} />
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((c) => {
            const pct = c.stages_total ? Math.round((c.stages_done / c.stages_total) * 100) : 0;
            return (
              <Link key={c.id} href={`/liaison/cases/${c.id}`} className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4 shadow-sm hover:border-border-active">
                <p className="text-[12px] text-muted">
                  {c.case_no} · {c.project_name}
                  {c.type_name ? ` · ${c.type_name}` : ""}
                </p>
                <p className="text-[15px] font-semibold text-heading">{c.title}</p>
                <div className="flex flex-wrap gap-2">
                  <StatusBadge status={c.status} />
                  {c.priority === "High" && <PriorityBadge priority={c.priority} />}
                </div>
                <div>
                  <div className="flex justify-between text-[12.5px] text-subtle">
                    <span>
                      {c.stages_done} of {c.stages_total} stages
                    </span>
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
                  <span>{c.owner_name || "No owner"} · Target</span>
                  {c.target_date ? <DueDateCell value={c.target_date} done={c.status === "Closed" || c.status === "Dropped"} extension={extractDateExtension(c)} /> : <span>—</span>}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
