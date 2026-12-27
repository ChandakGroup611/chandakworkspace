"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { Card, fieldClass, priorityStyle } from "@/components/hod-meet/bits";
import { saveHodMasters, type HodMasters } from "@/lib/actions/hod-meet";
import { hodStatusStyle } from "@/lib/hod-meet/constants";

/** One colour per status or priority. Empty means the built-in colour. */
function ColorEditor({ title, items, colors, canEdit, pending, kind, onSave }: { title: string; items: string[]; colors: Record<string, string>; canEdit: boolean; pending: boolean; kind: "status" | "priority"; onSave: (c: Record<string, string>) => void }) {
  const [c, setC] = useState(colors);
  const dirty = JSON.stringify(c) !== JSON.stringify(colors);
  const preview = (name: string) => {
    const base = kind === "status" ? { ...hodStatusStyle(name), borderStyle: "solid" as const } : priorityStyle(name);
    const hex = c[name];
    return hex ? { ...base, color: `color-mix(in srgb, ${hex} 82%, var(--color-heading))`, backgroundColor: `color-mix(in srgb, ${hex} 14%, var(--color-surface))`, borderColor: `color-mix(in srgb, ${hex} 45%, transparent)` } : base;
  };
  return (
    <div>
      <h3 className="mb-2 text-[13.5px] font-semibold">{title}</h3>
      <ul className="divide-y divide-border rounded-md border border-border">
        {items.map((name) => (
          <li key={name} className="flex items-center gap-3 px-3 py-1.5 text-[13.5px]">
            <span className="inline-flex h-7 min-w-0 items-center rounded-full border px-2.5 text-[12.5px] font-semibold" style={preview(name)}>{name}</span>
            <span className="flex-1" />
            {canEdit && (
              <>
                <input key={`${name}-${c[name] ? "set" : "default"}`} type="color" defaultValue={c[name]} onChange={(e) => setC({ ...c, [name]: e.target.value })} title={c[name] ? undefined : "Built-in colour. Pick one to change it."} aria-label={`Colour for ${name}`} className="h-8 w-10 cursor-pointer rounded border border-border bg-surface p-0.5" />
                <button type="button" disabled={!c[name]} onClick={() => { const n = { ...c }; delete n[name]; setC(n); }} className="inline-flex h-8 items-center rounded px-2 text-[12.5px] text-muted hover:text-foreground disabled:opacity-40">Default</button>
              </>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <button type="button" onClick={() => onSave(c)} disabled={!dirty || pending} className="mt-2 inline-flex h-10 items-center rounded-md bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9">Save colours</button>
      )}
    </div>
  );
}

function ListEditor({ title, hint, items, fixed, inUse, canEdit, maxLen, onSave, pending, keepLast }: { title: string; hint: string; items: string[]; fixed: string[]; inUse: Record<string, number>; canEdit: boolean; maxLen: number; onSave: (l: string[]) => void; pending: boolean; keepLast: string[] }) {
  const [list, setList] = useState(items);
  const [add, setAdd] = useState("");
  const dirty = list.join("|") !== items.join("|");
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const n = [...list];
    [n[i], n[j]] = [n[j], n[i]];
    setList(n);
  };
  const addOne = () => {
    const v = add.trim();
    if (!v || list.includes(v)) return;
    // new working statuses go before the closing ones
    const at = list.findIndex((x) => keepLast.includes(x));
    setList(at < 0 ? [...list, v] : [...list.slice(0, at), v, ...list.slice(at)]);
    setAdd("");
  };
  return (
    <div>
      <h3 className="text-[13.5px] font-semibold">{title}</h3>
      <p className="mb-2 text-[12.5px] text-subtle">{hint}</p>
      <ul className="divide-y divide-border rounded-md border border-border">
        {list.map((t, i) => (
          <li key={t} className="flex items-center gap-2 px-3 py-1.5 text-[13.5px]">
            <span className="flex-1">
              {t}
              {inUse[t] ? <span className="ml-2 text-[12px] text-muted">{inUse[t].toLocaleString("en-IN")} task{inUse[t] === 1 ? "" : "s"}</span> : null}
              {fixed.includes(t) && <span className="ml-2 text-[12px] text-muted">always kept</span>}
            </span>
            {canEdit && (
              <>
                <button type="button" aria-label={`Move ${t} up`} onClick={() => move(i, -1)} disabled={i === 0} className="inline-flex h-8 w-8 items-center justify-center rounded text-muted hover:text-foreground disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                <button type="button" aria-label={`Move ${t} down`} onClick={() => move(i, 1)} disabled={i === list.length - 1} className="inline-flex h-8 w-8 items-center justify-center rounded text-muted hover:text-foreground disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                <button type="button" aria-label={`Remove ${t}`} title={inUse[t] ? "Tasks that have it keep it; it just can't be picked for new changes." : undefined} onClick={() => setList(list.filter((x) => x !== t))} disabled={fixed.includes(t)} className="inline-flex h-8 w-8 items-center justify-center rounded text-muted hover:text-danger-text disabled:opacity-30"><X className="h-4 w-4" /></button>
              </>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <div className="mt-2 flex flex-wrap gap-2">
          <input value={add} onChange={(e) => setAdd(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addOne(); } }} maxLength={maxLen} placeholder="Add one" aria-label={`New ${title.toLowerCase()}`} className={`${fieldClass} max-w-[240px]`} />
          <button type="button" onClick={addOne} disabled={!add.trim() || list.includes(add.trim())} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] disabled:opacity-50 sm:h-9">Add</button>
          <button type="button" onClick={() => onSave(list)} disabled={!dirty || pending} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9">Save list</button>
        </div>
      )}
    </div>
  );
}

/** Masters (status and priority lists), alert settings per event, and the project-date rule. */
export function MastersSettings({ data }: { data: HodMasters }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const save = (input: Parameters<typeof saveHodMasters>[0], msg: string) =>
    start(async () => {
      const r = await saveHodMasters(input);
      if (!r.success) return showActionError(r.error);
      toast.success(msg);
      router.refresh();
    });
  if (!data.ready)
    return (
      <Card title="Lists and alerts">
        <p className="text-[13px] text-muted">Not set up in the database yet.</p>
      </Card>
    );
  return (
    <>
      <Card title="Status and priority lists">
        <div className="grid gap-5 lg:grid-cols-2">
          <ListEditor
            key={`s-${data.statuses.join("|")}`}
            title="Statuses"
            hint="Add working stages such as Submitted to authority. Open, Closed and Cancelled always stay; reports and reminders count Closed and Cancelled as done. On hold and Cancelled ask for a reason."
            items={data.statuses}
            fixed={data.fixedStatuses}
            inUse={data.inUse.statuses}
            canEdit={data.canEdit}
            maxLen={30}
            keepLast={data.fixedStatuses.filter((s) => s !== "Open")}
            pending={pending}
            onSave={(l) => save({ statuses: l }, "Statuses saved")}
          />
          <ListEditor
            key={`p-${data.priorities.join("|")}`}
            title="Priorities"
            hint="Order them from no priority to most urgent. None always stays."
            items={data.priorities}
            fixed={["None"]}
            inUse={data.inUse.priorities}
            canEdit={data.canEdit}
            maxLen={20}
            keepLast={[]}
            pending={pending}
            onSave={(l) => save({ priorities: l }, "Priorities saved")}
          />
        </div>
      </Card>

      <Card title="Colours">
        <p className="mb-3 text-[12.5px] text-subtle">Pick a colour for each status and priority. It shows on every list, board and task page. Default keeps the built-in colour.</p>
        <div className="grid gap-5 lg:grid-cols-2">
          <ColorEditor key={`cs-${JSON.stringify(data.colors?.status || {})}`} title="Statuses" kind="status" items={data.statuses} colors={data.colors?.status || {}} canEdit={data.canEdit} pending={pending} onSave={(m) => save({ colors: { status: m } }, "Status colours saved")} />
          <ColorEditor key={`cp-${JSON.stringify(data.colors?.priority || {})}`} title="Priorities" kind="priority" items={data.priorities} colors={data.colors?.priority || {}} canEdit={data.canEdit} pending={pending} onSave={(m) => save({ colors: { priority: m } }, "Priority colours saved")} />
        </div>
      </Card>

      <Card title="Project dates">
        <label className="flex items-start gap-2 text-[13.5px]">
          <input type="checkbox" className="mt-1 h-4 w-4" checked={data.strict} disabled={!data.canEdit || pending} onChange={(e) => save({ strict: e.target.checked }, e.target.checked ? "Task dates now stay inside project dates" : "Project date rule off")} />
          <span>
            Keep task dates inside the project&apos;s start and end dates
            <span className="block text-[12.5px] text-subtle">When on, a task can&apos;t start before the project starts or be due after it ends. Existing tasks are not changed; the rule applies when dates are set or moved.</span>
          </span>
        </label>
      </Card>

      <Card title="Status changes">
        <label className="flex items-start gap-2 text-[13.5px]">
          <input type="checkbox" className="mt-1 h-4 w-4" checked={data.statusReasonOn} disabled={!data.canEdit || pending} onChange={(e) => save({ statusReasonOn: e.target.checked }, e.target.checked ? "A reason is now asked for On hold and Cancelled" : "No reason asked for status changes")} />
          <span>
            Ask for a reason when a task goes On hold or Cancelled
            <span className="block text-[12.5px] text-subtle">Off by default, as in Zoho, where the status changes straight away. When on, the reason is saved as an update on the task.</span>
          </span>
        </label>
      </Card>

      <Card title="Alerts">
        <p className="mb-2 text-[12.5px] text-subtle">
          Choose how people hear about each kind of change. Email goes out only when email alerts are on in Reminders{data.emailOn ? " (they are on now)" : " (they are off now)"}.
        </p>
        <div className="divide-y divide-border rounded-md border border-border">
          {data.alerts.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13.5px]">
              <span>{a.label}</span>
              <select
                aria-label={a.label}
                value={a.mode}
                disabled={!data.canEdit || pending}
                onChange={(e) => save({ alerts: { [a.id]: e.target.value } }, "Alert setting saved")}
                className={`${fieldClass} h-9 w-auto`}
              >
                <option value="both">In the app and by email</option>
                <option value="app">In the app only</option>
                <option value="off">Off</option>
              </select>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}
