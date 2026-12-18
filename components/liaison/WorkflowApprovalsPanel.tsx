"use client";

import React, { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowRight, CalendarClock, Check, RotateCcw } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { decideWorkflowApprovalRequest } from "@/lib/actions/liaison-daily";
import type { LiaisonApprovalRequest, WorkflowTriggerType } from "@/lib/liaison/constants";
import { fieldClass, fmtDate, fmtDateTime } from "./bits";

type FilterKind = "pending" | "all" | WorkflowTriggerType;

const TYPE_LABEL: Record<WorkflowTriggerType, string> = {
  DUE_DATE_EXTENSION: "Due date extension",
  DAILY_SIGNOFF: "Daily work sign-off",
  TASK_COMPLETION: "Task completion",
};

export function WorkflowApprovalsPanel({ requests, initialFilter }: { requests: LiaisonApprovalRequest[]; initialFilter?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const validInitial =
    initialFilter === "all" || initialFilter === "DUE_DATE_EXTENSION" || initialFilter === "DAILY_SIGNOFF" || initialFilter === "TASK_COMPLETION"
      ? initialFilter
      : "pending";
  const [filter, setFilter] = useState<FilterKind>(validInitial);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [approveDates, setApproveDates] = useState<Record<string, string>>({});

  const pendingCount = useMemo(() => requests.filter((r) => r.status === "Pending").length, [requests]);

  const rows = useMemo(() => {
    if (filter === "pending") return requests.filter((r) => r.status === "Pending");
    if (filter === "all") return requests;
    return requests.filter((r) => r.request_type === filter);
  }, [requests, filter]);

  async function act(req: LiaisonApprovalRequest, decision: "Approved" | "Rejected", chosenEnd?: string) {
    const note = (notes[req.id] || "").trim();
    if (decision === "Rejected" && !note) {
      toast.error("Write what needs to change before sending back.");
      return;
    }
    if (decision === "Approved") {
      const ok = await confirmAction({
        title: `Approve ${req.request_no}?`,
        description:
          req.request_type === "DUE_DATE_EXTENSION"
            ? chosenEnd
              ? `Approving will set the due date to ${fmtDate(chosenEnd)}.`
              : "Once final workflow step approves, the task due date updates automatically."
            : "Approve the current workflow step.",
        confirmLabel: "Approve",
      });
      if (!ok) return;
    }
    start(async () => {
      const res = await decideWorkflowApprovalRequest(
        req.id,
        decision,
        note || undefined,
        decision === "Approved" && req.request_type === "DUE_DATE_EXTENSION" ? chosenEnd : undefined
      );
      if (!res.success) return void toast.error(res.error);
      toast.success(decision === "Approved" ? (res.data.status === "Approved" ? "Final approval completed" : "Step approved") : "Sent back");
      router.refresh();
    });
  }

  if (!requests.length) return null;

  const FILTERS: { id: FilterKind; label: string }[] = [
    { id: "pending", label: `Pending (${pendingCount})` },
    { id: "DUE_DATE_EXTENSION", label: "Due date extensions" },
    { id: "DAILY_SIGNOFF", label: "Daily sign-off" },
    { id: "TASK_COMPLETION", label: "Task completion" },
    { id: "all", label: `All (${requests.length})` },
  ];

  return (
    <section className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <h2 className="text-[16px] font-semibold text-heading">Workflow requests</h2>
          <p className="text-[12.5px] text-muted">Due date extensions, daily work sign-offs, and completion steps.</p>
        </div>
        <div role="tablist" aria-label="Workflow request filters" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`min-h-9 rounded-full border px-3 py-1 text-[12.5px] font-medium ${
                filter === f.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-surface text-subtle hover:bg-surface-hover"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="py-4 text-center text-[13px] text-muted">No workflow requests in this view.</p>
      ) : (
        <div className="divide-y divide-border">
          {rows.map((req) => {
            const p = req.payload_json || {};
            const isBoundary = p.kind === "STAGE_BOUNDARY_EXTENSION";
            const reqDue = typeof p.requested_due_date === "string" ? p.requested_due_date : null;
            const curDue = typeof p.current_due_date === "string" ? p.current_due_date : null;
            const addDays = typeof p.add_days === "number" ? p.add_days : typeof p.delta_days === "number" ? p.delta_days : null;
            const reqStart = typeof p.requested_start === "string" ? p.requested_start : null;
            const reqEnd = typeof p.requested_end === "string" ? p.requested_end : null;
            const tier = typeof p.tier === "string" ? p.tier : null;
            const logCount = typeof p.count === "number" ? p.count : null;

            return (
              <div key={req.id} className="space-y-3 py-4 first:pt-1 last:pb-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[12px] font-semibold text-primary">{req.request_no}</span>
                      <AppBadge variant="info">{TYPE_LABEL[req.request_type]}</AppBadge>
                      <AppBadge
                        variant={
                          req.status === "Approved"
                            ? "success"
                            : req.status === "Rejected"
                              ? "danger"
                              : req.status === "Pending"
                                ? "warning"
                                : "neutral"
                        }
                      >
                        {req.status} {req.status === "Pending" ? `· Step ${req.current_step_seq}/${req.total_steps}` : ""}
                      </AppBadge>
                    </div>
                    <h3 className="text-[14.5px] font-semibold text-heading">
                      {req.title}
                      {req.task_no && req.task_id ? (
                        <Link href={`/liaison/tasks/${req.task_id}`} className="ml-2 text-[12.5px] font-medium text-primary hover:underline">
                          Open T-{req.task_no}
                        </Link>
                      ) : req.case_id ? (
                        <Link href={`/liaison/cases/${req.case_id}`} className="ml-2 text-[12.5px] font-medium text-primary hover:underline">
                          Open {req.case_no || "milestone"}
                        </Link>
                      ) : null}
                    </h3>
                    <p className="text-[12.5px] text-muted">
                      Requested by <span className="font-medium text-foreground">{req.requester_name}</span>
                      {req.project_name ? ` · ${req.project_name}` : ""}
                      {` · ${fmtDateTime(req.created_at)}`}
                    </p>
                  </div>
                </div>

                {req.request_type === "DUE_DATE_EXTENSION" && isBoundary && reqStart && reqEnd && (
                  <div className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-border bg-sunken/60 px-3 py-1.5 text-[12.5px]">
                    <CalendarClock className="h-4 w-4 text-primary" />
                    <span className="text-muted">Stage boundary requested:</span>
                    <span className="font-semibold tabular-nums text-heading">
                      {fmtDate(reqStart)} → {fmtDate(typeof p.original_requested_end_date === "string" ? p.original_requested_end_date : reqEnd)}
                    </span>
                    {Boolean(p.date_modified_by_approver && typeof p.approved_end_date === "string") && (
                      <>
                        <ArrowRight className="h-3.5 w-3.5 text-muted" />
                        <AppBadge variant="info">
                          Approved: {fmtDate(String(p.approved_end_date))} (Revised)
                        </AppBadge>
                      </>
                    )}
                    {addDays !== null && <AppBadge variant="warning">+{addDays}d</AppBadge>}
                    {tier && <AppBadge variant="neutral">{tier}</AppBadge>}
                  </div>
                )}

                {req.request_type === "DUE_DATE_EXTENSION" && !isBoundary && curDue && reqDue && (
                  <div className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-border bg-sunken/60 px-3 py-1.5 text-[12.5px]">
                    <CalendarClock className="h-4 w-4 text-primary" />
                    <span className="text-muted">Current due:</span>
                    <span className="font-medium tabular-nums text-foreground">{fmtDate(curDue)}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-muted" />
                    <span className="text-muted">Requested:</span>
                    <span className="font-semibold tabular-nums text-heading">
                      {fmtDate(typeof p.original_requested_end_date === "string" ? p.original_requested_end_date : reqDue)}
                    </span>
                    {Boolean(p.date_modified_by_approver && typeof p.approved_end_date === "string") && (
                      <AppBadge variant="info">
                        Approved: {fmtDate(String(p.approved_end_date))} (Revised)
                      </AppBadge>
                    )}
                    {addDays !== null && <AppBadge variant="warning">+{addDays}d</AppBadge>}
                  </div>
                )}

                {req.request_type === "DAILY_SIGNOFF" && req.daily_log_date && (
                  <div className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-border bg-sunken/60 px-3 py-1.5 text-[12.5px]">
                    <span>Daily log date: <strong className="tabular-nums text-heading">{fmtDate(req.daily_log_date)}</strong></span>
                    {logCount !== null && <span>· {logCount} activity item{logCount === 1 ? "" : "s"}</span>}
                    <Link href={`/liaison/daily-tracker?date=${req.daily_log_date}`} className="font-medium text-primary hover:underline">
                      View daily sheet
                    </Link>
                  </div>
                )}

                {req.reason && (
                  <p className="rounded-lg border border-border/70 bg-sunken/40 px-3 py-2 text-[13px] text-foreground">
                    <span className="font-medium text-muted">Reason: </span>
                    {req.reason}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                  {req.steps.map((st, idx) => (
                    <React.Fragment key={st.id}>
                      {idx > 0 && <ArrowRight className="h-3.5 w-3.5 text-muted" />}
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 ${
                          st.decision === "Approved"
                            ? "border-success/40 bg-success/10 text-success-text"
                            : st.decision === "Rejected"
                              ? "border-danger/40 bg-danger/10 text-danger-text"
                              : st.decision === "Pending"
                                ? "border-primary/40 bg-primary/10 font-semibold text-primary"
                                : "border-border bg-sunken text-muted"
                        }`}
                      >
                        {st.step_label}
                        {st.approver_name ? ` · ${st.approver_name}` : ""}
                        {` (${st.decision})`}
                      </span>
                    </React.Fragment>
                  ))}
                </div>

                {req.status === "Pending" && req.can_act && (() => {
                  const defaultTarget = isBoundary ? reqEnd : reqDue;
                  const chosenEnd = approveDates[req.id] || defaultTarget || "";
                  const minTarget = isBoundary ? (reqStart || undefined) : (curDue || undefined);
                  const isRevised = Boolean(defaultTarget && chosenEnd && chosenEnd !== defaultTarget);
                  return (
                    <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center">
                      {req.request_type === "DUE_DATE_EXTENSION" && defaultTarget && (
                        <div className="flex items-center gap-1.5">
                          <label className="text-[11.5px] font-medium text-subtle">Approve until:</label>
                          <input
                            type="date"
                            value={chosenEnd}
                            min={minTarget}
                            onChange={(e) => setApproveDates((prev) => ({ ...prev, [req.id]: e.target.value }))}
                            className={`h-9 rounded-md border px-2 text-xs tabular-nums ${
                              isRevised
                                ? "border-info-border bg-info-soft/50 font-semibold text-info-text"
                                : "border-border bg-surface text-foreground"
                            }`}
                          />
                          {isRevised && <AppBadge variant="info">Revised</AppBadge>}
                        </div>
                      )}
                      <input
                        type="text"
                        value={notes[req.id] || ""}
                        onChange={(e) => setNotes((p) => ({ ...p, [req.id]: e.target.value }))}
                        placeholder="Review note (required if sending back)..."
                        className={`${fieldClass} flex-1`}
                      />
                      <div className="flex shrink-0 items-center gap-2">
                        <AppButton
                          size="sm"
                          variant="outline"
                          disabled={pending}
                          onClick={() => act(req, "Rejected")}
                          leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                        >
                          Send back
                        </AppButton>
                        <AppButton
                          size="sm"
                          variant="primary"
                          isLoading={pending}
                          onClick={() => act(req, "Approved", chosenEnd || undefined)}
                          leftIcon={<Check className="h-3.5 w-3.5" />}
                        >
                          Approve
                        </AppButton>
                      </div>
                    </div>
                  );
                })()}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
