"use client";

import React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { BACK_BUTTON_CLASS, getSafeReturnTo, markReturningBack } from "@/lib/navigation/list-state";

/**
 * "Back" link for Meet detail pages. Honours explicit `returnTo` query or browser history
 * so list filters and scroll position remain intact.
 */
export default function BackLink({ href, label = "Back" }: { href: string; label?: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnTo = getSafeReturnTo(searchParams);
  const target = returnTo || href;

  return (
    <Link
      href={target}
      onClick={(e) => {
        markReturningBack(target);
        if (!returnTo) {
          try {
            if (Number(sessionStorage.getItem("meet_nav_depth") || "0") > 1 && window.history.length > 1) {
              e.preventDefault();
              markReturningBack("*");
              router.back();
            }
          } catch {
            /* fall through to href */
          }
        }
      }}
      className={BACK_BUTTON_CLASS}
    >
      <ArrowLeft className="h-4 w-4" aria-hidden /> {label}
    </Link>
  );
}
