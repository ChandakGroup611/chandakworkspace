/**
 * The Liaison projects a person's access covers: null means every project.
 *
 * "All projects" is only given by scope "all" (or a row saved before scopes existed). Any other scope
 * covers just the projects it lists, so a scope Liaison does not use, or one with no projects, shows
 * nothing instead of everything.
 */
export function liaisonProjectIds(scope: { type?: string; project_ids?: unknown } | null | undefined): string[] | null {
  if (String(scope?.type || "all").toLowerCase() === "all") return null;
  return Array.isArray(scope?.project_ids) ? Array.from(new Set(scope.project_ids.map(String).filter(Boolean))) : [];
}

/** Whether a person's access covers at least one of these projects. */
export function coversLiaisonProject(scope: Parameters<typeof liaisonProjectIds>[0], projectIds: string[]): boolean {
  const mine = liaisonProjectIds(scope);
  return mine === null || projectIds.some((id) => mine.includes(id));
}
