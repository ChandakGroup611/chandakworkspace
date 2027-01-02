"use client";

import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import type { ExportDoc } from "@/lib/liaison/export/doc";
import type { ExportKind } from "@/lib/liaison/export/files";

const KINDS: { kind: ExportKind; label: string }[] = [
  { kind: "pdf", label: "PDF" },
  { kind: "pptx", label: "PowerPoint" },
  { kind: "xlsx", label: "Excel" },
];

const SKIN = {
  app: {
    button: "inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-surface px-3.5 text-[13.5px] font-medium text-foreground hover:bg-surface-hover disabled:opacity-50 sm:h-9",
    panel: "absolute top-full z-[var(--z-popover)] mt-1 min-w-[190px] rounded-lg border border-border bg-elevated p-1 shadow-lg",
    item: "flex min-h-10 w-full items-center rounded-md px-3 text-left text-[13.5px] text-foreground hover:bg-surface-hover disabled:opacity-50",
    check: "flex min-h-10 cursor-pointer items-center gap-2 border-b border-border px-3 text-[13px] text-foreground",
    error: "px-3 py-2 text-[12.5px] text-danger-text",
  },
  mail: { button: "mt-btn-outline", panel: "mt-export-panel", item: "mt-export-item", check: "mt-export-check", error: "mt-export-error" },
};

/** Downloads what is on the screen as PDF, PowerPoint or Excel. The file is made in the browser. */
export function ExportMenu({ build, skin = "app", stagesOption = false, disabled = false, extra }: { build: (opt: { allStages: boolean }) => ExportDoc; skin?: "app" | "mail"; stagesOption?: boolean; disabled?: boolean; /** One more download, after the three. */ extra?: { label: string; run: () => Promise<void> } }) {
  const [open, setOpen] = useState(false);
  /** The panel opens towards the side with room, so it is never cut off on a phone. */
  const [side, setSide] = useState<"left" | "right">("right");
  const [busy, setBusy] = useState<ExportKind | "extra" | null>(null);
  const [error, setError] = useState("");
  const [allStages, setAllStages] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const c = SKIN[skin];

  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", off);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const run = async (kind: ExportKind | "extra") => {
    setBusy(kind);
    setError("");
    try {
      if (kind === "extra") await extra?.run();
      else {
        const { downloadDoc } = await import("@/lib/liaison/export/files");
        await downloadDoc(build({ allStages }), kind);
      }
      setOpen(false);
    } catch (e) {
      console.error("Export failed", e);
      setError("The file could not be made. Try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div ref={ref} style={{ position: "relative", zIndex: open ? 130 : undefined }}>
      <button type="button" className={c.button} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => {
          setSide((ref.current?.getBoundingClientRect().right ?? 0) < 260 ? "left" : "right");
          setOpen((o) => !o);
        }}>
        <Download size={15} aria-hidden="true" />
        Export
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className={c.panel} style={{ [side]: 0 }} role="group" aria-label="Export">
          {stagesOption && (
            <label className={c.check}>
              <input type="checkbox" checked={allStages} onChange={(e) => setAllStages(e.target.checked)} />
              Show every stage
            </label>
          )}
          {KINDS.map((k) => (
            <button key={k.kind} type="button" className={c.item} disabled={busy !== null} onClick={() => run(k.kind)}>
              {busy === k.kind ? `Making the ${k.label} file…` : k.label}
            </button>
          ))}
          {extra && (
            <button type="button" className={c.item} disabled={busy !== null} onClick={() => run("extra")}>
              {busy === "extra" ? "Making the file…" : extra.label}
            </button>
          )}
          {error && <p role="alert" className={c.error}>{error}</p>}
        </div>
      )}
    </div>
  );
}
