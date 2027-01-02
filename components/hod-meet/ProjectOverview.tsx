import React from "react";
import Link from "next/link";
import { Card, DueBadge, HodStatus, fmtDate, ownerLabel } from "@/components/hod-meet/bits";
import { TASK_STATUSES as DEFAULT_STATUSES, hodStatusStyle, isDone, type HodTaskRow } from "@/lib/hod-meet/constants";
import { todayIST } from "@/lib/utils/date-utils";

type Member = { id: string; name: string; role: string; department: string | null; open: number; overdue: number; dueToday: number };

/** Project dashboard, as in Zoho: tasks by status, overdue work with days late, and team status per person. */
export function ProjectDashboard({ tasks, members, statuses }: { tasks: HodTaskRow[]; members: Member[]; statuses?: string[] }) {
  const today = todayIST();
  const base = statuses?.length ? statuses : [...DEFAULT_STATUSES];
  const TASK_STATUSES = [...base, ...Array.from(new Set(tasks.map((t) => t.status))).filter((s) => !base.includes(s))];
  const max = Math.max(1, ...TASK_STATUSES.map((s) => tasks.filter((t) => t.status === s).length));
  const overdue = tasks.filter((t) => !isDone(t.status) && t.due_date && t.due_date < today).sort((a, b) => (a.due_date || "").localeCompare(b.due_date || ""));
  const team = members.filter((m) => m.open > 0);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Tasks by status">
        <ul className="space-y-2">
          {TASK_STATUSES.map((s) => {
            const n = tasks.filter((t) => t.status === s).length;
            const st = hodStatusStyle(s);
            return (
              <li key={s} className="grid grid-cols-[110px_1fr_40px] items-center gap-2 text-[13px]">
                <span>{s}</span>
                <span className="h-3 overflow-hidden rounded-full bg-surface-hover">
                  <span className="block h-full rounded-full border" style={{ width: `${(n / max) * 100}%`, backgroundColor: st.backgroundColor, borderColor: st.borderColor }} />
                </span>
                <span className="text-right tabular-nums">{n}</span>
              </li>
            );
          })}
        </ul>
      </Card>
      <Card title="Team status">
        {team.length === 0 ? (
          <p className="text-[13px] text-muted">Nobody with access has open tasks here.</p>
        ) : (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[12px] text-muted">
                <th className="py-1 font-medium">Person</th>
                <th className="py-1 text-right font-medium">Overdue</th>
                <th className="py-1 text-right font-medium">Due today</th>
                <th className="py-1 text-right font-medium">Open</th>
              </tr>
            </thead>
            <tbody>
              {team.map((m) => (
                <tr key={m.id} className="border-t border-border">
                  <td className="py-1.5">{m.name}</td>
                  <td className={`py-1.5 text-right tabular-nums ${m.overdue ? "font-semibold text-danger-text" : ""}`}>{m.overdue}</td>
                  <td className="py-1.5 text-right tabular-nums">{m.dueToday}</td>
                  <td className="py-1.5 text-right tabular-nums">{m.open}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Card title={`Overdue work (${overdue.length})`} className="lg:col-span-2">
        {overdue.length === 0 ? (
          <p className="text-[13px] text-muted">Nothing is overdue in this project.</p>
        ) : (
          <ul className="divide-y divide-border">
            {overdue.slice(0, 25).map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-[13px]">
                <Link href={`/leadership-action-meeting/tasks/${t.id}`} className="min-w-0 flex-1 basis-60 font-medium hover:underline">{t.title}</Link>
                <span className="text-subtle">{ownerLabel(t)}</span>
                <span className="tabular-nums text-subtle">{fmtDate(t.due_date)}</span>
                <DueBadge due={t.due_date} workDays={t.work_days} done={false} />
              </li>
            ))}
          </ul>
        )}
        {overdue.length > 25 && <p className="mt-2 text-[12.5px] text-muted">Showing the 25 oldest. Use the Tasks tab for all of them.</p>}
      </Card>
    </div>
  );
}

/** Members: everyone with Leadership Action Meeting access to this project, their role here and their open work. */
export function MembersPanel({ members, canManage }: { members: Member[]; canManage: boolean }) {
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-subtle">
        These people can open this project. Access and roles are given per project in Access &amp; roles{canManage ? "" : " by an Leadership Action Meeting admin"}.
        {canManage && (
          <>
            {" "}
            <Link href="/leadership-action-meeting/settings/rbac" className="font-medium text-primary hover:underline">Change access</Link>
          </>
        )}
      </p>
      <div className="overflow-x-auto rounded-xl border border-border bg-surface">
        <table className="w-full min-w-[560px] text-[13px]">
          <thead className="bg-surface-hover text-left text-[12px] text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Person</th>
              <th className="px-3 py-2 font-medium">Role in Leadership Action Meeting</th>
              <th className="px-3 py-2 font-medium">Department</th>
              <th className="px-3 py-2 text-right font-medium">Open</th>
              <th className="px-3 py-2 text-right font-medium">Overdue</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id} className="border-t border-border">
                <td className="px-3 py-2 font-medium">{m.name}</td>
                <td className="px-3 py-2">{m.role}</td>
                <td className="px-3 py-2 text-subtle">{m.department || "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{m.open}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${m.overdue ? "font-semibold text-danger-text" : ""}`}>{m.overdue}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

