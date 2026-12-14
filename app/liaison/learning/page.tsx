import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";

export const metadata = { title: "Liaison learning guide · Chandak Workspace" };

type Step = {
  id: string;
  title: string;
  /** Why this step exists, in one line. */
  purpose: string;
  who: string;
  links: { label: string; href: string }[];
  how: string[];
  tip?: string;
};

/**
 * Start-to-end guide for the Liaison Tracker. Plain steps in the order the work happens,
 * each with the screen to open. Keep it in step with the screens when they change.
 */
const STEPS: Step[] = [
  {
    id: "access",
    title: "Give people access",
    purpose: "Each person sees only the projects and actions their role allows.",
    who: "Liaison admin",
    links: [{ label: "Open Access & roles", href: "/liaison/settings/rbac" }],
    how: [
      "Open Access & roles and pick the person.",
      "Choose a role: Liaison viewer, Liaison executive, Liaison manager, Management or Liaison admin.",
      "Choose the projects they work on, or all projects.",
      "Save. The person sees the Liaison Tracker the next time they open the app.",
    ],
    tip: "Executives add and update their own tasks. Managers also open cases, approve and delete. Admins also manage masters, settings and the recycle bin.",
  },
  {
    id: "rules",
    title: "Set the rules",
    purpose: "Approval, alerts and working days apply to every project.",
    who: "Liaison admin",
    links: [{ label: "Open Settings", href: "/liaison/settings" }],
    how: [
      "Approval mandatory: choose Yes if every task and every stage must be approved before it is done. With Yes, a task needs a reviewer and the owner cannot approve their own task.",
      "Send alerts by email too: choose Yes to send assignments, approvals and reminders by email as well as in the app.",
      "Working days: tick the weekly off days (Sunday by default).",
      "Holidays: add each holiday with its date. Stage plans skip weekly off days and holidays.",
    ],
    tip: "Every change here is written to the settings history with who changed it and when.",
  },
  {
    id: "masters",
    title: "Set up the masters",
    purpose: "Projects, authorities and contacts are picked from lists everywhere else.",
    who: "Liaison admin",
    links: [{ label: "Open Masters", href: "/liaison/masters" }],
    how: [
      "Projects: add each site with a short code, for example SVP for SVP Nagar.",
      "Sub-projects: add towers or phases under a project if you track them separately.",
      "Authorities: add each office you deal with, such as MHADA Mumbai Board, MTNL Corporate or the Fire department.",
      "Authority contacts: add the officers you meet, with phone and designation.",
      "Liaison types: add the kinds of work, such as Fire NOC or Lease of PSU premises.",
    ],
    tip: "Archive a master you no longer use. It stays on past records and can be restored from the recycle bin.",
  },
  {
    id: "templates",
    title: "Save a route (optional)",
    purpose: "A saved route is the usual set of stages for one kind of approval. Pick it on Create milestone to fill the stages in one go, then change anything you need.",
    who: "Liaison admin",
    links: [{ label: "Open Saved routes", href: "/liaison/masters/templates" }],
    how: [
      "Select New saved route and give it a name and liaison type. A saved route only fills in Create milestone for you; it never makes tasks or changes existing milestones.",
      "Stages: add each step with who is responsible, the authority and the working days it takes.",
      "Start offset: leave it empty to start after the previous stage, or give days from the case start to run stages side by side.",
      "Tick Unscheduled for steps with no fixed date (for example renewal), Milestone for key moments, and Needs approval where a manager must sign off.",
      "Default owner: the person who usually handles the stage, for example Avinash for BMC. Every new milestone starts with that owner on the stage.",
      "Needs approval and Default approver: the approval and the approver are filled in on Create milestone, and can be changed there.",
      "Depends on: tick the earlier stages that must finish first. A stage without a start day then starts the working day after them, so stages that wait only on stage 1 run side by side.",
      "Documents and Risks: list what must be collected and what can go wrong, with the mitigation.",
      "Save. The card shows the number of stages, documents and risks and the total working days.",
    ],
  },
  {
    id: "milestone",
    title: "Create a milestone",
    purpose: "A milestone is something to achieve, such as the NOC from BMC, planned as stages. Each stage becomes a task, after approval where it needs one.",
    who: "Anyone whose role has Create milestones and cases",
    links: [
      { label: "Open Milestones", href: "/liaison/milestones" },
      { label: "Create milestone", href: "/liaison/milestones/new" },
      { label: "Open Approvals", href: "/liaison/approvals" },
    ],
    how: [
      "Select Create milestone. On the Milestone tab give it a name, the project, the owner, the start date and the end date it must be achieved by.",
      "Optional: Copy stages from a saved route fills the stages, documents, owners and approvals from a saved route. Everything stays editable. Check every date and owner after.",
      "Add each stage: what it is, who does it, the task type and the due date. Leave the start date blank to start after the stages it waits for.",
      "Starts after: tick the stages above that must finish first.",
      "Documents for this stage: add each paper needed and attach its file if you have it (up to 25 MB each). They go on the milestone's document list and on the task's checklist.",
      "Needs approval: tick it and choose whose approval. The approver's role needs Approve milestone stages.",
      "Create milestone. Stages without approval get their task at once. The others go to the approver, shown on the Approvals page in the sidebar.",
      "The approver selects Approve to make the task, or Send back with a reason. Change the stage with Edit milestone and save to send it again.",
      "Work the task as usual. When it starts, the stage is in progress; when it is done, the stage is done. A stage that needed approval is signed off by its approver on the task.",
      "Edit milestone lets you change stages and add more. Changes reach the stage's task; moving a saved date needs a reason.",
    ],
    tip: "On each task, the Milestone card shows the stage, its due date against the first plan, what it waits for and whether it is on track, at risk or late.",
  },
  {
    id: "case",
    title: "Open a case",
    purpose: "A case is one approval being pursued, for example the MTNL lease for the site office.",
    who: "Liaison manager",
    links: [
      { label: "Open Cases", href: "/liaison/cases" },
      { label: "Open a new case", href: "/liaison/cases?new=1" },
    ],
    how: [
      "Select New case, or Open a case from a project page so the project is already chosen.",
      "Pick the project, liaison type, owner and manager, and the template.",
      "Set the start date. Every stage gets planned dates from the template, skipping weekly off days and holidays.",
      "Save. The template's documents and risks are copied into the case, and the target date is the last planned stage.",
    ],
    tip: "Edit changes title, owner, dates or priority later. Re-plan dates works the plan out again from the template, for example after moving the start date. Done stages keep their actual dates.",
  },
  {
    id: "stages",
    title: "Run the stages",
    purpose: "The stage list and timeline show where the case is and what is late.",
    who: "Executive and manager",
    links: [{ label: "Open Cases", href: "/liaison/cases" }],
    how: [
      "Open the case. The current stage is marked Now; late stages are marked Behind plan.",
      "Change a stage's status as work moves: Not started, In progress, Waiting on authority, Done or Skipped. Done records today as the actual date.",
      "If a stage needs approval, a manager selects Approve first. The stage then shows who approved it and when.",
      "Marking a stage done while earlier stages are open asks you to confirm.",
      "Each stage can have a stage owner, the person answerable for it. The owner's name shows on the stage, and the daily reminder tells them when it is behind plan.",
      "Depends on: in Edit, tick the stages that must be done first. The stage shows After stage 1, or Waiting on stage 1 while that is open, and cannot be started or marked done until then (Skipped also counts as finished).",
      "If a stage it depends on ends late, or its plan end is extended, this stage moves later by the same days. The first plan is kept as the baseline, and the move is written in the case history.",
      "Add stage, edit, move up or down, or remove a stage with a reason. Numbers close up after a removal.",
      "The timeline chart shows every stage on a calendar, with the weekly off days and holidays from Settings and today marked. It switches between days, weeks and months to fit the plan; you can pick the scale too.",
    ],
  },
  {
    id: "registers",
    title: "Keep the registers",
    purpose: "Letters, documents, payments, visits and risks for the case, all in one place.",
    who: "Executive",
    links: [{ label: "Open Cases", href: "/liaison/cases" }],
    how: [
      "Letters: record each inward or outward letter with its number, date, stage and reply due date. Attach the scan with Attach files (PDF, images, Word, Excel or email, up to 25 MB each). View and Download open a secure link.",
      "Documents: move each one from Needed to Collected, Submitted, Accepted or Returned, and name who is getting it.",
      "Payments: enter the amount before tax with GST % and TDS %. The form shows the amount to pay. A paid payment needs the date it was paid.",
      "Visits and calls: log who you met, what happened and the next step with its date.",
      "Risks: set impact, likelihood, owner and status (Open, Watching or Closed).",
      "The tiles above the registers show replies overdue, documents submitted, amount paid, last visit and open risks.",
    ],
  },
  {
    id: "tasks",
    title: "Plan and finish tasks",
    purpose: "Tasks are the visits, letters, follow-ups and payments people actually do.",
    who: "Executive and manager",
    links: [
      { label: "Open Tasks", href: "/liaison/tasks" },
      { label: "Add a task", href: "/liaison/tasks/new" },
    ],
    how: [
      "Select Add task to this stage on the case, or New task on the Tasks page.",
      "Basic information: title, type and priority. Where it belongs: project, case, stage and authority. People: owner, reviewer, co-owners and watchers.",
      "Schedule: start, due date, reminder, repeat (daily, weekly, every 2 weeks or monthly) and Depends on another task.",
      "Checklist and documents: add the items to tick off.",
      "On the task, use Start work, Waiting on authority, On hold and Done. Post an update after each visit or call.",
      "A task that depends on another cannot be done until that one is done. When the last task on a stage is done, you are asked whether to mark the stage done too.",
      "A repeating task creates the next one when it is done. Monthly tasks keep the month end, for example 31 Dec then 31 Jan.",
      "Switch between List, Board and Calendar. Export to Excel gives the filtered list.",
    ],
  },
  {
    id: "approvals",
    title: "Approve or reject",
    purpose: "Work marked for approval cannot be done until someone signs it off.",
    who: "Reviewer or manager",
    links: [{ label: "Open Tasks", href: "/liaison/tasks" }],
    how: [
      "Tick Needs internal approval on the task and choose a reviewer.",
      "The reviewer opens the task and selects Approve, or Reject with a reason.",
      "After a rejection the owner fixes it and selects Send for approval again with what changed.",
      "Once approved, the owner marks the task done.",
      "With Approval mandatory set to Yes, every task needs a reviewer and the owner can never approve their own task, whatever their role.",
    ],
  },
  {
    id: "followup",
    title: "Follow up every day",
    purpose: "The dashboard and reminders show what needs attention.",
    who: "Everyone",
    links: [{ label: "Open Dashboard", href: "/liaison" }],
    how: [
      "The dashboard shows open, overdue and waiting-on-authority tasks, open cases and work done this week. Click any number, bar or chart point to open the list behind it, then click a row to open the record.",
      "The timeline chart shows all cases side by side, one case's stages, or your open tasks. Pick from the list above the chart.",
      "What needs a look lists overdue replies and urgent tasks. Next 14 days lists what is coming up.",
      "Reminders arrive in the app (and by email if switched on) on the day you chose for each task.",
      "Recent activity shows the latest changes across your projects.",
    ],
  },
  {
    id: "reports",
    title: "Report and export",
    purpose: "Share progress without copying data by hand.",
    who: "Manager and management",
    links: [{ label: "Open Reports", href: "/liaison/reports" }, { label: "Open Timeline", href: "/liaison/timeline" }],
    how: [
      "Reports has Stage delays, Letters awaiting reply, Payments, Visits and calls, and Risks across the cases you can see.",
      "Timeline (in the sidebar, and as a tab in Reports) shows every case on one chart, from its first planned start to its last end, filled by how many stages are done. Filter by project, or include closed cases, and pick a case to see its stages.",
      "Export to Excel downloads every report in one workbook.",
      "On a case, Export case downloads its stages, tasks and registers in one workbook.",
    ],
  },
  {
    id: "close",
    title: "Close the case",
    purpose: "A closed case leaves the open lists but keeps its full history.",
    who: "Manager",
    links: [{ label: "Open Cases", href: "/liaison/cases" }],
    how: [
      "When the approval is received, set the case status to Closed and give a reason.",
      "If stages or tasks are still open you are told how many. They stay as they are.",
      "Use Dropped if the case will not go ahead.",
      "The History card on the case lists every change with who made it and when.",
    ],
  },
  {
    id: "recycle",
    title: "Fix mistakes",
    purpose: "Nothing is lost by a wrong delete.",
    who: "Manager and admin",
    links: [{ label: "Open Recycle bin", href: "/liaison/recycle-bin" }],
    how: [
      "Deleting a task asks for a reason. Removing a letter, document, payment, visit, risk or file, or archiving a master or template, moves it to the recycle bin.",
      "Open Recycle bin, filter by type or search, tick one or more records and select Restore.",
      "A Liaison admin can also select Delete permanently, with a reason. This cannot be undone. Files go with their letter or document.",
      "Records still linked to other work, such as an authority used on tasks, stay in the recycle bin. The audit log always keeps a line for what was deleted.",
    ],
  },
];

