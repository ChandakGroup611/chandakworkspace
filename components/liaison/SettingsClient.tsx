"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Plus, X } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { saveLiaisonHolidayCalendar, saveLiaisonSettings } from "@/lib/actions/liaison";
import { WEEKDAYS, type HolidayEntry, type LiaisonSettings } from "@/lib/liaison/constants";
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

export function SettingsClient({ settings, canEdit, impact = [], projects = [] }: { settings: LiaisonSettings; canEdit: boolean; impact?: HolidayImpact; projects?: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();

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

        <HolidayCalendar settings={settings} canEdit={canEdit} projects={projects} />
        <div className="mt-4 rounded-lg border border-border bg-sunken/50 p-3 text-[13px]">
          <p className="text-subtle">
            Holidays and weekly off days are skipped when stages are planned or re-planned, and they are shaded on every timeline chart. Stages already planned keep their dates until the milestone is re-planned or the stage is extended.
          </p>
          {impact.length > 0 ? (
            <>
              <p className="mt-2.5 font-medium text-warning-text">Open stages that run over a holiday in their region ({impact.length})</p>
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

const ALL_REGIONS = "";

/**
 * Holidays with a name and where they apply (all regions or one region), the regions, and the
 * region of each project. A project's stages skip all-region holidays and its own region's.
 */
function HolidayCalendar({ settings, canEdit, projects }: { settings: LiaisonSettings; canEdit: boolean; projects: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [region, setRegion] = useState(ALL_REGIONS);
  const [newRegion, setNewRegion] = useState("");
  const [show, setShow] = useState<"upcoming" | "all">("upcoming");
  const today = new Date().toISOString().slice(0, 10);

  const save = (next: { holidays?: HolidayEntry[]; regions?: string[]; project_region?: Record<string, string> }, msg: string, after?: () => void) =>
    start(async () => {
      const res = await saveLiaisonHolidayCalendar({
        holidays: next.holidays ?? settings.holiday_list,
        regions: next.regions ?? settings.regions,
        project_region: next.project_region ?? settings.project_region,
      });
      if (!res.success) return void toast.error(res.error);
      toast.success(msg);
      after?.();
      router.refresh();
    });

  const list = settings.holiday_list.filter((h) => show === "all" || h.date >= today);
  const projectsIn = (r: string) => projects.filter((p) => settings.project_region[p.id] === r).length;

  return (
    <div className="mt-5 space-y-5">
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] font-medium text-foreground">Holidays ({settings.holiday_list.length})</p>
          <select aria-label="Which holidays" value={show} onChange={(e) => setShow(e.target.value as "upcoming" | "all")} className={`${fieldClass} sm:w-44`}>
            <option value="upcoming">Upcoming</option>
            <option value="all">All, past too</option>
          </select>
        </div>
        {list.length ? (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-[13px]">
              <thead className="bg-sunken text-left text-[12px] text-subtle">
                <tr>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Holiday</th>
                  <th className="px-3 py-2 font-medium">Applies to</th>
                  {canEdit && <th className="w-12 px-3 py-2"><span className="sr-only">Remove</span></th>}
                </tr>
              </thead>
              <tbody>
                {list.map((h) => (
                  <tr key={`${h.date}-${h.region || "all"}`} className="border-t border-border">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmtDate(h.date)}</td>
                    <td className="px-3 py-2">{h.name || <span className="text-muted">No name</span>}</td>
                    <td className="px-3 py-2">{h.region || "All regions"}</td>
                    {canEdit && (
                      <td className="px-1 py-1 text-right">
                        <button
                          type="button"
                          aria-label={`Remove ${fmtDate(h.date)}${h.name ? ` ${h.name}` : ""}`}
                          disabled={pending}
                          onClick={() => save({ holidays: settings.holiday_list.filter((x) => !(x.date === h.date && x.region === h.region)) }, "Holiday removed")}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-full text-muted hover:bg-surface-hover sm:h-8 sm:w-8"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-[13px] text-muted">{show === "upcoming" ? "No upcoming holidays." : "No holidays added."}</p>
        )}
        {canEdit && (
          <form
            className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_minmax(0,14rem)_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (!date) return;
              const r = region || null;
              if (settings.holiday_list.some((h) => h.date === date && h.region === r)) return void toast.info(`That date is already a holiday ${r ? `in ${r}` : "for all regions"}.`);
              save({ holidays: [...settings.holiday_list, { date, name: name.trim(), region: r }] }, "Holiday added", () => {
                setDate("");
                setName("");
              });
            }}
          >
            <Field label="Date">
              <input type="date" className={fieldClass} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Holiday name">
              <input className={fieldClass} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Gudi Padwa" />
            </Field>
            <Field label="Applies to">
              <select className={fieldClass} value={region} onChange={(e) => setRegion(e.target.value)}>
                <option value={ALL_REGIONS}>All regions</option>
                {settings.regions.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </Field>
            <AppButton type="submit" variant="secondary" disabled={!date || pending} leftIcon={<Plus className="h-4 w-4" />}>Add holiday</AppButton>
          </form>
        )}
      </div>

      <div>
        <p className="mb-1 text-[13px] font-medium text-foreground">Regions ({settings.regions.length})</p>
        <p className="mb-2 text-[12.5px] text-muted">Holidays differ from region to region. Add the regions you work in, then set each project&apos;s region below. A project follows all-region holidays plus its own region&apos;s.</p>
        {settings.regions.length ? (
          <ul className="flex flex-wrap gap-2">
            {settings.regions.map((r) => (
              <li key={r} className="inline-flex items-center gap-1 rounded-full border border-border bg-sunken py-1 pl-3 pr-1 text-[13px]">
                {r} <span className="text-muted">· {projectsIn(r)} project{projectsIn(r) === 1 ? "" : "s"}</span>
                {canEdit && (
                  <button
                    type="button"
                    aria-label={`Remove region ${r}`}
                    disabled={pending}
                    onClick={async () => {
                      const used = settings.holiday_list.filter((h) => h.region === r).length;
                      const ok = await confirmAction({
                        title: `Remove region ${r}?`,
                        description: `${used ? `Its ${used} holiday${used === 1 ? "" : "s"} will be removed. ` : ""}${projectsIn(r) ? `${projectsIn(r)} project${projectsIn(r) === 1 ? "" : "s"} will follow all-region holidays only.` : ""}`.trim() || "No holiday or project uses it.",
                        confirmLabel: "Remove region",
                        tone: "danger",
                      });
                      if (!ok) return;
                      save(
                        {
                          regions: settings.regions.filter((x) => x !== r),
                          holidays: settings.holiday_list.filter((h) => h.region !== r),
                          project_region: Object.fromEntries(Object.entries(settings.project_region).filter(([, x]) => x !== r)),
                        },
                        "Region removed"
                      );
                    }}
                    className="flex h-10 w-10 items-center justify-center rounded-full text-muted hover:bg-surface-hover sm:h-8 sm:w-8"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted">No regions yet. Every holiday applies to all projects.</p>
        )}
        {canEdit && (
          <form
            className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              const r = newRegion.trim();
              if (!r) return;
              if (settings.regions.some((x) => x.toLowerCase() === r.toLowerCase())) return void toast.info("That region is already there.");
              save({ regions: [...settings.regions, r] }, "Region added", () => setNewRegion(""));
            }}
          >
            <Field label="Add a region">
              <input className={fieldClass} value={newRegion} maxLength={60} onChange={(e) => setNewRegion(e.target.value)} placeholder="Maharashtra" />
            </Field>
            <AppButton type="submit" variant="secondary" disabled={!newRegion.trim() || pending} leftIcon={<Plus className="h-4 w-4" />}>Add region</AppButton>
          </form>
        )}
      </div>

      {settings.regions.length > 0 && projects.length > 0 && (
        <div>
          <p className="mb-2 text-[13px] font-medium text-foreground">Region of each project</p>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {projects.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                <span className="min-w-0 truncate text-[13.5px]">{p.name}</span>
                <select
                  aria-label={`Region of ${p.name}`}
                  className={`${fieldClass} w-44 shrink-0`}
                  disabled={!canEdit || pending}
                  value={settings.project_region[p.id] || ""}
                  onChange={(e) => {
                    const next = { ...settings.project_region };
                    if (e.target.value) next[p.id] = e.target.value;
                    else delete next[p.id];
                    save({ project_region: next }, `${p.name}: ${e.target.value || "all-region holidays only"}`);
                  }}
                >
                  <option value="">No region</option>
                  {settings.regions.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
