/**
 * How each module looks across the app (owner approved, board 22, 7 Dec 2026).
 * `glow` is the bright colour used on the dark "All modules" scene; `ink` is the deeper shade
 * used for icons on light surfaces. `name` is the short display name; database names stay as they are.
 */
export type ModuleLook = { name: string; tagline: string; glow: string; ink: string; height: number };

export const MODULE_LOOK: Record<string, ModuleLook> = {
  TASK_WORKFLOW: { name: "Tasks & workspaces", tagline: "Core operations", glow: "#818cf8", ink: "#4f46e5", height: 150 },
  VEHICLE_DESK: { name: "Vehicle desk", tagline: "Fleet and logistics", glow: "#2dd4bf", ink: "#0d9488", height: 104 },
  DESIGN_TRACKING: { name: "Design & drawing", tagline: "Drawings and engineering", glow: "#fbbf24", ink: "#d97706", height: 132 },
  DASHBOARDS: { name: "Dashboards", tagline: "Budgets and analytics", glow: "#38bdf8", ink: "#0284c7", height: 168 },
  CHANDAK_MEET: { name: "Chandak Meet", tagline: "Meetings and reviews", glow: "#c084fc", ink: "#9333ea", height: 116 },
  ORG_BUDGET: { name: "Organization budget", tagline: "Budgets and cost control", glow: "#34d399", ink: "#059669", height: 140 },
  AUDIT_LENS: { name: "Audit Lens", tagline: "Internal audit", glow: "#fb7185", ink: "#e11d48", height: 96 },
  AMC: { name: "AMC & subscriptions", tagline: "Contracts and renewals", glow: "#fb923c", ink: "#ea580c", height: 124 },
  HOD_MEET: { name: "Leadership Action Meeting", tagline: "Leadership action review", glow: "#38bdf8", ink: "#0369a1", height: 132 },
  LIAISON: { name: "Liaison tracker", tagline: "Approvals with authorities", glow: "#a3e635", ink: "#4d7c0f", height: 112 },
};

export const DEFAULT_LOOK: ModuleLook = { name: "", tagline: "Module", glow: "#94a3b8", ink: "#64748b", height: 120 };

export function moduleLook(code: string, fallbackName?: string): ModuleLook {
  const l = MODULE_LOOK[code];
  return l || { ...DEFAULT_LOOK, name: fallbackName || code };
}
