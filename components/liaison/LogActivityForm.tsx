"use client";

import React, { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowLeft, Lock, Plus, Trash2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { InlineAlert } from "@/components/ui/feedback/States";
import { createDailyActivity } from "@/lib/actions/liaison-daily";
import {
  TASK_TYPES,
  diffCalendarDays,
  type LiaisonTaskPriorityMaster,
  type LiaisonTaskStatusMaster,
} from "@/lib/liaison/constants";
import { Field, fieldClass, fmtDate } from "./bits";

function addDays(iso: string, delta: number): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export interface LogActivityFormProps {
  today: string;
  currentUserId: string;
  projects: { id: string; code: string; name: string }[];
  subProjects: { id: string; project_id: string; name: string }[];
  authorities: { id: string; name: string }[];
  cases: { id: string; case_no: string; title: string; project_id: string }[];
  stages: { id: string; case_id: string; seq: number; name: string }[];
  statuses: LiaisonTaskStatusMaster[];
  priorities: LiaisonTaskPriorityMaster[];
  people: { id: string; name: string; roleCode: string | null; projectIds: string[] | null }[];
}

export function LogActivityForm(props: LogActivityFormProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const defaultPriority = props.priorities.find((p) => p.is_default) || props.priorities[0];
  const defaultStatus = props.statuses.find((s) => s.is_default) || props.statuses[0];
  const initSlaDays = Math.max(1, defaultPriority?.default_sla_days || 2);

  const [workLink, setWorkLink] = useState<"milestone" | "project">("milestone");
  const [title, setTitle] = useState("");
  const [taskType, setTaskType] = useState<string>(TASK_TYPES[0]);
  const [priorityId, setPriorityId] = useState(defaultPriority?.id || "");
  const [statusId, setStatusId] = useState(defaultStatus?.id || "");
  const [description, setDescription] = useState("");
  const [projectId, setProjectId] = useState(props.projects[0]?.id || "");
  const [subProjectId, setSubProjectId] = useState("");
  const [authorityId, setAuthorityId] = useState("");
  const [caseId, setCaseId] = useState("");
  const [stageId, setStageId] = useState("");
  const [ownerId, setOwnerId] = useState(
    props.people.find((p) => p.id === props.currentUserId && (!p.projectIds || p.projectIds.includes(props.projects[0]?.id || "")))?.id ||
      props.people.find((p) => !p.projectIds || p.projectIds.includes(props.projects[0]?.id || ""))?.id ||
      ""
  );
  const [coOwnerId, setCoOwnerId] = useState("");
  // Work log date is locked to today; the server also forces today.
  const logDate = props.today;
  const [firstHalfLog, setFirstHalfLog] = useState("");
  const [secondHalfLog, setSecondHalfLog] = useState("");
  const [startDate, setStartDate] = useState(props.today);
  const [dueDate, setDueDate] = useState(addDays(props.today, initSlaDays - 1));
  const [subtasks, setSubtasks] = useState<{ title: string; owner_id: string }[]>([]);

  const scopedPeople = useMemo(
    () => props.people.filter((p) => !p.projectIds || !projectId || p.projectIds.includes(projectId)),
    [props.people, projectId]
  );

  const filteredSubProjects = useMemo(
    () => props.subProjects.filter((sp) => sp.project_id === projectId),
    [props.subProjects, projectId]
  );

  const filteredCases = useMemo(
    () => props.cases.filter((c) => c.project_id === projectId),
    [props.cases, projectId]
  );

  const filteredStages = useMemo(
    () => props.stages.filter((s) => s.case_id === caseId),
    [props.stages, caseId]
  );

  const slaDays = Math.max(1, diffCalendarDays(startDate, dueDate) + 1);

  function handleProjectChange(nextProjectId: string) {
    setProjectId(nextProjectId);
    setSubProjectId("");
    setCaseId("");
    setStageId("");
    const validPeople = props.people.filter((p) => !p.projectIds || p.projectIds.includes(nextProjectId));
    if (ownerId && !validPeople.some((u) => u.id === ownerId)) {
      setOwnerId(validPeople[0]?.id || "");
    }
    if (coOwnerId && !validPeople.some((u) => u.id === coOwnerId)) {
      setCoOwnerId("");
    }
  }

  function handlePriorityChange(nextPrioId: string) {
    setPriorityId(nextPrioId);
    const pr = props.priorities.find((p) => p.id === nextPrioId);
    if (pr && startDate) {
      setDueDate(addDays(startDate, Math.max(1, pr.default_sla_days) - 1));
    }
  }

  function handleStartDateChange(nextStart: string) {
    setStartDate(nextStart);
    const pr = props.priorities.find((p) => p.id === priorityId);
    if (pr && nextStart) {
      setDueDate(addDays(nextStart, Math.max(1, pr.default_sla_days) - 1));
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) return setError("Enter an activity title.");
    if (!projectId) return setError("Choose a project.");
    if (!ownerId) return setError("Choose an owner.");
    if (!startDate || !dueDate || dueDate < startDate) return setError("Due date cannot be before start date.");

    start(async () => {
      const res = await createDailyActivity({
        title: title.trim(),
        description: description.trim() || undefined,
        task_type: taskType,
        project_id: projectId,
        sub_project_id: subProjectId || null,
        authority_id: authorityId || null,
        case_id: workLink === "milestone" && caseId ? caseId : null,
        stage_id: workLink === "milestone" && stageId ? stageId : null,
        owner_id: ownerId,
        co_owner_id: coOwnerId || null,
        status_id: statusId || null,
        priority_id: priorityId || null,
        start_date: startDate,
        due_date: dueDate,
        log_date: logDate,
        first_half_log: firstHalfLog.trim() || undefined,
        second_half_log: secondHalfLog.trim() || undefined,
        subtasks: subtasks.filter((s) => s.title.trim()).map((s) => ({ title: s.title.trim(), owner_id: s.owner_id || ownerId })),
      });
      if (!res.success) return setError(res.error);
      toast.success(`Activity logged as T-${res.data.task_no}`);
      router.push(`/liaison/daily-tracker?date=${logDate}`);
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} noValidate className="w-full space-y-6 rounded-xl border border-border bg-surface p-5 shadow-sm sm:p-6">
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <h2 className="text-[15px] font-semibold text-heading">1. Basic information</h2>
          <div role="radiogroup" aria-label="Work link type" className="inline-flex rounded-lg border border-border bg-sunken p-0.5">
            {(["milestone", "project"] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                role="radio"
                aria-checked={workLink === kind}
                onClick={() => {
                  setWorkLink(kind);
                  if (kind === "project") {
                    setCaseId("");
                    setStageId("");
                  }
                }}
                className={`min-h-9 rounded-md px-3.5 text-[13px] font-medium transition-colors ${
                  workLink === kind ? "bg-primary text-primary-foreground shadow-sm" : "text-subtle hover:text-foreground"
                }`}
              >
                {kind === "milestone" ? "Milestone task" : "Project task"}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Activity title" required className="sm:col-span-2">
            <input
              className={fieldClass}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Follow up with authority on CFO approval"
            />
          </Field>
          <Field label="Activity type" required>
            <select className={fieldClass} value={taskType} onChange={(e) => setTaskType(e.target.value)}>
              {TASK_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </Field>
          <Field label="Priority" required>
            <select className={fieldClass} value={priorityId} onChange={(e) => handlePriorityChange(e.target.value)}>
              {props.priorities.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.default_sla_days}d SLA)</option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select className={fieldClass} value={statusId} onChange={(e) => setStatusId(e.target.value)}>
              {props.statuses.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Description" className="sm:col-span-2 lg:col-span-3">
            <textarea
              className={`${fieldClass.replace("h-10", "").replace("sm:h-9", "")} min-h-[76px] py-2`}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Activity context, docket reference, or notes..."
            />
          </Field>
        </div>
      </section>

      <section className="space-y-4 border-t border-border pt-5">
        <h2 className="text-[15px] font-semibold text-heading">2. Project &amp; milestone</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Project" required>
            <select className={fieldClass} value={projectId} onChange={(e) => handleProjectChange(e.target.value)}>
              {props.projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Sub-project">
            <select className={fieldClass} value={subProjectId} onChange={(e) => setSubProjectId(e.target.value)}>
              <option value="">None</option>
              {filteredSubProjects.map((sp) => (
                <option key={sp.id} value={sp.id}>{sp.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Authority">
            <select className={fieldClass} value={authorityId} onChange={(e) => setAuthorityId(e.target.value)}>
              <option value="">None</option>
              {props.authorities.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </Field>
          {workLink === "milestone" && (
            <>
              <Field label="Milestone">
                <select
                  className={fieldClass}
                  value={caseId}
                  onChange={(e) => {
                    setCaseId(e.target.value);
                    setStageId("");
                  }}
                >
                  <option value="">None</option>
                  {filteredCases.map((c) => (
                    <option key={c.id} value={c.id}>{c.case_no} · {c.title}</option>
                  ))}
                </select>
              </Field>
              <Field label="Stage" className="sm:col-span-2 lg:col-span-2">
                <select className={fieldClass} value={stageId} disabled={!caseId} onChange={(e) => setStageId(e.target.value)}>
                  <option value="">{caseId ? "Whole milestone (no single stage)" : "Select a milestone first"}</option>
                  {filteredStages.map((s) => (
                    <option key={s.id} value={s.id}>Step {s.seq} · {s.name}</option>
                  ))}
                </select>
              </Field>
            </>
          )}
        </div>
      </section>

      <section className="space-y-4 border-t border-border pt-5">
        <h2 className="text-[15px] font-semibold text-heading">3. People &amp; work date</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Primary owner" required>
            <select className={fieldClass} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
              {scopedPeople.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Co-owner">
            <select className={fieldClass} value={coOwnerId} onChange={(e) => setCoOwnerId(e.target.value)}>
              <option value="">None</option>
              {scopedPeople.filter((u) => u.id !== ownerId).map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Work log date" required>
            <div
              aria-readonly="true"
              title="Work log date is always today and cannot be changed"
              className="flex h-10 cursor-not-allowed items-center justify-between gap-2 rounded-md border border-border bg-sunken px-3 text-[13.5px] font-medium tabular-nums text-heading sm:h-9"
            >
              <span>{fmtDate(logDate)} · Today</span>
              <Lock className="h-3.5 w-3.5 text-muted" aria-hidden />
            </div>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="1st half of the day">
            <textarea
              className={`${fieldClass.replace("h-10", "").replace("sm:h-9", "")} min-h-[76px] py-2`}
              value={firstHalfLog}
              maxLength={2000}
              onChange={(e) => setFirstHalfLog(e.target.value)}
              placeholder="Work done in the morning, up to lunch"
            />
          </Field>
          <Field label="2nd half of the day">
            <textarea
              className={`${fieldClass.replace("h-10", "").replace("sm:h-9", "")} min-h-[76px] py-2`}
              value={secondHalfLog}
              maxLength={2000}
              onChange={(e) => setSecondHalfLog(e.target.value)}
              placeholder="Work done after lunch, to end of day"
            />
          </Field>
        </div>
      </section>

      <section className="space-y-4 border-t border-border pt-5">
        <h2 className="text-[15px] font-semibold text-heading">4. Schedule &amp; SLA</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Start date" required>
            <input type="date" className={fieldClass} value={startDate} onChange={(e) => handleStartDateChange(e.target.value)} />
          </Field>
          <Field label="Due date" required>
            <input type="date" className={fieldClass} min={startDate} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <Field label="Planned SLA window">
            <div className="flex h-10 items-center rounded-md border border-border bg-sunken px-3 text-[13.5px] font-semibold tabular-nums text-heading sm:h-9">
              {slaDays} calendar day{slaDays === 1 ? "" : "s"}
            </div>
          </Field>
        </div>
      </section>

      <section className="space-y-3 border-t border-border pt-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-heading">5. Sub-tasks ({subtasks.length})</h2>
          <AppButton
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setSubtasks((prev) => [...prev, { title: "", owner_id: ownerId }])}
            leftIcon={<Plus className="h-3.5 w-3.5" />}
          >
            Add sub-task
          </AppButton>
        </div>
        {subtasks.length > 0 && (
          <div className="space-y-2">
            {subtasks.map((st, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-12 sm:items-center">
                <input
                  className={`${fieldClass} sm:col-span-7`}
                  value={st.title}
                  onChange={(e) => setSubtasks((p) => p.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))}
                  placeholder={`Sub-task ${idx + 1} title...`}
                />
                <select
                  className={`${fieldClass} sm:col-span-4`}
                  value={st.owner_id}
                  onChange={(e) => setSubtasks((p) => p.map((x, i) => (i === idx ? { ...x, owner_id: e.target.value } : x)))}
                >
                  {scopedPeople.map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </select>
                <div className="flex justify-end sm:col-span-1">
                  <AppButton
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSubtasks((p) => p.filter((_, i) => i !== idx))}
                    aria-label="Remove sub-task"
                    leftIcon={<Trash2 className="h-3.5 w-3.5 text-danger-text" />}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border pt-4">
        <Link href="/liaison/daily-tracker">
          <AppButton type="button" variant="secondary" leftIcon={<ArrowLeft className="h-4 w-4" />}>
            Cancel
          </AppButton>
        </Link>
        <AppButton type="submit" variant="primary" isLoading={pending}>
          Save activity
        </AppButton>
      </div>
    </form>
  );
}
