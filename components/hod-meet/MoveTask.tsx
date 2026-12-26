"use client";

import React, { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { FolderInput } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { fieldClass } from "@/components/hod-meet/bits";
import { getHodMoveTargets, moveHodTaskToProject } from "@/lib/actions/hod-meet";

/** "Move" button: pick another project and task list; sub-tasks go along and everything gets new task numbers. */
export function MoveTask({ taskId, code, projectId }: { taskId: string; code: string; projectId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [targets, setTargets] = useState<{ id: string; name: string; lists: { id: string; name: string }[] }[]>([]);
  const [pid, setPid] = useState("");
  const [lid, setLid] = useState("");
  useEffect(() => {
    if (!open || targets.length) return;
    getHodMoveTargets().then((r) => r.success && setTargets(r.data.filter((p) => p.id !== projectId)));
  }, [open, targets.length, projectId]);
  const target = targets.find((p) => p.id === pid);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">
        <FolderInput className="h-3.5 w-3.5" /> Move
      </button>
    );
  return (
    <div className="basis-full rounded-lg border border-border bg-surface-hover/40 p-3">
      <p className="mb-2 text-[13px] text-subtle">Move {code} and its sub-tasks to another project. They get that project&apos;s task numbers; links to tasks left behind are removed.</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium text-subtle">Project</span>
          <select value={pid} onChange={(e) => { setPid(e.target.value); setLid(""); }} className={fieldClass}>
            <option value="">{targets.length ? "Pick a project" : "Loading…"}</option>
            {targets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium text-subtle">Task list</span>
          <select value={lid} onChange={(e) => setLid(e.target.value)} disabled={!target} className={fieldClass}>
            <option value="">No task list</option>
            {target?.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <div className="flex gap-2">
          <button type="button" onClick={() => setOpen(false)} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] sm:h-9">Cancel</button>
          <button
            type="button"
            disabled={!pid || pending}
            onClick={async () => {
              if (!(await confirmAction({ title: `Move ${code} to ${target?.name}?`, description: "The task gets a new number in that project.", confirmLabel: "Move task" }))) return;
              start(async () => {
                const r = await moveHodTaskToProject(taskId, pid, lid || null);
                if (!r.success) return showActionError(r.error);
                toast.success(`Moved. It is now ${r.data.code}.`);
                setOpen(false);
                router.refresh();
              });
            }}
            className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9"
          >
            Move
          </button>
        </div>
      </div>
    </div>
  );
}
