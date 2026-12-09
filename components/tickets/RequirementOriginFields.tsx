"use client";

import React from "react";

interface RequirementOriginFieldsProps {
  departments: Array<{ id: string; name: string }>;
  users: Array<{ id: string; full_name: string; department_id?: string | null }>;
  departmentId: string;
  requesterId: string;
  onChange: (patch: { departmentId?: string; requesterId?: string }) => void;
  required?: boolean;
}

/**
 * Manual Requested Department & Requested By Person selectors during Requirement creation/intake.
 * Optional on creation so missed entries can still be added or updated in Business Analysis.
 */
export function RequirementOriginFields({
  departments,
  users,
  departmentId,
  requesterId,
  onChange,
  required = false,
}: RequirementOriginFieldsProps) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="space-y-2">
        <label className="text-sm font-bold text-muted">
          Requested department {required && <span className="text-danger">*</span>}
        </label>
        <select
          className="w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 theme-input-structural text-foreground"
          value={departmentId}
          onChange={(e) => onChange({ departmentId: e.target.value })}
          required={required}
        >
          <option value="">Select requested department</option>
          {(departments || []).map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <label className="text-sm font-bold text-muted">
          Requested by {required && <span className="text-danger">*</span>}
        </label>
        <select
          className="w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 theme-input-structural text-foreground"
          value={requesterId}
          onChange={(e) => onChange({ requesterId: e.target.value })}
          required={required}
        >
          <option value="">Select requested by person</option>
          {(users || []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.full_name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
