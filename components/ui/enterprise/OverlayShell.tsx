"use client";

/**
 * Shared base for EnterpriseModalShell, EnterpriseDrawerShell, EnterpriseWizardShell
 * and SidePeekDrawer. Built on Radix Dialog, so every overlay now gets:
 *   - Esc to close, click-outside to close
 *   - focus trapped inside and returned to the trigger on close
 *   - role="dialog", aria-modal, labelled by its title
 *   - nested-safe scroll lock (v1 set body.style.overflow = "unset" on unmount, which
 *     re-enabled page scroll while a parent modal was still open)
 *   - one z-index scale: popovers/selects opened inside appear ABOVE the overlay
 *     (v1 drawer was z-999999 and popovers z-100, so dropdowns inside drawers were hidden)
 */
import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface OverlayShellProps {
  open?: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Extra header content on the right (status badge, actions) */
  headerExtra?: React.ReactNode;
  variant: "modal" | "drawer";
  widthClass: string;
  tone?: "default" | "warning" | "danger";
  className?: string;
  bodyClassName?: string;
  footerAlign?: "end" | "between";
  hideCloseButton?: boolean;
  /** Prevent closing by outside click (e.g. dirty forms) */
  dismissOnOutsideClick?: boolean;
}

export function OverlayShell({
  open = true,
  onClose,
  title,
  subtitle,
  children,
  footer,
  headerExtra,
  variant,
  widthClass,
  tone = "default",
  className,
  bodyClassName,
  footerAlign = "end",
  hideCloseButton = false,
  dismissOnOutsideClick = true,
}: OverlayShellProps) {
  const isDrawer = variant === "drawer";
  return (
    <Dialog.Root open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-[var(--z-overlay)] bg-[var(--overlay)] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0"
        />
        <Dialog.Content
          onPointerDownOutside={(e) => { if (!dismissOnOutsideClick) e.preventDefault(); }}
          className={cn(
            "fixed z-[var(--z-modal)] flex flex-col bg-elevated text-foreground shadow-lg outline-none overflow-hidden",
            isDrawer
              ? "inset-y-0 right-0 h-full w-full border-l border-border data-[state=open]:animate-in data-[state=open]:slide-in-from-right data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right duration-200"
              : "app-sheet-sm left-1/2 top-1/2 max-h-[calc(100dvh-48px)] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-modal)] border border-border data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.98] duration-150",
            tone === "warning" && !isDrawer && "border-warning-border",
            tone === "danger" && !isDrawer && "border-danger-border",
            widthClass,
            className
          )}
        >
          {tone !== "default" && !isDrawer && (
            <div
              aria-hidden
              className={cn(
                "h-1 w-full shrink-0",
                tone === "warning" ? "bg-warning" : "bg-danger"
              )}
            />
          )}
          {(title || subtitle || !hideCloseButton) && (
            <header
              className={cn(
                "flex shrink-0 items-start justify-between gap-4 border-b px-5 py-4 sm:px-6",
                tone === "warning"
                  ? "border-warning-border/60 bg-warning-soft/35"
                  : tone === "danger"
                    ? "border-danger-border/60 bg-danger-soft/35"
                    : "border-border"
              )}
            >
              <div className="flex min-w-0 flex-1 items-start gap-3">
                {tone !== "default" && (
                  <span
                    aria-hidden
                    className={cn(
                      "mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border",
                      tone === "warning"
                        ? "border-warning-border bg-warning-soft text-warning-text"
                        : "border-danger-border bg-danger-soft text-danger-text"
                    )}
                  >
                    <AlertTriangle className="h-4 w-4" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  {title ? (
                    <Dialog.Title className="text-[16px] font-semibold leading-snug text-heading break-words">{title}</Dialog.Title>
                  ) : (
                    <Dialog.Title className="sr-only">Dialog</Dialog.Title>
                  )}
                  {subtitle ? (
                    <Dialog.Description className="mt-1 text-[13px] leading-relaxed text-subtle">{subtitle}</Dialog.Description>
                  ) : (
                    <Dialog.Description className="sr-only">{typeof title === "string" ? title : "Dialog"}</Dialog.Description>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {headerExtra}
                {!hideCloseButton && (
                  <Dialog.Close
                    aria-label="Close"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-foreground"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </Dialog.Close>
                )}
              </div>
            </header>
          )}

          {/* No empty body band (with its padding) between the header and footer when there is nothing to show. */}
          {children !== null && children !== undefined && children !== false ? (
            <div className={cn("min-h-0 flex-1 overflow-y-auto bg-surface px-5 py-5 sm:px-6", bodyClassName)}>{children}</div>
          ) : null}

          {footer && (
            <footer
              className={cn(
                "flex shrink-0 items-center gap-2 border-t border-border bg-elevated px-5 py-3 sm:px-6",
                footerAlign === "between" ? "justify-between" : "justify-end"
              )}
            >
              {footer}
            </footer>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
