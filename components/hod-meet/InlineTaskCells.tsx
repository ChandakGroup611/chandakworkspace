"use client";

import { useHodLists, withCurrent } from "@/components/hod-meet/ListsContext";
import React, { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { showActionError } from "@/components/liaison/actionError";
import { promptAction } from "@/components/ui/feedback/confirm";
import { setHodTaskStatus, updateHodTask } from "@/lib/actions/hod-meet";
import { REASON_STATUSES } from "@/lib/hod-meet/constants";
import { undoToast } from "@/components/hod-meet/undo";

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/** Change status or priority straight from a list row. The server still checks who may do it. */
export function InlineSelect({ taskId, kind, value }: { taskId: string; kind: "status" | "priority"; value: string }) {
  const { statuses: TASK_STATUSES, priorities: PRIORITIES } = useHodLists();
  const router = useRouter();
  const [pending, start] = useTransition();
  const options = withCurrent(kind === "status" ? TASK_STATUSES : PRIORITIES, value);
  return (
    <select
      value={value}
      disabled={pending}
      aria-label={kind === "status" ? "Status" : "Priority"}
      onClick={stop}
      onKeyDown={stop}
      onChange={async (e) => {
        const next = e.target.value;
        let reason: string | undefined;
        if (kind === "status" && REASON_STATUSES.includes(next)) {
          const r = await promptAction({ title: `Why is it ${next.toLowerCase()}?`, label: "Reason", confirmLabel: "Save" });
          if (!r || !r.trim()) return;
          reason = r;
        }
        start(async () => {
          if (kind === "priority") {
            const p = await updateHodTask(taskId, { priority: next, base: { priority: value } });
            if (!p.success) return showActionError(p.error);
            if (p.data.conflicts.length) {
              toast.info(`Someone else just set the priority to ${p.data.conflicts[0].theirs}. Showing their value; change it again if needed.`);
              return router.refresh();
            }
          } else {
            const r = await setHodTaskStatus(taskId, next, reason);
            if (!r.success) return showActionError(r.error);
          }
          const prev = value;
          undoToast(kind === "status" ? `Status: ${next}` : `Priority: ${next}`, () => (kind === "status" ? setHodTaskStatus(taskId, prev, REASON_STATUSES.includes(prev) ? "Undo of a status change" : undefined) : updateHodTask(taskId, { priority: prev, base: { priority: next } })), () => router.refresh());
          router.refresh();
        });
      }}
      className="h-8 max-w-[130px] rounded-md border border-border bg-surface px-1.5 text-[12.5px] disabled:opacity-50"
    >
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}
