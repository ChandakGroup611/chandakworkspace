"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Eye, Link2Off, Mail, Pause, Pencil, Play, Plus, Send, Trash2, X } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { confirmAction } from "@/components/ui/feedback/confirm";
import {
  deleteLiaisonReportSchedule,
  previewLiaisonReportSchedule,
  revokeLiaisonReportSnapshot,
  saveLiaisonReportSchedule,
  sendLiaisonReportSchedule,
  setLiaisonReportScheduleActive,
  type ScheduleInput,
  type ScheduleRow,
} from "@/lib/actions/liaison-reports";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, fieldClass, fmtDate, fmtDateTime } from "./bits";

type Preview = { subject: string; html: string; to: string[]; cc: string[] };

/** The email as it will look, in a frame so its own styles stay apart from the app's. */
function PreviewDialog({ preview, onClose }: { preview: Preview; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[92vh] w-[96vw] max-w-5xl flex-col gap-0 overflow-hidden border-border bg-surface p-0">
        <DialogHeader className="border-b border-border px-4 py-3">
          <DialogTitle>Email preview</DialogTitle>
          <div className="space-y-0.5 text-[12.5px] text-subtle">
            <p><span className="text-muted">Subject</span> {preview.subject}</p>
            <p><span className="text-muted">To</span> {preview.to.length ? preview.to.join(", ") : "No one yet"}</p>
            {preview.cc.length > 0 && <p><span className="text-muted">CC</span> {preview.cc.join(", ")}</p>}
          </div>
        </DialogHeader>
        <iframe title="Email preview" srcDoc={preview.html} sandbox="allow-popups allow-popups-to-escape-sandbox" className="h-[70vh] w-full flex-1 border-0 bg-sunken" />
        <p className="border-t border-border px-4 py-2 text-[12px] text-muted">Built from today&apos;s data. Nothing was sent.</p>
      </DialogContent>
    </Dialog>
  );
}

type Opt = { id: string; label: string };
type Lookups = { people: { id: string; name: string; email: string | null }[]; projects: Opt[]; cases: (Opt & { project_id: string })[] };

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const isCorporateEmail = (e: string) => EMAIL_RE.test(e) && e.toLowerCase().endsWith("@chandakgroup.com");

const blank = (): ScheduleInput => ({
  name: "",
  active: true,
  to: [],
  cc: [],
  frequency: "weekly",
  days: [1],
  day_of_month: 1,
  time: "09:00",
  filters: { project_ids: [], owner_ids: [], case_ids: [], include_closed: true },
  sections: {
    summary: true,
    stages: true,
    tasks: true,
    daily_tracker: true,
    extensions: true,
    performance: true,
    attach_excel: true,
  },
  tasks: { overdue: true, due_soon: true, open: false },
  link_view: "period",
});

