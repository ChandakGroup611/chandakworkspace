export interface LogActivityShortcutTarget {
  /** Project to fill in, on a project's own page. */
  projectId: string | null;
  /** Milestone to fill in, on a milestone's own page. */
  caseId: string | null;
  /** The page hides the phone's bottom navigation. */
  onRecord: boolean;
}

/**
 * Where the "Log activity" shortcut shows, and what it fills in. Null means the page does not have it:
 * the Daily tracker has its own Log activity button, and the full-page forms have their own Save bar.
 */
export function logActivityShortcutFor(pathname: string): LogActivityShortcutTarget | null {
  const [root, page, id, sub] = pathname.split("/").filter(Boolean);
  if (root !== "liaison") return null;
  if (page === "daily-tracker") return null;
  if (page === "milestones" && id) return null; // new, and <id>/edit
  if (page === "projects" && sub === "schedule") return null;
  return {
    projectId: page === "projects" && id ? id : null,
    caseId: page === "cases" && id ? id : null,
    onRecord: page === "cases" && Boolean(id),
  };
}
