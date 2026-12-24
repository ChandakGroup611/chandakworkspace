import React from "react";
import { notFound } from "next/navigation";
import { fetchAuditBootstrapAction } from "@/lib/actions/audit";
import { requireAudit } from "@/lib/permissions/modules/audit";
import AuditWorkspaceShell from "@/components/audit/AuditWorkspaceShell";
import { AuditAccessDenied } from "@/components/audit/AuditAccessDenied";
import type { NavigationTab } from "@/components/audit/context/AuditContext";

export const dynamic = "force-dynamic";

const SLUG_TO_TAB: Record<string, NavigationTab> = {
  "my-work": "MY_WORK",
  universe: "AUDIT_UNIVERSE",
  plan: "AUDIT_PLAN",
  engagements: "ENGAGEMENTS",
  "ai-planner": "AI_PLANNER",
  sampling: "SAMPLING_ENGINE",
  testing: "TESTING_WORKSPACE",
  evidence: "EVIDENCE_VAULT",
  findings: "FINDINGS_MANAGER",
  reports: "REPORT_STUDIO",
  capa: "CORRECTIVE_ACTIONS",
  analytics: "CONTINUOUS_ANALYTICS",
  "data-feeds": "LIVE_DATA_FEEDS",
  sops: "SOP_KNOWLEDGE_CENTER",
  controls: "PROCESS_CONTROL_LIBRARY",
  "real-estate": "REAL_ESTATE_HUB",
  rera: "RERA_COMPLIANCE",
  admin: "ADMINISTRATION",
};

export const metadata = {
  title: "Chandak Audit Lens",
  description: "Enterprise internal audit & compliance workspace",
};

export default async function AuditSectionPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  const tab = SLUG_TO_TAB[section];
  if (!tab) notFound();

  try {
    if (tab === "ADMINISTRATION") {
      await requireAudit("AUDIT_SETTINGS");
    }
    const bootstrap = await fetchAuditBootstrapAction();
    return <AuditWorkspaceShell initialBootstrap={bootstrap} initialTab={tab} />;
  } catch (err: any) {
    return <AuditAccessDenied message={err?.message || "Missing AUDIT_VIEW access."} />;
  }
}
