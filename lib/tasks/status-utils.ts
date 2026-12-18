/**
 * Shared closed/terminal status check for Workspace Tasks across List, Board, Timeline, and Detail views.
 * Ensures terminal outcomes like "Action Not Required" and "Action Cannot Be Done" never show as overdue.
 */
export function isClosedTaskStatus(
  status?: {
    code?: string | null;
    status_code?: string | null;
    name?: string | null;
    status_name?: string | null;
    is_closed?: boolean | null;
    is_terminal?: boolean | null;
  } | null
): boolean {
  if (!status) return false;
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
