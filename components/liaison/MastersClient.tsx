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
import {
  archiveLiaisonPriorityMaster,
  archiveLiaisonStatusMaster,
  saveLiaisonPriorityMaster,
  saveLiaisonStatusMaster,
} from "@/lib/actions/liaison-daily";
import {
  AUTHORITY_TYPES,
  LIAISON_CATEGORIES,
  MASTER_COLOR_HEX,
  PROJECT_STATUSES,
  masterColorBadgeVariant,
  type LiaisonActivityCategory,
  type LiaisonTaskPriorityMaster,
  type LiaisonTaskStatusMaster,
  type MasterColorKey,
  type StatusCategory,
} from "@/lib/liaison/constants";
import { AppBadge } from "@/components/ui/AppBadge";
import { ActivityCategoriesMaster } from "./ActivityCategoriesMaster";
import { Field, StatusBadge, fieldClass, fmtDate } from "./bits";

type MastersTab = MasterKind | "statuses" | "priorities" | "activity_categories";
const STATUS_CATEGORIES: StatusCategory[] = ["Open", "In progress", "Waiting", "On hold", "Done", "Dropped"];
const MASTER_COLORS: { id: MasterColorKey; label: string }[] = [
  { id: "slate", label: "Slate" },
  { id: "sky", label: "Blue" },
  { id: "amber", label: "Amber" },
  { id: "indigo", label: "Plum / Indigo" },
  { id: "emerald", label: "Green" },
  { id: "rose", label: "Red" },
];

type Row = Record<string, unknown> & { id: string };
type Col = { key: string; label: string; type?: "text" | "date" | "select" | "textarea" | "email" | "tel" | "url"; options?: { id: string; label: string }[]; required?: boolean; list?: boolean; show?: (r: Row) => React.ReactNode };

