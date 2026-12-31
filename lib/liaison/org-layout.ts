/**
 * Where each card goes on the Org structure charts. Plain numbers, so cards can never overlap and
 * the result can be checked without a screen.
 */

export type CardMode = "what" | "work" | "names";

export interface PlacedCard {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: "top" | "report" | "mini";
}

export interface Wire {
  /** The person this line leads to. */
  to: string;
  d: string;
}

export interface ChartLayout {
  cards: PlacedCard[];
  wires: Wire[];
  width: number;
  height: number;
}

type Point = [number, number];

/** A line through these points with rounded corners. */
function wire(p: Point[], radius = 12): string {
  let d = `M${p[0]}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
    const before = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const after = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const r = Math.min(radius, before / 2, after / 2);
    if (r < 0.5) {
      d += `L${b}`;
      continue;
    }
    d += `L${b[0] + ((a[0] - b[0]) * r) / before},${b[1] + ((a[1] - b[1]) * r) / before}`;
    d += `Q${b} ${b[0] + ((c[0] - b[0]) * r) / after},${b[1] + ((c[1] - b[1]) * r) / after}`;
  }
  return `${d}L${p[p.length - 1]}`;
}

const TEAM = { card: 244, gap: 20, top: 310, pad: 18, rowGap: 62 };
/** Always three cards wide, however many people there are. */
export const TEAM_WIDTH = 3 * TEAM.card + 2 * TEAM.gap + 2 * TEAM.pad;

/** Team by team: one person, and their direct reports below in rows of three. */
export function teamLayout(topId: string, reportIds: string[], mode: CardMode): ChartLayout {
  const { card, gap, top, pad, rowGap } = TEAM;
  const inner = TEAM_WIDTH - 2 * pad;
  const h = mode === "names" ? 92 : 176;
  const cx = TEAM_WIDTH / 2;
  // Room above for the "You" tag
  const topY = pad + 8;
  const below = topY + h;
  const firstRow = below + rowGap + 8;
  const cards: PlacedCard[] = [{ id: topId, x: cx - top / 2, y: topY, w: top, h, kind: "top" }];
  const wires: Wire[] = [];
  const perRow = Math.min(3, reportIds.length);
  const left = pad + (inner - (perRow * card + (perRow - 1) * gap)) / 2;
  // Lines to the lower rows run down the space between the first two columns
  const gutter = pad + card + gap / 2;
  reportIds.forEach((id, i) => {
    const row = Math.floor(i / 3);
    const x = left + (i % 3) * (card + gap);
    const y = firstRow + row * (h + rowGap);
    const mid = x + card / 2;
    const bus = y - 29;
    cards.push({ id, x, y, w: card, h, kind: "report" });
    const straight = Math.abs(mid - cx) < 1;
    const points: Point[] = row
      ? [[cx, below], [cx, firstRow - 29], [gutter, firstRow - 29], [gutter, bus], [mid, bus], [mid, y]]
      : straight
        ? [[cx, below], [mid, y]]
        : [[cx, below], [cx, bus], [mid, bus], [mid, y]];
    wires.push({ to: id, d: wire(points) });
  });
  const rows = Math.ceil(reportIds.length / 3);
  return { cards, wires, width: TEAM_WIDTH, height: rows ? firstRow + rows * (h + rowGap) - rowGap + pad + 18 : below + 90 };
}

/** The space the chart has on the page. */
export interface Room {
  w: number;
  h: number;
}

/** One direct report with everyone open below them, placed from 0,0. */
interface Block {
  cards: PlacedCard[];
  lines: { to: string; points: Point[] }[];
  w: number;
  h: number;
}

/**
 * Whole structure: everyone at the top side by side. Under each, their direct reports with each
 * one's team stacked below, stepping in slightly. When the row would be much wider than the page,
 * short teams share a column, so that the whole chart fits the space as large as it can.
 */
export function wholeLayout(topIds: string[], reports: (id: string) => { id: string }[], isOpen: (id: string) => boolean, mode: CardMode, room?: Room): ChartLayout {
  const small = mode === "names";
  const card = 236;
  const indent = 22;
  const gap = 26;
  const rowGap = 12;
  const pad = 30;
  const h = small ? 66 : 138;
  const topW = 280;
  const topH = small ? 72 : 150;
  const drop = 56;
  const treeGap = 60;

  const blockOf = (headId: string): Block => {
    const b: Block = { cards: [], lines: [], w: 0, h: 0 };
    let y = 0;
    const place = (id: string, depth: number, parent: PlacedCard | null) => {
      const c: PlacedCard = { id, x: depth * indent, y, w: card, h, kind: "mini" };
      b.cards.push(c);
      b.w = Math.max(b.w, c.x + card);
      b.h = y + h;
      y += h + rowGap;
      if (parent) {
        const down = parent.x + indent / 2;
        b.lines.push({ to: id, points: [[down, parent.y + h], [down, c.y + h / 2], [c.x, c.y + h / 2]] });
      }
      if (isOpen(id)) for (const r of reports(id)) place(r.id, depth + 1, c);
    };
    place(headId, 0, null);
    return b;
  };

  const trees = topIds.map((id) => ({ id, blocks: reports(id).map((r) => blockOf(r.id)) }));
  /** Fills each column up to this height, in order. */
  const pack = (blocks: Block[], limit: number) => {
    const columns: { blocks: Block[]; w: number; h: number }[] = [];
    for (const b of blocks) {
      const last = columns[columns.length - 1];
      if (last && last.h + rowGap + b.h <= limit) {
        last.blocks.push(b);
        last.w = Math.max(last.w, b.w);
        last.h += rowGap + b.h;
      } else columns.push({ blocks: [b], w: b.w, h: b.h });
    }
    const used = columns.reduce((sum, c) => sum + c.w + gap, 0) - (columns.length ? gap : 0);
    return { columns, used, w: Math.max(used, topW), h: topH + (columns.length ? drop + Math.max(...columns.map((c) => c.h)) : 0) };
  };
  const arrange = (limit: number) => {
    const packed = trees.map((t) => pack(t.blocks, limit));
    return { packed, w: packed.reduce((sum, p) => sum + p.w + treeGap, 0) - treeGap + 2 * pad, h: Math.max(...packed.map((p) => p.h)) + 2 * pad };
  };
  const scaleOf = (a: { w: number; h: number }) => (room && room.w && room.h ? Math.min(1, room.w / a.w, room.h / a.h) : 1);
  // One column per direct report, unless sharing columns makes the cards clearly larger
  let best = arrange(0);
  let bestScale = scaleOf(best);
  const tallest = Math.max(0, ...trees.map((t) => t.blocks.reduce((sum, b) => sum + b.h + rowGap, 0)));
  for (let limit = 2 * h + rowGap; bestScale < 1 && limit <= tallest; limit += h + rowGap) {
    const next = arrange(limit);
    const scale = scaleOf(next);
    if (scale > bestScale * 1.04) [best, bestScale] = [next, scale];
  }

  const cards: PlacedCard[] = [];
  const wires: Wire[] = [];
  let left = pad;
  best.packed.forEach((p, i) => {
    const cx = left + p.w / 2;
    const under = pad + topH;
    const bus = under + drop / 2;
    cards.push({ id: trees[i].id, x: cx - topW / 2, y: pad, w: topW, h: topH, kind: "top" });
    let x = left + (p.w - p.used) / 2;
    for (const column of p.columns) {
      let y = under + drop;
      column.blocks.forEach((b, row) => {
        const head = b.cards[0];
        const mid = x + card / 2;
        for (const c of b.cards) cards.push({ ...c, x: c.x + x, y: c.y + y });
        for (const l of b.lines) wires.push({ to: l.to, d: wire(l.points.map(([a, c]) => [a + x, c + y])) });
        // The first in a column hangs from above; the ones below are reached along the column's left side
        const side = x - gap / 2;
        const points: Point[] = row
          ? [[cx, under], [cx, bus], [side, bus], [side, y + h / 2], [x, y + h / 2]]
          : Math.abs(mid - cx) < 1
            ? [[cx, under], [mid, y]]
            : [[cx, under], [cx, bus], [mid, bus], [mid, y]];
        wires.push({ to: head.id, d: wire(points) });
        y += b.h + rowGap;
      });
      x += column.w + gap;
    }
    left += p.w + treeGap;
  });
  return { cards, wires, width: best.w, height: best.h };
}
