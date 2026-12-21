import React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { QuickFilters } from "@/components/liaison/TaskViews";
import { MilestoneRows } from "@/components/liaison/MilestoneList";
import ListFilters from "@/components/meet/lists/ListFilters";
import { getLiaisonContext, getLiaisonLookups, listLiaisonCases } from "@/lib/actions/liaison";
import { CASE_STATUSES } from "@/lib/liaison/constants";

export const dynamic = "force-dynamic";
export const metadata = { title: "Milestones · Liaison · Chandak Workspace" };

export default async function LiaisonMilestonesPage({ searchParams }: { searchParams: Promise<{ new?: string; project?: string; status?: string; behind?: string; with?: string; owner?: string; type?: string; q?: string }> }) {
  const sp = await searchParams;
  const [ctx, res, lookups] = await Promise.all([getLiaisonContext(), listLiaisonCases(), getLiaisonLookups()]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!res.success) return <ErrorState message={res.error} />;
  const canCreate = ctx.data.permissions.includes("LIAISON_CASE_CREATE") || ctx.data.permissions.includes("LIAISON_MANAGE");
  const canEdit = ctx.data.permissions.includes("LIAISON_CASE_EDIT") || ctx.data.permissions.includes("LIAISON_MANAGE");
  const canDelete = ctx.data.permissions.includes("LIAISON_CASE_DELETE") || ctx.data.permissions.includes("LIAISON_MANAGE");
  // One way to start one: the full planner (saved route, stages, approvers). Old "?new=1" links go there.
  if (sp.new === "1" && canCreate) redirect("/liaison/milestones/new" + (sp.project && !sp.project.includes(",") ? `?project=${encodeURIComponent(sp.project)}` : ""));
  // Same filters the dashboard links use: status=open (not closed or dropped), a project, behind=1 (a stage past its plan).
  const status = sp.status || "all";
  const q = (sp.q || "").trim().toLowerCase();
  // project, owner and type can each hold several values (comma list)
  const list = (v?: string) => (v ? v.split(",").map((x) => x.trim()).filter(Boolean) : []);
  const pickProject = list(sp.project);
  const pickOwner = list(sp.owner);
  const pickType = list(sp.type);
  const rows = res.data.filter(
    (c) =>
      (status === "all" || (status === "open" ? c.status !== "Closed" && c.status !== "Dropped" : c.status === status)) &&
      (!pickProject.length || pickProject.includes(c.project_id)) &&
      (sp.behind !== "1" || c.overdue_stages > 0) &&
      (sp.with !== "authority" || c.ball_is_authority) &&
      (!pickOwner.length || pickOwner.includes(c.owner_name || "")) &&
      (!pickType.length || pickType.includes(c.type_name || "")) &&
      (!q || `${c.case_no} ${c.title} ${c.project_name} ${c.owner_name || ""} ${c.current_stage || ""} ${c.ball || ""}`.toLowerCase().includes(q))
  );
  const distinct = (xs: (string | null)[]) => Array.from(new Set(xs.filter((x): x is string => !!x))).sort((a, b) => a.localeCompare(b));
  const owners = distinct(res.data.map((c) => c.owner_name));
  const types = distinct(res.data.map((c) => c.type_name));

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
        searchPlaceholder="Search number, title, project, owner or stage"
        resultLabel={`${rows.length} milestone${rows.length === 1 ? "" : "s"}`}
        fields={[
          { name: "status", label: "Status", type: "select", value: status, defaultValue: "all", options: [{ id: "all", label: "Any status" }, { id: "open", label: "In progress (not closed)" }, ...CASE_STATUSES.map((s) => ({ id: s, label: s }))] },
          { name: "project", label: "Project", type: "multi", value: sp.project, anyLabel: "Any project", options: lookups.success ? lookups.data.projects.map((p) => ({ id: p.id, label: p.name })) : [] },
          { name: "owner", label: "Owner", type: "multi", value: sp.owner, anyLabel: "Any owner", options: owners.map((o) => ({ id: o, label: o })) },
          ...(types.length ? [{ name: "type", label: "Type", type: "multi" as const, value: sp.type, anyLabel: "Any type", options: types.map((t) => ({ id: t, label: t })) }] : []),
          { name: "behind", label: "Plan", type: "select", value: sp.behind, anyLabel: "On plan or behind", options: [{ id: "1", label: "Behind plan" }] },
          { name: "with", label: "Who has the ball", type: "select", value: sp.with, anyLabel: "Anyone", options: [{ id: "authority", label: "An authority" }] },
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
        <MilestoneRows rows={rows} canEdit={canEdit} canDelete={canDelete} />
      )}
    </div>
  );
}
