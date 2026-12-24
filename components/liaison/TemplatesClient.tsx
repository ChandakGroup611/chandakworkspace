"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowRight, Layers, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/feedback/States";
import { confirmAction } from "@/components/ui/feedback/confirm";
import {
  archiveLiaisonTemplate,
  saveProjectAsPreDefinedTemplate,
  type TemplateDetail,
} from "@/lib/actions/liaison";
import { parseProjectPack, projectPackSummaryText } from "@/lib/liaison/project-pack";

type Opt = { id: string; name: string };

export function TemplatesClient({
  mode = "routes",
  templates,
  canCreate,
  canEdit,
  canArchive,
  types,
  projects = [],
}: {
  mode?: "routes" | "packs";
  templates: TemplateDetail[];
  canCreate: boolean;
  canEdit: boolean;
  canArchive: boolean;
  types: Opt[];
  projects?: Opt[];
}) {
  const isPacks = mode === "packs";
  const router = useRouter();
  const [pending, start] = useTransition();
  const [q, setQ] = useState("");
  const [packModalOpen, setPackModalOpen] = useState(false);
  const [packProjectId, setPackProjectId] = useState(projects[0]?.id || "");
  const [packName, setPackName] = useState(projects[0]?.name ? `${projects[0].name} Pre Defined Template` : "");
  const [savingPack, setSavingPack] = useState(false);

  const typeName = new Map(types.map((t) => [t.id, t.name]));
  const query = q.trim().toLowerCase();
  const shown = query
    ? templates.filter((t) => {
        const desc = parseProjectPack(t.description) ? "" : t.description || "";
        return `${t.name} ${desc} ${t.liaison_type_id ? typeName.get(t.liaison_type_id) || "" : ""}`
          .toLowerCase()
          .includes(query);
      })
    : templates;

  async function handleSaveProjectPack() {
    const cleanName = packName.trim();
    if (!packProjectId) return void toast.error("Select a project.");
    if (!cleanName) return void toast.error("Enter a template name.");
    setSavingPack(true);
    try {
      const res = await saveProjectAsPreDefinedTemplate(packProjectId, cleanName);
      if (!res.success) return void toast.error(res.error);
      toast.success(`Saved "${res.data.name}" (${res.data.milestoneCount} milestones · ${res.data.stageCount} stages).`);
      setPackModalOpen(false);
      router.refresh();
    } catch {
      toast.error("Failed to save Pre Defined Template.");
    } finally {
      setSavingPack(false);
    }
  }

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
      {(templates.length > 0 || (isPacks && canCreate && projects.length > 0)) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface p-2.5 shadow-xs">
          <label className="relative min-w-0 flex-1 sm:max-w-sm">
            <span className="sr-only">{isPacks ? "Search Pre Defined Templates" : "Search saved routes"}</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={isPacks ? "Search Pre Defined Templates" : "Search saved routes or type"}
              className="h-10 w-full rounded-md border border-border bg-surface pl-8 pr-3 text-[13.5px] text-foreground focus:border-primary focus:outline-none sm:h-9"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {isPacks && canCreate && projects.length > 0 && (
              <AppButton
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Layers className="h-3.5 w-3.5" aria-hidden />}
                onClick={() => {
                  const pid = packProjectId || projects[0]?.id || "";
                  setPackProjectId(pid);
                  const pname = projects.find((p) => p.id === pid)?.name || "";
                  if (!packName && pname) setPackName(`${pname} Pre Defined Template`);
                  setPackModalOpen(true);
                }}
              >
                Save project as template
              </AppButton>
            )}
            <span className="text-[12.5px] text-muted tabular-nums">
              {shown.length} of {templates.length} {isPacks ? "template" : "route"}{templates.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>
      )}
      {!templates.length ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState
            title={isPacks ? "No Pre Defined Templates yet" : "No saved routes yet"}
            description={
              isPacks
                ? canCreate
                  ? "Save a project's timeline milestones (and their nested stages) once, then reuse it on any new project."
                  : "Ask your liaison admin to save a project timeline template."
                : canCreate
                  ? "Save the stages an approval usually goes through. On Create milestone, pick it to fill the stages in one go."
                  : "Ask your liaison admin to add one."
            }
            action={
              isPacks && canCreate && projects.length > 0 ? (
                <AppButton
                  type="button"
                  variant="primary"
                  leftIcon={<Layers className="h-4 w-4" aria-hidden />}
                  onClick={() => setPackModalOpen(true)}
                >
                  Save project as template
                </AppButton>
              ) : !isPacks && canCreate ? (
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
            const pack = parseProjectPack(t.description);
            const packSummary = projectPackSummaryText(t.description);
            const days = t.stages.reduce((n, x) => n + (x.unscheduled ? 0 : Number(x.default_days) || 0), 0);
            return (
              <li key={t.id} className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {canEdit && !pack ? (
                      <Link href={`/liaison/masters/templates/${t.id}`} className="text-[15px] font-semibold text-heading hover:text-primary hover:underline">
                        {t.name}
                      </Link>
                    ) : (
                      <p className="text-[15px] font-semibold text-heading">{t.name}</p>
                    )}
                    <p className="text-[12.5px] text-muted">
                      {[pack ? "Multi-milestone template" : t.liaison_type_id ? typeName.get(t.liaison_type_id) : "Any type", t.is_active ? null : "Not offered"].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 sm:shrink-0">
                    {pack && (
                      <span className="inline-flex h-6 items-center rounded-full border border-primary/25 bg-primary/10 px-2 text-[11px] font-semibold text-primary">
                        {packSummary}
                      </span>
                    )}
                    {canEdit && !pack && (
                      <Link href={`/liaison/masters/templates/${t.id}`} aria-label={`Edit ${t.name}`} className="inline-flex h-10 w-10 items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-foreground sm:h-9 sm:w-9">
                        <Pencil className="h-4 w-4" />
                      </Link>
                    )}
                    {canArchive && <AppButton size="icon" variant="ghost" aria-label={`Archive ${t.name}`} disabled={pending} onClick={() => archive(t)}><Trash2 className="h-4 w-4" /></AppButton>}
                  </div>
                </div>
                {pack ? (
                  <>
                    <p className="text-[12.5px] text-subtle">
                      {pack.source_project_name ? `Saved from ${pack.source_project_name} · ` : ""}
                      {packSummary}
                    </p>
                    <ol className="list-decimal space-y-0.5 pl-5 text-[12.5px] text-subtle">
                      {pack.milestones.slice(0, 5).map((m) => (
                        <li key={m.key}>
                          {m.title}{" "}
                          <span className="text-muted">
                            ({m.stages?.length || 0} stage{(m.stages?.length || 0) === 1 ? "" : "s"})
                          </span>
                        </li>
                      ))}
                      {pack.milestones.length > 5 && (
                        <li className="list-none text-muted">and {pack.milestones.length - 5} more milestones</li>
                      )}
                    </ol>
                  </>
                ) : (
                  <>
                    {t.description ? <p className="text-[13px] text-subtle">{t.description}</p> : null}
                    <p className="text-[13px] text-foreground">
                      {t.stages.length} {t.stages.length === 1 ? "stage" : "stages"} · {t.documents.length} {t.documents.length === 1 ? "document" : "documents"} · {t.risks.length} {t.risks.length === 1 ? "risk" : "risks"} · about {days} working days of stage work
                    </p>
                    <ol className="list-decimal space-y-0.5 pl-5 text-[12.5px] text-subtle">
                      {t.stages.slice(0, 5).map((x) => <li key={x.seq}>{x.name}</li>)}
                      {t.stages.length > 5 && <li className="list-none text-muted">and {t.stages.length - 5} more</li>}
                    </ol>
                  </>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px] text-muted">
                  <span>{t.cases_using ? `Used by ${t.cases_using} milestone${t.cases_using > 1 ? "s" : ""}` : "Not used yet"}</span>
                  {t.is_active && (
                    <Link
                      href={`/liaison/milestones/new?template=${t.id}`}
                      className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                    >
                      Use Pre Defined Template <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={packModalOpen} onOpenChange={(o) => !savingPack && setPackModalOpen(o)}>
        <DialogContent className="max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Save project as Pre Defined Template</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <label className="mb-1 block text-[12.5px] font-semibold text-foreground">
                Source project
              </label>
              <select
                value={packProjectId}
                onChange={(e) => {
                  setPackProjectId(e.target.value);
                  const pname = projects.find((p) => p.id === e.target.value)?.name || "";
                  if (pname) setPackName(`${pname} Pre Defined Template`);
                }}
                className="h-10 w-full rounded-md border border-border bg-surface px-3 text-[13.5px]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-semibold text-foreground">
                Template name
              </label>
              <input
                type="text"
                value={packName}
                onChange={(e) => setPackName(e.target.value)}
                placeholder="e.g. Kanheri Standard High-Rise"
                className="h-10 w-full rounded-md border border-border bg-surface px-3 text-[13.5px]"
              />
            </div>
            <p className="text-[12px] text-muted">
              Captures all active milestones of the project, their nested stages (including milestones with 0 stages), and default owners.
            </p>
          </div>
          <DialogFooter className="flex-wrap gap-2">
            <AppButton type="button" variant="secondary" disabled={savingPack} onClick={() => setPackModalOpen(false)}>
              Cancel
            </AppButton>
            <AppButton type="button" variant="primary" isLoading={savingPack} onClick={handleSaveProjectPack}>
              Save template
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
