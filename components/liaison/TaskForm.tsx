"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "react-toastify";
import { ArrowLeft, Plus, X } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { InlineAlert } from "@/components/ui/feedback/States";
import { createLiaisonTask, updateLiaisonTask, type LiaisonLookups, type TaskInput } from "@/lib/actions/liaison";
import { PRIORITIES, REMINDERS, REPEAT_RULES, TASK_STATUSES, TASK_TYPES, type ChecklistItem, type LiaisonTask } from "@/lib/liaison/constants";
import { todayIST, addDaysYYYYMMDD } from "@/lib/utils/date-utils";
import { extractDateExtension } from "@/lib/utils/date-extension";
import { Field, fieldClass, fmtDate } from "./bits";
import { ReminderScheduler } from "./ReminderScheduler";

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

  useEffect(() => {
    if (task || !defaults.case_id) return;
    const ms = lookups.cases.find((c) => c.id === defaults.case_id) || null;
    if (!ms) return;
    const st = defaults.stage_id ? lookups.stages.find((s) => s.id === defaults.stage_id) || null : null;
    const start = st?.planned_start?.slice(0, 10) || ms.start_date?.slice(0, 10) || null;
    const end = st?.planned_end?.slice(0, 10) || ms.end_date?.slice(0, 10) || ms.target_date?.slice(0, 10) || null;
    const rangeTxt = start && end ? ` (${fmtDate(start)} → ${fmtDate(end)})` : "";
    setF((p) => ({
      ...p,
      ...(start ? { start_date: start } : {}),
      ...(end ? { due_date: end } : {}),
      ...(!p.title.trim() ? { title: st ? `${ms.title} — ${st.name}` : ms.title } : {}),
      ...(!(p.description || "").trim()
        ? {
            description: st
              ? `Work required under Milestone "${ms.title}", Stage "${st.name}"${rangeTxt}.`
              : `Work required under Milestone "${ms.title}"${rangeTxt}.`,
          }
        : {}),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const selectedCase = useMemo(
    () => lookups.cases.find((c) => c.id === f.case_id) || null,
    [lookups.cases, f.case_id]
  );
  const selectedStage = useMemo(
    () => lookups.stages.find((s) => s.id === f.stage_id) || null,
    [lookups.stages, f.stage_id]
  );
  const parentBounds = useMemo(() => {
    if (selectedStage && (selectedStage.planned_start || selectedStage.planned_end)) {
      return {
        kind: "Stage" as const,
        label: `${selectedStage.seq}. ${selectedStage.name}`,
        start: selectedStage.planned_start ? selectedStage.planned_start.slice(0, 10) : null,
        end: selectedStage.planned_end ? selectedStage.planned_end.slice(0, 10) : null,
      };
    }
    if (selectedCase && (selectedCase.start_date || selectedCase.end_date || selectedCase.target_date)) {
      const end = selectedCase.end_date || selectedCase.target_date || null;
      return {
        kind: "Milestone" as const,
        label: `${selectedCase.case_no} · ${selectedCase.title}`,
        start: selectedCase.start_date ? selectedCase.start_date.slice(0, 10) : null,
        end: end ? end.slice(0, 10) : null,
      };
    }
    return null;
  }, [selectedCase, selectedStage]);

  const dateOutOfBounds = useMemo(() => {
    if (!parentBounds) return false;
    if (parentBounds.start && f.start_date && f.start_date < parentBounds.start) return true;
    if (parentBounds.end && f.start_date && f.start_date > parentBounds.end) return true;
    if (parentBounds.start && f.due_date && f.due_date < parentBounds.start) return true;
    if (parentBounds.end && f.due_date && f.due_date > parentBounds.end) return true;
    return false;
  }, [parentBounds, f.start_date, f.due_date]);

  function applyParentDefaults(caseId: string, stageId: string) {
    const ms = lookups.cases.find((c) => c.id === caseId) || null;
    const st = lookups.stages.find((s) => s.id === stageId) || null;
    const start = st?.planned_start?.slice(0, 10) || ms?.start_date?.slice(0, 10) || null;
    const end = st?.planned_end?.slice(0, 10) || ms?.end_date?.slice(0, 10) || ms?.target_date?.slice(0, 10) || null;
    setF((p) => {
      const next = { ...p, case_id: caseId, stage_id: stageId };
      if (!task && start) next.start_date = start;
      if (!task && end) next.due_date = end;
      if (!task && ms && !p.title.trim()) {
        next.title = st ? `${ms.title} — ${st.name}` : ms.title;
      }
      if (!task && ms && !(p.description || "").trim()) {
        const rangeTxt = start && end ? ` (${fmtDate(start)} → ${fmtDate(end)})` : "";
        next.description = st
          ? `Work required under Milestone "${ms.title}", Stage "${st.name}"${rangeTxt}.`
          : `Work required under Milestone "${ms.title}"${rangeTxt}.`;
      }
      return next;
    });
  }

  function firstProblem(): string | null {
    if (!f.title.trim()) return "Add a title.";
    if (!f.project_id) return "Choose a project.";
    if (!f.owner_id) return "Choose an owner.";
    if (approvalOn && !f.reviewer_id) return "Choose a reviewer. This task needs approval before it is done.";
    if (!f.due_date) return "Choose a due date.";
    if (f.start_date && f.due_date && f.due_date < f.start_date) return "The due date cannot be before the start date.";
    if (parentBounds && dateOutOfBounds) {
      return `Task dates must stay within parent ${parentBounds.kind} (${parentBounds.start ? fmtDate(parentBounds.start) : "—"} → ${parentBounds.end ? fmtDate(parentBounds.end) : "—"}).`;
    }
    if ((dueMoved || reopening) && !reason.trim()) {
      return dueMoved ? "Give a reason for changing the due date." : "Give a reason for reopening this task.";
    }
    return null;
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const problem = firstProblem();
    if (problem) return setError(problem);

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

  return (
    <form onSubmit={save} noValidate className="w-full space-y-5 rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      {/* Basic information */}
      <section className="space-y-3">
        <div className="border-b border-border pb-2.5">
          <h2 className="text-[15px] font-semibold text-heading">Basic information</h2>
        </div>
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-12">
          <Field label="Title" required className="sm:col-span-2 lg:col-span-6">
            <input
              className={fieldClass}
              value={f.title}
              maxLength={200}
              onChange={(e) => set("title", e.target.value)}
              placeholder="Visit MTNL Corporate for the rent fixation letter"
              autoFocus={!task}
            />
          </Field>
          <Field label="Task type" required className={task ? "lg:col-span-2" : "lg:col-span-3"}>
            {select(f.task_type, (v) => set("task_type", v), plain(TASK_TYPES))}
          </Field>
          <Field label="Priority" required className={task ? "lg:col-span-2" : "lg:col-span-3"}>
            {select(f.priority, (v) => set("priority", v), plain(PRIORITIES))}
          </Field>
          {task && (
            <Field label="Status" className="lg:col-span-2">
              {select(f.status, (v) => set("status", v), plain(statusOpts))}
            </Field>
          )}
          <Field label="Description" className="sm:col-span-2 lg:col-span-6">
            <textarea
              rows={2}
              className={`${fieldClass.replace("h-10", "").replace("sm:h-9", "")} min-h-[54px] py-1.5`}
              value={f.description || ""}
              onChange={(e) => set("description", e.target.value)}
              placeholder="What needs to happen, and anything the assignee should know"
            />
          </Field>
          <Field label="Expected outcome" className="sm:col-span-2 lg:col-span-6" hint="What counts as done, e.g. signed acknowledgement">
            <textarea
              rows={2}
              className={`${fieldClass.replace("h-10", "").replace("sm:h-9", "")} min-h-[54px] py-1.5`}
              value={f.expected_outcome || ""}
              onChange={(e) => set("expected_outcome", e.target.value)}
              placeholder="Signed acknowledgement of request letter"
            />
          </Field>
        </div>
      </section>

      {/* Project, milestone & authority */}
      <section className="space-y-3 border-t border-border pt-4">
        <h2 className="text-[15px] font-semibold text-heading">Project, milestone &amp; authority</h2>
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Project" required>
            {select(
              f.project_id,
              (v) => setF((p) => ({ ...p, project_id: v, sub_project_id: "", case_id: "", stage_id: "", depends_on_task_id: "" })),
              lookups.projects.map((p) => ({ id: p.id, label: `${p.code} · ${p.name}` })),
              "Choose a project"
            )}
          </Field>
          <Field label="Sub-project">
            {select(
              f.sub_project_id || "",
              (v) => set("sub_project_id", v),
              subProjects.map((s) => ({ id: s.id, label: s.name })),
              subProjects.length ? "None" : "No sub-projects",
              !subProjects.length
            )}
          </Field>
          <Field label="Linked milestone">
            {select(
              f.case_id || "",
              (v) => applyParentDefaults(v, ""),
              cases.map((c) => ({ id: c.id, label: `${c.case_no} · ${c.title}` })),
              cases.length ? "Not linked" : "No milestones in this project",
              !cases.length
            )}
          </Field>
          <Field label="Linked stage">
            {select(
              f.stage_id || "",
              (v) => applyParentDefaults(f.case_id || "", v),
              stages.map((s) => ({ id: s.id, label: `${s.seq}. ${s.name}` })),
              f.case_id ? "Not linked" : "Choose a milestone first",
              !stages.length
            )}
          </Field>
          <Field label="Authority">
            {select(f.authority_id || "", (v) => setF((p) => ({ ...p, authority_id: v, contact_id: "" })), lookups.authorities.map((a) => ({ id: a.id, label: a.name })), "None")}
          </Field>
          <Field label="Authority contact">
            {select(
              f.contact_id || "",
              (v) => set("contact_id", v),
              contacts.map((c) => ({ id: c.id, label: c.designation ? `${c.name} · ${c.designation}` : c.name })),
              f.authority_id ? (contacts.length ? "None" : "No contacts saved") : "Choose an authority first",
              !contacts.length
            )}
          </Field>
          <Field label="Location" className="sm:col-span-2" hint="Office, floor or address for a visit">
            <input className={fieldClass} value={f.location || ""} onChange={(e) => set("location", e.target.value)} />
          </Field>
        </div>
      </section>

      {/* People & approval */}
      <section className="space-y-3 border-t border-border pt-4">
        <h2 className="text-[15px] font-semibold text-heading">People &amp; approval</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Owner" required hint="Only Liaison Tracker users are listed">
            {select(f.owner_id, (v) => set("owner_id", v), personOpts, "Choose an owner")}
          </Field>
          <Field label="Reviewer" required={approvalOn} hint={approvalOn ? "Approves the task before it can be done" : undefined}>
            {select(f.reviewer_id || "", (v) => set("reviewer_id", v), personOpts.filter((p) => p.id !== f.owner_id), "None")}
          </Field>
          <PeoplePicker label="Co-owners" ids={f.co_owner_ids} people={people.filter((p) => p.id !== f.owner_id)} onToggle={(id) => toggleIn("co_owner_ids", id)} />
          <PeoplePicker label="Watchers" ids={f.watcher_ids} people={people} onToggle={(id) => toggleIn("watcher_ids", id)} />
        </div>
        <div className="space-y-1">
          <label className="inline-flex cursor-pointer items-center gap-2 text-[13.5px] text-foreground">
            <input
              type="checkbox"
              className="h-4 w-4 accent-primary"
              checked={approvalOn}
              disabled={approvalMandatory || (!!task?.needs_approval && !canRemoveApproval)}
              onChange={(e) => set("needs_approval", e.target.checked)}
            />
            Needs internal approval before it is done
          </label>
          {approvalMandatory && <p className="text-[12.5px] text-muted">Approval is required for every task in Liaison settings.</p>}
        </div>
      </section>

      {/* Schedule, dependencies & cost */}
      <section className="space-y-3 border-t border-border pt-4">
        <h2 className="text-[15px] font-semibold text-heading">Schedule, dependencies &amp; cost</h2>
        {parentBounds && (parentBounds.start || parentBounds.end) && (
          <InlineAlert tone={dateOutOfBounds ? "danger" : "info"}>
            {dateOutOfBounds
              ? `Dates must stay inside parent ${parentBounds.kind} "${parentBounds.label}" (${parentBounds.start ? fmtDate(parentBounds.start) : "—"} → ${parentBounds.end ? fmtDate(parentBounds.end) : "—"}).`
              : `Auto-bounded by parent ${parentBounds.kind} "${parentBounds.label}" (${parentBounds.start ? fmtDate(parentBounds.start) : "—"} → ${parentBounds.end ? fmtDate(parentBounds.end) : "—"}).`}
          </InlineAlert>
        )}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
          <Field label="Reminder">
            <ReminderScheduler value={f.reminder} onChange={(v) => set("reminder", v)} />
          </Field>
          <Field label="Repeat">{select(f.repeat_rule, (v) => set("repeat_rule", v), plain(REPEAT_RULES))}</Field>
          <Field label="Estimated hours">
            <input type="number" min={0} step={0.5} inputMode="decimal" className={fieldClass} value={f.estimated_hours} onChange={(e) => set("estimated_hours", e.target.value)} />
          </Field>
          <Field label="Expected cost (₹)" hint="Fees, stamp duty or deposits">
            <input type="number" min={0} step={1} inputMode="numeric" className={fieldClass} value={f.expected_cost} onChange={(e) => set("expected_cost", e.target.value)} />
          </Field>
          <Field label="Depends on" hint="This task waits until that one is done">
            {select(f.depends_on_task_id || "", (v) => set("depends_on_task_id", v), deps.map((d) => ({ id: d.id, label: d.label })), "Nothing")}
          </Field>
        </div>

        {isAlreadyExtended && extInfo && (
          <div className="rounded-lg border border-warning-border bg-warning-soft/35 px-3 py-2 text-xs text-warning-text">
            Extended by +{extInfo.extendedDays} {extInfo.extendedDays === 1 ? "day" : "days"} to{" "}
            <strong>{extInfo.extendedEndDate ? fmtDate(extInfo.extendedEndDate) : "—"}</strong>. Use <strong>Extend due date</strong> on the task page.
          </div>
        )}
        {(dueMoved || reopening) && (
          <div className="rounded-lg border border-warning-border bg-warning-soft p-3">
            <Field label={dueMoved ? "Why is the due date moving?" : "Why is this task reopening?"} required hint="Saved in this task's audit log">
              <input className={fieldClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Authority asked us to come back after the board meeting" />
            </Field>
          </div>
        )}
      </section>

      {/* Checklist, tags & linked documents */}
      <section className="space-y-3 border-t border-border pt-4">
        <h2 className="text-[15px] font-semibold text-heading">Checklist, tags &amp; linked documents</h2>
        <div className="grid gap-4 lg:grid-cols-3">
          <div>
            <p className="mb-1 text-[12px] font-medium text-subtle">Checklist</p>
            <ul className="space-y-1.5">
              {f.checklist.map((c: ChecklistItem, i: number) => (
                <li key={i} className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-[13.5px]">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={c.done}
                    onChange={() => set("checklist", f.checklist.map((x, j) => (j === i ? { ...x, done: !x.done } : x)))}
                    aria-label={`Mark ${c.text}`}
                  />
                  <span className={`flex-1 ${c.done ? "text-muted line-through" : ""}`}>{c.text}</span>
                  <button type="button" className="text-muted hover:text-danger-text" onClick={() => set("checklist", f.checklist.filter((_, j) => j !== i))} aria-label={`Remove ${c.text}`}>
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
            <AddRow
              value={newItem}
              setValue={setNewItem}
              placeholder="Original request + 2 copies"
              onAdd={() => {
                if (newItem.trim()) {
                  set("checklist", [...f.checklist, { text: newItem.trim(), done: false }]);
                  setNewItem("");
                }
              }}
              label="Add item"
            />
          </div>
          <div>
            <p className="mb-1 text-[12px] font-medium text-subtle">Tags</p>
            <Chips items={f.tags} onRemove={(t) => set("tags", f.tags.filter((x) => x !== t))} />
            <AddRow
              value={newTag}
              setValue={setNewTag}
              placeholder="Rent, Deposit"
              onAdd={() => {
                const t = newTag.trim();
                if (t && !f.tags.includes(t)) set("tags", [...f.tags, t]);
                setNewTag("");
              }}
              label="Add tag"
            />
          </div>
          <div>
            <p className="mb-1 text-[12px] font-medium text-subtle">Linked documents</p>
            <Chips items={f.linked_documents} onRemove={(t) => set("linked_documents", f.linked_documents.filter((x) => x !== t))} />
            <AddRow
              value={newDoc}
              setValue={setNewDoc}
              placeholder="MHADA letter #4471"
              onAdd={() => {
                const t = newDoc.trim();
                if (t && !f.linked_documents.includes(t)) set("linked_documents", [...f.linked_documents, t]);
                setNewDoc("");
              }}
              label="Add document"
            />
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border pt-4">
        <Link href={task ? `/liaison/tasks/${task.id}` : "/liaison/tasks"}>
          <AppButton type="button" variant="secondary" leftIcon={<ArrowLeft className="h-4 w-4" />}>
            Cancel
          </AppButton>
        </Link>
        <AppButton type="submit" variant="primary" isLoading={saving}>
          {task ? "Save changes" : "Add task"}
        </AppButton>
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