function to12h(t: string): string {
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

function whenText(s: Pick<ScheduleInput, "frequency" | "days" | "day_of_month" | "time">): string {
  const at = to12h(s.time);
  if (s.frequency === "daily") return `Every day at ${at}`;
  if (s.frequency === "weekly") return `Every ${s.days.length === 7 ? "day" : s.days.map((d) => DAYS[d]).join(", ")} at ${at}`;
  return `On day ${s.day_of_month} of each month at ${at}`;
}

function whatText(s: ScheduleInput): string {
  const parts = [
    s.sections.daily_tracker && "daily tracker",
    s.sections.performance && "user performance",
    s.sections.extensions && "extensions & approvals",
    s.sections.summary && "milestones",
    s.sections.stages && "stages",
    s.sections.tasks && "tasks",
    s.sections.attach_excel && "Excel (.xlsx)",
  ].filter(Boolean);
  return parts.join(", ").replace(/^./, (c) => c.toUpperCase());
}

/* Chips with a picker: internal @chandakgroup.com Liaison people only. */
function EmailChips({ label, value, onChange, people }: { label: string; value: string[]; onChange: (v: string[]) => void; people: Lookups["people"] }) {
  const [text, setText] = useState("");
  const add = (raw: string) => {
    const list = raw.split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    const bad = list.filter((e) => !EMAIL_RE.test(e));
    if (bad.length) return void toast.error(`Not an email: ${bad.join(", ")}`);
    const external = list.filter((e) => !isCorporateEmail(e));
    if (external.length) return void toast.error(`Only @chandakgroup.com users are allowed in Liaison Tracker: ${external.join(", ")}`);
    onChange(Array.from(new Set([...value, ...list])));
    setText("");
  };
  const nameOf = (e: string) => people.find((p) => (p.email || "").toLowerCase() === e)?.name;
  const choices = people.filter((p) => p.email && isCorporateEmail(p.email) && !value.includes(p.email.toLowerCase()));
  return (
    <Field label={label} hint="Pick an internal @chandakgroup.com Liaison user, or type a @chandakgroup.com address and press Enter.">
      {value.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-1.5">
          {value.map((e) => (
            <li key={e} className="inline-flex items-center gap-1 rounded-full border border-border bg-sunken py-0.5 pl-3 pr-1 text-[12.5px]">
              <span>{nameOf(e) ? <>{nameOf(e)} <span className="text-muted">{e}</span></> : e}</span>
              <button type="button" aria-label={`Remove ${e}`} onClick={() => onChange(value.filter((x) => x !== e))} className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted hover:bg-surface-hover">
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <select aria-label={`Add a person to ${label}`} className={fieldClass} value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])}>
          <option value="">Add a person…</option>
          {choices.map((p) => (
            <option key={p.id} value={p.email!.toLowerCase()}>{p.name}</option>
          ))}
        </select>
        <input
          aria-label={`Type an email for ${label}`}
          className={fieldClass}
          value={text}
          placeholder="name@chandakgroup.com"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              if (text.trim()) add(text);
            }
          }}
          onBlur={() => text.trim() && add(text)}
        />
      </div>
    </Field>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 text-[13.5px]">
      <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** The week or month the emailed report covers, in the same words as the rule in emailedPeriod. */
function coversText(s: Pick<ScheduleInput, "frequency" | "days" | "day_of_month">): string {
  if (s.frequency === "monthly") return s.day_of_month <= 15 ? "Covers the month before." : "Covers the running month.";
  if (s.frequency === "daily") return "Covers the running week, Monday to Sunday.";
  const early = s.days.filter((d) => d >= 1 && d <= 3).length;
  if (early === s.days.length) return "Covers the week before, Monday to Sunday.";
  return early ? "Sent on Monday to Wednesday it covers the week before, on other days the running week." : "Covers the running week, Monday to Sunday.";
}

/** Which projects the report, its Excel file and its link hold. The link opens without a sign-in, so it holds no more than this. */
function ProjectPicker({ projects, value, some, onSome, onChange }: { projects: Opt[]; value: string[]; some: boolean; onSome: (v: boolean) => void; onChange: (ids: string[]) => void }) {
  // A project that was picked and then removed stays listed, so it can be unticked.
  const list = [...projects, ...value.filter((id) => !projects.some((p) => p.id === id)).map((id) => ({ id, label: "Removed project" }))];
  return (
    <fieldset className="space-y-2">
      <legend className="text-[13px] font-semibold text-foreground">Projects</legend>
      <div className="flex flex-wrap gap-x-6">
        {([[false, "All projects you can see"], [true, "Only the projects I pick"]] as const).map(([v, label]) => (
          <label key={label} className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 text-[13.5px]">
            <input
              type="radio"
              name="schedule-projects"
              className="h-4 w-4 accent-[var(--primary)]"
              checked={some === v}
              onChange={() => onSome(v)}
            />
            {label}
          </label>
        ))}
      </div>
      {some && (
        <div className="flex flex-wrap gap-x-6 border-l-2 border-border pl-3">
          {list.map((p) => (
            <Check key={p.id} label={p.label} checked={value.includes(p.id)} onChange={(on) => onChange(on ? [...value, p.id] : value.filter((x) => x !== p.id))} />
          ))}
        </div>
      )}
      <p className="text-[12.5px] text-muted">
        The report link opens without a sign-in for 30 days and holds only these projects.
      </p>
    </fieldset>
  );
}

function ScheduleForm({ initial, lookups, onDone }: { initial: ScheduleInput; lookups: Lookups; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState<ScheduleInput>(initial);
  const [previewing, startPreview] = useTransition();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [someProjects, setSomeProjects] = useState(initial.filters.project_ids.length > 0);
  /** The form as it is sent. Without a ticked project it is not sent, because an empty list means every project. */
  const ready = (): ScheduleInput | null => {
    if (someProjects && !f.filters.project_ids.length) {
      toast.error("Pick at least one project.");
      return null;
    }
    return someProjects ? f : { ...f, filters: { ...f.filters, project_ids: [] } };
  };
  const showPreview = () =>
    startPreview(async () => {
      const input = ready();
      if (!input) return;
      const res = await previewLiaisonReportSchedule(input);
      if (!res.success) return void toast.error(res.error);
      setPreview(res.data);
    });
  const set = (patch: Partial<ScheduleInput>) => setF((x) => ({ ...x, ...patch }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const input = ready();
    if (!input) return;
    start(async () => {
      const res = await saveLiaisonReportSchedule(input);
      if (!res.success) return void toast.error(res.error);
      toast.success(f.id ? "Schedule saved" : "Schedule added");
      onDone();
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <Field label="Name" required>
        <input className={fieldClass} value={f.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} placeholder="Weekly milestone report, Nashik projects" />
      </Field>

      <div className="space-y-4">
        <p className="text-[13px] font-semibold text-foreground">Who gets it</p>
        <EmailChips label="To" value={f.to} onChange={(to) => set({ to })} people={lookups.people} />
        <EmailChips label="CC" value={f.cc} onChange={(cc) => set({ cc })} people={lookups.people} />
      </div>

      <div className="space-y-3">
        <p className="text-[13px] font-semibold text-foreground">When</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Repeats">
            <select className={fieldClass} value={f.frequency} onChange={(e) => set({ frequency: e.target.value as ScheduleInput["frequency"] })}>
              <option value="daily">Every day</option>
              <option value="weekly">Every week</option>
              <option value="monthly">Every month</option>
            </select>
          </Field>
          {f.frequency === "monthly" && (
            <Field label="Day of the month" hint="Short months use their last day.">
              <select className={fieldClass} value={f.day_of_month} onChange={(e) => set({ day_of_month: Number(e.target.value) })}>
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Time (India time)">
            <input type="time" className={fieldClass} value={f.time} onChange={(e) => set({ time: e.target.value })} />
          </Field>
        </div>
        {f.frequency === "weekly" && (
          <div role="group" aria-label="Days of the week" className="flex flex-wrap gap-1.5">
            {DAYS.map((d, i) => {
              const on = f.days.includes(i);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set({ days: on ? f.days.filter((x) => x !== i) : [...f.days, i].sort() })}
                  className={`min-h-[40px] min-w-[52px] rounded-md border px-3 text-[13px] font-medium ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-subtle hover:bg-surface-hover"}`}
                >
                  {d}
                </button>
              );
            })}
          </div>
        )}
        <p className="text-[12.5px] text-muted">{whenText(f)}</p>
      </div>

      <ProjectPicker projects={lookups.projects} value={f.filters.project_ids} some={someProjects} onSome={setSomeProjects} onChange={(project_ids) => set({ filters: { ...f.filters, project_ids } })} />

      <div className="space-y-2">
        <p className="text-[13px] font-semibold text-foreground">What the email shows</p>
        <div className="flex flex-wrap gap-x-6">
          <Check label="Daily work tracker summary" checked={Boolean(f.sections.daily_tracker)} onChange={(daily_tracker) => set({ sections: { ...f.sections, daily_tracker } })} />
          <Check label="User performance &amp; workload" checked={Boolean(f.sections.performance)} onChange={(performance) => set({ sections: { ...f.sections, performance } })} />
          <Check label="Pending extensions &amp; approvals" checked={Boolean(f.sections.extensions)} onChange={(extensions) => set({ sections: { ...f.sections, extensions } })} />
          <Check label="Milestones with status and dates" checked={f.sections.summary} onChange={(summary) => set({ sections: { ...f.sections, summary } })} />
          <Check label="Stages of each milestone" checked={f.sections.stages} onChange={(stages) => set({ sections: { ...f.sections, stages } })} />
          <Check label="Tasks" checked={f.sections.tasks} onChange={(tasks) => set({ sections: { ...f.sections, tasks } })} />
          <Check label="Attach detailed Excel (.xlsx)" checked={Boolean(f.sections.attach_excel)} onChange={(attach_excel) => set({ sections: { ...f.sections, attach_excel } })} />
        </div>
        {f.sections.tasks && (
          <div className="flex flex-wrap gap-x-6 border-l-2 border-border pl-3">
            <Check label="Overdue" checked={f.tasks.overdue} onChange={(overdue) => set({ tasks: { ...f.tasks, overdue } })} />
            <Check label="Due in the next 7 days" checked={f.tasks.due_soon} onChange={(due_soon) => set({ tasks: { ...f.tasks, due_soon } })} />
            <Check label="All other open tasks" checked={f.tasks.open} onChange={(open) => set({ tasks: { ...f.tasks, open } })} />
          </div>
        )}
        <Field
          label="See Report opens"
          hint={f.link_view === "period" ? `${coversText(f)} The email also shows a short table of each project's numbers.` : "The page has all tabs. This one opens first."}
        >
          <select
            id="schedule-link-view"
            name="link_view"
            className={`${fieldClass} sm:w-72`}
            value={f.link_view || "timeline"}
            onChange={(e) => set({ link_view: e.target.value as ScheduleInput["link_view"] })}
          >
            <option value="period">{f.frequency === "monthly" ? "Monthly report" : "Weekly report"}</option>
            <option value="timeline">Project timeline</option>
            <option value="daily-tracker">Activity report</option>
            <option value="dashboard">Dashboard</option>
            <option value="list">Milestones list</option>
            <option value="performance">User performance &amp; workload</option>
          </select>
        </Field>
      </div>

      <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
        <AppButton type="button" variant="ghost" onClick={onDone} disabled={pending}>Cancel</AppButton>
        <AppButton type="button" variant="secondary" onClick={showPreview} isLoading={previewing} disabled={pending} leftIcon={<Eye className="h-4 w-4" />}>Preview email</AppButton>
        <AppButton type="submit" isLoading={pending}>{f.id ? "Save schedule" : "Add schedule"}</AppButton>
      </div>
      {preview && <PreviewDialog preview={preview} onClose={() => setPreview(null)} />}
    </form>
  );
}

export function ReportSchedulesClient({ schedules, me, lookups }: { schedules: ScheduleRow[]; me: { email: string; name: string }; lookups: Lookups }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<ScheduleInput | null>(null);
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);

  const run = (fn: () => Promise<{ success: boolean; error?: string }>, msg: string) =>
    start(async () => {
      const res = await fn();
      if (!res.success) return void toast.error(res.error || "Something went wrong.");
      toast.success(msg);
      router.refresh();
    });

  const projectName = (id: string) => lookups.projects.find((p) => p.id === id)?.label || "Removed project";

  if (editing) {
    return (
      <div className="rounded-lg border border-border p-4">
        <p className="mb-4 text-[14px] font-semibold text-foreground">{editing.id ? "Edit schedule" : "New schedule"}</p>
        <ScheduleForm initial={editing} lookups={lookups} onDone={() => setEditing(null)} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-muted">Milestones, stages and tasks sent by email on a schedule, to the people you pick in To and CC.</p>
        <AppButton onClick={() => setEditing(blank())} leftIcon={<Plus className="h-4 w-4" />}>New schedule</AppButton>
      </div>

      {schedules.length === 0 && (
        <div className="rounded-lg border border-border bg-sunken/50">
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <Mail className="h-8 w-8 text-muted" />
            <p className="text-[14px] font-medium text-foreground">No email reports yet</p>
            <p className="max-w-md text-[13px] text-muted">Set up a report of milestones, stages and tasks, pick who gets it in To and CC, and it goes out on its own at the time you pick.</p>
          </div>
        </div>
      )}

      {schedules.map((s) => {
        const last = s.history[0];
        return (
          <div key={s.id} className="rounded-lg border border-border p-3">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[15px] font-semibold text-foreground">{s.name}</p>
                  <span className={`rounded-md border px-2 py-0.5 text-[12px] font-medium ${s.active ? "border-[var(--status-closed-border)] bg-[var(--status-closed-soft)] text-[var(--status-closed-text)]" : "border-[var(--status-not-started-border)] bg-[var(--status-not-started-soft)] text-[var(--status-not-started-text)]"}`}>
                    {s.active ? "Active" : "Paused"}
                  </span>
                </div>
                <p className="text-[13px] text-subtle">{whenText(s)} · {whatText(s)}</p>
                <p className="text-[13px] text-subtle">
                  To {s.to.join(", ")}
                  {s.cc.length > 0 && <> · CC {s.cc.join(", ")}</>}
                </p>
                <p className="text-[12.5px] text-muted">
                  {s.filters.project_ids.length ? s.filters.project_ids.map(projectName).join(", ") : "All projects"}
                </p>
                <p className="text-[12.5px] text-muted">
                  {s.next_send ? `Next: ${fmtDate(s.next_send.slice(0, 10))}, ${to12h(s.next_send.slice(11))}` : "Not scheduled"}
                  {last && (
                    <>
                      {" · "}
                      <span className={last.ok ? "" : "text-[var(--status-behind-text)]"}>
                        Last {last.kind === "test" ? "test" : "send"} {fmtDateTime(last.at)} {last.ok ? "sent" : "failed"}
                      </span>
                    </>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 lg:justify-end">
                <AppButton
                  size="sm"
                  variant="secondary"
                  disabled={pending}
                  leftIcon={<Eye className="h-3.5 w-3.5" />}
                  onClick={() =>
                    start(async () => {
                      const res = await previewLiaisonReportSchedule({ ...s });
                      if (!res.success) return void toast.error(res.error);
                      setPreview(res.data);
                    })
                  }
                >
                  Preview
                </AppButton>
                <AppButton size="sm" variant="secondary" disabled={pending} leftIcon={<Send className="h-3.5 w-3.5" />} onClick={() => run(() => sendLiaisonReportSchedule(s.id, "test"), `Test sent to ${me.email}`)}>
                  Send test to me
                </AppButton>
                <AppButton
                  size="sm"
                  variant="secondary"
                  disabled={pending}
                  leftIcon={<Mail className="h-3.5 w-3.5" />}
                  onClick={async () => {
                    if (await confirmAction({ title: "Send now?", description: `This emails the report to ${s.to.length + s.cc.length} ${s.to.length + s.cc.length === 1 ? "person" : "people"} now. The next scheduled send still goes out as usual.`, confirmLabel: "Send now" }))
                      run(() => sendLiaisonReportSchedule(s.id, "now"), "Report sent");
                  }}
                >
                  Send now
                </AppButton>
                <AppButton size="sm" variant="ghost" disabled={pending} leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditing({ ...s })}>
                  Edit
                </AppButton>
                <AppButton size="sm" variant="ghost" disabled={pending} leftIcon={s.active ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />} onClick={() => run(() => setLiaisonReportScheduleActive(s.id, !s.active), s.active ? "Schedule paused" : "Schedule resumed")}>
                  {s.active ? "Pause" : "Resume"}
                </AppButton>
                <AppButton
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                  onClick={async () => {
                    if (await confirmAction({ title: "Delete this schedule?", description: `"${s.name}" stops and its history goes. This can't be undone.`, confirmLabel: "Delete", tone: "danger" }))
                      run(() => deleteLiaisonReportSchedule(s.id), "Schedule deleted");
                  }}
                >
                  Delete
                </AppButton>
              </div>
            </div>
            {s.history.length > 0 && (
              <div className="mt-3 border-t border-border pt-2">
                <button type="button" className="min-h-[36px] text-[12.5px] font-medium text-primary hover:underline" onClick={() => setHistoryOf(historyOf === s.id ? null : s.id)}>
                  {historyOf === s.id ? "Hide history" : `History (${s.history.length})`}
                </button>
                {historyOf === s.id && (
                  <div className="mt-1 overflow-x-auto rounded-lg border border-border">
                    <table className="w-full text-[13px]">
                      <thead className="bg-sunken text-left text-[12px] text-subtle">
                        <tr>
                          <th className="px-3 py-2 font-medium">When</th>
                          <th className="px-3 py-2 font-medium">Kind</th>
                          <th className="px-3 py-2 font-medium">People</th>
                          <th className="px-3 py-2 font-medium">Result</th>
                          <th className="px-3 py-2 text-right font-medium">Report link</th>
                        </tr>
                      </thead>
                      <tbody>
                        {s.history.map((h, i) => (
                          <tr key={`${h.at}-${i}`} className="border-t border-border">
                            <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmtDateTime(h.at)}</td>
                            <td className="px-3 py-2">{h.kind === "test" ? "Test" : h.kind === "now" ? "Sent by hand" : "Scheduled"}</td>
                            <td className="px-3 py-2 tabular-nums">{h.recipients}</td>
                            <td className={`px-3 py-2 ${h.ok ? "" : "text-[var(--status-behind-text)]"}`}>{h.ok ? "Sent" : h.error || "Failed"}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right">
                              {h.revoked_at ? (
                                <span className="inline-block rounded-full border border-border bg-sunken px-2 py-0.5 text-[11.5px] font-medium text-muted">
                                  Revoked
                                </span>
                              ) : h.snapshot_token && h.ok ? (
                                <AppButton
                                  size="sm"
                                  variant="ghost"
                                  disabled={pending}
                                  leftIcon={<Link2Off className="h-3.5 w-3.5" />}
                                  onClick={async () => {
                                    if (
                                      await confirmAction({
                                        title: "Revoke this report link?",
                                        description:
                                          "Anyone holding the link from this email will immediately see 'Report link expired or unavailable'. This can't be undone.",
                                        confirmLabel: "Revoke link",
                                        tone: "danger",
                                      })
                                    ) {
                                      run(
                                        () => revokeLiaisonReportSnapshot(s.id, h.snapshot_token!),
                                        "Report link revoked"
                                      );
                                    }
                                  }}
                                >
                                  Revoke link
                                </AppButton>
                              ) : (
                                <span className="text-muted">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      {preview && <PreviewDialog preview={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}
