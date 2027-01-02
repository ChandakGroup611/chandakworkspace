"use client";

import React, { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ChevronDown, ChevronRight, Copy, MoreHorizontal, Pencil, Plus, RefreshCw, Search, Star, Trash2, Users, UserCheck } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { deleteHodView, setHodDefaultView, setHodViewFavourite } from "@/lib/actions/hod-meet";
import { hodViewHref, type HodViewChoice } from "@/lib/hod-meet/views";

/**
 * Zoho-style view picker (owner, 28 Dec 2026): the open view's name with a star and refresh;
 * the list has search, favourite views, predefined views, my views and shared views, and each
 * view has a menu to edit, copy its link, add to favourites or make it the default view.
 */
export function ViewPicker({
  choices,
  activeKey,
  activeLabel,
  favourites,
  myDefault,
  allDefault,
  prefsReady,
  canManage,
  createHref,
}: {
  choices: HodViewChoice[];
  activeKey: string | null;
  activeLabel: string;
  favourites: string[];
  myDefault: string | null;
  allDefault: string | null;
  prefsReady: boolean;
  canManage: boolean;
  createHref: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [q, setQ] = useState("");
  const [shut, setShut] = useState<Record<string, boolean>>({});
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) {
        setOpen(false);
        setMenuFor(null);
      }
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (setOpen(false), setMenuFor(null));
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const fav = new Set(favourites);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? choices.filter((c) => c.label.toLowerCase().includes(s)) : choices;
  }, [choices, q]);
  const sections: { id: string; title: string; rows: HodViewChoice[] }[] = [
    { id: "fav", title: "Favourite views", rows: favourites.map((k) => shown.find((c) => c.key === k)).filter(Boolean) as HodViewChoice[] },
    { id: "pre", title: "Predefined views", rows: shown.filter((c) => c.kind === "predefined") },
    { id: "mine", title: "My views", rows: shown.filter((c) => c.kind === "mine") },
    { id: "shared", title: "Shared views", rows: shown.filter((c) => c.kind === "shared") },
  ].filter((s) => s.rows.length > 0);

  const act = (fn: () => Promise<{ success: boolean; error?: string }>, msg: string) =>
    start(async () => {
      const r = await fn();
      if (!r.success) return showActionError(r.error || "That didn't work.");
      toast.success(msg);
      setMenuFor(null);
      router.refresh();
    });
  const isFav = activeKey ? fav.has(activeKey) : false;
  const item = "flex min-h-9 w-full items-center gap-2 rounded px-2.5 text-left text-[13px] hover:bg-surface-hover disabled:opacity-50";

  return (
    <div ref={box} className="relative flex items-center gap-1">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="inline-flex h-10 max-w-[320px] items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[14px] font-semibold text-primary hover:bg-surface-hover sm:h-9"
      >
        <span className="truncate">{activeLabel}</span> <ChevronDown className="h-4 w-4 shrink-0" />
      </button>
      {activeKey && prefsReady && (
        <button
          type="button"
          aria-label={isFav ? "Remove this view from favourites" : "Add this view to favourites"}
          aria-pressed={isFav}
          title={isFav ? "Remove from favourites" : "Add to favourites"}
          disabled={pending}
          onClick={() => act(() => setHodViewFavourite(activeKey, !isFav), isFav ? "Removed from favourites" : "Added to favourites")}
          className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-warning-text"
        >
          <Star className={`h-4 w-4 ${isFav ? "fill-current text-warning-text" : ""}`} />
        </button>
      )}
      <button type="button" aria-label="Refresh the list" title="Refresh" onClick={() => router.refresh()} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-foreground">
        <RefreshCw className="h-4 w-4" />
      </button>

      {open && (
        <div className="absolute left-0 top-11 z-40 flex max-h-[75vh] w-[min(340px,calc(100vw-2rem))] flex-col rounded-lg border border-border bg-surface shadow-lg">
          <div className="border-b border-border p-2">
            <label className="flex h-9 items-center gap-2 rounded-md border border-border-strong px-2.5 focus-within:border-primary">
              <Search className="h-4 w-4 text-muted" aria-hidden />
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search views" aria-label="Search views" className="h-full w-full bg-transparent text-[13.5px] outline-none" />
            </label>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-1.5" role="listbox" aria-label="Task views" onScroll={() => setMenuFor(null)}>
            {sections.length === 0 && <p className="px-2.5 py-3 text-[13px] text-muted">No view matches.</p>}
            {sections.map((sec) => (
              <div key={sec.id} className="mb-1 border-b border-border pb-1 last:border-b-0">
                <button type="button" onClick={() => setShut({ ...shut, [sec.id]: !shut[sec.id] })} aria-expanded={!shut[sec.id]} className="flex min-h-8 w-full items-center gap-1.5 px-1.5 text-[13px] font-semibold text-heading">
                  {shut[sec.id] ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />} {sec.title}
                </button>
                {!shut[sec.id] &&
                  sec.rows.map((c) => {
                    const on = c.key === activeKey;
                    const rowId = `${sec.id}:${c.key}`;
                    const def = myDefault === c.key ? "Your default" : !myDefault && allDefault === c.key ? "Default" : allDefault === c.key ? "Everyone's default" : null;
                    return (
                      <div key={rowId} className={`group relative flex items-center rounded ${on ? "bg-accent-soft" : "hover:bg-surface-hover"}`}>
                        <Link
                          href={hodViewHref(c)}
                          role="option"
                          aria-selected={on}
                          onClick={() => setOpen(false)}
                          className={`flex min-h-9 min-w-0 flex-1 items-center gap-2 px-2.5 text-[13.5px] ${on ? "font-semibold text-accent-soft-text" : "text-foreground"}`}
                        >
                          {fav.has(c.key) && <Star className="h-3.5 w-3.5 shrink-0 fill-current text-warning-text" aria-label="Favourite" />}
                          <span className="truncate">{c.label}</span>
                          {c.kind === "shared" && c.owner_name && <span className="shrink-0 text-[11.5px] text-muted">by {c.owner_name.split(" ")[0]}</span>}
                          {def && <span className="ml-auto shrink-0 rounded bg-surface-hover px-1.5 text-[11px] text-subtle">{def}</span>}
                        </Link>
                        <button
                          type="button"
                          aria-label={`More for the view ${c.label}`}
                          aria-expanded={menuFor === rowId}
                          onClick={(e) => {
                            if (menuFor === rowId) {
                              setMenuFor(null);
                              return;
                            }
                            const r = e.currentTarget.getBoundingClientRect();
                            const menuW = 256;
                            const menuH = 220;
                            const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, r.right - menuW));
                            const top = r.bottom + menuH > window.innerHeight - 8 ? Math.max(8, r.top - menuH - 4) : r.bottom + 4;
                            setMenuPos({ top, left });
                            setMenuFor(rowId);
                          }}
                          className="mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-muted opacity-100 hover:bg-surface hover:text-primary sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>
                        {menuFor === rowId && (
                          <div
                            style={menuPos ? { top: menuPos.top, left: menuPos.left } : undefined}
                            className="fixed z-[var(--z-popover,70)] w-64 rounded-lg border border-border bg-surface p-1 shadow-lg"
                          >
                            {c.canChange && c.id && (
                              <Link href={`/leadership-action-meeting/tasks/views/${c.id}`} className={item}>
                                <Pencil className="h-4 w-4 text-muted" /> Edit
                              </Link>
                            )}
                            <button
                              type="button"
                              className={item}
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(`${window.location.origin}${hodViewHref(c)}`);
                                  toast.success("Link copied");
                                } catch {
                                  toast.error("Couldn't copy the link.");
                                }
                                setMenuFor(null);
                              }}
                            >
                              <Copy className="h-4 w-4 text-muted" /> Copy link
                            </button>
                            {prefsReady && (
                              <>
                                <button type="button" disabled={pending} className={item} onClick={() => act(() => setHodViewFavourite(c.key, !fav.has(c.key)), fav.has(c.key) ? "Removed from favourites" : "Added to favourites")}>
                                  <Star className="h-4 w-4 text-muted" /> {fav.has(c.key) ? "Remove from favourites" : "Add to favourites"}
                                </button>
                                <div className="my-1 border-t border-border" />
                                <button type="button" disabled={pending} className={item} onClick={() => act(() => setHodDefaultView(myDefault === c.key ? null : c.key, "me"), myDefault === c.key ? "Default view cleared" : "Set as your default view")}>
                                  <UserCheck className="h-4 w-4 text-muted" /> {myDefault === c.key ? "Clear my default view" : "Set as my default view"}
                                </button>
                                {canManage && (c.kind === "predefined" || c.shared) && (
                                  <button type="button" disabled={pending} className={item} onClick={() => act(() => setHodDefaultView(allDefault === c.key ? null : c.key, "all"), allDefault === c.key ? "Everyone's default cleared" : "Set as the default view for everyone")}>
                                    <Users className="h-4 w-4 text-muted" /> {allDefault === c.key ? "Clear the default for everyone" : "Set as default view for everyone"}
                                  </button>
                                )}
                              </>
                            )}
                            {c.canChange && c.id && (
                              <>
                                <div className="my-1 border-t border-border" />
                                <button
                                  type="button"
                                  disabled={pending}
                                  className={`${item} text-danger-text`}
                                  onClick={async () => {
                                    if (!(await confirmAction(`Delete the view "${c.label}"?`))) return;
                                    act(() => deleteHodView(c.id!), "View deleted");
                                  }}
                                >
                                  <Trash2 className="h-4 w-4" /> Delete
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            ))}
          </div>
          <Link href={createHref} className="flex min-h-11 items-center gap-1.5 border-t border-border px-3 text-[13.5px] font-semibold text-primary hover:bg-surface-hover">
            <Plus className="h-4 w-4" /> Create custom view
          </Link>
        </div>
      )}
    </div>
  );
}
