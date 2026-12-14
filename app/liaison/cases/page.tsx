import React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { NewCaseButton } from "@/components/liaison/CaseClient";
import { PriorityBadge, StatusBadge, fmtDate } from "@/components/liaison/bits";
import ListFilters from "@/components/meet/lists/ListFilters";
import { DueDateCell } from "@/components/ui/data";
import { extractDateExtension } from "@/lib/utils/date-extension";
import { getLiaisonContext, getLiaisonLookups, listLiaisonCases } from "@/lib/actions/liaison";
import { CASE_STATUSES } from "@/lib/liaison/constants";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison cases · Chandak Workspace" };

export default async function LiaisonCasesPage({ searchParams }: { searchParams: Promise<{ new?: string; project?: string; status?: string; behind?: string; q?: string }> }) {
  const sp = await searchParams;
  const [ctx, res, lookups] = await Promise.all([getLiaisonContext(), listLiaisonCases(), getLiaisonLookups()]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!res.success) return <ErrorState message={res.error} />;
  const canCreate = ctx.data.permissions.includes("LIAISON_CASE_CREATE") || ctx.data.permissions.includes("LIAISON_MANAGE");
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
        title="Cases"
        description="Each approval or permission with an authority, stage by stage."
        actions={canCreate && lookups.success && lookups.data.projects.length ? <NewCaseButton lookups={lookups.data} me={ctx.data.userId} initialOpen={sp.new === "1"} initialProject={sp.project} /> : undefined}
      />
      <ListFilters
        action="/liaison/cases"
        search={sp.q}
        searchPlaceholder="Search case number or title"
        resultLabel={`${rows.length} case${rows.length === 1 ? "" : "s"}`}
        fields={[
          { name: "status", label: "Status", type: "select", value: status, defaultValue: "all", options: [{ id: "all", label: "Any status" }, { id: "open", label: "In progress (not closed)" }, ...CASE_STATUSES.map((s) => ({ id: s, label: s }))] },
          { name: "project", label: "Project", type: "select", value: sp.project, anyLabel: "Any project", options: lookups.success ? lookups.data.projects.map((p) => ({ id: p.id, label: p.name })) : [] },
          { name: "behind", label: "Plan", type: "select", value: sp.behind, anyLabel: "On plan or behind", options: [{ id: "1", label: "Behind plan" }] },
        ]}
      />
      {rows.length === 0 && res.data.length > 0 ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState title="No cases match" description="Change the filters to see more." />
        </div>
      ) : rows.length === 0 ? (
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
