"use client";

import React, { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Calendar, CalendarClock, CheckCircle2, ListChecks, Plus, Search, Send } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/feedback/States";
import { confirmAction } from "@/components/ui/feedback/confirm";
import {
  addDailyTaskSubtask,
  listDailyTaskSubtasks,
  submitDailyWorkForApproval,
  toggleDailyTaskSubtask,
  updateDailyTrackerStatus,
  type DailyTrackerData,
} from "@/lib/actions/liaison-daily";
import {
  masterColorBadgeVariant,
  type LiaisonDailyWorkRow,
  type LiaisonSubtaskRow,
} from "@/lib/liaison/constants";
import { fieldClass, fmtDate } from "./bits";

function addDaysIso(iso: string, delta: number): string {
  const dt = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

export function DailyTrackerClient({
  data,
  initialProjectId = "",
  initialOwnerId = "",
  initialSla = "",
}: {
  data: DailyTrackerData;
  initialProjectId?: string;
  initialOwnerId?: string;
  initialSla?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [q, setQ] = useState("");
  const [projectId, setProjectId] = useState(initialProjectId);
  const [ownerId, setOwnerId] = useState(initialOwnerId);
  const [statusId, setStatusId] = useState("");
  const [priorityId, setPriorityId] = useState("");
  const [slaFilter, setSlaFilter] = useState(initialSla);

  // Sub-tasks modal for an individual parent task
  const [subModalRow, setSubModalRow] = useState<LiaisonDailyWorkRow | null>(null);
  const [subtasks, setSubtasks] = useState<LiaisonSubtaskRow[]>([]);
  const [subLoading, setSubLoading] = useState(false);
  const [subTitle, setSubTitle] = useState("");
  const [subOwnerId, setSubOwnerId] = useState("");

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return data.logs.filter((r) => {
      if (projectId && r.project_id !== projectId) return false;
      if (ownerId && r.user_id !== ownerId) return false;
      if (statusId && r.status_id !== statusId) return false;
      if (priorityId && r.priority_id !== priorityId) return false;
      if (slaFilter && r.sla_label !== slaFilter) return false;
      if (query) {
        const hay = `${r.activity_title} ${r.task_no ? `t-${r.task_no}` : ""} ${r.project_name} ${r.sub_project_name || ""} ${r.case_no || ""} ${r.user_name}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [data.logs, q, projectId, ownerId, statusId, priorityId, slaFilter]);

  const metrics = useMemo(() => {
    let onTime = 0;
    let extended = 0;
    let breached = 0;
    for (const r of filtered) {
      if (r.sla_label === "On time") onTime += 1;
      else if (r.sla_label === "Extended") extended += 1;
      else breached += 1;
    }
    return { total: filtered.length, onTime, extended, breached };
  }, [filtered]);

  function changeDate(nextDate: string) {
    if (!nextDate) return;
    router.push(`/liaison/daily-tracker?date=${nextDate}`);
  }

  function handleStatusChange(row: LiaisonDailyWorkRow, nextStatusId: string) {
    start(async () => {
      const res = await updateDailyTrackerStatus(row.id, nextStatusId, data.selectedDate);
      if (!res.success) return void toast.error(res.error);
      toast.success("Status updated");
      router.refresh();
    });
  }

  async function handleSubmitDay() {
    const ok = await confirmAction({
      title: `Submit work sheet for ${fmtDate(data.selectedDate)}?`,
      description: "Your day's logs will be submitted to the configured manager approval workflow.",
      confirmLabel: "Submit day",
    });
    if (!ok) return;
    start(async () => {
      const res = await submitDailyWorkForApproval(data.selectedDate);
      if (!res.success) return void toast.error(res.error);
      toast.success(`Submitted ${res.data.count} item${res.data.count === 1 ? "" : "s"} for sign-off`);
      router.refresh();
    });
  }

  async function openSubtasks(row: LiaisonDailyWorkRow) {
    if (!row.task_id) return;
    setSubModalRow(row);
    setSubTitle("");
    const scoped = data.people.filter((p) => !p.projectIds || p.projectIds.includes(row.project_id));
    setSubOwnerId(scoped.find((p) => p.id === row.user_id)?.id || scoped[0]?.id || "");
    setSubLoading(true);
    const res = await listDailyTaskSubtasks(row.task_id);
    setSubLoading(false);
    if (!res.success) return void toast.error(res.error);
    setSubtasks(res.data);
  }

  function createSubtask(e: React.FormEvent) {
    e.preventDefault();
    if (!subModalRow?.task_id || !subTitle.trim()) return;
    start(async () => {
      const res = await addDailyTaskSubtask(subModalRow.task_id!, subTitle.trim(), subOwnerId || subModalRow.user_id);
      if (!res.success) return void toast.error(res.error);
      setSubTitle("");
      const listRes = await listDailyTaskSubtasks(subModalRow.task_id!);
      if (listRes.success) setSubtasks(listRes.data);
      toast.success("Sub-task added");
      router.refresh();
    });
  }

  function toggleSub(sub: LiaisonSubtaskRow) {
    start(async () => {
      const res = await toggleDailyTaskSubtask(sub.id);
      if (!res.success) return void toast.error(res.error);
      if (subModalRow?.task_id) {
        const listRes = await listDailyTaskSubtasks(subModalRow.task_id);
        if (listRes.success) setSubtasks(listRes.data);
      }
      router.refresh();
    });
  }

  const scopedSubPeople = subModalRow
    ? data.people.filter((p) => !p.projectIds || p.projectIds.includes(subModalRow.project_id))
    : [];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-surface p-3.5 shadow-sm">
          <p className="text-[12px] font-medium text-muted">Active on {fmtDate(data.selectedDate)}</p>
          <p className="mt-1 text-[22px] font-bold tabular-nums text-heading">{metrics.total}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3.5 shadow-sm">
          <p className="text-[12px] font-medium text-muted">On time</p>
          <p className="mt-1 text-[22px] font-bold tabular-nums text-success-text">{metrics.onTime}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3.5 shadow-sm">
          <p className="text-[12px] font-medium text-muted">Extended</p>
          <p className="mt-1 text-[22px] font-bold tabular-nums text-warning-text">{metrics.extended}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3.5 shadow-sm">
          <p className="text-[12px] font-medium text-muted">SLA breached</p>
          <p className="mt-1 text-[22px] font-bold tabular-nums text-danger-text">{metrics.breached}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-surface p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-md border border-border bg-sunken px-2 py-1">
            <AppButton size="sm" variant="ghost" onClick={() => changeDate(addDaysIso(data.selectedDate, -1))}>
              Prev
            </AppButton>
            <label className="inline-flex items-center gap-1.5 px-1 text-[13px] font-medium text-foreground">
              <Calendar className="h-3.5 w-3.5 text-muted" aria-hidden />
              <input
                type="date"
                value={data.selectedDate}
                onChange={(e) => changeDate(e.target.value)}
                aria-label="Work date"
                className="bg-transparent text-[13px] font-medium focus:outline-none"
              />
            </label>
            <AppButton size="sm" variant="ghost" onClick={() => changeDate(addDaysIso(data.selectedDate, 1))}>
              Next
            </AppButton>
            {data.selectedDate !== data.today && (
              <AppButton size="sm" variant="secondary" onClick={() => changeDate(data.today)}>
                Today
              </AppButton>
            )}
          </div>

          <label className="relative min-w-[200px]">
            <span className="sr-only">Search activities</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search activity, T-no, project..."
              className={`${fieldClass} pl-8 sm:w-56`}
            />
          </label>

          <select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Filter by project" className={`${fieldClass} sm:w-44`}>
            <option value="">All projects</option>
            {data.projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} aria-label="Filter by user" className={`${fieldClass} sm:w-40`}>
            <option value="">All users</option>
            {data.people.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <select value={statusId} onChange={(e) => setStatusId(e.target.value)} aria-label="Filter by status" className={`${fieldClass} sm:w-36`}>
            <option value="">All statuses</option>
            {data.statuses.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          <select value={priorityId} onChange={(e) => setPriorityId(e.target.value)} aria-label="Filter by priority" className={`${fieldClass} sm:w-36`}>
            <option value="">All priorities</option>
            {data.priorities.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <select value={slaFilter} onChange={(e) => setSlaFilter(e.target.value)} aria-label="Filter by SLA health" className={`${fieldClass} sm:w-36`}>
            <option value="">All SLA</option>
            <option value="On time">On time</option>
            <option value="Extended">Extended</option>
            <option value="Breached">Breached</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data.canCreate && (
            <>
              <AppButton size="sm" variant="secondary" disabled={pending} onClick={handleSubmitDay} leftIcon={<Send className="h-3.5 w-3.5" />}>
                Submit day
              </AppButton>
              <Link href="/liaison/daily-tracker/new">
                <AppButton size="sm" variant="primary" leftIcon={<Plus className="h-4 w-4" />}>
                  Log activity
                </AppButton>
              </Link>
            </>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-border bg-surface shadow-sm">
        {filtered.length === 0 ? (
          <EmptyState
            compact
            title={`No activities logged for ${fmtDate(data.selectedDate)}`}
            action={
              data.canCreate ? (
                <Link href="/liaison/daily-tracker/new">
                  <AppButton size="sm" leftIcon={<Plus className="h-4 w-4" />}>Log activity</AppButton>
                </Link>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-[13.5px]">
                <thead className="border-b border-border bg-sunken text-left text-[12px] font-semibold uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-2.5">Activity</th>
                    <th className="px-4 py-2.5">Project</th>
                    <th className="px-4 py-2.5">Owner</th>
                    <th className="px-4 py-2.5">Priority</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Start → Due</th>
                    <th className="px-4 py-2.5">TAT / SLA</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-hover">
                      <td className="max-w-[300px] px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {r.task_no && r.task_id ? (
                            <Link href={`/liaison/tasks/${r.task_id}`} className="font-mono text-[12px] font-semibold text-primary hover:underline">
                              T-{r.task_no}
                            </Link>
                          ) : null}
                          <span className="font-medium text-heading">{r.activity_title}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted">
                          <span>{r.activity_type}</span>
                          {r.case_no && r.case_id && (
                            <Link href={`/liaison/cases/${r.case_id}`} className="text-primary hover:underline">
                              {r.case_no}{r.stage_seq ? ` · Step ${r.stage_seq}` : ""}
                            </Link>
                          )}
                          {r.task_id && (
                            <button
                              type="button"
                              onClick={() => openSubtasks(r)}
                              className="inline-flex items-center gap-1 rounded border border-border bg-sunken px-1.5 py-0.5 text-[11.5px] font-medium text-foreground hover:border-primary"
                            >
                              <ListChecks className="h-3 w-3 text-muted" />
                              {r.subtask_done_count}/{r.subtask_count} sub-tasks
                            </button>
                          )}
                        </div>
                        <HalfDayLog first={r.first_half_log} second={r.second_half_log} />
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-foreground">{r.project_name}</div>
                        {r.sub_project_name && <div className="text-[12px] text-muted">{r.sub_project_name}</div>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-foreground">{r.user_name}</td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <AppBadge variant={masterColorBadgeVariant(r.priority_color)} withDot>
                          {r.priority}
                        </AppBadge>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {r.can_edit && data.statuses.length > 0 ? (
                          <select
                            aria-label={`Status for ${r.activity_title}`}
                            disabled={pending}
                            value={r.status_id || ""}
                            onChange={(e) => handleStatusChange(r, e.target.value)}
                            className="h-8 rounded-md border border-border bg-surface px-2 text-[12.5px] font-medium text-foreground focus:border-primary focus:outline-none"
                          >
                            {data.statuses.map((s) => (
                              <option key={s.id} value={s.id}>{s.name}</option>
                            ))}
                          </select>
                        ) : (
                          <AppBadge variant={masterColorBadgeVariant(r.status_color)} withDot>
                            {r.status}
                          </AppBadge>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <div className="tabular-nums text-foreground">
                          {fmtDate(r.start_date)} → {fmtDate(r.due_date)}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px]">
                          {r.extended_days > 0 && (
                            <span
                              title={
                                r.original_end_date
                                  ? `Original due: ${fmtDate(r.original_end_date)} · Extended ${r.extension_count || 1}x (+${r.extended_days}d)`
                                  : `Extended +${r.extended_days}d`
                              }
                              className="rounded bg-warning/15 px-1.5 py-0.5 font-medium text-warning-text"
                            >
                              +{r.extended_days}d ext
                            </span>
                          )}
                          {r.has_pending_extension && <AppBadge variant="warning">Ext pending</AppBadge>}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <div className="tabular-nums text-[12.5px] text-foreground">
                          {r.tat_days}d / {r.plan_days}d
                        </div>
                        <AppBadge
                          variant={r.sla_label === "On time" ? "success" : r.sla_label === "Extended" ? "warning" : "danger"}
                        >
                          {r.sla_label}
                        </AppBadge>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          {r.task_id && r.status_category !== "Done" && r.can_edit && (
                            <Link href={`/liaison/daily-tracker/${r.task_id}/extend`}>
                              <AppButton size="sm" variant="outline" leftIcon={<CalendarClock className="h-3.5 w-3.5" />}>
                                Extend
                              </AppButton>
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-border md:hidden">
              {filtered.map((r) => (
                <li key={r.id} className="space-y-2.5 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-heading">
                        {r.task_no ? <span className="mr-1.5 font-mono text-[12px] text-primary">T-{r.task_no}</span> : null}
                        {r.activity_title}
                      </p>
                      <p className="mt-0.5 text-[12px] text-muted">
                        {r.project_name}
                        {r.sub_project_name ? ` / ${r.sub_project_name}` : ""} · {r.user_name}
                      </p>
                      <HalfDayLog first={r.first_half_log} second={r.second_half_log} />
                    </div>
                    <AppBadge variant={r.sla_label === "On time" ? "success" : r.sla_label === "Extended" ? "warning" : "danger"}>
                      {r.sla_label}
                    </AppBadge>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                    <AppBadge variant={masterColorBadgeVariant(r.priority_color)} withDot>{r.priority}</AppBadge>
                    <span className="tabular-nums text-subtle">
                      {fmtDate(r.start_date)} → {fmtDate(r.due_date)}
                    </span>
                    {r.extended_days > 0 && <AppBadge variant="warning">+{r.extended_days}d ext</AppBadge>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {r.can_edit && data.statuses.length > 0 && (
                      <select
                        aria-label={`Status for ${r.activity_title}`}
                        disabled={pending}
                        value={r.status_id || ""}
                        onChange={(e) => handleStatusChange(r, e.target.value)}
                        className="h-10 min-w-[140px] flex-1 rounded-md border border-border bg-surface px-2.5 text-[13px] font-medium text-foreground"
                      >
                        {data.statuses.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    )}
                    {r.task_id && (
                      <AppButton size="sm" variant="secondary" className="min-h-10" onClick={() => openSubtasks(r)} leftIcon={<ListChecks className="h-3.5 w-3.5" />}>
                        Sub-tasks ({r.subtask_done_count}/{r.subtask_count})
                      </AppButton>
                    )}
                    {r.task_id && r.status_category !== "Done" && r.can_edit && (
                      <Link href={`/liaison/daily-tracker/${r.task_id}/extend`}>
                        <AppButton size="sm" variant="outline" className="min-h-10" leftIcon={<CalendarClock className="h-3.5 w-3.5" />}>
                          Extend
                        </AppButton>
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <Dialog open={subModalRow !== null} onOpenChange={(o) => !o && setSubModalRow(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Sub-tasks · {subModalRow?.task_no ? `T-${subModalRow.task_no} ` : ""}{subModalRow?.activity_title}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {subLoading ? (
              <p className="py-4 text-center text-[13px] text-muted">Loading sub-tasks...</p>
            ) : subtasks.length === 0 ? (
              <p className="py-2 text-[13px] text-muted">No sub-tasks added yet.</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {subtasks.map((st) => {
                  const done = st.status === "Done";
                  return (
                    <li key={st.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => toggleSub(st)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <CheckCircle2 className={`h-4 w-4 shrink-0 ${done ? "text-success-text" : "text-muted"}`} />
                        <span className={`truncate text-[13.5px] ${done ? "text-muted line-through" : "font-medium text-foreground"}`}>
                          {st.title}
                        </span>
                      </button>
                      <span className="shrink-0 text-[12px] text-muted">{st.owner_name}</span>
                    </li>
                  );
                })}
              </ul>
            )}

            {subModalRow?.can_edit && (
              <form onSubmit={createSubtask} className="space-y-2 border-t border-border pt-3">
                <div className="grid gap-2 sm:grid-cols-12">
                  <input
                    className={`${fieldClass} sm:col-span-7`}
                    value={subTitle}
                    onChange={(e) => setSubTitle(e.target.value)}
                    placeholder="Add sub-task title..."
                  />
                  <select
                    className={`${fieldClass} sm:col-span-5`}
                    value={subOwnerId}
                    onChange={(e) => setSubOwnerId(e.target.value)}
                    aria-label="Sub-task owner"
                  >
                    {scopedSubPeople.map((u) => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                  </select>
                </div>
                <div className="flex justify-end">
                  <AppButton type="submit" size="sm" isLoading={pending} disabled={!subTitle.trim()} leftIcon={<Plus className="h-3.5 w-3.5" />}>
                    Add sub-task
                  </AppButton>
                </div>
              </form>
            )}
          </div>
          <DialogFooter>
            <AppButton type="button" variant="secondary" onClick={() => setSubModalRow(null)}>Close</AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function HalfDayLog({ first, second }: { first: string | null; second: string | null }) {
  if (!first && !second) return null;
  return (
    <dl className="mt-1.5 space-y-0.5 text-[12px] leading-snug">
      {first && (
        <div className="flex gap-1.5">
          <dt className="shrink-0 font-medium text-subtle">1st half:</dt>
          <dd className="whitespace-pre-line text-foreground">{first}</dd>
        </div>
      )}
      {second && (
        <div className="flex gap-1.5">
          <dt className="shrink-0 font-medium text-subtle">2nd half:</dt>
          <dd className="whitespace-pre-line text-foreground">{second}</dd>
        </div>
      )}
    </dl>
  );
}
