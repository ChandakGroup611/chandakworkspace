import { getHodLists, getHodLookups, getHodTagList, listHodTeams } from "@/lib/actions/hod-meet";
import type { ViewField } from "@/components/hod-meet/ViewEditor";

/** The criteria a custom view can use, with the choices each one offers. */
export async function viewFields(): Promise<ViewField[]> {
  const [lookups, lists, tags, teams] = await Promise.all([getHodLookups(), getHodLists(), getHodTagList(), listHodTeams()]);
  const projects = lookups.success ? lookups.data.projects.map((p) => ({ id: p.id, label: p.name })).sort((a, b) => a.label.localeCompare(b.label)) : [];
  const groups = lookups.success ? [...lookups.data.groups.map((g) => ({ id: String(g.id), label: g.name })), { id: "none", label: "Not in a group" }] : [];
  const people = lookups.success ? [{ id: "me", label: "Me" }, ...lookups.data.people.map((p) => ({ id: p.id, label: p.name }))] : [];
  const statuses = lists.success ? [{ id: "open", label: "Any open status" }, ...lists.data.statuses.map((s) => ({ id: s, label: s }))] : [];
  const priorities = lists.success ? lists.data.priorities.map((p) => ({ id: p, label: p })) : [];
  return [
    { id: "project", label: "Project", multi: true, options: projects },
    { id: "status", label: "Status", multi: true, options: statuses },
    { id: "owner", label: "Owner", multi: true, options: people },
    { id: "priority", label: "Priority", multi: true, options: priorities },
    { id: "group", label: "Project group", multi: true, options: groups },
    { id: "due", label: "Due", multi: false, options: [{ id: "overdue", label: "Overdue" }, { id: "today", label: "Due today" }, { id: "week", label: "Next 7 days" }, { id: "none", label: "No due date" }, { id: "slipped", label: "Due date moved" }] },
    ...(tags.success && tags.data.length ? [{ id: "tag", label: "Tag", multi: false, options: tags.data.map((g) => ({ id: g, label: g })) }] : []),
    ...(teams.success && teams.data.teams.length ? [{ id: "team", label: "Team", multi: false, options: teams.data.teams.map((t) => ({ id: t.id, label: t.name })) }] : []),
    { id: "health", label: "Check-in", multi: false, options: [{ id: "risk", label: "At risk or blocked" }, { id: "blocked", label: "Blocked" }, { id: "stale", label: "No check-in this week" }] },
    { id: "followup", label: "Follow-up", multi: false, options: [{ id: "1", label: "Follow-up required" }] },
  ];
}
