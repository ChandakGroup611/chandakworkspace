import React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { redirect } from "next/navigation";
import { Check, ChevronRight, Diamond, Plus } from "lucide-react";
import { QuickFilters } from "@/components/liaison/TaskViews";
import type { CaseRow } from "@/lib/actions/liaison";
import { PriorityBadge, StatusBadge, fmtDate } from "@/components/liaison/bits";
import ListFilters from "@/components/meet/lists/ListFilters";
import { getLiaisonContext, getLiaisonLookups, listLiaisonCases } from "@/lib/actions/liaison";
import { CASE_STATUSES } from "@/lib/liaison/constants";

export const dynamic = "force-dynamic";
export const metadata = { title: "Milestones · Liaison · Chandak Workspace" };

export default async function LiaisonMilestonesPage({ searchParams }: { searchParams: Promise<{ new?: string; project?: string; status?: string; behind?: string; with?: string; q?: string }> }) {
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
      (sp.with !== "authority" || c.ball_is_authority) &&
      (!q || `${c.case_no} ${c.title}`.toLowerCase().includes(q))
  );

  return (
    <div className="space-y-3 pb-6">
      <PageHeader
        title="Milestones"
        description="Stage-by-stage approvals and authority permissions."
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
      <QuickFilters
        path="/liaison/milestones"
        query={new URLSearchParams(Object.entries(sp).filter(([k, v]) => k !== "new" && typeof v === "string" && v) as [string, string][]).toString()}
        items={[
          { label: "In progress", set: { status: "open" }, count: res.data.filter((c) => c.status !== "Closed" && c.status !== "Dropped").length },
          { label: "Behind plan", set: { behind: "1" }, count: res.data.filter((c) => c.overdue_stages > 0).length },
          { label: "With an authority", set: { with: "authority" }, count: res.data.filter((c) => c.ball_is_authority).length },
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
        <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
          <div className="hidden gap-4 border-b border-border px-4 py-2.5 text-[12px] text-muted lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_170px_150px_20px]">
            <span>Milestone</span>
            <span>Journey</span>
            <span>Now</span>
            <span>Ball is with</span>
            <span>Finish</span>
            <span />
          </div>
          <ul className="divide-y divide-border">
            {rows.map((c) => {
              const closed = c.status === "Closed" || c.status === "Dropped";
              const late = c.slip_days > 0 && !closed;
              return (
                <li key={c.id}>
                  <Link href={`/liaison/cases/${c.id}`} className="group grid gap-x-4 gap-y-2 px-4 py-3.5 hover:bg-surface-hover lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_170px_150px_20px] lg:items-center">
                    <div className="min-w-0">
                      <p className="text-[12px] text-muted">{c.case_no} · {c.project_name}{c.type_name ? ` · ${c.type_name}` : ""}</p>
                      <p className="truncate text-[15px] font-semibold text-heading">{c.title}</p>
                      {(closed || c.priority === "High") && (
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {closed && <StatusBadge status={c.status} />}
                          {c.priority === "High" && <PriorityBadge priority={c.priority} />}
                        </div>
                      )}
                    </div>
                    <div className="flex min-w-0 items-center gap-2">
                      <MiniTrack track={c.track} />
                      {c.stages_total > 0 && <span className="shrink-0 text-[12px] tabular-nums text-muted">{c.stages_done}/{c.stages_total}</span>}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-semibold text-foreground">{closed ? `Milestone ${c.status.toLowerCase()}` : c.current_stage ? `Step ${c.current_stage}` : c.stages_total ? "All steps closed" : "No stages yet"}</p>
                      <p className="text-[12px] text-muted">{c.owner_name || "No owner"} · {c.open_tasks} open task{c.open_tasks === 1 ? "" : "s"}</p>
                    </div>
                    <div className="min-w-0">
                      {c.ball && !closed ? (
                        <span className={`inline-flex h-6 max-w-full items-center truncate rounded-full px-2.5 text-[12px] font-semibold ${c.ball_is_authority && !c.also_with.length ? "bg-warning-soft text-warning-text" : "bg-primary/10 text-primary"}`}>{c.ball}</span>
                      ) : (
                        <span className="text-[12px] text-muted">{closed ? c.status : "—"}</span>
                      )}
                      {c.also_with.length > 0 && <p className="mt-1 truncate text-[12px] font-medium text-warning-text">Also with {c.also_with.join(", ")}</p>}
                    </div>
                    <div>
                      {c.forecast_end || c.target_date ? (
                        <>
                          <p className={`text-[13.5px] font-semibold tabular-nums ${late ? "text-danger-text" : "text-foreground"}`}>{fmtDate(c.forecast_end || c.target_date)}</p>
                          <p className="text-[12px] text-muted">{late ? `${c.slip_days} day${c.slip_days === 1 ? "" : "s"} behind plan` : closed ? "Target date" : "On plan"}</p>
                        </>
                      ) : (
                        <span className="text-[12px] text-muted">No dates</span>
                      )}
                    </div>
                    <ChevronRight className="hidden h-4 w-4 text-muted group-hover:text-foreground lg:block" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Mini step tracker for a list row: a dot per step, filled up to where the milestone is, ◆ for key milestones. */
function MiniTrack({ track }: { track: CaseRow["track"] }) {
  if (!track.length) return <span className="text-[12px] text-muted">—</span>;
  // Long routes: show a window of 8 steps around the current one, with the hidden counts either side.
  const MAX = 8;
  const cur = Math.max(0, track.findIndex((t) => t.current));
  const start = track.length <= MAX ? 0 : Math.min(Math.max(0, cur - 3), track.length - MAX);
  const shown = track.slice(start, start + MAX);
  const after = track.length - start - shown.length;
  return (
    <ol className="flex min-w-0 items-center overflow-hidden" aria-label="Steps">
      {start > 0 && <li className="mr-1 text-[11px] tabular-nums text-muted">+{start}</li>}
      {shown.map((t, i) => {
        const closed = t.kind === "done" || t.kind === "skipped";
        const dot = closed
          ? t.kind === "done" ? "bg-[var(--status-closed)] text-white" : "bg-sunken"
          : t.current
            ? t.kind === "late" ? "bg-surface ring-[3px] ring-inset ring-[var(--status-behind)]" : t.kind === "waiting" || t.kind === "approval" ? "bg-surface ring-[3px] ring-inset ring-[var(--status-waiting)]" : "bg-surface ring-[3px] ring-inset ring-[var(--status-in-progress)]"
            : t.kind === "waiting" || t.kind === "approval"
              ? "bg-surface ring-2 ring-inset ring-[var(--status-waiting)]"
              : t.kind === "late"
                ? "bg-surface ring-2 ring-inset ring-[var(--status-behind)]"
                : "bg-surface ring-2 ring-inset ring-border";
        return (
          <li key={i} className="flex items-center" title={t.name}>
            {i > 0 && <span aria-hidden className={`h-[3px] w-4 ${closed || t.current ? "bg-[var(--status-closed)]" : "bg-border"}`} />}
            <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full ${dot}`}>
              {t.key && !closed && <Diamond className="h-2.5 w-2.5 fill-current text-warning-text" aria-hidden />}
              {closed && t.kind === "done" && <Check className="h-3 w-3" aria-hidden />}
            </span>
            <span className="sr-only">{t.name}</span>
          </li>
        );
      })}
      {after > 0 && <li className="ml-1 text-[11px] tabular-nums text-muted">+{after}</li>}
    </ol>
  );
}
