"use client";

import React from "react";

export default function LiaisonError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto my-8 max-w-lg rounded-lg border border-border bg-surface p-6 text-center">
      <h2 className="text-[16px] font-semibold text-heading">Could not load this Liaison page</h2>
      <p className="mt-1.5 text-[13px] text-subtle">{error.message || "Something went wrong while loading data."}</p>
      <div className="mt-4 flex justify-center gap-2">
        <button
          type="button"
          onClick={reset}
          className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-[13px] font-semibold text-primary-foreground hover:bg-primary-hover"
        >
          Try again
        </button>
      </div>
    </div>
  );
}
