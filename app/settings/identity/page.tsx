import { checkServerPermission } from "@/lib/permissions";
import React from "react";
import { Metadata } from "next";
import IdentityProviderForm from "@/components/settings/IdentityProviderForm";
import { AccessRestricted } from "@/components/errors/AccessRestricted";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: "Microsoft & Identity · Chandak Workspace",
  description: "Configure central Microsoft Entra ID (Azure AD) credentials, SSO, and Microsoft Graph user profile synchronization.",
};

export default async function IdentitySettingsPage() {
  const canAccess = await checkServerPermission("SETTINGS_IDENTITY_VIEW");
  if (!canAccess) {
    return (
      <AccessRestricted
        requiredRole="Super Admin"
        requiredPermission="SETTINGS_IDENTITY_VIEW"
        moduleName="Microsoft & Identity"
      />
    );
  }

  return (
    <PageContainer size="narrow">
      <PageHeader
        title="Microsoft & Identity"
        description="Central Microsoft Entra ID (Azure AD) keys powering SSO, Microsoft Graph user profile sync, Microsoft Teams, Outlook Calendar, and Messenger."
      />

      <IdentityProviderForm />
    </PageContainer>
  );
}
