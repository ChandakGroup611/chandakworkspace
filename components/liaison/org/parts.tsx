"use client";

import React, { useState } from "react";
import type { OrgPerson, OrgTree } from "@/lib/liaison/org-rules";
import { cn } from "@/lib/utils";
import { AppBadge } from "@/components/ui/AppBadge";
import s from "./org.module.css";

export type Tree = OrgTree<OrgPerson>;

export const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
export const NO_DESCRIPTION = "No description yet";

export const NO_TITLE = "No designation";

export const teamText = (p: OrgPerson, tree: Tree) => (tree.teamSize(p.id) ? `Team of ${tree.teamSize(p.id)}` : "No team");

export interface Work {
  milestones: number;
  stages: number;
  late: number;
}

/** Open work of a person and everyone below them. Each milestone and stage has one owner, so none is counted twice. */
export function teamWork(p: OrgPerson, tree: Tree): Work {
  return [p, ...tree.teamIds(p.id).map((id) => tree.byId.get(id)!)].reduce(
    (sum, x) => ({ milestones: sum.milestones + (x.milestones || 0), stages: sum.stages + (x.stages || 0), late: sum.late + (x.late || 0) }),
    { milestones: 0, stages: 0, late: 0 }
  );
}

/** Null means the viewer may not see this person's work. */
export const seesWork = (p: OrgPerson) => p.milestones !== null;

export function workText(w: { milestones: number | null; stages: number | null }): string {
  return [w.milestones && plural(w.milestones, "milestone"), w.stages && plural(w.stages, "stage")].filter(Boolean).join(", ") || "No open work";
}

/** The same colour for a person everywhere, from their id, so a new name does not change it. */
function colourOf(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return `var(--p${h % 8})`;
}

export function PersonAvatar({ person, size }: { person: OrgPerson; size: number }) {
  const [broken, setBroken] = useState(false);
  const initials = person.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
  return (
    <span
      aria-hidden
      className={cn("inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold", s.avatar)}
      style={{ "--person": colourOf(person.id), width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.36)) } as React.CSSProperties}
    >
      {person.photo && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element -- photos come from several hosts and are tiny here
        <img src={person.photo} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => setBroken(true)} />
      ) : (
        initials || "?"
      )}
    </span>
  );
}

export function YouTag() {
  return <span className="ml-1.5 inline-block rounded-full bg-accent-soft px-2 align-[1px] text-[11px] font-semibold leading-[18px] text-accent-soft-text">You</span>;
}

export function LateBadge({ count }: { count: number | null }) {
  return count ? <AppBadge variant="danger">{count} late</AppBadge> : null;
}

/** A person as a small button, for lists of people. */
export function PersonChip({ person, onSelect, note }: { person: OrgPerson; onSelect: (id: string) => void; note?: string }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(person.id)}
      className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-full border border-border bg-surface py-1 pl-1.5 pr-3 text-left text-[13px] text-foreground hover:border-primary focus-visible:outline-2 focus-visible:outline-ring"
    >
      <PersonAvatar person={person} size={28} />
      <span className="min-w-0 truncate">{person.name}</span>
      {note && <span className="shrink-0 text-[12px] text-muted">{note}</span>}
    </button>
  );
}
