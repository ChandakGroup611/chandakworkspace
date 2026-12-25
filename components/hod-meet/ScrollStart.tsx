"use client";

import React, { useEffect, useRef } from "react";

/** A side-scrolling box that opens at a given position (for the Gantt chart: a little before today). */
export function ScrollStart({ left, className, children }: { left: number; className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollLeft = Math.max(0, left - el.clientWidth / 3);
  }, [left]);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
