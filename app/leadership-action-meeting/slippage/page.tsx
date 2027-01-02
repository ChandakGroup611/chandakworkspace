import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { Card, DueBadge, HodStatus, fmtDate, ownerLabel } from "@/components/hod-meet/bits";
import { ViewSwitch } from "@/components/hod-meet/ViewSwitch";
import { getHodSlippage } from "@/lib/actions/hod-meet";
import { isDone } from "@/lib/hod-meet/constants";

export const dynamic = "force-dynamic";
export const metadata = { title: "Slippage · Leadership Action Meeting · Chandak Workspace" };

export default async function HodSlippagePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_SLIPPAGE_VIEW", "HOD_MEET_MANAGE"], noAccessModuleCode: "HOD_MEET" });
  const sp = await searchParams;
  const open = sp.show !== "all";
  const res = await getHodSlippage({ open, project: sp.project });
  if (!res.success) return <ErrorState message={res.error} />;
  const d = res.data;
  const max = Math.max(1, ...d.byType.map((b) => b.changes));
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader title="Slippage" description="Tasks whose due date has moved, with the total slip against the first due date and the reasons given." breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Slippage" }]} />
      <ViewSwitch base="/leadership-action-meeting/slippage" params={sp} name="show" value={open ? "open" : "all"} options={[{ id: "open", label: "Open tasks" }, { id: "all", label: "All tasks" }]} label="Which tasks" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm"><p className="text-[12.5px] text-muted">Tasks moved</p><p className="text-[26px] font-semibold tabular-nums">{d.totals.tasks}</p></div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm"><p className="text-[12.5px] text-muted">Date changes</p><p className="text-[26px] font-semibold tabular-nums">{d.totals.changes}</p></div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm"><p className="text-[12.5px] text-muted">Total slip</p><p className="text-[26px] font-semibold tabular-nums">{d.totals.days.toLocaleString("en-IN")} days</p></div>
      </div>
      {d.byType.length > 0 && (
        <Card title="Reasons given">
          <ul className="space-y-2">
            {d.byType.map((b) => (
              <li key={b.label} className="grid grid-cols-[minmax(110px,160px)_1fr_auto] items-center gap-2 text-[13px]">
                <span>{b.label}</span>
                <span className="h-3 overflow-hidden rounded-full bg-surface-hover"><span className="block h-full rounded-full bg-primary/70" style={{ width: `${(b.changes / max) * 100}%` }} /></span>
                <span className="tabular-nums text-subtle">{b.changes} {b.changes === 1 ? "change" : "changes"} · {b.tasks} {b.tasks === 1 ? "task" : "tasks"}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[12px] text-muted">Changes made before reason types existed, including those from Zoho, count as Other.</p>
        </Card>
      )}
      {d.rows.length === 0 ? (
        <EmptyState title="No moved due dates" description={open ? "No open task has had its due date moved." : "No task has had its due date moved."} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead className="border-b border-border text-left text-[12px] text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Task</th>
                <th className="px-2 py-2 font-medium">Owner</th>
                <th className="px-2 py-2 font-medium">Status</th>
                <th className="px-2 py-2 font-medium">First due</th>
                <th className="px-2 py-2 font-medium">Due now</th>
                <th className="px-2 py-2 text-right font-medium">Slip</th>
                <th className="px-2 py-2 text-right font-medium">Moved</th>
                <th className="px-4 py-2 font-medium">Last reason</th>
              </tr>
            </thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={r.task.id} className="border-t border-border align-top">
                  <td className="px-4 py-2">
                    <Link href={`/leadership-action-meeting/tasks/${r.task.id}`} className="font-medium hover:underline">{r.task.title}</Link>
                    <span className="block text-[12px] text-muted">{r.task.code} · {r.task.project_name}</span>
                  </td>
                  <td className="px-2 py-2">{ownerLabel(r.task)}</td>
                  <td className="px-2 py-2"><HodStatus status={r.task.status} /></td>
                  <td className="whitespace-nowrap px-2 py-2 tabular-nums">{fmtDate(r.task.original_due_date)}</td>
                  <td className="whitespace-nowrap px-2 py-2 tabular-nums">{fmtDate(r.task.due_date)}<span className="block"><DueBadge due={r.task.due_date} workDays={r.task.work_days} done={isDone(r.task.status)} /></span></td>
                  <td className={`whitespace-nowrap px-2 py-2 text-right tabular-nums ${r.slipDays > 0 ? "font-semibold text-danger-text" : ""}`}>{r.slipDays} days</td>
                  <td className="px-2 py-2 text-right tabular-nums">{r.changes}×</td>
                  <td className="px-4 py-2 text-subtle">{r.task.last_due_change_reason || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
