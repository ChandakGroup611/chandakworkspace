"use client";

import React from "react";
import { toast } from "react-toastify";

/** A "Saved" message with an Undo button that stays for ten seconds. */
export function undoToast(message: string, undo: () => void) {
  toast.success(
    ({ closeToast }) => (
      <span className="flex items-center justify-between gap-3">
        <span>{message}</span>
        <button
          type="button"
          className="min-h-9 shrink-0 rounded-md border border-current px-3 text-[13px] font-semibold"
          onClick={() => {
            closeToast?.();
            undo();
          }}
        >
          Undo
        </button>
      </span>
    ),
    { autoClose: 10000, closeOnClick: false }
  );
}
