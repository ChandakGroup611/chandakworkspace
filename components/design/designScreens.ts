// Design & Drawing screens: route segments and names (shared by the page metadata and the host), 1 Dec 2026

export type ActiveTabType =
  | "BUILDING_MATRIX"
  | "DMS"
  | "DMS_TRANSFER"
  | "DMS_REPORTS"
  | "DMS_APPROVALS"
  | "TRACKER"
  | "EXPECTED"
  | "COCKPIT"
  | "INTELLIGENCE"
  | "SLA_CALENDAR"
  | "APPROVAL_CHAINS"
  | "CONSULTANT_PERFORMANCE"
  | "DRAWINGS"
  | "APPROVALS"
  | "REVISIONS"
  | "GFC_HANDOVER"
  | "TRANSMITTALS"
  | "CONSULTANTS"
  | "PACKAGES"
  | "SUB_PACKAGES"
  | "CATEGORIES"
  | "SUB_PROJECTS"
  | "PROJECTS"
  | "INDEX_GROUPS"
  | "REPORTS"
  | "RBAC"
  | "MASTERS"
  | "TRASH"
  | "LEARNING";

// First path segment after /design → screen. Older link spellings are kept as aliases.
export const DESIGN_ROUTE_TABS: Record<string, ActiveTabType> = {
  matrix: "COCKPIT", dashboard: "COCKPIT",
  learning: "LEARNING", guide: "LEARNING", lifecycle: "LEARNING", flowchart: "LEARNING", playbook: "LEARNING", sop: "LEARNING",
  "dms-approvals": "DMS_APPROVALS",
  tasks: "TRACKER", "design-tasks": "TRACKER", tracker: "TRACKER", "drawing-tracker": "TRACKER",
  expected: "EXPECTED", "expected-deliverables": "EXPECTED",
  cockpit: "COCKPIT",
  dms: "DMS", "folder-repo": "DMS", "doc-repo": "DMS", repository: "DMS",
  "dms-transfer": "DMS_TRANSFER",
  "dms-reports": "DMS_REPORTS",
  "building-matrix": "BUILDING_MATRIX", "section-matrix": "BUILDING_MATRIX", "heat-matrix": "BUILDING_MATRIX", "floor-matrix": "BUILDING_MATRIX",
  "sub-packages": "SUB_PACKAGES", "sub-package": "SUB_PACKAGES", subpackages: "SUB_PACKAGES",
  packages: "PACKAGES", categories: "PACKAGES", disciplines: "PACKAGES", "work-packages": "PACKAGES",
  "sub-projects": "SUB_PROJECTS", subprojects: "SUB_PROJECTS", wings: "SUB_PROJECTS",
  projects: "PROJECTS", "project-master": "PROJECTS", "projects-master": "PROJECTS",
  authorities: "MASTERS",
  "index-groups": "INDEX_GROUPS", "dms-index-groups": "INDEX_GROUPS", "index-grouping": "INDEX_GROUPS",
  templates: "MASTERS", backup: "MASTERS",
  rbac: "RBAC", access: "RBAC", governance: "RBAC",
  masters: "MASTERS", settings: "MASTERS",
  "sla-calendar": "SLA_CALENDAR",
  "approval-chains": "APPROVAL_CHAINS", delegation: "APPROVAL_CHAINS",
  notifications: "SLA_CALENDAR",
  "consultant-performance": "CONSULTANT_PERFORMANCE", scorecard: "CONSULTANT_PERFORMANCE",
  intelligence: "INTELLIGENCE",
  transmittals: "TRANSMITTALS", dispatch: "TRANSMITTALS",
  rfis: "TRACKER", queries: "TRACKER",
  liaisoning: "COCKPIT", clearances: "COCKPIT",
  approvals: "APPROVALS", reviews: "APPROVALS",
  revisions: "REVISIONS", history: "REVISIONS",
  drawings: "DRAWINGS", register: "DRAWINGS",
  handover: "GFC_HANDOVER", gfc: "GFC_HANDOVER",
  consultants: "CONSULTANTS", directory: "CONSULTANTS",
  reports: "REPORTS", analytics: "REPORTS",
  trash: "TRASH", "drawing-trash": "TRASH", bin: "TRASH",
};

// Page heading = the screen's name, worded as in the side menu
export const SCREEN_TITLE: Record<ActiveTabType, string> = {
  BUILDING_MATRIX: "Building section matrix",
  DMS: "DMS folders",
  DMS_TRANSFER: "Transfer folders & documents",
  DMS_REPORTS: "DMS folders & documents reports",
  DMS_APPROVALS: "DMS and drawing approval",
  TRACKER: "Design tasks & drawing tracker",
  EXPECTED: "Expected drawing deliverables",
  COCKPIT: "Management cockpit",
  INTELLIGENCE: "Reports & analytics",
  SLA_CALENDAR: "Workflow settings",
  APPROVAL_CHAINS: "Workflow settings",
  CONSULTANT_PERFORMANCE: "Reports & analytics",
  DRAWINGS: "Drawing register",
  APPROVALS: "Design approvals",
  REVISIONS: "Reports & analytics",
  GFC_HANDOVER: "Transmittals & GFC handover",
  TRANSMITTALS: "Transmittals & GFC handover",
  LEARNING: "Learning and lifecycle guide",
  CONSULTANTS: "Masters setup",
  REPORTS: "Reports & analytics",
  RBAC: "Users and access",
  MASTERS: "Masters setup",
  TRASH: "Drawing trash",
  PROJECTS: "Masters setup",
  SUB_PROJECTS: "Masters setup",
  PACKAGES: "Masters setup",
  SUB_PACKAGES: "Masters setup",
  CATEGORIES: "Masters setup",
  INDEX_GROUPS: "Masters setup",
};

/** Screen for a /design/... path (segments after /design) */
export function designTabFor(segs: string[]): ActiveTabType {
  const first = (segs[0] || "").toLowerCase();
  if (first === "settings" && (segs[1] || "").toLowerCase() === "rbac") return "RBAC";
  return DESIGN_ROUTE_TABS[first] || "COCKPIT";
}
