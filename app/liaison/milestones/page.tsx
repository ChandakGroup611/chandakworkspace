import React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { QuickFilters } from "@/components/liaison/TaskViews";
import { MilestoneCloneClient } from "@/components/liaison/MilestoneCloneClient";
import ListFilters from "@/components/meet/lists/ListFilters";
import { getLiaisonContext, getLiaisonLookups, listLiaisonCases } from "@/lib/actions/liaison";
import { getLiaisonMasterStatuses } from "@/lib/liaison/masters";
import { getMilestoneExtensionInfo, isMilestoneApprovedActive, isMilestoneBehindPlan } from "@/lib/liaison/milestone-metrics";
import { todayIST } from "@/lib/utils/date-utils";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Milestones · Liaison · Chandak Workspace" };

export default async function LiaisonMilestonesPage({ searchParams }: { searchParams: Promise<{ new?: string; project?: string; status?: string; approval?: string; behind?: string; extended?: string; with?: string; q?: string }> }) {
  await requireLiaisonPage("LIAISON_MILESTONE_VIEW");
  const sp = await searchParams;
  const [ctx, res, lookups, masterStatuses] = await Promise.all([
    getLiaisonContext(),
    listLiaisonCases(),
    getLiaisonLookups(),
    getLiaisonMasterStatuses(),
  ]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  if (!res.success) return <ErrorState message={res.error} />;
  const canCreate = ctx.data.permissions.includes("LIAISON_CASE_CREATE") || ctx.data.permissions.includes("LIAISON_MANAGE");
  const canEdit = ctx.data.permissions.includes("LIAISON_CASE_EDIT") || ctx.data.permissions.includes("LIAISON_MANAGE");
  const canDelete = ctx.data.permissions.includes("LIAISON_CASE_DELETE") || ctx.data.permissions.includes("LIAISON_MANAGE");
  const canSavePack = ctx.data.permissions.includes("LIAISON_PACK_CREATE") || ctx.data.permissions.includes("LIAISON_MANAGE");
  const canExport = ctx.data.permissions.includes("LIAISON_EXPORT") || ctx.data.permissions.includes("LIAISON_MANAGE");
  // One way to start one: the full planner (Pre Defined Template, stages, approvers). Old "?new=1" links go there.
  if (sp.new === "1" && canCreate) redirect("/liaison/milestones/new" + (sp.project ? `?project=${encodeURIComponent(sp.project)}` : ""));
  const today = todayIST();
  const status = sp.status || "all";
  const q = (sp.q || "").trim().toLowerCase();
  const approval = (sp.approval || "").toUpperCase();
  const rows = res.data.filter(
    (c) =>
      (status === "all" || (status === "open" ? isMilestoneApprovedActive(c) : c.status === status)) &&
      (!approval || String(c.approval_status || "APPROVED").toUpperCase() === approval) &&
      (!sp.project || c.project_id === sp.project) &&
      (sp.behind !== "1" || isMilestoneBehindPlan(c, today)) &&
      (sp.extended !== "1" || getMilestoneExtensionInfo(c).isExtended) &&
      (sp.with !== "authority" || c.ball_is_authority) &&
      (!q || `${c.case_no} ${c.title}`.toLowerCase().includes(q))
  );
  const caseNoById = Object.fromEntries(res.data.map((c) => [c.id, c.case_no]));

  return (
    <div className="space-y-3 pb-6">
      <PageHeader
        title="Milestones"
        description="Stage-by-stage approvals and authority permissions."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Milestones" }]}
        actions={
          canCreate && lookups.success && lookups.data.projects.length ? (
            <Link
              href="/liaison/milestones/new"
              className="inline-flex h-[var(--control-h,36px)] items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-button)] bg-primary px-3.5 text-[13.5px] font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-hover"
            >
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
        fields={[
          { name: "status", label: "Status", type: "select", value: status, defaultValue: "all", options: [{ id: "all", label: "Any status" }, { id: "open", label: "In progress (not closed)" }, ...masterStatuses.map((s) => ({ id: s.name, label: s.name }))] },
          { name: "project", label: "Project", type: "select", value: sp.project, anyLabel: "Any project", options: lookups.success ? lookups.data.projects.map((p) => ({ id: p.id, label: p.name })) : [] },
          { name: "behind", label: "Plan", type: "select", value: sp.behind, anyLabel: "On plan or behind", options: [{ id: "1", label: "Behind plan" }] },
          { name: "extended", label: "Extended", type: "select", value: sp.extended, anyLabel: "All milestones", options: [{ id: "1", label: "Extended only" }] },
        ]}
      />
      <QuickFilters
        path="/liaison/milestones"
        query={new URLSearchParams(Object.entries(sp).filter(([k, v]) => k !== "new" && typeof v === "string" && v) as [string, string][]).toString()}
        items={[
          { label: "Not sent for approval", set: { approval: "DRAFT" }, tone: "neutral", count: res.data.filter((c) => String(c.approval_status || "").toUpperCase() === "DRAFT").length },
          { label: "Pending approval", set: { approval: "PENDING" }, tone: "warning", count: res.data.filter((c) => String(c.approval_status || "").toUpperCase() === "PENDING").length },
          { label: "Approved", set: { approval: "APPROVED" }, tone: "success", count: res.data.filter((c) => String(c.approval_status || "APPROVED").toUpperCase() === "APPROVED").length },
          { label: "In progress", set: { status: "open" }, tone: "info", count: res.data.filter((c) => isMilestoneApprovedActive(c)).length },
          { label: "Behind plan", set: { behind: "1" }, tone: "danger", count: res.data.filter((c) => isMilestoneBehindPlan(c, today)).length },
          { label: "Extended", set: { extended: "1" }, tone: "warning", count: res.data.filter((c) => getMilestoneExtensionInfo(c).isExtended).length },
          { label: "With authority", set: { with: "authority" }, tone: "info", count: res.data.filter((c) => c.ball_is_authority).length },
        ]}
      />
      {rows.length === 0 && res.data.length > 0 ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState title="No milestones match" description="Change the filters to see more." />
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState title="No milestones yet" description={canCreate ? "Create a milestone and plan its stages, or start from a Pre Defined Template." : "Milestones your manager creates show up here."} />
        </div>
      ) : (
        <MilestoneCloneClient
          rows={rows}
          today={today}
          currentUserId={ctx.data.userId}
          caseNoById={caseNoById}
          canCreate={canCreate}
          canSavePack={canSavePack}
          canEdit={canEdit}
          canDelete={canDelete}
          canExport={canExport}
          projects={lookups.success ? lookups.data.projects.map((p) => ({ id: p.id, name: p.name })) : []}
          subProjects={lookups.success ? (lookups.data.subProjects || []).map((sp: any) => ({ id: sp.id, project_id: sp.project_id, name: sp.name })) : []}
        />
      )}
    </div>
  );
}
