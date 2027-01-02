import React from "react";

export default function LiaisonLoading() {
  return (
    <div className="w-full space-y-4 py-2" aria-busy="true" aria-label="Loading Liaison Tracker">
      <div className="h-8 w-56 animate-pulse rounded-md bg-surface-hover" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="h-24 animate-pulse rounded-lg border border-border bg-surface" />
        <div className="h-24 animate-pulse rounded-lg border border-border bg-surface" />
        <div className="h-24 animate-pulse rounded-lg border border-border bg-surface" />
        <div className="h-24 animate-pulse rounded-lg border border-border bg-surface" />
      </div>
      <div className="h-72 animate-pulse rounded-lg border border-border bg-surface" />
    </div>
  );
}
