import React from "react";
import { HealthBadge } from "@/components/hod-meet/CheckIn";
import Link from "next/link";
import { RowLink } from "@/components/liaison/RowLink";
import { DueBadge, HodStatus, fmtDate, ownerLabel } from "@/components/hod-meet/bits";
import { InlineSelect } from "@/components/hod-meet/InlineTaskCells";
import { TaskRowMenu } from "@/components/hod-meet/TaskRowMenu";
import { isDone, rollUp, type HodTaskRow } from "@/lib/hod-meet/constants";

/** Tasks as a table on laptops and one card per task on phones. */
/** Sub-task and checklist progress, e.g. "2 of 5 done · 40%". */
function RollUp({ t }: { t: HodTaskRow }) {
  const pct = rollUp(t);
  if (pct === null) return null;
  const parts = [t.sub_total ? `${t.sub_done}/${t.sub_total} sub-tasks` : "", t.check_total ? `${t.check_done}/${t.check_total} checklist` : ""].filter(Boolean);
  return (
    <span className="mt-1 flex items-center gap-2 text-[12px] text-muted" title={parts.join(", ")}>
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-hover"><span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></span>
      {pct}% · {parts.join(" · ")}
    </span>
  );
}

export function TaskTable({ rows, showProject = true, inlineEdit = false, canAdd = false }: { rows: HodTaskRow[]; showProject?: boolean; inlineEdit?: boolean; canAdd?: boolean }) {
  return (
    <>
      <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface shadow-sm md:block">
        <table className="w-full text-[13.5px]">
          <thead className="border-b border-border bg-surface-hover/50 text-left text-[12px] text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Task</th>
              {showProject && <th className="px-3 py-2 font-medium">Project</th>}
              <th className="px-3 py-2 font-medium">Owner</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Due</th>
              <th className="w-10 px-1 py-2"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((t) => {
              const done = isDone(t.status);
              return (
                <RowLink key={t.id} href={`/hod-meet/tasks/${t.id}`}>
                  <td className="max-w-[420px] px-3 py-2">
                    <Link href={`/hod-meet/tasks/${t.id}`} className="block font-medium text-foreground hover:underline">
                      {t.parent_task_id ? "↳ " : ""}
                      {t.title}
                    </Link>
                    <span className="text-[12px] text-muted">
                      {t.code}
                      {t.tasklist_name ? ` · ${t.tasklist_name}` : ""}
                      {t.comment_count ? ` · ${t.comment_count} update${t.comment_count === 1 ? "" : "s"}` : ""}
                      {t.repeat_every ? ` · repeats ${t.repeat_every.toLowerCase()}` : ""}
                    </span>
                    <RollUp t={t} />
                  </td>
                  {showProject && <td className="px-3 py-2 text-subtle">{t.project_name}</td>}
                  <td className="px-3 py-2">
                    {ownerLabel(t)}
                    {t.helper_names.length > 0 && <span className="block text-[12px] text-muted">+ {t.helper_names.join(", ")}</span>}
                  </td>
                  <td className="px-3 py-2">{inlineEdit ? <span className="flex flex-col gap-1"><InlineSelect taskId={t.id} kind="status" value={t.status} /><InlineSelect taskId={t.id} kind="priority" value={t.priority} /></span> : <HodStatus status={t.status} />}{t.health && <span className="mt-1 block" title={t.health_note || undefined}><HealthBadge health={t.health} /></span>}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <span className="block tabular-nums">{fmtDate(t.due_date)}</span>
                    <DueBadge due={t.due_date} workDays={t.work_days} done={done} />
                    {t.due_change_count > 0 && <span className="block text-[12px] text-warning-text">Moved {t.due_change_count === 1 ? "once" : `${t.due_change_count} times`}</span>}
                  </td>
                  <td className="px-1 py-2 align-top"><TaskRowMenu id={t.id} code={t.code} projectId={t.project_id} tasklistId={t.tasklist_id} isSub={!!t.parent_task_id} canAdd={canAdd} /></td>
                </RowLink>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="space-y-2 md:hidden">
        {rows.map((t) => (
          <li key={t.id}>
            <Link href={`/hod-meet/tasks/${t.id}`} className="block rounded-xl border border-border bg-surface p-3 shadow-sm">
              <span className="block text-[12px] text-muted">{t.code}{showProject ? ` · ${t.project_name}` : ""}</span>
              <span className="mt-0.5 block text-[14px] font-medium text-foreground">{t.title}</span>
              <RollUp t={t} />
              <span className="mt-2 flex flex-wrap items-center gap-2">
                <HodStatus status={t.status} />
                <DueBadge due={t.due_date} workDays={t.work_days} done={isDone(t.status)} />
                <HealthBadge health={t.health} />
              </span>
              <span className="mt-2 flex flex-wrap justify-between gap-2 text-[12.5px] text-subtle">
                <span>{ownerLabel(t)}</span>
                <span className="tabular-nums">Due {fmtDate(t.due_date)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
