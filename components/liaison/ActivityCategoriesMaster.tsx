"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Archive, Lock, Pencil, Plus, Search } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";
import { EmptyState, InlineAlert } from "@/components/ui/feedback/States";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { archiveLiaisonActivityCategory, saveLiaisonActivityCategory } from "@/lib/actions/liaison-daily";
import { ACTIVITY_LINKABLE_MASTERS, type LiaisonActivityCategory } from "@/lib/liaison/constants";
import { Field, fieldClass } from "./bits";

const MASTER_LABEL = new Map<string, string>(ACTIVITY_LINKABLE_MASTERS.map((m) => [m.key, m.label]));

/** Masters, Activity categories tab: the list behind "Category" in the Log activity form (29 Dec 2026). */
export function ActivityCategoriesMaster({
  rows,
  canCreate,
  canEdit,
  canArchive,
}: {
  rows: LiaisonActivityCategory[];
  canCreate: boolean;
  canEdit: boolean;
  canArchive: boolean;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<LiaisonActivityCategory | "new" | null>(null);
  const [form, setForm] = useState<{ name: string; sort_order: string; is_active: boolean; linked_masters: string[] }>({
    name: "",
    sort_order: "1",
    is_active: true,
    linked_masters: [],
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const query = q.trim().toLowerCase();
  const shown = rows.filter((r) => r.name.toLowerCase().includes(query));
  const locked = editing !== null && editing !== "new" && editing.is_protected;

  const openForm = (row: LiaisonActivityCategory | "new") => {
    setError(null);
    setForm(
      row === "new"
        ? { name: "", sort_order: String(Math.max(0, ...rows.map((r) => r.sort_order)) + 1), is_active: true, linked_masters: [] }
        : { name: row.name, sort_order: String(row.sort_order), is_active: row.is_active, linked_masters: [...(row.linked_masters || [])] }
    );
    setEditing(row);
  };

  const toggleMaster = (key: string) => {
    setForm((p) => ({
      ...p,
      linked_masters: p.linked_masters.includes(key) ? p.linked_masters.filter((k) => k !== key) : [...p.linked_masters, key],
    }));
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return setError("Add a category name.");
    start(async () => {
      const res = await saveLiaisonActivityCategory(
        { name: form.name, sort_order: Number(form.sort_order || 1), is_active: form.is_active, linked_masters: locked ? [] : form.linked_masters },
        editing && editing !== "new" ? editing.id : undefined
      );
      if (!res.success) return setError(res.error);
      toast.success(editing === "new" ? "Category added" : "Saved");
      setEditing(null);
      router.refresh();
    });
  };

  const archive = async (row: LiaisonActivityCategory) => {
    if (!(await confirmAction({ title: `Archive ${row.name}?`, description: "It will no longer appear in the Log activity form. Saved activities keep it.", confirmLabel: "Archive", tone: "danger" }))) return;
    start(async () => {
      const res = await archiveLiaisonActivityCategory(row.id);
      if (!res.success) return void toast.error(res.error);
      toast.success("Archived");
      router.refresh();
    });
  };

  const actions = (r: LiaisonActivityCategory) => (
    <>
      {canEdit && (
        <AppButton size="sm" variant="ghost" className="min-h-10 md:min-h-0" onClick={() => openForm(r)} leftIcon={<Pencil className="h-3.5 w-3.5" aria-hidden />}>
          Edit
        </AppButton>
      )}
      {canArchive && !r.is_protected && (
        <AppButton size="sm" variant="ghost" className="min-h-10 md:min-h-0" onClick={() => archive(r)} disabled={pending} leftIcon={<Archive className="h-3.5 w-3.5" aria-hidden />}>
          Archive
        </AppButton>
      )}
    </>
  );
  const protectedNote = (
    <span className="inline-flex items-center gap-1 text-[11.5px] text-muted">
      <Lock className="h-3 w-3" aria-hidden /> Used by the leave tick boxes
    </span>
  );
  const state = (r: LiaisonActivityCategory) => <AppBadge variant={r.is_active ? "success" : "neutral"}>{r.is_active ? "Active" : "Inactive"}</AppBadge>;

  return (
    <div className="rounded-xl border border-border bg-surface shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border px-3.5 py-2.5">
        <label className="relative min-w-0 flex-1 sm:max-w-xs">
          <span className="sr-only">Search activity categories</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search activity categories..."
            className="h-10 w-full rounded-md border border-border bg-surface pl-8 pr-3 text-[13.5px] text-foreground focus:border-primary focus:outline-none sm:h-9"
          />
        </label>
        {canCreate && (
          <AppButton size="sm" className="min-h-10 sm:min-h-0" onClick={() => openForm("new")} leftIcon={<Plus className="h-4 w-4" aria-hidden />}>
            Add category
          </AppButton>
        )}
      </div>

      {shown.length === 0 ? (
        <EmptyState compact title={query ? "No matching categories" : "No activity categories yet"} />
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-[13.5px]">
              <thead className="border-b border-border bg-sunken text-left text-[12px] font-semibold text-subtle">
                <tr>
                  <th className="px-4 py-2.5">Order</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5">Linked masters</th>
                  <th className="px-4 py-2.5">State</th>
                  {(canEdit || canArchive) && <th className="px-4 py-2.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.map((r) => (
                  <tr key={r.id} className="hover:bg-surface-hover">
                    <td className="px-4 py-2.5 tabular-nums text-muted">{r.sort_order}</td>
                    <td className="px-4 py-2.5 font-medium text-foreground">
                      <span className="mr-2">{r.name}</span>
                      {r.is_protected && protectedNote}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        {(r.linked_masters || []).map((k) => (
                          <AppBadge key={k} variant="neutral">{MASTER_LABEL.get(k) || k}</AppBadge>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">{state(r)}</td>
                    {(canEdit || canArchive) && <td className="whitespace-nowrap px-4 py-2.5 text-right">{actions(r)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-border md:hidden">
            {shown.map((r) => (
              <li key={r.id} className="space-y-1.5 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[14px] font-semibold text-foreground">{r.name}</span>
                  {state(r)}
                </div>
                {r.is_protected && protectedNote}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
                  <span>Order {r.sort_order}</span>
                  <span>{actions(r)}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Add activity category" : "Edit activity category"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={save} className="space-y-3" noValidate>
            {error && <InlineAlert tone="danger">{error}</InlineAlert>}
            <div className="grid gap-3 sm:grid-cols-[1fr_110px]">
              <Field label="Name" required>
                <input className={fieldClass} value={form.name} maxLength={60} disabled={locked} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} />
              </Field>
              <Field label="Sort order">
                <input type="number" min={1} inputMode="numeric" className={fieldClass} value={form.sort_order} onChange={(e) => setForm((p) => ({ ...p, sort_order: e.target.value }))} />
              </Field>
            </div>
            {locked ? (
              <p className="text-[12px] text-muted">Only the order can be changed, because the leave tick boxes use this category.</p>
            ) : (
              <>
                <label className="flex min-h-10 items-center gap-2 text-[13px] text-foreground sm:min-h-0">
                  <input type="checkbox" checked={form.is_active} onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))} className="h-4 w-4 rounded border-border accent-primary" />
                  Show in the Log activity form
                </label>
                <div className="space-y-1.5 rounded-lg border border-border bg-sunken/40 p-3">
                  <p className="text-[12px] font-semibold text-foreground">Dependent masters (shown inside that session)</p>
                  <div className="flex flex-wrap gap-3">
                    {ACTIVITY_LINKABLE_MASTERS.map((m) => (
                      <label key={m.key} className="flex min-h-10 cursor-pointer items-center gap-2 text-[13px] text-foreground sm:min-h-0">
                        <input
                          type="checkbox"
                          checked={form.linked_masters.includes(m.key)}
                          onChange={() => toggleMaster(m.key)}
                          className="h-4 w-4 rounded border-border accent-primary"
                        />
                        {m.label}
                      </label>
                    ))}
                  </div>
                </div>
                {editing !== "new" && <p className="text-[12px] text-muted">A new name also changes activities already saved with this category.</p>}
              </>
            )}
            <DialogFooter className="gap-2">
              <AppButton type="button" variant="secondary" onClick={() => setEditing(null)}>Cancel</AppButton>
              <AppButton type="submit" isLoading={pending}>Save</AppButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
