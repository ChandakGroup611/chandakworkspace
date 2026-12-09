"use client";

import React, { useEffect, useRef } from "react";
import { createClient } from "@/utils/supabase/client";

interface RequirementOriginFieldsProps {
  departments: Array<{ id: string; name: string }>;
  users: Array<{ id: string; full_name: string; department_id?: string | null }>;
  departmentId: string;
  requesterId: string;
  onChange: (patch: { departmentId?: string; requesterId?: string }) => void;
  required?: boolean;
}

/**
 * Department & Requested By Person fields captured when raising or editing a Requirement.
 */
export function RequirementOriginFields({
  departments,
  users,
  departmentId,
  requesterId,
  onChange,
  required = true,
}: RequirementOriginFieldsProps) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const didAutoFillRef = useRef(false);

  useEffect(() => {
    if (requesterId || didAutoFillRef.current) return;
    let cancelled = false;
    createClient()
      .auth.getUser()
      .then(({ data }) => {
        if (cancelled || didAutoFillRef.current || !data?.user?.id) return;
        didAutoFillRef.current = true;
        const matched = users.find((u) => u.id === data.user!.id);
        const patch: { departmentId?: string; requesterId?: string } = {
          requesterId: data.user!.id,
        };
        if (!departmentId && matched?.department_id) {
          patch.departmentId = matched.department_id;
        }
        onChangeRef.current(patch);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [requesterId, departmentId, users]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="space-y-2">
        <label className="text-sm font-bold text-muted">
          Department {required && <span className="text-danger">*</span>}
        </label>
        <select
          className="w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 theme-input-structural text-foreground"
          value={departmentId}
          onChange={(e) => onChange({ departmentId: e.target.value })}
          required={required}
        >
          <option value="">Select department</option>
          {(departments || []).map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <label className="text-sm font-bold text-muted">
          Requested By Person {required && <span className="text-danger">*</span>}
        </label>
        <select
          className="w-full h-11 px-4 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-theme-btn-primary/50 theme-input-structural text-foreground"
          value={requesterId}
          onChange={(e) => {
            const uid = e.target.value;
            const userObj = users.find((u) => u.id === uid);
            const patch: { departmentId?: string; requesterId?: string } = { requesterId: uid };
            if (!departmentId && userObj?.department_id) {
              patch.departmentId = userObj.department_id;
            }
            onChange(patch);
          }}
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
