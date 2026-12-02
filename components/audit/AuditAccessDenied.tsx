import React from "react";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";

export function AuditAccessDenied({
  title = "Chandak Audit Lens Access Restricted",
  message = "You do not have access to Chandak Audit Lens. Contact a platform administrator to request role and scope assignment.",
  backHref = "/select-module?choose=1",
  backLabel = "Switch Module",
}: {
  title?: string;
  message?: string;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center space-y-4">
      <div className="h-14 w-14 rounded-2xl bg-danger-soft text-danger-text flex items-center justify-center border border-danger-border">
        <ShieldAlert className="h-7 w-7" aria-hidden />
      </div>
      <div className="space-y-1.5 max-w-md">
        <h2 className="text-xl font-bold text-heading">{title}</h2>
        <p className="text-sm text-muted">{message}</p>
      </div>
      <Link href={backHref}>
        <AppButton variant="primary" size="md">
          {backLabel}
        </AppButton>
      </Link>
    </div>
  );
}
