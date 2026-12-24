"use client";

import React from "react";
import { UniversalRbacConsole } from "@/components/rbac/UniversalRbacConsole";

/**
 * Standardized Vehicle Desk RBAC Governance mounted onto <UniversalRbacConsole />.
 * Eliminates bespoke per-checkbox DB writes & enforces NONE/View-OFF dependencies atomically.
 */
export default function FleetRbacGovernance() {
  return (
    <div className="w-full space-y-4">
      <UniversalRbacConsole
        initialModule="VEHICLE_DESK"
        lockModule={true}
        title="Vehicle Management Desk — Access & Permissions"
      />
    </div>
  );
}
