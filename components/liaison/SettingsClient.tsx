"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Plus, X } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { saveLiaisonSettings } from "@/lib/actions/liaison";
import { WEEKDAYS, type LiaisonSettings } from "@/lib/liaison/constants";
import { Card, Field, fieldClass, fmtDate, fmtDateTime } from "./bits";

function YesNo({ value, onChange, disabled, label }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex shrink-0 self-start overflow-hidden rounded-md border border-border sm:self-center">
      {[true, false].map((v) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={value === v}
          disabled={disabled}
          onClick={() => onChange(v)}
          className={`min-h-[44px] px-5 text-[13.5px] font-medium sm:min-h-[36px] ${value === v ? "bg-primary text-primary-foreground" : "bg-surface text-subtle hover:bg-surface-hover"} disabled:cursor-not-allowed`}
        >
          {v ? "Yes" : "No"}
        </button>
      ))}
    </div>
  );
}

export type HolidayImpact = { date: string; case_id: string; case_no: string; seq: number; name: string }[];

export function SettingsClient({ settings, canEdit, impact = [] }: { settings: LiaisonSettings; canEdit: boolean; impact?: HolidayImpact }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [newHoliday, setNewHoliday] = useState("");

  const save = (patch: Parameters<typeof saveLiaisonSettings>[0], msg: string) =>
    start(async () => {
      const res = await saveLiaisonSettings(patch);
      if (!res.success) return void toast.error(res.error);
      toast.success(msg);
      router.refresh();
    });

  async function setApproval(v: boolean) {
    if (v === settings.approval_mandatory) return;
    const ok = await confirmAction(
      v
        ? { title: "Make approval mandatory?", description: "Every task and every milestone stage will need approval before it can be marked done. Open tasks without a reviewer will need one before they can be approved.", confirmLabel: "Make mandatory" }
        : { title: "Make approval optional?", description: "Only tasks and stages marked “needs approval” will need it. Approvals already given stay.", confirmLabel: "Make optional" },
    );
    if (ok) save({ approval_mandatory: v }, v ? "Approval is now mandatory" : "Approval is now optional");
  }

  const toggleDay = (d: number) => {
    const next = settings.weekly_off.includes(d) ? settings.weekly_off.filter((x) => x !== d) : [...settings.weekly_off, d];
    save({ weekly_off: next }, "Weekly off days saved");
  };

  return (
    <div className="space-y-4">
      <Card title="Approval">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[14px] font-medium text-foreground">Approval mandatory</p>
            <p className="mt-0.5 text-[13px] text-muted">
              {settings.approval_mandatory
                ? "Yes: every task and every milestone stage needs approval before it is done. A task must have a reviewer, and the owner cannot approve their own task."
                : "No: only tasks and stages marked “needs approval” go through approval."}
            </p>
          </div>
          <YesNo label="Approval mandatory" value={settings.approval_mandatory} onChange={setApproval} disabled={!canEdit || pending} />
        </div>
      </Card>

      <Card title="Alerts">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[14px] font-medium text-foreground">Send alerts by email too</p>
            <p className="mt-0.5 text-[13px] text-muted">In-app alerts always go out. With Yes, assignments, approvals and reminders also go by email.</p>
          </div>
          <YesNo label="Send alerts by email" value={settings.email_alerts} onChange={(v) => v !== settings.email_alerts && save({ email_alerts: v }, v ? "Email alerts on" : "Email alerts off")} disabled={!canEdit || pending} />
        </div>
      </Card>

      <Card title="Working days">
        <p className="mb-3 text-[13px] text-muted">Used to plan stage dates when a milestone is created or re-planned. A stage never starts or ends on an off day or holiday.</p>
        <p className="mb-2 text-[13px] font-medium text-foreground">Weekly off</p>
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((d, i) => {
            const on = settings.weekly_off.includes(i);
            return (
              <button
                key={d}
                type="button"
                aria-pressed={on}
                disabled={!canEdit || pending}
                onClick={() => toggleDay(i)}
                className={`min-h-[44px] rounded-full border px-4 text-[13px] sm:min-h-[36px] ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-subtle hover:bg-surface-hover"} disabled:cursor-not-allowed`}
              >
                {d}
              </button>
            );
          })}
        </div>

        <p className="mb-2 mt-5 text-[13px] font-medium text-foreground">Holidays ({settings.holidays.length})</p>
        {settings.holidays.length ? (
          <ul className="flex flex-wrap gap-2">
            {settings.holidays.map((h) => (
              <li key={h} className="inline-flex items-center gap-1 rounded-full border border-border bg-sunken py-1 pl-3 pr-1 text-[13px]">
                {fmtDate(h)}
                {canEdit && (
                  <button type="button" aria-label={`Remove ${fmtDate(h)}`} disabled={pending} onClick={() => save({ holidays: settings.holidays.filter((x) => x !== h) }, "Holiday removed")} className="flex h-10 w-10 items-center justify-center rounded-full text-muted hover:bg-surface-hover sm:h-8 sm:w-8">
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted">No holidays added.</p>
        )}
        {canEdit && (
          <form
            className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newHoliday) return;
              if (settings.holidays.includes(newHoliday)) return void toast.info("That date is already a holiday.");
              save({ holidays: [...settings.holidays, newHoliday] }, "Holiday added");
              setNewHoliday("");
            }}
          >
            <Field label="Add a holiday">
              <input type="date" className={fieldClass} value={newHoliday} onChange={(e) => setNewHoliday(e.target.value)} />
            </Field>
            <AppButton type="submit" variant="secondary" disabled={!newHoliday || pending} leftIcon={<Plus className="h-4 w-4" />}>Add</AppButton>
          </form>
        )}
        <div className="mt-4 rounded-lg border border-border bg-sunken/50 p-3 text-[13px]">
          <p className="text-subtle">
            Holidays and weekly off days are skipped when stages are planned or re-planned, and they are shaded on every timeline chart. Stages already planned keep their dates until the milestone is re-planned or the stage is extended.
          </p>
          {impact.length > 0 ? (
            <>
              <p className="mt-2.5 font-medium text-warning-text">Open stages that run over a holiday ({impact.length})</p>
              <ul className="mt-1.5 space-y-1">
                {impact.map((x) => (
                  <li key={`${x.date}-${x.case_id}-${x.seq}`} className="flex flex-wrap items-baseline gap-x-2">
                    <span className="tabular-nums text-muted">{fmtDate(x.date)}</span>
                    <Link href={`/liaison/cases/${x.case_id}`} className="text-primary hover:underline">
                      {x.case_no} · Stage {x.seq}: {x.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-2 text-muted">No open stage runs over an upcoming holiday.</p>
          )}
        </div>
      </Card>

      <p className="text-[12.5px] text-muted">
        {settings.updated_at ? `Last changed ${fmtDateTime(settings.updated_at)}${settings.updated_by_name ? ` by ${settings.updated_by_name}` : ""}.` : "Not changed yet."}
        {!canEdit && " Only a Liaison admin can change these."}
      </p>
    </div>
  );
}
