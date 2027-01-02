"use client";

import React, { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { RotateCcw, Search, Trash2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { EmptyState } from "@/components/ui/feedback/States";
import { confirmAction, promptAction } from "@/components/ui/feedback/confirm";
import { purgeRecycleItems, restoreRecycleItems, type BinItem, type BinOutcome, type BinRow } from "@/lib/actions/liaison";
import { BIN_LABEL, type BinKind } from "@/lib/liaison/constants";
import { fieldClass, fmtDateTime } from "./bits";

const key = (r: { kind: string; id: string }) => `${r.kind}:${r.id}`;

/** Where the restored record lives, so the person can go and check it. */
function hrefFor(r: BinRow): string | null {
  if (r.kind === "cases") return `/liaison/cases/${r.id}`;
  if (r.case_id) return `/liaison/cases/${r.case_id}`;
  if (r.kind === "tasks") return "/liaison/daily-tracker";
  if (r.kind === "templates") return "/liaison/pre-defined-templates";
  return "/liaison/masters";
}

export function RecycleBinClient({ rows, canPurge }: { rows: BinRow[]; canPurge: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<BinKind | "all">("all");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const counts = useMemo(() => {
    const m = new Map<BinKind, number>();
    for (const r of rows) m.set(r.kind, (m.get(r.kind) || 0) + 1);
    return m;
  }, [rows]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => (kind === "all" || r.kind === kind) && (!needle || `${r.title} ${r.context} ${r.reason || ""}`.toLowerCase().includes(needle)));
  }, [rows, kind, q]);

  const shownPicked = shown.filter((r) => picked.has(key(r)));
  const allPicked = shown.length > 0 && shownPicked.length === shown.length;

  const toggle = (r: BinRow) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(key(r))) n.delete(key(r));
      else n.add(key(r));
      return n;
    });
  const toggleAll = () =>
    setPicked((p) => {
      const n = new Set(p);
      if (allPicked) shown.forEach((r) => n.delete(key(r)));
      else shown.forEach((r) => n.add(key(r)));
      return n;
    });

  const report = (verb: string, out: BinOutcome) => {
    if (out.done) toast.success(`${out.done} ${out.done === 1 ? "record" : "records"} ${verb}`);
    for (const f of out.failed.slice(0, 5)) toast.error(`${f.title}: ${f.error}`);
    if (out.failed.length > 5) toast.error(`${out.failed.length - 5} more could not be ${verb}.`);
    setPicked((p) => {
      const n = new Set(p);
      const failed = new Set(out.failed.map(key));
      p.forEach((k) => { if (!failed.has(k)) n.delete(k); });
      return n;
    });
    router.refresh();
  };

  const restore = async (items: BinItem[]) => {
    const n = items.length;
    if (!(await confirmAction({ title: `Restore ${n} ${n === 1 ? "record" : "records"}?`, description: "They go back where they were, with their history.", confirmLabel: "Restore" }))) return;
    start(async () => {
      const res = await restoreRecycleItems(items);
      if (!res.success) return void toast.error(res.error);
      report("restored", res.data);
    });
  };

  const purge = async (items: BinItem[]) => {
    const n = items.length;
    const reason = await promptAction({
      title: `Delete ${n} ${n === 1 ? "record" : "records"} permanently?`,
      description: "This cannot be undone. Files attached to letters and documents are deleted too. The audit log keeps a line for each one.",
      label: "Reason",
      placeholder: "Duplicate entry made by mistake",
      confirmLabel: "Delete permanently",
      tone: "danger",
    });
    if (!reason) return;
    start(async () => {
      const res = await purgeRecycleItems(items, reason);
      if (!res.success) return void toast.error(res.error);
      report("deleted permanently", res.data);
    });
  };

  const pickedItems: BinItem[] = shownPicked.map((r) => ({ kind: r.kind, id: r.id }));
  // Permanent delete dependency sequence: delete child tabs left → right before Milestones & Projects
  const PURGE_SEQUENCE: BinKind[] = [
    "files",
    "followups",
    "payments",
    "letters",
    "documents",
    "risks",
    "tasks",
    "cases",
    "templates",
    "contacts",
    "authorities",
    "types",
    "sub_projects",
    "projects",
  ];
  const kinds = PURGE_SEQUENCE.filter((k) => counts.get(k));

  return (
    <div className="space-y-3">
      <div className="space-y-2.5 rounded-xl border border-border bg-surface p-2.5 shadow-sm">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, milestone, project or reason" aria-label="Search the recycle bin" className={`${fieldClass} pl-9`} />
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Record type">
          {(["all", ...kinds] as (BinKind | "all")[]).map((k) => {
            const seqIdx = k === "all" ? -1 : kinds.indexOf(k);
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={kind === k}
                onClick={() => setKind(k)}
                className={`inline-flex h-[var(--control-h,36px)] items-center rounded-full border px-3 text-[12.5px] font-medium ${kind === k ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-subtle hover:bg-surface-hover"}`}
              >
                {k === "all" ? (
                  `All (${rows.length})`
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    {kinds.length > 1 && (
                      <span
                        title={`Delete order step ${seqIdx + 1}`}
                        className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10.5px] font-bold tabular-nums ${
                          kind === k ? "bg-primary-foreground/20 text-primary-foreground" : "bg-sunken text-muted"
                        }`}
                      >
                        {seqIdx + 1}
                      </span>
                    )}
                    {BIN_LABEL[k]} ({counts.get(k)})
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {kinds.length > 1 && (
          <p className="text-[11.5px] text-muted">
            Permanent delete sequence: clear tabs left to right (1 → {kinds.length}) so child records are removed before Milestones and Projects.
          </p>
        )}
      </div>

      {shown.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState
            compact
            title={rows.length ? "Nothing matches the filter" : "The recycle bin is empty"}
            description={rows.length ? "Clear the search or type filter to see items." : "Removed tasks, letters, documents, payments, visits, risks, files and masters show up here."}
          />
        </div>
      ) : (
        <div className="overflow-x-clip rounded-xl border border-border bg-surface shadow-sm">
          <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-t-xl border-b border-border bg-elevated px-3 py-2">
            <label className="flex items-center gap-2 text-[13px] text-subtle">
              <input type="checkbox" className="h-4 w-4" checked={allPicked} onChange={toggleAll} aria-label="Select all shown" />
              {shownPicked.length ? `${shownPicked.length} selected` : `Select all ${shown.length}`}
            </label>
            <div className="ml-auto flex gap-2">
              <AppButton size="sm" variant="secondary" disabled={!shownPicked.length || pending} onClick={() => restore(pickedItems)} leftIcon={<RotateCcw className="h-4 w-4" />}>
                Restore
              </AppButton>
              {canPurge && (
                <AppButton size="sm" variant="destructive" disabled={!shownPicked.length || pending} onClick={() => purge(pickedItems)} leftIcon={<Trash2 className="h-4 w-4" />}>
                  Delete permanently
                </AppButton>
              )}
            </div>
          </div>
          <ul className="divide-y divide-border">
            {shown.map((r) => {
              const href = hrefFor(r);
              return (
                <li key={key(r)} className="flex items-start gap-3 px-3 py-2.5">
                  <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={picked.has(key(r))} onChange={() => toggle(r)} aria-label={`Select ${r.title}`} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] text-muted">
                      <span className="font-medium text-subtle">{BIN_LABEL[r.kind]}</span> · {r.context}
                    </p>
                    <p className="break-words text-[14px] font-medium text-foreground">{r.title}</p>
                    <p className="text-[12.5px] text-subtle">
                      Removed{r.deleted_at ? ` ${fmtDateTime(r.deleted_at)}` : ""}
                      {r.deleted_by_name ? ` by ${r.deleted_by_name}` : ""}
                      {r.reason ? ` · ${r.reason}` : ""}
                      {href && r.kind !== "tasks" ? (
                        <>
                          {" · "}
                          <Link href={href} className="text-primary hover:underline">Open where it was</Link>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                    <AppButton size="sm" variant="ghost" disabled={pending} onClick={() => restore([{ kind: r.kind, id: r.id }])} aria-label={`Restore ${r.title}`}>
                      Restore
                    </AppButton>
                    {canPurge && (
                      <AppButton size="sm" variant="ghost" disabled={pending} onClick={() => purge([{ kind: r.kind, id: r.id }])} aria-label={`Delete ${r.title} permanently`} className="text-danger">
                        Delete
                      </AppButton>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
