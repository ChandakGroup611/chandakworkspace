import React from "react";
import { fetchAuditBootstrapAction } from "@/lib/actions/audit";
import AuditWorkspaceShell from "@/components/audit/AuditWorkspaceShell";
import { AuditAccessDenied } from "@/components/audit/AuditAccessDenied";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Executive Cockpit · Chandak Audit Lens",
  description: "Enterprise internal audit, RBI/RERA compliance, fieldwork testing, CAPA governance and AI assurance",
};

export default async function AuditDashboardPage() {
  try {
    const bootstrap = await fetchAuditBootstrapAction();
    return <AuditWorkspaceShell initialBootstrap={bootstrap} initialTab="EXECUTIVE_DASHBOARD" />;
  } catch (err: any) {
    return <AuditAccessDenied message={err?.message || "Missing AUDIT_VIEW access."} />;
  }
}
