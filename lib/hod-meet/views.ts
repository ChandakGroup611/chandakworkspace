/** Ready-made task views, as in Zoho's predefined views. Keys are "p:<id>"; saved views are "v:<uuid>". */
export const HOD_PREDEFINED_VIEWS = [
  { id: "all", label: "All tasks", qs: "status=all" },
  { id: "open", label: "All open", qs: "status=open" },
  { id: "closed", label: "All closed", qs: "status=Closed" },
  { id: "overdue", label: "All overdue and open", qs: "status=open&due=overdue" },
  { id: "unassigned", label: "Unassigned", qs: "owner=unassigned&status=open" },
  { id: "nodates", label: "No due date", qs: "due=none&status=open" },
  { id: "my-open", label: "My open", qs: "owner=me&status=open" },
  { id: "my-closed", label: "My closed", qs: "owner=me&status=Closed" },
  { id: "my-overdue", label: "My overdue and open", qs: "owner=me&status=open&due=overdue" },
  { id: "today", label: "Due today", qs: "due=today&status=open" },
  { id: "week", label: "Due in the next 7 days", qs: "due=week&status=open" },
  { id: "following", label: "Tasks I follow", qs: "owner=following&status=open" },
  { id: "created", label: "Tasks I added", qs: "owner=created&status=open" },
  { id: "reports", label: "My team's tasks", qs: "owner=reports&status=open" },
  { id: "followup", label: "Follow-up required", qs: "followup=1&status=open" },
  { id: "high", label: "High priority and overdue", qs: "status=open&due=overdue&priority=High" },
] as const;

export interface HodViewChoice {
  key: string;
  label: string;
  qs: string;
  kind: "predefined" | "mine" | "shared";
  id?: string;
  owner_name?: string | null;
  canChange?: boolean;
  shared?: boolean;
}

/** The link for a view: its filters plus vw=<key>, so the page knows which view is open. */
export function hodViewHref(v: { key: string; qs: string }): string {
  const p = new URLSearchParams(v.qs);
  p.set("vw", v.key);
  return `/leadership-action-meeting/tasks?${p.toString()}`;
}
