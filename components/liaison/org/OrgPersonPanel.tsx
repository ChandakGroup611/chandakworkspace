"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { getLiaisonOrgPerson, type OrgMilestoneRow, type OrgPersonDetails } from "@/lib/actions/liaison-org";
import { DESCRIPTION_MAX, canChangeManagers, canSeeDescription, canEditDescription, makesLoop, type OrgPerson, type OrgViewer } from "@/lib/liaison/org-rules";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";
import { ErrorState } from "@/components/ui/feedback/States";
import { cn } from "@/lib/utils";
import { StatusBadge } from "../bits";
import { NO_DESCRIPTION, NO_TITLE, PersonAvatar, PersonChip, YouTag, plural, seesWork, teamWork, workText, type Tree } from "./parts";

const field = "w-full rounded-lg border border-[var(--border-input)] bg-surface px-3 text-[14px] text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60";

const LINK = "inline-flex min-h-10 items-center rounded-md text-[13.5px] font-semibold text-accent-soft-text underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring";

function Section({ title, action, children }: { title: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-4">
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
  everyone,
  hidden,
  viewer,
  meId,
  readOnly,
  saving,
  onOpenWork,
  onSelect,
  onChangeManager,
  onChangeShown,
  onSaveDescription,
}: {
  person: OrgPerson;
  people: OrgPerson[];
  tree: Tree;
  /** Also the people who are not shown: any of them can be a manager. */
  everyone: Tree;
  hidden: ReadonlySet<string>;
  viewer: OrgViewer;
  meId: string;
  /** "View as": shown as the viewer sees it, but nothing can be saved. */
  readOnly: boolean;
  saving: boolean;
  /** Goes to their work below the chart. Missing when it already follows. */
  onOpenWork?: () => void;
  onSelect: (id: string) => void;
  onChangeManager: (personId: string, managerId: string | null) => void;
  /** Missing when the choice cannot be made. */
  onChangeShown?: (personId: string, shown: boolean) => void;
  onSaveDescription: (personId: string, text: string) => Promise<string | null>;
}) {
  const manager = person.managerId ? tree.byId.get(person.managerId) : null;
  const reports = tree.reports(person.id);
  const sees = seesWork(person);
  const total = teamWork(person, tree);
  const editsManager = canChangeManagers(viewer) && !readOnly;
  const isTop = !person.managerId && person.id === tree.tops[0]?.id && reports.length > 0;
  const [choosing, setChoosing] = useState(false);
  const under = everyone.teamSize(person.id);
  /** The person at the top of the hidden team they are in, if it is not themselves. */
  const hiddenBy = everyone.chain(person.id).slice(0, -1).find((p) => p.hidden);

  return (
    <div className="min-w-0">
      <div className="flex items-center gap-3">
        <PersonAvatar person={person} size={54} />
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold leading-snug text-heading [overflow-wrap:anywhere]">{person.name}{person.id === meId && <YouTag />}</h2>
          <p className="text-[13px] text-muted">{person.title || NO_TITLE}</p>
        </div>
      </div>

      {canSeeDescription(viewer, person.side) && <Description person={person} canEdit={!readOnly && canEditDescription(viewer, person.id)} onSave={onSaveDescription} />}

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
                  const loop = makesLoop(everyone, person.id, p.id);
                  return <option key={p.id} value={p.id} disabled={loop}>{p.name}{loop ? " (in their own team)" : hidden.has(p.id) ? " (not shown)" : ""}</option>;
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

      <Section title={reports.length ? `Team of ${tree.teamSize(person.id)}` : "Team"}>
        {reports.length ? (
          <>
            <div className="flex max-h-80 flex-wrap gap-1.5 overflow-y-auto">{reports.map((p) => <PersonChip key={p.id} person={p} onSelect={onSelect} />)}</div>
            {sees && <p className="mt-2 text-[12.5px] text-muted">Together, including {person.name.split(" ")[0]}: {workText(total)}, {total.late} late</p>}
          </>
        ) : (
          <p className="text-[13.5px] text-subtle">No one reports to them.</p>
        )}
      </Section>

      {(onChangeShown || hidden.has(person.id)) && (
        <Section title="In this structure">
          {hiddenBy ? (
            <>
              <p className="mb-2 text-[13.5px] text-foreground">Not shown, because they are under a person who is not shown:</p>
              <PersonChip person={hiddenBy} onSelect={onSelect} />
            </>
          ) : onChangeShown ? (
            <>
              <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-[14px] font-medium text-foreground">
                <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={!person.hidden} disabled={saving} onChange={(e) => onChangeShown(person.id, e.target.checked)} aria-describedby="org-shown-help" />
                Show in the structure
              </label>
              <p id="org-shown-help" className="text-[12.5px] text-muted">{under ? `Also applies to the ${plural(under, "person", "people")} under them. ` : ""}Their access, milestones and approvals do not change.</p>
            </>
          ) : (
            <p className="text-[13.5px] text-subtle">Not shown</p>
          )}
        </Section>
      )}

      <p className="mt-4 border-t border-border pt-2">
        {sees ? (
          onOpenWork && <button type="button" onClick={onOpenWork} className={LINK}>See their milestones and activities</button>
        ) : (
          <span className="text-[13px] text-muted">You can see this person&apos;s place in the structure, but not their work.</span>
        )}
      </p>
    </div>
  );
}

