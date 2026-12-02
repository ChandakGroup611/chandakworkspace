import React from "react";
import ChandakLoader from "@/components/ui/ChandakLoader";

export default function AuditLoading() {
  return (
    <div className="flex min-h-[60vh] w-full items-center justify-center p-8">
      <ChandakLoader />
    </div>
  );
}
