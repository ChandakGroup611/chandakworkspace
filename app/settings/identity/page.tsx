import { checkServerPermission } from "@/lib/permissions";
import React from "react";
import { Metadata } from "next";
import SsoSamlWorkspace from "@/components/settings/SsoSamlWorkspace";
import { AccessRestricted } from "@/components/errors/AccessRestricted";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: "SSO & SAML configuration · Chandak Workspace",
  description: "Configure Microsoft 365 OIDC SSO, SAML 2.0 Service Provider & Microsoft Entra ID settings, and user directory sync.",
};

export default async function IdentitySettingsPage() {
  const canAccess = await checkServerPermission("SETTINGS_IDENTITY_VIEW");
  if (!canAccess) {
    return (
      <AccessRestricted
        requiredRole="Super Admin"
        requiredPermission="SETTINGS_IDENTITY_VIEW"
        moduleName="SSO & SAML Configuration"
      />
    );
  }

  return (
    <PageContainer size="default">
      <PageHeader
        title="SSO & SAML configuration"
        description="Manage Microsoft Entra ID SAML 2.0 setup and vendor handoff details while keeping existing Microsoft 365 OIDC SSO and Graph profile sync active."
      />

      <SsoSamlWorkspace />
    </PageContainer>
  );
}
