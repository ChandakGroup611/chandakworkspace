import React from "react";
import { cellLines, type ExportCell, type ExportDoc, type ExportText } from "@/lib/liaison/export/doc";

const SKIN = {
  app: {
    cards: "grid grid-cols-2 gap-3 lg:grid-cols-4",
    card: "rounded-xl border border-border bg-surface p-3.5 shadow-xs",
    label: "text-[12.5px] font-medium text-subtle",
    value: "mt-1 text-[26px] font-bold leading-tight tabular-nums",
    detail: "mt-0.5 text-[12px] text-muted",
    section: "overflow-hidden rounded-xl border border-border bg-surface shadow-xs",
    head: "border-b border-border bg-sunken/30 px-4 py-2.5",
    title: "text-[14.5px] font-semibold text-heading",
    note: "text-[12px] text-muted",
    empty: "p-4 text-[13px] text-muted",
    table: "hidden w-full border-collapse text-left text-[13px] lg:table",
    th: "border-b border-border bg-sunken/50 px-4 py-2 text-[12px] font-bold text-foreground",
    td: "border-b border-border px-4 py-2.5 align-top text-foreground",
    list: "divide-y divide-border lg:hidden",
    item: "space-y-1 p-3.5 text-[13px] text-foreground",
    term: "text-muted",
    soft: "text-muted",
    late: "text-danger-text",
  },
  mail: {
    cards: "mt-kpi-grid",
    card: "mt-dv-card",
    label: "mt-kpi-label",
    value: "mt-kpi-num",
    detail: "mt-dv-detail",
    section: "mt-table-card",
    head: "mt-dv-head",
    title: "mt-dv-title",
    note: "mt-dv-note",
    empty: "mt-dv-empty",
    table: "mt-table mt-dv-table",
    th: "",
    td: "",
    list: "mt-dv-list",
    item: "mt-dv-item",
    term: "mt-dv-soft",
    soft: "mt-dv-soft",
    late: "mt-dv-late",
  },
};

/** An export document on the screen: the same cards and tables its files hold. On a phone each row is a block. */
export function DocView({ doc, skin }: { doc: ExportDoc; skin: "app" | "mail" }) {
  const c = SKIN[skin];
  const look = (l: ExportText) => ({
    className: l.color === doc.theme.late ? c.late : l.color === doc.theme.soft ? c.soft : undefined,
    style: {
      // A status keeps its master colour, pulled towards the text colour so it reads on light and dark.
      ...(l.color && l.color !== doc.theme.late && l.color !== doc.theme.soft ? { color: `color-mix(in srgb, ${l.color} 75%, currentColor)` } : {}),
      ...(l.bold ? { fontWeight: 600 } : {}),
      ...(l.small ? { fontSize: 12 } : {}),
      ...(l.strike ? { textDecoration: "line-through" } : {}),
      overflowWrap: "anywhere" as const,
      whiteSpace: "pre-line" as const,
    },
  });
  const cell = (v: ExportCell) => cellLines(v).map((l, i) => <div key={i} {...look(l)}>{l.text}</div>);
  return (
    <div className={skin === "app" ? "space-y-4" : "mt-dv"}>
      <div className={c.cards}>
        {doc.cards.map((k) => (
          <div key={k.label} className={c.card}>
            <div className={c.label}>{k.label}</div>
            <div className={`${c.value} ${k.late ? c.late : skin === "app" ? "text-heading" : ""}`}>{k.value}</div>
            {k.detail && <div className={c.detail}>{k.detail}</div>}
          </div>
        ))}
      </div>
      {doc.sections.map((s, n) => {
        // On a phone the name line leads the block, and the other cells follow with their headers.
        const lead = Math.max(0, s.columns.findIndex((x) => x.header === "Milestone / Stage"));
        return (
          <section key={n} className={c.section} aria-label={s.title}>
            <div className={c.head}>
              <h2 className={c.title}>{s.title}{s.rows.length > 0 && <span className={c.note} style={{ fontWeight: 400 }}> {s.rows.length}</span>}</h2>
              {s.note && <p className={c.note} style={{ margin: 0 }}>{s.note}</p>}
            </div>
            {s.rows.length === 0 ? (
              <p className={c.empty}>{s.empty}</p>
            ) : (
              <>
                <table className={c.table} style={{ tableLayout: "fixed" }}>
                  <thead>
                    <tr>{s.columns.map((x) => <th key={x.header} className={c.th} style={{ width: `${(x.width / s.columns.reduce((a, b) => a + b.width, 0)) * 100}%` }}>{x.header}</th>)}</tr>
                  </thead>
                  <tbody>
                    {s.rows.map((r, i) => <tr key={i}>{r.cells.map((v, k) => <td key={k} className={c.td}>{cell(v)}</td>)}</tr>)}
                  </tbody>
                </table>
                <ul className={c.list}>
                  {s.rows.map((r, i) => (
                    <li key={i} className={c.item}>
                      <div>{cell(r.cells[lead])}</div>
                      {r.cells.map((v, k) => k !== lead && (
                        <div key={k} style={{ display: "flex", gap: 10 }}>
                          <span className={c.term} style={{ width: 104, flexShrink: 0 }}>{s.columns[k].header}</span>
                          <div style={{ minWidth: 0 }}>{cell(v)}</div>
                        </div>
                      ))}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
