import React from "react";
import Link from "next/link";
import { Flag, Plus } from "lucide-react";
import { ErrorState, EmptyState } from "@/components/ui/feedback/States";
import { CaseEditButton, CaseHistory, CaseStatusSelect, DeleteMilestoneButton, ReplanButton, StageList } from "@/components/liaison/CaseClient";
import { Card, DueChip, StatusBadge, fmtDate } from "@/components/liaison/bits";
import { DueDateCell } from "@/components/ui/data";
import { extractDateExtension } from "@/lib/utils/date-extension";
import { Avatar, RecordHero } from "@/components/liaison/RecordHero";
import { MilestoneTracker, type StepCheck, type StepPanel } from "@/components/liaison/MilestoneTracker";
import { addDays, buildTracker } from "@/lib/liaison/tracker";
import { MoreMenu } from "@/components/liaison/MoreMenu";
import { todayIST } from "@/lib/utils/date-utils";
import { CaseTimeline } from "@/components/liaison/CaseTimeline";
import { getCaseRegisters, getLiaisonCase, getLiaisonContext, getLiaisonLookups, getLiaisonSettings } from "@/lib/actions/liaison";
import { CaseRegisters, ExportCaseButton, type RegisterLookups } from "@/components/liaison/CaseRegisters";

export const dynamic = "force-dynamic";
export const metadata = { title: "Milestone · Liaison · Chandak Workspace" };

/** "09 Dec" for the stage tracker; the year is in the facts and the chart. */
const fmtShort = (d: string) => fmtDate(d).replace(/ \d{4}$/, "");

