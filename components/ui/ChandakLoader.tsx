"use client";

/**
 * Chandak loader (owner decision 7 Dec 2026, boards 23-25).
 * Five styles built from the Chandak stepped pyramid:
 *   A build the pyramid · B skyline wave · C turning pyramid · D module orbit · E logo stripes
 * Medium and larger loaders take the next style from a shuffled queue, so the app shows
 * all five in turn (no repeats until every style has had its go). Small loaders (xs, sm)
 * always use E, the only one that stays clear at that size. Colours always come from the
 * active theme's accent (styles in app/styles/loader.css). Same props as before.
 */
import React, { useEffect, useState } from "react";

export interface ChandakLoaderProps {
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  title?: string;
  subtitle?: string;
  fullscreen?: boolean;
  className?: string;
}

type Style = "A" | "B" | "C" | "D" | "E";
const ROTATING: Style[] = ["A", "B", "C", "D", "E"];
const PX = { xs: 16, sm: 26, md: 56, lg: 84, xl: 110 } as const;

// Loaders that appear together (e.g. a page and its panel) share one style.
let lastPick: { style: Style; at: number } | null = null;
let memoryQueue: Style[] = [];

function shuffled(last?: string | null): Style[] {
  const q = [...ROTATING];
  for (let i = q.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [q[i], q[j]] = [q[j], q[i]];
  }
  if (q[0] === last) q.push(q.shift() as Style);
  return q;
}

function nextStyle(): Style {
  const now = Date.now();
  if (lastPick && now - lastPick.at < 1200) return lastPick.style;
  let style: Style;
  try {
    const raw = sessionStorage.getItem("cw_loader_queue");
    let q: Style[] = raw ? (JSON.parse(raw) as Style[]).filter((s) => ROTATING.includes(s)) : [];
    if (!q.length) q = shuffled(sessionStorage.getItem("cw_loader_last"));
    style = q.shift() as Style;
    sessionStorage.setItem("cw_loader_queue", JSON.stringify(q));
    sessionStorage.setItem("cw_loader_last", style);
  } catch {
    if (!memoryQueue.length) memoryQueue = shuffled(lastPick?.style);
    style = memoryQueue.shift() as Style;
  }
  lastPick = { style, at: now };
  return style;
}

/** A shade of the theme accent: paler at the base (i = 0), full accent at the tip. */
const shade = (i: number, n: number) => `color-mix(in srgb, var(--a) ${38 + Math.round((62 * i) / Math.max(1, n - 1))}%, var(--s))`;

function Box({ sz, t, z, c, style, className = "cwl-b" }: { sz: number; t: number; z: number; c: string; style?: React.CSSProperties; className?: string }) {
  return (
    <div className={className} style={{ "--sz": `${sz}px`, "--t": `${t}px`, "--z": `${z}px`, "--c": c, ...style } as React.CSSProperties}>
      <div className="cwl-fs" />
      <div className="cwl-fe" />
      <div className="cwl-tp" />
    </div>
  );
}

