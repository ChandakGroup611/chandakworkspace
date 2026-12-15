"use client";

import { toast } from "react-toastify";
import { confirmAction } from "@/components/ui/feedback/confirm";

const OUT_OF_ORDER = "Not in order yet.";

/**
 * Shows a failed action. A stage or task moved out of its set order gets a popup that has to be
 * read and closed; anything else is a toast.
 */
export function showActionError(error?: string | null) {
  const text = error || "That did not work. Try again.";
  if (text.startsWith(OUT_OF_ORDER)) {
    void confirmAction({ title: "Not in order yet", description: text.slice(OUT_OF_ORDER.length).trim(), confirmLabel: "OK", cancelLabel: "Close" });
    return;
  }
  toast.error(text);
}
