"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { X } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { Card, fieldClass } from "@/components/hod-meet/bits";
import { saveHodSetup, type HodCustomField } from "@/lib/actions/hod-meet";

const TYPES = [
  { id: "text", label: "Text" },
  { id: "number", label: "Number" },
  { id: "date", label: "Date" },
  { id: "select", label: "Pick from a list" },
] as const;

/** Project stages and custom task fields (admins). */
export function SetupSettings({ stages, customFields, canEdit }: { stages: string[]; customFields: HodCustomField[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [st, setSt] = useState(stages.join("\n"));
  const [fields, setFields] = useState<(HodCustomField & { optText: string })[]>(customFields.map((f) => ({ ...f, optText: f.options.join(", ") })));
  const save = (input: Parameters<typeof saveHodSetup>[0]) =>
    start(async () => {
      const r = await saveHodSetup(input);
      if (!r.success) return showActionError(r.error);
      toast.success("Saved");
      router.refresh();
    });
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <Card title="Project stages">
        <p className="mb-2 text-[12.5px] text-subtle">Where a project is, kept apart from its group. One per line.</p>
        <textarea value={st} disabled={!canEdit} onChange={(e) => setSt(e.target.value)} rows={6} className="w-full rounded-md border border-border bg-surface px-3 py-2 text-[16px] sm:text-[13.5px]" />
        {canEdit && <button type="button" disabled={pending} onClick={() => save({ stages: st.split("\n") })} className="mt-2 inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9">Save stages</button>}
      </Card>
      <Card title="Custom task fields">
        <p className="mb-2 text-[12.5px] text-subtle">Extra fields on every task, such as Authority or File number. They show on the task page and in the Excel export.</p>
        <ul className="space-y-2">
          {fields.map((f, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <input value={f.label} disabled={!canEdit} maxLength={40} onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} placeholder="Field name" aria-label="Field name" className={`${fieldClass} min-w-0 flex-1`} />
              <select value={f.type} disabled={!canEdit} onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, type: e.target.value as HodCustomField["type"] } : x)))} aria-label="Field type" className="h-10 rounded-md border border-border bg-surface px-2 text-[13px] sm:h-9">
                {TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
              {canEdit && <button type="button" aria-label={`Remove ${f.label || "field"}`} onClick={() => setFields(fields.filter((_, j) => j !== i))} className="inline-flex h-9 w-9 items-center justify-center rounded text-muted hover:text-danger-text"><X className="h-4 w-4" /></button>}
              {f.type === "select" && <input value={f.optText} disabled={!canEdit} onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, optText: e.target.value } : x)))} placeholder="Choices, separated by commas" aria-label="Choices" className={`${fieldClass} basis-full`} />}
            </li>
          ))}
        </ul>
        {canEdit && (
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => setFields([...fields, { id: "", label: "", type: "text", options: [], optText: "" }])} className="inline-flex h-10 items-center rounded-md border border-border px-3 text-[13.5px] sm:h-9">Add field</button>
            <button type="button" disabled={pending} onClick={() => save({ customFields: fields.map((f) => ({ id: f.id, label: f.label, type: f.type, options: f.optText.split(",") })) })} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9">Save fields</button>
          </div>
        )}
      </Card>
    </div>
  );
}
