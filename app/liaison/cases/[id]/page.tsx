import { AppBadge } from "@/components/ui/AppBadge";
import { milestonePhase } from "@/lib/liaison/milestone-metrics";
import { isClosedCaseStatus } from "@/lib/liaison/constants";
import React from "react";
import Link from "next/link";
import { Flag, Plus } from "lucide-react";
import { ErrorState, EmptyState } from "@/components/ui/feedback/States";
import { AddStageButton, CaseEditButton, CaseHistory, CaseStatusSelect, DeleteMilestoneButton, ReplanButton, SendForApprovalButton, StageList } from "@/components/liaison/CaseClient";
import { Card, DueChip, PriorityBadge, StatusBadge, fmtDate } from "@/components/liaison/bits";
import { DueDateCell } from "@/components/ui/data";
import { extractDateExtension } from "@/lib/utils/date-extension";
import { Avatar, RecordHero } from "@/components/liaison/RecordHero";
import { MilestoneTracker, type StepCheck, type StepPanel } from "@/components/liaison/MilestoneTracker";
import { addDays, buildTracker } from "@/lib/liaison/tracker";
import { MoreMenu } from "@/components/liaison/MoreMenu";
import { todayIST } from "@/lib/utils/date-utils";
import { CaseTimeline } from "@/components/liaison/CaseTimeline";
import { LIAISON_TASKS_ENABLED, projectHolidays } from "@/lib/liaison/constants";
import { getCaseRegisters, getLiaisonCase, getLiaisonContext, getLiaisonLookups, getLiaisonSettings } from "@/lib/actions/liaison";
import { CaseRegisters, ExportCaseButton, type RegisterLookups } from "@/components/liaison/CaseRegisters";
import { requireLiaisonPage } from "@/lib/permissions/liaison-pages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Milestone · Liaison · Chandak Workspace" };

/** "09 Dec" for the stage tracker; the year is in the facts and the chart. */
const fmtShort = (d: string) => fmtDate(d).replace(/ \d{4}$/, "");

// Letters, documents, payments and visits: hidden on the milestone page (owner, 29 Dec 2026). No milestone has ever used them; set true to bring them back.
const SHOW_REGISTERS = false;

