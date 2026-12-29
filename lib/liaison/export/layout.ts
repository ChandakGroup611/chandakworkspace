import { cellLines, isTrack, type ExportCell, type ExportDoc, type ExportSection } from "./doc";

/** Things to draw, in points from the top left of a page. PDF and PowerPoint draw the same list. */
export type Shape =
  | { t: "rect"; x: number; y: number; w: number; h: number; fill?: string; line?: string }
  | { t: "line"; x1: number; y1: number; x2: number; y2: number; color: string }
  | { t: "text"; x: number; y: number; w: number; text: string; size: number; bold?: boolean; color: string; align?: "left" | "right" | "center"; strike?: boolean }
  | { t: "logo"; x: number; y: number; w: number; h: number };

export type Measure = (text: string, size: number, bold: boolean) => number;
export interface PageSize {
  w: number;
  h: number;
}

const MARGIN = 28;
const LEAD = 1.28;
const PAD_X = 5;
const PAD_Y = 4.5;
const BODY = 8.5;
const SMALL = 7.5;
const HEADER_H = 20;
const TITLE_H = 24;

/** Splits text into lines that fit; a word longer than the line is cut. Line breaks in the text are kept. */
export function wrapText(text: string, width: number, size: number, bold: boolean, measure: Measure): string[] {
  const out: string[] = [];
  for (const part of String(text).split(/\r?\n/)) {
    let line = "";
    for (const word of part.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (measure(next, size, bold) <= width) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      line = word;
      while (measure(line, size, bold) > width && line.length > 1) {
        let n = line.length - 1;
        while (n > 1 && measure(line.slice(0, n), size, bold) > width) n -= 1;
        out.push(line.slice(0, n));
        line = line.slice(n);
      }
    }
    if (line) out.push(line);
  }
  return out;
}

type Line = { text: string; size: number; bold: boolean; color?: string; strike?: boolean };

