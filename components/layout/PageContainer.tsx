"use client";

import React from "react";
import { cn } from "@/lib/utils";

interface PageContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  /** Use strict=true for heavily constrained layouts like dashboards or full-screen tables */
  strict?: boolean;
  /** Use wide=true as shorthand for size="wide" */
  wide?: boolean;
  /** Semantic width mode: default (1600px), wide (full desktop width), narrow (focused form/config) */
  size?: "default" | "wide" | "narrow";
}

export function PageContainer({
  children,
  className,
  strict = false,
  wide = false,
  size,
  ...props
}: PageContainerProps) {
  const resolvedSize = wide ? "wide" : size || "default";
  const widthClass =
    resolvedSize === "wide"
      ? ""
      : resolvedSize === "narrow"
      ? "max-w-4xl"
      : "max-w-[1600px]";

  return (
    <div
      className={cn(
        "w-full mx-auto",
        widthClass,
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
