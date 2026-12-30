/**
 * Org structure rules, all in one place. The server uses them to decide what to send and what to
 * save; the page uses the same ones to decide what to show. Change a rule here and both follow.
 */

export const DESCRIPTION_MAX = 70;

export interface OrgViewer {
  id: string;
  isSuperAdmin: boolean;
}

export type OrgSide = "team" | "above" | "other";

/**
 * Everyone who can open the page sees the whole structure with names and designations (owner, 29 Dec
 * 2026). Work numbers and details cover only the viewer's own projects. Outside their own team they
 * also need the Timeline, which lists the same milestones.
 */
export const canSeeWork = (v: OrgViewer, side: OrgSide, canOpenTimeline: boolean) => v.isSuperAdmin || side === "team" || canOpenTimeline;
/** "What they do" is shown for the viewer's reporting line, and to the Super Admin for everyone. */
export const canSeeDescription = (v: OrgViewer, side: OrgSide) => v.isSuperAdmin || side !== "other";
/** Only the Super Admin changes who someone reports to. */
export const canChangeManagers = (v: OrgViewer) => v.isSuperAdmin;
/** Only the Super Admin chooses who is shown. Everyone else never receives the people who are not shown. */
export const canChooseShown = (v: OrgViewer) => v.isSuperAdmin;
/** Only the Super Admin opens the page the way someone else sees it. Nothing can be saved from there. */
export const canViewAs = (v: OrgViewer) => v.isSuperAdmin;
/** The Super Admin edits any description. Anyone else edits only their own. */
export const canEditDescription = (v: OrgViewer, personId: string) => v.isSuperAdmin || v.id === personId;

/** A person as saved, before the rules above are applied. */
export interface OrgRow {
  id: string;
  name: string;
  title: string | null;
  /** Their access role in Liaison, for the "View as" list. */
  role?: string | null;
  description: string | null;
  photo: string | null;
  managerId: string | null;
  active: boolean;
  hasAccess: boolean;
  /** Chosen not to be shown on this page. Everyone under them is then not shown either (see notShown). */
  hidden?: boolean;
}

/** A person as sent to the page. */
export interface OrgPerson {
  id: string;
  name: string;
  title: string | null;
  description: string | null;
  photo: string | null;
  /** Empty when there is no manager, or the manager has left. */
  managerId: string | null;
  /** The saved manager, even one who has left. Sent to the Super Admin only. */
  savedManagerId: string | null;
  /** "team": the viewer, or in their team. "above": a manager over the viewer. "other": everyone else. */
  side: OrgSide;
  /** False for a manager who is shown only so that the line is not broken. */
  hasAccess: boolean;
  /** Chosen not to be shown. Only the Super Admin is sent such a person. */
  hidden: boolean;
  /** Open milestones and stages they own, and how many are past their end date. Empty when the viewer may not see them. */
  milestones: number | null;
  stages: number | null;
  late: number | null;
  /** The open milestone or stage that is due first. */
  current: { name: string; milestone: string } | null;
}

/**
 * Who each active person reports to today. A manager who has left counts as none, so their team is
 * listed under "No manager set". If old data holds a loop, one link in it is ignored, so nobody disappears.
 */
export function currentManagers(rows: OrgRow[]): Map<string, string | null> {
  const active = new Map(rows.filter((r) => r.active).map((r) => [r.id, r]));
  const out = new Map<string, string | null>();
  for (const r of active.values()) out.set(r.id, r.managerId && active.has(r.managerId) ? r.managerId : null);
  const safe = new Set<string>();
  for (const id of out.keys()) {
    const seen = new Set<string>();
    let at: string | null = id;
    while (at && !safe.has(at)) {
      seen.add(at);
      const up: string | null = out.get(at) ?? null;
      if (up && seen.has(up)) {
        out.set(at, null);
        break;
      }
      at = up;
    }
    seen.forEach((x) => safe.add(x));
  }
  return out;
}

