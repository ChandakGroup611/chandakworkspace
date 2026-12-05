"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { UniversalRbacConsole } from "./UniversalRbacConsole";
import type { ModuleRoleData, ModuleSummaryData } from "@/lib/actions/module-rbac";

interface ModuleRbacManagerProps {
  initialModuleCode?: string;
  manifest?: any;
  initialRoles?: ModuleRoleData[];
  initialAuditLogs?: any[];
  allModulesSummaries?: ModuleSummaryData[];
  showModuleSwitcher?: boolean;
  title?: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
  childrenLegacyIAM?: React.ReactNode;
  startOnModule?: boolean;
}

/**
 * Compatibility wrapper delegating all module RBAC management to ONE unified
 * <UniversalRbacConsole /> experience (Module -> Sub-module -> Transaction -> Scope -> CRUD + single batch Save Changes).
 */
export default function ModuleRbacManager({
  initialModuleCode = "TASK_WORKFLOW",
  showModuleSwitcher = false,
  title,
  backHref,
  backLabel,
  childrenLegacyIAM,
}: ModuleRbacManagerProps) {
  return (
    <div className="space-y-4">
      {backHref && (
        <div>
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{backLabel || "Back"}</span>
          </Link>
        </div>
      )}

      <UniversalRbacConsole
        initialModule={initialModuleCode}
        lockModule={!showModuleSwitcher}
        title={title}
        extraTab={
          childrenLegacyIAM
            ? {
                id: "platform-iam",
                label: "Platform Core IAM",
                content: childrenLegacyIAM,
              }
            : undefined
        }
      />
    </div>
  );
}
