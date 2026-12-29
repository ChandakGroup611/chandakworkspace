"use client";

import React, { useState, useTransition } from "react";
import { toast } from "react-toastify";
import { Check, Reply, Undo2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { answerEscalation } from "@/lib/actions/liaison-escalations";
import { ESCALATION_TEXT_MAX, type EscalationRow } from "@/lib/liaison/escalation-rules";
import { fmtDateTime } from "./bits";

export const escalationTextClass =
  "w-full rounded-[var(--radius-input)] border border-border bg-surface px-3 py-2 text-[16px] text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/30 sm:text-[13.5px]";

/** One escalation: who asked whom, for what, every reply, and what this person can do about it. */
export function EscalationThread({ row, onDone }: { row: EscalationRow; onDone: () => void }) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();

  async function act(action: "reply" | "resolve" | "withdraw") {
    if (action === "withdraw") {
      const sure = await confirmAction({
        title: "Withdraw this escalation?",
        description: `${row.assigned_to_name} is told that help is no longer needed.`,
        confirmLabel: "Withdraw",
      });
      if (!sure) return;
    }
    start(async () => {
      const res = await answerEscalation(row.id, action, action === "withdraw" ? undefined : text);
      if (!res.success) return void toast.error(res.error);
      toast.success(action === "reply" ? "Reply sent" : action === "resolve" ? "Escalation resolved" : "Escalation withdrawn");
      setText("");
      onDone();
    });
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted">
        <AppBadge variant={row.status === "Open" ? "warning" : row.status === "Resolved" ? "success" : "neutral"}>
          {row.status === "Open" ? `Waiting for ${row.level}` : row.status}
        </AppBadge>
        <span>
          <span className="font-medium text-foreground">{row.raised_by_name}</span> asked <span className="font-medium text-foreground">{row.assigned_to_name}</span> ({row.level}) on {fmtDateTime(row.created_at)}
        </span>
      </div>
      <p className="whitespace-pre-wrap break-words text-[13.5px] text-foreground">{row.help_text}</p>
      {row.authority_person && (
        <p className="text-[12.5px] text-subtle">
          <span className="text-muted">Authority person</span> {row.authority_person}
        </p>
      )}
      {row.replies.length > 0 && (
        <ul className="space-y-2 border-l-2 border-border pl-3">
          {row.replies.map((r) => (
            <li key={`${r.at}-${r.by}`}>
              <p className="text-[12px] text-muted">
                <span className="font-medium text-foreground">{r.by_name}</span> on {fmtDateTime(r.at)}
              </p>
              <p className="whitespace-pre-wrap break-words text-[13.5px] text-foreground">{r.text}</p>
            </li>
          ))}
        </ul>
      )}
      {row.status !== "Open" && row.closed_at && (
        <p className="text-[12.5px] text-muted">
          {row.status} by {row.closed_by_name} on {fmtDateTime(row.closed_at)}
        </p>
      )}
      {row.can_reply && (
        <div className="space-y-2">
          <textarea
            aria-label={`Reply about ${row.stage_name || row.case_title}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            maxLength={ESCALATION_TEXT_MAX}
            placeholder="Write a reply"
            className={escalationTextClass}
          />
          <div className="flex flex-wrap gap-2">
            {row.can_resolve && (
              <AppButton type="button" size="sm" variant="primary" className="max-sm:min-h-10" disabled={pending} onClick={() => act("resolve")} leftIcon={<Check className="h-3.5 w-3.5" />}>
                {text.trim() ? "Reply and resolve" : "Resolve"}
              </AppButton>
            )}
            <AppButton type="button" size="sm" variant="outline" className="max-sm:min-h-10" disabled={pending || !text.trim()} onClick={() => act("reply")} leftIcon={<Reply className="h-3.5 w-3.5" />}>
              Reply
            </AppButton>
            {row.can_withdraw && (
              <AppButton type="button" size="sm" variant="outline" className="max-sm:min-h-10" disabled={pending} onClick={() => act("withdraw")} leftIcon={<Undo2 className="h-3.5 w-3.5" />}>
                Withdraw
              </AppButton>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
