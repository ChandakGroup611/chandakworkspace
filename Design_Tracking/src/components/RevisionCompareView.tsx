"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Layers, SplitSquareHorizontal, X, ZoomIn, ZoomOut } from "lucide-react";

// Revision compare: renders one page of two revisions' PDFs and shows what changed.
// Overlay colours: red = only in the older revision (removed), blue = only in the newer
// revision (added), grey = unchanged. Side by side and swipe modes are for reading the sheets.

export interface CompareRevision {
  id: string;
  rev_no: number;
  is_gfc?: boolean;
  dmac_revision_files?: { id: string; file_role: string; file_name: string }[];
}

type Mode = "overlay" | "side" | "swipe";
type Rendered = { canvas: HTMLCanvasElement; pages: number };

const RENDER_WIDTH = 2400; // px; enough detail for A1 sheets without blowing up memory
const INK = 200; // a pixel darker than this (0–255 luminance) counts as drawn

let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null;
function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

function fileUrl(rev?: CompareRevision) {
  const f = rev?.dmac_revision_files?.find((x) => x.file_role === "PRIMARY_PDF");
  return f ? `/api/proxy-attachment/${f.id}?raw=1` : null;
}

async function renderPage(url: string, pageNo: number, width: number): Promise<Rendered> {
  const pdfjs = await loadPdfjs();
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) throw new Error(res.status === 403 ? "You don't have access to this file." : "The sheet could not be loaded.");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await res.arrayBuffer()) }).promise;
  try {
    const page = await doc.getPage(Math.min(Math.max(1, pageNo), doc.numPages));
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: width / base.width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    return { canvas, pages: doc.numPages };
  } finally {
    doc.destroy();
  }
}

