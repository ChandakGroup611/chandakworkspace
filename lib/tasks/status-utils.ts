import { inferStatusCategory, type StatusCategory } from "./status-category-meta";

export interface TaskStatusLike {
  code?: string | null;
  status_code?: string | null;
  name?: string | null;
  status_name?: string | null;
  status_category?: string | null;
  is_closed?: boolean | null;
  is_terminal?: boolean | null;
  is_default?: boolean | null;
}

/**
 * Classifies any task status into its lifecycle bucket (`not_started` | `active` | `done` | `closed`).
 * Prioritizes explicit `status_category`, then boolean flags, then canonical naming.
 */
export function classifyTaskStatusBucket(status?: TaskStatusLike | null): StatusCategory {
  if (!status) return "not_started";
  const explicit = String(status.status_category || "").trim().toLowerCase();
  if (explicit === "not_started" || explicit === "active" || explicit === "done" || explicit === "closed") {
    return explicit;
  }
  if (isClosedTaskStatus(status)) {
    const code = (status.code || status.status_code || "").toUpperCase().replace(/[\s_-]+/g, "");
    const name = (status.name || status.status_name || "").toLowerCase();
    if (status.is_terminal || code === "CLOSED" || code === "COMPLETE" || code === "COMPLETED" || name.includes("complete") || name === "closed") {
      return "closed";
    }
    return "done";
  }
  const inferred = inferStatusCategory(status);
  if (inferred === "not_started") return "not_started";
  const code = (status.code || status.status_code || "").toUpperCase().replace(/[\s_-]+/g, "");
  const name = (status.name || status.status_name || "").toLowerCase();
  if (
    code === "NEW" ||
    code === "TODO" ||
    code === "OPEN" ||
    name === "new" ||
    name === "to do" ||
    name === "open"
  ) {
    return "not_started";
  }
  return "active";
}

/**
 * Shared closed/terminal status check for Workspace Tasks across List, Board, Timeline, and Detail views.
 * Both `done` and `closed` categories stop overdue checks, count as Completed, and freeze edits until reopened.
 */
export function isClosedTaskStatus(status?: TaskStatusLike | null): boolean {
  if (!status) return false;
  const cat = String(status.status_category || "").trim().toLowerCase();
  if (cat === "done" || cat === "closed") return true;
  if (cat === "not_started" || cat === "active") {
    return Boolean(status.is_closed || status.is_terminal);
  }
  if (status.is_closed || status.is_terminal) return true;
  const code = (status.code || status.status_code || "").toUpperCase().replace(/[\s_-]+/g, "");
  const name = (status.name || status.status_name || "").toLowerCase();
  return (
    code === "COMPLETED" ||
    code === "TASKCOMPLETED" ||
    code === "CLOSED" ||
    code === "RESOLVED" ||
    code === "DONE" ||
    code === "ACTIONNOTREQUIRED" ||
    code === "ACTIONCANNOTBEDONE" ||
    code === "NOTAPPLICABLE" ||
    code === "CANCELLED" ||
    name.includes("complete") ||
    name.includes("closed") ||
    name.includes("resolved") ||
    name.includes("done") ||
    name.includes("action not required") ||
    name.includes("action cannot be done") ||
    name.includes("not applicable") ||
    name.includes("no action") ||
    name.includes("cancel")
  );
}
