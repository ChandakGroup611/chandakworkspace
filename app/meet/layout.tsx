import React from "react";
import { redirect } from "next/navigation";
import { getCachedUser } from "@/lib/auth/cached-user";
import { getUserAllowedModules } from "@/lib/actions/module-switcher";
import { isModuleDisabled } from "@/lib/module-gate";
import NavTracker from "@/components/meet/NavTracker";
import LiveDock from "@/components/meet/LiveDock";

export default async function MeetLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Chandak Meet can be switched off in lib/module-gate.ts DISABLED_MODULE_CODES (code and data are kept).
  if (isModuleDisabled("CHANDAK_MEET")) {
    redirect("/select-module");
  }

  const { user } = await getCachedUser();
  if (!user) {
    redirect("/login?next=/meet");
  }

  const { modules, isAdmin } = await getUserAllowedModules();
  const hasAccess = isAdmin || modules.some((m) => m.code === "CHANDAK_MEET");

  if (!hasAccess) {
    redirect("/no-access?module=CHANDAK_MEET");
  }

  return (
    <>
      <NavTracker />
      {children}
      <LiveDock />
    </>
  );
}