/** Their milestones, stages and activities. Shown below the chart, and on a phone below the person. */
export function OrgPersonWork({ person, viewer, readOnly, someProjects, onClose }: { person: OrgPerson; viewer: OrgViewer; readOnly: boolean; someProjects: boolean; onClose?: () => void }) {
  return (
    <div className="relative">
      {onClose && (
        <button type="button" aria-label="Close details" onClick={onClose} className="absolute -right-1 -top-1 z-[1] inline-flex h-10 w-10 items-center justify-center rounded-md text-muted hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring">
          <X className="h-4 w-4" aria-hidden />
        </button>
      )}
      <Details person={person} viewAs={readOnly ? viewer.id : null} someProjects={someProjects} showChanges={canChangeManagers(viewer)} />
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
            Edit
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

type Tile = "open" | "late" | "upcoming" | "closed";
const TILES: { id: Tile; label: string; empty: string }[] = [
  { id: "open", label: "Open", empty: "No open milestones." },
  { id: "late", label: "Late", empty: "No late milestones." },
  { id: "upcoming", label: "Upcoming", empty: "No milestones start later." },
  { id: "closed", label: "Closed", empty: "No closed milestones." },
];
const inTile = (m: OrgMilestoneRow, t: Tile) => (t === "open" ? m.state !== "closed" : m.state === t);

function Milestones({ rows, someProjects }: { rows: OrgMilestoneRow[]; someProjects: boolean }) {
  const [tile, setTile] = useState<Tile>("open");
  const list = rows.filter((m) => inTile(m, tile));
  return (
    <section>
      <h3 className="pr-10 text-[14px] font-semibold text-heading">Milestones{someProjects && <span className="font-normal text-muted"> in your projects</span>}</h3>
      <div role="group" aria-label="Milestones shown" className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {TILES.map((t) => {
          const n = rows.filter((m) => inTile(m, t.id)).length;
          return (
            <button key={t.id} type="button" aria-pressed={tile === t.id} onClick={() => setTile(t.id)} className={cn("flex min-h-12 items-baseline gap-2 rounded-lg border px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-ring", tile === t.id ? "border-primary bg-accent-soft" : "border-border bg-surface hover:bg-surface-hover")}>
              <span className={cn("text-[20px] font-semibold tabular-nums", t.id === "late" && n ? "text-danger-text" : "text-heading")}>{n}</span>
              <span className="text-[13px] text-subtle">{t.label}</span>
            </button>
          );
        })}
      </div>
      {list.length ? (
        <ul className="mt-2 max-h-80 divide-y divide-border overflow-y-auto" tabIndex={0} aria-label="Milestones">
          {list.map((m) => (
            <li key={m.id} className="py-2">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <Link href={m.href} prefetch={false} className={cn("inline-flex min-h-10 min-w-0 items-center rounded-md text-[14px] font-medium hover:underline focus-visible:outline-2 focus-visible:outline-ring [overflow-wrap:anywhere] sm:min-h-6", m.state === "closed" ? "text-muted line-through" : "text-foreground")}>{m.title}</Link>
                <span className="flex flex-wrap items-center gap-1.5">
                  {m.daysLate > 0 && <AppBadge variant="danger">Late by {plural(m.daysLate, "day")}</AppBadge>}
                  <StatusBadge status={m.status} />
                </span>
              </div>
              <p className="text-[12.5px] text-muted">{m.project}, {m.dates}{m.closedOn && `, completed on ${m.closedOn}`}{!m.owns && ", owner of the stages below only"}</p>
              {m.stages.length > 0 && (
                <ul className="mt-1.5 space-y-1 border-l-2 border-border pl-3">
                  {m.stages.map((x) => (
                    <li key={x.id} className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
                      <span className={cn("min-w-0 [overflow-wrap:anywhere]", x.done ? "text-muted line-through" : "text-foreground")}>{x.name}</span>
                      <span className="text-[12.5px] text-muted">{x.dates}, {x.status}{x.daysLate > 0 && <span className="font-medium text-danger-text">, late by {plural(x.daysLate, "day")}</span>}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-[13.5px] text-subtle">{TILES.find((t) => t.id === tile)!.empty}</p>
      )}
    </section>
  );
}

/** Their milestones, stages and latest activities, and for the Super Admin the manager changes. Read when a person is opened. */
function Details({ person, viewAs, someProjects, showChanges }: { person: OrgPerson; viewAs: string | null; someProjects: boolean; showChanges: boolean }) {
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
    <div className="min-w-0">
      <Milestones rows={data.milestones} someProjects={someProjects} />
      {data.activities && (
        <Section
          title="Recent activities"
          action={data.activities.length > 0 && !viewAs && <Link href={`/liaison/reports?tab=daily&owner=${encodeURIComponent(person.name)}`} prefetch={false} className="inline-flex min-h-10 items-center rounded-md px-1 text-[13px] font-semibold text-accent-soft-text hover:underline focus-visible:outline-2 focus-visible:outline-ring">Open Activity Report</Link>}
        >
          {data.activities.length ? (
            <ul className="divide-y divide-border">
              {data.activities.map((a) => (
                <li key={a.id} className="grid gap-x-4 py-2 text-[13px] sm:grid-cols-[92px_minmax(0,1fr)]">
                  <span className="tabular-nums text-muted">{a.date}</span>
                  <span className="min-w-0 [overflow-wrap:anywhere]"><span className="line-clamp-2 text-foreground">{a.text}</span><span className="block text-[12.5px] text-muted">{a.about}</span></span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13.5px] text-subtle">No activities logged yet.</p>
          )}
        </Section>
      )}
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
    </div>
  );
}
