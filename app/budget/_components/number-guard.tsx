"use client";

import { useEffect } from "react";

/**
 * Number-only rule for the whole Budget module.
 *
 * Any box marked inputMode="decimal" (amounts, areas, rates, percents) keeps only digits and one
 * decimal point; inputMode="numeric" (order, counts, decimals) keeps digits only. Spaces, letters,
 * commas, ₹ and other symbols are removed as the user types or pastes, so "1,250.50 Cr" becomes
 * "1250.50". It runs in the capture phase, before React reads the value, and writes through the
 * native setter so controlled inputs still get onChange with the cleaned value.
 * Scoped to .budget-app and to budget dialogs (.budget-dialog), which are portalled to <body>.
 */
export function cleanNumber(raw: string, integer = false): string {
  if (integer) return raw.replace(/[^0-9]/g, "");
  const s = raw.replace(/[^0-9.]/g, "");
  const i = s.indexOf(".");
  return i < 0 ? s : s.slice(0, i + 1) + s.slice(i + 1).replace(/\./g, "");
}

const SCOPE = ".budget-app, .budget-dialog";
const setValue = typeof window === "undefined" ? undefined : Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

function guard(e: Event) {
  const el = e.target;
  if (!(el instanceof HTMLInputElement) || el.type !== "text" && el.type !== "search" && el.type !== "tel") return;
  const mode = el.inputMode;
  if (mode !== "decimal" && mode !== "numeric") return;
  if (el.dataset.allowText != null || !el.closest(SCOPE)) return;
  const raw = el.value;
  const next = cleanNumber(raw, mode === "numeric");
  if (next === raw) return;
  // Keep the caret where the user was typing: count the characters that survive before it.
  const caret = el.selectionStart ?? raw.length;
  const before = cleanNumber(raw.slice(0, caret), mode === "numeric").length;
  if (setValue) setValue.call(el, next); else el.value = next;
  try { el.setSelectionRange(before, before); } catch { /* some input types refuse selection */ }
}

export function NumberGuard() {
  useEffect(() => {
    document.addEventListener("input", guard, true);
    return () => document.removeEventListener("input", guard, true);
  }, []);
  return null;
}
