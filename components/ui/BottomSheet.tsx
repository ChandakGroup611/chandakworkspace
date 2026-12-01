"use client";

/**
 * BottomSheet (app feel, approved 1 Dec 2026)
 * A panel that slides up from the bottom of the screen, within thumb reach, like phone apps.
 * Drag the handle (or the header) down to close, tap outside, or press Escape.
 * On wider screens it sits at the bottom centre, max 32rem wide.
 * Built on Radix Dialog, so focus stays inside while it is open and returns afterwards.
 */
import React, { useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export function BottomSheet({
  open,
  onOpenChange,
  title,
  description,
  action,
  footer,
  children,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** small control at the right of the title, e.g. "Reset" */
  action?: React.ReactNode;
  /** stays at the bottom while the content scrolls, e.g. the main button */
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const [drag, setDrag] = useState(0);
  const startY = useRef<number | null>(null);

  const onTouchStart = (e: React.TouchEvent) => { startY.current = e.touches[0].clientY; };
  const onTouchMove = (e: React.TouchEvent) => {
    if (startY.current === null) return;
    setDrag(Math.max(0, e.touches[0].clientY - startY.current));
  };
  const onTouchEnd = () => {
    if (drag > 90) onOpenChange(false);
    startY.current = null;
    setDrag(0);
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[var(--z-overlay)] bg-[var(--overlay)] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
        <DialogPrimitive.Content
          style={drag ? { transform: `translateY(${drag}px)`, transition: "none" } : undefined}
          className={cn(
            "app-sheet fixed inset-x-0 bottom-0 z-[var(--z-modal)] mx-auto flex max-h-[88dvh] w-full max-w-lg flex-col",
            "rounded-t-[22px] border border-b-0 border-border bg-elevated text-foreground shadow-[0_-12px_40px_rgba(0,0,0,0.18)]",
            "pb-[env(safe-area-inset-bottom)] outline-none transition-transform duration-200",
            "data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom data-[state=open]:duration-300",
            "data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=closed]:duration-200",
            className
          )}
        >
          <div onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} className="shrink-0 touch-none px-5 pt-2.5">
            <div aria-hidden className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[color-mix(in_srgb,var(--text-primary)_18%,transparent)]" />
            <div className="flex items-center justify-between gap-3 pb-3">
              <div className="min-w-0">
                <DialogPrimitive.Title className="text-[18px] font-bold tracking-[-0.01em] text-heading">{title}</DialogPrimitive.Title>
                {description ? (
                  <DialogPrimitive.Description className="mt-0.5 text-[13px] text-muted">{description}</DialogPrimitive.Description>
                ) : (
                  <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {action}
                <DialogPrimitive.Close aria-label="Close" className="inline-flex h-10 w-10 items-center justify-center rounded-full text-muted hover:bg-surface-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
                  <X className="h-5 w-5" aria-hidden />
                </DialogPrimitive.Close>
              </div>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4">{children}</div>
          {footer && <div className="shrink-0 border-t border-border px-5 py-3">{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
