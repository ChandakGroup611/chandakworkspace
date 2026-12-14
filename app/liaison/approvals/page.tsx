import React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { StageApprovals, TaskDecisionButtons } from "@/components/liaison/StageApprovals";
import { DueChip, fmtDate } from "@/components/liaison/bits";
import { getLiaisonContext, listLiaisonStageApprovals, listLiaisonTasks } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";
export const metadata = { title: "Approvals · Liaison · Chandak Workspace" };

/** Everything waiting for the signed-in user's decision: milestone stages before their task is made, and tasks before they are done. */
export default async function LiaisonApprovalsPage() {
  const [ctx, stages, tasks] = await Promise.all([getLiaisonContext(), listLiaisonStageApprovals(), listLiaisonTasks({ approval: "pending", status: "open" })]);
  if (!ctx.success) return <ErrorState message={ctx.error} />;
  const me = ctx.data.userId;
  const perms = ctx.data.permissions;
  const admin = perms.includes("LIAISON_MANAGE");
  const canApproveTasks = admin || perms.includes("LIAISON_APPROVE");
  const myTasks = tasks.success && canApproveTasks ? tasks.data.filter((t) => t.reviewer_id === me || (admin && t.owner_id !== me)) : [];
  const mine = stages.success ? stages.data.mine : [];
  const sentBack = stages.success ? stages.data.sent_back : [];
  const nothing = !mine.length && !sentBack.length && !myTasks.length;

  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="Approvals"
        description="Milestone stages waiting for approval before their task is made, and tasks waiting for sign-off before they are done."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Approvals" }]}
      />
      {!stages.success && <ErrorState message={stages.error} />}
      {nothing ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState title="Nothing is waiting for you" description="When a milestone stage or a task names you as approver, it shows up here, and you get a notification." />
        </div>
      ) : (
        <>
          <StageApprovals mine={mine} sentBack={sentBack} />
          {myTasks.length > 0 && (
            <section className="rounded-xl border border-border bg-surface shadow-sm" aria-labelledby="task-approvals-h">
              <h2 id="task-approvals-h" className="border-b border-border px-4 py-3 text-[15px] font-semibold text-heading">
                Tasks waiting for your sign-off <span className="text-[13px] font-normal tabular-nums text-muted">({myTasks.length})</span>
              </h2>
              <ul className="divide-y divide-border">
                {myTasks.map((t) => (
                  <li key={t.id} className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0">
                      <p className="text-[12px] text-muted">
                        T-{t.task_no} · {t.project_name}
                        {t.case_no ? ` · ${t.case_no}` : ""}
                      </p>
                      <Link href={`/liaison/tasks/${t.id}`} className="text-[14px] font-semibold text-foreground hover:text-primary hover:underline">
                        {t.title}
                      </Link>
                      <p className="flex flex-wrap items-center gap-x-3 text-[12.5px] text-subtle">
                        <span>Owner {t.owner_name}</span>
                        <span className="inline-flex items-center gap-1">
                          Due <DueChip due={t.due_date} />
                        </span>
                        {t.start_date && <span className="tabular-nums">Started {fmtDate(t.start_date)}</span>}
                      </p>
                    </div>
                    <TaskDecisionButtons taskId={t.id} title={t.title} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
