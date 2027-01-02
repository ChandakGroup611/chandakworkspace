"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Plus } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { useHodLists } from "@/components/hod-meet/ListsContext";
import { Field, fieldClass, fmtDateTime } from "@/components/hod-meet/bits";
import { deleteHodEmailRule, saveHodEmailRule, testHodEmailRule, type HodEmailRule, type HodEmailRuleInput } from "@/lib/actions/hod-meet";
import { HOD_EMAIL_EVENTS, HOD_EMAIL_FIELDS, HOD_EMAIL_PLACEHOLDERS, HOD_EMAIL_RECIPIENTS, type HodPerson } from "@/lib/hod-meet/constants";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
// Exact Zoho Projects Task rules catalog — EVERY rule starts INACTIVE (is_active: false).
const ZOHO_STARTER_RULES: HodEmailRuleInput[] = [
  {
    name: "Task Due Today - Updated Due Date",
    is_active: false,
    event: "due_today_updated",
    event_days: null,
    filters: {},
    recipients: { roles: ["owner"], people: [], skip_actor: false },
    fields: ["code", "title", "project", "status", "due_date"],
    subject: "Reminder: Task Due Today",
    body: "Dear {name},\n\nThis is a reminder that the following task(s) are due for completion today (Updated Due Date).\n\nKindly ensure completion by the end of the day. If you anticipate any delays or require assistance, please update the task status accordingly.",
    schedule: { mode: "daily", time: "09:00" },
    channel: "both",
  },
  {
    name: "Upcoming Due Task - Updated Due Date",
    is_active: false,
    event: "due_soon_updated",
    event_days: 2,
    filters: {},
    recipients: { roles: ["owner"], people: [], skip_actor: false },
    fields: ["code", "title", "project", "status", "due_date"],
    subject: "Reminder: Upcoming Due Task",
    body: "Dear {name},\n\nThis is a reminder that the following task(s) have an upcoming Updated Due Date in the next 2 days.\n\nPlease review progress and update the task status if any support is needed.",
    schedule: { mode: "daily", time: "09:00" },
    channel: "both",
  },
  {
    name: "Task Due Today",
    is_active: false,
    event: "due_today",
    event_days: null,
    filters: {},
    recipients: { roles: ["owner"], people: [], skip_actor: false },
    fields: ["code", "title", "project", "status", "due_date"],
    subject: "Reminder: Task Due Today",
    body: "Dear {name},\n\nThis is a reminder that the following task(s) are due for completion today.\n\nKindly ensure completion by the end of the day. If you anticipate any delays or require assistance, please update the task status accordingly.",
    schedule: { mode: "daily", time: "09:00" },
    channel: "both",
  },
  {
    name: "Upcoming Due Task",
    is_active: false,
    event: "due_soon",
    event_days: 2,
    filters: {},
    recipients: { roles: ["owner"], people: [], skip_actor: false },
    fields: ["code", "title", "project", "status", "due_date"],
    subject: "Reminder: Upcoming Due Task",
    body: "Dear {name},\n\nThis is a reminder that the following task(s) are due in the next 2 days.\n\nPlease review progress and update the task status accordingly.",
    schedule: { mode: "daily", time: "09:00" },
    channel: "both",
  },
  {
    name: "Notify Owner on Task Assignment / Status Change",
    is_active: false,
    event: "status_changed",
    event_days: null,
    filters: {},
    recipients: { roles: ["owner"], people: [], skip_actor: true },
    fields: ["code", "title", "project", "status", "due_date", "change", "changed_by"],
    subject: "{count} task status change(s)",
    body: "Hello {name},\n\nHere are the latest status updates on your tasks.",
    schedule: { mode: "instant" },
    channel: "both",
  },
  {
    name: "Notify Follower on Task Assignment / Status Change",
    is_active: false,
    event: "status_changed",
    event_days: null,
    filters: {},
    recipients: { roles: ["followers"], people: [], skip_actor: true },
    fields: ["code", "title", "project", "status", "due_date", "change", "changed_by"],
    subject: "{count} followed task change(s)",
    body: "Hello {name},\n\nHere are updates on tasks you follow.",
    schedule: { mode: "instant" },
    channel: "both",
  },
  {
    name: "Remind Task Owners on the Due Date",
    is_active: false,
    event: "overdue",
    event_days: null,
    filters: {},
    recipients: { roles: ["owner"], people: [], skip_actor: false },
    fields: ["code", "title", "project", "status", "due_date"],
    subject: "{count} overdue task reminder(s)",
    body: "Hello {name},\n\nThese open tasks are past their due date.",
    schedule: { mode: "daily", time: "09:00" },
    channel: "both",
  },
  {
    name: "Assign Task to Project Owner by Default",
    is_active: false,
    event: "task_created",
    event_days: null,
    filters: {},
    recipients: { roles: ["project_owner"], people: [], skip_actor: true },
    fields: ["code", "title", "project", "status", "due_date", "change", "changed_by"],
    subject: "{count} new task(s) assigned in your project",
    body: "Hello {name},\n\nThese new tasks were added in your project.",
    schedule: { mode: "instant" },
    channel: "both",
  },
];

