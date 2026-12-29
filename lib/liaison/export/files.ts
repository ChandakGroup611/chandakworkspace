"use client";

import { cellLines, isTrack, type ExportCell, type ExportDoc, type ExportSection } from "./doc";
import { layoutDoc, type Measure } from "./layout";

export type ExportKind = "pdf" | "pptx" | "xlsx";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
/** Arial's look; the PDF's own Helvetica has the same widths. */
const FACE = "Arial, Helvetica, 'Liberation Sans', sans-serif";

function measurer(): Measure {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return (text, size, bold) => text.length * size * (bold ? 0.58 : 0.53);
  return (text, size, bold) => {
    ctx.font = `${bold ? "bold " : ""}100px ${FACE}`;
    return (ctx.measureText(text).width * size) / 100;
  };
}

/** The logo as a PNG data address, or null: a missing picture never stops a download. */
async function loadLogo(): Promise<string | null> {
  try {
    const res = await fetch("/Chandak_Group_Official_Logo.png");
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => resolve(null);
      r.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}
const LOGO_RATIO = 283 / 820;

function save(data: BlobPart, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/* ------------------------------------------------------------------ */
/* PDF                                                                 */
/* ------------------------------------------------------------------ */

/** The PDF's own font has Western letters only. Hindi, Marathi and other text is drawn as a picture instead. */
const inPdfFont = (t: string) => /^[\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC\u2122]*$/.test(t);

function textPicture(text: string, size: number, bold: boolean, color: string): { data: string; w: number; h: number } | null {
  const scale = 4;
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const font = `${bold ? "bold " : ""}${size * scale}px ${FACE}, 'Noto Sans Devanagari', 'Nirmala UI', Mangal`;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + scale * 2;
  const h = Math.ceil(size * 1.5 * scale);
  c.width = w;
  c.height = h;
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, 0, size * 1.05 * scale);
  return { data: c.toDataURL("image/png"), w: w / scale, h: h / scale };
}

async function toPdf(doc: ExportDoc) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4", compress: true });
  const size = { w: pdf.internal.pageSize.getWidth(), h: pdf.internal.pageSize.getHeight() };
  const logo = await loadLogo();
  layoutDoc(doc, size, measurer()).forEach((shapes, i) => {
    if (i) pdf.addPage("a4", "landscape");
    for (const s of shapes) {
      if (s.t === "rect") {
        if (s.fill) pdf.setFillColor(s.fill);
        if (s.line) {
          pdf.setDrawColor(s.line);
          pdf.setLineWidth(0.5);
        }
        pdf.rect(s.x, s.y, s.w, s.h, s.fill && s.line ? "FD" : s.fill ? "F" : "S");
      } else if (s.t === "line") {
        pdf.setDrawColor(s.color);
        pdf.setLineWidth(0.8);
        pdf.line(s.x1, s.y1, s.x2, s.y2);
      } else if (s.t === "logo") {
        if (logo) pdf.addImage(logo, "PNG", s.x + s.w - s.h / LOGO_RATIO, s.y, s.h / LOGO_RATIO, s.h, "logo", "FAST");
      } else {
        const place = (w: number) => (s.align === "right" ? s.x + s.w - w : s.align === "center" ? s.x + (s.w - w) / 2 : s.x);
        let w: number;
        if (inPdfFont(s.text)) {
          pdf.setFont("helvetica", s.bold ? "bold" : "normal");
          pdf.setFontSize(s.size);
          pdf.setTextColor(s.color);
          w = pdf.getTextWidth(s.text);
          pdf.text(s.text, place(w), s.y + s.size * 0.95);
        } else {
          const pic = textPicture(s.text, s.size, Boolean(s.bold), s.color);
          if (!pic) continue;
          w = pic.w;
          pdf.addImage(pic.data, "PNG", place(w), s.y - s.size * 0.1, pic.w, pic.h, undefined, "FAST");
        }
        if (s.strike) {
          pdf.setDrawColor(s.color);
          pdf.setLineWidth(0.6);
          pdf.line(place(w), s.y + s.size * 0.65, place(w) + w, s.y + s.size * 0.65);
        }
      }
    }
  });
  pdf.setProperties({ title: doc.title });
  save(pdf.output("arraybuffer"), "application/pdf", `${doc.fileName}.pdf`);
}

