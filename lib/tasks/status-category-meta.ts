/** Client-safe types and group definitions for Workspace & Sub-Workspace custom statuses. */

export type StatusCategory = "not_started" | "active" | "done" | "closed";

export interface CustomStatusItemInput {
  id?: string;
  name: string;
  color: string;
  category: StatusCategory;
  is_reopen?: boolean;
}

export interface StatusTemplateRecord {
  id: string;
  name: string;
  description?: string | null;
  is_system?: boolean;
  statuses: Array<{
    name: string;
    color: string;
    category: StatusCategory;
  }>;
}

export const STATUS_GROUPS: Array<{
  key: StatusCategory;
  label: string;
  subtitle: string;
  impactSummary: string;
}> = [
  {
    key: "not_started",
    label: "Not started",
    subtitle: "Initial queue (default status)",
    impactSummary: "Auto-assigned to new tasks, counted under Open KPI & overdue checks.",
  },
  {
    key: "active",
    label: "Active",
    subtitle: "In progress & review stages",
    impactSummary: "Counted under In progress KPI; supports review & overdue tracking.",
  },
  {
    key: "done",
    label: "Done",
    subtitle: "Action not required / cannot be done (freezes & counts closed)",
    impactSummary: "Stops overdue/SLA, counts Completed, freezes edits until reopened by Owner/Admin.",
  },
  {
    key: "closed",
    label: "Closed",
    subtitle: "Final closed / complete state",
    impactSummary: "Stops overdue/SLA, counts Completed, freezes edits until reopened by Owner/Admin.",
  },
];

export const PRESET_STATUS_COLORS = [
  "#ef4444",
  "#f97316",
  "#eab308",
  "#16a34a",
  "#06b6d4",
  "#2563eb",
  "#6366f1",
  "#9333ea",
  "#ec4899",
  "#64748b",
];

export const DEFAULT_GROUP_COLOR: Record<StatusCategory, string> = {
  not_started: PRESET_STATUS_COLORS[0],
  active: PRESET_STATUS_COLORS[6],
  done: PRESET_STATUS_COLORS[5],
  closed: PRESET_STATUS_COLORS[3],
};

export const FALLBACK_STATUS_COLOR = PRESET_STATUS_COLORS[9];

export function inferStatusCategory(row: {
  status_category?: string | null;
  is_closed?: boolean | null;
  is_terminal?: boolean | null;
  is_default?: boolean | null;
  status_code?: string | null;
  status_name?: string | null;
  code?: string | null;
  name?: string | null;
}): StatusCategory {
  const cat = String(row.status_category || "").toLowerCase();
  if (cat === "not_started" || cat === "active" || cat === "done" || cat === "closed") {
    return cat;
  }
  const code = String(row.status_code || row.code || row.status_name || row.name || "").trim().toUpperCase();
  if (row.is_closed || row.is_terminal) {
    if (code === "CLOSED" || code === "COMPLETE" || code === "COMPLETED") return "closed";
    return "done";
  }
  if (row.is_default || code === "NEW" || code === "TO DO" || code === "TODO" || code === "OPEN") {
    return "not_started";
  }
  return "active";
}

export function flagsForStatusCategory(
  category: StatusCategory,
  isFirstNotStarted: boolean,
  isReopen = false
) {
  switch (category) {
    case "not_started":
      return { is_default: isFirstNotStarted, is_closed: false, is_terminal: false, is_reopen: isReopen };
    case "active":
      return { is_default: false, is_closed: false, is_terminal: false, is_reopen: isReopen };
    case "done":
      return { is_default: false, is_closed: true, is_terminal: false, is_reopen: false };
    case "closed":
      return { is_default: false, is_closed: true, is_terminal: true, is_reopen: false };
  }
}
