"use client";

import React from "react";
import Link from "next/link";
import { FolderTree } from "lucide-react";
import { UniversalRbacConsole } from "@/components/rbac/UniversalRbacConsole";

/**
 * Standardized Design & DMS RBAC Governance mounted onto <UniversalRbacConsole />.
 * Eliminates bespoke localStorage custom roles & per-checkbox DB writes;
 * preserves link to Enterprise DMS Folder-level ACL governance (/design/dms).
 */
export function DesignRbacGovernance() {
  return (
    <div className="w-full space-y-4">
      <UniversalRbacConsole
        initialModule="DESIGN_TRACKING"
        lockModule={true}
        title="Design Tracking & Enterprise DMS — Access & Permissions"
        extraTab={{
          id: "dms-folder-acls",
          label: "DMS Folder ACLs",
          content: (
            <div className="rounded-lg border border-border bg-surface p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <FolderTree className="h-4 w-4 text-theme-btn-primary" />
                <span>Folder-Level Closed Access Control (Enterprise DMS)</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Folder visibility, inheritance overrides, user/group grants, and QA assignee rules are enforced directly inside each folder in the Enterprise DMS Repository.
              </p>
              <Link
                href="/design/dms"
                className="inline-flex items-center gap-1.5 rounded-md bg-theme-btn-primary px-3.5 py-2 text-xs font-semibold text-theme-btn-primary-text hover:opacity-95"
              >
                <FolderTree className="h-3.5 w-3.5" />
                <span>Open Enterprise DMS Repository</span>
              </Link>
            </div>
          ),
        }}
      />
    </div>
  );
}

export default DesignRbacGovernance;
