import React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { PriorityBadge, StatusBadge, fmtDate } from "@/components/liaison/bits";
import ListFilters from "@/components/meet/lists/ListFilters";
import { DueDateCell } from "@/components/ui/data";
import { extractDateExtension } from "@/lib/utils/date-extension";
import { getLiaisonContext, getLiaisonLookups, listLiaisonCases } from "@/lib/actions/liaison";
import { CASE_STATUSES } from "@/lib/liaison/constants";

export const dynamic = "force-dynamic";
export const metadata = { title: "Milestones · Liaison · Chandak Workspace" };

export default async function LiaisonMilestonesPage({ searchParams }: { searchParams: Promise<{ new?: string; project?: string; status?: string; behind?: string; q?: string }> }) {
  const sp = await searchParams;
  const [ctx, res, lookups] = await Promise.all([getLiaisonContext(), listLiaisonCases(), getLiaisonLookups()]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!res.success) return <ErrorState message={res.error} />;
  const canCreate = ctx.data.permissions.includes("LIAISON_CASE_CREATE") || ctx.data.permissions.includes("LIAISON_MANAGE");
  // One way to start one: the full planner (saved route, stages, approvers). Old "?new=1" links go there.
  if (sp.new === "1" && canCreate) redirect("/liaison/milestones/new" + (sp.project ? `?project=${encodeURIComponent(sp.project)}` : ""));
  // Same filters the dashboard links use: status=open (not closed or dropped), a project, behind=1 (a stage past its plan).
  const status = sp.status || "all";
  const q = (sp.q || "").trim().toLowerCase();
  const rows = res.data.filter(
    (c) =>
      (status === "all" || (status === "open" ? c.status !== "Closed" && c.status !== "Dropped" : c.status === status)) &&
      (!sp.project || c.project_id === sp.project) &&
      (sp.behind !== "1" || c.overdue_stages > 0) &&
      (!q || `${c.case_no} ${c.title}`.toLowerCase().includes(q))
  );

  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="Milestones"
        description="Each approval or permission with an authority, planned stage by stage. Each stage becomes a task, after approval where it needs one."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Milestones" }]}
        actions={
          canCreate && lookups.success && lookups.data.projects.length ? (
            <Link href="/liaison/milestones/new" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
              <Plus className="h-4 w-4" aria-hidden /> Create milestone
            </Link>
          ) : undefined
        }
      />
      <ListFilters
        compact
        action="/liaison/milestones"
        search={sp.q}
        searchPlaceholder="Search milestone number or title"
        resultLabel={`${rows.length} milestone${rows.length === 1 ? "" : "s"}`}
        fields={[
          { name: "status", label: "Status", type: "select", value: status, defaultValue: "all", options: [{ id: "all", label: "Any status" }, { id: "open", label: "In progress (not closed)" }, ...CASE_STATUSES.map((s) => ({ id: s, label: s }))] },
          { name: "project", label: "Project", type: "select", value: sp.project, anyLabel: "Any project", options: lookups.success ? lookups.data.projects.map((p) => ({ id: p.id, label: p.name })) : [] },
          { name: "behind", label: "Plan", type: "select", value: sp.behind, anyLabel: "On plan or behind", options: [{ id: "1", label: "Behind plan" }] },
        ]}
      />
      {rows.length === 0 && res.data.length > 0 ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState title="No milestones match" description="Change the filters to see more." />
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState title="No milestones yet" description={canCreate ? "Create a milestone and plan its stages, or start from a saved route." : "Milestones your manager creates show up here."} />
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
