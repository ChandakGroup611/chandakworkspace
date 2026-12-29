"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { escalationLink, type EscalationRow } from "@/lib/liaison/escalation-rules";
import { EscalationThread } from "./EscalationThread";

type View = "mine" | "others" | "closed";

/** Calls for help from the Timeline: the manager replies and resolves here, and the person who asked sees the answer. */
export function EscalationsPanel({ rows }: { rows: EscalationRow[] }) {
  const router = useRouter();
  const open = rows.filter((r) => r.status === "Open");
  const lists: Record<View, EscalationRow[]> = {
    mine: open.filter((r) => r.can_resolve),
    others: open.filter((r) => !r.can_resolve),
    closed: rows.filter((r) => r.status !== "Open"),
  };
  const [picked, setPicked] = useState<View | null>(null);
  const view = picked || (lists.mine.length ? "mine" : lists.others.length ? "others" : "closed");
  if (!rows.length) return null;
  const tabs: { id: View; label: string }[] = [
    { id: "mine", label: "To answer" },
    { id: "others", label: "Raised by me" },
    { id: "closed", label: "Closed in 30 days" },
  ];

  return (
    <section id="escalations" className="scroll-mt-20 rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <h2 className="text-[16px] font-semibold text-heading">Escalations</h2>
        <div role="tablist" aria-label="Escalations to show" className="flex flex-wrap gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={view === t.id}
              onClick={() => setPicked(t.id)}
              className={`min-h-10 rounded-full border px-3 py-1 text-[12.5px] font-medium sm:min-h-9 ${view === t.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-subtle hover:bg-surface-hover"}`}
            >
              {t.label} ({lists[t.id].length})
            </button>
          ))}
        </div>
      </div>
      {lists[view].length === 0 ? (
        <p className="pt-4 text-center text-[13px] text-muted">{view === "mine" ? "Nothing is waiting for your answer." : view === "others" ? "You have no open escalations." : "None closed in the last 30 days."}</p>
      ) : (
        <div className="divide-y divide-border">
          {lists[view].map((r) => (
            <article key={r.id} className="space-y-2 py-4 first:pt-4 last:pb-0">
              <h3 className="text-[14px] font-semibold text-heading">
                <Link href={escalationLink(r.stage_id || r.case_id)} className="hover:text-primary hover:underline">
                  {r.stage_name || r.case_title}
                </Link>
                <span className="block text-[12.5px] font-normal text-muted">
                  {r.stage_name ? `Stage of ${r.case_no} · ${r.case_title}` : `Milestone ${r.case_no}`} · {r.project_name}
                </span>
              </h3>
              <EscalationThread row={r} onDone={() => router.refresh()} />
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
