"use client";

import React, { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Plus, Pencil, Archive, Search } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppButton } from "@/components/ui/AppButton";
import { EmptyState, InlineAlert } from "@/components/ui/feedback/States";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { archiveLiaisonMaster, saveLiaisonMaster, type LiaisonLookups, type MasterKind } from "@/lib/actions/liaison";
import { AUTHORITY_TYPES, LIAISON_CATEGORIES, PROJECT_STATUSES } from "@/lib/liaison/constants";
import { Field, StatusBadge, fieldClass, fmtDate } from "./bits";

type Row = Record<string, unknown> & { id: string };
type Col = { key: string; label: string; type?: "text" | "date" | "select" | "textarea" | "email" | "tel" | "url"; options?: { id: string; label: string }[]; required?: boolean; list?: boolean; show?: (r: Row) => React.ReactNode };

export function MastersClient({ data, lookups, canCreate, canEdit, canArchive }: { data: Record<MasterKind, Row[]>; lookups: LiaisonLookups; canCreate: boolean; canEdit: boolean; canArchive: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState<MasterKind>("projects");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const t = new URLSearchParams(window.location.search).get("tab") as MasterKind | null;
    if (t && t in data) setTab(t);
  }, [data]);

  const selectTab = (k: MasterKind) => {
    setTab(k);
    setQ("");
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", k);
      window.history.replaceState(null, "", url.toString());
    }
  };

  const plain = (l: readonly string[]) => l.map((x) => ({ id: x, label: x }));
  const people = lookups.people.map((p) => ({ id: p.id, label: p.name }));
  const nameOf = (list: { id: string; label: string }[], id: unknown) => list.find((x) => x.id === id)?.label || "—";
  const projects = lookups.projects.map((p) => ({ id: p.id, label: p.name }));
  const authorities = lookups.authorities.map((a) => ({ id: a.id, label: a.name }));

  const CONFIG: Record<MasterKind, { label: string; singular: string; cols: Col[] }> = {
    projects: {
      label: "Projects",
      singular: "project",
      cols: [
        { key: "code", label: "Code", required: true, list: true },
        { key: "name", label: "Name", required: true, list: true, show: (r) => <Link href={`/liaison/projects/${r.id}`} className="font-medium text-primary hover:underline">{String(r.name ?? "")}</Link> },
        { key: "location", label: "Location", list: true },
        { key: "company_name", label: "Company" },
        { key: "developer", label: "Developer" },
        { key: "project_head_id", label: "Project head", type: "select", options: people, list: true, show: (r) => nameOf(people, r.project_head_id) },
        { key: "start_date", label: "Start date", type: "date" },
        { key: "target_date", label: "Target date", type: "date", list: true, show: (r) => fmtDate(r.target_date as string) },
        { key: "status", label: "Status", type: "select", options: plain(PROJECT_STATUSES), list: true, show: (r) => <StatusBadge status={String(r.status || "Active")} /> },
      ],
    },
    sub_projects: {
      label: "Sub-projects",
      singular: "sub-project",
      cols: [
        { key: "project_id", label: "Project", type: "select", options: projects, required: true, list: true, show: (r) => nameOf(projects, r.project_id) },
        { key: "code", label: "Code", list: true },
        { key: "name", label: "Name", required: true, list: true },
        { key: "scope", label: "Scope", type: "textarea" },
        { key: "in_charge_id", label: "In charge", type: "select", options: people, list: true, show: (r) => nameOf(people, r.in_charge_id) },
        { key: "target_date", label: "Target date", type: "date", list: true, show: (r) => fmtDate(r.target_date as string) },
        { key: "status", label: "Status", type: "select", options: plain(PROJECT_STATUSES), list: true, show: (r) => <StatusBadge status={String(r.status || "Active")} /> },
      ],
    },
    authorities: {
      label: "Authorities",
      singular: "authority",
      cols: [
        { key: "name", label: "Name", required: true, list: true },
        { key: "authority_type", label: "Type", type: "select", options: plain(AUTHORITY_TYPES), list: true },
        { key: "parent_body", label: "Parent body", list: true },
        { key: "address", label: "Address", type: "textarea" },
        { key: "website", label: "Website", type: "url" },
        { key: "visiting_hours", label: "Visiting hours", list: true },
      ],
    },
    contacts: {
      label: "Authority contacts",
      singular: "contact",
      cols: [
        { key: "authority_id", label: "Authority", type: "select", options: authorities, required: true, list: true, show: (r) => nameOf(authorities, r.authority_id) },
        { key: "name", label: "Name", required: true, list: true },
        { key: "designation", label: "Designation", list: true },
        { key: "phone", label: "Phone", type: "tel", list: true },
        { key: "email", label: "Email", type: "email" },
        { key: "last_met_on", label: "Last met on", type: "date", list: true, show: (r) => fmtDate(r.last_met_on as string) },
        { key: "notes", label: "Notes", type: "textarea" },
      ],
    },
    types: {
      label: "Liaison types",
      singular: "liaison type",
      cols: [
        { key: "name", label: "Name", required: true, list: true },
        { key: "category", label: "Category", type: "select", options: plain(LIAISON_CATEGORIES), list: true },
        { key: "default_authority_id", label: "Usual authority", type: "select", options: authorities, list: true, show: (r) => nameOf(authorities, r.default_authority_id) },
      ],
    },
  };
  const cfg = CONFIG[tab];
  const allRows = data[tab] || [];
  const query = q.trim().toLowerCase();
  const rows = query
    ? allRows.filter((r) => cfg.cols.some((c) => String(r[c.key] ?? "").toLowerCase().includes(query)))
    : allRows;

  function openForm(row: Row | "new") {
    setError(null);
    const init: Record<string, string> = {};
    for (const c of cfg.cols) init[c.key] = row === "new" ? (c.type === "select" && c.options && !["project_head_id", "in_charge_id", "default_authority_id"].includes(c.key) ? c.options[0]?.id || "" : "") : String(row[c.key] ?? "");
    setForm(init);
    setEditing(row);
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    const missing = cfg.cols.find((c) => c.required && !form[c.key]?.trim());
    if (missing) return setError(`Add the ${missing.label.toLowerCase()}.`);
    start(async () => {
      const res = await saveLiaisonMaster(tab, form, editing && editing !== "new" ? editing.id : undefined);
      if (!res.success) return setError(res.error);
      toast.success(editing === "new" ? `${cfg.singular[0].toUpperCase()}${cfg.singular.slice(1)} added` : "Saved");
      setEditing(null);
      router.refresh();
    });
  }

  async function archive(row: Row) {
    if (!(await confirmAction({ title: `Archive ${String(row.name)}?`, description: "It will no longer appear in pick lists. Past records keep it.", confirmLabel: "Archive", tone: "danger" }))) return;
    start(async () => {
      const res = await archiveLiaisonMaster(tab, row.id);
      if (!res.success) return void toast.error(res.error);
      toast.success("Archived");
      router.refresh();
    });
  }

  const listCols = cfg.cols.filter((c) => c.list);

  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Master tables" className="flex gap-1.5 overflow-x-auto pb-0.5">
        {(Object.keys(CONFIG) as MasterKind[]).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => selectTab(k)}
            className={`min-h-10 shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] font-medium sm:min-h-9 ${tab === k ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-subtle hover:bg-surface-hover"}`}
          >
            {CONFIG[k].label} ({(data[k] || []).length})
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-border bg-surface shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border px-3.5 py-2.5">
          <label className="relative min-w-0 flex-1 sm:max-w-xs">
            <span className="sr-only">Search {cfg.label.toLowerCase()}</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={`Search ${cfg.label.toLowerCase()}...`}
              className="h-10 w-full rounded-md border border-border bg-surface pl-8 pr-3 text-[13.5px] text-foreground focus:border-primary focus:outline-none sm:h-9"
            />
          </label>
          {canCreate && (
            <AppButton size="sm" onClick={() => openForm("new")} leftIcon={<Plus className="h-4 w-4" />}>
              Add {cfg.singular}
            </AppButton>
          )}
        </div>
        {rows.length === 0 ? (
          <EmptyState
            compact
            title={query ? `No matching ${cfg.label.toLowerCase()}` : `No ${cfg.label.toLowerCase()} yet`}
            action={
              !query && canCreate ? (
                <AppButton size="sm" onClick={() => openForm("new")} leftIcon={<Plus className="h-4 w-4" />}>
                  Add {cfg.singular}
                </AppButton>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-[13.5px]">
                <thead className="text-[12px] text-muted">
                  <tr className="border-b border-border">
                    {listCols.map((c) => <th key={c.key} className="px-4 py-2.5 font-medium">{c.label}</th>)}
                    {(canEdit || canArchive) && <th className="px-4 py-2.5"><span className="sr-only">Actions</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr
                      key={r.id}
                      className={`border-b border-border last:border-0 ${canEdit || tab === "projects" ? "cursor-pointer hover:bg-surface-hover" : ""}`}
                      onClick={tab === "projects" ? (e) => { if (!(e.target as Element).closest("button,a")) router.push(`/liaison/projects/${r.id}`); } : canEdit ? (e) => { if (!(e.target as Element).closest("button,a")) openForm(r); } : undefined}
                    >
                      {listCols.map((c) => <td key={c.key} className="px-4 py-2.5 text-foreground">{c.show ? c.show(r) || "—" : String(r[c.key] ?? "") || "—"}</td>)}
                      {(canEdit || canArchive) && (
                        <td className="whitespace-nowrap px-4 py-2.5 text-right">
                          {canEdit && <AppButton size="sm" variant="ghost" onClick={() => openForm(r)} leftIcon={<Pencil className="h-3.5 w-3.5" />}>Edit</AppButton>}
                          {canArchive && <AppButton size="sm" variant="ghost" onClick={() => archive(r)} disabled={pending} leftIcon={<Archive className="h-3.5 w-3.5" />}>Archive</AppButton>}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-border md:hidden">
              {rows.map((r) => {
                const nameCol = listCols.find((c) => c.key === "name") || listCols[0];
                const metaCols = listCols.filter((c) => c.key !== nameCol?.key);
                return (
                  <li key={r.id} className="space-y-2 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 text-[14.5px] font-semibold text-heading">
                        {nameCol?.show ? nameCol.show(r) : String(r[nameCol?.key || "name"] ?? "—")}
                      </div>
                      {r.status ? <StatusBadge status={String(r.status)} /> : null}
                    </div>
                    <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
                      {metaCols
                        .filter((c) => c.key !== "status")
                        .map((c) => (
                          <div key={c.key} className="min-w-0">
                            <dt className="text-muted">{c.label}</dt>
                            <dd className="truncate font-medium text-foreground">
                              {c.show ? c.show(r) || "—" : String(r[c.key] ?? "") || "—"}
                            </dd>
                          </div>
                        ))}
                    </dl>
                    {(canEdit || canArchive) && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {canEdit && (
                          <AppButton size="sm" variant="outline" className="min-h-10 flex-1" onClick={() => openForm(r)} leftIcon={<Pencil className="h-3.5 w-3.5" />}>
                            Edit
                          </AppButton>
                        )}
                        {canArchive && (
                          <AppButton size="sm" variant="ghost" className="min-h-10 flex-1 text-danger-text" onClick={() => archive(r)} disabled={pending} leftIcon={<Archive className="h-3.5 w-3.5" />}>
                            Archive
                          </AppButton>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? `Add ${cfg.singular}` : `Edit ${cfg.singular}`}</DialogTitle>
          </DialogHeader>
          <form onSubmit={save} className="space-y-3" noValidate>
            {error && <InlineAlert tone="danger">{error}</InlineAlert>}
            <div className="grid gap-3 sm:grid-cols-2">
              {cfg.cols.map((c) => (
                <Field key={c.key} label={c.label} required={c.required} className={c.type === "textarea" ? "sm:col-span-2" : ""}>
                  {c.type === "select" ? (
                    <select className={fieldClass} value={form[c.key] || ""} onChange={(e) => setForm((p) => ({ ...p, [c.key]: e.target.value }))}>
                      {!c.required && <option value="">None</option>}
                      {c.options?.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </select>
                  ) : c.type === "textarea" ? (
                    <textarea className={`${fieldClass.replace("h-10", "").replace("sm:h-9", "")} min-h-[84px] py-2`} value={form[c.key] || ""} onChange={(e) => setForm((p) => ({ ...p, [c.key]: e.target.value }))} />
                  ) : (
                    <input
                      type={c.type || "text"}
                      inputMode={c.type === "tel" ? "tel" : c.type === "url" ? "url" : undefined}
                      className={fieldClass}
                      value={form[c.key] || ""}
                      onChange={(e) => setForm((p) => ({ ...p, [c.key]: e.target.value }))}
                    />
                  )}
                </Field>
              ))}
            </div>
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
