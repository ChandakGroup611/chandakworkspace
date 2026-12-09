"use client";

import React, { useId } from "react";

interface RequirementOriginFieldsProps {
  departments: Array<{ id: string; name: string }>;
  users: Array<{ id: string; full_name: string; department_id?: string | null }>;
  departmentId: string;
  requesterId: string;
  requesterName?: string;
  onChange: (patch: { departmentId?: string; requesterId?: string; requesterName?: string }) => void;
  required?: boolean;
}

/**
 * Manual Requested Department & Requested By Person inputs during Requirement creation/intake.
 * Supports picking an existing user or typing any external/manual requester name (e.g. Srushti Shinde).
 */
export function RequirementOriginFields({
  departments,
  users,
  departmentId,
  requesterId,
  requesterName,
  onChange,
  required = false,
}: RequirementOriginFieldsProps) {
  const listId = useId();
  const matchedUser = (users || []).find((u) => u.id === requesterId);
  const resolvedValue =
    requesterName !== undefined
      ? requesterName || (requesterId ? matchedUser?.full_name || "" : "")
      : matchedUser?.full_name || "";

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
        <input
          type="text"
          list={listId}
          className="w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 theme-input-structural text-foreground placeholder:text-muted"
          placeholder="Select or type requested by name"
          value={resolvedValue}
          onChange={(e) => {
            const val = e.target.value;
            const trimmed = val.trim().toLowerCase();
            const found = (users || []).find(
              (u) => (u.full_name || "").trim().toLowerCase() === trimmed
            );
            onChange({
              requesterName: val,
              requesterId: found ? found.id : "",
            });
          }}
          required={required}
        />
        <datalist id={listId}>
          {(users || []).map((u) => (
            <option key={u.id} value={u.full_name} />
          ))}
        </datalist>
      </div>
    </div>
  );
}