const blank = (): HodEmailRuleInput => ({
  name: "",
  is_active: false,
  event: "status_changed",
  event_days: null,
  filters: {},
  recipients: { roles: ["owner"], people: [], skip_actor: true },
  fields: ["code", "title", "project", "status", "due_date", "change", "changed_by"],
  subject: "{count} task changes in Leadership Action Meeting",
  body: "Hello {name},\n\nHere is what changed.",
  schedule: { mode: "instant" },
  channel: "both",
});

function when(r: Pick<HodEmailRule, "schedule">): string {
  const s = r.schedule || { mode: "instant" };
  if (s.mode === "instant") return "As it happens (within 10 minutes)";
  if (s.mode === "daily") return `Every day at ${s.time || "09:00"}`;
  return `Every ${DAYS[s.day ?? 1]} at ${s.time || "09:00"}`;
}

function Checks({ options, value, onChange, label }: { options: { id: string; label: string }[]; value: string[]; onChange: (v: string[]) => void; label: string }) {
  return (
    <fieldset>
      <legend className="mb-1 text-[12px] font-medium text-subtle">{label}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        {options.map((o) => (
          <label key={o.id} className="flex items-center gap-1.5 text-[13.5px]">
            <input type="checkbox" checked={value.includes(o.id)} onChange={() => onChange(value.includes(o.id) ? value.filter((x) => x !== o.id) : [...value, o.id])} /> {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function MultiSelect({ label, options, value, onChange, hint }: { label: string; options: { id: string; name: string }[]; value: string[]; onChange: (v: string[]) => void; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <select multiple value={value} onChange={(e) => onChange(Array.from(e.target.selectedOptions).map((o) => o.value))} className={`${fieldClass} h-28 py-1 sm:h-28`}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </Field>
  );
}

function RuleForm({ id, initial, people, projects, onDone }: { id: string | null; initial: HodEmailRuleInput; people: HodPerson[]; projects: { id: string; name: string }[]; onDone: () => void }) {
  const router = useRouter();
  const { statuses, priorities } = useHodLists();
  const [pending, start] = useTransition();
  const [v, setV] = useState<HodEmailRuleInput>(initial);
  const set = <K extends keyof HodEmailRuleInput>(k: K, val: HodEmailRuleInput[K]) => setV((o) => ({ ...o, [k]: val }));
  const ev = HOD_EMAIL_EVENTS.find((e) => e.id === v.event);
  const isState = ev?.kind === "state";
  const save = () =>
    start(async () => {
      const r = await saveHodEmailRule(id, v);
      if (!r.success) return showActionError(r.error);
      toast.success(id ? "Email alert saved" : "Email alert created");
      onDone();
      router.refresh();
    });
  const test = () =>
    start(async () => {
      const r = await testHodEmailRule(v);
      if (!r.success) return showActionError(r.error);
      if (!r.data.tasks) toast.info("Nothing matches right now (changes are counted from the last 7 days), so nothing was sent.");
      else toast.success(`Test sent to you with ${r.data.tasks} task${r.data.tasks === 1 ? "" : "s"}${r.data.emailed ? " by email and in the app" : " in the app (email is off)"}.`);
    });
  return (
    <section className="space-y-4 rounded-lg border border-border p-3 sm:p-4">
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Alert name" required>
          <input value={v.name} onChange={(e) => set("name", e.target.value)} maxLength={120} placeholder="e.g. Status changes for project owners" className={fieldClass} />
        </Field>
        <Field label="Module">
          <select value="tasks" disabled className={fieldClass}><option value="tasks">Leadership Action Meeting: tasks</option></select>
        </Field>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <Field label="Send when" required>
          <select
            value={v.event}
            onChange={(e) => {
              const next = HOD_EMAIL_EVENTS.find((x) => x.id === e.target.value);
              setV((o) => ({ ...o, event: e.target.value, schedule: next?.kind === "state" && o.schedule.mode === "instant" ? { mode: "daily", time: "09:00" } : o.schedule }));
            }}
            className={fieldClass}
          >
            {HOD_EMAIL_EVENTS.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
          </select>
        </Field>
        {(v.event === "due_soon" || v.event === "due_soon_updated" || v.event === "no_update") && (
          <Field label={v.event === "no_update" ? "No update for (days)" : "Due within (days)"}>
            <input type="number" min={1} max={365} value={v.event_days ?? (v.event === "no_update" ? 7 : 3)} onChange={(e) => set("event_days", Number(e.target.value) || null)} className={fieldClass} />
          </Field>
        )}
        <Field label="Schedule" required>
          <select value={v.schedule.mode} onChange={(e) => set("schedule", { ...v.schedule, mode: e.target.value as HodEmailRuleInput["schedule"]["mode"], time: v.schedule.time || "09:00" })} className={fieldClass}>
            {!isState && <option value="instant">As it happens</option>}
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
          </select>
        </Field>
        {v.schedule.mode === "weekly" && (
          <Field label="Day">
            <select value={v.schedule.day ?? 1} onChange={(e) => set("schedule", { ...v.schedule, day: Number(e.target.value) })} className={fieldClass}>
              {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
          </Field>
        )}
        {v.schedule.mode !== "instant" && (
          <Field label="Time (India)">
            <input type="time" value={v.schedule.time || "09:00"} onChange={(e) => set("schedule", { ...v.schedule, time: e.target.value })} className={fieldClass} />
          </Field>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <MultiSelect label="Only these projects" hint="None picked: every project" options={projects} value={v.filters.projects || []} onChange={(x) => set("filters", { ...v.filters, projects: x })} />
        <MultiSelect label="Only these statuses" hint="None picked: every status" options={statuses.map((s) => ({ id: s, name: s }))} value={v.filters.statuses || []} onChange={(x) => set("filters", { ...v.filters, statuses: x })} />
        <MultiSelect label="Only these priorities" hint="None picked: every priority" options={priorities.map((s) => ({ id: s, name: s }))} value={v.filters.priorities || []} onChange={(x) => set("filters", { ...v.filters, priorities: x })} />
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2">
          <Checks label="Send to" options={[...HOD_EMAIL_RECIPIENTS]} value={v.recipients.roles || []} onChange={(x) => set("recipients", { ...v.recipients, roles: x })} />
          <label className="flex items-center gap-1.5 text-[13px] text-subtle">
            <input type="checkbox" checked={v.recipients.skip_actor !== false} onChange={(e) => set("recipients", { ...v.recipients, skip_actor: e.target.checked })} /> Don&apos;t send people their own changes
          </label>
        </div>
        <MultiSelect label="Also send to these people" hint="Only people with Leadership Action Meeting, for projects they can see" options={people} value={v.recipients.people || []} onChange={(x) => set("recipients", { ...v.recipients, people: x })} />
      </div>

      <Checks label="Task details in the email" options={[...HOD_EMAIL_FIELDS]} value={v.fields} onChange={(x) => set("fields", HOD_EMAIL_FIELDS.map((f) => f.id).filter((f) => x.includes(f)))} />

      <div className="grid gap-3">
        <Field label="Subject" required>
          <input value={v.subject} onChange={(e) => set("subject", e.target.value)} maxLength={200} className={fieldClass} />
        </Field>
        <Field label="Message" hint={`You can use ${HOD_EMAIL_PLACEHOLDERS.join(", ")}. The task list goes under the message.`}>
          <textarea value={v.body} onChange={(e) => set("body", e.target.value)} rows={4} maxLength={4000} className={`${fieldClass} h-auto py-2`} />
        </Field>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-1.5 text-[13.5px]">
          <input type="radio" name="hod-rule-channel" checked={v.channel === "both"} onChange={() => set("channel", "both")} /> Email and in-app
        </label>
        <label className="flex items-center gap-1.5 text-[13.5px]">
          <input type="radio" name="hod-rule-channel" checked={v.channel === "app"} onChange={() => set("channel", "app")} /> In-app only
        </label>
        <label className="flex items-center gap-1.5 text-[13.5px] font-medium">
          <input type="checkbox" checked={v.is_active} onChange={(e) => set("is_active", e.target.checked)} /> Alert is on
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={pending} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 sm:h-9">{pending ? "Working…" : id ? "Save alert" : "Create alert"}</button>
        <button type="button" onClick={test} disabled={pending} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] font-medium hover:bg-surface-hover disabled:opacity-50 sm:h-9">Send a test to me</button>
        <button type="button" onClick={onDone} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] sm:h-9">Cancel</button>
      </div>
    </section>
  );
}

/** Email alerts an admin builds: what to watch, which tasks, who gets it, what it shows, and when. */
export function EmailRules({ rules, people, projects, emailOn, ready }: { rules: HodEmailRule[]; people: HodPerson[]; projects: { id: string; name: string }[]; emailOn: boolean; ready: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<string | null>(null);
  if (!ready) return <p className="text-[13px] text-muted">Email alerts are not set up in the database yet.</p>;
  const toInput = (r: HodEmailRule): HodEmailRuleInput => ({ name: r.name, is_active: r.is_active, event: r.event, event_days: r.event_days, filters: r.filters || {}, recipients: r.recipients || {}, fields: r.fields || [], subject: r.subject, body: r.body, schedule: r.schedule, channel: r.channel });
  const loadZohoRules = () => {
    const existing = new Set(rules.map((r) => r.name.toLowerCase()));
    const missing = ZOHO_STARTER_RULES.filter((r) => !existing.has(r.name.toLowerCase()));
    if (!missing.length) {
      toast.info("All Zoho starter rules are already present.");
      return;
    }
    start(async () => {
      let added = 0;
      for (const rule of missing) {
        const res = await saveHodEmailRule(null, { ...rule, is_active: false });
        if (!res.success) return showActionError(res.error);
        added++;
      }
      toast.success(`Added ${added} Zoho rule${added === 1 ? "" : "s"} (all paused / OFF)`);
      router.refresh();
    });
  };
  const toggleRule = (r: HodEmailRule) => {
    start(async () => {
      const res = await saveHodEmailRule(r.id, { ...toInput(r), is_active: !r.is_active });
      if (!res.success) return showActionError(res.error);
      toast.success(r.is_active ? `${r.name} paused` : `${r.name} turned on`);
      router.refresh();
    });
  };
  return (
    <div className="space-y-3">
      <p className="rounded-md border border-warning-border bg-warning-soft px-3 py-2 text-[13px] font-medium text-warning-text">
        Safety default: All alerts, mail triggers, and notifications stay <strong>Paused (OFF)</strong> until you explicitly turn them on.
      </p>
      {!emailOn && <p className="rounded-md border border-border bg-surface-hover/40 px-3 py-2 text-[13px] text-subtle">Email is off for this module (Reminders section), so alerts go out in the app only until it is switched on.</p>}
      {!editing && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setEditing("new")} className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
            <Plus className="h-4 w-4" /> New email alert
          </button>
          <button type="button" disabled={pending} onClick={loadZohoRules} className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3.5 text-[13.5px] font-semibold text-heading hover:bg-surface-hover disabled:opacity-50 sm:h-9">
            Load Zoho rules (all OFF)
          </button>
        </div>
      )}
      {editing === "new" && <RuleForm id={null} initial={blank()} people={people} projects={projects} onDone={() => setEditing(null)} />}
      {rules.length === 0 && editing !== "new" && <p className="text-[13px] text-muted">No email alerts yet. Click &ldquo;Load Zoho rules (all OFF)&rdquo; to add the 8 standard rules paused.</p>}
      <ul className="space-y-2">
        {rules.map((r) =>
          editing === r.id ? (
            <li key={r.id}><RuleForm id={r.id} initial={toInput(r)} people={people} projects={projects} onDone={() => setEditing(null)} /></li>
          ) : (
            <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-semibold text-heading">{r.name}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${r.is_active ? "bg-success-soft text-success-text" : "bg-surface-hover text-muted"}`}>{r.is_active ? "On" : "Paused"}</span>
                </div>
                <p className="text-[12.5px] text-muted">
                  {HOD_EMAIL_EVENTS.find((e) => e.id === r.event)?.label} · {when(r)} · {r.channel === "app" ? "In-app only" : "Email and in-app"}
                  {r.last_run_at ? ` · last checked ${fmtDateTime(r.last_run_at)}, ${r.last_sent_count} sent` : ""}
                </p>
              </div>
              <button type="button" disabled={pending} onClick={() => toggleRule(r)} className={`inline-flex h-9 items-center rounded-md border px-3 text-[13px] font-medium ${r.is_active ? "border-border text-subtle hover:bg-surface-hover" : "border-primary text-primary hover:bg-primary/10"}`}>
                {r.is_active ? "Pause" : "Turn on"}
              </button>
              <button type="button" onClick={() => setEditing(r.id)} className="inline-flex h-9 items-center rounded-md border border-border px-3 text-[13px]">Edit</button>
              <button
                type="button"
                disabled={pending}
                onClick={async () => {
                  if (!(await confirmAction(`Remove the email alert "${r.name}"?`))) return;
                  start(async () => {
                    const res = await deleteHodEmailRule(r.id);
                    if (!res.success) return showActionError(res.error);
                    router.refresh();
                  });
                }}
                className="inline-flex h-9 items-center rounded-md border border-border px-3 text-[13px]"
              >
                Remove
              </button>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}
