"use client";

/**
 * Replaces window.confirm() and the ad-hoc "Are you sure?" modals in each module.
 * Destructive actions name the record and the consequence; the confirm button repeats the verb.
 *
 *   <ConfirmDialog open={open} onClose={() => setOpen(false)} tone="danger"
 *     title="Delete vehicle MH-12-AB-1234?" description="Trips and documents stay; the vehicle moves to Trash Data."
 *     confirmLabel="Delete vehicle" onConfirm={deleteVehicle} />
 */
import React from "react";
import { OverlayShell } from "./OverlayShell";
import { AppButton } from "../AppButton";

export function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  hideCancel = false,
  tone = "default",
  widthClass = "max-w-lg",
  onConfirm,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  hideCancel?: boolean;
  tone?: "default" | "warning" | "danger";
  widthClass?: string;
  /** Return false to keep the dialog open, e.g. while a required field is empty. */
  onConfirm: () => void | boolean | Promise<void | boolean>;
  /** Optional extra content, e.g. a "Reason" textarea for rejections. */
  children?: React.ReactNode;
}) {
  const [busy, setBusy] = React.useState(false);
  const run = async () => {
    setBusy(true);
    try { if ((await onConfirm()) !== false) onClose(); } finally { setBusy(false); }
  };
  return (
    <OverlayShell
      open={open}
      onClose={onClose}
      variant="modal"
      widthClass={widthClass}
      tone={tone}
      title={title}
      subtitle={description}
      footer={
        <>
          {!hideCancel && <AppButton variant="ghost" onClick={onClose} disabled={busy}>{cancelLabel}</AppButton>}
          <AppButton variant={tone === "danger" ? "destructive" : "primary"} onClick={run} isLoading={busy}>{confirmLabel}</AppButton>
        </>
      }
    >
      {children ?? null}
    </OverlayShell>
  );
}