export function MastersClient({
  data,
  lookups,
  statuses = [],
  priorities = [],
  activityCategories = null,
  canCreate,
  canEdit,
  canArchive,
}: {
  data: Record<MasterKind, Row[]>;
  lookups: LiaisonLookups;
  statuses?: LiaisonTaskStatusMaster[];
  priorities?: LiaisonTaskPriorityMaster[];
  activityCategories?: LiaisonActivityCategory[] | null;
  canCreate: boolean;
  canEdit: boolean;
  canArchive: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<MastersTab>("projects");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [spEditing, setSpEditing] = useState<{ kind: "statuses" | "priorities"; row: LiaisonTaskStatusMaster | LiaisonTaskPriorityMaster | "new" } | null>(null);
  const [spForm, setSpForm] = useState<{
    name: string;
    code: string;
    category: StatusCategory;
    color: MasterColorKey;
    default_sla_days: string;
    sort_order: string;
    is_default: boolean;
    is_active: boolean;
  }>({
    name: "",
    code: "",
    category: "Open",
    color: "sky",
    default_sla_days: "2",
    sort_order: "1",
    is_default: false,
    is_active: true,
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const t = new URLSearchParams(window.location.search).get("tab") as MastersTab | null;
    if (t && (t in data || t === "statuses" || t === "priorities" || (t === "activity_categories" && activityCategories))) setTab(t);
  }, [data, activityCategories]);

  const selectTab = (k: MastersTab) => {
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
  const isCoreTab = tab !== "statuses" && tab !== "priorities" && tab !== "activity_categories";
  const activeCoreTab: MasterKind = isCoreTab ? tab : "projects";
  const cfg = CONFIG[activeCoreTab];
  const allRows = isCoreTab ? data[activeCoreTab] || [] : [];
  const query = q.trim().toLowerCase();
  const rows = query
    ? allRows.filter((r) => cfg.cols.some((c) => String(r[c.key] ?? "").toLowerCase().includes(query)))
    : allRows;

  const filteredStatuses = query
    ? statuses.filter((s) => `${s.name} ${s.code} ${s.category}`.toLowerCase().includes(query))
    : statuses;
  const filteredPriorities = query
    ? priorities.filter((p) => `${p.name} ${p.code} ${p.default_sla_days}`.toLowerCase().includes(query))
    : priorities;

  function openForm(row: Row | "new") {
    setError(null);
    const init: Record<string, string> = {};
    for (const c of cfg.cols) init[c.key] = row === "new" ? (c.type === "select" && c.options && !["project_head_id", "in_charge_id", "default_authority_id"].includes(c.key) ? c.options[0]?.id || "" : "") : String(row[c.key] ?? "");
    setForm(init);
    setEditing(row);
  }

  function openSpForm(kind: "statuses" | "priorities", row: LiaisonTaskStatusMaster | LiaisonTaskPriorityMaster | "new") {
    setError(null);
    if (row === "new") {
      setSpForm({
        name: "",
        code: "",
        category: "Open",
        color: kind === "statuses" ? "sky" : "amber",
        default_sla_days: "2",
        sort_order: String((kind === "statuses" ? statuses.length : priorities.length) + 1),
        is_default: false,
        is_active: true,
      });
    } else if (kind === "statuses") {
      const s = row as LiaisonTaskStatusMaster;
      setSpForm({
        name: s.name,
        code: s.code,
        category: s.category,
        color: s.color,
        default_sla_days: "2",
        sort_order: String(s.sort_order),
        is_default: s.is_default,
        is_active: s.is_active,
      });
    } else {
      const p = row as LiaisonTaskPriorityMaster;
      setSpForm({
        name: p.name,
        code: p.code,
        category: "Open",
        color: p.color,
        default_sla_days: String(p.default_sla_days),
        sort_order: String(p.sort_order),
        is_default: p.is_default,
        is_active: p.is_active,
      });
    }
    setSpEditing({ kind, row });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    const missing = cfg.cols.find((c) => c.required && !form[c.key]?.trim());
    if (missing) return setError(`Add the ${missing.label.toLowerCase()}.`);
    start(async () => {
      const res = await saveLiaisonMaster(activeCoreTab, form, editing && editing !== "new" ? editing.id : undefined);
      if (!res.success) return setError(res.error);
      toast.success(editing === "new" ? `${cfg.singular[0].toUpperCase()}${cfg.singular.slice(1)} added` : "Saved");
      setEditing(null);
      router.refresh();
    });
  }

  function saveSp(e: React.FormEvent) {
    e.preventDefault();
    if (!spEditing) return;
    if (!spForm.name.trim()) return setError("Add a name.");
    start(async () => {
      const id = spEditing.row === "new" ? undefined : spEditing.row.id;
      const res =
        spEditing.kind === "statuses"
          ? await saveLiaisonStatusMaster(
              {
                name: spForm.name.trim(),
                code: spForm.code.trim() || undefined,
                category: spForm.category,
                color: spForm.color,
                sort_order: Number(spForm.sort_order || 1),
                is_default: spForm.is_default,
                is_active: spForm.is_active,
              },
              id
            )
          : await saveLiaisonPriorityMaster(
              {
                name: spForm.name.trim(),
                code: spForm.code.trim() || undefined,
                color: spForm.color,
                default_sla_days: Math.max(1, Number(spForm.default_sla_days || 1)),
                sort_order: Number(spForm.sort_order || 1),
                is_default: spForm.is_default,
                is_active: spForm.is_active,
              },
              id
            );
      if (!res.success) return setError(res.error);
      toast.success(spEditing.row === "new" ? `${spEditing.kind === "statuses" ? "Status" : "Priority"} added` : "Saved");
      setSpEditing(null);
      router.refresh();
    });
  }

  async function archive(row: Row) {
    if (!(await confirmAction({ title: `Archive ${String(row.name)}?`, description: "It will no longer appear in pick lists. Past records keep it.", confirmLabel: "Archive", tone: "danger" }))) return;
    start(async () => {
      const res = await archiveLiaisonMaster(activeCoreTab, row.id);
      if (!res.success) return void toast.error(res.error);
      toast.success("Archived");
      router.refresh();
    });
  }

  async function archiveSp(kind: "statuses" | "priorities", row: LiaisonTaskStatusMaster | LiaisonTaskPriorityMaster) {
    if (!(await confirmAction({ title: `Archive ${row.name}?`, description: "Archived items are hidden from new activities. Existing records stay intact.", confirmLabel: "Archive", tone: "danger" }))) return;
    start(async () => {
      const res = kind === "statuses" ? await archiveLiaisonStatusMaster(row.id) : await archiveLiaisonPriorityMaster(row.id);
      if (!res.success) return void toast.error(res.error);
      toast.success("Archived");
      router.refresh();
    });
  }

  const listCols = cfg.cols.filter((c) => c.list);
  const currentTabLabel = tab === "statuses" ? "statuses" : tab === "priorities" ? "priorities" : cfg.label.toLowerCase();
  const addSingular = tab === "statuses" ? "status" : tab === "priorities" ? "priority" : cfg.singular;

  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Master tables" className="flex flex-wrap gap-1.5 pb-0.5">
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
        <button
          type="button"
          role="tab"
          aria-selected={tab === "statuses"}
          onClick={() => selectTab("statuses")}
          className={`min-h-10 shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] font-medium sm:min-h-9 ${tab === "statuses" ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-subtle hover:bg-surface-hover"}`}
        >
          Statuses ({statuses.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "priorities"}
          onClick={() => selectTab("priorities")}
          className={`min-h-10 shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] font-medium sm:min-h-9 ${tab === "priorities" ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-subtle hover:bg-surface-hover"}`}
        >
          Priorities ({priorities.length})
        </button>
        {activityCategories && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "activity_categories"}
            onClick={() => selectTab("activity_categories")}
            className={`min-h-10 shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] font-medium sm:min-h-9 ${tab === "activity_categories" ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-subtle hover:bg-surface-hover"}`}
          >
            Activity categories ({activityCategories.length})
          </button>
        )}
      </div>

      {tab === "activity_categories" ? (
        <ActivityCategoriesMaster rows={activityCategories || []} canCreate={canCreate} canEdit={canEdit} canArchive={canArchive} />
      ) : (
      <div className="rounded-xl border border-border bg-surface shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border px-3.5 py-2.5">
          <label className="relative min-w-0 flex-1 sm:max-w-xs">
            <span className="sr-only">Search {currentTabLabel}</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={`Search ${currentTabLabel}...`}
              className="h-10 w-full rounded-md border border-border bg-surface pl-8 pr-3 text-[13.5px] text-foreground focus:border-primary focus:outline-none sm:h-9"
            />
          </label>
          {canCreate && (
            <AppButton
              size="sm"
              onClick={() => (tab === "statuses" || tab === "priorities" ? openSpForm(tab, "new") : openForm("new"))}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              Add {addSingular}
            </AppButton>
          )}
        </div>
        {tab === "statuses" ? (
          filteredStatuses.length === 0 ? (
            <EmptyState
              compact
              title={query ? "No matching statuses" : "No statuses yet"}
              action={!query && canCreate ? <AppButton size="sm" onClick={() => openSpForm("statuses", "new")} leftIcon={<Plus className="h-4 w-4" />}>Add status</AppButton> : undefined}
            />
          ) : (
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-[13.5px]">
                <thead className="border-b border-border bg-sunken text-left text-[12px] font-semibold text-subtle">
                  <tr>
                    <th className="px-4 py-2.5">Order</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Code</th>
                    <th className="px-4 py-2.5">Category</th>
                    <th className="px-4 py-2.5">State</th>
                    {(canEdit || canArchive) && <th className="px-4 py-2.5 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredStatuses.map((s) => (
                    <tr key={s.id} className="hover:bg-surface-hover">
                      <td className="px-4 py-2.5 tabular-nums text-muted">{s.sort_order}</td>
                      <td className="px-4 py-2.5">
                        <AppBadge variant={masterColorBadgeVariant(s.color)} withDot>
                          {s.name}
                        </AppBadge>
                        {s.is_default && <span className="ml-2 text-[11.5px] font-medium text-primary">Default</span>}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[12px] text-subtle">{s.code}</td>
                      <td className="px-4 py-2.5 text-foreground">{s.category}</td>
                      <td className="px-4 py-2.5">
                        <AppBadge variant={s.is_active ? "success" : "neutral"}>{s.is_active ? "Active" : "Inactive"}</AppBadge>
                      </td>
                      {(canEdit || canArchive) && (
                        <td className="whitespace-nowrap px-4 py-2.5 text-right">
                          {canEdit && <AppButton size="sm" variant="ghost" onClick={() => openSpForm("statuses", s)} leftIcon={<Pencil className="h-3.5 w-3.5" />}>Edit</AppButton>}
                          {canArchive && <AppButton size="sm" variant="ghost" onClick={() => archiveSp("statuses", s)} disabled={pending} leftIcon={<Archive className="h-3.5 w-3.5" />}>Archive</AppButton>}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tab === "priorities" ? (
          filteredPriorities.length === 0 ? (
            <EmptyState
              compact
              title={query ? "No matching priorities" : "No priorities yet"}
              action={!query && canCreate ? <AppButton size="sm" onClick={() => openSpForm("priorities", "new")} leftIcon={<Plus className="h-4 w-4" />}>Add priority</AppButton> : undefined}
            />
          ) : (
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-[13.5px]">
                <thead className="border-b border-border bg-sunken text-left text-[12px] font-semibold text-subtle">
                  <tr>
                    <th className="px-4 py-2.5">Order</th>
                    <th className="px-4 py-2.5">Priority</th>
                    <th className="px-4 py-2.5">Code</th>
                    <th className="px-4 py-2.5">Default SLA</th>
                    <th className="px-4 py-2.5">State</th>
                    {(canEdit || canArchive) && <th className="px-4 py-2.5 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredPriorities.map((p) => (
                    <tr key={p.id} className="hover:bg-surface-hover">
                      <td className="px-4 py-2.5 tabular-nums text-muted">{p.sort_order}</td>
                      <td className="px-4 py-2.5">
                        <AppBadge variant={masterColorBadgeVariant(p.color)} withDot>
                          {p.name}
                        </AppBadge>
                        {p.is_default && <span className="ml-2 text-[11.5px] font-medium text-primary">Default</span>}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[12px] text-subtle">{p.code}</td>
                      <td className="px-4 py-2.5 font-medium tabular-nums text-foreground">{p.default_sla_days} day{p.default_sla_days === 1 ? "" : "s"}</td>
                      <td className="px-4 py-2.5">
                        <AppBadge variant={p.is_active ? "success" : "neutral"}>{p.is_active ? "Active" : "Inactive"}</AppBadge>
                      </td>
                      {(canEdit || canArchive) && (
                        <td className="whitespace-nowrap px-4 py-2.5 text-right">
                          {canEdit && <AppButton size="sm" variant="ghost" onClick={() => openSpForm("priorities", p)} leftIcon={<Pencil className="h-3.5 w-3.5" />}>Edit</AppButton>}
                          {canArchive && <AppButton size="sm" variant="ghost" onClick={() => archiveSp("priorities", p)} disabled={pending} leftIcon={<Archive className="h-3.5 w-3.5" />}>Archive</AppButton>}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : null}
        {tab === "statuses" && filteredStatuses.length > 0 && (
          <ul className="divide-y divide-border md:hidden">
            {filteredStatuses.map((s) => (
              <li key={s.id} className="space-y-2 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <AppBadge variant={masterColorBadgeVariant(s.color)} withDot>{s.name}</AppBadge>
                  <AppBadge variant={s.is_active ? "success" : "neutral"}>{s.is_active ? "Active" : "Inactive"}</AppBadge>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
                  <span>Code: <span className="font-mono text-foreground">{s.code}</span></span>
                  <span>Category: <span className="text-foreground">{s.category}</span></span>
                  <span>Order: <span className="tabular-nums text-foreground">{s.sort_order}</span></span>
                </div>
                {(canEdit || canArchive) && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {canEdit && <AppButton size="sm" variant="outline" className="min-h-10 flex-1" onClick={() => openSpForm("statuses", s)} leftIcon={<Pencil className="h-3.5 w-3.5" />}>Edit</AppButton>}
                    {canArchive && <AppButton size="sm" variant="ghost" className="min-h-10 flex-1 text-danger-text" onClick={() => archiveSp("statuses", s)} disabled={pending} leftIcon={<Archive className="h-3.5 w-3.5" />}>Archive</AppButton>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {tab === "priorities" && filteredPriorities.length > 0 && (
          <ul className="divide-y divide-border md:hidden">
            {filteredPriorities.map((p) => (
              <li key={p.id} className="space-y-2 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <AppBadge variant={masterColorBadgeVariant(p.color)} withDot>{p.name}</AppBadge>
                  <span className="text-[12.5px] font-semibold tabular-nums text-foreground">{p.default_sla_days}d SLA</span>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
                  <span>Code: <span className="font-mono text-foreground">{p.code}</span></span>
                  <span>Order: <span className="tabular-nums text-foreground">{p.sort_order}</span></span>
                </div>
                {(canEdit || canArchive) && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {canEdit && <AppButton size="sm" variant="outline" className="min-h-10 flex-1" onClick={() => openSpForm("priorities", p)} leftIcon={<Pencil className="h-3.5 w-3.5" />}>Edit</AppButton>}
                    {canArchive && <AppButton size="sm" variant="ghost" className="min-h-10 flex-1 text-danger-text" onClick={() => archiveSp("priorities", p)} disabled={pending} leftIcon={<Archive className="h-3.5 w-3.5" />}>Archive</AppButton>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {isCoreTab && (
          rows.length === 0 ? (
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
                <thead className="border-b border-border bg-sunken text-[12px] font-semibold text-subtle">
                  <tr>
                    {listCols.map((c) => <th key={c.key} className="px-4 py-2.5 font-semibold">{c.label}</th>)}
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
          )
        )}
      </div>
      )}

      <Dialog open={spEditing !== null} onOpenChange={(o) => !o && setSpEditing(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {spEditing?.row === "new"
                ? `Add ${spEditing.kind === "statuses" ? "status" : "priority"}`
                : `Edit ${spEditing?.kind === "statuses" ? "status" : "priority"}`}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={saveSp} className="space-y-3" noValidate>
            {error && <InlineAlert tone="danger">{error}</InlineAlert>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" required>
                <input
                  className={fieldClass}
                  value={spForm.name}
                  onChange={(e) => setSpForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder={spEditing?.kind === "statuses" ? "Waiting on authority" : "High"}
                />
              </Field>
              <Field label="Code">
                <input
                  className={fieldClass}
                  value={spForm.code}
                  onChange={(e) => setSpForm((p) => ({ ...p, code: e.target.value }))}
                  placeholder="AUTO_FROM_NAME"
                />
              </Field>
              {spEditing?.kind === "statuses" ? (
                <Field label="Category" required>
                  <select
                    className={fieldClass}
                    value={spForm.category}
                    onChange={(e) => setSpForm((p) => ({ ...p, category: e.target.value as StatusCategory }))}
                  >
                    {STATUS_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </Field>
              ) : (
                <Field label="Default SLA (days)" required>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    inputMode="numeric"
                    className={fieldClass}
                    value={spForm.default_sla_days}
                    onChange={(e) => setSpForm((p) => ({ ...p, default_sla_days: e.target.value }))}
                  />
                </Field>
              )}
              <Field label="Sort order">
                <input
                  type="number"
                  min={1}
                  inputMode="numeric"
                  className={fieldClass}
                  value={spForm.sort_order}
                  onChange={(e) => setSpForm((p) => ({ ...p, sort_order: e.target.value }))}
                />
              </Field>
              <Field label="Badge color" className="sm:col-span-2">
                <div className="flex flex-wrap gap-2 pt-0.5">
                  {MASTER_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSpForm((p) => ({ ...p, color: c.id }))}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium ${
                        spForm.color === c.id ? "border-primary bg-primary/10 text-primary" : "border-border bg-surface text-foreground hover:bg-surface-hover"
                      }`}
                    >
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: MASTER_COLOR_HEX[c.id] }} />
                      {c.label}
                    </button>
                  ))}
                </div>
              </Field>
              <label className="flex items-center gap-2 text-[13px] text-foreground">
                <input
                  type="checkbox"
                  checked={spForm.is_default}
                  onChange={(e) => setSpForm((p) => ({ ...p, is_default: e.target.checked }))}
                  className="h-4 w-4 rounded border-border accent-primary"
                />
                Default for new activities
              </label>
              <label className="flex items-center gap-2 text-[13px] text-foreground">
                <input
                  type="checkbox"
                  checked={spForm.is_active}
                  onChange={(e) => setSpForm((p) => ({ ...p, is_active: e.target.checked }))}
                  className="h-4 w-4 rounded border-border accent-primary"
                />
                Active in pickers
              </label>
            </div>
            <DialogFooter className="gap-2">
              <AppButton type="button" variant="secondary" onClick={() => setSpEditing(null)}>Cancel</AppButton>
              <AppButton type="submit" isLoading={pending}>Save</AppButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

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
