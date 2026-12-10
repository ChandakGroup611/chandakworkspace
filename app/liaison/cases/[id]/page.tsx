import React from "react";
import Link from "next/link";
import { ArrowLeft, Plus } from "lucide-react";
import { ErrorState, EmptyState } from "@/components/ui/feedback/States";
import { CaseStatusSelect, StageList } from "@/components/liaison/CaseClient";
import { Card, DueChip, StatusBadge, fmtDate } from "@/components/liaison/bits";
import { getLiaisonCase, getLiaisonContext } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison case · Chandak Workspace" };

export default async function LiaisonCasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [ctx, res] = await Promise.all([getLiaisonContext(), getLiaisonCase(id)]);
  if (!res.success) return <ErrorState title="Couldn't open this case" message={res.error} />;
  const d = res.data;
  const c = d.case;
  const canAddTask = ctx.success && (ctx.data.permissions.includes("LIAISON_TASK_CREATE") || ctx.data.permissions.includes("LIAISON_MANAGE"));
  const done = d.stages.filter((s) => s.status === "Done" || s.status === "Skipped").length;

  return (
    <div className="space-y-4 pb-6">
      <div className="relative overflow-hidden rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary to-accent" aria-hidden />
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
          <Link href="/liaison/cases" className="inline-flex items-center gap-1 hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" /> Back to cases</Link>
          <span>·</span>
          <span>{c.case_no}</span>
          {d.type_name && <><span>·</span><span>{d.type_name}</span></>}
        </div>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-[22px] font-bold text-heading sm:text-[24px]">{c.title}</h1>
            <div className="mt-2"><StatusBadge status={c.status} /></div>
          </div>
          <div className="flex flex-wrap gap-2">
            {d.can_edit_case && <CaseStatusSelect id={c.id} status={c.status} />}
            {canAddTask && (
              <Link href={`/liaison/tasks/new?project=${c.project_id}&case=${c.id}`} className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
                <Plus className="h-4 w-4" /> Add task
              </Link>
            )}
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-4 sm:grid-cols-5">
          {[
            ["Project", d.project_name],
            ["Owner", d.owner_name || "—"],
            ["Stages done", `${done} of ${d.stages.length}`],
            ["Started", fmtDate(c.start_date as string | null)],
            ["Target", fmtDate(c.target_date as string | null)],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="text-[12px] text-muted">{k}</dt>
              <dd className="mt-0.5 text-[13.5px] font-medium text-foreground">{v}</dd>
            </div>
          ))}
        </dl>
        {c.route ? <p className="mt-3 text-[12.5px] text-subtle">Route: {String(c.route)}</p> : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card title={`Stages (${d.stages.length})`}>
          <StageList detail={d} />
        </Card>
        <Card title={`Tasks (${d.tasks.length})`}>
          {d.tasks.length ? (
            <ul className="divide-y divide-border">
              {d.tasks.map((t) => (
                <li key={t.id}>
                  <Link href={`/liaison/tasks/${t.id}`} className="flex flex-col gap-1 py-2.5 hover:bg-surface-hover">
                    <span className="text-[13.5px] font-medium text-foreground">{t.title}</span>
                    <span className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
                      T-{t.task_no} · {t.owner_name}
                      <StatusBadge status={t.status} />
                      <DueChip due={t.due_date} done={t.status === "Done"} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact title="No tasks on this case" />
          )}
        </Card>
      </div>
    </div>
  );
}
