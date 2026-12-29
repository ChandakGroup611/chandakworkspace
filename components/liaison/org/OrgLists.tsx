"use client";

import React from "react";
import type { OrgPerson } from "@/lib/liaison/org-rules";
import { cn } from "@/lib/utils";
import { LateBadge, NO_TITLE, PersonAvatar, YouTag, seesWork, teamText, type Tree } from "./parts";

interface ListProps {
  tree: Tree;
  meId: string;
  selectedId: string;
  onSelect: (id: string) => void;
}

/** View 3: everyone in one table. The header stays in place while the rows scroll. */
export function OrgTable({ people, tree, meId, selectedId, onSelect }: ListProps & { people: OrgPerson[] }) {
  const th = "sticky top-0 z-[1] bg-surface-hover px-3 py-2.5 text-[12.5px] font-bold text-heading";
  const num = "px-3 py-2 text-right tabular-nums";
  return (
    <div className="max-h-[70vh] overflow-auto rounded-[14px] border border-border bg-surface" data-org-table>
      <table className="w-full border-collapse text-[13.5px]">
        <thead>
          <tr>
            <th scope="col" className={cn(th, "text-left")}>Person</th>
            <th scope="col" className={cn(th, "text-left")}>Reports to</th>
            <th scope="col" className={cn(th, "text-right")}>Team size</th>
            <th scope="col" className={cn(th, "text-right")}>Open milestones</th>
            <th scope="col" className={cn(th, "text-right")}>Open stages</th>
            <th scope="col" className={cn(th, "text-right")}>Late</th>
          </tr>
        </thead>
        <tbody>
          {people.map((p) => {
            const manager = p.managerId ? tree.byId.get(p.managerId) : null;
            const work = seesWork(p);
            return (
              <tr key={p.id} className={cn("border-t border-border", p.id === selectedId ? "bg-accent-soft" : "hover:bg-surface-hover")}>
                <td className="px-3 py-1.5">
                  <button type="button" onClick={() => onSelect(p.id)} aria-pressed={p.id === selectedId} className="flex min-h-11 w-full items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-ring">
                    <PersonAvatar person={p} size={34} />
                    <span className="min-w-0">
                      <span className="font-semibold text-heading">{p.name}</span>
                      {p.id === meId && <YouTag />}
                      <span className="block text-[12.5px] text-muted">{p.title || NO_TITLE}</span>
                    </span>
                  </button>
                </td>
                <td className="px-3 py-2">{manager?.name || "—"}</td>
                <td className={num}>{tree.teamSize(p.id)}</td>
                <td className={num}>{work ? p.milestones : "—"}</td>
                <td className={num}>{work ? p.stages : "—"}</td>
                <td className={num}>{work ? p.late ? <LateBadge count={p.late} /> : 0 : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** On a phone: one person and their direct reports, opening team by team. */
export function OrgPhoneList({ topId, tree, meId, selectedId, onSelect, onOpenTeam }: ListProps & { topId: string; onOpenTeam: (id: string) => void }) {
  const top = tree.byId.get(topId);
  if (!top) return null;
  const reports = tree.reports(topId);
  const row = (p: OrgPerson, isTop: boolean) => (
    <li key={p.id} className={cn("flex items-center gap-2 border-b border-border px-3 py-2 last:border-b-0", isTop ? "bg-accent-soft" : "bg-surface")}>
      <button type="button" onClick={() => onSelect(p.id)} aria-pressed={p.id === selectedId} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-ring">
        <PersonAvatar person={p} size={40} />
        <span className="min-w-0">
          <span className="block truncate text-[14.5px] font-semibold text-heading">{p.name}{p.id === meId && <YouTag />}</span>
          <span className="block text-[12.5px] text-muted [overflow-wrap:anywhere]">{p.title || NO_TITLE}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[12.5px] text-muted">{teamText(p, tree)}<LateBadge count={p.late} /></span>
        </span>
      </button>
      {!isTop && tree.reports(p.id).length > 0 && (
        <button type="button" aria-label={`Open ${p.name}'s team`} onClick={() => onOpenTeam(p.id)} className="min-h-11 shrink-0 rounded-md px-2 text-[13px] font-semibold text-accent-soft-text focus-visible:outline-2 focus-visible:outline-ring">
          Open team
        </button>
      )}
    </li>
  );
  return (
    <ul className="overflow-hidden rounded-[14px] border border-border" data-org-phone>
      {row(top, true)}
      {reports.map((p) => row(p, false))}
      {!reports.length && <li className="bg-surface px-4 py-8 text-center text-[13px] text-muted">No one reports to {top.name}.</li>}
    </ul>
  );
}
