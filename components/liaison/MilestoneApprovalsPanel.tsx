"use client";

import React, { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Check, X } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { bulkDecideLiaisonMilestones, type PendingApprovalMilestoneRow } from "@/lib/actions/liaison";
import { fieldClass, fmtDate } from "./bits";

export function MilestoneApprovalsPanel({
  milestones,
  canApprove,
}: {
  milestones: PendingApprovalMilestoneRow[];
  canApprove: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [selected, setSelected] = useState<Set<string>>(() => new Set(milestones.filter((m) => m.can_decide).map((m) => m.id)));
  const [note, setNote] = useState("");

  // Only the ones waiting for you: the others are with another approver
  const decidable = useMemo(() => milestones.filter((m) => m.can_decide), [milestones]);
  const allSelected = useMemo(
    () => decidable.length > 0 && decidable.every((m) => selected.has(m.id)),
    [decidable, selected]
  );

  if (!milestones.length) return null;

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(decidable.map((m) => m.id)));
  }

  async function decide(decision: "APPROVED" | "SEND_BACK") {
    const ids = Array.from(selected).filter((id) => decidable.some((m) => m.id === id));
    if (!ids.length) {
      toast.error("Select at least one milestone.");
      return;
    }
    const cleanNote = note.trim();
    if (decision === "SEND_BACK" && !cleanNote) {
      toast.error("Enter a reason before sending milestones back to Draft.");
      return;
    }
    const ok = await confirmAction({
      title:
        decision === "APPROVED"
          ? `Approve ${ids.length} milestone${ids.length === 1 ? "" : "s"}?`
          : `Send ${ids.length} milestone${ids.length === 1 ? "" : "s"} back to Draft?`,
      description:
        decision === "APPROVED"
          ? "An L1 approval sends the milestone to L2 when the requester has a separate L2 approver. After the last approval it is locked as v1 Baseline, and only due date extensions can be requested."
          : "Selected milestones will return to Draft with your remark so the owner can edit and resend them.",
      confirmLabel: decision === "APPROVED" ? "Approve" : "Send back to Draft",
    });
    if (!ok) return;

    start(async () => {
      const res = await bulkDecideLiaisonMilestones(ids, decision, cleanNote || undefined);
      if (!res.success) return void toast.error(res.error);
      toast.success(
        decision === "APPROVED"
          ? `${res.data.updated} milestone${res.data.updated === 1 ? "" : "s"} approved. Those with a separate L2 approver now wait for L2.${res.data.skipped ? ` ${res.data.skipped} skipped (not yours to approve at this level).` : ""}`
          : `${res.data.updated} milestone${res.data.updated === 1 ? "" : "s"} sent back to Draft`
      );
      setNote("");
      router.refresh();
    });
  }

  const count = decidable.filter((m) => selected.has(m.id)).length;

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-sunken/30 px-4 py-3 sm:px-5">
        <div>
          <h2 className="text-[15px] font-semibold text-heading">
            New milestones pending approval ({milestones.length})
          </h2>
          <p className="text-[12.5px] text-muted">
            The last approval locks each milestone as <strong className="text-foreground">v1 Baseline</strong>.
          </p>
        </div>
        {canApprove && (
          <div className="flex flex-wrap items-center gap-2">
            <AppButton
              size="sm"
              variant="primary"
              isLoading={pending}
              disabled={count === 0}
              onClick={() => decide("APPROVED")}
              leftIcon={<Check className="h-3.5 w-3.5" />}
            >
              Bulk approve ({count})
            </AppButton>
            <AppButton
              size="sm"
              variant="outline"
              disabled={pending || count === 0}
              onClick={() => decide("SEND_BACK")}
              leftIcon={<X className="h-3.5 w-3.5 text-warning-text" />}
            >
              Send back to Draft ({count})
            </AppButton>
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-border bg-sunken/60 text-[11.5px] font-semibold text-muted">
              <th className="w-10 px-4 py-2.5">
                {canApprove && (
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    aria-label="Select all pending milestones"
                    className="h-4 w-4 accent-primary"
                  />
                )}
              </th>
              <th className="px-3 py-2.5">Milestone</th>
              <th className="px-3 py-2.5">Project</th>
              <th className="px-3 py-2.5">Planned dates</th>
              <th className="px-3 py-2.5">Created by</th>
              <th className="px-4 py-2.5">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {milestones.map((m) => (
              <tr key={m.id} className="hover:bg-surface-hover/50">
                <td className="px-4 py-3">
                  {canApprove && (
                    <input
                      type="checkbox"
                      checked={m.can_decide && selected.has(m.id)}
                      disabled={!m.can_decide}
                      onChange={() => toggleOne(m.id)}
                      aria-label={`Select ${m.case_no}`}
                      className="h-4 w-4 accent-primary"
                    />
                  )}
                </td>
                <td className="px-3 py-3 font-medium text-heading">
                  <Link href={`/liaison/milestones/${m.id}/edit`} className="hover:text-primary hover:underline">
                    {m.case_no} · {m.title}
                  </Link>
                </td>
                <td className="px-3 py-3 text-subtle">{m.project_name}</td>
                <td className="px-3 py-3 tabular-nums text-subtle">
                  {m.start_date ? fmtDate(m.start_date) : "—"} → {m.target_date ? fmtDate(m.target_date) : "—"}
                </td>
                <td className="px-3 py-3 text-subtle">{m.created_by_name}</td>
                <td className="px-4 py-3">
                  <AppBadge variant="warning">{m.approval_level === 2 ? "Waiting for L2" : "Waiting for L1"}</AppBadge>
                  <div className="mt-1 text-[12px] text-muted">{m.waiting_for || "Management"}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {canApprove && (
        <div className="flex flex-col gap-2 border-t border-border bg-sunken/20 px-4 py-3 sm:flex-row sm:items-center sm:px-5">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Approval or rejection remark (required when rejecting)..."
            className={`${fieldClass} w-full flex-1`}
          />
          <span className="shrink-0 text-[11.5px] font-medium text-muted">
            {count} selected
          </span>
        </div>
      )}
    </section>
  );
}
