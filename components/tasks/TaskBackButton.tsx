"use client";

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { BACK_BUTTON_CLASS, appendReturnTo, getSafeReturnTo, markReturningBack } from "@/lib/navigation/list-state";
import { hasInAppHistory } from "@/components/navigation/InAppHistory";

interface TaskBackButtonProps {
  fallbackHref: string;
  label?: string;
  icon?: React.ReactNode;
  className?: string;
  forceHref?: boolean;
}

export function TaskBackButton({ fallbackHref, label = "Back", icon, className, forceHref = false }: TaskBackButtonProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnTo = getSafeReturnTo(searchParams);

  const handleBack = (e: React.MouseEvent) => {
    e.preventDefault();
    const nonTaskReturnTo = returnTo && !returnTo.startsWith("/tasks/") ? returnTo : null;
    if (forceHref) {
      // If navigating to a parent task (/tasks/[id]), preserve non-task list returnTo so Back to task list doesn't loop
      const dest = fallbackHref.startsWith("/tasks/") && nonTaskReturnTo
        ? appendReturnTo(fallbackHref, nonTaskReturnTo)
        : (nonTaskReturnTo || fallbackHref);
      markReturningBack(dest);
      router.push(dest);
      return;
    }
    if (returnTo) {
      markReturningBack(returnTo);
      router.push(returnTo);
      return;
    }
    if (hasInAppHistory()) {
      markReturningBack("*");
      router.back();
    } else {
      markReturningBack(fallbackHref);
      router.push(fallbackHref);
    }
  };

  return (
    <button
      type="button"
      onClick={handleBack}
      className={className || BACK_BUTTON_CLASS}
    >
      {icon || <ArrowLeft className="h-4 w-4" aria-hidden />}
      {label}
    </button>
  );
}
