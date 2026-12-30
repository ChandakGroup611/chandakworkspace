"use client";

import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import type { OrgPerson } from "@/lib/liaison/org-rules";
import type { CardMode, ChartLayout, PlacedCard, Room } from "@/lib/liaison/org-layout";
import { cn } from "@/lib/utils";
import { LateBadge, NO_DESCRIPTION, NO_TITLE, PersonAvatar, YouTag, seesWork, teamText, teamWork, workText, type Tree } from "./parts";
import s from "./org.module.css";

interface ChartProps {
  /** Places the cards for the space there is. */
  layoutFor: (room: Room) => ChartLayout;
  /** Keeps to the height of the screen, and fits the chart to that too. */
  onePage?: boolean;
  tree: Tree;
  meId: string;
  selectedId: string;
  mode: CardMode;
  /** null fits the chart to the space. */
  zoom: number | null;
  onScale: (scale: number) => void;
  onSelect: (id: string) => void;
  /** Team by team: opens a person's team one level down. */
  onOpenTeam?: (id: string) => void;
  /** Whole structure: shows or hides the team under a card. */
  onToggle?: (id: string) => void;
  isOpen?: (id: string) => boolean;
  describes: (p: OrgPerson) => boolean;
}

export function OrgChart({ layoutFor, onePage, tree, meId, selectedId, mode, zoom, onScale, onSelect, onOpenTeam, onToggle, isOpen, describes }: ChartProps) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<Room>({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // The outer size, so that a scroll bar coming or going never changes the fit
    const measure = () => {
      const w = el.offsetWidth - 2;
      const h = el.offsetHeight - 2;
      setRoom((was) => (was.w === w && was.h === h ? was : { w, h }));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // Without a page height the chart is as tall as it needs, so its height must not feed back into the layout
  const width = room.w;
  const height = onePage ? room.h : 0;
  const layout = useMemo(() => layoutFor({ w: width, h: height }), [layoutFor, width, height]);
  const fit = width ? Math.min(1, width / layout.width, onePage && height ? height / layout.height : 1) : 1;
  const scale = zoom ?? fit;
  useLayoutEffect(() => {
    if (width) onScale(scale);
  }, [scale, width, onScale]);

  /** Arrow keys walk the structure: up to the manager, down to the team, sideways between colleagues. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    const id = (e.target as HTMLElement).dataset.person;
    const person = id ? tree.byId.get(id) : undefined;
    if (!person || !e.key.startsWith("Arrow")) return;
    e.preventDefault();
    const row = person.managerId ? tree.reports(person.managerId) : [person];
    const at = row.indexOf(person);
    const next = { ArrowUp: person.managerId, ArrowDown: tree.reports(person.id)[0]?.id, ArrowLeft: row[at - 1]?.id, ArrowRight: row[at + 1]?.id }[e.key];
    if (next) box.current?.querySelector<HTMLElement>(`[data-person="${next}"]`)?.focus();
  };

  // The chosen line is drawn last, so it lies over the others
  const wires = useMemo(() => [...layout.wires].sort((a, b) => Number(a.to === selectedId) - Number(b.to === selectedId)), [layout, selectedId]);

  return (
    <div ref={box} data-org-chart className={cn("overflow-auto rounded-[14px] border border-border", onePage && s.onePage, zoom === null && onePage && "!overflow-hidden", s.canvas)} onKeyDown={onKeyDown}>
      <div style={{ width: layout.width * scale, height: layout.height * scale, margin: "auto", visibility: width ? undefined : "hidden" }} className="shrink-0">
        <div className="relative origin-top-left" style={{ width: layout.width, height: layout.height, transform: `scale(${scale})` }}>
          <svg aria-hidden width={layout.width} height={layout.height} className="pointer-events-none absolute inset-0">
            {wires.map((w) => (
              <path key={w.to} d={w.d} className={cn(s.wire, w.to === selectedId && s.wireOn)} />
            ))}
          </svg>
          {layout.cards.map((c) => {
            const person = tree.byId.get(c.id);
            return person ? (
              <Card
                key={c.id}
                place={c}
                person={person}
                tree={tree}
                mode={mode}
                small={c.kind === "mini"}
                compact={Boolean(onToggle) && mode === "names"}
                isMe={c.id === meId}
                selected={c.id === selectedId}
                onSelect={onSelect}
                onOpenTeam={c.kind === "report" && tree.reports(c.id).length ? onOpenTeam : undefined}
                onToggle={c.kind === "mini" && tree.reports(c.id).length ? onToggle : undefined}
                open={isOpen?.(c.id) ?? false}
                describes={describes(person)}
              />
            ) : null;
          })}
        </div>
      </div>
    </div>
  );
}

function Card({
  place,
  person,
  tree,
  mode,
  small,
  compact,
  isMe,
  selected,
  open,
  describes,
  onSelect,
  onOpenTeam,
  onToggle,
}: {
  place: PlacedCard;
  person: OrgPerson;
  tree: Tree;
  mode: CardMode;
  small: boolean;
  /** Name and designation only, without the line for the team. */
  compact: boolean;
  isMe: boolean;
  selected: boolean;
  open: boolean;
  /** Their description may be shown, so an empty one can be named. */
  describes: boolean;
  onSelect: (id: string) => void;
  onOpenTeam?: (id: string) => void;
  onToggle?: (id: string) => void;
}) {
  const size = tree.teamSize(person.id);
  const sees = seesWork(person);
  // The person at the top of the chart stands for their whole team
  const whole = place.kind === "top" && size > 0;
  const work = whole ? teamWork(person, tree) : person;
  const spoken = sees && mode !== "names" ? `, ${whole ? "whole team: " : ""}${workText(work)}, ${work.late || 0} late` : "";
  return (
    <div
      className={cn(s.card, small && s.mini, compact && "justify-center", place.kind === "top" && !person.managerId && size > 0 && s.top, selected && s.selected)}
      style={{ left: place.x, top: place.y, width: place.w, height: place.h }}
    >
      <button type="button" data-person={person.id} className={s.hit} aria-pressed={selected} aria-label={`${person.name}${isMe ? " (you)" : ""}, ${person.title || NO_TITLE}, ${teamText(person, tree)}${spoken}`} onClick={() => onSelect(person.id)} />
      {isMe && !small && <span aria-hidden className={s.you}>You</span>}
      <div className="flex min-w-0 items-center gap-2.5">
        <PersonAvatar person={person} size={small ? 30 : 42} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center">
            <span title={person.name} className={cn("font-semibold text-heading", small ? "line-clamp-2 text-[13px] leading-4 [overflow-wrap:anywhere]" : "truncate text-[14.5px]", s.name)}>{person.name}</span>
            {isMe && small && <span className="shrink-0"><YouTag /></span>}
          </span>
          <span title={person.title || undefined} className={cn("block truncate text-muted", small ? "text-[12px] leading-4" : "text-[13px]", s.quiet)}>{person.title || NO_TITLE}</span>
          {place.kind === "report" && size > 0 && <span className={cn("block truncate text-[12.5px] text-muted", s.quiet)}>Team of {size}</span>}
        </span>
        {onToggle && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={`${open ? "Close" : "Open"} ${person.name}'s team`}
            onClick={() => onToggle(person.id)}
            className="relative z-[1] inline-flex h-8 min-w-9 shrink-0 items-center justify-center gap-0.5 rounded-md bg-surface-hover px-1.5 text-[12px] font-semibold tabular-nums text-subtle hover:bg-accent-soft hover:text-accent-soft-text focus-visible:outline-2 focus-visible:outline-ring"
          >
            {open ? <Minus className="h-3 w-3" aria-hidden /> : <Plus className="h-3 w-3" aria-hidden />}
            {size}
          </button>
        )}
      </div>
      {mode === "what" && <p className={cn("line-clamp-2 text-[13.5px] leading-[1.4] text-subtle [overflow-wrap:anywhere]", s.quiet)}>{person.description || (describes ? NO_DESCRIPTION : "")}</p>}
      {mode === "work" && (
        <p className={cn("text-[13px] leading-[1.4] text-subtle", s.quiet)}>
          <span className="block truncate">{person.current?.name || (sees ? "Nothing open now" : "—")}</span>
          {person.current && <span className="block truncate text-[12px]">{person.current.milestone}</span>}
        </p>
      )}
      {!compact && (whole || (sees && mode !== "names")) && (
        <div className={cn("mt-auto flex min-h-6 items-center justify-between gap-2 text-[13px] text-muted", small && "text-[12px]", s.quiet)}>
          <span className="min-w-0 truncate">{[whole && (size === 1 ? "1 person" : `${size} people`), sees && mode !== "names" && workText(work)].filter(Boolean).join(", ")}</span>
          {sees && mode !== "names" && <LateBadge count={work.late} />}
        </div>
      )}
      {onOpenTeam && (
        <button type="button" aria-label={`Open ${person.name}'s team`} onClick={() => onOpenTeam(person.id)} className={s.openTeam}>
          Open team
        </button>
      )}
    </div>
  );
}
