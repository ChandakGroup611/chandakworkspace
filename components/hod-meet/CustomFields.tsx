"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { Card, fieldClass, fmtDate } from "@/components/hod-meet/bits";
import { setHodTaskCustom, type HodCustomField } from "@/lib/actions/hod-meet";

/** The admin-defined extra fields on a task. */
export function CustomFieldsCard({ taskId, fields, values, canEdit }: { taskId: string; fields: HodCustomField[]; values: Record<string, string>; canEdit: boolean }) {
  const router = useRouter();
  const [v, setV] = useState(values);
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  if (!fields.length) return null;
  return (
    <Card title="More fields">
      {!editing ? (
        <>
          <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-x-3 gap-y-1.5 text-[13.5px]">
            {fields.map((f) => (
              <React.Fragment key={f.id}>
                <dt className="text-muted">{f.label}</dt>
                <dd>{values[f.id] ? (f.type === "date" ? fmtDate(values[f.id]) : values[f.id]) : "—"}</dd>
              </React.Fragment>
            ))}
          </dl>
          {canEdit && <button type="button" onClick={() => setEditing(true)} className="mt-2 inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] sm:h-9">Edit</button>}
        </>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await setHodTaskCustom(taskId, Object.fromEntries(fields.map((f) => [f.id, v[f.id] || ""])));
              if (!r.success) return showActionError(r.error);
              toast.success("Saved");
              setEditing(false);
              router.refresh();
            });
          }}
        >
          {fields.map((f) => (
            <label key={f.id} className="block text-[12.5px] text-muted">
              {f.label}
              {f.type === "select" ? (
                <select value={v[f.id] || ""} onChange={(e) => setV({ ...v, [f.id]: e.target.value })} className={`${fieldClass} mt-1`}>
                  <option value="">—</option>
                  {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : (
                <input type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"} value={v[f.id] || ""} onChange={(e) => setV({ ...v, [f.id]: e.target.value })} className={`${fieldClass} mt-1`} />
              )}
            </label>
          ))}
          <div className="flex gap-2">
            <button type="submit" disabled={pending} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9">Save</button>
            <button type="button" onClick={() => { setV(values); setEditing(false); }} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] sm:h-9">Cancel</button>
          </div>
        </form>
      )}
    </Card>
  );
}
