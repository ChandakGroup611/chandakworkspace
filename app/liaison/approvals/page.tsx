import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { StageApprovals } from "@/components/liaison/StageApprovals";
import { ApprovalReview, type ReviewItem } from "@/components/liaison/ApprovalReview";
import { ApprovalsExportButton } from "@/components/liaison/ApprovalsExportButton";
import { WorkflowApprovalsPanel } from "@/components/liaison/WorkflowApprovalsPanel";
import { MilestoneApprovalsPanel } from "@/components/liaison/MilestoneApprovalsPanel";
import { ScheduleBatchApprovalsPanel } from "@/components/liaison/ScheduleBatchApprovalsPanel";
import { EscalationsPanel } from "@/components/liaison/EscalationsPanel";
import { listEscalations } from "@/lib/actions/liaison-escalations";
import { todayIST } from "@/lib/utils/date-utils";
import { getLiaisonContext, listLiaisonStageApprovals, listLiaisonTasks, listPendingApprovalMilestones } from "@/lib/actions/liaison";
import { LIAISON_TASKS_ENABLED } from "@/lib/liaison/constants";
import { listWorkflowApprovalRequests } from "@/lib/actions/liaison-daily";
import { listPendingScheduleBatchRequests } from "@/lib/actions/liaison-schedule-batch";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Approvals · Liaison · Chandak Workspace" };

/** Everything waiting for the signed-in user's decision: milestone stages before their task is made, and tasks before they are done. */
export default async function LiaisonApprovalsPage({ searchParams }: { searchParams: Promise<{ review?: string; filter?: string }> }) {
  await requireLiaisonPage("LIAISON_APPROVALS_VIEW");
  const sp = await searchParams;
  const [ctx, stages, tasks, wfRes, pendingMsRes, batchRes, escRes] = await Promise.all([
    getLiaisonContext(),
    listLiaisonStageApprovals(),
    listLiaisonTasks({ approval: "pending", status: "open" }),
    listWorkflowApprovalRequests("All"),
    listPendingApprovalMilestones(),
    listPendingScheduleBatchRequests(),
    listEscalations(),
  ]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  const batchRequests = batchRes.success ? batchRes.data : [];
  const wfRequests = (wfRes.success ? wfRes.data : []).filter(
    (r) => (r.payload_json as Record<string, unknown> | undefined)?.kind !== "SCHEDULE_BATCH_REVISION"
  );
  const pendingMilestones = pendingMsRes.success ? pendingMsRes.data : [];
  const escalations = escRes.success ? escRes.data : [];
  const toAnswer = escalations.filter((e) => e.can_resolve).length;
  const me = ctx.data.userId;
  const perms = ctx.data.permissions;
  const admin = perms.includes("LIAISON_MANAGE");
  const canApproveMilestones = admin || perms.includes("LIAISON_APPROVE") || perms.includes("LIAISON_STAGE_APPROVE");
  const canApproveTasks = LIAISON_TASKS_ENABLED && (admin || perms.includes("LIAISON_TASK_APPROVE"));
  const canExport = admin || perms.includes("LIAISON_EXPORT");
  const myTasks = tasks.success && canApproveTasks ? tasks.data.filter((t) => t.reviewer_id === me || (admin && t.owner_id !== me)) : [];
  const mine = stages.success ? stages.data.mine : [];
  const sentBack = stages.success ? stages.data.sent_back : [];
  const noRequests = !mine.length && !sentBack.length && !myTasks.length && !wfRequests.length && !pendingMilestones.length && !batchRequests.length;
  const nothing = noRequests && !escalations.length;
  const today = todayIST();
  // One list for both kinds; the open one is reviewed beside it (laptop) or in a sheet (phone).
  const items: ReviewItem[] = [
    ...mine.map((r) => ({
      kind: "stage" as const,
      id: r.stage_id,
      label: "Stage approval",
      code: `${r.case_no} · stage ${r.seq}`,
      title: r.name,
      sub: `${r.owner_name || "No owner"} · ${r.project_name}${r.documents ? ` · ${r.documents} document${r.documents === 1 ? "" : "s"}` : ""}`,
      sent_at: r.sent_at,
      late: !!r.planned_end && r.planned_end < today,
    })),
    ...myTasks.map((t) => ({
      kind: "task" as const,
      id: t.id,
      label: "Work sign-off",
      code: `T-${t.task_no}`,
      title: t.title,
      sub: `${t.owner_name} · ${t.project_name}${t.case_no ? ` · ${t.case_no}` : ""}`,
      sent_at: null,
      late: t.due_date < today,
    })),
  ];

  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="Approvals"
        description={items.length ? `${items.length} waiting for your decision. Open one to review details, then approve or send it back.` : "Milestones, schedules, and stages waiting for your decision."}
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Approvals" }]}
        actions={canExport && !noRequests ? <ApprovalsExportButton pendingItems={items} workflowRequests={wfRequests} sentBack={sentBack} /> : undefined}
      />
      {!stages.success && <ErrorState message={stages.error} />}
      {!nothing && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          {[
            { label: "Escalations", count: toAnswer, tone: toAnswer > 0 ? "text-danger-text" : "text-muted" },
            { label: "Schedule batches", count: batchRequests.length, tone: batchRequests.length > 0 ? "text-primary" : "text-muted" },
            { label: "New milestones", count: pendingMilestones.length, tone: pendingMilestones.length > 0 ? "text-warning-text" : "text-muted" },
            { label: "Stage approvals", count: items.length, tone: items.length > 0 ? "text-info-text" : "text-muted" },
            { label: "Extension & workflow", count: wfRequests.filter((r) => r.status === "Pending").length, tone: wfRequests.some((r) => r.status === "Pending") ? "text-primary" : "text-muted" },
          ].map((tile) => (
            <div
              key={tile.label}
              className="rounded-xl border border-border bg-surface px-3.5 py-2.5 shadow-xs"
            >
              <div className="text-[11.5px] font-medium text-muted">
                {tile.label}
              </div>
              <div className={`mt-0.5 text-[20px] font-bold tabular-nums leading-tight ${tile.tone}`}>
                {tile.count}
              </div>
            </div>
          ))}
        </div>
      )}
      {nothing ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-surface shadow-xs">
            <EmptyState title="Nothing is waiting for you" description="When a milestone, schedule batch, or stage needs your approval, or someone escalates to you, it appears here with a notification." />
          </div>
          {escalations.length > 0 && <EscalationsPanel rows={escalations} />}
        </div>
      ) : (
        <div className="space-y-4">
          <EscalationsPanel rows={escalations} />
          <ScheduleBatchApprovalsPanel requests={batchRequests} />
          <MilestoneApprovalsPanel milestones={pendingMilestones} canApprove={canApproveMilestones} />
          {items.length > 0 && <ApprovalReview items={items} selected={sp.review || null} />}
          <WorkflowApprovalsPanel requests={wfRequests} initialFilter={sp.filter} />
          <StageApprovals mine={[]} sentBack={sentBack} />
        </div>
      )}
    </div>
  );
}
