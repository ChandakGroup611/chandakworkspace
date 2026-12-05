import React from "react";
import { MeetHeader } from "@/components/meet/MeetHeader";
import { requireMeet } from "@/lib/permissions/meet";
import { UniversalRbacConsole } from "@/components/rbac/UniversalRbacConsole";
import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { AppButton } from "@/components/ui/AppButton";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Access policy · Chandak Meet",
  description: "Universal RBAC policies, sub-module permissions, and user access scopes for Chandak Meet",
};

export default async function MeetRbacPage() {
  try {
    await requireMeet("MEET_ADMIN", { requireAdmin: true });
  } catch {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="h-14 w-14 rounded-2xl bg-danger/10 text-danger flex items-center justify-center ring-8 ring-danger/5">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <div className="space-y-1.5 max-w-md">
          <h2 className="text-xl font-bold text-heading">Module RBAC Access Restricted</h2>
          <p className="text-sm text-muted">
            You do not have administrative privileges (MEET_ADMIN / MEET_SETTINGS) to manage Chandak Meet module roles and access policies.
          </p>
        </div>
        <Link href="/meet">
          <AppButton variant="primary" size="md">
            Return to Meet Overview
          </AppButton>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      <MeetHeader
        title="Chandak Meet — Access & Permissions"
        description="Unified module-level role definitions, hierarchical permission matrix, and user access assignments"
        breadcrumbs={[
          { label: "Meet Overview", href: "/meet" },
          { label: "Settings", href: "/meet/admin" },
          { label: "RBAC Access Policies" },
        ]}
      />

      <UniversalRbacConsole
        initialModule="CHANDAK_MEET"
        lockModule={true}
        title="Chandak Meet — Access & Permissions"
      />
    </div>
  );
}