/* ------------------------------------------------------------------ */
/* PowerPoint                                                          */
/* ------------------------------------------------------------------ */

async function toPptx(doc: ExportDoc) {
  const Pptx = (await import("pptxgenjs")).default;
  const pptx = new Pptx();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = doc.title;
  const size = { w: 960, h: 540 };
  const inch = (pt: number) => pt / 72;
  const hex = (c: string) => c.replace("#", "").toUpperCase();
  const logo = await loadLogo();
  for (const shapes of layoutDoc(doc, size, measurer())) {
    const slide = pptx.addSlide();
    slide.background = { color: "FFFFFF" };
    for (const s of shapes) {
      if (s.t === "rect") {
        slide.addShape("rect", { x: inch(s.x), y: inch(s.y), w: inch(s.w), h: inch(s.h), ...(s.fill ? { fill: { color: hex(s.fill) } } : {}), ...(s.line ? { line: { color: hex(s.line), width: 0.5 } } : {}) });
      } else if (s.t === "line") {
        const flat = s.y1 === s.y2;
        slide.addShape("line", { x: inch(s.x1), y: inch(s.y1), w: flat ? inch(s.x2 - s.x1) : 0, h: flat ? 0 : inch(s.y2 - s.y1), line: { color: hex(s.color), width: 0.8 } });
      } else if (s.t === "logo") {
        if (logo) slide.addImage({ data: logo, x: inch(s.x + s.w - s.h / LOGO_RATIO), y: inch(s.y), w: inch(s.h / LOGO_RATIO), h: inch(s.h) });
      } else {
        slide.addText(s.text, {
          x: inch(s.x),
          y: inch(s.y - s.size * 0.12),
          w: inch(s.w),
          h: inch(s.size * 1.3),
          margin: 0,
          fontFace: "Arial",
          fontSize: s.size,
          bold: s.bold,
          color: hex(s.color),
          align: s.align || "left",
          valign: "top",
          wrap: false,
          ...(s.strike ? { strike: "sngStrike" as const } : {}),
        });
      }
    }
  }
  save((await pptx.write({ outputType: "arraybuffer" })) as ArrayBuffer, PPTX, `${doc.fileName}.pptx`);
}

/* ------------------------------------------------------------------ */
/* Excel                                                               */
/* ------------------------------------------------------------------ */

