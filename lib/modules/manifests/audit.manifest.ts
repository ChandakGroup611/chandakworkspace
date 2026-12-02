import type { ModuleManifest } from "../types";

/**
 * Chandak Audit Lens — Module Manifest
 * Governance: Master Architecture Blueprint v2.0
 */
export const auditManifest: ModuleManifest = {
  code: "AUDIT_LENS",
  name: "Chandak Audit Lens",
  description: "Internal audit universe, RBAP planning, engagements, fieldwork, evidence vault, findings, CAPA, MahaRERA & real estate audits",
  icon: "ShieldCheck",
  routePath: "/audit",
  displayOrder: 7,
  status: "ACTIVE",
  rbacAdminRoute: "/audit/settings/rbac",
  scopeConfig: {
    supportedTypes: ["all", "departments", "projects", "departments_projects"],
    defaultType: "all",
    entityLabel: "Department / Project",
  },
  roles: [
    {
      code: "STANDARD",
      name: "Internal Auditor",
      description: "Execute audit workpapers, sampling, evidence reviews, real estate audit checks, and draft findings.",
      isSystem: true,
    },
    {
      code: "AUDIT_ADMIN",
      name: "Chief Audit Executive / Audit Admin",
      description: "Full administrative control over audit plans, fieldwork, findings, CAPA, final report sign-off, MahaRERA compliance, and Audit RBAC.",
      isSystem: false,
    },
    {
      code: "AUDIT_LEAD",
      name: "Audit Manager / Lead Auditor",
      description: "Manage audit plans, engagements, sampling, testing workpapers, findings, CAPA verification, SOPs, and draft reports.",
      isSystem: false,
    },
    {
      code: "AUDITEE",
      name: "Department Head / Process Owner",
      description: "Scoped access to assigned department or project engagements, upload requested evidence, submit management responses and CAPA updates.",
      isSystem: false,
    },
    {
      code: "VIEWER",
      name: "Executive / Audit Committee Viewer",
      description: "Read-only visibility into executive audit cockpit, published reports, MahaRERA escrow health, and scoped findings.",
      isSystem: false,
    },
  ],
  permissions: [
    { code: "AUDIT_VIEW", name: "View Audit Cockpit & Registers", category: "VIEW", description: "View executive cockpit, audit universe, schedules, and scoped items" },
    { code: "AUDIT_PLAN_MANAGE", name: "Manage Annual Audit Plan (RBAP)", category: "CREATE", description: "Create and schedule RBAP audit plans and ad-hoc investigations" },
    { code: "AUDIT_ENGAGEMENTS_MANAGE", name: "Manage Audit Engagements", category: "EDIT", description: "Create engagements, advance workflow stages, and edit scope" },
    { code: "AUDIT_FIELDWORK", name: "Execute Testing Workpapers & Sampling", category: "EDIT", description: "Run sampling, record testing observations, and update RACM controls" },
    { code: "AUDIT_EVIDENCE_UPLOAD", name: "Request & Upload Evidence", category: "CREATE", description: "Create evidence requests and upload custody files to Evidence Vault" },
    { code: "AUDIT_FINDINGS_MANAGE", name: "Log & Manage Audit Findings", category: "CREATE", description: "Draft 5-part findings, log exposures, and update finding status" },
    { code: "AUDIT_CAPA_MANAGE", name: "Verify & Close Corrective Actions", category: "APPROVE", description: "Verify remediation testing and close CAPA items" },
    { code: "AUDIT_CAPA_RESPOND", name: "Submit Management Response & CAPA Progress", category: "EDIT", description: "Provide management responses and update remediation progress" },
    { code: "AUDIT_REPORT_APPROVE", name: "Approve & Lock Final Audit Reports", category: "APPROVE", description: "Sign off and cryptographically lock final Audit Committee reports", isSensitive: true },
    { code: "AUDIT_REAL_ESTATE", name: "Execute Real Estate & RA Bill Audits", category: "EDIT", description: "Audit contractor RA bills, material reconciliations, JDA, sales & CAM" },
    { code: "AUDIT_RERA_VIEW", name: "View MahaRERA 70:30 Escrow & Compliance", category: "VIEW", description: "Inspect MahaRERA escrow accounts, Form 1/2/3 certifications, and filings" },
    { code: "AUDIT_SOP_MANAGE", name: "Manage SOP Knowledge & Clauses", category: "CREATE", description: "Upload SOP documents and manage extracted control clauses" },
    { code: "AUDIT_KRA_MANAGE", name: "Manage Department KRA Audit Scopes", category: "EDIT", description: "Configure department KRA audit scopes and delegation limits" },
    { code: "AUDIT_SETTINGS", name: "Manage Audit RBAC & Security Policies", category: "CONFIGURE", description: "Configure Audit Lens user entitlements, scopes, and field-level policies", isSensitive: true },
  ],
  defaultPolicies: {
    STANDARD: [
      "AUDIT_VIEW",
      "AUDIT_FIELDWORK",
      "AUDIT_EVIDENCE_UPLOAD",
      "AUDIT_FINDINGS_MANAGE",
      "AUDIT_CAPA_RESPOND",
      "AUDIT_REAL_ESTATE",
      "AUDIT_RERA_VIEW",
    ],
    VIEWER: [
      "AUDIT_VIEW",
      "AUDIT_RERA_VIEW",
    ],
    AUDITEE: [
      "AUDIT_VIEW",
      "AUDIT_EVIDENCE_UPLOAD",
      "AUDIT_CAPA_RESPOND",
      "AUDIT_RERA_VIEW",
    ],
    AUDIT_LEAD: [
      "AUDIT_VIEW",
      "AUDIT_PLAN_MANAGE",
      "AUDIT_ENGAGEMENTS_MANAGE",
      "AUDIT_FIELDWORK",
      "AUDIT_EVIDENCE_UPLOAD",
      "AUDIT_FINDINGS_MANAGE",
      "AUDIT_CAPA_MANAGE",
      "AUDIT_CAPA_RESPOND",
      "AUDIT_REAL_ESTATE",
      "AUDIT_RERA_VIEW",
      "AUDIT_SOP_MANAGE",
      "AUDIT_KRA_MANAGE",
    ],
    AUDIT_ADMIN: [
      "AUDIT_VIEW",
      "AUDIT_PLAN_MANAGE",
      "AUDIT_ENGAGEMENTS_MANAGE",
      "AUDIT_FIELDWORK",
      "AUDIT_EVIDENCE_UPLOAD",
      "AUDIT_FINDINGS_MANAGE",
      "AUDIT_CAPA_MANAGE",
      "AUDIT_CAPA_RESPOND",
      "AUDIT_REPORT_APPROVE",
      "AUDIT_REAL_ESTATE",
      "AUDIT_RERA_VIEW",
      "AUDIT_SOP_MANAGE",
      "AUDIT_KRA_MANAGE",
      "AUDIT_SETTINGS",
    ],
  },
};

export default auditManifest;
