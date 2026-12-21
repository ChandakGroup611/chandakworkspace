import React from "react";
import ChandakLoader from "@/components/ui/ChandakLoader";

export default function SelectModuleLoading() {
  return (
    <div className="flex min-h-dvh w-full items-center justify-center bg-background" role="status" aria-label="Loading modules">
      <ChandakLoader size="lg" subtitle="Loading your modules…" />
    </div>
  );
}
