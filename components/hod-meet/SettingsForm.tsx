"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { Field, fieldClass } from "@/components/hod-meet/bits";
import { saveHodSettings } from "@/lib/actions/hod-meet";
import type { HodSettings } from "@/lib/hod-meet/constants";

export function SettingsForm({ initial, canEdit }: { initial: HodSettings; canEdit: boolean }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [pending, start] = useTransition();
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await saveHodSettings(v);
      if (!r.success) return showActionError(r.error);
      toast.success("Settings saved");
      router.refresh();
    });
  };
  return (
    <form onSubmit={save} className="space-y-4">
      <section className="rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
        <h2 className="mb-3 text-[15px] font-semibold text-heading">Reminders</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <label className="flex min-h-10 items-center gap-2 text-[13.5px]">
            <input type="checkbox" disabled={!canEdit} checked={v.reminders_on} onChange={(e) => setV({ ...v, reminders_on: e.target.checked })} />
            Send a daily reminder at 9 am to each owner
          </label>
          <label className="flex min-h-10 items-center gap-2 text-[13.5px]">
            <input type="checkbox" disabled={!canEdit} checked={v.email_alerts} onChange={(e) => setV({ ...v, email_alerts: e.target.checked })} />
            <span>
              Send alerts by email too
              <span className="block text-[12px] text-muted">Covers every alert type below, digests and scheduled exports. While off, people get in-app alerts only.</span>
            </span>
          </label>
          <Field label="Remind this many days before the due date">
            <input type="number" inputMode="numeric" min={0} max={30} disabled={!canEdit} value={v.remind_days_before} onChange={(e) => setV({ ...v, remind_days_before: Number(e.target.value) })} className={fieldClass} />
          </Field>
          <Field label="Tell the project owner when a task is this many days overdue">
            <input type="number" inputMode="numeric" min={1} max={60} disabled={!canEdit} value={v.escalate_after_days} onChange={(e) => setV({ ...v, escalate_after_days: Number(e.target.value) })} className={fieldClass} />
          </Field>
        </div>
      </section>
      {canEdit && (
        <div className="flex justify-end">
          <button type="submit" disabled={pending} className="inline-flex h-10 items-center rounded-md bg-primary px-5 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60 sm:h-9">Save</button>
        </div>
      )}
    </form>
  );
}
