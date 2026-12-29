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
  const h = mode === "names" ? 92 : 168;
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

/** Whole structure: direct reports in a row, and each one's team stacked below, stepping in slightly. */
export function wholeLayout(topId: string, reports: (id: string) => { id: string }[], isOpen: (id: string) => boolean, mode: CardMode): ChartLayout {
  const small = mode === "names";
  const card = 200;
  const indent = 22;
  const gap = 26;
  const rowGap = 12;
  const pad = 30;
  const h = small ? 46 : 126;
  const topW = small ? 240 : 270;
  const topH = small ? 54 : 134;
  const firstRow = pad + topH + 56;
  const cards: PlacedCard[] = [];
  const inner: { to: string; points: Point[] }[] = [];
  const heads: PlacedCard[] = [];
  let x = pad;
  let bottom = firstRow;
  for (const head of reports(topId)) {
    let y = firstRow;
    let deepest = 0;
    const place = (id: string, depth: number, parent: PlacedCard | null): PlacedCard => {
      deepest = Math.max(deepest, depth);
      const c: PlacedCard = { id, x: x + depth * indent, y, w: card, h, kind: "mini" };
      cards.push(c);
      y += h + rowGap;
      if (parent) {
        const down = parent.x + indent / 2;
        inner.push({ to: id, points: [[down, parent.y + h], [down, c.y + h / 2], [c.x, c.y + h / 2]] });
      }
      if (isOpen(id)) for (const r of reports(id)) place(r.id, depth + 1, c);
      return c;
    };
    heads.push(place(head.id, 0, null));
    x += card + deepest * indent + gap;
    bottom = Math.max(bottom, y);
  }
  const used = heads.length ? x - gap - pad : 0;
  const width = Math.max(used, 340) + 2 * pad;
  const cx = width / 2;
  // A single column lines up under the top card; several are centred as a block
  const shift = heads.length === 1 ? cx - pad - card / 2 : (width - 2 * pad - used) / 2;
  for (const c of cards) c.x += shift;
  const right = Math.max(width, ...cards.map((c) => c.x + c.w + pad));
  const wires: Wire[] = inner.map((w) => ({ to: w.to, d: wire(w.points.map(([a, b]) => [a + shift, b])) }));
  for (const c of heads) {
    const mid = c.x + card / 2;
    const under = pad + topH;
    wires.push({ to: c.id, d: wire(Math.abs(mid - cx) < 1 ? [[cx, under], [mid, firstRow]] : [[cx, under], [cx, under + 28], [mid, under + 28], [mid, firstRow]]) });
  }
  cards.unshift({ id: topId, x: cx - topW / 2, y: pad, w: topW, h: topH, kind: "top" });
  return { cards, wires, width: right, height: bottom + pad };
}
