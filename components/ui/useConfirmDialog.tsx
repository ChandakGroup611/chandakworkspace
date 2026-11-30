"use client";

import React from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

type AskOptions = { title: string; description?: string; confirmLabel?: string; tone?: "default" | "danger" };

/**
 * Promise-based stand-in for window.confirm(), using the app's own dialog:
 *   const [ask, confirmDialog] = useConfirmDialog();
 *   if (!(await ask({ title: "Delete group?", tone: "danger", confirmLabel: "Delete" }))) return;
 *   ...render {confirmDialog} once in the component.
 */
export function useConfirmDialog(): [(opts: AskOptions) => Promise<boolean>, React.ReactNode] {
  const [pending, setPending] = React.useState<(AskOptions & { resolve: (ok: boolean) => void }) | null>(null);
  const ask = React.useCallback(
    (opts: AskOptions) => new Promise<boolean>((resolve) => setPending({ ...opts, resolve })),
    []
  );
  const close = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };
  const dialog = (
    <ConfirmDialog
      open={!!pending}
      onClose={() => close(false)}
      title={pending?.title || ""}
      description={pending?.description}
      confirmLabel={pending?.confirmLabel || "Confirm"}
      tone={pending?.tone || "default"}
      onConfirm={() => {
        pending?.resolve(true);
        setPending(null);
      }}
    />
  );
  return [ask, dialog];
}
