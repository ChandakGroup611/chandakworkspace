import React from "react";
import Link from "next/link";
import { fmtDate } from "@/components/hod-meet/bits";
import type { HodReports } from "@/lib/actions/hod-meet";

const box = "rounded-xl border border-border bg-surface p-4 shadow-sm";

export function Kpi({ k, note }: { k: HodReports["kpis"][number]; note?: string }) {
  return (
    <Link href={k.href} className={`${box} block hover:bg-surface-hover`}>
      <span className="block text-[12.5px] text-muted">{k.label}{note ? ` · ${note}` : ""}</span>
      <span className={`mt-1 block text-[26px] font-semibold tabular-nums ${k.id === "overdue" && k.value ? "text-danger-text" : "text-heading"}`}>{k.value.toLocaleString("en-IN")}</span>
    </Link>
  );
}

/** Horizontal bars; percent blocks show "%". */
export function BarBlock({ b, note }: { b: HodReports["blocks"][number]; note?: string }) {
  const pct = b.id === "completion";
  const max = pct ? 100 : Math.max(1, ...b.bars.map((x) => x.value));
  return (
    <section className={box}>
      <h3 className="mb-2 text-[14px] font-semibold">{b.title}{note ? <span className="font-normal text-muted"> · {note}</span> : null}</h3>
      {b.bars.length === 0 || b.bars.every((x) => !x.value) ? (
        <p className="text-[13px] text-muted">Nothing to show.</p>
      ) : (
        <ul className="space-y-1.5">
          {b.bars.map((x) => {
            const label = (
              <span className="flex items-center gap-2 text-[13px]">
                <span className="w-36 shrink-0 truncate" title={x.label}>{x.label}</span>
                <span className="relative h-4 flex-1 overflow-hidden rounded bg-surface-hover">
                  <span className="absolute inset-y-0 left-0 rounded bg-primary/60" style={{ width: `${(x.value / max) * 100}%` }} />
                  {x.parts?.map((p) => <span key={p.label} className="absolute inset-y-0 left-0 rounded bg-danger-text/70" style={{ width: `${(p.value / max) * 100}%` }} title={`${p.label}: ${p.value}`} />)}
                </span>
                <span className="w-16 shrink-0 text-right tabular-nums">
                  {x.value}
                  {pct ? "%" : ""}
                  {x.parts?.some((p) => p.value) ? <span className="text-danger-text"> ({x.parts[0].value})</span> : null}
                </span>
              </span>
            );
            return <li key={x.label}>{x.href ? <Link href={x.href} className="block hover:opacity-80">{label}</Link> : label}</li>;
          })}
        </ul>
      )}
      {b.id === "owner" && <p className="mt-2 text-[12px] text-muted">Red part and the number in brackets are overdue.</p>}
    </section>
  );
}

/** Open tasks per owner and status, shaded by count. */
export function Matrix({ m, note }: { m: HodReports["matrix"]; note?: string }) {
  const max = Math.max(1, ...m.cells.flat());
  return (
    <section className={`${box} overflow-x-auto`}>
      <h3 className="mb-2 text-[14px] font-semibold">Open tasks: status by owner{note ? <span className="font-normal text-muted"> · {note}</span> : null}</h3>
      {m.rows.length === 0 ? (
        <p className="text-[13px] text-muted">Nothing to show.</p>
      ) : (
        <table className="w-full text-[12.5px]">
          <thead className="text-left text-muted">
            <tr><th className="py-1 pr-2 font-medium">Owner</th>{m.cols.map((c) => <th key={c} className="px-1 py-1 text-center font-medium">{c}</th>)}</tr>
          </thead>
          <tbody>
            {m.rows.map((r, i) => (
              <tr key={r}>
                <td className="max-w-[160px] truncate py-0.5 pr-2">{r}</td>
                {m.cells[i].map((n, j) => (
                  <td key={j} className="px-0.5 py-0.5 text-center">
                    <span className="block rounded px-1 py-1 tabular-nums" style={{ backgroundColor: n ? `color-mix(in srgb, var(--color-primary, #7a2e5e) ${Math.round(12 + (n / max) * 50)}%, transparent)` : undefined }}>{n || "·"}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** Tasks added and closed each week (12 weeks). */
export function Weekly({ w, note }: { w: HodReports["weekly"]; note?: string }) {
  const max = Math.max(1, ...w.flatMap((x) => [x.created, x.closed]));
  return (
    <section className={box}>
      <h3 className="mb-2 text-[14px] font-semibold">Added and closed per week{note ? <span className="font-normal text-muted"> · {note}</span> : null}</h3>
      <div className="flex h-36 items-end gap-1.5">
        {w.map((x) => (
          <div key={x.week} className="flex flex-1 flex-col items-center gap-1" title={`Week of ${fmtDate(x.week)}: ${x.created} added, ${x.closed} closed`}>
            <div className="flex h-28 w-full items-end justify-center gap-0.5">
              <span className="w-1/2 rounded-t bg-primary/40" style={{ height: `${(x.created / max) * 100}%` }} />
              <span className="w-1/2 rounded-t bg-success-text/60" style={{ height: `${(x.closed / max) * 100}%` }} />
            </div>
            <span className="text-[10.5px] text-muted">{fmtDate(x.week).slice(0, 6)}</span>
          </div>
        ))}
      </div>
      <p className="mt-2 flex gap-4 text-[12px] text-muted"><span><span className="mr-1 inline-block h-2 w-3 rounded bg-primary/40" />Added</span><span><span className="mr-1 inline-block h-2 w-3 rounded bg-success-text/60" />Closed</span></p>
    </section>
  );
}

/** One dashboard widget from report data. */
export function Widget({ kind, data, note }: { kind: string; data: HodReports; note?: string }) {
  if (kind.startsWith("kpi:")) {
    const k = data.kpis.find((x) => x.id === kind.slice(4));
    return k ? <Kpi k={k} note={note} /> : null;
  }
  if (kind.startsWith("block:")) {
    const b = data.blocks.find((x) => x.id === kind.slice(6));
    return b ? <BarBlock b={b} note={note} /> : null;
  }
  if (kind === "matrix") return <Matrix m={data.matrix} note={note} />;
  if (kind === "weekly") return <Weekly w={data.weekly} note={note} />;
  return null;
}
