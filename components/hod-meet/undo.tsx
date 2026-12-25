"use client";

import React from "react";
import { toast } from "react-toastify";

/** A "Saved" toast with an Undo button that stays for ten seconds. */
export function undoToast(message: string, undo: () => Promise<{ success: boolean; error?: string }>, after?: () => void) {
  const id = toast.success(
    ({ closeToast }) => (
      <span className="flex items-center justify-between gap-3">
        <span>{message}</span>
        <button
          type="button"
          className="shrink-0 rounded border border-current px-2 py-0.5 text-[12.5px] font-semibold"
          onClick={async () => {
            closeToast?.();
            const r = await undo();
            if (!r.success) toast.error(r.error || "Couldn't undo.");
            else {
              toast.info("Undone");
              after?.();
            }
          }}
        >
          Undo
        </button>
      </span>
    ),
    { autoClose: 10000, closeOnClick: false },
  );
  return id;
}
