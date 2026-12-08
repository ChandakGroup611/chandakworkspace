// Design & Drawing screens: route segments and names (shared by the page metadata and the host), 1 Dec 2026

export type ActiveTabType = 
  | "MATRIX" 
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
  | "NOTIFICATIONS"
  | "CONSULTANT_PERFORMANCE"
  | "LIAISONING"
  | "DRAWINGS" 
  | "APPROVALS" 
  | "REVISIONS" 
  | "GFC_HANDOVER" 
  | "TRANSMITTALS"
  | "RFIS"
  | "CONSULTANTS" 
  | "PACKAGES"
  | "SUB_PACKAGES"
  | "CATEGORIES"
  | "SUB_PROJECTS"
  | "PROJECTS"
  | "AUTHORITIES"
  | "INDEX_GROUPS"
  | "TEMPLATES"
  | "REPORTS" 
  | "RBAC"
  | "MASTERS"
  | "TRASH"
  | "LEARNING";

// First path segment after /design → screen. Older link spellings are kept as aliases.
export const DESIGN_ROUTE_TABS: Record<string, ActiveTabType> = {
  matrix: "MATRIX", dashboard: "MATRIX",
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
  authorities: "AUTHORITIES",
  "index-groups": "INDEX_GROUPS", "dms-index-groups": "INDEX_GROUPS", "index-grouping": "INDEX_GROUPS",
  templates: "TEMPLATES", backup: "TEMPLATES",
  rbac: "RBAC", access: "RBAC", governance: "RBAC",
  masters: "MASTERS", settings: "MASTERS",
  "sla-calendar": "SLA_CALENDAR",
  "approval-chains": "APPROVAL_CHAINS", delegation: "APPROVAL_CHAINS",
  notifications: "NOTIFICATIONS",
  "consultant-performance": "CONSULTANT_PERFORMANCE", scorecard: "CONSULTANT_PERFORMANCE",
  intelligence: "INTELLIGENCE",
  transmittals: "TRANSMITTALS", dispatch: "TRANSMITTALS",
  rfis: "RFIS", queries: "RFIS",
  liaisoning: "LIAISONING", clearances: "LIAISONING",
  approvals: "APPROVALS", reviews: "APPROVALS",
  revisions: "REVISIONS", history: "REVISIONS",
  drawings: "DRAWINGS", register: "DRAWINGS",
  handover: "GFC_HANDOVER", gfc: "GFC_HANDOVER",
  consultants: "CONSULTANTS", directory: "CONSULTANTS",
  reports: "REPORTS", analytics: "REPORTS",
  trash: "TRASH", "drawing-trash": "TRASH", bin: "TRASH",
};

// Page heading = the screen's name, worded as in the side menu (was "Design & engineering tracking" on every screen)
export const SCREEN_TITLE: Record<ActiveTabType, string> = {
  MATRIX: "Tender design matrix",
  BUILDING_MATRIX: "Building section matrix",
  DMS: "DMS folders",
  DMS_TRANSFER: "Transfer folders & documents",
  DMS_REPORTS: "DMS folders & documents reports",
  DMS_APPROVALS: "DMS and drawing approval",
  TRACKER: "Design tasks & drawing tracker",
  EXPECTED: "Expected drawing deliverables",
  COCKPIT: "Design management cockpit",
  INTELLIGENCE: "Design intelligence",
  SLA_CALENDAR: "SLA & holiday calendar",
  APPROVAL_CHAINS: "Approval chains and delegation",
  NOTIFICATIONS: "Design notifications",
  CONSULTANT_PERFORMANCE: "Consultant scorecard",
  LIAISONING: "Statutory liaisoning",
  DRAWINGS: "Drawing register",
  APPROVALS: "Design approvals",
  REVISIONS: "Revision history",
  GFC_HANDOVER: "GFC site handover",
  TRANSMITTALS: "Transmittals and slips",
  RFIS: "RFIs and site queries",
  LEARNING: "Learning and lifecycle guide",
  CONSULTANTS: "Consultant directory",
  REPORTS: "Design analytics",
  RBAC: "Users and access",
  MASTERS: "Masters setup",
  TRASH: "Drawing trash",
  PROJECTS: "Projects",
  SUB_PROJECTS: "Sub-projects",
  PACKAGES: "Packages",
  SUB_PACKAGES: "Sub-packages",
  CATEGORIES: "Categories",
  AUTHORITIES: "Authorities",
  INDEX_GROUPS: "DMS index groups",
  TEMPLATES: "Templates",
};

/** Screen for a /design/... path (segments after /design) */
export function designTabFor(segs: string[]): ActiveTabType {
  const first = (segs[0] || "").toLowerCase();
  if (first === "settings" && (segs[1] || "").toLowerCase() === "rbac") return "RBAC";
  return DESIGN_ROUTE_TABS[first] || "MATRIX";
}
