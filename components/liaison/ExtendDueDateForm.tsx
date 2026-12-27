"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { InlineAlert } from "@/components/ui/feedback/States";
import { requestLiaisonDateExtension } from "@/lib/actions/liaison-daily";
import { diffCalendarDays } from "@/lib/liaison/constants";
import { addDaysYYYYMMDD } from "@/lib/utils/date-utils";
import { Field, fieldClass, fmtDate } from "./bits";

export interface ExtendDueDateTaskInfo {
  id: string;
  task_no: number;
  title: string;
  project_id: string;
  project_name: string;
  start_date: string;
  due_date: string;
  original_start_date: string | null;
  original_end_date: string | null;
  extended_start_date: string | null;
  extended_end_date: string | null;
  extended_days: number;
  extension_count: number;
  status: string;
  today: string;
  workflow_steps: { seq: number; step_label: string }[];
  pending_request_id: string | null;
}

export function ExtendDueDateForm({ task }: { task: ExtendDueDateTaskInfo }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [extendOptIn, setExtendOptIn] = useState(false);
  const [requestedDueDate, setRequestedDueDate] = useState(task.due_date);
  const [reason, setReason] = useState("");

  const deltaDays = Math.max(0, diffCalendarDays(task.due_date, requestedDueDate));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!extendOptIn) return setError('Tick "Extend due / end date" before submitting.');
    if (!requestedDueDate || requestedDueDate <= task.due_date) {
      return setError(`Choose a new due date after ${fmtDate(task.due_date)}.`);
    }
    if (!reason.trim()) return setError("Enter a reason for the extension request.");

    start(async () => {
      const res = await requestLiaisonDateExtension({
        taskId: task.id,
        extendOptIn,
        requestedDueDate,
        reason: reason.trim(),
      });
      if (!res.success) return setError(res.error);
      toast.success(res.data.auto_approved ? "Due date extended" : "Extension request submitted for approval");
      router.push("/liaison/daily-tracker");
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} noValidate className="w-full space-y-6 rounded-xl border border-border bg-surface p-5 shadow-sm sm:p-6">
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {task.pending_request_id && (
        <InlineAlert tone="warning">
          An extension request is already pending approval.{" "}
          <Link href="/liaison/approvals" className="font-semibold underline">
            Open approvals
          </Link>
        </InlineAlert>
      )}

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <h2 className="text-[15px] font-semibold text-heading">
            Baseline schedule · T-{task.task_no}
          </h2>
          <span className="text-[13px] text-muted">{task.project_name}</span>
        </div>

        <p className="text-[14px] font-medium text-foreground">{task.title}</p>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Start date (locked)">
            <input type="text" readOnly value={fmtDate(task.original_start_date || task.start_date)} className={`${fieldClass} bg-sunken text-subtle`} />
          </Field>
          <Field label="Original due date (locked)">
            <input type="text" readOnly value={fmtDate(task.original_end_date || task.due_date)} className={`${fieldClass} bg-sunken text-subtle`} />
          </Field>
          <Field label="Current due date (locked)">
            <input type="text" readOnly value={fmtDate(task.due_date)} className={`${fieldClass} bg-sunken font-semibold text-heading`} />
          </Field>
          <Field label="Extensions so far">
            <div className="flex h-10 items-center rounded-md border border-border bg-sunken px-3 text-[13.5px] font-medium tabular-nums text-foreground sm:h-9">
              {task.extension_count}x (+{task.extended_days} day{task.extended_days === 1 ? "" : "s"})
            </div>
          </Field>
        </div>
      </section>

      <section className="space-y-3.5 border-t border-border pt-4">
        <h2 className="text-[15px] font-semibold text-heading">Extension request</h2>

        <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-sunken/50 px-3.5 py-2.5 text-[13.5px] font-medium text-heading">
          <input
            type="checkbox"
            checked={extendOptIn}
            onChange={(e) => setExtendOptIn(e.target.checked)}
            className="h-4 w-4 rounded border-border accent-primary"
          />
          Extend due / end date
        </label>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Requested new due date" required>
            <input
              type="date"
              disabled={!extendOptIn}
              min={task.due_date}
              value={requestedDueDate}
              onChange={(e) => setRequestedDueDate(e.target.value)}
              className={`${fieldClass} ${!extendOptIn ? "cursor-not-allowed bg-sunken opacity-60" : ""}`}
            />
          </Field>
          <Field label="Extension days" hint="Auto-calculates new due date.">
            <input
              id="extend-due-days"
              name="extension_days"
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              disabled={!extendOptIn}
              placeholder="e.g. 7"
              value={deltaDays > 0 ? String(deltaDays) : ""}
              onChange={(e) => {
                const raw = e.target.value.trim();
                if (!raw) {
                  setRequestedDueDate(task.due_date);
                  return;
                }
                const days = Math.max(1, Math.floor(Number(raw)));
                if (!Number.isFinite(days)) return;
                const nextDue = addDaysYYYYMMDD(task.due_date, days);
                if (nextDue) setRequestedDueDate(nextDue);
              }}
              className={`${fieldClass} tabular-nums ${!extendOptIn ? "cursor-not-allowed bg-sunken opacity-60" : ""}`}
            />
          </Field>
        </div>

        <Field label="Reason for extension" required>
          <textarea
            rows={2}
            disabled={!extendOptIn}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Authority inspection rescheduled; revised docket date shared by officer..."
            className={`${fieldClass.replace("h-10", "").replace("sm:h-9", "")} min-h-[60px] py-2 ${!extendOptIn ? "cursor-not-allowed bg-sunken opacity-60" : ""}`}
          />
        </Field>
      </section>

      <section className="space-y-3 border-t border-border pt-4">
        <h2 className="text-[15px] font-semibold text-heading">Approval route</h2>
        <div className="flex flex-wrap items-center gap-2">
          {task.workflow_steps.map((st, idx) => (
            <React.Fragment key={st.seq}>
              {idx > 0 && <ArrowRight className="h-4 w-4 text-muted" />}
              <AppBadge variant="accent">{st.step_label}</AppBadge>
            </React.Fragment>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border pt-4">
        <Link href="/liaison/daily-tracker">
          <AppButton type="button" variant="secondary" leftIcon={<ArrowLeft className="h-4 w-4" />}>
            Cancel
          </AppButton>
        </Link>
        <AppButton type="submit" variant="primary" isLoading={pending} disabled={!extendOptIn || Boolean(task.pending_request_id)}>
          Submit extension request
        </AppButton>
      </div>
    </form>
  );
}
