"use client";

import React, { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { CheckCircle2, FileText, Undo2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { confirmAction, promptAction } from "@/components/ui/feedback/confirm";
import { decideLiaisonStagePlan, decideLiaisonTaskApproval, type StageApprovalRow } from "@/lib/actions/liaison";
import { fmtDate } from "./bits";

/** Approve or send back one stage; approving makes its task. Used on the milestones page and on a milestone. */
export function StageDecisionButtons({ stageId, name, compact }: { stageId: string; name: string; compact?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  async function approve() {
    const ok = await confirmAction({
      title: `Approve stage "${name}"?`,
      description: "Approving creates the task for the stage owner.",
      confirmLabel: "Approve",
    });
    if (!ok) return;
    start(async () => {
      const res = await decideLiaisonStagePlan(stageId, true);
      if (!res.success) return void toast.error(res.error);
      toast.success(`Approved. Task T-${res.data.task_no} is made.`);
      router.refresh();
    });
  }
  async function sendBack() {
    const why = await promptAction({ title: `Send back "${name}"?`, description: "The milestone owner sees your reason and can change the stage.", label: "Reason", placeholder: "Add the society NOC to the documents first", tone: "danger", confirmLabel: "Send back" });
    if (!why) return;
    start(async () => {
      const res = await decideLiaisonStagePlan(stageId, false, why);
      if (!res.success) return void toast.error(res.error);
      toast.success("Sent back");
      router.refresh();
    });
  }
  return (
    <span className="flex flex-wrap gap-2">
      <AppButton size={compact ? "sm" : "md"} variant="secondary" leftIcon={<Undo2 className="h-4 w-4" />} onClick={sendBack} disabled={pending}>
        Send back
      </AppButton>
      <AppButton size={compact ? "sm" : "md"} leftIcon={<CheckCircle2 className="h-4 w-4" />} onClick={approve} isLoading={pending}>
        Approve
      </AppButton>
    </span>
  );
}

/** Stages waiting for the signed-in user's approval, and stages sent back to them. */
export function StageApprovals({ mine, sentBack }: { mine: StageApprovalRow[]; sentBack: StageApprovalRow[] }) {
  if (!mine.length && !sentBack.length) return null;
  return (
    <div className="space-y-4">
      {mine.length > 0 && (
        <section className="rounded-xl border border-border bg-surface shadow-sm" aria-labelledby="approvals-h">
          <h2 id="approvals-h" className="border-b border-border px-4 py-3 text-[15px] font-semibold text-heading">
            Waiting for your approval <span className="text-[13px] font-normal tabular-nums text-muted">({mine.length})</span>
          </h2>
          <ul className="divide-y divide-border">
            {mine.map((r) => (
              <li key={r.stage_id} className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0">
                  <p className="text-[12px] text-muted">
                    <Link href={`/liaison/cases/${r.case_id}`} className="hover:text-primary hover:underline">
                      {r.case_no} {r.case_title}
                    </Link>{" "}
                    · {r.project_name}
                  </p>
                  <p className="text-[14px] font-semibold text-foreground">
                    Stage {r.seq}. {r.name}
                  </p>
                  <p className="flex flex-wrap gap-x-3 text-[12.5px] text-subtle">
                    <span>Done by {r.owner_name || "—"}</span>
                    <span className="tabular-nums">
                      {fmtDate(r.planned_start)} to {fmtDate(r.planned_end)}
                    </span>
                    {r.documents > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <FileText className="h-3.5 w-3.5" aria-hidden /> {r.documents} document{r.documents === 1 ? "" : "s"}
                      </span>
                    )}
                    {r.approver_name && <span>Approver {r.approver_name}</span>}
                  </p>
                </div>
                <StageDecisionButtons stageId={r.stage_id} name={r.name} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {sentBack.length > 0 && (
        <section className="rounded-xl border border-border bg-surface shadow-sm" aria-labelledby="sentback-h">
          <h2 id="sentback-h" className="border-b border-border px-4 py-3 text-[15px] font-semibold text-heading">
            Sent back <span className="text-[13px] font-normal tabular-nums text-muted">({sentBack.length})</span>
          </h2>
          <ul className="divide-y divide-border">
            {sentBack.map((r) => (
              <li key={r.stage_id} className="flex flex-col gap-2 px-4 py-3 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0">
                  <p className="text-[12px] text-muted">
                    {r.case_no} {r.case_title}
                  </p>
                  <p className="text-[14px] font-semibold text-foreground">
                    Stage {r.seq}. {r.name}
                  </p>
                  <p className="text-[12.5px] text-danger-text">
                    {r.approver_name || "The approver"}: {r.plan_note || "No reason given"}
                  </p>
                </div>
                <Link href={`/liaison/milestones/${r.case_id}/edit`} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] font-medium text-foreground hover:bg-sunken sm:h-9">
                  Change and send again
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Approve or reject a task waiting for approval, from the Approvals page. */
export function TaskDecisionButtons({ taskId, title }: { taskId: string; title: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  async function approve() {
    const ok = await confirmAction({
      title: `Approve task "${title}"?`,
      description: "Approving lets the owner mark this task done.",
      confirmLabel: "Approve",
    });
    if (!ok) return;
    start(async () => {
      const res = await decideLiaisonTaskApproval(taskId, "Approved");
      if (!res.success) return void toast.error(res.error);
      toast.success("Task approved");
      router.refresh();
    });
  }
  async function reject() {
    const why = await promptAction({ title: `Reject "${title}"?`, description: "The owner sees your reason and can send it again.", label: "Reason", tone: "danger", confirmLabel: "Reject" });
    if (!why) return;
    start(async () => {
      const res = await decideLiaisonTaskApproval(taskId, "Rejected", why);
      if (!res.success) return void toast.error(res.error);
      toast.success("Task rejected");
      router.refresh();
    });
  }
  return (
    <span className="flex flex-wrap gap-2">
      <AppButton size="sm" variant="secondary" leftIcon={<Undo2 className="h-4 w-4" />} onClick={reject} disabled={pending}>
        Reject
      </AppButton>
      <AppButton size="sm" leftIcon={<CheckCircle2 className="h-4 w-4" />} onClick={approve} isLoading={pending}>
        Approve
      </AppButton>
    </span>
  );
}
