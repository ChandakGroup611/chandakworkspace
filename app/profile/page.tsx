import React from "react";
import Link from "next/link";
import { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import UserProfileEditor from "@/components/settings/UserProfileEditor";
import { BACK_BUTTON_CLASS } from "@/lib/navigation/list-state";

export const metadata: Metadata = {
  title: "My profile | Chandak Workspace",
  description: "View your profile and update your profile picture.",
};

export default function ProfilePage() {
  return (
    <div className="w-full space-y-6 animate-in fade-in-50 duration-500">
      {/* Semantic main header wrapper */}
      <header className="flex flex-wrap items-center gap-3 pb-1">
        <Link href="/" className={BACK_BUTTON_CLASS}>
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to dashboard
        </Link>
        <h1 id="profile-page-title" className="text-xl font-semibold tracking-tight text-foreground">
          My profile
        </h1>
      </header>

      {/* Profile Editor Component */}
      <React.Suspense fallback={<div className="h-40 w-full animate-pulse bg-surface/5 rounded-lg" />}>
        <UserProfileEditor />
      </React.Suspense>
    </div>
  );
}