export interface OrgTree<T extends { id: string; managerId: string | null }> {
  byId: Map<string, T>;
  reports: (id: string) => T[];
  /** Everyone below, at any level, without the person. */
  teamSize: (id: string) => number;
  teamIds: (id: string) => string[];
  /** From the top person down to this one. */
  chain: (id: string) => T[];
  /** People without a manager, largest team first. */
  tops: T[];
}

/** Expects links without loops (see currentManagers). */
export function buildTree<T extends { id: string; managerId: string | null }>(people: T[]): OrgTree<T> {
  const byId = new Map(people.map((p) => [p.id, p]));
  const kids = new Map<string, T[]>();
  const tops: T[] = [];
  for (const p of people) {
    if (p.managerId && byId.has(p.managerId)) {
      const list = kids.get(p.managerId);
      if (list) list.push(p);
      else kids.set(p.managerId, [p]);
    } else tops.push(p);
  }
  const size = new Map<string, number>();
  const measure = (id: string): number => {
    let n = 0;
    for (const k of kids.get(id) || []) n += 1 + measure(k.id);
    size.set(id, n);
    return n;
  };
  tops.forEach((t) => measure(t.id));
  tops.sort((a, b) => (size.get(b.id) || 0) - (size.get(a.id) || 0));
  const reports = (id: string) => kids.get(id) || [];
  const teamIds = (id: string): string[] => reports(id).flatMap((k) => [k.id, ...teamIds(k.id)]);
  const chain = (id: string) => {
    const out: T[] = [];
    for (let at = byId.get(id); at; at = at.managerId ? byId.get(at.managerId) : undefined) out.unshift(at);
    return out;
  };
  return { byId, reports, teamSize: (id) => size.get(id) || 0, teamIds, chain, tops };
}

/**
 * Everyone who is not shown: the people chosen, and everyone under them at any level. It follows
 * today's managers, so someone who moves under a person who is shown appears again by themselves.
 */
export function notShown(people: { id: string; managerId: string | null; hidden?: boolean }[]): Set<string> {
  const tree = buildTree(people);
  return new Set(people.filter((p) => p.hidden).flatMap((p) => [p.id, ...tree.teamIds(p.id)]));
}

/** Applies the viewing rule: only these facts about each person may leave the server. */
export function visiblePeople(viewer: OrgViewer, rows: OrgRow[]): OrgPerson[] {
  const managers = currentManagers(rows);
  const all = rows.filter((r) => r.active).map((r) => ({ row: r, id: r.id, managerId: managers.get(r.id) ?? null, hidden: r.hidden }));
  const tree = buildTree(all);
  if (!viewer.isSuperAdmin && !tree.byId.has(viewer.id)) return [];
  const team = new Set([viewer.id, ...tree.teamIds(viewer.id)]);
  const above = new Set(tree.chain(viewer.id).map((p) => p.id));
  const left = canChooseShown(viewer) ? null : notShown(all);
  return all.filter((p) => !left?.has(p.id)).map(({ row, id, managerId }) => {
    const side: OrgSide = team.has(id) ? "team" : above.has(id) ? "above" : "other";
    return {
      id,
      name: row.name,
      title: row.title,
      description: canSeeDescription(viewer, side) ? row.description : null,
      photo: row.photo,
      managerId,
      savedManagerId: viewer.isSuperAdmin ? row.managerId : null,
      side,
      hasAccess: row.hasAccess,
      hidden: Boolean(row.hidden),
      milestones: null,
      stages: null,
      late: null,
      current: null,
    };
  });
}

/** A person can't report to themselves or to anyone in their own team. The database checks this again. */
export function makesLoop(tree: OrgTree<{ id: string; managerId: string | null }>, personId: string, managerId: string | null): boolean {
  return Boolean(managerId) && (managerId === personId || tree.teamIds(personId).includes(managerId!));
}

export function cleanDescription(text: string): { ok: true; value: string | null } | { ok: false; error: string } {
  const value = String(text ?? "").replace(/\s+/g, " ").trim();
  // Counted the way the database counts, so an emoji is one character
  if (Array.from(value).length > DESCRIPTION_MAX) return { ok: false, error: `Use ${DESCRIPTION_MAX} characters or fewer.` };
  return { ok: true, value: value || null };
}
