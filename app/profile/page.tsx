import React from "react";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { Metadata } from "next";
import UserProfileEditor from "@/components/settings/UserProfileEditor";

export const metadata: Metadata = {
  title: "My profile | Chandak Workspace",
  description: "View your profile and update your profile picture.",
};

export default function ProfilePage() {
  return (
    <div className="w-full space-y-6 animate-in fade-in-50 duration-500">
      {/* Semantic main header wrapper */}
      <header className="border-b border-border pb-4">
        <h1 id="profile-page-title" className="text-xl font-semibold tracking-tight">
          My profile settings
        </h1>
        <p className="text-xs text-muted mt-1">
          View your account details and update your profile picture. Most of your profile information is managed centrally via Single Sign-On (SSO).
        </p>
      </header>

      {/* Profile Editor Component */}
      <React.Suspense fallback={<div className="flex h-40 w-full items-center justify-center"><ChandakLoader size="sm" /></div>}>
        <UserProfileEditor />
      </React.Suspense>
    </div>
  );
}