export function layoutDoc(doc: ExportDoc, page: PageSize, measure: Measure): Shape[][] {
  const th = doc.theme;
  const pages: Shape[][] = [];
  const bottom = page.h - MARGIN - 12;
  const full = page.w - MARGIN * 2;
  const pageAt = (i: number) => {
    while (pages.length <= i) pages.push([]);
    return pages[i];
  };
  const text = (p: number, x: number, y: number, w: number, l: Line, align?: "left" | "right" | "center") =>
    pageAt(p).push({ t: "text", x, y, w, text: l.text, size: l.size, bold: l.bold, color: l.color || th.ink, align, strike: l.strike });

  // Title block, on the first page only.
  let y = MARGIN;
  pageAt(0).push({ t: "rect", x: 0, y: 0, w: page.w, h: 6, fill: th.accent }, { t: "logo", x: page.w - MARGIN - 116, y: MARGIN - 6, w: 116, h: 40 });
  for (const l of wrapText(doc.title, full - 130, 18, true, measure)) {
    text(0, MARGIN, y, full - 130, { text: l, size: 18, bold: true });
    y += 18 * LEAD;
  }
  for (const line of doc.lines) {
    for (const l of wrapText(line, full - 130, 9, false, measure)) {
      text(0, MARGIN, y, full - 130, { text: l, size: 9, bold: false, color: th.soft });
      y += 9 * LEAD;
    }
  }
  y = Math.max(y, MARGIN + 38) + 8;

  // Cards, four in a row.
  const gap = 10;
  for (let i = 0; i < doc.cards.length; i += 4) {
    const row = doc.cards.slice(i, i + 4);
    const w = (full - gap * 3) / 4;
    const detail = row.map((c) => wrapText(c.detail || "", w - 18, SMALL, false, measure).slice(0, 2));
    const h = 48 + Math.max(1, ...detail.map((d) => d.length)) * SMALL * LEAD;
    row.forEach((c, k) => {
      const x = MARGIN + k * (w + gap);
      pageAt(0).push({ t: "rect", x, y, w, h, fill: "#FFFFFF", line: th.line });
      text(0, x + 9, y + 7, w - 18, { text: c.value, size: 18, bold: true, color: c.late ? th.late : th.ink });
      text(0, x + 9, y + 30, w - 18, { text: wrapText(c.label, w - 18, BODY, true, measure)[0] || "", size: BODY, bold: true });
      detail[k].forEach((d, n) => text(0, x + 9, y + 42 + n * SMALL * LEAD, w - 18, { text: d, size: SMALL, bold: false, color: th.soft }));
    });
    y += h + gap;
  }

  /** Draws a section and returns where it ended. */
  const section = (s: ExportSection, x0: number, width: number, startPage: number, startY: number): { p: number; y: number } => {
    let p = startPage;
    let at = startY;
    const total = s.columns.reduce((n, c) => n + c.width, 0) || 1;
    const cols = s.columns.reduce<{ x: number; w: number }[]>((out, c) => {
      const last = out[out.length - 1];
      return [...out, { x: last ? last.x + last.w : x0, w: (c.width / total) * width }];
    }, []);
    const trackCol = s.ticks || s.today ? s.columns.length - 1 : -1;
    const lines = (cell: ExportCell, w: number, indent: number): Line[] =>
      cellLines(cell).flatMap((l) => {
        const size = l.small ? SMALL : BODY;
        return wrapText(l.text, w - PAD_X * 2 - indent, size, Boolean(l.bold), measure).map((t) => ({ text: t, size, bold: Boolean(l.bold), color: l.color, strike: l.strike }));
      });
    const height = (ls: Line[]) => ls.reduce((n, l) => n + l.size * LEAD, 0);
    const newPage = () => {
      p += 1;
      at = MARGIN;
    };
    const head = (again: boolean) => {
      if (s.title) {
        const t = wrapText(again ? `${s.title} (continued)` : s.title, width, 12, true, measure);
        t.forEach((l) => {
          text(p, x0, at, width, { text: l, size: 12, bold: true });
          at += 12 * LEAD;
        });
        if (s.note && !again) {
          for (const l of wrapText(s.note, width, SMALL, false, measure)) {
            text(p, x0, at, width, { text: l, size: SMALL, bold: false, color: th.soft });
            at += SMALL * LEAD;
          }
        }
        at += 4;
      }
      if (!s.rows.length) return;
      pageAt(p).push({ t: "rect", x: x0, y: at, w: width, h: HEADER_H, fill: th.head, line: th.line });
      s.columns.forEach((c, i) => {
        if (i === trackCol && s.ticks?.length) {
          const inner = cols[i].w - PAD_X * 2;
          for (const k of s.ticks) {
            const tw = measure(k.label, SMALL, true);
            const tx = Math.min(cols[i].x + PAD_X + (inner * k.pct) / 100, cols[i].x + cols[i].w - tw - 2);
            text(p, tx, at + 6, tw + 6, { text: k.label, size: SMALL, bold: true });
          }
          return;
        }
        text(p, cols[i].x + PAD_X, at + 6, cols[i].w - PAD_X * 2, { text: wrapText(c.header, cols[i].w - PAD_X * 2, SMALL, true, measure)[0] || "", size: SMALL, bold: true }, c.align);
      });
      at += HEADER_H;
    };

    // A title never stands alone at the foot of a page.
    if (at + TITLE_H + HEADER_H + 30 > bottom) newPage();
    head(false);
    if (!s.rows.length) {
      text(p, x0, at, width, { text: s.empty, size: BODY, bold: false, color: th.soft });
      return { p, y: at + BODY * LEAD + 14 };
    }
    for (const r of s.rows) {
      const indent = r.indent ? 12 : 0;
      let rest = r.cells.map((c, i) => lines(c, cols[i].w, i === 0 ? indent : 0));
      for (let first = true; first || rest.some((ls) => ls.length); first = false) {
        const need = Math.max(16, ...rest.map(height)) + PAD_Y * 2;
        const fresh = bottom - MARGIN - TITLE_H - HEADER_H - 14;
        if (at + need > bottom && (need <= fresh || at + 60 > bottom)) {
          newPage();
          head(true);
        }
        // A row taller than a page goes on over the next one, so no text is lost.
        const room = bottom - at - PAD_Y * 2;
        const now = rest.map((ls) => {
          let used = 0;
          let n = 0;
          while (n < ls.length && used + ls[n].size * LEAD <= room) used += ls[n++].size * LEAD;
          return ls.slice(0, Math.max(n, ls.length ? 1 : 0));
        });
        rest = rest.map((ls, i) => ls.slice(now[i].length));
        const h = Math.min(Math.max(16, ...now.map(height)) + PAD_Y * 2, Math.max(16, bottom - at));
        pageAt(p).push({ t: "rect", x: x0, y: at, w: width, h, fill: r.shade ? th.shade : "#FFFFFF", line: th.line });
        r.cells.forEach((c, i) => {
          const inner = { x: cols[i].x + PAD_X, w: cols[i].w - PAD_X * 2 };
          if (isTrack(c)) {
            if (!first) return;
            const bh = c.thin ? 4 : 7;
            const by = at + (h - bh) / 2;
            pageAt(p).push({ t: "rect", x: inner.x, y: by, w: inner.w, h: bh, fill: th.track });
            for (const b of c.bars) {
              const from = Math.max(0, Math.min(100, b.from));
              const to = Math.max(from, Math.min(100, b.to));
              pageAt(p).push({ t: "rect", x: inner.x + (inner.w * from) / 100, y: by, w: Math.max(1.5, (inner.w * (to - from)) / 100), h: bh, fill: b.color });
            }
          } else {
            let ty = at + PAD_Y;
            const pad = i === 0 ? indent : 0;
            for (const l of now[i]) {
              text(p, inner.x + pad, ty, inner.w - pad, l, s.columns[i].align);
              ty += l.size * LEAD;
            }
          }
          if (i === trackCol && s.today) {
            const tx = inner.x + (inner.w * s.today.pct) / 100;
            pageAt(p).push({ t: "line", x1: tx, y1: at, x2: tx, y2: at + h, color: th.now });
          }
        });
        at += h;
      }
    }
    return { p, y: at + 18 };
  };

  let p = 0;
  for (let i = 0; i < doc.sections.length; i += 1) {
    const s = doc.sections[i];
    const pair = s.half && doc.sections[i + 1]?.half ? doc.sections[i + 1] : null;
    if (!pair) {
      ({ p, y } = section(s, MARGIN, full, p, y));
      continue;
    }
    const w = (full - 16) / 2;
    // Both start level, so a pair that would break right away moves to the next page together.
    if (y + 110 > bottom) {
      p += 1;
      y = MARGIN;
    }
    const a = section(s, MARGIN, w, p, y);
    const b = section(pair, MARGIN + w + 16, w, p, y);
    ({ p, y } = a.p > b.p || (a.p === b.p && a.y >= b.y) ? a : b);
    i += 1;
  }

  pages.forEach((shapes, i) => {
    const fy = page.h - MARGIN + 2;
    shapes.push(
      { t: "line", x1: MARGIN, y1: fy - 6, x2: page.w - MARGIN, y2: fy - 6, color: th.line },
      { t: "text", x: MARGIN, y: fy, w: full - 90, text: doc.footer, size: SMALL, color: th.soft },
      { t: "text", x: page.w - MARGIN - 80, y: fy, w: 80, text: `Page ${i + 1} of ${pages.length}`, size: SMALL, color: th.soft, align: "right" }
    );
  });
  return pages;
}
