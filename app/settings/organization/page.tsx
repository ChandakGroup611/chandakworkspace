import React from "react";
import { Metadata } from "next";
import { checkServerPermission } from "@/lib/permissions";
import { AccessRestricted } from "@/components/errors/AccessRestricted";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import OrganizationSettingsClient from "@/components/settings/OrganizationSettingsClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Organization & API · Chandak Workspace",
};

export default async function OrganizationSettingsPage() {
  const [isSuperAdmin, canViewSettings, canManageSettings] = await Promise.all([
    checkServerPermission("SUPER_ADMIN"),
    checkServerPermission("SYSTEM_SETTINGS_VIEW"),
    checkServerPermission("SETTINGS_MANAGE"),
  ]);

  if (!isSuperAdmin && !canViewSettings && !canManageSettings) {
    return (
      <AccessRestricted
        requiredRole="Super Admin"
        requiredPermission="SETTINGS_MANAGE"
        moduleName="Organization & API"
      />
    );
  }

  return (
    <PageContainer size="narrow">
      <PageHeader
        title="Organization & API"
        description="Tenant profile, timezone/currency localization, SCIM 2.0 provisioning tokens, and signed outbound webhooks."
      />
      <OrganizationSettingsClient />
    </PageContainer>
  );
}