// Builds the overlay and returns the share of drawn pixels that changed.
function buildOverlay(a: HTMLCanvasElement, b: HTMLCanvasElement, out: HTMLCanvasElement): number {
  const w = Math.max(a.width, b.width);
  const h = Math.max(a.height, b.height);
  out.width = w;
  out.height = h;
  const read = (c: HTMLCanvasElement) => {
    const t = document.createElement("canvas");
    t.width = w;
    t.height = h;
    const x = t.getContext("2d", { willReadFrequently: true })!;
    x.fillStyle = "#fff";
    x.fillRect(0, 0, w, h);
    x.drawImage(c, 0, 0);
    return x.getImageData(0, 0, w, h).data;
  };
  const pa = read(a);
  const pb = read(b);
  const ctx = out.getContext("2d")!;
  const img = ctx.createImageData(w, h);
  const o = img.data;
  let drawn = 0;
  let changed = 0;
  for (let i = 0; i < o.length; i += 4) {
    const la = pa[i] * 0.299 + pa[i + 1] * 0.587 + pa[i + 2] * 0.114;
    const lb = pb[i] * 0.299 + pb[i + 1] * 0.587 + pb[i + 2] * 0.114;
    const ia = la < INK;
    const ib = lb < INK;
    if (ia || ib) drawn++;
    if (ia && ib) {
      o[i] = o[i + 1] = o[i + 2] = 170; // unchanged: grey
    } else if (ia) {
      o[i] = 220; o[i + 1] = 38; o[i + 2] = 38; changed++; // removed: red
    } else if (ib) {
      o[i] = 37; o[i + 1] = 99; o[i + 2] = 235; changed++; // added: blue
    } else {
      o[i] = o[i + 1] = o[i + 2] = 255;
    }
    o[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return drawn ? changed / drawn : 0;
}

const btn = "inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-sm font-medium border border-border cursor-pointer";
const selectCls = "h-9 rounded-lg bg-surface border border-border px-2 text-sm text-foreground";

export function RevisionCompareView({
  drawingNumber,
  revisions,
  initialNewId,
  onClose,
}: {
  drawingNumber: string;
  revisions: CompareRevision[];
  initialNewId?: string;
  onClose: () => void;
}) {
  const withPdf = useMemo(() => [...revisions].filter((r) => fileUrl(r)).sort((a, b) => a.rev_no - b.rev_no), [revisions]);
  const requestedIdx = withPdf.findIndex((r) => r.id === initialNewId);
  const startNew = requestedIdx > 0 ? requestedIdx : withPdf.length - 1;
  const [newId, setNewId] = useState(withPdf[startNew]?.id || "");
  const [oldId, setOldId] = useState(withPdf[Math.max(0, startNew - 1)]?.id || "");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [mode, setMode] = useState<Mode>("overlay");
  const [zoom, setZoom] = useState(0.5);
  const [swipe, setSwipe] = useState(50);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changeShare, setChangeShare] = useState<number | null>(null);
  const [imgs, setImgs] = useState<{ a: string; b: string; diff: string } | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const oldRev = withPdf.find((r) => r.id === oldId);
    const newRev = withPdf.find((r) => r.id === newId);
    const ua = fileUrl(oldRev);
    const ub = fileUrl(newRev);
    if (!ua || !ub || oldId === newId) return;
    let cancelled = false;
    setBusy(true);
    setError(null);
    Promise.all([renderPage(ua, page, RENDER_WIDTH), renderPage(ub, page, RENDER_WIDTH)])
      .then(([a, b]) => {
        if (cancelled) return;
        setPages(Math.max(a.pages, b.pages));
        const out = overlayRef.current || document.createElement("canvas");
        overlayRef.current = out;
        setChangeShare(buildOverlay(a.canvas, b.canvas, out));
        setImgs({ a: a.canvas.toDataURL("image/png"), b: b.canvas.toDataURL("image/png"), diff: out.toDataURL("image/png") });
      })
      .catch((e) => !cancelled && setError(e?.message || "The sheets could not be compared."))
      .finally(() => !cancelled && setBusy(false));
    return () => {
      cancelled = true;
    };
  }, [oldId, newId, page, withPdf]);

  const oldRev = withPdf.find((r) => r.id === oldId);
  const newRev = withPdf.find((r) => r.id === newId);
  const imgStyle = { width: `${RENDER_WIDTH * zoom}px`, maxWidth: "none" } as const;

  return (
    <div className="fixed inset-0 z-[60] bg-background flex flex-col" role="dialog" aria-modal="true" aria-label="Compare revisions">
      <header className="border-b border-border bg-surface px-3 py-2 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 min-w-0 mr-auto">
          <ArrowLeftRight className="h-4 w-4 text-primary shrink-0" />
          <span className="font-semibold text-sm truncate">Compare revisions · {drawingNumber}</span>
        </div>
        <label className="flex items-center gap-1 text-xs text-muted-foreground">
          Older
          <select className={selectCls} value={oldId} onChange={(e) => setOldId(e.target.value)}>
            {withPdf.map((r) => <option key={r.id} value={r.id}>R{r.rev_no}{r.is_gfc ? " · GFC" : ""}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1 text-xs text-muted-foreground">
          Newer
          <select className={selectCls} value={newId} onChange={(e) => setNewId(e.target.value)}>
            {withPdf.map((r) => <option key={r.id} value={r.id}>R{r.rev_no}{r.is_gfc ? " · GFC" : ""}</option>)}
          </select>
        </label>
        {pages > 1 && (
          <label className="flex items-center gap-1 text-xs text-muted-foreground">
            Page
            <select className={selectCls} value={page} onChange={(e) => setPage(Number(e.target.value))}>
              {Array.from({ length: pages }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
          </label>
        )}
        <div className="flex rounded-lg border border-border overflow-hidden" role="group" aria-label="Compare mode">
          {([
            ["overlay", "Overlay", Layers],
            ["side", "Side by side", SplitSquareHorizontal],
            ["swipe", "Swipe", ArrowLeftRight],
          ] as const).map(([m, label, Icon]) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}
              className={`h-9 px-3 text-sm inline-flex items-center gap-1.5 cursor-pointer ${mode === m ? "bg-primary text-primary-foreground" : "bg-surface text-foreground"}`}>
              <Icon className="h-4 w-4" /><span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>
        <button type="button" aria-label="Zoom out" className={btn} onClick={() => setZoom((z) => Math.max(0.15, z - 0.1))}><ZoomOut className="h-4 w-4" /></button>
        <span className="text-xs font-mono w-10 text-center">{Math.round(zoom * 100)}%</span>
        <button type="button" aria-label="Zoom in" className={btn} onClick={() => setZoom((z) => Math.min(2, z + 0.1))}><ZoomIn className="h-4 w-4" /></button>
        <button type="button" aria-label="Close compare" className={btn} onClick={onClose}><X className="h-4 w-4" /></button>
      </header>

      <div className="px-3 py-1.5 text-xs border-b border-border bg-surface flex flex-wrap gap-x-4 gap-y-1 items-center">
        {mode === "overlay" && (
          <>
            <span><span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#dc2626] mr-1 align-middle" />Removed (only in R{oldRev?.rev_no})</span>
            <span><span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#2563eb] mr-1 align-middle" />Added (only in R{newRev?.rev_no})</span>
            <span><span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#aaaaaa] mr-1 align-middle" />Unchanged</span>
          </>
        )}
        {changeShare !== null && !busy && (
          <span className="text-muted-foreground">
            {changeShare === 0 ? "No visible change on this page." : `About ${(changeShare * 100).toFixed(changeShare < 0.01 ? 1 : 0)}% of the drawn lines changed.`}
          </span>
        )}
        <span className="text-muted-foreground">If the title block moved, the whole sheet may show as changed.</span>
      </div>

      <div className="flex-1 overflow-auto bg-muted/30 p-3">
        {withPdf.length < 2 ? (
          <p className="text-sm text-center text-muted-foreground py-16">This drawing needs at least two revisions with a PDF sheet to compare.</p>
        ) : oldId === newId ? (
          <p className="text-sm text-center text-muted-foreground py-16">Choose two different revisions.</p>
        ) : error ? (
          <p className="text-sm text-center text-danger py-16">{error}</p>
        ) : busy || !imgs ? (
          <p className="text-sm text-center text-muted-foreground py-16">Rendering both sheets…</p>
        ) : mode === "overlay" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imgs.diff} alt={`Differences between R${oldRev?.rev_no} and R${newRev?.rev_no}`} style={imgStyle} className="bg-white shadow" />
        ) : mode === "side" ? (
          <div className="flex gap-3 items-start">
            {[["a", oldRev], ["b", newRev]].map(([k, r]) => (
              <figure key={k as string} className="shrink-0">
                <figcaption className="text-xs font-semibold mb-1">R{(r as CompareRevision)?.rev_no}</figcaption>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={k === "a" ? imgs.a : imgs.b} alt={`Revision R${(r as CompareRevision)?.rev_no}`} style={imgStyle} className="bg-white shadow" />
              </figure>
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            <input type="range" min={0} max={100} value={swipe} onChange={(e) => setSwipe(Number(e.target.value))}
              aria-label={`Swipe between R${oldRev?.rev_no} and R${newRev?.rev_no}`} className="w-full max-w-md" />
            <div className="relative inline-block bg-white shadow" style={{ width: imgStyle.width }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imgs.b} alt={`Revision R${newRev?.rev_no}`} style={imgStyle} className="block" />
              <div className="absolute inset-0 overflow-hidden border-r-2 border-primary" style={{ width: `${swipe}%` }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imgs.a} alt={`Revision R${oldRev?.rev_no}`} style={imgStyle} className="block" />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">Left of the line: R{oldRev?.rev_no}. Right: R{newRev?.rev_no}.</p>
          </div>
        )}
      </div>
    </div>
  );
}
