"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "react-toastify";
import { ArrowLeft, ArrowRight, Plus, X } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { InlineAlert } from "@/components/ui/feedback/States";
import { createLiaisonTask, updateLiaisonTask, type LiaisonLookups, type TaskInput } from "@/lib/actions/liaison";
import { PRIORITIES, REMINDERS, REPEAT_RULES, TASK_STATUSES, TASK_TYPES, type ChecklistItem, type LiaisonTask } from "@/lib/liaison/constants";
import { todayIST, addDaysYYYYMMDD } from "@/lib/utils/date-utils";
import { extractDateExtension } from "@/lib/utils/date-extension";
import { Field, fieldClass, fmtDate } from "./bits";

type SectionId = "basic" | "where" | "people" | "schedule" | "details";
const SECTIONS: { id: SectionId; label: string }[] = [
  { id: "basic", label: "Basic information" },
  { id: "where", label: "Location" },
  { id: "people", label: "People" },
  { id: "schedule", label: "Schedule" },
  { id: "details", label: "Checklist & files" },
];

function Panel({ children }: { children: React.ReactNode }) {
  return <div className="animate-in fade-in duration-150">{children}</div>;
}

function SummaryRow({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="text-[13px]">
      <div className="text-[12px] text-muted">{label}</div>
      <div className={`mt-0.5 break-words font-medium ${muted ? "text-muted" : "text-foreground"}`}>{value}</div>
    </div>
  );
}

type FormState = Required<Omit<TaskInput, "estimated_hours" | "expected_cost">> & { estimated_hours: string; expected_cost: string };

function fromTask(t: LiaisonTask | null, defaults: Partial<TaskInput>, me: string): FormState {
  const today = todayIST();
  return {
    title: t?.title ?? "",
    description: t?.description ?? "",
    task_type: t?.task_type ?? "Authority visit",
    priority: t?.priority ?? "Medium",
    status: t?.status ?? "Open",
    project_id: t?.project_id ?? defaults.project_id ?? "",
    sub_project_id: t?.sub_project_id ?? "",
    case_id: t?.case_id ?? defaults.case_id ?? "",
    stage_id: t?.stage_id ?? defaults.stage_id ?? "",
    authority_id: t?.authority_id ?? "",
    contact_id: t?.contact_id ?? "",
    owner_id: t?.owner_id ?? me,
    co_owner_ids: t?.co_owner_ids ?? [],
    watcher_ids: t?.watcher_ids ?? [],
    reviewer_id: t?.reviewer_id ?? "",
    start_date: t?.start_date ?? today,
    due_date: t?.due_date ?? addDaysYYYYMMDD(today, 3) ?? today,
    due_time: t?.due_time ?? "",
    reminder: t?.reminder ?? "1 day before, 9:00 am",
    repeat_rule: t?.repeat_rule ?? "Does not repeat",
    estimated_hours: t?.estimated_hours != null ? String(t.estimated_hours) : "",
    depends_on_task_id: t?.depends_on_task_id ?? "",
    needs_approval: t?.needs_approval ?? false,
    expected_outcome: t?.expected_outcome ?? "",
    location: t?.location ?? "",
    expected_cost: t?.expected_cost != null ? String(t.expected_cost) : "",
    tags: t?.tags ?? [],
    checklist: t?.checklist ?? [],
    linked_documents: t?.linked_documents ?? [],
  };
}

