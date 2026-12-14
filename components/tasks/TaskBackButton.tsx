"use client";

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { BACK_BUTTON_CLASS, getSafeReturnTo, markReturningBack } from "@/lib/navigation/list-state";
import { hasInAppHistory } from "@/components/navigation/InAppHistory";

interface TaskBackButtonProps {
  fallbackHref: string;
  label?: string;
  icon?: React.ReactNode;
  className?: string;
}

export function TaskBackButton({ fallbackHref, label = "Back", icon, className }: TaskBackButtonProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnTo = getSafeReturnTo(searchParams);

  const handleBack = (e: React.MouseEvent) => {
    e.preventDefault();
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
