"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { getLiaisonOrgPerson, type OrgPersonDetails } from "@/lib/actions/liaison-org";
import { DESCRIPTION_MAX, canChangeManagers, canEditDescription, makesLoop, type OrgPerson, type OrgViewer } from "@/lib/liaison/org-rules";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";
import { ErrorState } from "@/components/ui/feedback/States";
import { NO_DESCRIPTION, PersonAvatar, PersonChip, YouTag, plural, tasksText, teamWork, type Tree } from "./parts";

const field = "w-full rounded-lg border border-[var(--border-input)] bg-surface px-3 text-[14px] text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60";

function Section({ title, action, children }: { title: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-5">
      <div className="mb-1.5 flex min-h-6 items-center justify-between gap-2">
        <h3 className="text-[12.5px] font-medium text-muted">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Give it a key per person, so an unfinished edit never carries over to someone else. */
export function OrgPersonPanel({
  person,
  people,
  tree,
  viewer,
  meId,
  readOnly,
  canOpenTimeline,
  saving,
  onSelect,
  onChangeManager,
  onSaveDescription,
}: {
  person: OrgPerson;
  people: OrgPerson[];
  tree: Tree;
  viewer: OrgViewer;
  meId: string;
  /** "View as": shown as the viewer sees it, but nothing can be saved. */
  readOnly: boolean;
  canOpenTimeline: boolean;
  saving: boolean;
  onSelect: (id: string) => void;
  onChangeManager: (personId: string, managerId: string | null) => void;
  onSaveDescription: (personId: string, text: string) => Promise<string | null>;
}) {
  const mine = person.side === "team";
  const manager = person.managerId ? tree.byId.get(person.managerId) : null;
  const reports = tree.reports(person.id);
  const total = mine ? teamWork(person, tree) : null;
  const editsManager = canChangeManagers(viewer) && !readOnly;
  const isTop = !person.managerId && person.id === tree.tops[0]?.id && reports.length > 0;
  const [choosing, setChoosing] = useState(false);

  return (
    <div>
      <div className="flex items-center gap-3">
        <PersonAvatar person={person} size={54} />
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold leading-snug text-heading [overflow-wrap:anywhere]">{person.name}{person.id === meId && <YouTag />}</h2>
          <p className="text-[13px] text-muted">{person.title || "No job title"}</p>
        </div>
      </div>

      <Description person={person} canEdit={!readOnly && canEditDescription(viewer, person.id)} onSave={onSaveDescription} />

      <Section
        title={editsManager && (!isTop || choosing) ? <label htmlFor="org-manager">Reports to</label> : "Reports to"}
        action={editsManager && isTop && !choosing && (
          <button type="button" onClick={() => setChoosing(true)} aria-label={`Choose a manager for ${person.name}`} className="-my-2 inline-flex min-h-10 items-center rounded-md px-2 text-[13px] font-semibold text-accent-soft-text hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-ring">
            Change
          </button>
        )}
      >
        {isTop && !choosing ? (
          <p className="text-[14px] font-medium text-foreground">Top of the structure</p>
        ) : editsManager ? (
          <>
            <select id="org-manager" className={`${field} h-10`} value={person.managerId || ""} disabled={saving} autoFocus={choosing} onChange={(e) => onChangeManager(person.id, e.target.value || null)}>
              <option value="">No manager</option>
              {people
                .filter((p) => p.id !== person.id && (p.hasAccess || p.id === person.managerId))
                .map((p) => {
                  const loop = makesLoop(tree, person.id, p.id);
                  return <option key={p.id} value={p.id} disabled={loop}>{p.name}{loop ? " (in their own team)" : ""}</option>;
                })}
            </select>
            <p className="mt-1.5 text-[12.5px] text-muted">This person&apos;s manager is also their first approver in Liaison.</p>
          </>
        ) : manager ? (
          <PersonChip person={manager} onSelect={onSelect} />
        ) : (
          <p className="text-[13.5px] text-subtle">No manager set</p>
        )}
      </Section>

      {mine ? (
        <>
          <Section title={reports.length ? `Team of ${tree.teamSize(person.id)}` : "Team"}>
            {reports.length ? (
              <>
                <div className="flex flex-wrap gap-1.5">{reports.map((p) => <PersonChip key={p.id} person={p} onSelect={onSelect} />)}</div>
                <p className="mt-2 text-[12.5px] text-muted">Together, including {person.name.split(" ")[0]}: {tasksText(total!.open).toLowerCase()}, {total!.late} late</p>
              </>
            ) : (
              <p className="text-[13.5px] text-subtle">No one reports to them.</p>
            )}
          </Section>
          <Details person={person} viewAs={readOnly ? viewer.id : null} canOpenTimeline={canOpenTimeline} showChanges={canChangeManagers(viewer)} />
        </>
      ) : (
        <p className="mt-5 text-[12.5px] text-muted">You can see the managers above you, but not their work or their other teams.</p>
      )}
    </div>
  );
}

function Description({ person, canEdit, onSave }: { person: OrgPerson; canEdit: boolean; onSave: (id: string, text: string) => Promise<string | null> }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (text === null) {
    return (
      <Section
        title="What they do"
        action={canEdit && (
          <button type="button" onClick={() => setText(person.description || "")} className="-my-2 inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-[13px] font-semibold text-accent-soft-text hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-ring">
            <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
          </button>
        )}
      >
        <p className="text-[14px] text-foreground [overflow-wrap:anywhere]">{person.description || <span className="text-muted">{NO_DESCRIPTION}</span>}</p>
      </Section>
    );
  }
  return (
    <Section title={<label htmlFor="org-description">What they do</label>}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          const problem = await onSave(person.id, text);
          setSaving(false);
          setError(problem);
          if (!problem) setText(null);
        }}
      >
        <textarea id="org-description" autoFocus rows={3} maxLength={DESCRIPTION_MAX} value={text} onChange={(e) => setText(e.target.value)} aria-describedby="org-description-count" className={`${field} py-2`} />
        {error && <p role="alert" className="mt-1 text-[13px] text-danger-text">{error}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <AppButton type="submit" className="min-h-10" isLoading={saving}>Save</AppButton>
          <AppButton type="button" variant="ghost" className="min-h-10" disabled={saving} onClick={() => { setText(null); setError(null); }}>Cancel</AppButton>
          <span id="org-description-count" className="text-[12.5px] tabular-nums text-muted">{text.length} of {DESCRIPTION_MAX}</span>
        </div>
      </form>
    </Section>
  );
}

/** Their tasks, most days late first, and for the Super Admin the manager changes. Read when a person is opened. */
function Details({ person, viewAs, canOpenTimeline, showChanges }: { person: OrgPerson; viewAs: string | null; canOpenTimeline: boolean; showChanges: boolean }) {
  const [data, setData] = useState<OrgPersonDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Read again when the saved manager changes, so the history shows the new row
  useEffect(() => {
    let live = true;
    getLiaisonOrgPerson(person.id, viewAs)
      .then((res) => {
        if (!live) return;
        setError(res.success ? null : res.error);
        if (res.success) setData(res.data);
      })
      .catch(() => live && setError("These details could not be loaded. Try again."));
    return () => {
      live = false;
    };
  }, [person.id, person.savedManagerId, viewAs, attempt]);

  if (error) return <ErrorState className="py-6" message={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} />;
  if (!data) return <div className="flex justify-center py-6"><ChandakLoader size="sm" /></div>;
  return (
    <>
      <Section title={data.stages.length ? `${plural(data.stages.length, "task")}, ${data.stages.filter((x) => x.daysLate).length} late` : "Tasks"}>
        {data.stages.length ? (
          <ul className="divide-y divide-border">
            {data.stages.map((x) => (
              <li key={x.id}>
                <Link href={x.href} prefetch={false} className="flex min-h-11 items-center justify-between gap-3 rounded-md py-2 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring">
                  <span className="min-w-0">
                    <span className="block text-[13.5px] font-medium text-foreground [overflow-wrap:anywhere]">{x.name}</span>
                    <span className="block text-[12.5px] text-muted [overflow-wrap:anywhere]">{x.milestone}</span>
                  </span>
                  <span className="shrink-0">{x.daysLate ? <AppBadge variant="danger">{plural(x.daysLate, "day")} late</AppBadge> : <span className="text-[12.5px] text-muted">Due {x.due}</span>}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13.5px] text-subtle">No tasks</p>
        )}
        <p className="mt-2 text-[12.5px] text-muted">Tasks are the open milestone stages {person.name.split(" ")[0]} owns.</p>
        {canOpenTimeline && !viewAs && (
          <Link href="/liaison/timeline?view=stages&scope=open" prefetch={false} className="inline-flex min-h-10 items-center rounded-md text-[13.5px] font-semibold text-accent-soft-text underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring">Open the task list</Link>
        )}
      </Section>
      {showChanges && data.secondApprover && (
        <Section title="Second approver">
          <p className="text-[13.5px] text-foreground">{data.secondApprover}</p>
          <p className="mt-1 text-[12.5px] text-muted">
            Changing the manager does not change this. <Link href={`/users/${person.id}`} prefetch={false} className="font-semibold text-accent-soft-text hover:underline">Change it in Users</Link>
          </p>
        </Section>
      )}
      {showChanges && data.changes.length > 0 && (
        <Section title="Manager changes">
          <ul className="divide-y divide-border">
            {data.changes.map((c) => (
              <li key={c.id} className="py-2">
                <p className="text-[13.5px] text-foreground">{c.from || "No manager"} to {c.to || "no manager"}</p>
                <p className="text-[12.5px] text-muted">{c.by}, {c.when}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
