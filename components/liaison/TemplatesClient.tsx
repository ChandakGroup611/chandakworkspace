"use client";

import React, { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowRight, Pencil, Plus, Trash2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { EmptyState } from "@/components/ui/feedback/States";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { archiveLiaisonTemplate, type TemplateDetail } from "@/lib/actions/liaison";

type Opt = { id: string; name: string };

export function TemplatesClient({ templates, canCreate, canEdit, canArchive, types }: { templates: TemplateDetail[]; canCreate: boolean; canEdit: boolean; canArchive: boolean; types: Opt[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const typeName = new Map(types.map((t) => [t.id, t.name]));

  async function archive(t: TemplateDetail) {
    const ok = await confirmAction({ title: `Archive "${t.name}"?`, description: t.cases_using ? `It is no longer offered on new cases. The ${t.cases_using} case${t.cases_using > 1 ? "s" : ""} using it keep their stages.` : "It is no longer offered on new cases.", tone: "danger", confirmLabel: "Archive" });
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
      {canCreate && (
        <div className="flex justify-end">
          <Link href="/liaison/masters/templates/new" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[14px] font-medium text-primary-foreground hover:bg-primary/90">
            <Plus className="h-4 w-4" aria-hidden /> New saved route
          </Link>
        </div>
      )}
      {!templates.length ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState title="No saved routes yet" description={canCreate ? "Save the stages an approval usually goes through. On Create milestone, pick it to fill the stages in one go." : "Ask your liaison admin to add one."} />
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {templates.map((t) => {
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
                  <div className="flex shrink-0 gap-1">
                    {canEdit && (
                      <Link href={`/liaison/masters/templates/${t.id}`} aria-label={`Edit ${t.name}`} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-foreground">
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
                  <span>{t.cases_using ? `Used by ${t.cases_using} case${t.cases_using > 1 ? "s" : ""}` : "Not used yet"}</span>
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
