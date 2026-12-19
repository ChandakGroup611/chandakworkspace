import type { ModuleScope } from "./module-access";

export type DesignProjectScope = { all: true; projectIds: null } | { all: false; projectIds: string[] };

export function resolveDesignProjectScopeFromModuleScope(scope: ModuleScope | null | undefined): DesignProjectScope {
  const type = String(scope?.type || "none").toLowerCase();
  if (type === "none") return { all: false, projectIds: [] };
  if (type === "projects" || type === "departments_projects") {
    return {
      all: false,
      projectIds: Array.from(new Set((scope?.project_ids || []).map(String).filter(Boolean))),
    };
  }
  return { all: true, projectIds: null };
}
