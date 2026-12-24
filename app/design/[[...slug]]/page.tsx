import React from "react";
import { redirect } from "next/navigation";
import { getCachedUser } from "@/lib/auth/cached-user";
import { getUserAllowedModules } from "@/lib/actions/module-switcher";
import DesignTrackingHost from "@/components/design/DesignTrackingHost";
import { SCREEN_TITLE, designTabFor } from "@/components/design/designScreens";
import { supabaseAdmin } from "@/lib/supabase/service_role";

export async function generateMetadata({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const tab = designTabFor(slug || []);
  // An open design task names the tab after its drawing (7 Dec 2026). Only for a signed-in user with
  // Design access (the same check as the page); if anything fails, the screen name is used.
  const taskId = tab === "TRACKER" ? (await searchParams)?.task : undefined;
  if (typeof taskId === "string" && /^[0-9a-f-]{36}$/i.test(taskId)) {
    try {
      const { user } = await getCachedUser();
      const allowed = user ? await getUserAllowedModules(user.id) : null;
      if (!allowed?.modules.some((m) => m.code === "DESIGN_TRACKING")) throw new Error("no access");
      const { data } = await supabaseAdmin.from("drawing_coordination_tracker").select("drawing_number").eq("id", taskId).maybeSingle();
      const num = (data as { drawing_number?: string } | null)?.drawing_number;
      if (num) return { title: `${num} · Design task · Chandak Workspace` };
    } catch {
      /* fall back to the screen name */
    }
  }
  return {
    title: `${SCREEN_TITLE[tab] || "Design and Drawing"} · Chandak Workspace`,
    description: "Architectural drawings, CAD revisions, stage-gate reviews & site execution releases."
  };
}

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ slug?: string[] }>;
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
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
