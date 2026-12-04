import React from "react";
import { redirect } from "next/navigation";
import { getCachedUser } from "@/lib/auth/cached-user";
import { getUserAllowedModules } from "@/lib/actions/module-switcher";
import DesignTrackingHost from "@/components/design/DesignTrackingHost";
import { SCREEN_TITLE, designTabFor } from "@/components/design/designScreens";

export async function generateMetadata({ params }: PageProps) {
  const { slug } = await params;
  return {
    title: `${SCREEN_TITLE[designTabFor(slug || [])] || "Design and Drawing"} · Chandak Workspace`,
    description: "Architectural drawings, CAD revisions, stage-gate reviews & site execution releases."
  };
}

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ slug?: string[] }>;
}

export default async function DesignModulePage({ params }: PageProps) {
  const { user } = await getCachedUser();

  if (!user) {
    redirect("/login?next=/design");
  }

  // Verify module access
  const allowed = await getUserAllowedModules(user.id);
  const hasDesignAccess = allowed.modules.some(m => m.code === "DESIGN_TRACKING");

  if (!hasDesignAccess) {
    redirect("/no-access?module=DESIGN_TRACKING");
  }

  const resolvedParams = await params;
  const slug = resolvedParams.slug || [];

  return (
    <DesignTrackingHost 
      initialSlug={slug}
      currentUser={{
        id: user.id,
        email: user.email || "",
        fullName: (user.user_metadata?.full_name as string) || user.email || "Personnel",
        roleCode: (user.app_metadata?.role as string) || (allowed.isAdmin ? "SUPER_ADMIN" : "USER"),
        isAdmin: !!allowed.isAdmin
      }}
    />
  );
}