function Drawing({ style, px }: { style: Style; px: number }) {
  const w = Math.round(px * 1.7);
  const h = Math.round(px * 1.55);
  const t = Math.max(3, Math.round(px * 0.1));

  if (style === "E") {
    const rows = 7;
    const bar = Math.max(2, Math.round(px * 0.07));
    return (
      <div className="cwl-E" style={{ width: Math.round(px * 1.15), height: Math.round(px * 0.95) }}>
        <div className="cwl-stripes" style={{ gap: Math.max(1, Math.round(px * 0.05)) }}>
          {Array.from({ length: rows }, (_, i) => (
            <span key={i} style={{ width: Math.round(px * (0.2 + i * 0.14)), height: bar, animationDelay: `${i * 0.12}s`, background: shade(rows - 1 - i, rows) }} />
          ))}
        </div>
      </div>
    );
  }

  if (style === "B") {
    const sz = Math.round(px * 0.3);
    const g = Math.round(px * 0.37);
    return (
      <div style={{ position: "relative", width: w, height: h }}>
        <div className="cwl-iso" style={{ bottom: Math.round(px * 0.6) }}>
          {Array.from({ length: 7 }, (_, i) => {
            let x = ((i % 3) - 1) * g;
            let y = (Math.floor(i / 3) - 1) * g;
            if (i === 6) [x, y] = [g, -g];
            return (
              <div
                key={i}
                className="cwl-w"
                style={{ "--sz": `${sz}px`, left: x - sz / 2, top: y - sz / 2, "--c": shade(i, 7), "--lo": `${Math.round(px * 0.14)}px`, "--hi": `${Math.round(px * 0.62)}px`, animationDelay: `${-i * 0.18}s` } as React.CSSProperties}
              >
                <div className="cwl-fs" />
                <div className="cwl-fe" />
                <div className="cwl-tp" />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (style === "D") {
    const c = Math.round(px * 0.16);
    const r = px * 0.68;
    return (
      <div style={{ position: "relative", width: w, height: h }}>
        <div className="cwl-iso" style={{ bottom: Math.round(px * 0.72) }}>
          {Array.from({ length: 4 }, (_, i) => (
            <Box key={i} sz={Math.round(px * 0.56 * (1 - i * 0.2))} t={Math.max(3, Math.round(px * 0.08))} z={i * Math.round(px * 0.1)} c={shade(i + 2, 6)} />
          ))}
          <div className="cwl-orbit">
            {Array.from({ length: 7 }, (_, i) => {
              const a = (2 * Math.PI * i) / 7;
              return (
                <div key={i} className="cwl-oc" style={{ left: Math.round(r * Math.cos(a)), top: Math.round(r * Math.sin(a)) }}>
                  <Box sz={c} t={c} z={0} c={shade(i, 7)} style={{ animationDelay: `${-i * 0.25}s`, "--bob": `${Math.round(px * 0.2)}px` } as React.CSSProperties} />
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // A and C: the stepped pyramid
  const step = Math.round(px * (style === "A" ? 0.135 : 0.115));
  return (
    <div style={{ position: "relative", width: w, height: h }}>
      <div className="cwl-iso" style={{ bottom: Math.round(px * (style === "A" ? 0.45 : 0.5)) }}>
        {style === "A" && <div className="cwl-glow" style={{ "--sz": `${Math.round(px * 1.25)}px` } as React.CSSProperties} />}
        {Array.from({ length: 7 }, (_, i) => (
          <Box
            key={i}
            sz={Math.round(px * (1 - i * 0.13))}
            t={style === "A" ? t : Math.max(3, Math.round(px * 0.09))}
            z={i * step}
            c={shade(i, 7)}
            style={style === "A" ? ({ "--k": `cwl-a${i}`, "--fall": `${Math.round(px * 0.8)}px` } as React.CSSProperties) : undefined}
          />
        ))}
      </div>
    </div>
  );
}

export default function ChandakLoader({ size = "md", title, subtitle, fullscreen = false, className = "" }: ChandakLoaderProps) {
  const px = PX[size] ?? PX.md;
  const small = size === "xs" || size === "sm";
  const [style, setStyle] = useState<Style | null>(small ? "E" : null);

  useEffect(() => {
    if (!small) setStyle(nextStyle());
  }, [small]);

  const box = style === "E" || small ? { width: Math.round(px * 1.15), height: Math.round(px * 0.95) } : { width: Math.round(px * 1.7), height: Math.round(px * 1.55) };

  const content = (
    <div role="status" aria-live="polite" className={`flex flex-col items-center justify-center gap-3 ${className}`}>
      <div className={`cwl cwl-in ${style ? `cwl-${style}` : ""}`} style={box} aria-hidden>
        {style && <Drawing style={style} px={px} />}
      </div>
      {title || subtitle ? (
        <div className="flex flex-col items-center space-y-1 text-center">
          {title && <h3 className="text-base font-semibold tracking-tight text-foreground md:text-lg">{title}</h3>}
          {subtitle && <p className="font-sans text-xs font-normal text-muted md:text-sm">{subtitle}</p>}
        </div>
      ) : (
        <span className="sr-only">Loading</span>
      )}
    </div>
  );

  if (fullscreen) {
    return (
      <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--overlay)]">
        <div className="rounded-xl border border-border bg-surface p-6 shadow-xl">{content}</div>
      </div>
    );
  }

  return content;
}
export { ChandakLoader };
