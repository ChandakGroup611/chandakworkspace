"use client";

import React from "react";
import { createPortal } from "react-dom";
import { ShieldCheck, X } from "lucide-react";
import { DesignRbacGovernance } from "./DesignRbacGovernance";

interface DesignRbacModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Modal wrapper embedding the unified <UniversalRbacConsole /> for Design Tracking & DMS.
 * Eliminates bespoke per-checkbox DB writes inside modal dialogs.
 */
export const DesignRbacModal: React.FC<DesignRbacModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-black/50 p-4">
      <div className="relative flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl">
        <div className="flex items-center justify-between border-b border-border bg-surface px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <ShieldCheck className="h-4 w-4 text-theme-btn-primary" />
            <span>Design &amp; DMS — Access Governance</span>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          <DesignRbacGovernance />
        </div>
      </div>
    </div>,
    document.body
  );
};
