import React from "react";

// Same card layout as the page while modules load.
export default function SelectModuleLoading() {
  return (
    <div className="flex min-h-dvh w-full flex-col bg-background" aria-busy="true" aria-label="Loading modules">
      <div className="h-[57px] border-b border-border bg-surface" />
      <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-4 px-4 pt-24 sm:grid-cols-2 sm:px-6 lg:grid-cols-4 xl:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="theme-card-structural h-[150px] animate-pulse p-5">
            <div className="mb-4 h-10 w-10 rounded-md bg-sunken" />
            <div className="mb-2 h-4 w-2/3 rounded bg-sunken" />
            <div className="h-3 w-full rounded bg-sunken" />
          </div>
        ))}
      </div>
    </div>
  );
}
