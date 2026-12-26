"use client";

import React, { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Maximize2, Minimize2, Printer } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { fmtDateTime } from "@/components/hod-meet/bits";
import { setHodBaseline } from "@/lib/actions/hod-meet";

/** Toolbar around the Gantt chart: full screen, print or save as PDF, and the project baseline. */
export function GanttTools({ projectId, projectName, baselineAt, baselineBy, canBaseline, children }: { projectId: string; projectName: string; baselineAt: string | null; baselineBy: string | null; canBaseline: boolean; children: React.ReactNode }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [pending, start] = useTransition();
  const btn = "inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13px] font-medium hover:bg-surface-hover disabled:opacity-50 sm:h-9";

  const print = () => {
    const chart = box.current?.querySelector("[data-gantt]");
    if (!chart) return;
    const w = window.open("", "_blank", "width=1200,height=800");
    if (!w) return toast.error("Allow pop-ups to print the chart.");
    const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map((n) => n.outerHTML).join("");
    const clone = chart.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(".overflow-x-auto").forEach((n) => ((n as HTMLElement).style.overflow = "visible"));
    w.document.write(`<!DOCTYPE html><html><head><title>${projectName} · Gantt</title>${styles}<style>@page{size:landscape;margin:10mm}body{background:#fff;padding:12px}</style></head><body><h1 style="font:600 18px sans-serif;margin:0 0 8px">${projectName.replace(/</g, "&lt;")} · Gantt</h1>${clone.outerHTML}</body></html>`);
    w.document.close();
    setTimeout(() => {
      w.focus();
      w.print();
    }, 600);
  };

  const toggleFull = async () => {
    if (!document.fullscreenElement) {
      await box.current?.requestFullscreen?.();
      setFull(true);
    } else {
      await document.exitFullscreen();
      setFull(false);
    }
  };

  const baseline = async (clear: boolean) => {
    if (baselineAt && !clear && !(await confirmAction({ title: "Replace the baseline?", description: `The baseline saved ${fmtDateTime(baselineAt)} is replaced with today's dates.`, confirmLabel: "Replace" }))) return;
    start(async () => {
      const r = await setHodBaseline(projectId, clear);
      if (!r.success) return showActionError(r.error);
      toast.success(clear ? "Baseline cleared" : `Baseline saved for ${r.data.tasks} tasks`);
      router.refresh();
    });
  };

  return (
    <div ref={box} className={full ? "overflow-auto bg-background p-4" : ""}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button type="button" onClick={toggleFull} className={btn}>{full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}{full ? "Exit full screen" : "Full screen"}</button>
        <button type="button" onClick={print} className={btn}><Printer className="h-4 w-4" />Print or PDF</button>
        {canBaseline && <button type="button" disabled={pending} onClick={() => baseline(false)} className={btn}>{baselineAt ? "Update baseline" : "Save baseline"}</button>}
        {canBaseline && baselineAt && <button type="button" disabled={pending} onClick={() => baseline(true)} className={btn}>Clear baseline</button>}
        {baselineAt && <span className="text-[12.5px] text-muted">Baseline saved {fmtDateTime(baselineAt)}{baselineBy ? ` by ${baselineBy}` : ""}</span>}
      </div>
      <div data-gantt>{children}</div>
    </div>
  );
}
