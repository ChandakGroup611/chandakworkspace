"use client";

import React, { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ChevronDown, Plus, X } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { fieldClass } from "@/components/hod-meet/bits";
import { saveHodView, updateHodView } from "@/lib/actions/hod-meet";

type Opt = { id: string; label: string };
export interface ViewField {
  id: string;
  label: string;
  multi: boolean;
  options: Opt[];
}

/** Several values from a list, as chips; the list opens below with tick boxes and a search. */
function MultiPick({ options, value, onChange, label }: { options: Opt[]; value: string[]; onChange: (v: string[]) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const name = (id: string) => options.find((o) => o.id === id)?.label || "Removed item";
  const shown = options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div ref={box} className="relative min-w-0 flex-1">
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-2 py-1.5">
        {value.map((v) => (
          <span key={v} className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface-hover pl-2 pr-1 text-[13px]">
            {name(v)}
            <button type="button" aria-label={`Remove ${name(v)}`} onClick={() => onChange(value.filter((x) => x !== v))} className="inline-flex h-5 w-5 items-center justify-center rounded text-muted hover:text-foreground">
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        ))}
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Choose ${label}`} className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[13px] text-muted hover:text-foreground">
          {value.length ? "Add more" : `Choose ${label.toLowerCase()}`} <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>
      {open && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 rounded-lg border border-border bg-surface shadow-lg">
          <div className="flex items-center gap-2 border-b border-border p-2">
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label={`Search ${label}`} className={`${fieldClass} h-9 flex-1`} />
            <button type="button" onClick={() => onChange(Array.from(new Set([...value, ...shown.map((o) => o.id)])))} className="text-[12.5px] font-semibold text-primary">Select all</button>
            <button type="button" onClick={() => onChange([])} className="text-[12.5px] text-muted hover:text-foreground">Clear</button>
          </div>
          <ul className="max-h-64 overflow-y-auto p-1">
            {shown.map((o) => (
              <li key={o.id}>
                <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 text-[13.5px] hover:bg-surface-hover">
                  <input type="checkbox" checked={value.includes(o.id)} onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((x) => x !== o.id))} />
                  {o.label}
                </label>
              </li>
            ))}
            {shown.length === 0 && <li className="px-2 py-2 text-[13px] text-muted">Nothing matches.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

/** New or edit custom view: criteria joined by AND, a name, and whether everyone can use it (owner, 28 Dec 2026). */
export function ViewEditor({
  mode,
  id,
  fields,
  initialQuery,
  initialName,
  initialShared,
  canShare,
}: {
  mode: "new" | "edit";
  id?: string;
  fields: ViewField[];
  initialQuery: string;
  initialName: string;
  initialShared: boolean;
  canShare: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const fromQuery = () => {
    const p = new URLSearchParams(initialQuery);
    const rows: { field: string; values: string[] }[] = [];
    fields.forEach((f) => {
      const v = p.get(f.id);
      if (v) rows.push({ field: f.id, values: f.multi ? v.split(",").filter(Boolean) : [v] });
    });
    return rows.length ? rows : [{ field: "project", values: [] }];
  };
  const [rows, setRows] = useState(fromQuery);
  const [name, setName] = useState(initialName);
  const [shared, setShared] = useState(initialShared);
  const [extra] = useState(() => {
    // keep the list settings (columns, grouping, sort, search) that the criteria rows don't show
    const p = new URLSearchParams(initialQuery);
    const keep = new URLSearchParams();
    ["view", "grp", "by", "sort", "cols", "q"].forEach((k) => p.get(k) && keep.set(k, p.get(k)!));
    return keep;
  });
  const used = new Set(rows.map((r) => r.field));
  const query = () => {
    const p = new URLSearchParams(extra);
    rows.forEach((r) => r.values.length && p.set(r.field, r.values.join(",")));
    if (!p.get("status")) p.set("status", "all");
    return p.toString();
  };
  const ready = name.trim().length > 0 && rows.some((r) => r.values.length > 0);
  const set = (i: number, next: Partial<{ field: string; values: string[] }>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...next } : r)));

  return (
    <form
      className="mx-auto w-full max-w-[1040px] space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        start(async () => {
          const qs = query();
          const r = mode === "edit" && id ? await updateHodView(id, name, qs, shared) : await saveHodView(name, qs, shared);
          if (!r.success) return showActionError(r.error);
          toast.success(mode === "edit" ? "View updated" : "View created");
          const newId = mode === "edit" ? id : (r as { data?: { id: string } }).data?.id;
          const p = new URLSearchParams(qs);
          if (newId) p.set("vw", `v:${newId}`);
          router.push(`/leadership-action-meeting/tasks?${p.toString()}`);
          router.refresh();
        });
      }}
    >
      <section className="rounded-xl border border-border bg-surface shadow-sm">
        <div className="border-b border-border px-5 py-3.5">
          <h2 className="text-[15px] font-semibold text-heading">Criteria <span className="text-danger-text">*</span></h2>
          <p className="text-[12.5px] text-muted">A task shows in the view when it matches every row. A row with several values matches any of them.</p>
        </div>
        <div className="space-y-3 px-5 py-4">
          {rows.map((r, i) => {
            const f = fields.find((x) => x.id === r.field) || fields[0];
            return (
              <div key={i} className="flex flex-col gap-2 rounded-lg border border-border bg-surface-hover/30 p-3 md:flex-row md:items-start">
                <span className="w-12 shrink-0 pt-2 text-[12.5px] font-semibold text-muted">{i === 0 ? "Where" : "AND"}</span>
                <select
                  aria-label="Field"
                  value={r.field}
                  onChange={(e) => set(i, { field: e.target.value, values: [] })}
                  className={`${fieldClass} h-10 md:w-48`}
                >
                  {fields.filter((x) => x.id === r.field || !used.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                </select>
                <span className="inline-flex h-10 shrink-0 items-center rounded-lg border border-border bg-surface px-3 text-[13.5px] text-subtle md:w-20">is</span>
                {f.multi ? (
                  <MultiPick options={f.options} value={r.values} onChange={(v) => set(i, { values: v })} label={f.label} />
                ) : (
                  <select aria-label={f.label} value={r.values[0] || ""} onChange={(e) => set(i, { values: e.target.value ? [e.target.value] : [] })} className={`${fieldClass} h-10 flex-1`}>
                    <option value="">Choose</option>
                    {f.options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                )}
                <button type="button" aria-label="Remove this row" disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, j) => j !== i))} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-muted hover:text-danger-text disabled:opacity-40">
                  <X className="h-4 w-4" />
                </button>
              </div>
            );
          })}
          {fields.some((x) => !used.has(x.id)) && (
            <button type="button" onClick={() => setRows([...rows, { field: fields.find((x) => !used.has(x.id))!.id, values: [] }])} className="inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-[13.5px] font-semibold text-primary hover:bg-surface-hover">
              <Plus className="h-4 w-4" /> Add criteria
            </button>
          )}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface shadow-sm">
        <div className="border-b border-border px-5 py-3.5">
          <h2 className="text-[15px] font-semibold text-heading">Name and sharing</h2>
        </div>
        <div className="grid gap-4 px-5 py-4 md:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-subtle">Name <span className="text-danger-text">*</span></span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="For example HOD meeting - projects" className={`${fieldClass} h-10`} />
          </label>
          {canShare && (
            <label className="flex items-start gap-2.5 rounded-lg border border-border px-3 py-2.5 md:mt-6">
              <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} className="mt-0.5" />
              <span>
                <span className="block text-[13.5px] font-medium">Share with everyone in Leadership Action Meeting</span>
                <span className="block text-[12px] text-muted">Each person still sees only the tasks of projects they can open.</span>
              </span>
            </label>
          )}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-5 py-3 shadow-sm">
        <span className="text-[12.5px] text-muted">Fields marked * are required.</span>
        <span className="flex gap-2">
          <Link href="/leadership-action-meeting/tasks" className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-[14px] font-medium hover:bg-surface-hover">Cancel</Link>
          <button type="submit" disabled={pending || !ready} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50">
            {mode === "edit" ? "Update" : "Create view"}
          </button>
        </span>
      </div>
    </form>
  );
}
