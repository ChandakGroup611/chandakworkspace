import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { Card } from "@/components/hod-meet/bits";
import { getHodPortfolio } from "@/lib/actions/hod-meet";
import { hodStatusStyle } from "@/lib/hod-meet/constants";

export const dynamic = "force-dynamic";
export const metadata = { title: "Portfolio · Leadership Action Meeting · Chandak Workspace" };

function Tile({ label, value, note, tone }: { label: string; value: number; note?: string; tone?: "danger" }) {
  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
      <p className="text-[12.5px] text-muted">{label}</p>
      <p className={`text-[26px] font-semibold tabular-nums ${tone === "danger" ? "text-danger-text" : "text-heading"}`}>{value}</p>
      {note && <p className="text-[12px] text-muted">{note}</p>}
    </div>
  );
}

function Bars({ rows, colour }: { rows: { label: string; count: number }[]; colour?: (label: string) => { backgroundColor: string; borderColor: string } }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <ul className="space-y-2">
      {rows.map((r) => {
        const c = colour ? colour(r.label) : null;
        return (
          <li key={r.label} className="grid grid-cols-[minmax(90px,150px)_1fr_40px] items-center gap-2 text-[13px]">
            <span className="truncate" title={r.label}>{r.label}</span>
            <span className="h-3 overflow-hidden rounded-full bg-surface-hover">
              <span className={`block h-full rounded-full ${c ? "border" : "bg-primary/70"}`} style={{ width: `${(r.count / max) * 100}%`, ...(c || {}) }} />
            </span>
            <span className="text-right tabular-nums">{r.count}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Breakdown({ rows }: { rows: { label: string; projects: number; open: number; overdue: number }[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-[13px]">
        <thead className="text-left text-[12px] text-muted">
          <tr>
            <th className="py-1 font-medium">Name</th>
            <th className="py-1 text-right font-medium">Projects</th>
            <th className="py-1 text-right font-medium">Open tasks</th>
            <th className="py-1 text-right font-medium">Overdue</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-border">
              <td className="py-1.5">{r.label}</td>
              <td className="py-1.5 text-right tabular-nums">{r.projects}</td>
              <td className="py-1.5 text-right tabular-nums">{r.open}</td>
              <td className={`py-1.5 text-right tabular-nums ${r.overdue ? "font-semibold text-danger-text" : ""}`}>{r.overdue}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function HodPortfolioPage() {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_PORTFOLIO_VIEW", "HOD_MEET_MANAGE"], noAccessModuleCode: "HOD_MEET" });
  const res = await getHodPortfolio();
  if (!res.success) return <ErrorState message={res.error} />;
  const d = res.data;
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader title="Portfolio" description="All your Leadership Action Meeting projects at a glance." breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Portfolio" }]} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Projects" value={d.totals.projects} note={`${d.totals.active} active${d.totals.archived ? `, ${d.totals.archived} archived` : ""}`} />
        <Tile label="Open tasks" value={d.totals.open} note={`of ${d.totals.tasks} tasks`} />
        <Tile label="Overdue" value={d.totals.overdue} tone="danger" note={d.totals.open ? `${Math.round((d.totals.overdue / d.totals.open) * 100)}% of open tasks` : undefined} />
        <Tile label="Due date moved" value={d.totals.slipped} note="open tasks moved at least once" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Projects by status"><Bars rows={d.byStatus} colour={hodStatusStyle} /></Card>
        <Card title="Tasks by status"><Bars rows={d.taskStatus} colour={hodStatusStyle} /></Card>
        <Card title="By group"><Breakdown rows={d.byGroup} /></Card>
        <Card title="By project owner"><Breakdown rows={d.byOwner} /></Card>
      </div>
      <p className="text-[13px] text-subtle">
        For the project timeline, open <Link href="/leadership-action-meeting/projects?view=timeline" className="font-medium text-primary hover:underline">Projects, Timeline</Link>.
      </p>
    </div>
  );
}