export function TaskForm({
  lookups,
  task,
  me,
  defaults = {},
  dependencyOptions,
  approvalMandatory = false,
  canRemoveApproval = true,
}: {
  lookups: LiaisonLookups;
  task: LiaisonTask | null;
  me: string;
  defaults?: Partial<TaskInput>;
  dependencyOptions: { id: string; label: string; project_id: string }[];
  /** Settings say every task needs approval before it is done. */
  approvalMandatory?: boolean;
  /** False when this person may not take the approval step off (only approvers can). */
  canRemoveApproval?: boolean;
}) {
  const router = useRouter();
  const [f, setF] = useState<FormState>(() => fromTask(task, defaults, me));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [newItem, setNewItem] = useState("");
  const [newTag, setNewTag] = useState("");
  const [newDoc, setNewDoc] = useState("");
  const [section, setSection] = useState<SectionId>("basic");

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((p) => ({ ...p, [k]: v }));

  const subProjects = useMemo(() => lookups.subProjects.filter((s) => s.project_id === f.project_id), [lookups.subProjects, f.project_id]);
  const cases = useMemo(() => lookups.cases.filter((c) => c.project_id === f.project_id), [lookups.cases, f.project_id]);
  const stages = useMemo(() => lookups.stages.filter((s) => s.case_id === f.case_id), [lookups.stages, f.case_id]);
  const contacts = useMemo(() => lookups.contacts.filter((c) => c.authority_id === f.authority_id), [lookups.contacts, f.authority_id]);
  const deps = useMemo(() => dependencyOptions.filter((d) => d.project_id === f.project_id && d.id !== task?.id), [dependencyOptions, f.project_id, task?.id]);
  const people = lookups.people;

  const extInfo = extractDateExtension(task);
  const isAlreadyExtended = Boolean(extInfo?.isExtended);
  const dueMoved = !isAlreadyExtended && !!task && task.due_date !== f.due_date;
  const reopening = !!task && task.status === "Done" && f.status !== "Done";
  const approvalOn = approvalMandatory || f.needs_approval;
  // Done needs an approved task when approval applies; the server checks this too.
  const doneLocked = approvalOn && task?.status !== "Done" && task?.approval_status !== "Approved";
  const statusOpts = TASK_STATUSES.filter((x) => x !== "Done" || !doneLocked);

  const toggleIn = (k: "co_owner_ids" | "watcher_ids", id: string) =>
    set(k, f[k].includes(id) ? f[k].filter((x) => x !== id) : [...f[k], id]);

  function sectionProblems(): { section: SectionId; message: string }[] {
    const out: { section: SectionId; message: string }[] = [];
    if (!f.title.trim()) out.push({ section: "basic", message: "Add a title." });
    if (!f.project_id) out.push({ section: "where", message: "Choose a project." });
    if (!f.owner_id) out.push({ section: "people", message: "Choose an owner." });
    if (approvalOn && !f.reviewer_id) out.push({ section: "people", message: "Choose a reviewer. This task needs approval before it is done." });
    if (!f.due_date) out.push({ section: "schedule", message: "Choose a due date." });
    if (f.start_date && f.due_date && f.due_date < f.start_date) out.push({ section: "schedule", message: "The due date cannot be before the start date." });
    if ((dueMoved || reopening) && !reason.trim()) out.push({ section: "schedule", message: dueMoved ? "Give a reason for changing the due date." : "Give a reason for reopening this task." });
    return out;
  }
  const firstProblem = () => sectionProblems()[0] || null;
  const problemSections = new Set(sectionProblems().map((x) => x.section));
  const sectionIndex = SECTIONS.findIndex((x) => x.id === section);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const problem = firstProblem();
    if (problem) {
      setSection(problem.section);
      return setError(problem.message);
    }

    const payload: TaskInput = {
      ...f,
      needs_approval: approvalOn,
      estimated_hours: f.estimated_hours === "" ? null : Number(f.estimated_hours),
      expected_cost: f.expected_cost === "" ? null : Number(f.expected_cost),
    };
    setSaving(true);
    const res = task ? await updateLiaisonTask(task.id, payload, reason) : await createLiaisonTask(payload);
    setSaving(false);
    if (!res.success) return setError(res.error);
    if (task) {
      toast.success("Task saved");
      router.push(`/liaison/tasks/${task.id}`);
    } else {
      const created = res.data as { id: string; task_no: number };
      toast.success(`Task T-${created.task_no} added`);
      router.push(`/liaison/tasks/${created.id}`);
    }
    router.refresh();
  }

  const select = (value: string, onChange: (v: string) => void, options: { id: string; label: string }[], empty?: string, disabled?: boolean) => (
    <select className={fieldClass} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
      {empty !== undefined && <option value="">{empty}</option>}
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  );
  const plain = (list: readonly string[]) => list.map((x) => ({ id: x, label: x }));
  const personOpts = people.map((p) => ({ id: p.id, label: p.department ? `${p.name} · ${p.department}` : p.name }));

  const projectName = lookups.projects.find((p) => p.id === f.project_id)?.name;
  const ownerName = people.find((p) => p.id === f.owner_id)?.name;
  const authorityName = lookups.authorities.find((a) => a.id === f.authority_id)?.name;

  return (
    <form onSubmit={save} className="pb-24 lg:pb-0" noValidate>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
          <div role="tablist" aria-label="Task sections" className="flex flex-wrap gap-1 border-b border-border px-2 sm:px-3">
            {SECTIONS.map((sec) => {
              const active = sec.id === section;
              const bad = problemSections.has(sec.id) && error;
              return (
                <button
                  key={sec.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSection(sec.id)}
                  className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13.5px] font-medium ${active ? "border-primary text-foreground" : "border-transparent text-muted hover:text-foreground"}`}
                >
                  {bad && <span className="h-1.5 w-1.5 rounded-full bg-danger" aria-hidden />}
                  {sec.label}
                </button>
              );
            })}
          </div>

          <div className="p-4 sm:p-5">
      {error && <div className="mb-4"><InlineAlert tone="danger">{error}</InlineAlert></div>}

      {section === "basic" && (
      <Panel>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Title" required className="sm:col-span-2">
            <input className={fieldClass} value={f.title} maxLength={200} onChange={(e) => set("title", e.target.value)} placeholder="Visit MTNL Corporate for the rent fixation letter" autoFocus={!task} />
          </Field>
          <Field label="Task type" required>
            {select(f.task_type, (v) => set("task_type", v), plain(TASK_TYPES))}
          </Field>
          <Field label="Priority" required>
            {select(f.priority, (v) => set("priority", v), plain(PRIORITIES))}
          </Field>
          {task && (
            <Field label="Status">
              {select(f.status, (v) => set("status", v), plain(statusOpts))}
            </Field>
          )}
          <Field label="Description" className="sm:col-span-2">
            <textarea className={`${fieldClass.replace("h-10", "").replace("sm:h-9", "")} min-h-[88px] py-2`} value={f.description || ""} onChange={(e) => set("description", e.target.value)} placeholder="What needs to happen, and anything the person visiting should know" />
          </Field>
          <Field label="Expected outcome" className="sm:col-span-2" hint="What counts as done, such as 'Signed acknowledgement of the request letter'">
            <input className={fieldClass} value={f.expected_outcome || ""} onChange={(e) => set("expected_outcome", e.target.value)} />
          </Field>
        </div>
      </Panel>
      )}

      {section === "where" && (
      <Panel>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Project" required>
            {select(f.project_id, (v) => setF((p) => ({ ...p, project_id: v, sub_project_id: "", case_id: "", stage_id: "", depends_on_task_id: "" })), lookups.projects.map((p) => ({ id: p.id, label: `${p.code} · ${p.name}` })), "Choose a project")}
          </Field>
          <Field label="Sub-project">
            {select(f.sub_project_id || "", (v) => set("sub_project_id", v), subProjects.map((s) => ({ id: s.id, label: s.name })), subProjects.length ? "None" : "No sub-projects", !subProjects.length)}
          </Field>
          <Field label="Linked milestone">
            {select(f.case_id || "", (v) => setF((p) => ({ ...p, case_id: v, stage_id: "" })), cases.map((c) => ({ id: c.id, label: `${c.case_no} · ${c.title}` })), cases.length ? "Not linked" : "No milestones in this project", !cases.length)}
          </Field>
          <Field label="Linked stage">
            {select(f.stage_id || "", (v) => set("stage_id", v), stages.map((s) => ({ id: s.id, label: `${s.seq}. ${s.name}` })), f.case_id ? "Not linked" : "Choose a milestone first", !stages.length)}
          </Field>
          <Field label="Authority">
            {select(f.authority_id || "", (v) => setF((p) => ({ ...p, authority_id: v, contact_id: "" })), lookups.authorities.map((a) => ({ id: a.id, label: a.name })), "None")}
          </Field>
          <Field label="Authority contact">
            {select(f.contact_id || "", (v) => set("contact_id", v), contacts.map((c) => ({ id: c.id, label: c.designation ? `${c.name} · ${c.designation}` : c.name })), f.authority_id ? (contacts.length ? "None" : "No contacts saved") : "Choose an authority first", !contacts.length)}
          </Field>
          <Field label="Location" className="sm:col-span-2" hint="Office, floor or address for a visit">
            <input className={fieldClass} value={f.location || ""} onChange={(e) => set("location", e.target.value)} />
          </Field>
        </div>
      </Panel>
      )}

      {section === "people" && (
      <Panel>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Owner" required hint="Only people with Liaison Tracker access are listed">
            {select(f.owner_id, (v) => set("owner_id", v), personOpts, "Choose an owner")}
          </Field>
          <Field label="Reviewer" required={approvalOn} hint={approvalOn ? "Approves the task before it can be done" : undefined}>
            {select(f.reviewer_id || "", (v) => set("reviewer_id", v), personOpts.filter((p) => p.id !== f.owner_id), "None")}
          </Field>
          <PeoplePicker label="Co-owners" ids={f.co_owner_ids} people={people.filter((p) => p.id !== f.owner_id)} onToggle={(id) => toggleIn("co_owner_ids", id)} />
          <PeoplePicker label="Watchers" ids={f.watcher_ids} people={people} onToggle={(id) => toggleIn("watcher_ids", id)} />
        </div>
      </Panel>
      )}

      {section === "schedule" && (
      <Panel>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={isAlreadyExtended ? "Original start date" : "Start date"}>
            <input
              type="date"
              disabled={isAlreadyExtended || Boolean(task?.id && task?.start_date)}
              className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-60`}
              value={isAlreadyExtended ? (extInfo?.originalStartDate || f.start_date || "") : (f.start_date || "")}
              onChange={(e) => set("start_date", e.target.value)}
            />
          </Field>
          <Field label={isAlreadyExtended ? "Original due date" : "Due date"} required>
            <input
              type="date"
              disabled={isAlreadyExtended || Boolean(task?.id && task?.due_date)}
              className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-60`}
              value={isAlreadyExtended ? (extInfo?.originalEndDate || f.due_date) : f.due_date}
              min={f.start_date || undefined}
              onChange={(e) => set("due_date", e.target.value)}
            />
          </Field>
          <Field label="Due time">
            <input type="time" className={fieldClass} value={f.due_time || ""} onChange={(e) => set("due_time", e.target.value)} />
          </Field>
          <Field label="Reminder">{select(f.reminder, (v) => set("reminder", v), plain(REMINDERS))}</Field>
          <Field label="Repeat">{select(f.repeat_rule, (v) => set("repeat_rule", v), plain(REPEAT_RULES))}</Field>
          <Field label="Estimated hours">
            <input type="number" min={0} step={0.5} inputMode="decimal" className={fieldClass} value={f.estimated_hours} onChange={(e) => set("estimated_hours", e.target.value)} />
          </Field>
          <Field label="Depends on" className="sm:col-span-2" hint="This task waits until that one is done">
            {select(f.depends_on_task_id || "", (v) => set("depends_on_task_id", v), deps.map((d) => ({ id: d.id, label: d.label })), "Nothing")}
          </Field>
          <Field label="Expected cost (₹)" hint="Fees, stamp duty or deposits">
            <input type="number" min={0} step={1} inputMode="numeric" className={fieldClass} value={f.expected_cost} onChange={(e) => set("expected_cost", e.target.value)} />
          </Field>
        </div>
        <label className="mt-3 flex items-center gap-2 text-[13.5px] text-foreground">
          <input type="checkbox" className="h-4 w-4" checked={approvalOn} disabled={approvalMandatory || (!!task?.needs_approval && !canRemoveApproval)} onChange={(e) => set("needs_approval", e.target.checked)} />
          Needs internal approval before it is done
        </label>
        {approvalMandatory && <p className="mt-1 text-[12.5px] text-muted">Approval is required for every task in Liaison settings.</p>}
        {isAlreadyExtended && extInfo && (
          <div className="mt-3 rounded-lg border border-warning-border bg-warning-soft/35 px-3 py-2 text-xs text-warning-text">
            Extended by +{extInfo.extendedDays} {extInfo.extendedDays === 1 ? "day" : "days"} to{" "}
            <strong>{extInfo.extendedEndDate ? fmtDate(extInfo.extendedEndDate) : "—"}</strong>.
            Use <strong>Extend due date</strong> on the task page.
          </div>
        )}
        {(dueMoved || reopening) && (
          <div className="mt-4 rounded-lg border border-warning-border bg-warning-soft p-3">
            <Field label={dueMoved ? "Why is the due date moving?" : "Why is this task reopening?"} required hint="Saved in this task's audit log">
              <input className={fieldClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Authority asked us to come back after the board meeting" />
            </Field>
          </div>
        )}
      </Panel>
      )}

      {section === "details" && (
      <Panel>
        <div className="space-y-4">
          <div>
            <p className="mb-1 text-[12px] font-medium text-subtle">Checklist</p>
            <ul className="space-y-1.5">
              {f.checklist.map((c: ChecklistItem, i: number) => (
                <li key={i} className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-[13.5px]">
                  <input type="checkbox" className="h-4 w-4" checked={c.done} onChange={() => set("checklist", f.checklist.map((x, j) => (j === i ? { ...x, done: !x.done } : x)))} aria-label={`Mark ${c.text}`} />
                  <span className={`flex-1 ${c.done ? "text-muted line-through" : ""}`}>{c.text}</span>
                  <button type="button" className="text-muted hover:text-danger-text" onClick={() => set("checklist", f.checklist.filter((_, j) => j !== i))} aria-label={`Remove ${c.text}`}>
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
            <AddRow value={newItem} setValue={setNewItem} placeholder="Carry the original request letter and 2 copies" onAdd={() => { if (newItem.trim()) { set("checklist", [...f.checklist, { text: newItem.trim(), done: false }]); setNewItem(""); } }} label="Add item" />
          </div>
          <div>
            <p className="mb-1 text-[12px] font-medium text-subtle">Tags</p>
            <Chips items={f.tags} onRemove={(t) => set("tags", f.tags.filter((x) => x !== t))} />
            <AddRow value={newTag} setValue={setNewTag} placeholder="Rent, Deposit, Follow-up" onAdd={() => { const t = newTag.trim(); if (t && !f.tags.includes(t)) set("tags", [...f.tags, t]); setNewTag(""); }} label="Add tag" />
          </div>
          <div>
            <p className="mb-1 text-[12px] font-medium text-subtle">Linked documents</p>
            <Chips items={f.linked_documents} onRemove={(t) => set("linked_documents", f.linked_documents.filter((x) => x !== t))} />
            <AddRow value={newDoc} setValue={setNewDoc} placeholder="Request letter to MHADA, inward no. 4471" onAdd={() => { const t = newDoc.trim(); if (t && !f.linked_documents.includes(t)) set("linked_documents", [...f.linked_documents, t]); setNewDoc(""); }} label="Add document" />
          </div>
        </div>
      </Panel>
      )}
          </div>

          <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2 border-t border-border bg-surface p-3 lg:static lg:rounded-b-xl lg:px-5 lg:!pb-3" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 12px)" }}>
            <AppButton type="button" variant="outline" className="h-10" disabled={sectionIndex === 0} onClick={() => setSection(SECTIONS[Math.max(0, sectionIndex - 1)].id)} leftIcon={<ArrowLeft className="h-4 w-4" />}>
              <span className="hidden sm:inline">Back</span>
            </AppButton>
            <div className="flex-1" />
            <Link href={task ? `/liaison/tasks/${task.id}` : "/liaison/tasks"} className="inline-flex h-10 items-center justify-center rounded-md border border-border-active bg-surface px-3 text-[13.5px] font-semibold text-foreground sm:px-4">
              Cancel
            </Link>
            {sectionIndex < SECTIONS.length - 1 && (
              <AppButton type="button" variant="outline" className="h-10" onClick={() => setSection(SECTIONS[sectionIndex + 1].id)} rightIcon={<ArrowRight className="h-4 w-4" />}>
                Next
              </AppButton>
            )}
            <AppButton type="submit" isLoading={saving} className="h-10">
              {task ? "Save changes" : "Add task"}
            </AppButton>
          </div>
        </div>

        <aside className="hidden lg:block">
          <div className="sticky top-4 space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
            <h2 className="text-[15px] font-semibold text-heading">Summary</h2>
            <SummaryRow label="Title" value={f.title.trim() || "Not added yet"} muted={!f.title.trim()} />
            <SummaryRow label="Type and priority" value={`${f.task_type} · ${f.priority}`} />
            <SummaryRow label="Project" value={projectName || "Not chosen"} muted={!projectName} />
            <SummaryRow label="Authority" value={authorityName || "—"} />
            <SummaryRow label="Owner" value={ownerName || "Not chosen"} muted={!ownerName} />
            <SummaryRow label="Due" value={f.due_date ? `${fmtDate(f.due_date)}${f.due_time ? `, ${f.due_time}` : ""}` : "Not set"} muted={!f.due_date} />
            <SummaryRow label="Checklist" value={f.checklist.length ? `${f.checklist.length} item${f.checklist.length > 1 ? "s" : ""}` : "—"} />
            <div className="border-t border-border pt-3 text-[13px]">
              {problemSections.size ? (
                <button type="button" className="text-left text-warning-text hover:underline" onClick={() => { const pr = firstProblem(); if (pr) setSection(pr.section); }}>
                  {firstProblem()?.message}
                </button>
              ) : (
                <span className="text-success-text">Ready to save</span>
              )}
            </div>
          </div>
        </aside>
      </div>
    </form>
  );
}

function PeoplePicker({ label, ids, people, onToggle }: { label: string; ids: string[]; people: { id: string; name: string; department: string | null }[]; onToggle: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const shown = people.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase())).slice(0, 30);
  return (
    <div
      className="flex flex-col gap-1"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <span className="text-[12px] font-medium text-subtle">{label}</span>
      <Chips items={people.filter((p) => ids.includes(p.id)).map((p) => p.name)} onRemove={(name) => { const p = people.find((x) => x.name === name); if (p) onToggle(p.id); }} />
      <input
        className={fieldClass}
        value={q}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        placeholder="Search or pick people"
        aria-label={`Search ${label.toLowerCase()}`}
      />
      {(open || q) && (
        <ul className="max-h-40 overflow-y-auto rounded-md border border-border">
          {shown.length === 0 && <li className="px-3 py-2 text-[13px] text-muted">No one matches</li>}
          {shown.map((p) => (
            <li key={p.id}>
              <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13.5px] hover:bg-surface-hover" onClick={() => { onToggle(p.id); setQ(""); }}>
                <input type="checkbox" readOnly checked={ids.includes(p.id)} className="h-4 w-4" tabIndex={-1} />
                {p.name}
                {p.department && <span className="text-[12px] text-muted">· {p.department}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Chips({ items, onRemove }: { items: string[]; onRemove: (t: string) => void }) {
  if (!items.length) return null;
  return (
    <div className="mb-2 flex flex-wrap gap-1.5">
      {items.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-full bg-sunken px-2.5 py-1 text-[12.5px] text-foreground">
          {t}
          <button type="button" onClick={() => onRemove(t)} aria-label={`Remove ${t}`} className="text-muted hover:text-danger-text">
            <X className="h-3.5 w-3.5" />
          </button>
        </span>
      ))}
    </div>
  );
}

function AddRow({ value, setValue, placeholder, onAdd, label }: { value: string; setValue: (v: string) => void; placeholder: string; onAdd: () => void; label: string }) {
  return (
    <div className="mt-1.5 flex gap-2">
      <input
        className={fieldClass}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onAdd();
          }
        }}
      />
      <AppButton type="button" variant="secondary" onClick={onAdd} leftIcon={<Plus className="h-4 w-4" />}>
        Add
      </AppButton>
    </div>
  );
}
