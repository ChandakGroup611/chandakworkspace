import React from "react";
import { requireTransactionAccess } from "@/lib/permissions/page-guard";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Flag } from "lucide-react";
import ListFilters from "@/components/hod-meet/shared/ListFilters";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { listHodCalendar, type HodCalendarItem } from "@/lib/actions/hod-meet";
import { todayIST } from "@/lib/utils/date-utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Calendar · Leadership Action Meeting · Chandak Workspace" };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function shift(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function Item({ it }: { it: HodCalendarItem }) {
  const tone = it.done ? "text-muted line-through" : it.late ? "text-danger-text" : "text-foreground";
  const href = it.kind === "task" ? `/leadership-action-meeting/tasks/${it.id}` : `/leadership-action-meeting/projects/${it.id}?tab=milestones`;
  return (
    <Link href={href} title={`${it.code ? `${it.code} ` : ""}${it.title} · ${it.project_name}${it.owner_name ? ` · ${it.owner_name}` : ""}`} className={`flex items-center gap-1 truncate rounded px-1 py-0.5 text-[11.5px] hover:bg-surface-hover ${tone}`}>
      {it.kind === "milestone" && <Flag className="h-3 w-3 shrink-0" />}
      <span className="truncate">{it.title}</span>
    </Link>
  );
}

export default async function HodCalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireTransactionAccess({ moduleCode: "HOD_MEET", anyPermissions: ["HOD_MEET_CALENDAR_VIEW", "HOD_MEET_MANAGE"], noAccessModuleCode: "HOD_MEET" });
  const sp = await searchParams;
  const today = todayIST();
  const month = /^\d{4}-\d{2}$/.test(sp.month || "") ? sp.month! : today.slice(0, 7);
  const owner = sp.owner || "me";
  const status = sp.status || "open";
  const res = await listHodCalendar(month, owner, status);
  if (!res.success) return <ErrorState message={res.error} />;
  const { people } = res.data;
  const q = (sp.q || "").trim().toLowerCase();
  const items = q ? res.data.items.filter((it) => `${it.code || ""} ${it.title} ${it.project_name} ${it.owner_name || ""}`.toLowerCase().includes(q)) : res.data.items;
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  while (cells.length % 7) cells.push(null);
  const byDay = new Map<string, HodCalendarItem[]>();
  items.forEach((it) => byDay.set(it.date, [...(byDay.get(it.date) || []), it]));
  const qs = (mo: string) => `/leadership-action-meeting/calendar?month=${mo}${sp.owner ? `&owner=${sp.owner}` : ""}${sp.status ? `&status=${sp.status}` : ""}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ""}`;
  const withItems = cells.filter((d): d is string => !!d && (byDay.get(d)?.length || 0) > 0);
  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader title="Calendar" description="Task due dates and milestone end dates by day. Red is late." breadcrumbs={[{ label: "Leadership Action Meeting", href: "/leadership-action-meeting" }, { label: "Calendar" }]} />
      <ListFilters
        compact
        action="/leadership-action-meeting/calendar"
        search={sp.q}
        searchPlaceholder="Search tasks, projects or people"
        hidden={{ month }}
        resultLabel={`${items.length} item${items.length === 1 ? "" : "s"}`}
        fields={[
          { name: "owner", label: "Whose", type: "select", value: owner, defaultValue: "me", options: [{ id: "me", label: "Mine" }, { id: "all", label: "Everyone's" }, ...people.map((p) => ({ id: p.id, label: p.name }))] },
          { name: "status", label: "Status", type: "select", value: status, defaultValue: "open", options: [{ id: "open", label: "Open only" }, { id: "all", label: "Open and closed" }] },
        ]}
      />
      <div className="flex items-center gap-2">
        <Link href={qs(shift(month, -1))} aria-label="Previous month" className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-border hover:bg-surface-hover sm:h-9 sm:w-9"><ChevronLeft className="h-4 w-4" /></Link>
        <h2 className="min-w-[150px] text-center text-[15px] font-semibold text-heading">{MONTHS[m - 1]} {y}</h2>
        <Link href={qs(shift(month, 1))} aria-label="Next month" className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-border hover:bg-surface-hover sm:h-9 sm:w-9"><ChevronRight className="h-4 w-4" /></Link>
        {month !== today.slice(0, 7) && <Link href={qs(today.slice(0, 7))} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13px] hover:bg-surface-hover sm:h-9">This month</Link>}
      </div>
      <div className="hidden overflow-hidden rounded-xl border border-border bg-surface shadow-sm md:block">
        <div className="grid grid-cols-7 border-b border-border bg-surface-hover/50 text-[12px] text-muted">
          {DAYS.map((d) => <div key={d} className="px-2 py-1.5 font-medium">{d}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((d, i) => {
            const list = d ? byDay.get(d) || [] : [];
            return (
              <div key={i} className={`min-h-[104px] border-b border-r border-border p-1 ${!d ? "bg-surface-hover/30" : ""}`}>
                {d && (
                  <>
                    <span className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[12px] tabular-nums ${d === today ? "bg-primary font-semibold text-primary-foreground" : "text-subtle"}`}>{Number(d.slice(8))}</span>
                    <div className="mt-0.5 space-y-0.5">
                      {list.slice(0, 4).map((it) => <Item key={`${it.kind}-${it.id}-${it.title}`} it={it} />)}
                      {list.length > 4 && <span className="block px-1 text-[11.5px] text-muted">+{list.length - 4} more</span>}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <ul className="space-y-2 md:hidden">
        {withItems.length === 0 && <li className="text-[13px] text-muted">Nothing due this month.</li>}
        {withItems.map((d) => (
          <li key={d} className="rounded-xl border border-border bg-surface p-3 shadow-sm">
            <span className={`text-[12.5px] font-semibold ${d === today ? "text-primary" : "text-subtle"}`}>{DAYS[(new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7]} {Number(d.slice(8))} {MONTHS[m - 1].slice(0, 3)}</span>
            <div className="mt-1 space-y-1">{(byDay.get(d) || []).map((it) => <Item key={`${it.kind}-${it.id}-${it.title}`} it={it} />)}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
