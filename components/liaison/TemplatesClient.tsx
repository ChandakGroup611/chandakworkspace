"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowRight, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { EmptyState } from "@/components/ui/feedback/States";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { archiveLiaisonTemplate, type TemplateDetail } from "@/lib/actions/liaison";

type Opt = { id: string; name: string };

export function TemplatesClient({ templates, canCreate, canEdit, canArchive, types }: { templates: TemplateDetail[]; canCreate: boolean; canEdit: boolean; canArchive: boolean; types: Opt[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [q, setQ] = useState("");
  const typeName = new Map(types.map((t) => [t.id, t.name]));
  const query = q.trim().toLowerCase();
  const shown = query
    ? templates.filter((t) => `${t.name} ${t.description || ""} ${t.liaison_type_id ? typeName.get(t.liaison_type_id) || "" : ""}`.toLowerCase().includes(query))
    : templates;

  async function archive(t: TemplateDetail) {
    const ok = await confirmAction({ title: `Archive "${t.name}"?`, description: t.cases_using ? `It is no longer offered on new milestones. The ${t.cases_using} milestone${t.cases_using > 1 ? "s" : ""} using it keep their stages.` : "It is no longer offered on new milestones.", tone: "danger", confirmLabel: "Archive" });
    if (!ok) return;
    start(async () => {
      const res = await archiveLiaisonTemplate(t.id);
      if (!res.success) return void toast.error(res.error);
      toast.success("Saved route archived");
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      {templates.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface p-2.5 shadow-xs">
          <label className="relative min-w-0 flex-1 sm:max-w-sm">
            <span className="sr-only">Search saved routes</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search saved routes or type"
              className="h-10 w-full rounded-md border border-border bg-surface pl-8 pr-3 text-[13.5px] text-foreground focus:border-primary focus:outline-none sm:h-9"
            />
          </label>
          <span className="text-[12.5px] text-muted tabular-nums">
            {shown.length} of {templates.length} route{templates.length === 1 ? "" : "s"}
          </span>
        </div>
      )}
      {!templates.length ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState
            title="No saved routes yet"
            description={canCreate ? "Save the stages an approval usually goes through. On Create milestone, pick it to fill the stages in one go." : "Ask your liaison admin to add one."}
            action={
              canCreate ? (
                <Link href="/liaison/masters/templates/new" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover sm:h-9">
                  <Plus className="h-4 w-4" aria-hidden /> New saved route
                </Link>
              ) : undefined
            }
          />
        </div>
      ) : !shown.length ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState compact title="No saved routes match" description="Try another search term." />
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {shown.map((t) => {
            const days = t.stages.reduce((n, x) => n + (x.unscheduled ? 0 : Number(x.default_days) || 0), 0);
            return (
              <li key={t.id} className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {canEdit ? (
                      <Link href={`/liaison/masters/templates/${t.id}`} className="text-[15px] font-semibold text-heading hover:text-primary hover:underline">
                        {t.name}
                      </Link>
                    ) : (
                      <p className="text-[15px] font-semibold text-heading">{t.name}</p>
                    )}
                    <p className="text-[12.5px] text-muted">
                      {[t.liaison_type_id ? typeName.get(t.liaison_type_id) : "Any type", t.is_active ? null : "Not offered"].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 sm:shrink-0">
                    {canEdit && (
                      <Link href={`/liaison/masters/templates/${t.id}`} aria-label={`Edit ${t.name}`} className="inline-flex h-10 w-10 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-foreground sm:h-9 sm:w-9">
                        <Pencil className="h-4 w-4" />
                      </Link>
                    )}
                    {canArchive && <AppButton size="icon" variant="ghost" aria-label={`Archive ${t.name}`} disabled={pending} onClick={() => archive(t)}><Trash2 className="h-4 w-4" /></AppButton>}
                  </div>
                </div>
                {t.description ? <p className="text-[13px] text-subtle">{t.description}</p> : null}
                <p className="text-[13px] text-foreground">
                  {t.stages.length} {t.stages.length === 1 ? "stage" : "stages"} · {t.documents.length} {t.documents.length === 1 ? "document" : "documents"} · {t.risks.length} {t.risks.length === 1 ? "risk" : "risks"} · about {days} working days of stage work
                </p>
                <ol className="list-decimal space-y-0.5 pl-5 text-[12.5px] text-subtle">
                  {t.stages.slice(0, 5).map((x) => <li key={x.seq}>{x.name}</li>)}
                  {t.stages.length > 5 && <li className="list-none text-muted">and {t.stages.length - 5} more</li>}
                </ol>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px] text-muted">
                  <span>{t.cases_using ? `Used by ${t.cases_using} milestone${t.cases_using > 1 ? "s" : ""}` : "Not used yet"}</span>
                  {t.is_active && (
                    <Link
                      href={`/liaison/milestones/new?template=${t.id}`}
                      className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                    >
                      Use saved route <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