export default function LiaisonLearningPage() {
  return (
    <div className="w-full space-y-4 pb-10">
      <PageHeader
        title="Learning guide"
        description="The Liaison Tracker from start to end, step by step, with the screen to open for each step."
        breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Learning guide" }]}
      />

      {/* Steps at a glance: a row of chips on the phone, a sticky list beside the guide on a laptop */}
      <nav aria-label="Steps" className="flex gap-2 overflow-x-auto pb-1 lg:hidden">
        {STEPS.map((s, i) => (
          <a key={s.id} href={`#${s.id}`} className="shrink-0 rounded-full border border-border bg-surface px-3 py-1.5 text-[13px] text-subtle hover:bg-surface-hover">
            {i + 1}. {s.title}
          </a>
        ))}
      </nav>

      <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <nav aria-label="Steps" className="sticky top-20 rounded-xl border border-border bg-surface p-3 shadow-sm">
            <p className="px-2 pb-2 text-[13px] font-semibold text-heading">Steps</p>
            <ol className="space-y-0.5">
              {STEPS.map((s, i) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="flex gap-2 rounded-md px-2 py-1.5 text-[13px] text-subtle hover:bg-surface-hover hover:text-foreground">
                    <span className="w-5 shrink-0 tabular-nums text-muted">{i + 1}.</span>
                    <span>{s.title}</span>
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>

        <ol className="space-y-4">
          {STEPS.map((s, i) => (
            <li key={s.id} id={s.id} className="scroll-mt-20 rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
              <div className="flex gap-3">
                <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-[13px] font-semibold text-primary-foreground tabular-nums">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[16px] font-semibold text-heading">{s.title}</h2>
                  <p className="mt-0.5 text-[13.5px] text-muted">{s.purpose}</p>
                  <p className="mt-1 text-[12.5px] text-subtle">Who: {s.who}</p>

                  <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[13.5px] text-foreground marker:text-muted">
                    {s.how.map((h) => (
                      <li key={h}>{h}</li>
                    ))}
                  </ol>

                  {s.tip ? <p className="mt-3 rounded-md bg-sunken px-3 py-2 text-[13px] text-subtle">{s.tip}</p> : null}

                  <div className="mt-3 flex flex-wrap gap-2">
                    {s.links.map((l) => (
                      <Link
                        key={l.href}
                        href={l.href}
                        className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium text-primary hover:bg-surface-hover sm:h-9"
                      >
                        {l.label} <ArrowRight className="h-4 w-4" aria-hidden />
                      </Link>
                    ))}
                    {i < STEPS.length - 1 ? (
                      <a href={`#${STEPS[i + 1].id}`} className="inline-flex h-10 items-center px-2 text-[13.5px] text-subtle hover:text-foreground sm:h-9">
                        Next: {STEPS[i + 1].title}
                      </a>
                    ) : null}
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
