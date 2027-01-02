import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import ListFilters from "@/components/hod-meet/shared/ListFilters";
import { fmtDateTime } from "@/components/hod-meet/bits";
import { getHodAuditLog, getHodLookups } from "@/lib/actions/hod-meet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Audit log · Leadership Action Meeting · Chandak Workspace" };

const AREAS = ["Tasks", "Project", "Files", "Import", "Settings", "Holidays", "Masters", "Groups", "Reassign", "Recycle bin"];

export default async function HodAuditPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_AUDIT_VIEW", "HOD_MEET_MANAGE"], noAccessModuleCode: "HOD_MEET" });
  const sp = await searchParams;
  const days = [7, 30, 90, 365].includes(Number(sp.days)) ? Number(sp.days) : 30;
  const [res, lookups] = await Promise.all([getHodAuditLog({ project: sp.project, area: sp.area, days }), getHodLookups()]);
  if (!res.success) return <ErrorState message={res.error} />;
  const q = (sp.q || "").trim().toLowerCase();
  const rows = q ? res.data.rows.filter((r) => [r.who, r.action, r.detail, r.task_code, r.project].some((v) => String(v || "").toLowerCase().includes(q))) : res.data.rows;
  return (
    <div className="w-full space-y-4 pb-6">
      <PageHeader title="Audit log" description="Who changed what in Leadership Action Meeting, newest first." breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Audit log" }]} />
      <ListFilters
        compact
        action="/leadership-action-meeting/audit"
        search={sp.q}
        searchPlaceholder="Search by person, change or task code"
        resultLabel={`${rows.length.toLocaleString("en-IN")} change${rows.length === 1 ? "" : "s"}`}
        fields={[
          { name: "project", label: "Project", type: "select", value: sp.project, anyLabel: "All projects", options: (lookups.success ? lookups.data.projects : []).map((p) => ({ id: p.id, label: `${p.code} · ${p.name}` })) },
          { name: "area", label: "Area", type: "select", value: sp.area, anyLabel: "All areas", options: AREAS.map((a) => ({ id: a, label: a })) },
          { name: "days", label: "Period", type: "select", value: String(days), defaultValue: "30", options: [{ id: "7", label: "Last 7 days" }, { id: "30", label: "Last 30 days" }, { id: "90", label: "Last 90 days" }, { id: "365", label: "Last year" }] },
        ]}
      />
      {!res.data.ready && <p className="text-[13px] text-muted">Project, settings and file changes appear here once the audit table is set up; task history is shown now.</p>}
      {rows.length === 0 ? (
        <EmptyState title="No changes in this period" description="Try a longer period or another area." />
      ) : (
        <>
          {res.data.rows.length === 2000 && <p className="text-[13px] text-muted">Showing the latest 2,000 changes. Pick a project or shorter period to see older ones.</p>}
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface shadow-sm md:block">
            <table className="w-full text-[13.5px]">
              <thead className="text-left text-[12px] text-muted">
                <tr className="border-b border-border">
                  <th className="px-3 py-2">When</th><th className="px-3 py-2">Who</th><th className="px-3 py-2">Area</th><th className="px-3 py-2">What</th><th className="px-3 py-2">Project or task</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r, i) => (
                  <tr key={i} className="align-top">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-subtle">{fmtDateTime(r.at)}</td>
                    <td className="px-3 py-2">{r.who}</td>
                    <td className="px-3 py-2 text-subtle">{r.area}</td>
                    <td className="px-3 py-2"><span className="font-medium">{r.action}</span>{r.detail && <span className="block max-w-[520px] break-words text-[12.5px] text-subtle">{r.detail}</span>}</td>
                    <td className="px-3 py-2 text-subtle">
                      {r.task_id ? <Link href={`/leadership-action-meeting/tasks/${r.task_id}`} className="text-primary hover:underline">{r.task_code}</Link> : null}
                      {r.project && <span className="block text-[12.5px]">{r.project}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="space-y-2 md:hidden">
            {rows.slice(0, 300).map((r, i) => (
              <li key={i} className="rounded-xl border border-border bg-surface p-3 text-[13.5px] shadow-sm">
                <span className="block text-[12px] text-muted">{fmtDateTime(r.at)} · {r.area}</span>
                <span className="mt-0.5 block font-medium">{r.action}</span>
                {r.detail && <span className="block break-words text-[12.5px] text-subtle">{r.detail}</span>}
                <span className="mt-1 block text-[12.5px] text-subtle">
                  {r.who}
                  {r.task_id && <> · <Link href={`/leadership-action-meeting/tasks/${r.task_id}`} className="text-primary">{r.task_code}</Link></>}
                  {r.project ? ` · ${r.project}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
