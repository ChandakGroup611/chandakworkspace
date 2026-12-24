"use client";

import React, { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { MultiPick, joinIds, splitIds } from "@/components/ui/MultiPick";

/**
 * Filter bar for Liaison and Meet list pages.
 * - Zero full-page reloads: every change updates the URL with Next.js soft navigation (router.replace).
 * - Zero "Apply" button: dropdowns, dates, multi-selects, and debounced search apply immediately on selection.
 * - Phones: search box + Filters button opening a bottom sheet that also applies immediately on selection.
 */

export interface FilterField {
  name: string;
  label: string;
  /** "multi": tick several options; sent as one comma list (project=a,b) */
  type: "select" | "date" | "multi";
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
  noSearch = false,
}: {
  action: string;
  fields: FilterField[];
  search?: string;
  searchPlaceholder?: string;
  hidden?: Record<string, string>;
  resultLabel?: string;
  /** Laptop too: search + a Filters button that opens the dropdowns in a panel, with chips for filters in use. */
  compact?: boolean;
  /** Leave out the search box (a dashboard filters by dropdowns only). */
  noSearch?: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [searchText, setSearchText] = useState(search || "");
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSearchText(search || "");
  }, [search]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  // Build URL preserving all hidden fields + current search + current field values, applying any overrides.
  const buildUrl = (overrides: Record<string, string | undefined>, overrideSearch?: string) => {
    const p = new URLSearchParams();
    Object.entries(hidden).forEach(([k, v]) => {
      if (v) p.set(k, v);
    });
    const qVal = (overrideSearch !== undefined ? overrideSearch : searchText).trim();
    if (!noSearch && qVal) p.set("q", qVal);
    fields.forEach((f) => {
      const val = Object.prototype.hasOwnProperty.call(overrides, f.name) ? overrides[f.name] : f.value;
      if (val) p.set(f.name, val);
    });
    const qs = p.toString();
    return qs ? `${action}?${qs}` : action;
  };

  const navigate = (url: string) => {
    startTransition(() => {
      router.replace(url, { scroll: false });
    });
  };

  const updateField = (name: string, val: string) => {
    navigate(buildUrl({ [name]: val || undefined }));
  };

  const resetAll = () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setSearchText("");
    const p = new URLSearchParams();
    Object.entries(hidden).forEach(([k, v]) => {
      if (v) p.set(k, v);
    });
    const qs = p.toString();
    navigate(qs ? `${action}?${qs}` : action);
  };

  const handleSearchChange = (val: string) => {
    setSearchText(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      navigate(buildUrl({}, val));
    }, 300);
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (debounceRef.current) clearTimeout(debounceRef.current);
    navigate(buildUrl({}, searchText));
  };

  // a filter is "in use" when it differs from the page's default (the empty "Any" option, or the first option when there is none)
  const isInUse = (f: FilterField) => !!f.value && (f.anyLabel !== undefined || f.value !== (f.defaultValue ?? f.options?.[0]?.id));
  const active = fields.some(isInUse) || !!search;
  const input = "h-9 rounded-md border border-border bg-surface px-2.5 text-[13.5px] text-foreground focus:border-primary focus:outline-none";
  const inUse = fields.filter(isInUse);

  return (
    <form
      onSubmit={handleSubmit}
      aria-busy={isPending || undefined}
      className={`theme-card-structural flex flex-wrap items-end transition-opacity ${isPending ? "opacity-80" : ""} ${compact ? "gap-2 p-2.5" : "gap-2.5 p-3"}`}
    >
      {!noSearch && (
        <label className="relative min-w-0 flex-[1_1_180px] sm:min-w-[200px] sm:flex-[1_1_220px]">
          <span className={compact ? "sr-only" : "mb-1 hidden text-[12px] font-medium text-muted sm:block"}>Search</span>
          <Search className={`pointer-events-none absolute left-2.5 h-4 w-4 text-muted ${compact ? "top-1/2 -translate-y-1/2" : "bottom-2.5"}`} aria-hidden />
          <input
            type="search"
            name="q"
            value={searchText}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label="Search"
            className={`${input} h-10 w-full pl-8 sm:h-9`}
          />
        </label>
      )}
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
          {inUse.map((f) => (
            <button
              key={f.name}
              type="button"
              onClick={() => updateField(f.name, "")}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-foreground px-3 text-[12.5px] font-medium text-background cursor-pointer"
              aria-label={`Remove filter ${f.label}`}
            >
              {f.type === "multi"
                ? splitIds(f.value).length === 1
                  ? (f.options || []).find((o) => o.id === f.value)?.label || f.value
                  : `${f.label}: ${splitIds(f.value).length}`
                : f.type === "select"
                  ? (f.options || []).find((o) => o.id === f.value)?.label || f.value
                  : `${f.label}: ${f.value}`}
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          ))}
          <button
            type="button"
            onClick={resetAll}
            className="inline-flex h-8 shrink-0 items-center rounded-full border border-border px-3 text-[12.5px] font-medium text-muted hover:text-foreground cursor-pointer"
          >
            Reset
          </button>
          {compact && resultLabel && <span className="ml-auto text-[12.5px] text-muted">{resultLabel}</span>}
        </div>
      )}

      {/* Phones: the dropdowns sit in a sheet from the bottom (still inside this bar). Wider: inline. */}
      {sheetOpen && <div className="fixed inset-0 z-[60] bg-[var(--overlay,rgba(16,24,40,.4))] sm:hidden" onClick={() => setSheetOpen(false)} aria-hidden />}
      <div
        role={sheetOpen ? "dialog" : undefined}
        aria-modal={sheetOpen ? true : undefined}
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
              {f.type === "multi" ? (
                <MultiPick
                  ariaLabel={f.label}
                  allLabel={f.anyLabel || "Any"}
                  noun={f.label.toLowerCase()}
                  options={f.options || []}
                  value={splitIds(f.value)}
                  onChange={(vals) => updateField(f.name, joinIds(vals))}
                />
              ) : f.type === "select" ? (
                <select
                  name={f.name}
                  value={f.value || ""}
                  onChange={(e) => updateField(f.name, e.target.value)}
                  className={`${input} h-10 w-full sm:h-9`}
                >
                  {f.anyLabel !== undefined && <option value="">{f.anyLabel}</option>}
                  {(f.options || []).map((o) => (
                    <option key={o.id} value={o.id}>{o.label}</option>
                  ))}
                </select>
              ) : (
                <input
                  type="date"
                  name={f.name}
                  value={f.value || ""}
                  onChange={(e) => updateField(f.name, e.target.value)}
                  className={`${input} h-10 w-full sm:h-9`}
                />
              )}
            </label>
          ))}
        </div>
        {sheetOpen && (
          <div className="flex gap-2 pt-1 sm:hidden">
            {active && (
              <button
                type="button"
                onClick={resetAll}
                className="inline-flex h-11 items-center justify-center rounded-md border border-border px-4 text-[14px] font-semibold text-foreground"
              >
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={() => setSheetOpen(false)}
              className="h-11 flex-1 rounded-md bg-primary text-[14px] font-semibold text-primary-foreground"
            >
              Done
            </button>
          </div>
        )}
      </div>

      {active && (!compact || inUse.length === 0) && (
        <div className="hidden items-center gap-2 sm:flex">
          <button
            type="button"
            onClick={resetAll}
            className="inline-flex h-9 items-center gap-1 px-2 text-[13px] font-medium text-muted hover:text-danger cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reset
          </button>
        </div>
      )}
      {resultLabel && (!compact || inUse.length === 0) && <p className={compact ? "text-[12.5px] text-muted sm:ml-auto sm:self-center" : "basis-full text-[12.5px] text-muted"}>{resultLabel}</p>}
    </form>
  );
}
