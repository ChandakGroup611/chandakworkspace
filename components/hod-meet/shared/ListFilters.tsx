"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";

/**
 * Filter bar for the Meet list pages. It's a plain GET form, so filters live in the URL
 * (shareable, back button works). Dropdowns apply as soon as they change.
 * Phones (1 Dec 2026, board 17): the search box and a Filters button; the same dropdowns open in a
 * sheet from the bottom and apply with "Show results". The Filters button shows how many are in use; Reset clears them.
 */

export interface FilterField {
  name: string;
  label: string;
  type: "select" | "date";
  value?: string;
  options?: { id: string; label: string }[];
  /** Label for the empty option ("Any"). Omit to have no empty option. */
  anyLabel?: string;
  /** The page's default when the link has no value (only for fields without an "Any" option; defaults to the first option) */
  defaultValue?: string;
}

export default function ListFilters({
  action,
  fields,
  search,
  searchPlaceholder = "Search",
  hidden = {},
  resultLabel,
  compact = false,
}: {
  action: string;
  fields: FilterField[];
  search?: string;
  searchPlaceholder?: string;
  hidden?: Record<string, string>;
  resultLabel?: string;
  /** Laptop too: search + a Filters button that opens the dropdowns in a panel, with a count of filters in use (Liaison round 2, 14 Dec 2026). */
  compact?: boolean;
}) {
  // a filter is "in use" when it differs from the page's default (the empty "Any" option, or the first option when there is none)
  const isInUse = (f: FilterField) => !!f.value && (f.anyLabel !== undefined || f.value !== (f.defaultValue ?? f.options?.[0]?.id));
  const active = fields.some(isInUse) || !!search;
  const router = useRouter();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);
  const navigateForm = (form: HTMLFormElement | null) => {
    if (!form) return;
    const fd = new FormData(form);
    const params = new URLSearchParams();
    fd.forEach((v, k) => {
      const s = String(v || "").trim();
      if (s) params.set(k, s);
    });
    const qs = params.toString();
    router.replace(qs ? `${action}?${qs}` : action, { scroll: false });
  };
  useEffect(() => {
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, []);
  // Direct live client-side search (no full page reload, keeps focus while typing)
  const onSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (sheetOpen) return;
    const form = e.currentTarget.form;
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      navigateForm(form);
    }, 250);
  };
  const submit = (e: React.ChangeEvent<HTMLSelectElement | HTMLInputElement>) => {
    if (sheetOpen) return;
    navigateForm(e.currentTarget.form);
  };
  const input = "h-9 rounded-md border border-border bg-surface px-2.5 text-[13.5px] text-foreground focus:border-primary focus:outline-none";
  const inUse = fields.filter(isInUse);
  return (
    <form
      action={action}
      method="get"
      onSubmit={(e) => {
        e.preventDefault();
        navigateForm(e.currentTarget);
        setSheetOpen(false);
      }}
      className={`theme-card-structural flex flex-wrap items-end ${compact ? "gap-2 p-2.5" : "gap-2.5 p-3"}`}
    >
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <label className="relative min-w-0 flex-[1_1_180px] sm:min-w-[200px] sm:flex-[1_1_220px]">
        <span className={compact ? "sr-only" : "mb-1 hidden text-[12px] font-medium text-muted sm:block"}>Search</span>
        <Search className={`pointer-events-none absolute left-2.5 h-4 w-4 text-muted ${compact ? "top-1/2 -translate-y-1/2" : "bottom-2.5"}`} aria-hidden />
        <input type="search" name="q" defaultValue={search} onChange={onSearchChange} placeholder={searchPlaceholder} aria-label="Search" className={`${input} h-10 w-full pl-8 sm:h-9`} />
      </label>
      {fields.length > 0 && (
        <button
          type="button"
          onClick={() => setSheetOpen((o) => (compact ? !o : true))}
          aria-expanded={sheetOpen}
          className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border px-3 text-[13.5px] font-semibold ${compact ? "sm:h-9" : ""} ${inUse.length ? "border-primary bg-primary/10 text-primary" : "border-border bg-surface text-foreground"} ${compact ? "sm:self-end" : "sm:hidden"}`}
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden />
          Filters{inUse.length ? ` · ${inUse.length}` : ""}
        </button>
      )}
      {inUse.length > 0 && (
        <div className={`-mx-1 flex basis-full flex-wrap items-center gap-1.5 px-1 pb-0.5 ${compact ? "" : "sm:hidden"}`}>
          <Link href={action + (hidden.tab ? `?tab=${hidden.tab}` : "")} className="inline-flex h-8 shrink-0 items-center rounded-full border border-border px-3 text-[12.5px] font-medium text-muted hover:text-foreground">
            Reset
          </Link>
          {compact && resultLabel && <span className="ml-auto text-[12.5px] text-muted">{resultLabel}</span>}
        </div>
      )}

      {/* Phones: the dropdowns sit in a sheet from the bottom (still inside this form). Wider: inline, as before. */}
      {sheetOpen && <div className="fixed inset-0 z-[60] bg-[var(--overlay,rgba(16,24,40,.4))] sm:hidden" onClick={() => setSheetOpen(false)} aria-hidden />}
      <div
        role={sheetOpen && isMobile ? "dialog" : undefined}
        aria-modal={sheetOpen && isMobile ? true : undefined}
        aria-label={sheetOpen ? "Filters" : undefined}
        className={`${sheetOpen ? `fixed inset-x-0 bottom-0 z-[61] flex max-h-[85dvh] flex-col gap-3 overflow-y-auto rounded-t-[22px] bg-elevated px-4 pb-[calc(16px+env(safe-area-inset-bottom))] pt-2 shadow-2xl${compact ? " sm:static sm:z-auto sm:max-h-none sm:basis-full sm:flex-row sm:flex-wrap sm:items-end sm:overflow-visible sm:rounded-lg sm:border sm:border-border sm:bg-sunken/40 sm:p-3 sm:shadow-none" : ""}` : "hidden"} ${compact ? "" : "sm:contents"}`}
        style={sheetOpen ? { animation: "app-sheet-up 280ms cubic-bezier(0.2, 0.8, 0.2, 1)" } : undefined}
      >
        {sheetOpen && (
          <div className="sm:hidden">
            <div className="mx-auto mb-2 h-[5px] w-10 rounded-full bg-border" aria-hidden />
            <div className="flex items-center justify-between">
              <strong className="text-[18px] text-heading">Filters</strong>
              <button type="button" onClick={() => setSheetOpen(false)} className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted" aria-label="Close filters">
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 sm:contents">
          {fields.map((f) => (
            <label key={f.name} className="min-w-0 sm:min-w-[140px] sm:flex-[0_1_200px]">
              <span className="mb-1 block text-[12px] font-medium text-muted">{f.label}</span>
              {f.type === "select" ? (
                <select name={f.name} defaultValue={f.value || ""} onChange={submit} className={`${input} h-10 w-full sm:h-9`}>
                  {f.anyLabel !== undefined && <option value="">{f.anyLabel}</option>}
                  {(f.options || []).map((o) => (
                    <option key={o.id} value={o.id}>{o.label}</option>
                  ))}
                </select>
              ) : (
                <input type="date" name={f.name} defaultValue={f.value || ""} onChange={submit} className={`${input} h-10 w-full sm:h-9`} />
              )}
            </label>
          ))}
        </div>
        {sheetOpen && (
          <div className="flex gap-2 pt-1 sm:hidden">
            {active && (
              <Link href={action + (hidden.tab ? `?tab=${hidden.tab}` : "")} className="inline-flex h-11 items-center justify-center rounded-md border border-border px-4 text-[14px] font-semibold text-foreground">
                Reset
              </Link>
            )}
            <button type="submit" className="h-11 flex-1 rounded-md bg-primary text-[14px] font-semibold text-primary-foreground">Show results</button>
          </div>
        )}
      </div>

      <div className={`hidden items-center gap-2 ${compact && !sheetOpen && (!active || inUse.length > 0) ? "" : "sm:flex"}`}>
        {(!compact || sheetOpen) && <button type="submit" className="h-9 rounded-md border border-border bg-surface px-3 text-[13.5px] font-semibold text-foreground hover:bg-surface-hover">Apply</button>}
        {active && (!compact || inUse.length === 0) && (
          <Link href={action + (hidden.tab ? `?tab=${hidden.tab}` : "")} className="inline-flex h-9 items-center gap-1 px-2 text-[13px] font-medium text-muted hover:text-danger">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reset
          </Link>
        )}
      </div>
      {resultLabel && (!compact || inUse.length === 0) && <p className={compact ? "text-[12.5px] text-muted sm:ml-auto sm:self-center" : "basis-full text-[12.5px] text-muted"}>{resultLabel}</p>}
    </form>
  );
}
