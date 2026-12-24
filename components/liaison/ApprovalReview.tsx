"use client";

/**
 * Approvals, round 2 (14 Dec 2026, owner-approved preview "Round 2 · A/D").
 * Every item opens a review: what it is, who did it, its documents and history, then
 * Send back or Approve with a comment. Laptop: list on the left, review on the right.
 * Phone: the review opens as a bottom sheet. The open item lives in the URL (?review=stage:<id>),
 * so Back, refresh and shared links work.
 */
import React, { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { CheckCircle2, ChevronRight, Download, ExternalLink, Eye, FileText, Search, Undo2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { confirmAction } from "@/components/ui/feedback/confirm";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { useIsDesktop } from "@/hooks/useMediaQuery";
import {
  decideLiaisonStagePlan,
  decideLiaisonTaskApproval,
  getLiaisonStageReview,
  getLiaisonTask,
  type StageReview,
  type TaskDetail,
} from "@/lib/actions/liaison";
import { fmtDate, fmtDateTime } from "./bits";

export interface ReviewItem {
  kind: "stage" | "task";
  id: string;
  /** "Stage approval" or "Task sign-off" */
  label: string;
  code: string;
  title: string;
  sub: string;
  sent_at: string | null;
  late: boolean;
}

const key = (i: { kind: string; id: string }) => `${i.kind}:${i.id}`;

export function ApprovalReview({ items, selected }: { items: ReviewItem[]; selected: string | null }) {
  const router = useRouter();
  const pathname = usePathname() || "/liaison/approvals";
  const desktop = useIsDesktop();
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | "stage" | "task">("all");
  const [lateOnly, setLateOnly] = useState(false);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((i) => {
      if (kindFilter !== "all" && i.kind !== kindFilter) return false;
      if (lateOnly && !i.late) return false;
      if (!q) return true;
      return `${i.label} ${i.code} ${i.title} ${i.sub}`.toLowerCase().includes(q);
    });
  }, [items, query, kindFilter, lateOnly]);

  // Laptop: open the first item when none is chosen, so the right side is never empty.
  const current = filteredItems.find((i) => key(i) === selected) || (desktop ? filteredItems[0] : undefined) || null;
  const close = () => router.replace(pathname, { scroll: false });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-2.5 shadow-xs">
        <label className="relative min-w-0 flex-1 sm:max-w-xs">
          <span className="sr-only">Search approvals</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search approvals..."
            className="h-9 w-full rounded-md border border-border bg-surface pl-8 pr-2.5 text-[13.5px] text-foreground focus:border-primary focus:outline-none"
          />
        </label>
        <select
          aria-label="Approval type"
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value as "all" | "stage" | "task")}
          className="h-9 rounded-md border border-border bg-surface px-2.5 text-[13.5px] text-foreground focus:border-primary focus:outline-none"
        >
          <option value="all">All types ({items.length})</option>
          <option value="stage">Stage approvals ({items.filter((i) => i.kind === "stage").length})</option>
          <option value="task">Task sign-offs ({items.filter((i) => i.kind === "task").length})</option>
        </select>
        <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-[13px] font-medium text-foreground">
          <input type="checkbox" checked={lateOnly} onChange={(e) => setLateOnly(e.target.checked)} className="h-4 w-4 accent-primary" />
          Overdue only
        </label>
        <span className="ml-auto text-[12.5px] text-muted">
          {filteredItems.length} of {items.length}
        </span>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] lg:items-start">
        <ul className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm" aria-label="Waiting for your decision">
          {filteredItems.length === 0 ? (
            <li className="px-4 py-8 text-center text-[13.5px] text-muted">No pending approvals match these filters.</li>
          ) : (
            filteredItems.map((i) => {
              const on = current && key(current) === key(i);
              return (
                <li key={key(i)} className="border-b border-border last:border-0">
                  <Link
                    href={`${pathname}?review=${encodeURIComponent(key(i))}`}
                    scroll={false}
                    aria-current={on ? "true" : undefined}
                    className={`flex items-start gap-3 px-4 py-3.5 transition-colors ${on ? "bg-primary/10 shadow-[inset_3px_0_0_var(--accent-primary)]" : "hover:bg-surface-hover"}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2 text-[12px] text-muted">
                        <span className="truncate">
                          {i.label} · {i.code}
                        </span>
                        {i.sent_at && <AppBadge variant={i.late ? "danger" : "neutral"}>{i.late ? `Overdue · ${ago(i.sent_at)}` : ago(i.sent_at)}</AppBadge>}
                      </span>
                      <span className="mt-1 block text-[14.5px] font-semibold text-foreground">{i.title}</span>
                      <span className="mt-0.5 block truncate text-[12.5px] text-subtle">{i.sub}</span>
                    </span>
                    <ChevronRight className="mt-6 h-4 w-4 shrink-0 text-muted lg:hidden" aria-hidden />
                  </Link>
                </li>
              );
            })
          )}
        </ul>

        {desktop ? (
          current ? (
            <section className="sticky top-4 rounded-xl border border-border-active bg-surface shadow-sm" aria-label="Review">
              <ReviewBody item={current} onDone={close} />
            </section>
          ) : null
        ) : (
          <BottomSheet open={!!current} onOpenChange={(o) => !o && close()} title={current ? `${current.label} · ${current.code}` : "Review"}>
            {current && <ReviewBody item={current} onDone={close} />}
          </BottomSheet>
        )}
      </div>
    </div>
  );
}

function ago(ts: string): string {
  const days = Math.floor((Date.now() - Date.parse(ts)) / 86400000);
  return days <= 0 ? "Today" : days === 1 ? "1 day" : `${days} days`;
}

type Loaded = { kind: "stage"; data: StageReview } | { kind: "task"; data: TaskDetail } | { kind: "error"; message: string };

function ReviewBody({ item, onDone }: { item: ReviewItem; onDone: () => void }) {
  const router = useRouter();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [comment, setComment] = useState("");
  const [pending, start] = useTransition();

  useEffect(() => {
    let live = true;
    setLoaded(null);
    setComment("");
    (async () => {
      if (item.kind === "stage") {
        const r = await getLiaisonStageReview(item.id);
        if (live) setLoaded(r.success ? { kind: "stage", data: r.data } : { kind: "error", message: r.error });
      } else {
        const r = await getLiaisonTask(item.id);
        if (live) setLoaded(r.success ? { kind: "task", data: r.data } : { kind: "error", message: r.error });
      }
    })();
    return () => {
      live = false;
    };
  }, [item.kind, item.id]);

  async function decide(approve: boolean) {
    const note = comment.trim();
    if (!approve && !note) {
      toast.error("Write what needs to change before sending it back.");
      return;
    }
    if (approve) {
      const ok = await confirmAction({
        title: `Approve ${item.kind === "stage" ? "stage" : "task"} ${item.code}?`,
        description: item.kind === "stage" ? "Approving creates the task for the stage owner." : "Approving lets the owner mark this task done.",
        confirmLabel: "Approve",
      });
      if (!ok) return;
    }
    start(async () => {
      if (item.kind === "stage") {
        const r = await decideLiaisonStagePlan(item.id, approve, note || undefined);
        if (!r.success) return void toast.error(r.error);
        toast.success(approve ? (r.data.task_no ? `Approved. Task T-${r.data.task_no} is made.` : "Approved") : "Sent back");
      } else {
        const r = await decideLiaisonTaskApproval(item.id, approve ? "Approved" : "Rejected", note || undefined);
        if (!r.success) return void toast.error(r.error);
        toast.success(approve ? "Task approved" : "Sent back to the owner");
      }
      onDone();
      router.refresh();
    });
  }

  if (!loaded) {
    return (
      <div className="flex min-h-[240px] items-center justify-center">
        <ChandakLoader size="sm" />
      </div>
    );
  }
  if (loaded.kind === "error") return <p className="p-5 text-[13.5px] text-danger-text">{loaded.message}</p>;

  const v = loaded.kind === "stage" ? stageView(loaded.data) : taskView(loaded.data);

  return (
    <div className="flex flex-col">
      <header className="border-b border-border px-5 py-4">
        <p className="text-[12.5px] text-muted">{v.meta}</p>
        <h2 className="mt-1 text-[20px] font-bold leading-tight text-heading">{v.title}</h2>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <AppBadge variant="warning">Waiting for your decision</AppBadge>
          <Link href={v.openHref} className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline">
            {v.openLabel} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-b border-border px-5 py-4 sm:grid-cols-4">
        {v.facts.map(([k, val]) => (
          <div key={k} className="min-w-0">
            <dt className="text-[12px] text-muted">{k}</dt>
            <dd className="mt-0.5 text-[13.5px] font-semibold text-foreground">{val || "—"}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-5 px-5 py-4 md:grid-cols-2">
        <div className="space-y-4">
          <div>
            <h3 className="text-[14px] font-semibold text-heading">{v.noteTitle}</h3>
            <p className="mt-1 whitespace-pre-line text-[13.5px] leading-relaxed text-foreground">{v.note || <span className="text-muted">Nothing written.</span>}</p>
          </div>
          <div>
            <h3 className="text-[14px] font-semibold text-heading">{v.filesTitle}</h3>
            {v.files.length ? (
              <ul className="mt-2 space-y-2">
                {v.files.map((f) => {
                  const dlHref = f.href
                    ? f.href.includes("/api/liaison/files/")
                      ? `${f.href}${f.href.includes("?") ? "&" : "?"}download=1`
                      : f.href
                    : undefined;
                  return (
                    <li key={f.name} className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2 text-[13.5px] text-foreground">
                      <FileText className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{f.name}</span>
                      {f.status && <span className="text-[12px] text-muted">{f.status}</span>}
                      {f.href && (
                        <span className="flex flex-wrap items-center gap-2 sm:shrink-0">
                          <a href={f.href} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 font-medium text-primary hover:underline sm:min-h-7">
                            <Eye className="h-3.5 w-3.5" /> View
                          </a>
                          <a href={dlHref} download className="inline-flex min-h-9 items-center gap-1 font-medium text-primary hover:underline sm:min-h-7">
                            <Download className="h-3.5 w-3.5" /> Download
                          </a>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-1 text-[13px] text-muted">None attached.</p>
            )}
          </div>
        </div>
        <div>
          <h3 className="text-[14px] font-semibold text-heading">History</h3>
          {v.history.length ? (
            <ol className="mt-2 space-y-2.5">
              {v.history.map((h, i) => (
                <li key={i} className="flex gap-2.5 text-[13px]">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden />
                  <span className="min-w-0">
                    <span className="font-medium text-foreground">{h.who}</span> <span className="text-muted">· {h.when}</span>
                    <span className="block text-subtle">{h.what}</span>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-1 text-[13px] text-muted">No history yet.</p>
          )}
        </div>
      </div>

      <footer className="flex flex-col gap-2 border-t border-border bg-sunken/40 px-5 py-4 sm:flex-row sm:items-center">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Comment</span>
          <input
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Comment (needed to send back)"
            className="h-11 w-full rounded-md border border-border bg-surface px-3 text-[16px] text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 sm:h-10 sm:text-[14px]"
          />
        </label>
        <div className="grid grid-cols-[1fr_1.4fr] gap-2 sm:flex">
          <AppButton variant="secondary" leftIcon={<Undo2 className="h-4 w-4" />} onClick={() => decide(false)} disabled={pending}>
            Send back
          </AppButton>
          <AppButton leftIcon={<CheckCircle2 className="h-4 w-4" />} onClick={() => decide(true)} isLoading={pending}>
            Approve
          </AppButton>
        </div>
      </footer>
    </div>
  );
}

type View = {
  meta: string;
  title: string;
  openHref: string;
  openLabel: string;
  facts: [string, string | null][];
  noteTitle: string;
  note: string | null;
  filesTitle: string;
  files: { name: string; status?: string; href?: string }[];
  history: { who: string; when: string; what: string }[];
};

function stageView(s: StageReview): View {
  return {
    meta: `${s.case_no} · Stage ${s.seq} · ${s.project_name}`,
    title: s.name,
    openHref: `/liaison/cases/${s.case_id}`,
    openLabel: "Open the milestone",
    facts: [
      ["Stage owner", s.owner_name],
      ["Planned", s.planned_start || s.planned_end ? `${fmtDate(s.planned_start)} to ${fmtDate(s.planned_end)}` : null],
      ["Authority", s.authority_name || s.responsible_party],
      ["After approval", s.task_type ? `A ${s.task_type.toLowerCase()} task is made` : "Its task is made"],
    ],
    noteTitle: "Remarks",
    note: s.remarks,
    filesTitle: "Documents for this stage",
    files: s.documents.map((d) => ({ name: d.name, status: d.status, href: d.file_link || undefined })),
    history: s.history.map((h) => ({
      who: h.actor_name || "Someone",
      when: fmtDateTime(h.created_at),
      what: [h.action, h.new_display].filter(Boolean).join(": ") + (h.reason ? ` (${h.reason})` : ""),
    })),
  };
}

function taskView(d: TaskDetail): View {
  const t = d.task;
  return {
    meta: `T-${t.task_no} · ${d.display.project_id || ""}${d.case_summary ? ` · ${d.case_summary.case_no}` : ""}`,
    title: t.title,
    openHref: `/liaison/tasks/${t.id}`,
    openLabel: "Open the task",
    facts: [
      ["Owner", d.display.owner_id || null],
      ["Due", fmtDate(t.due_date)],
      ["Authority", d.display.authority_id || null],
      ["Status", t.status],
    ],
    noteTitle: "Description",
    note: [t.description, t.expected_outcome ? `Expected outcome: ${t.expected_outcome}` : null].filter(Boolean).join("\n\n") || null,
    filesTitle: "Comments",
    files: d.comments.slice(-3).map((c) => ({ name: `${c.author_name}: ${c.body}` })),
    history: d.audit.slice(0, 8).map((h) => ({
      who: h.actor_name || "Someone",
      when: fmtDateTime(h.created_at),
      what: [h.action, h.new_display].filter(Boolean).join(": ") + (h.reason ? ` (${h.reason})` : ""),
    })),
  };
}
