"use client";

import React from "react";
import { cn } from "@/lib/utils";

interface PageContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  /** Use strict=true for heavily constrained layouts like dashboards or full-screen tables */
  strict?: boolean;
  /** Use wide=true to remove max-width restriction for wide layouts */
  wide?: boolean;
}

export function PageContainer({ 
  children, 
  className, 
  strict = false, 
  wide = false,
  ...props 
}: PageContainerProps) {
  return (
    <div
      className={cn(
        "w-full mx-auto",
        !wide && "max-w-[1600px]",
        // strict (screen-height layout with inner scroll areas) only from laptop width up: on phones
        // and tablets the page scrolls as a whole (1 Dec 2026: lists were squeezed into tiny boxes
        // that could not be scrolled). See [data-strict] in app/styles/app-feel.css.
        strict ? "flex min-h-full min-w-0 flex-col lg:h-full lg:max-h-full lg:min-h-0 lg:overflow-hidden" : "min-h-full flex flex-col",
        className
      )}
      data-strict={strict ? "" : undefined}
      {...props}
    >
      {children}
    </div>
  );
}
