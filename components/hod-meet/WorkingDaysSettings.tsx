"use client";

import React, { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "react-toastify";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { fieldClass, fmtDate } from "@/components/hod-meet/bits";
import { addHodHolidays, removeHodHoliday, saveHodWorkingDays, type HodCalendarSettings } from "@/lib/actions/hod-meet";
import { HOLIDAY_SUGGESTIONS } from "@/lib/hod-meet/workdays";
import { todayIST } from "@/lib/utils/date-utils";

const NTH = ["1st", "2nd", "3rd", "4th", "5th"];

/** Weekly offs (with an effective-from date) and each company's own holiday list. */
export function WorkingDaysSettings({ data }: { data: HodCalendarSettings }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const current = data.patterns[data.patterns.length - 1];
  const [pat, setPat] = useState({ from: todayIST(), sunday: current.sunday, saturdays: current.saturdays });
  const [company, setCompany] = useState(data.companies[0]?.id || "");
  const [year, setYear] = useState(String(Number(todayIST().slice(0, 4)) + (todayIST().slice(5, 7) === "12" ? 1 : 0)));
  const [pick, setPick] = useState<string[]>([]);
  const [one, setOne] = useState({ date: "", name: "" });
  const mine = useMemo(() => data.holidays.filter((h) => h.company_id === company), [data.holidays, company]);
  const have = new Set(mine.map((h) => h.holiday_date));
  const suggestions = (HOLIDAY_SUGGESTIONS[year] || []).filter((s) => !have.has(s.date));
  const run = (fn: () => Promise<{ success: boolean; error?: string }>, msg: string, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.success) return showActionError(r.error || "Couldn't save.");
      toast.success(msg);
      after?.();
      router.refresh();
    });

  if (!data.ready)
    return (
      <section className="mt-4 rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
        <h2 className="text-[15px] font-semibold text-heading">Working days and holidays</h2>
        <p className="mt-1 text-[13.5px] text-muted">Not set up in the database yet. Until then, late and remaining days count calendar days.</p>
      </section>
    );

  return (
    <section className="mt-4 space-y-4 rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
      <div>
        <h2 className="text-[15px] font-semibold text-heading">Working days</h2>
        <p className="mt-1 text-[13px] text-muted">Late days, days left and reminders count working days. Hover a due badge to see calendar days.</p>
        <label className="mt-2 flex min-h-10 items-center gap-2 text-[13.5px]">
          <input type="checkbox" disabled={!data.canEdit || pending} checked={data.on} onChange={(e) => run(() => saveHodWorkingDays({ on: e.target.checked }), e.target.checked ? "Working days on" : "Back to calendar days")} />
          Count working days
        </label>
        <ul className="mt-2 space-y-1 text-[13px] text-subtle">
          {data.patterns.map((p) => (
            <li key={p.from}>From {fmtDate(p.from)}: {[p.sunday ? "Sundays" : null, p.saturdays.length ? `${p.saturdays.map((n) => NTH[n - 1]).join(" and ")} Saturdays` : null].filter(Boolean).join(", ") || "no weekly off"} off</li>
          ))}
        </ul>
        {data.canEdit && (
          <div className="mt-3 flex flex-wrap items-end gap-3 rounded-lg border border-border p-3">
            <label className="flex flex-col gap-1 text-[12px] text-muted">
              New pattern from
              <input type="date" value={pat.from} onChange={(e) => setPat({ ...pat, from: e.target.value })} className={fieldClass} />
            </label>
            <label className="flex min-h-10 items-center gap-2 text-[13.5px]">
              <input type="checkbox" checked={pat.sunday} onChange={(e) => setPat({ ...pat, sunday: e.target.checked })} /> Sundays off
            </label>
            <fieldset className="flex flex-wrap items-center gap-3 text-[13.5px]">
              <legend className="sr-only">Saturdays off</legend>
              <span className="text-[12px] text-muted">Saturdays off:</span>
              {NTH.map((n, i) => (
                <label key={n} className="flex min-h-10 items-center gap-1.5">
                  <input type="checkbox" checked={pat.saturdays.includes(i + 1)} onChange={(e) => setPat({ ...pat, saturdays: e.target.checked ? [...pat.saturdays, i + 1] : pat.saturdays.filter((x) => x !== i + 1) })} /> {n}
                </label>
              ))}
            </fieldset>
            <button type="button" disabled={pending} onClick={() => run(() => saveHodWorkingDays({ pattern: pat }), "Weekly offs saved")} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground sm:h-9">Save weekly offs</button>
          </div>
        )}
      </div>

      <div className="border-t border-border pt-4">
        <h2 className="text-[15px] font-semibold text-heading">Holidays</h2>
        <p className="mt-1 text-[13px] text-muted">Each company keeps its own list. A project uses the holidays of the company set on it.</p>
        <label className="mt-2 flex max-w-xs flex-col gap-1 text-[12px] text-muted">
          Company
          <select value={company} onChange={(e) => setCompany(e.target.value)} className={fieldClass}>
            {data.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        {mine.length === 0 ? (
          <p className="mt-3 text-[13px] text-muted">No holidays yet for this company.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
            {mine.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-[13.5px]">
                <span><span className="tabular-nums">{fmtDate(h.holiday_date)}</span> · {h.name}</span>
                {data.canEdit && (
                  <button
                    type="button"
                    aria-label={`Remove ${h.name}`}
                    onClick={async () => {
                      if (await confirmAction({ title: `Remove ${h.name}?`, description: "Day counts will treat it as a working day again.", confirmLabel: "Remove", tone: "danger" })) run(() => removeHodHoliday(h.id), "Holiday removed");
                    }}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-danger-soft hover:text-danger-text"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {data.canEdit && company && (
          <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[13.5px] font-semibold">Standard Indian festivals</h3>
                <select value={year} onChange={(e) => { setYear(e.target.value); setPick([]); }} aria-label="Year" className={`${fieldClass} w-auto`}>
                  {Object.keys(HOLIDAY_SUGGESTIONS).map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
              {suggestions.length === 0 ? (
                <p className="text-[13px] text-muted">All suggestions for {year} are already on the list.</p>
              ) : (
                <>
                  <label className="flex items-center gap-2 text-[12.5px]"><input type="checkbox" checked={pick.length === suggestions.length} onChange={(e) => setPick(e.target.checked ? suggestions.map((s) => s.date) : [])} /> Select all</label>
                  <ul className="max-h-64 space-y-0.5 overflow-y-auto">
                    {suggestions.map((s) => (
                      <li key={s.date}>
                        <label className="flex min-h-[34px] items-center gap-2 text-[13.5px]">
                          <input type="checkbox" checked={pick.includes(s.date)} onChange={(e) => setPick((p) => (e.target.checked ? [...p, s.date] : p.filter((x) => x !== s.date)))} />
                          <span className="tabular-nums">{fmtDate(s.date)}</span> {s.name}
                        </label>
                      </li>
                    ))}
                  </ul>
                  <p className="text-[12px] text-muted">Festival dates change every year. Check them against your official holiday circular.</p>
                  <button type="button" disabled={pending || !pick.length} onClick={() => run(() => addHodHolidays(company, suggestions.filter((s) => pick.includes(s.date))), `${pick.length} holiday${pick.length === 1 ? "" : "s"} added`, () => setPick([]))} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9">Add selected</button>
                </>
              )}
            </div>
            <div className="space-y-2 rounded-lg border border-border p-3">
              <h3 className="text-[13.5px] font-semibold">Add a company holiday</h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[170px_minmax(0,1fr)]">
                <input type="date" value={one.date} onChange={(e) => setOne({ ...one, date: e.target.value })} aria-label="Holiday date" className={fieldClass} />
                <input value={one.name} onChange={(e) => setOne({ ...one, name: e.target.value })} placeholder="Name, for example Foundation day" aria-label="Holiday name" className={fieldClass} />
              </div>
              <button type="button" disabled={pending || !one.date || !one.name.trim()} onClick={() => run(() => addHodHolidays(company, [one]), "Holiday added", () => setOne({ date: "", name: "" }))} className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-4 text-[14px] font-semibold disabled:opacity-50 sm:h-9">Add holiday</button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