export default async function LiaisonCasePage({ params }: { params: Promise<{ id: string }> }) {
  await requireLiaisonPage("LIAISON_MILESTONE_VIEW");
  const { id } = await params;
  const [ctx, res, regs, lookups, settings] = await Promise.all([getLiaisonContext(), getLiaisonCase(id), getCaseRegisters(id), getLiaisonLookups(), getLiaisonSettings()]);
  if (!res.success) return <ErrorState title="Couldn't open this milestone" message={res.error} />;
  const d = res.data;
  const c = d.case;
  // Days off for this milestone: its project's region's holidays count too.
  const calendar = settings.success ? { weekly_off: settings.data.weekly_off, holidays: projectHolidays(settings.data, c.project_id) } : undefined;
  const canAddTask = LIAISON_TASKS_ENABLED && ctx.success && (ctx.data.permissions.includes("LIAISON_TASK_CREATE") || ctx.data.permissions.includes("LIAISON_MANAGE"));
  const done = d.stages.filter((s) => s.status === "Done" || s.status === "Skipped").length;
  const unstaged = LIAISON_TASKS_ENABLED ? d.tasks.filter((t) => !t.stage_id || !d.stages.some((s) => s.id === t.stage_id)) : [];
  // Liaison tasks were removed (28 Dec 2026): old task rows no longer show on the milestone.
  const openTasks = LIAISON_TASKS_ENABLED ? d.tasks.filter((t) => t.status !== "Done") : [];
  const openStages = d.stages.filter((s) => s.status !== "Done" && s.status !== "Skipped").length;
  const me = ctx.success ? ctx.data.userId : "";
  const lk: RegisterLookups = {
    stages: d.stages.map((s) => ({ id: s.id, seq: s.seq, name: s.name })),
    authorities: lookups.success ? lookups.data.authorities.map((a) => ({ id: a.id, label: a.name })) : [],
    contacts: lookups.success ? lookups.data.contacts.map((x) => ({ id: x.id, label: x.designation ? `${x.name} (${x.designation})` : x.name })) : [],
    people: lookups.success ? lookups.data.people.map((p) => ({ id: p.id, label: p.name })) : [],
    tasks: LIAISON_TASKS_ENABLED ? d.tasks.map((t) => ({ id: t.id, label: `T-${t.task_no} · ${t.title}` })) : [],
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
      reviewHref: s.plan_status === "Pending" && d.can_stage_approve && s.approver_id === d.me ? `/liaison/approvals?review=stage:${s.id}` : null,
    };
  }

  // Header tiles: dates, progress, forecast and what is running today, each shown once on the page.
  const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86400000);
  const msStart = (c.start_date as string | null) || d.stages.map((s) => s.planned_start).filter(Boolean).sort()[0] || null;
  const msEnd = ((c.end_date as string | null) || (c.target_date as string | null)) || null;
  const msDays = msStart && msEnd ? dayDiff(msStart, msEnd) : null;
  const dayNow = msStart && msDays !== null ? Math.min(Math.max(dayDiff(msStart, today), 0), msDays) : null;
  const closedNow = isClosedCaseStatus(c.status) || d.master_statuses.some((m) => m.name === c.status && m.category === "Done");
  const pct = d.stages.length ? Math.round((done / d.stages.length) * 100) : 0;
  const late = tracker.slipDays > 0;
  const runningNow = d.stages.filter((s) => s.status !== "Done" && s.status !== "Skipped" && s.planned_start && s.planned_end && s.planned_start <= today && today <= s.planned_end).length;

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
            {!d.can_edit_case && <StatusBadge status={c.status} />}
            {c.priority && <PriorityBadge priority={String(c.priority)} />}
            {!isClosedCaseStatus(c.status) && milestonePhase(c.approval_status) === "waiting" && (
              <AppBadge variant="warning">Waiting for L{Number(c.approval_level) === 2 ? 2 : 1} approval</AppBadge>
            )}
            {d.type_name && <span className="rounded-full bg-sunken px-2.5 py-0.5 text-[12px] text-subtle">{d.type_name}</span>}
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {d.can_edit_case && <CaseStatusSelect id={c.id} status={c.status} canClose={d.can_close} openStages={openStages} openTasks={openTasks.length} statuses={d.master_statuses} />}
            {(d.can_edit_case || d.can_delete_case || (d.can_export && regs.success)) && (
              <MoreMenu label="More">
                {d.can_edit_case && !isClosedCaseStatus(c.status) && (
                  <Link href={`/liaison/milestones/${c.id}/edit`} className="h-10 items-center gap-2 rounded-md px-3 text-[13.5px] text-foreground hover:!bg-surface-hover">
                    <Flag className="h-4 w-4" aria-hidden /> Edit stages and plan
                  </Link>
                )}
                {d.can_edit_case && lookups.success && <CaseEditButton detail={d} lookups={lookups.data} />}
                {d.can_edit_case && d.has_template && !isClosedCaseStatus(c.status) && <ReplanButton id={c.id} />}
                {d.can_export && regs.success && <ExportCaseButton caseNo={c.case_no} stages={d.stages} data={regs.data} lk={lk} />}
                {d.can_delete_case && <DeleteMilestoneButton caseId={c.id} caseNo={c.case_no} title={c.title} />}
              </MoreMenu>
            )}
            {d.can_add_stage && !isClosedCaseStatus(c.status) && (
              <AddStageButton />
            )}
            {d.can_edit_case && !isClosedCaseStatus(c.status) && milestonePhase(c.approval_status) === "open" && <SendForApprovalButton id={c.id} />}
          </div>
        }
        facts={[
          ["Owner", d.owner_name ? <span key="o" className="inline-flex items-center gap-1.5"><Avatar name={d.owner_name} size={20} />{d.owner_name}</span> : "—"],
          ...(d.parent_case
            ? [
                [
                  "Parent milestone",
                  <Link key="p" href={`/liaison/cases/${d.parent_case.id}`} className="font-semibold text-primary hover:underline">
                    {d.parent_case.case_no} · {d.parent_case.title}
                  </Link>,
                ] as [string, React.ReactNode],
              ]
            : []),
          ...(c.route ? [["Route", <span key="r" className="font-semibold">{String(c.route)}</span>] as [string, React.ReactNode]] : []),
        ]}
      />

      <section aria-label="Milestone summary" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs">
          <p className="text-[12px] font-medium text-muted">Dates</p>
          <p className="mt-0.5 text-[15px] font-bold tabular-nums text-heading">
            {msStart ? fmtDate(msStart) : "—"} – {msEnd ? <DueDateCell value={msEnd} done={closedNow} extension={extractDateExtension(c)} /> : "—"}
          </p>
          <p className="mt-0.5 text-[12px] tabular-nums text-subtle">
            {msDays !== null ? `${msDays} days${dayNow !== null && !closedNow ? ` · day ${dayNow} today` : ""}` : "Dates not set"}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs">
          <p className="text-[12px] font-medium text-muted">Progress</p>
          <p className="mt-0.5 text-[15px] font-bold tabular-nums text-heading">{done} of {d.stages.length} stages done</p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Stages done">
            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(pct, 2)}%` }} />
          </div>
        </div>
        <div className={`rounded-xl border px-4 py-3 shadow-xs ${late ? "border-danger-border bg-danger-soft" : "border-success-border bg-success-soft"}`}>
          <p className={`text-[12px] font-medium ${late ? "text-danger-text" : "text-success-text"}`}>Forecast</p>
          <p className={`mt-0.5 text-[15px] font-bold ${late ? "text-danger-text" : "text-success-text"}`}>{closedNow ? "Finished" : late ? `${tracker.slipDays} days behind` : "On schedule"}</p>
          <p className={`mt-0.5 text-[12px] tabular-nums ${late ? "text-danger-text" : "text-success-text"}`}>
            {tracker.forecastEnd || msEnd ? `Expected end ${fmtDate((tracker.forecastEnd || msEnd) as string)}` : "No end date"}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs">
          <p className="text-[12px] font-medium text-muted">Running now</p>
          <p className="mt-0.5 text-[15px] font-bold tabular-nums text-heading">
            {runningNow ? `${runningNow} stage${runningNow === 1 ? "" : "s"}${runningNow > 1 ? " in parallel" : ""}` : "No stage today"}
          </p>
          <p className="mt-0.5 text-[12px] text-subtle">{openStages} of {d.stages.length} still open</p>
        </div>
      </section>

      {d.stages.length > 0 && (
        <MilestoneTracker
          summary={tracker}
          panels={panels}
          today={today}
          calendar={calendar}
          startLabel={c.start_date ? fmtDate(c.start_date as string) : d.stages[0].planned_start ? fmtDate(d.stages[0].planned_start) : null}
          plannedEndLabel={tracker.plannedEnd ? fmtDate(tracker.plannedEnd) : null}
          forecastLabel={tracker.forecastEnd ? fmtDate(tracker.forecastEnd) : null}
          stagesPanel={lookups.success ? <StageList detail={d} canAddTask={canAddTask} lookups={lookups.data} /> : <ErrorState title="Couldn't load the stage lists" message={lookups.error} />}
          historyPanel={<CaseHistory rows={d.history} />}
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
              calendar={calendar}
              data={{
                id: c.id,
                case_no: c.case_no,
                title: c.title,
                project_name: d.project_name,
                route: (c.route as string) || null,
                target_date: (c.target_date as string) || null,
                owner_name: d.owner_name,
                stages: d.stages.map((s) => ({ id: s.id, seq: s.seq, name: s.name, responsible_party: s.responsible_party, owner_name: s.owner_name, planned_start: s.planned_start, planned_end: s.planned_end, actual_end: s.actual_end, status: s.status, is_milestone: s.is_milestone })),
              }}
            />
          </div>
        </details>
      )}

      {(d.stages.length === 0 || LIAISON_TASKS_ENABLED) && (
      <div className={`grid gap-4 ${LIAISON_TASKS_ENABLED ? "lg:grid-cols-[minmax(0,1fr)_340px]" : ""}`}>
        <div className="min-w-0">
          <Card title="Stages" className="scroll-mt-20" id="stages">
            {lookups.success ? <StageList detail={d} canAddTask={canAddTask} lookups={lookups.data} /> : <ErrorState title="Couldn't load the stage lists" message={lookups.error} />}
          </Card>
        </div>
        <aside className="min-w-0 space-y-4">
          {LIAISON_TASKS_ENABLED && (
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
          )}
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
      )}

      {SHOW_REGISTERS && regs.success && (
        <CaseRegisters
          caseId={c.id}
          data={regs.data}
          lk={lk}
          me={me}
        />
      )}

      {d.stages.length === 0 && (
        <Card title="History">
          <CaseHistory rows={d.history} />
        </Card>
      )}
    </div>
  );
}