export default async function LiaisonCasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [ctx, res, regs, lookups, settings] = await Promise.all([getLiaisonContext(), getLiaisonCase(id), getCaseRegisters(id), getLiaisonLookups(), getLiaisonSettings()]);
  if (!res.success) return <ErrorState title="Couldn't open this milestone" message={res.error} />;
  const d = res.data;
  const c = d.case;
  const canAddTask = ctx.success && (ctx.data.permissions.includes("LIAISON_TASK_CREATE") || ctx.data.permissions.includes("LIAISON_MANAGE"));
  const done = d.stages.filter((s) => s.status === "Done" || s.status === "Skipped").length;
  const unstaged = d.tasks.filter((t) => !t.stage_id || !d.stages.some((s) => s.id === t.stage_id));
  const openTasks = d.tasks.filter((t) => t.status !== "Done");
  const openStages = d.stages.filter((s) => s.status !== "Done" && s.status !== "Skipped").length;
  const me = ctx.success ? ctx.data.userId : "";
  const lk: RegisterLookups = {
    stages: d.stages.map((s) => ({ id: s.id, seq: s.seq, name: s.name })),
    authorities: lookups.success ? lookups.data.authorities.map((a) => ({ id: a.id, label: a.name })) : [],
    contacts: lookups.success ? lookups.data.contacts.map((x) => ({ id: x.id, label: x.designation ? `${x.name} (${x.designation})` : x.name })) : [],
    people: lookups.success ? lookups.data.people.map((p) => ({ id: p.id, label: p.name })) : [],
    tasks: d.tasks.map((t) => ({ id: t.id, label: `T-${t.task_no} · ${t.title}` })),
  };

  // Step tracker: when each waiting step went to its authority (latest audit entry per stage).
  const today = todayIST();
  const waitingSince: Record<string, string> = {};
  for (const h of d.history) {
    if (h.entity_type !== "stage" || h.new_display !== "Waiting on authority") continue;
    const seq = Number(/^Stage (\d+)\b/.exec(h.field_label || "")?.[1]);
    const st = d.stages.find((x) => x.seq === seq);
    if (st && !waitingSince[st.id]) waitingSince[st.id] = h.created_at.slice(0, 10);
  }
  const tracker = buildTracker(d.stages, today, waitingSince);
  const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
  const checksFor = (stageId: string): StepCheck[] => {
    if (!regs.success) return [];
    const r = regs.data;
    const mine = (rows: Record<string, unknown>[]) => rows.filter((x) => x.stage_id === stageId);
    return [
      ...mine(r.documents).map((x) => ({ label: str(x.name) || "Document", kind: "Document", status: str(x.status) || "Needed", ok: ["Collected", "Submitted", "Accepted"].includes(String(x.status)) })),
      ...mine(r.letters).map((x) => ({ label: `${x.direction === "In" || x.direction === "Inward" ? "Letter received" : "Letter sent"}: ${str(x.subject) || str(x.ref_no) || "untitled"}`, kind: "Letter", status: str(x.status) || "Logged", ok: true })),
      ...mine(r.payments).map((x) => ({ label: `${str(x.purpose) || "Payment"}${x.amount ? ` ₹${Number(x.amount).toLocaleString("en-IN")}` : ""}`, kind: "Payment", status: str(x.status) || "Planned", ok: x.status === "Paid" })),
      ...mine(r.followups).map((x) => ({ label: `${str(x.kind) || "Visit"}${x.held_on ? ` on ${fmtDate(String(x.held_on))}` : ""}${str(x.outcome) ? `: ${x.outcome}` : ""}`, kind: "Follow-up", status: "Logged", ok: true })),
    ];
  };
  const panels: Record<string, StepPanel> = {};
  for (const s of d.stages) {
    const t = tracker.steps.find((x) => x.id === s.id)!;
    const closed = s.status === "Done" || s.status === "Skipped";
    const plan = s.planned_start && s.planned_end ? `${fmtShort(s.planned_start)} – ${fmtDate(s.planned_end)}` : s.planned_end ? `By ${fmtDate(s.planned_end)}` : "Not planned";
    let actual = "On plan";
    let actualLate = false;
    if (s.status === "Skipped") actual = "Skipped";
    else if (closed) {
      actual = s.actual_end ? `Done ${fmtDate(s.actual_end)}` : "Done";
      actualLate = t.lateDays > 0;
    } else if (t.isCurrent && t.lateDays > 0) {
      actual = `${t.lateDays} day${t.lateDays === 1 ? "" : "s"} past plan`;
      actualLate = true;
    } else if (!t.isCurrent && s.planned_end && tracker.slipDays > 0) {
      actual = `Forecast ${fmtDate(addDays(s.planned_end, tracker.slipDays))}`;
      actualLate = true;
    } else if (!s.planned_end) actual = "No date yet";
    panels[s.id] = {
      authority: s.plan_status === "Pending" ? (s.approver_name ? `Approver ${s.approver_name}` : "Needs approval") : s.authority_name,
      owner: s.owner_name || s.responsible_party,
      stageOwner: s.owner_name || null,
      primaryOwner: s.owner_name || d.owner_name || null,
      responsibleParty: s.responsible_party || null,
      plan,
      actual,
      actualLate,
      since: t.since ? fmtDate(t.since) : null,
      plannedStart: s.planned_start || null,
      plannedEnd: s.planned_end || null,
      actualStart: s.actual_start || null,
      actualEnd: s.actual_end || null,
      dependsOnIds: s.depends_on_stage_ids || [],
      remarks: s.remarks || null,
      checks: checksFor(s.id),
      tasks: d.tasks
        .filter((task) => task.stage_id === s.id)
        .map((task) => ({
          id: task.id,
          taskNo: task.task_no,
          title: task.title,
          status: task.status,
          ownerName: task.owner_name || null,
          dueDate: task.due_date ? fmtDate(task.due_date) : null,
        })),
      taskHref: s.task_id ? `/liaison/tasks/${s.task_id}` : null,
      reviewHref: s.plan_status === "Pending" && d.can_stage_approve && s.approver_id === d.me ? `/liaison/approvals?review=stage:${s.id}` : null,
    };
  }

  return (
    <div className="space-y-4 pb-6">
      <RecordHero
        crumbs={[
          { label: "Liaison", href: "/liaison" },
          { label: d.project_name, href: `/liaison/projects/${c.project_id}` },
          { label: "Milestones", href: "/liaison/milestones" },
          { label: c.case_no },
        ]}
        title={c.title}
        chips={
          <>
            <StatusBadge status={c.status} />
            {d.type_name && <span className="rounded-full bg-sunken px-2.5 py-0.5 text-[12px] text-subtle">{d.type_name}</span>}
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {d.can_edit_case && <CaseStatusSelect id={c.id} status={c.status} canClose={d.can_close} openStages={openStages} openTasks={openTasks.length} />}
            {(d.can_edit_case || d.can_delete_case || (d.can_export && regs.success)) && (
              <MoreMenu label="More">
                {d.can_edit_case && !["Closed", "Dropped"].includes(c.status) && (
                  <Link href={`/liaison/milestones/${c.id}/edit`} className="h-10 items-center gap-2 rounded-md px-3 text-[13.5px] text-foreground hover:!bg-surface-hover">
                    <Flag className="h-4 w-4" aria-hidden /> Edit stages and plan
                  </Link>
                )}
                {d.can_edit_case && lookups.success && <CaseEditButton detail={d} lookups={lookups.data} />}
                {d.can_edit_case && d.has_template && !["Closed", "Dropped"].includes(c.status) && <ReplanButton id={c.id} />}
                {d.can_export && regs.success && <ExportCaseButton caseNo={c.case_no} stages={d.stages} tasks={d.tasks} data={regs.data} lk={lk} />}
                {d.can_delete_case && <DeleteMilestoneButton caseId={c.id} caseNo={c.case_no} title={c.title} />}
              </MoreMenu>
            )}
            {d.can_edit_case && d.stages.length > 0 && !["Closed", "Dropped"].includes(c.status) && (
              <Link href={`/liaison/milestones/${c.id}/edit`} className="inline-flex h-10 items-center gap-2 rounded-md border border-border bg-surface px-3 text-[14px] font-medium text-foreground hover:bg-surface-hover sm:h-9">
                <Plus className="h-4 w-4" /> Add stage
              </Link>
            )}
            {canAddTask && !["Closed", "Dropped"].includes(c.status) && (
              <Link href={`/liaison/tasks/new?project=${c.project_id}&case=${c.id}`} className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
                <Plus className="h-4 w-4" /> Add task
              </Link>
            )}
          </div>
        }
        facts={[
          ["Owner", d.owner_name ? <span key="o" className="inline-flex items-center gap-1.5"><Avatar name={d.owner_name} size={20} />{d.owner_name}</span> : "—"],
          ["Progress", `${done} of ${d.stages.length} stages`],
          ["Open tasks", String(openTasks.length)],
          ["Started", fmtDate(c.start_date as string | null)],
          ["Target", c.target_date ? <DueDateCell key="t" value={c.target_date} done={c.status === "Closed" || c.status === "Dropped"} extension={extractDateExtension(c)} /> : "—"],
          ...(c.route ? [["Route", <span key="r" className="font-semibold">{String(c.route)}</span>] as [string, React.ReactNode]] : []),
        ]}
      />

      {d.stages.length === 0 && (
        <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface px-4 py-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-[15px] font-semibold text-heading">No stages yet</h2>
            <p className="mt-0.5 text-[13px] text-subtle">Add the stages this milestone goes through. Each stage gets an owner, a due date and its own task.</p>
          </div>
          {d.can_edit_case && !["Closed", "Dropped"].includes(c.status) && (
            <Link href={`/liaison/milestones/${c.id}/edit`} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
              <Flag className="h-4 w-4" /> Add stages
            </Link>
          )}
        </section>
      )}

      {d.stages.length > 0 && (
        <MilestoneTracker
          summary={tracker}
          panels={panels}
          today={today}
          calendar={settings.success ? { weekly_off: settings.data.weekly_off, holidays: settings.data.holidays } : undefined}
          startLabel={c.start_date ? fmtDate(c.start_date as string) : d.stages[0].planned_start ? fmtDate(d.stages[0].planned_start) : null}
          plannedEndLabel={tracker.plannedEnd ? fmtDate(tracker.plannedEnd) : null}
          forecastLabel={tracker.forecastEnd ? fmtDate(tracker.forecastEnd) : null}
          nextKeyLabel={tracker.nextKey ? `${tracker.nextKey.name}${d.stages.find((x) => x.id === tracker.nextKey!.id)?.planned_end ? ` · ${fmtShort(d.stages.find((x) => x.id === tracker.nextKey!.id)!.planned_end!)}` : ""}` : null}
        />
      )}

      {d.stages.some((s) => s.planned_start && s.planned_end) && (
        <details className="rounded-xl border border-border bg-surface shadow-xs">
          <summary className="cursor-pointer list-none px-4 py-3 text-[14px] font-semibold text-heading hover:bg-surface-hover">
            Classic timeline chart
          </summary>
          <div className="border-t border-border p-4">
            <CaseTimeline
              calendar={settings.success ? { weekly_off: settings.data.weekly_off, holidays: settings.data.holidays } : undefined}
              data={{
                id: c.id,
                case_no: c.case_no,
                title: c.title,
                project_name: d.project_name,
                route: (c.route as string) || null,
                target_date: (c.target_date as string) || null,
                stages: d.stages.map((s) => ({ id: s.id, seq: s.seq, name: s.name, responsible_party: s.responsible_party || s.owner_name, planned_start: s.planned_start, planned_end: s.planned_end, actual_end: s.actual_end, status: s.status, is_milestone: s.is_milestone })),
              }}
            />
          </div>
        </details>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <Card title="Stages and their tasks">
            {lookups.success ? <StageList detail={d} canAddTask={canAddTask} lookups={lookups.data} /> : <ErrorState title="Couldn't load the stage lists" message={lookups.error} />}
          </Card>
        </div>
        <aside className="min-w-0 space-y-4">
          <Card title={`Open tasks (${openTasks.length})`}>
            {openTasks.length ? (
              <ul className="-mx-1 divide-y divide-border">
                {openTasks.map((t) => (
                  <li key={t.id}>
                    <Link href={`/liaison/tasks/${t.id}`} className="flex flex-col gap-1 rounded-md px-1 py-2.5 hover:bg-surface-hover">
                      <span className="text-[13.5px] font-medium text-foreground">{t.title}</span>
                      <span className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
                        T-{t.task_no} · {t.owner_name}
                        <DueChip due={t.due_date} done={false} extension={extractDateExtension(t)} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState compact title="Nothing open" description={d.tasks.length ? "Every task on this milestone is done." : "Add a task from any stage."} />
            )}
          </Card>
          {unstaged.length > 0 && (
            <Card title={`Not linked to a stage (${unstaged.length})`}>
              <ul className="-mx-1 divide-y divide-border">
                {unstaged.map((t) => (
                  <li key={t.id}>
                    <Link href={`/liaison/tasks/${t.id}`} className="flex items-center justify-between gap-2 rounded-md px-1 py-2 text-[13px] hover:bg-surface-hover">
                      <span className="min-w-0 truncate">{t.title}</span>
                      <StatusBadge status={t.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </aside>
      </div>

      {regs.success && (
        <CaseRegisters
          caseId={c.id}
          data={regs.data}
          lk={lk}
          me={me}
        />
      )}

      <Card title="History">
        <CaseHistory rows={d.history} />
      </Card>
    </div>
  );
}
