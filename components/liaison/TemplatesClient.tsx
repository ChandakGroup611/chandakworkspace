"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Archive, ArrowRight, ChevronDown, ChevronRight, Layers, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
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
  getProjectMilestonesForTemplate,
  saveProjectAsPreDefinedTemplate,
  type ProjectTemplateMilestonePreview,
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
  const [projMilestones, setProjMilestones] = useState<ProjectTemplateMilestonePreview[]>([]);
  const [loadingMilestones, setLoadingMilestones] = useState(false);
  const [selectedCaseIds, setSelectedCaseIds] = useState<string[]>([]);
  const [expandedCaseId, setExpandedCaseId] = useState<string | null>(null);

  async function loadMilestonesForProject(projectId: string) {
    if (!projectId) {
      setProjMilestones([]);
      setSelectedCaseIds([]);
      return;
    }
    setLoadingMilestones(true);
    try {
      const res = await getProjectMilestonesForTemplate(projectId);
      if (!res.success) {
        toast.error(res.error);
        setProjMilestones([]);
        setSelectedCaseIds([]);
      } else {
        setProjMilestones(res.data);
        setSelectedCaseIds(res.data.map((m) => m.id));
        setExpandedCaseId(null);
      }
    } catch {
      toast.error("Could not load milestones for this project.");
    } finally {
      setLoadingMilestones(false);
    }
  }

  function openPackModal() {
    const pid = packProjectId || projects[0]?.id || "";
    setPackProjectId(pid);
    const pname = projects.find((p) => p.id === pid)?.name || "";
    if (!packName && pname) setPackName(`${pname} Pre Defined Template`);
    setPackModalOpen(true);
    void loadMilestonesForProject(pid);
  }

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
    if (selectedCaseIds.length === 0) return void toast.error("Select at least one milestone to include.");
    setSavingPack(true);
    try {
      const res = await saveProjectAsPreDefinedTemplate(packProjectId, cleanName, selectedCaseIds);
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
      toast.success(isPacks ? "Pre Defined Template archived" : "Saved route archived");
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
                onClick={openPackModal}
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
                  onClick={openPackModal}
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
                    {canArchive && (
                      <AppButton
                        size="sm"
                        variant="ghost"
                        aria-label={`${isPacks ? "Delete" : "Archive"} ${t.name}`}
                        title={isPacks ? `Delete ${t.name}` : `Archive ${t.name}`}
                        disabled={pending}
                        onClick={() => archive(t)}
                        className={isPacks ? "gap-1 text-danger-text hover:bg-danger-soft/50" : ""}
                      >
                        {isPacks ? (
                          <>
                            <Trash2 className="h-4 w-4" aria-hidden />
                            <span className="hidden sm:inline">Delete</span>
                          </>
                        ) : (
                          <Archive className="h-4 w-4" aria-hidden />
                        )}
                      </AppButton>
                    )}
                  </div>
                </div>
                {pack ? (
                  <>
                    {pack.source_project_name && (
                      <p className="text-[12.5px] text-subtle">
                        Saved from {pack.source_project_name}
                      </p>
                    )}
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
        <DialogContent className="max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Save project as Pre Defined Template</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[12.5px] font-semibold text-foreground">
                  Source project
                </label>
                <select
                  value={packProjectId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setPackProjectId(pid);
                    const pname = projects.find((p) => p.id === pid)?.name || "";
                    if (pname) setPackName(`${pname} Pre Defined Template`);
                    void loadMilestonesForProject(pid);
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
            </div>

            <div className="rounded-lg border border-border bg-sunken/40">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
                <span className="text-[12.5px] font-semibold text-heading">
                  Select milestones to include ({selectedCaseIds.length}/{projMilestones.length})
                </span>
                {projMilestones.length > 0 && (
                  <div className="flex items-center gap-2 text-[12px]">
                    <button
                      type="button"
                      className="font-semibold text-primary hover:underline cursor-pointer"
                      onClick={() => setSelectedCaseIds(projMilestones.map((m) => m.id))}
                    >
                      Select all
                    </button>
                    <span className="text-muted">·</span>
                    <button
                      type="button"
                      className="font-medium text-muted hover:text-foreground hover:underline cursor-pointer"
                      onClick={() => setSelectedCaseIds([])}
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>

              {loadingMilestones ? (
                <div className="flex items-center justify-center gap-2 py-8 text-[13px] text-muted">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  Loading milestones…
                </div>
              ) : projMilestones.length === 0 ? (
                <p className="py-6 text-center text-[12.5px] text-muted">
                  No active milestones found for this project. Choose another project.
                </p>
              ) : (
                <ul className="max-h-72 divide-y divide-border overflow-y-auto bg-surface">
                  {projMilestones.map((m) => {
                    const checked = selectedCaseIds.includes(m.id);
                    const expanded = expandedCaseId === m.id;
                    return (
                      <li key={m.id} className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex min-w-0 flex-1 items-center gap-2.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedCaseIds((prev) => [...prev, m.id]);
                                } else {
                                  setSelectedCaseIds((prev) => prev.filter((id) => id !== m.id));
                                }
                              }}
                              className="h-4 w-4 rounded border-border accent-primary"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-semibold text-heading">
                                {m.title}
                              </p>
                              <p className="text-[11.5px] text-muted">
                                {m.case_no}{m.owner_name ? ` · ${m.owner_name}` : ""}
                              </p>
                            </div>
                          </label>
                          {m.stage_count > 0 ? (
                            <button
                              type="button"
                              onClick={() => setExpandedCaseId(expanded ? null : m.id)}
                              className="inline-flex h-7 items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2.5 text-[11.5px] font-semibold text-primary hover:bg-primary hover:text-primary-foreground cursor-pointer"
                            >
                              {m.stage_count} stage{m.stage_count === 1 ? "" : "s"}
                              {expanded ? (
                                <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                              )}
                            </button>
                          ) : (
                            <span className="inline-flex h-6 items-center rounded-full border border-border bg-sunken px-2 text-[11px] font-medium text-muted">
                              0 stages
                            </span>
                          )}
                        </div>
                        {expanded && m.stages.length > 0 && (
                          <ol className="mt-2 ml-6 space-y-1 rounded-md border border-border bg-sunken/60 p-2 text-[12px] text-subtle">
                            {m.stages.map((st) => (
                              <li key={st.seq} className="flex items-center justify-between gap-2">
                                <span className="truncate">
                                  <strong className="text-foreground">#{st.seq}</strong> {st.name}
                                  {st.owner_name ? <span className="text-muted"> · {st.owner_name}</span> : null}
                                </span>
                                <span className="shrink-0 tabular-nums text-muted">{st.duration_days}d</span>
                              </li>
                            ))}
                          </ol>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
          <DialogFooter className="flex-wrap gap-2">
            <AppButton type="button" variant="secondary" disabled={savingPack} onClick={() => setPackModalOpen(false)}>
              Cancel
            </AppButton>
            <AppButton
              type="button"
              variant="primary"
              isLoading={savingPack}
              disabled={selectedCaseIds.length === 0 || loadingMilestones}
              onClick={handleSaveProjectPack}
            >
              Save template ({selectedCaseIds.length})
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
