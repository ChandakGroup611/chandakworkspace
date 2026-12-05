import React from "react";
import { requireAudit } from "@/lib/permissions/modules/audit";
import { fetchAuditBootstrapAction } from "@/lib/actions/audit";
import { UniversalRbacConsole } from "@/components/rbac/UniversalRbacConsole";
import AuditRbacSharingPanel from "@/components/audit/AuditRbacSharingPanel";
import { AuditAccessDenied } from "@/components/audit/AuditAccessDenied";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Access & Roles · Chandak Audit Lens",
  description: "Role policies, permissions matrix, and scoped department/project sharing for Chandak Audit Lens",
};

export default async function AuditRbacSettingsPage() {
  try {
    await requireAudit("AUDIT_SETTINGS");
  } catch (err: any) {
    return (
      <AuditAccessDenied
        title="Audit RBAC Settings Restricted"
        message={err?.message || "AUDIT_SETTINGS permission required to manage Chandak Audit Lens access policies."}
        backHref="/audit"
        backLabel="Return to Audit Cockpit"
      />
    );
  }

  const bootstrap = await fetchAuditBootstrapAction();

  return (
    <div className="space-y-6 pb-8">
      <UniversalRbacConsole
        initialModule="AUDIT_LENS"
        lockModule={true}
        title="Chandak Audit Lens — Access & Permissions"
        extraTab={{
          id: "audit-scopes",
          label: "Department & Project Scopes",
          content: (
            <AuditRbacSharingPanel
              users={bootstrap.users}
              departments={bootstrap.departments}
              projects={bootstrap.projects.map((p) => ({ id: p.id, code: p.code, name: p.name }))}
              moduleRoles={bootstrap.moduleRoles}
              initialAccessRows={bootstrap.moduleAccessRows}
            />
          ),
        }}
      />
    </div>
  );
}