const plain = (c: ExportCell) => cellLines(c).map((l) => l.text).filter(Boolean).join("\n");
const argb = (c: string) => `FF${c.replace("#", "").toUpperCase()}`;
/** Excel sheet names: 31 letters, some signs not allowed, never twice. */
function sheetName(raw: string, used: Set<string>): string {
  const base = raw.replace(/[\\/?*[\]:']/g, " ").replace(/\s+/g, " ").trim().slice(0, 28) || "Sheet";
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${base.slice(0, 26)} ${n}`;
  used.add(name.toLowerCase());
  return name;
}

/** First sheet: the dashboard as on screen, on a grid of narrow columns. Then one plain table for each section, to sort and filter. */
export async function buildXlsx(doc: ExportDoc, logo: string | null): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const used = new Set<string>();
  const th = doc.theme;
  const GRID = 96;
  const CHAR = 1.55; // one grid column, in characters
  const ws = wb.addWorksheet(sheetName("Dashboard", used), {
    views: [{ showGridLines: false }],
    pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  for (let i = 1; i <= GRID; i += 1) ws.getColumn(i).width = CHAR + 0.7;
  const thin = { style: "thin" as const, color: { argb: argb(th.line) } };
  const fill = (c: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: argb(c) } });

  type Lines = ReturnType<typeof cellLines>;
  const put = (row: number, c1: number, c2: number, lines: Lines, opt: { size?: number; bold?: boolean; color?: string; bg?: string; border?: boolean; align?: "left" | "right" | "center"; indent?: number } = {}) => {
    if (c2 > c1) ws.mergeCells(row, c1, row, c2);
    const cell = ws.getCell(row, c1);
    const size = opt.size || 10;
    cell.value = {
      richText: lines.map((l, i) => ({
        text: `${i ? "\n" : ""}${l.text}`,
        font: { name: "Arial", size: l.small ? size - 1 : size, bold: Boolean(l.bold ?? opt.bold), strike: Boolean(l.strike), color: { argb: argb(l.color || opt.color || th.ink) } },
      })),
    };
    cell.alignment = { vertical: "middle", wrapText: true, horizontal: opt.align || "left", indent: opt.indent || 0 };
    for (let c = c1; c <= c2; c += 1) {
      const k = ws.getCell(row, c);
      if (opt.bg) k.fill = fill(opt.bg);
      if (opt.border) k.border = { top: thin, bottom: thin, ...(c === c1 ? { left: thin } : {}), ...(c === c2 ? { right: thin } : {}) };
    }
  };
  /** Merged cells don't grow by themselves, so the height comes from the text's length. */
  const rowsOf = (lines: Lines, cols: number, bold = false) => lines.reduce((n, l) => n + String(l.text).split("\n").reduce((m, t) => m + Math.max(1, Math.ceil((t.length * (bold || l.bold ? 1.12 : 1)) / Math.max(3, cols * CHAR))), 0), 0);
  const grow = (row: number, h: number) => {
    const r = ws.getRow(row);
    r.height = Math.min(400, Math.max(r.height || 0, h));
  };

  let at = 1;
  put(at, 1, 76, [{ text: doc.title }], { size: 18, bold: true });
  grow(at, 30);
  if (logo) {
    const id = wb.addImage({ base64: logo, extension: "png" });
    ws.addImage(id, { tl: { col: 82, row: 0.1 }, ext: { width: 150, height: 150 * LOGO_RATIO } });
  }
  at += 1;
  for (const l of doc.lines) {
    put(at, 1, 76, [{ text: l }], { color: th.soft });
    grow(at, 15 * rowsOf([{ text: l }], 76));
    at += 1;
  }
  at += 1;
  for (let i = 0; i < doc.cards.length; i += 4) {
    doc.cards.slice(i, i + 4).forEach((c, k) => {
      const a = k * 24 + 1;
      const b = a + 22;
      put(at, a, b, [{ text: c.value }], { size: 18, bold: true, color: c.late ? th.late : th.ink, bg: "#FFFFFF", border: true, indent: 1 });
      const lines = [{ text: c.label, bold: true }, ...(c.detail ? [{ text: c.detail, small: true, color: th.soft }] : [])];
      put(at + 1, a, b, lines, { bg: "#FFFFFF", border: true, indent: 1 });
      grow(at + 1, 15 * rowsOf(lines, 21) + 4);
    });
    grow(at, 28);
    at += 3;
  }

  const section = (s: ExportSection, c1: number, width: number, start: number): number => {
    let r = start;
    const total = s.columns.reduce((n, c) => n + c.width, 0) || 1;
    let sum = 0;
    const edges = s.columns.map((c) => {
      const a = c1 + Math.round((sum / total) * width);
      sum += c.width;
      return { a, b: c1 + Math.round((sum / total) * width) - 1 };
    });
    const track = s.ticks || s.today ? s.columns.length - 1 : -1;
    if (s.title) {
      put(r, c1, c1 + width - 1, [{ text: s.title }], { size: 13, bold: true });
      grow(r, 22);
      r += 1;
      if (s.note) {
        put(r, c1, c1 + width - 1, [{ text: s.note }], { size: 9, color: th.soft });
        grow(r, 14 * rowsOf([{ text: s.note }], width));
        r += 1;
      }
    }
    if (!s.rows.length) {
      put(r, c1, c1 + width - 1, [{ text: s.empty }], { color: th.soft });
      return r + 2;
    }
    s.columns.forEach((c, i) => {
      const { a, b } = edges[i];
      if (i === track && s.ticks?.length) {
        for (let k = a; k <= b; k += 1) {
          ws.getCell(r, k).fill = fill(th.head);
          ws.getCell(r, k).border = { top: thin, bottom: thin, ...(k === b ? { right: thin } : {}) };
        }
        // Text runs over the empty cells to its right.
        for (const t of s.ticks) {
          const cell = ws.getCell(r, Math.min(b - 3, a + Math.floor((t.pct / 100) * (b - a + 1))));
          cell.value = t.label;
          cell.font = { name: "Arial", size: 9, bold: true, color: { argb: argb(th.ink) } };
          cell.alignment = { vertical: "middle" };
        }
        return;
      }
      put(r, a, b, [{ text: c.header }], { size: 9, bold: true, bg: th.head, border: true, align: c.align });
    });
    grow(r, 15 * Math.max(1, ...s.columns.map((c, i) => (i === track ? 1 : rowsOf([{ text: c.header }], edges[i].b - edges[i].a + 1, true)))) + 4);
    r += 1;
    for (const row of s.rows) {
      const bg = row.shade ? th.shade : "#FFFFFF";
      row.cells.forEach((cell, i) => {
        const { a, b } = edges[i];
        if (!isTrack(cell)) {
          const lines = cellLines(cell).filter((l) => l.text);
          put(r, a, b, lines.length ? lines : [{ text: "" }], { bg, border: true, align: s.columns[i].align, indent: i === 0 && row.indent ? 1 : 0 });
          grow(r, 14 * rowsOf(lines, b - a + 1 - (i === 0 && row.indent ? 1 : 0)) + 6);
          return;
        }
        const n = b - a + 1;
        for (let k = 0; k < n; k += 1) {
          const mid = ((k + 0.5) / n) * 100;
          const bar = cell.bars.find((x) => mid >= x.from && mid <= x.to) || cell.bars.find((x) => x.to - x.from < 100 / n && x.from >= (k / n) * 100 && x.from < ((k + 1) / n) * 100);
          const g = ws.getCell(r, a + k);
          g.fill = fill(bar ? bar.color : bg);
          const now = i === track && s.today && Math.min(n - 1, Math.floor((s.today.pct / 100) * n)) === k;
          // White edges above and below keep neighbouring bars apart.
          g.border = { top: { style: "medium", color: { argb: argb(bg) } }, bottom: thin, ...(now ? { left: { style: "medium", color: { argb: argb(th.now) } } } : {}), ...(k === n - 1 ? { right: thin } : {}) };
        }
      });
      grow(r, 20);
      r += 1;
    }
    return r + 1;
  };
  for (let i = 0; i < doc.sections.length; i += 1) {
    const next = doc.sections[i + 1];
    if (doc.sections[i].half && next?.half) {
      at = Math.max(section(doc.sections[i], 1, 47, at), section(next, 50, 47, at));
      i += 1;
    } else at = section(doc.sections[i], 1, GRID, at);
  }
  put(at, 1, GRID, [{ text: doc.footer }], { size: 9, color: th.soft });

  for (const s of doc.sections) {
    const keep = s.columns.map((_, i) => i).filter((i) => !s.rows.length || !s.rows.every((r) => isTrack(r.cells[i])));
    if (!s.rows.length) continue;
    const t = wb.addWorksheet(sheetName(s.title || "Table", used), { views: [{ state: "frozen", ySplit: 1 }] });
    t.columns = keep.map((i) => ({ header: s.columns[i].header, width: Math.min(60, Math.max(12, s.columns[i].header.length + 2, ...s.rows.map((r) => Math.max(0, ...plain(r.cells[i]).split("\n").map((x) => x.length)) + 2))) }));
    for (const r of s.rows) t.addRow(keep.map((i) => asValue(plain(r.cells[i]))));
    t.getRow(1).font = { bold: true };
    t.getRow(1).fill = fill(th.head);
    t.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: keep.length } };
    t.eachRow((r) => (r.alignment = { vertical: "top", wrapText: true }));
  }
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
/** Whole numbers stay numbers, so they can be added up. */
const asValue = (v: string): string | number => (/^\d{1,9}$/.test(v) ? Number(v) : v);

export async function downloadDoc(doc: ExportDoc, kind: ExportKind): Promise<void> {
  if (kind === "pdf") return toPdf(doc);
  if (kind === "pptx") return toPptx(doc);
  save(await buildXlsx(doc, await loadLogo()), XLSX, `${doc.fileName}.xlsx`);
}
