"use client";

import React, { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, Lock, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AppButton } from "@/components/ui/AppButton";
import {
  deleteBudgetDependencyStep,
  deleteBudgetEntityFinal,
  inspectBudgetDependencies,
  type BudgetDependencyStep,
  type BudgetEntityType,
} from "@/lib/budget/delete-dependencies";

export function BudgetDependencyDeleteDialog({
  open,
  onClose,
  entityType,
  entityId,
  title,
  message,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  entityType: BudgetEntityType;
  entityId: string | number;
  title: string;
  message?: string;
  onDeleted?: () => void;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [steps, setSteps] = useState<BudgetDependencyStep[]>([]);
  const [clearedLabels, setClearedLabels] = useState<string[]>([]);
  const [entityName, setEntityName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busyStepKey, setBusyStepKey] = useState<string | null>(null);
  const [finalPending, startFinal] = useTransition();

  const idStr = String(entityId);

  const loadPlan = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await inspectBudgetDependencies(entityType, idStr);
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      setSteps([]);
      return;
    }
    setEntityName(res.entityName);
    setSteps(res.steps);
  }, [entityType, idStr]);

  useEffect(() => {
    if (open) {
      setClearedLabels([]);
      setError(null);
      loadPlan();
    }
  }, [open, loadPlan]);

  const handleDeleteStep = async (step: BudgetDependencyStep) => {
    setError(null);
    setBusyStepKey(step.stepKey);
    const res = await deleteBudgetDependencyStep(entityType, idStr, step.stepKey);
    setBusyStepKey(null);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setClearedLabels((prev) => [...prev, `${step.label} (${step.count})`]);
    await loadPlan();
  };

  const handleFinalDelete = () => {
    setError(null);
    startFinal(async () => {
      const res = await deleteBudgetEntityFinal(entityType, idStr);
      if (!res.ok) {
        setError(res.error);
        // Re-inspect in case a new reference appeared
        await loadPlan();
        return;
      }
      onClose();
      onDeleted?.();
      router.refresh();
    });
  };

  const hasRefs = steps.length > 0;
  const isBusy = loading || busyStepKey !== null || finalPending;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !isBusy) onClose(); }}>
      <DialogContent className="budget-dialog max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-bad">
            <Trash2 className="h-5 w-5 shrink-0 text-bad" />
            <span className="break-words">{title}</span>
          </DialogTitle>
        </DialogHeader>

        {error && (
          <div className="banner error text-sm p-3 rounded flex items-start gap-2" role="alert">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-bad" />
            <span>{error}</span>
          </div>
        )}

        {message && !hasRefs && (
          <p className="text-sm text-foreground my-1">{message}</p>
        )}

        {loading ? (
          <div className="py-6 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Checking linked references…</span>
          </div>
        ) : (
          <div className="space-y-3 my-1">
            {clearedLabels.length > 0 && (
              <div className="rounded-lg border border-success-border bg-success-soft px-3 py-2 text-xs text-success-text space-y-1">
                {clearedLabels.map((lbl, idx) => (
                  <div key={`${lbl}-${idx}`} className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Deleted: {lbl}</span>
                  </div>
                ))}
              </div>
            )}

            {hasRefs ? (
              <div className="space-y-2.5">
                <p className="text-xs text-muted-foreground">
                  This record has linked references. Delete them in sequence below before deleting{" "}
                  <span className="font-semibold text-foreground">{entityName || "this record"}</span>.
                </p>

                <ol className="space-y-2 max-h-[45vh] overflow-y-auto pr-1">
                  {steps.map((step, index) => {
                    const isNext = index === 0;
                    const isDeletingThis = busyStepKey === step.stepKey;
                    return (
                      <li
                        key={step.stepKey}
                        className={`rounded-lg border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                          isNext
                            ? "border-danger-border bg-danger-soft/50"
                            : "border-border bg-sunken/60 opacity-75"
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                            <span
                              className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums ${
                                isNext
                                  ? "bg-danger-solid text-white"
                                  : "bg-border text-muted-foreground"
                              }`}
                            >
                              {index + 1}
                            </span>
                            <span>{step.label}</span>
                            <span className="rounded-full bg-surface border border-border px-2 py-0.5 text-[11px] font-semibold tabular-nums text-foreground">
                              {step.count}
                            </span>
                          </div>
                          {step.samples.length > 0 && (
                            <p className="text-[11.5px] text-muted-foreground pl-7 truncate">
                              {step.samples.join(" · ")}
                              {step.count > step.samples.length ? ` · +${step.count - step.samples.length} more` : ""}
                            </p>
                          )}
                        </div>

                        <div className="shrink-0 pl-7 sm:pl-0">
                          {isNext ? (
                            <AppButton
                              variant="destructive"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => handleDeleteStep(step)}
                            >
                              {isDeletingThis ? "Deleting…" : `Delete (${step.count})`}
                            </AppButton>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground">
                              <Lock className="h-3 w-3" />
                              <span>Clear step {index} first</span>
                            </span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ) : (
              <div className="rounded-lg border border-success-border bg-success-soft px-3 py-2.5 text-xs text-success-text flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>No linked references remaining. Ready to permanently delete.</span>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <AppButton variant="outline" size="sm" disabled={isBusy} onClick={onClose}>
            Cancel
          </AppButton>
          <AppButton
            variant="destructive"
            size="sm"
            disabled={isBusy || hasRefs}
            onClick={handleFinalDelete}
          >
            {finalPending
              ? "Deleting…"
              : hasRefs
                ? `Clear ${steps.length} ${steps.length === 1 ? "step" : "steps"} first`
                : "Confirm delete"}
          </AppButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
