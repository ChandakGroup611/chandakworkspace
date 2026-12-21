"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Check, Info, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppButton } from "@/components/ui/AppButton";
import { InlineAlert } from "@/components/ui/feedback/States";
import { deleteLiaisonTask, getLiaisonTaskDeletePlan, type TaskDeletePlan } from "@/lib/actions/liaison";
import { Field, fieldClass } from "./bits";

/**
 * Delete a task from any list (21 Dec 2026). Before deleting it checks what depends on it and shows
 * those records on the same screen, in the order to remove them (deepest first): sub-tasks and tasks
 * that wait on it. Each one can be deleted right there; the task itself unlocks when the list is empty.
 */
export function DeleteTaskButton({
  taskId,
  taskNo,
  title,
  label,
  afterDelete,
}: {
  taskId: string;
  taskNo: number;
  title: string;
  /** Show a text button instead of the bin icon. */
  label?: string;
  /** Where to go after the task is deleted (default: stay and refresh). */
  afterDelete?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {label ? (
        <AppButton size="sm" variant="ghost" className="text-danger-text hover:bg-danger/10" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setOpen(true)}>
          {label}
        </AppButton>
      ) : (
        <AppButton size="icon" variant="ghost" className="text-danger-text hover:bg-danger/10" aria-label={`Delete T-${taskNo}`} onClick={() => setOpen(true)}>
          <Trash2 className="h-4 w-4" aria-hidden />
        </AppButton>
      )}
      {open && <DeleteTaskDialog taskId={taskId} taskNo={taskNo} title={title} afterDelete={afterDelete} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The dialog alone, for pages that open it from their own menu. Mount it to open; onClose unmounts it. */
export function DeleteTaskDialog({
  taskId,
  taskNo,
  title,
  afterDelete,
  onClose,
}: {
  taskId: string;
  taskNo: number;
  title: string;
  afterDelete?: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [open, setOpenState] = useState(true);
  const setOpen = (o: boolean) => {
    setOpenState(o);
    if (!o) onClose();
  };
  const [plan, setPlan] = useState<TaskDeletePlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  async function load() {
    setLoading(true);
    setError(null);
    const res = await getLiaisonTaskDeletePlan(taskId);
    setLoading(false);
    if (!res.success) return setError(res.error);
    setPlan(res.data);
  }

  async function run(key: string, id: string, no: number, last: boolean) {
    setBusy(key);
    setError(null);
    try {
      const res = await deleteLiaisonTask(id, reason.trim());
      if (!res.success) return setError(res.error);
      toast.success(`T-${no} deleted`);
      if (last) {
        setOpen(false);
        if (afterDelete) router.push(afterDelete);
        router.refresh();
        return;
      }
      await load();
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  // load the linked records once, when the dialog opens
  const started = React.useRef(false);
  React.useEffect(() => {
    if (started.current) return;
    started.current = true;
    void load();
  }, []);

  const blockers = plan?.blockers || [];
  const noReason = !reason.trim();

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && !busy && setOpen(false)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>Delete T-{taskNo}</DialogTitle>
          </DialogHeader>
          <p className="text-[13px] text-subtle">
            <strong className="text-foreground">{title}</strong> leaves every list. Its history is kept and it can be brought back from Recycle bin.
          </p>
          {error && <InlineAlert tone="danger">{error}</InlineAlert>}
          <Field label="Reason for deleting" required>
            <input className={fieldClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Created by mistake, duplicate, no longer needed" />
          </Field>

          {loading && !plan ? (
            <p className="py-6 text-center text-[13.5px] text-muted">Checking linked records…</p>
          ) : plan ? (
            <div className="space-y-3">
              <div className={`rounded-lg border p-3 ${blockers.length ? "border-primary/40 bg-primary/[0.03]" : "border-border bg-surface"}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13.5px] font-semibold text-heading">1. Linked tasks to delete first ({blockers.length})</p>
                  {blockers.length ? (
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">{blockers.length} left</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-semibold text-success-text"><Check className="h-3 w-3" /> Cleared</span>
                  )}
                </div>
                {blockers.length > 0 && (
                  <>
                    <p className="mt-1 text-[12.5px] text-muted">Delete them from the top: the deepest ones come first.</p>
                    <ol className="mt-2 divide-y divide-border rounded-md border border-border bg-surface">
                      {blockers.map((b, i) => (
                        <li key={b.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]">
                          <div className="min-w-0">
                            <Link href={`/liaison/tasks/${b.id}`} className="block truncate font-medium text-foreground hover:underline">
                              {i + 1}. T-{b.taskNo} · {b.title}
                            </Link>
                            <p className="truncate text-[11.5px] text-muted">
                              {b.link === "Sub-task" ? `Sub-task of T-${b.of}` : `Waits on T-${b.of}`} · {b.status}
                            </p>
                          </div>
                          {!b.canDelete ? (
                            <span className="shrink-0 text-[11.5px] font-medium text-danger-text">No delete permission</span>
                          ) : i === 0 ? (
                            <AppButton size="sm" variant="destructive" isLoading={busy === b.id} disabled={Boolean(busy) || noReason} onClick={() => run(b.id, b.id, b.taskNo, false)}>
                              Delete
                            </AppButton>
                          ) : (
                            <span className="shrink-0 text-[11.5px] text-muted">After {i}</span>
                          )}
                        </li>
                      ))}
                    </ol>
                  </>
                )}
              </div>

              {(plan.dailyLogs > 0 || plan.stage) && (
                <div className="flex gap-2 rounded-lg border border-border bg-surface p-3 text-[12.5px] text-subtle">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
                  <div className="space-y-0.5">
                    {plan.dailyLogs > 0 && <p>{plan.dailyLogs} daily log{plan.dailyLogs === 1 ? "" : "s"} written on this task stay as history.</p>}
                    {plan.stage && <p>Milestone step {plan.stage} is unlinked from this task. The step itself stays.</p>}
                  </div>
                </div>
              )}

              <div className={`rounded-lg border p-3 ${blockers.length ? "border-border bg-surface opacity-70" : "border-danger/40 bg-danger/[0.03]"}`}>
                <p className="text-[13.5px] font-semibold text-heading">2. Delete T-{taskNo}</p>
                {!plan.canDeleteTask ? (
                  <p className="mt-1 text-[12.5px] font-medium text-danger-text">Your role cannot delete tasks in this project.</p>
                ) : (
                  <div className="mt-2 flex justify-end">
                    <AppButton variant="destructive" isLoading={busy === "self"} disabled={Boolean(busy) || noReason || blockers.length > 0} onClick={() => run("self", taskId, taskNo, true)}>
                      {blockers.length ? "Delete the linked tasks first" : `Delete T-${taskNo}`}
                    </AppButton>
                  </div>
                )}
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <AppButton type="button" variant="secondary" disabled={Boolean(busy)} onClick={() => setOpen(false)}>Close</AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
