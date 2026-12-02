import React from "react";
import Link from "next/link";
import { ArrowLeft, Key } from "lucide-react";
import { requireAudit } from "@/lib/permissions/modules/audit";
import { getModuleRbacDataAction } from "@/lib/actions/module-rbac";
import { fetchAuditBootstrapAction } from "@/lib/actions/audit";
import ModuleRbacManager from "@/components/rbac/ModuleRbacManager";
import AuditRbacSharingPanel from "@/components/audit/AuditRbacSharingPanel";
import { AuditAccessDenied } from "@/components/audit/AuditAccessDenied";
import { AppButton } from "@/components/ui/AppButton";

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

  const [rbacData, bootstrap] = await Promise.all([
    getModuleRbacDataAction("AUDIT_LENS"),
    fetchAuditBootstrapAction(),
  ]);

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-muted">
            <Key className="h-3.5 w-3.5 text-primary" aria-hidden />
            <span>Chandak Audit Lens Governance</span>
          </div>
          <h1 className="mt-1 text-xl font-semibold text-heading">Access &amp; Role Policies</h1>
        </div>
        <Link href="/audit">
          <AppButton variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
            Back to Audit Cockpit
          </AppButton>
        </Link>
      </div>

      <ModuleRbacManager
        initialModuleCode="AUDIT_LENS"
        manifest={rbacData.manifest}
        initialRoles={rbacData.roles || []}
        initialAuditLogs={rbacData.auditLogs || []}
        backHref="/audit"
        backLabel="Back to Audit Cockpit"
      />

      <AuditRbacSharingPanel
        users={bootstrap.users}
        departments={bootstrap.departments}
        projects={bootstrap.projects.map((p) => ({ id: p.id, code: p.code, name: p.name }))}
        moduleRoles={bootstrap.moduleRoles}
        initialAccessRows={bootstrap.moduleAccessRows}
      />
    </div>
  );
}
