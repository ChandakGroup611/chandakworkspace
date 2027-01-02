"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { Card, fieldClass } from "@/components/hod-meet/bits";
import { deleteHodDashboard, saveHodDashboard, type HodDashboard, type HodDashboardWidget } from "@/lib/actions/hod-meet";
import { HOD_WIDGETS } from "@/lib/hod-meet/constants";

/** Add or edit a dashboard: name, widgets in order (each for all projects or one), share. */
export function DashboardEditor({ dash, projects, canShare, onDone }: { dash: HodDashboard | null; projects: { id: string; name: string }[]; canShare: boolean; onDone?: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState(dash?.name || "");
  const [shared, setShared] = useState(dash?.shared || false);
  const [widgets, setWidgets] = useState<HodDashboardWidget[]>(dash?.widgets || [{ kind: "kpi:open" }, { kind: "kpi:overdue" }, { kind: "block:owner" }]);
  const [add, setAdd] = useState("");
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= widgets.length) return;
    const n = [...widgets];
    [n[i], n[j]] = [n[j], n[i]];
    setWidgets(n);
  };
  return (
    <Card title={dash ? `Edit ${dash.name}` : "New dashboard"}>
      <div className="space-y-3">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Dashboard name, e.g. Liaison weekly" aria-label="Dashboard name" className={fieldClass} />
        <ul className="divide-y divide-border rounded-md border border-border">
          {widgets.map((w, i) => (
            <li key={`${w.kind}-${i}`} className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-[13.5px]">
              <span className="min-w-0 flex-1">{HOD_WIDGETS.find((x) => x.kind === w.kind)?.label || w.kind}</span>
              <select value={w.project || ""} onChange={(e) => setWidgets(widgets.map((x, j) => (j === i ? { ...x, project: e.target.value || null } : x)))} aria-label="Project for this widget" className="h-8 max-w-[200px] rounded-md border border-border bg-surface px-1.5 text-[12.5px]">
                <option value="">All my projects</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button type="button" aria-label="Move up" onClick={() => move(i, -1)} className="inline-flex h-8 w-8 items-center justify-center rounded text-muted hover:text-foreground"><ArrowUp className="h-4 w-4" /></button>
              <button type="button" aria-label="Move down" onClick={() => move(i, 1)} className="inline-flex h-8 w-8 items-center justify-center rounded text-muted hover:text-foreground"><ArrowDown className="h-4 w-4" /></button>
              <button type="button" aria-label="Remove widget" onClick={() => setWidgets(widgets.filter((_, j) => j !== i))} className="inline-flex h-8 w-8 items-center justify-center rounded text-muted hover:text-danger-text"><X className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <select value={add} onChange={(e) => setAdd(e.target.value)} aria-label="Widget to add" className={fieldClass}>
            <option value="">Add a widget…</option>
            {HOD_WIDGETS.map((w) => <option key={w.kind} value={w.kind}>{w.label}</option>)}
          </select>
          <button type="button" disabled={!add} onClick={() => { setWidgets([...widgets, { kind: add }]); setAdd(""); }} className="inline-flex h-10 shrink-0 items-center rounded-md border border-border px-3 text-[13.5px] disabled:opacity-50 sm:h-9">Add</button>
        </div>
        {canShare && (
          <label className="flex items-center gap-2 text-[13.5px]">
            <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> Share with everyone in Leadership Action Meeting (each person sees only their own projects' data)
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await saveHodDashboard(dash?.id || null, { name, widgets, shared });
                if (!r.success) return showActionError(r.error);
                toast.success("Dashboard saved");
                onDone?.();
                router.push(`/leadership-action-meeting/dashboards?d=${r.data.id}`);
                router.refresh();
              })
            }
            className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9"
          >
            Save dashboard
          </button>
          {onDone && <button type="button" onClick={onDone} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] sm:h-9">Cancel</button>}
          {dash?.mine && (
            <button
              type="button"
              disabled={pending}
              onClick={async () => {
                if (!(await confirmAction(`Remove the dashboard "${dash.name}"?`))) return;
                start(async () => {
                  const r = await deleteHodDashboard(dash.id);
                  if (!r.success) return showActionError(r.error);
                  router.push("/leadership-action-meeting/dashboards");
                  router.refresh();
                });
              }}
              className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] sm:h-9"
            >
              Remove
            </button>
          )}
        </div>
      </div>
    </Card>
  );
}

/** "Edit" toggle that shows the editor in place of a button. */
export function EditDashboardButton(props: { dash: HodDashboard | null; projects: { id: string; name: string }[]; canShare: boolean; label: string }) {
  const [open, setOpen] = useState(false);
  if (open) return <div className="basis-full"><DashboardEditor {...props} onDone={() => setOpen(false)} /></div>;
  return <button type="button" onClick={() => setOpen(true)} className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">{props.label}</button>;
}
