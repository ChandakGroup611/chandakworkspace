"use client";

import React, { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowLeft, Copy, Lock, Plus, Trash2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { InlineAlert } from "@/components/ui/feedback/States";
import { createDailyActivitiesBatch, createDailyActivity } from "@/lib/actions/liaison-daily";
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
  const [entryMode, setEntryMode] = useState<"single" | "sheet">("single");

  type BatchDraftRow = {
    key: string;
    workLink: "milestone" | "project";
    title: string;
    taskType: string;
    projectId: string;
    subProjectId: string;
    authorityId: string;
    caseId: string;
    stageId: string;
    priorityId: string;
    statusId: string;
    ownerId: string;
    coOwnerId: string;
    startDate: string;
    dueDate: string;
    firstHalfLog: string;
    secondHalfLog: string;
    description: string;
  };
  const makeBatchRow = (seed?: Partial<BatchDraftRow>): BatchDraftRow => ({
    key: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    workLink: seed?.workLink || workLink,
    title: "",
    taskType: seed?.taskType || taskType,
    projectId: seed?.projectId || projectId,
    subProjectId: seed?.subProjectId || subProjectId,
    authorityId: seed?.authorityId || authorityId,
    caseId: seed?.caseId || "",
    stageId: seed?.stageId || "",
    priorityId: seed?.priorityId || priorityId,
    statusId: seed?.statusId || statusId,
    ownerId: seed?.ownerId || ownerId,
    coOwnerId: seed?.coOwnerId || coOwnerId,
    startDate: seed?.startDate || startDate,
    dueDate: seed?.dueDate || dueDate,
    firstHalfLog: "",
    secondHalfLog: "",
    description: "",
  });
  const [sheetRows, setSheetRows] = useState<BatchDraftRow[]>(() => [makeBatchRow()]);

  function submit(e: React.FormEvent, stayForAnother = false) {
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
      if (stayForAnother) {
        // Smart batch flow: clear activity text while keeping Project, Sub-project, Owner, Priority, Dates pre-filled.
        setTitle("");
        setDescription("");
        setFirstHalfLog("");
        setSecondHalfLog("");
        setSubtasks([]);
        return;
      }
      router.push(`/liaison/daily-tracker?date=${logDate}`);
      router.refresh();
    });
  }

  function submitSheet(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const active = sheetRows.filter((r) => r.title.trim());
    if (!active.length) return setError("Enter an activity title in at least one row.");
    start(async () => {
      const res = await createDailyActivitiesBatch(
        active.map((r) => ({
          title: r.title.trim(),
          description: r.description.trim() || undefined,
          task_type: r.taskType,
          project_id: r.projectId,
          sub_project_id: r.subProjectId || null,
          authority_id: r.authorityId || null,
          case_id: r.workLink === "milestone" && r.caseId ? r.caseId : null,
          stage_id: r.workLink === "milestone" && r.stageId ? r.stageId : null,
          owner_id: r.ownerId,
          co_owner_id: r.coOwnerId || null,
          status_id: r.statusId || null,
          priority_id: r.priorityId || null,
          start_date: r.startDate,
          due_date: r.dueDate,
          log_date: logDate,
          first_half_log: r.firstHalfLog.trim() || undefined,
          second_half_log: r.secondHalfLog.trim() || undefined,
        }))
      );
      if (!res.success) return setError(res.error);
      toast.success(`Saved ${res.data.created} activities (${res.data.taskNos.map((n) => `T-${n}`).join(", ")})`);
      router.push(`/liaison/daily-tracker?date=${logDate}`);
      router.refresh();
    });
  }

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

  if (entryMode === "sheet") {
    return (
      <form onSubmit={submitSheet} noValidate className="w-full space-y-4 rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div>
            <h2 className="text-[15px] font-semibold text-heading">Multi-row quick sheet · {fmtDate(logDate)}</h2>
            <p className="text-[12.5px] text-muted">Log multiple general or project activities at once across projects. All existing columns are preserved.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <AppButton type="button" size="sm" variant="outline" onClick={() => setEntryMode("single")}>
              Single activity form
            </AppButton>
            <AppButton
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setSheetRows((p) => [...p, makeBatchRow(p[p.length - 1])])}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
            >
              Add row
            </AppButton>
          </div>
        </div>
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="min-w-[1400px] w-full text-[12.5px]">
            <thead className="border-b border-border bg-sunken text-left text-[11.5px] font-semibold uppercase tracking-wide text-muted">
              <tr>
                <th className="px-2.5 py-2">#</th>
                <th className="px-2.5 py-2">Link</th>
                <th className="px-2.5 py-2">Activity title *</th>
                <th className="px-2.5 py-2">Type *</th>
                <th className="px-2.5 py-2">Project *</th>
                <th className="px-2.5 py-2">Sub-project</th>
                <th className="px-2.5 py-2">Milestone / Stage</th>
                <th className="px-2.5 py-2">Authority</th>
                <th className="px-2.5 py-2">Priority</th>
                <th className="px-2.5 py-2">Status</th>
                <th className="px-2.5 py-2">Owner / Co-owner</th>
                <th className="px-2.5 py-2">Start → Due</th>
                <th className="px-2.5 py-2">1st / 2nd Half Log &amp; Notes</th>
                <th className="px-2.5 py-2 text-right">Row</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sheetRows.map((row, idx) => {
                const rowSubs = props.subProjects.filter((sp) => sp.project_id === row.projectId);
                const rowCases = props.cases.filter((c) => c.project_id === row.projectId);
                const rowStages = props.stages.filter((s) => s.case_id === row.caseId);
                const rowPeople = props.people.filter((p) => !p.projectIds || !row.projectId || p.projectIds.includes(row.projectId));
                const upd = (patch: Partial<BatchDraftRow>) =>
                  setSheetRows((p) => p.map((x) => (x.key === row.key ? { ...x, ...patch } : x)));
                return (
                  <tr key={row.key} className="align-top">
                    <td className="px-2.5 py-2.5 font-mono text-muted">{idx + 1}</td>
                    <td className="px-2 py-2">
                      <select
                        className={`${fieldClass} w-28`}
                        value={row.workLink}
                        onChange={(e) => upd({ workLink: e.target.value as "milestone" | "project", caseId: "", stageId: "" })}
                      >
                        <option value="project">Project</option>
                        <option value="milestone">Milestone</option>
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <input
                        className={`${fieldClass} min-w-[200px]`}
                        value={row.title}
                        onChange={(e) => upd({ title: e.target.value })}
                        placeholder="General coordination / docket check..."
                      />
                    </td>
                    <td className="px-2 py-2">
                      <select className={`${fieldClass} w-32`} value={row.taskType} onChange={(e) => upd({ taskType: e.target.value })}>
                        {TASK_TYPES.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <select
                        className={`${fieldClass} w-36`}
                        value={row.projectId}
                        onChange={(e) => {
                          const pid = e.target.value;
                          const validPpl = props.people.filter((p) => !p.projectIds || p.projectIds.includes(pid));
                          upd({
                            projectId: pid,
                            subProjectId: "",
                            caseId: "",
                            stageId: "",
                            ownerId: validPpl.some((u) => u.id === row.ownerId) ? row.ownerId : validPpl[0]?.id || "",
                            coOwnerId: validPpl.some((u) => u.id === row.coOwnerId) ? row.coOwnerId : "",
                          });
                        }}
                      >
                        {props.projects.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <select className={`${fieldClass} w-32`} value={row.subProjectId} onChange={(e) => upd({ subProjectId: e.target.value })}>
                        <option value="">None</option>
                        {rowSubs.map((sp) => (
                          <option key={sp.id} value={sp.id}>{sp.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2 space-y-1">
                      <select
                        className={`${fieldClass} w-36`}
                        disabled={row.workLink !== "milestone"}
                        value={row.caseId}
                        onChange={(e) => upd({ caseId: e.target.value, stageId: "" })}
                      >
                        <option value="">None</option>
                        {rowCases.map((c) => (
                          <option key={c.id} value={c.id}>{c.case_no} · {c.title}</option>
                        ))}
                      </select>
                      <select
                        className={`${fieldClass} w-36`}
                        disabled={row.workLink !== "milestone" || !row.caseId}
                        value={row.stageId}
                        onChange={(e) => upd({ stageId: e.target.value })}
                      >
                        <option value="">Whole milestone</option>
                        {rowStages.map((s) => (
                          <option key={s.id} value={s.id}>Step {s.seq} · {s.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <select className={`${fieldClass} w-32`} value={row.authorityId} onChange={(e) => upd({ authorityId: e.target.value })}>
                        <option value="">None</option>
                        {props.authorities.map((a) => (
                          <option key={a.id} value={a.id}>{a.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <select className={`${fieldClass} w-28`} value={row.priorityId} onChange={(e) => upd({ priorityId: e.target.value })}>
                        {props.priorities.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <select className={`${fieldClass} w-28`} value={row.statusId} onChange={(e) => upd({ statusId: e.target.value })}>
                        {props.statuses.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2 space-y-1">
                      <select className={`${fieldClass} w-36`} value={row.ownerId} onChange={(e) => upd({ ownerId: e.target.value })}>
                        {rowPeople.map((u) => (
                          <option key={u.id} value={u.id}>{u.name}</option>
                        ))}
                      </select>
                      <select className={`${fieldClass} w-36`} value={row.coOwnerId} onChange={(e) => upd({ coOwnerId: e.target.value })}>
                        <option value="">No co-owner</option>
                        {rowPeople.filter((u) => u.id !== row.ownerId).map((u) => (
                          <option key={u.id} value={u.id}>{u.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2 space-y-1">
                      <input type="date" className={`${fieldClass} w-36`} value={row.startDate} onChange={(e) => upd({ startDate: e.target.value })} />
                      <input type="date" className={`${fieldClass} w-36`} min={row.startDate} value={row.dueDate} onChange={(e) => upd({ dueDate: e.target.value })} />
                    </td>
                    <td className="px-2 py-2 space-y-1">
                      <input className={`${fieldClass} min-w-[180px]`} value={row.firstHalfLog} onChange={(e) => upd({ firstHalfLog: e.target.value })} placeholder="1st half..." />
                      <input className={`${fieldClass} min-w-[180px]`} value={row.secondHalfLog} onChange={(e) => upd({ secondHalfLog: e.target.value })} placeholder="2nd half..." />
                      <input className={`${fieldClass} min-w-[180px]`} value={row.description} onChange={(e) => upd({ description: e.target.value })} placeholder="Description / notes..." />
                    </td>
                    <td className="px-2 py-2 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <AppButton
                          type="button"
                          size="icon"
                          variant="ghost"
                          title="Duplicate row"
                          onClick={() => setSheetRows((p) => [...p, { ...makeBatchRow(row), title: row.title }])}
                          aria-label="Duplicate row"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </AppButton>
                        <AppButton
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={sheetRows.length <= 1}
                          onClick={() => setSheetRows((p) => p.filter((x) => x.key !== row.key))}
                          aria-label="Remove row"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-danger-text" />
                        </AppButton>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border pt-4">
          <Link href="/liaison/daily-tracker">
            <AppButton type="button" variant="secondary" leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Cancel
            </AppButton>
          </Link>
          <AppButton type="submit" variant="primary" isLoading={pending}>
            Save all activities ({sheetRows.filter((r) => r.title.trim()).length})
          </AppButton>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={(e) => submit(e, false)} noValidate className="w-full space-y-6 rounded-xl border border-border bg-surface p-5 shadow-sm sm:p-6">
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <h2 className="text-[15px] font-semibold text-heading">1. Basic information</h2>
          <div className="flex flex-wrap items-center gap-2">
            <AppButton type="button" size="sm" variant="outline" onClick={() => setEntryMode("sheet")}>
              Multi-row quick sheet
            </AppButton>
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
        <AppButton type="button" variant="outline" isLoading={pending} onClick={(e) => submit(e as unknown as React.FormEvent, true)}>
          Save &amp; add another
        </AppButton>
        <AppButton type="submit" variant="primary" isLoading={pending}>
          Save activity
        </AppButton>
      </div>
    </form>
  );
}
