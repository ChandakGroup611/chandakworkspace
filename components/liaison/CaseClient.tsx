"use client";

import { isClosedCaseStatus } from "@/lib/liaison/constants";
import React, { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import Link from "next/link";
import { ArrowDown, ArrowUp, CalendarClock, Check, CheckCircle2, ChevronRight, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppButton } from "@/components/ui/AppButton";
import { InlineAlert } from "@/components/ui/feedback/States";
import { confirmAction, promptAction } from "@/components/ui/feedback/confirm";
import {
  addLiaisonStage,
  createLiaisonCase,
  deleteCaseRegisterEntry,
  deleteLiaisonCase,
  deleteLiaisonFile,
  deleteLiaisonStage,
  deleteLiaisonTask,
  editLiaisonStage,
  extendLiaisonCaseTargetDate,
  extendLiaisonStagePlanEnd,
  getLiaisonCaseDeletePlan,
  moveLiaisonStage,
  replanLiaisonCase,
  submitLiaisonMilestonesForApproval,
  updateLiaisonCase,
  updateLiaisonCaseStatus,
  updateLiaisonStage,
  type CaseDeletePlan,
  type CaseDetail,
  type CaseHistoryRow,
  type LiaisonLookups,
  type StageInput,
} from "@/lib/actions/liaison";
import { CASE_STATUSES, DEFAULT_EXTENDED_SETTINGS, PRIORITIES, STAGE_STATUSES, type LiaisonExtendedSettings } from "@/lib/liaison/constants";
import {
  computeInclusiveDurationDays,
  computeInclusiveEndDate,
  computeStartAfterDate,
  evaluateMilestoneBoundary,
  getDownstreamStageKeys,
  resolveLiaisonExtensionGovernance,
  wouldCreateStageCycle,
} from "@/lib/liaison/schedule-rules";
import { buildBoundaryConfirmOptions, buildBoundaryRemarkText, buildParentFloorAlertOptions } from "./BoundaryConfirmContent";
import { milestonePhase, type MilestonePhase } from "@/lib/liaison/milestone-metrics";
import { describeChanges, type FieldChange } from "@/lib/liaison/change-reason";
import { changeMilestoneDates } from "@/lib/actions/liaison-schedule-batch";
import { useAutoReason } from "./useAutoReason";
import { todayIST } from "@/lib/utils/date-utils";
import { addDaysCalendar, diffDaysCalendar, extractDateExtension } from "@/lib/utils/date-extension";
import { DueDateCell } from "@/components/ui/data";
import { Field, StatusBadge, fieldClass, fmtDate, fmtDateTime } from "./bits";
import { stageStepColors } from "./statusColors";
import { StageDecisionButtons } from "./StageApprovals";
import { MenuItem, MoreMenu } from "./MoreMenu";
import { showActionError } from "./actionError";

const opts = (list: { id: string; label: string }[], empty: string) => [<option key="" value="">{empty}</option>, ...list.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)];

export function NewCaseButton({ lookups, me, initialOpen = false, initialProject }: { lookups: LiaisonLookups; me: string; initialOpen?: boolean; initialProject?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(initialOpen);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const firstProject = initialProject && lookups.projects.some((p) => p.id === initialProject) ? initialProject : lookups.projects[0]?.id || "";
  const [f, setF] = useState({ title: "", project_id: firstProject, sub_project_id: "", liaison_type_id: "", company_name: "", route: "", owner_id: me, manager_id: "", start_date: todayIST(), priority: "Medium" });
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await createLiaisonCase(f);
      if (!res.success) return setError(res.error);
      toast.success(`Case ${res.data.case_no} opened`);
      setOpen(false);
      router.push(`/liaison/cases/${res.data.id}`);
      router.refresh();
    });
  }
  const people = lookups.people.map((p) => ({ id: p.id, label: p.name }));

  return (
    <>
      <AppButton onClick={() => setOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>New case</AppButton>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>New case</DialogTitle>
          </DialogHeader>
          <form onSubmit={save} className="space-y-3" noValidate>
            {error && <InlineAlert tone="danger">{error}</InlineAlert>}
            <Field label="Title" required>
              <input className={fieldClass} value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="Lease of MTNL premises at SVP Nagar for site office" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Project" required>
                <select className={fieldClass} value={f.project_id} onChange={(e) => setF((p) => ({ ...p, project_id: e.target.value, sub_project_id: "" }))}>
                  {opts(lookups.projects.map((p) => ({ id: p.id, label: p.name })), "Choose a project")}
                </select>
              </Field>
              <Field label="Sub-project">
                <select className={fieldClass} value={f.sub_project_id} onChange={(e) => set("sub_project_id", e.target.value)}>
                  {opts(lookups.subProjects.filter((s) => s.project_id === f.project_id).map((s) => ({ id: s.id, label: s.name })), "None")}
                </select>
              </Field>
              <Field label="Liaison type">
                <select className={fieldClass} value={f.liaison_type_id} onChange={(e) => set("liaison_type_id", e.target.value)}>
                  {opts(lookups.types.map((t) => ({ id: t.id, label: t.name })), "Choose a type")}
                </select>
              </Field>
              <Field label="Owner">
                <select className={fieldClass} value={f.owner_id} onChange={(e) => set("owner_id", e.target.value)}>
                  {opts(people, "Choose an owner")}
                </select>
              </Field>
              <Field label="Manager">
                <select className={fieldClass} value={f.manager_id} onChange={(e) => set("manager_id", e.target.value)}>
                  {opts(people, "None")}
                </select>
              </Field>
              <Field label="Start date">
                <input type="date" className={fieldClass} value={f.start_date} onChange={(e) => set("start_date", e.target.value)} />
              </Field>
              <Field label="Priority">
                <select className={fieldClass} value={f.priority} onChange={(e) => set("priority", e.target.value)}>
                  {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
                </select>
              </Field>
              <Field label="Company name">
                <input className={fieldClass} value={f.company_name} onChange={(e) => set("company_name", e.target.value)} />
              </Field>
              <Field label="Route">
                <input className={fieldClass} value={f.route} onChange={(e) => set("route", e.target.value)} placeholder="Applicant → MHADA → MTNL" />
              </Field>
            </div>
            <DialogFooter className="gap-2">
              <AppButton type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</AppButton>
              <AppButton type="submit" isLoading={pending}>Open case</AppButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Sends a milestone that is not approved yet to the first approver. */
export function SendForApprovalButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <AppButton
      variant="primary"
      isLoading={pending}
      onClick={() =>
        start(async () => {
          const res = await submitLiaisonMilestonesForApproval([id]);
          if (!res.success) return void toast.error(res.error);
          toast.success(res.data.message);
          router.refresh();
        })
      }
    >
      Send for approval
    </AppButton>
  );
}

/** Edit a case's details: title, owner, manager, dates, priority, route. */
export function CaseEditButton({ detail, lookups }: { detail: CaseDetail; lookups: LiaisonLookups }) {
  const router = useRouter();
  const c = detail.case;
  const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const initial = {
    title: str(c.title),
    sub_project_id: str(c.sub_project_id),
    liaison_type_id: str(c.liaison_type_id),
    company_name: str(c.company_name),
    route: str(c.route),
    owner_id: str(c.owner_id),
    manager_id: str(c.manager_id),
    start_date: str(c.start_date),
    target_date: str(c.target_date),
    priority: str(c.priority) || "Medium",
  };
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(initial);
  const personName = (id: string) => lookups.people.find((p) => p.id === id)?.name || "";
  const changes = describeChanges([
    { label: "Name", from: initial.title, to: f.title },
    { label: "Sub-project", from: lookups.subProjects.find((x) => x.id === initial.sub_project_id)?.name, to: lookups.subProjects.find((x) => x.id === f.sub_project_id)?.name },
    { label: "Liaison type", from: lookups.types.find((x) => x.id === initial.liaison_type_id)?.name, to: lookups.types.find((x) => x.id === f.liaison_type_id)?.name },
    { label: "Owner", from: personName(initial.owner_id), to: personName(f.owner_id) },
    { label: "Manager", from: personName(initial.manager_id), to: personName(f.manager_id) },
    { label: "Start date", from: fmtDate(initial.start_date), to: fmtDate(f.start_date) },
    { label: "Target date", from: fmtDate(initial.target_date), to: fmtDate(f.target_date) },
    { label: "Priority", from: initial.priority, to: f.priority },
    { label: "Company name", from: initial.company_name, to: f.company_name },
    { label: "Route", from: initial.route, to: f.route },
  ]);
  const [reason, setReason] = useAutoReason(changes);
  // Until it is sent for approval the dates can be changed here; after the approval they are extended.
  const phase = milestonePhase(c.approval_status);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [extending, setExtending] = useState(false);
  const [extDate, setExtDate] = useState("");
  const [extReason, setExtReason] = useState("");
  const [extBusy, setExtBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const people = lookups.people.map((p) => ({ id: p.id, label: p.name }));
  const extInfo = extractDateExtension(c);
  const isAlreadyExtended = Boolean(extInfo?.isExtended);
  const isClosedCase = isClosedCaseStatus(c.status);
  const targetMoved = !isAlreadyExtended && !!initial.target_date && f.target_date !== initial.target_date;
  const todayStr = todayIST();
  const curTargetStr = str(c.target_date);
  const minExtTarget = curTargetStr && curTargetStr >= todayStr ? addDaysCalendar(curTargetStr, 1) : todayStr;
  const origTargetCompare = extInfo?.originalEndDate || curTargetStr || todayStr;
  const extPreviewDays = extDate ? Math.max(0, diffDaysCalendar(origTargetCompare, extDate)) : null;

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      // Saved dates move through the linked schedule, so stages and linked milestones move along.
      const datesMoved = phase === "open" && Boolean(initial.start_date && initial.target_date) && (f.start_date !== initial.start_date || f.target_date !== initial.target_date);
      if (datesMoved) {
        const parents = Array.isArray(c.parent_case_ids) && c.parent_case_ids.length ? c.parent_case_ids.map(String) : c.parent_case_id ? [String(c.parent_case_id)] : [];
        const moved = await changeMilestoneDates({ caseId: c.id, start: f.start_date, end: f.target_date, parentIds: parents, reason });
        if (!moved.success) return setError(moved.error);
      }
      const res = await updateLiaisonCase(c.id, datesMoved ? { ...f, start_date: initial.start_date, target_date: initial.target_date } : f, reason);
      if (!res.success) return setError(res.error);
      toast.success(res.data.changed || datesMoved ? "Milestone saved" : "Nothing changed");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <AppButton variant="outline" onClick={() => { setF(initial); setReason(""); setError(null); setExtending(false); setExtDate(""); setExtReason(""); setOpen(true); }} leftIcon={<Pencil className="h-4 w-4" />}>
        Edit
      </AppButton>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Edit milestone</DialogTitle>
          </DialogHeader>
          <form onSubmit={save} className="space-y-3" noValidate>
            {error && <InlineAlert tone="danger">{error}</InlineAlert>}
            <Field label="Title" required>
              <input className={fieldClass} value={f.title} onChange={(e) => set("title", e.target.value)} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Sub-project">
                <select className={fieldClass} value={f.sub_project_id} onChange={(e) => set("sub_project_id", e.target.value)}>
                  {opts(lookups.subProjects.filter((s) => s.project_id === c.project_id).map((s) => ({ id: s.id, label: s.name })), "None")}
                </select>
              </Field>
              <Field label="Liaison type">
                <select className={fieldClass} value={f.liaison_type_id} onChange={(e) => set("liaison_type_id", e.target.value)}>
                  {opts(lookups.types.map((t) => ({ id: t.id, label: t.name })), "None")}
                </select>
              </Field>
              <Field label="Owner">
                <select className={fieldClass} value={f.owner_id} onChange={(e) => set("owner_id", e.target.value)}>
                  {opts(people, "Choose an owner")}
                </select>
              </Field>
              <Field label="Manager">
                <select className={fieldClass} value={f.manager_id} onChange={(e) => set("manager_id", e.target.value)}>
                  {opts(people, "None")}
                </select>
              </Field>
              <Field label={isAlreadyExtended ? "Original start date" : "Start date"}>
                <input
                  type="date"
                  disabled={isAlreadyExtended || (phase !== "open" && Boolean(c.start_date))}
                  className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-60`}
                  value={isAlreadyExtended ? (extInfo?.originalStartDate || f.start_date) : f.start_date}
                  onChange={(e) => set("start_date", e.target.value)}
                />
              </Field>
              <Field label={isAlreadyExtended ? "Original target date" : "Target date"}>
                <input
                  type="date"
                  disabled={isAlreadyExtended || (phase !== "open" && Boolean(c.target_date))}
                  className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-60`}
                  value={isAlreadyExtended ? (extInfo?.originalEndDate || f.target_date) : f.target_date}
                  min={f.start_date || undefined}
                  onChange={(e) => set("target_date", e.target.value)}
                />
              </Field>
              <Field label="Priority">
                <select className={fieldClass} value={f.priority} onChange={(e) => set("priority", e.target.value)}>
                  {(detail.master_priorities?.length ? detail.master_priorities : [...PRIORITIES]).map((p) => <option key={p}>{p}</option>)}
                </select>
              </Field>
              <Field label="Company name">
                <input className={fieldClass} value={f.company_name} onChange={(e) => set("company_name", e.target.value)} />
              </Field>
              <Field label="Route" className="sm:col-span-2">
                <input className={fieldClass} value={f.route} onChange={(e) => set("route", e.target.value)} />
              </Field>
            </div>
            {isAlreadyExtended && extInfo && (
              <div className="rounded-lg border border-warning-border bg-warning-soft/35 p-3 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-warning-text">Extended schedule</span>
                  <span className="rounded border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[11px] font-semibold text-warning-text tabular-nums">
                    Extended by +{extInfo.extendedDays} {extInfo.extendedDays === 1 ? "day" : "days"}
                  </span>
                </div>
                <div className="text-muted">
                  Extended start: <strong className="text-foreground">{extInfo.extendedStartDate ? fmtDate(extInfo.extendedStartDate) : "—"}</strong> ·
                  Extended target: <strong className="text-warning-text">{extInfo.extendedEndDate ? fmtDate(extInfo.extendedEndDate) : "—"}</strong>
                </div>
              </div>
            )}
            {phase === "waiting" && <InlineAlert tone="warning">This milestone is waiting for approval. It can be changed once it is decided.</InlineAlert>}
            {!isClosedCase && phase === "approved" && (
              <div className="space-y-2.5 border-t border-border pt-2.5">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none text-[13px] font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={extending}
                    onChange={(e) => {
                      const chk = e.target.checked;
                      setExtending(chk);
                      if (chk) setExtDate(minExtTarget);
                      else { setExtDate(""); setExtReason(""); }
                    }}
                    className="h-4 w-4 rounded border-border accent-primary shrink-0"
                  />
                  <span>Extend target date</span>
                </label>
                {extending && (
                  <div className="rounded-lg border border-warning-border bg-warning-soft/35 p-3 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted">New extended start date</span>
                      <span className="font-medium text-foreground tabular-nums">{fmtDate(todayStr)} (Today)</span>
                    </div>
                    <Field label="Extended target date" required>
                      <input type="date" className={fieldClass} min={minExtTarget} value={extDate} onChange={(e) => setExtDate(e.target.value)} />
                    </Field>
                    <Field label="Reason (optional)">
                      <input className={fieldClass} value={extReason} onChange={(e) => setExtReason(e.target.value)} placeholder="Why is the target date extending?" />
                    </Field>
                    {extPreviewDays !== null && (() => {
                      const gov = resolveLiaisonExtensionGovernance(
                        extPreviewDays,
                        detail.extension_policy?.settings,
                        detail.extension_policy?.hasCustomWorkflow
                      );
                      return (
                        <p className={`text-[11.5px] font-semibold tabular-nums ${!gov.requiresWorkflow ? "text-success-text" : gov.tier === "MANAGEMENT" ? "text-warning-text" : "text-info-text"}`}>
                          +{extPreviewDays} {extPreviewDays === 1 ? "day" : "days"} vs original ({origTargetCompare ? fmtDate(origTargetCompare) : "today"}) ·{" "}
                          {!gov.requiresWorkflow
                            ? "Self-approved immediately"
                            : gov.tier === "MANAGEMENT"
                            ? "Needs L1 and then L2 approval"
                            : "Needs L1 approval"}
                        </p>
                      );
                    })()}
                    <div className="flex justify-end gap-2">
                      <AppButton type="button" size="sm" variant="ghost" disabled={extBusy} onClick={() => { setExtending(false); setExtDate(""); setExtReason(""); }}>Cancel</AppButton>
                      <AppButton
                        type="button"
                        size="sm"
                        variant="primary"
                        disabled={!extDate || extBusy}
                        onClick={async () => {
                          setExtBusy(true);
                          try {
                            const res = await extendLiaisonCaseTargetDate(c.id, extDate, extReason);
                            if (!res.success) return setError(res.error);
                            toast.success(res.data.message || "Milestone target date extended");
                            setOpen(false);
                            router.refresh();
                          } finally {
                            setExtBusy(false);
                          }
                        }}
                      >
                        {extBusy
                          ? "Saving…"
                          : extPreviewDays !== null && resolveLiaisonExtensionGovernance(extPreviewDays, detail.extension_policy?.settings, detail.extension_policy?.hasCustomWorkflow).requiresWorkflow
                          ? resolveLiaisonExtensionGovernance(extPreviewDays, detail.extension_policy?.settings, detail.extension_policy?.hasCustomWorkflow).tier === "MANAGEMENT"
                            ? "Submit for L1 and L2 approval"
                            : "Submit for L1 approval"
                          : "Extend now (Self-approved)"}
                      </AppButton>
                    </div>
                  </div>
                )}
              </div>
            )}
            {(changes || targetMoved) && <ReasonField value={reason} onChange={setReason} required={targetMoved} />}
            {phase !== "open" && f.start_date !== initial.start_date && detail.has_template && (
              <p className="text-[12.5px] text-muted">Stage dates do not move with the start date. Use “Re-plan dates” after saving to plan them again.</p>
            )}
            <DialogFooter className="gap-2">
              <AppButton type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</AppButton>
              <AppButton type="submit" isLoading={pending} disabled={phase === "waiting"}>Save</AppButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The reason for a change, already filled with what was changed. */
function ReasonField({ value, onChange, required }: { value: string; onChange: (v: string) => void; required?: boolean }) {
  return (
    <Field label="Reason for the change" required={required} hint="Filled by itself with what you changed. You can add to it.">
      <textarea
        rows={Math.min(6, Math.max(2, Math.ceil(value.length / 70)))}
        className={`${fieldClass.replace("h-10", "").replace("sm:h-9", "")} py-2`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

/**
 * Guided bottom-up milestone delete: clears child references one by one in strict sequence
 * (attached files -> registers -> dependent tasks -> dependent stages -> milestone).
 */
export function DeleteMilestoneButton({ caseId, caseNo, title, compact = false }: { caseId: string; caseNo: string; title: string; compact?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<CaseDeletePlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [itemReason, setItemReason] = useState("Milestone deleted");
  const [caseReason, setCaseReason] = useState("");

  async function refreshPlan() {
    setLoading(true);
    setError(null);
    const res = await getLiaisonCaseDeletePlan(caseId);
    setLoading(false);
    if (!res.success) return setError(res.error);
    setPlan(res.data);
  }

  async function handleOpen() {
    setOpen(true);
    await refreshPlan();
  }

  async function runStep(key: string, fn: () => Promise<{ success: boolean; error?: string }>, okMsg: string) {
    setBusyKey(key);
    setError(null);
    try {
      const res = await fn();
      if (!res.success) return setError(res.error || "Could not delete item.");
      toast.success(okMsg);
      await refreshPlan();
      router.refresh();
    } finally {
      setBusyKey(null);
    }
  }

  const activeStep = !plan
    ? 0
    : plan.files.length > 0
      ? 1
      : plan.registers.length > 0
        ? 2
        : plan.tasks.length > 0
          ? 3
          : plan.stages.length > 0
            ? 4
            : 5;

  const stepBadge = (stepNum: number, count: number) => {
    if (count === 0 && stepNum < 5) {
      return <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-semibold text-success-text"><Check className="h-3 w-3" /> Cleared</span>;
    }
    if (activeStep === stepNum) {
      return <span className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">{stepNum === 5 ? "Ready" : `${count} left`}</span>;
    }
    return <span className="inline-flex items-center gap-1 rounded-full bg-sunken px-2 py-0.5 text-[11px] font-medium text-muted"><Lock className="h-3 w-3" /> Locked</span>;
  };

  return (
    <>
      {compact ? (
        <AppButton
          size="icon"
          variant="outline"
          className="h-9 w-9 border-border bg-surface text-danger-text hover:border-danger-border hover:bg-danger-soft/60"
          aria-label={`Delete ${caseNo}`}
          onClick={handleOpen}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </AppButton>
      ) : (
        <MenuItem danger onClick={handleOpen}>
          <Trash2 className="h-4 w-4" aria-hidden /> Delete milestone
        </MenuItem>
      )}
      <Dialog open={open} onOpenChange={(o) => !o && !busyKey && setOpen(false)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Delete milestone · {caseNo}</DialogTitle>
          </DialogHeader>
          <p className="text-[13px] text-subtle">
            Remove referenced transactions one by one in sequence before deleting <strong className="text-foreground">{title}</strong>. Every deleted item stays recoverable in Recycle bin.
          </p>
          {error && <InlineAlert tone="danger">{error}</InlineAlert>}
          {loading && !plan ? (
            <p className="py-6 text-center text-[13.5px] text-muted">Checking linked records…</p>
          ) : plan ? (
            <div className="space-y-3">
              {/* Step 1: Attached files */}
              <div className={`rounded-lg border p-3 ${activeStep === 1 ? "border-primary/40 bg-primary/[0.03]" : "border-border bg-surface"}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13.5px] font-semibold text-heading">1. Attached files ({plan.files.length})</p>
                  {stepBadge(1, plan.files.length)}
                </div>
                {activeStep === 1 && (
                  <ul className="mt-2 divide-y divide-border rounded-md border border-border bg-surface">
                    {plan.files.map((f) => (
                      <li key={f.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-foreground">{f.title}</p>
                          <p className="truncate text-[11.5px] text-muted">{f.entityType === "letters" ? "Letter" : "Document"}: {f.parentTitle}</p>
                        </div>
                        {f.canDelete ? (
                          <AppButton size="sm" variant="destructive" isLoading={busyKey === `file:${f.id}`} disabled={Boolean(busyKey)} onClick={() => runStep(`file:${f.id}`, () => deleteLiaisonFile(f.id), `File "${f.title}" removed`)}>
                            Delete
                          </AppButton>
                        ) : (
                          <span className="shrink-0 text-[11.5px] font-medium text-danger-text">No delete permission</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Step 2: Case registers */}
              <div className={`rounded-lg border p-3 ${activeStep === 2 ? "border-primary/40 bg-primary/[0.03]" : "border-border bg-surface"}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13.5px] font-semibold text-heading">2. Case registers — visits, payments, letters, documents, risks ({plan.registers.length})</p>
                  {stepBadge(2, plan.registers.length)}
                </div>
                {activeStep === 2 && (
                  <ul className="mt-2 divide-y divide-border rounded-md border border-border bg-surface">
                    {plan.registers.map((r) => (
                      <li key={`${r.kind}:${r.id}`} className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-foreground">{r.kindLabel}: {r.title}</p>
                          {r.stageLabel && <p className="truncate text-[11.5px] text-muted">{r.stageLabel}</p>}
                        </div>
                        {r.canDelete ? (
                          <AppButton size="sm" variant="destructive" isLoading={busyKey === `reg:${r.id}`} disabled={Boolean(busyKey)} onClick={() => runStep(`reg:${r.id}`, () => deleteCaseRegisterEntry(r.kind, caseId, r.id), `${r.kindLabel} removed`)}>
                            Delete
                          </AppButton>
                        ) : (
                          <span className="shrink-0 text-[11.5px] font-medium text-danger-text">No delete permission</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Step 3: Linked tasks (reverse dependency order) */}
              <div className={`rounded-lg border p-3 ${activeStep === 3 ? "border-primary/40 bg-primary/[0.03]" : "border-border bg-surface"}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13.5px] font-semibold text-heading">3. Linked earlier work, dependent items first ({plan.tasks.length})</p>
                  {stepBadge(3, plan.tasks.length)}
                </div>
                {activeStep === 3 && (
                  <div className="mt-2 space-y-2">
                    <Field label="Reason for removing earlier work">
                      <input className={fieldClass} value={itemReason} onChange={(e) => setItemReason(e.target.value)} placeholder="Milestone cancelled or superseded" />
                    </Field>
                    <ul className="divide-y divide-border rounded-md border border-border bg-surface">
                      {plan.tasks.map((t, idx) => (
                        <li key={t.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]">
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">T-{t.taskNo} · {t.title}</p>
                            <p className="truncate text-[11.5px] text-muted">
                              {t.status}{t.dependsOnTaskNo ? ` · waits on T-${t.dependsOnTaskNo}` : ""}
                            </p>
                          </div>
                          {!t.canDelete ? (
                            <span className="shrink-0 text-[11.5px] font-medium text-danger-text">No permission to delete</span>
                          ) : idx > 0 ? (
                            <span className="shrink-0 text-[11.5px] text-muted">Delete T-{plan.tasks[0].taskNo} first</span>
                          ) : (
                            <AppButton size="sm" variant="destructive" isLoading={busyKey === `task:${t.id}`} disabled={Boolean(busyKey) || !itemReason.trim()} onClick={() => runStep(`task:${t.id}`, () => deleteLiaisonTask(t.id, itemReason.trim()), `T-${t.taskNo} deleted`)}>
                              Delete next
                            </AppButton>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Step 4: Milestone stages (reverse dependency & sequence order) */}
              <div className={`rounded-lg border p-3 ${activeStep === 4 ? "border-primary/40 bg-primary/[0.03]" : "border-border bg-surface"}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13.5px] font-semibold text-heading">4. Milestone stages — downstream first ({plan.stages.length})</p>
                  {stepBadge(4, plan.stages.length)}
                </div>
                {activeStep === 4 && (
                  <div className="mt-2 space-y-2">
                    <Field label="Reason for removing stages">
                      <input className={fieldClass} value={itemReason} onChange={(e) => setItemReason(e.target.value)} placeholder="Milestone deleted" />
                    </Field>
                    <ul className="divide-y divide-border rounded-md border border-border bg-surface">
                      {plan.stages.map((s, idx) => (
                        <li key={s.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]">
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">Stage {s.seq} · {s.name}</p>
                            <p className="truncate text-[11.5px] text-muted">
                              {s.status}{s.dependsOnSeqs.length ? ` · depends on stage ${s.dependsOnSeqs.join(", ")}` : ""}
                            </p>
                          </div>
                          {!s.canDelete ? (
                            <span className="shrink-0 text-[11.5px] font-medium text-danger-text">No stage delete permission</span>
                          ) : idx > 0 ? (
                            <span className="shrink-0 text-[11.5px] text-muted">Delete stage {plan.stages[0].seq} first</span>
                          ) : (
                            <AppButton size="sm" variant="destructive" isLoading={busyKey === `stage:${s.id}`} disabled={Boolean(busyKey) || !itemReason.trim()} onClick={() => runStep(`stage:${s.id}`, () => deleteLiaisonStage(s.id, itemReason.trim(), { allowDone: true }), `Stage ${s.seq} removed`)}>
                              Delete next
                            </AppButton>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Step 5: Delete milestone */}
              <div className={`rounded-lg border p-3 ${activeStep === 5 ? "border-danger-border bg-danger-soft/30" : "border-border bg-surface"}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13.5px] font-semibold text-heading">5. Delete milestone ({caseNo})</p>
                  {stepBadge(5, 1)}
                </div>
                {activeStep === 5 && (
                  <div className="mt-2 space-y-2.5">
                    <Field label="Reason for deleting milestone" required>
                      <input className={fieldClass} value={caseReason} onChange={(e) => setCaseReason(e.target.value)} placeholder="Duplicate or dropped before submission" />
                    </Field>
                    {!plan.canDeleteCase ? (
                      <p className="text-[12.5px] font-medium text-danger-text">Your role does not have permission to delete milestones.</p>
                    ) : (
                      <div className="flex justify-end">
                        <AppButton
                          variant="destructive"
                          isLoading={busyKey === "case"}
                          disabled={Boolean(busyKey) || !caseReason.trim()}
                          onClick={async () => {
                            setBusyKey("case");
                            setError(null);
                            try {
                              const res = await deleteLiaisonCase(caseId, caseReason.trim());
                              if (!res.success) return setError(res.error);
                              toast.success(`Milestone ${caseNo} moved to recycle bin`);
                              setOpen(false);
                              router.push("/liaison/milestones");
                              router.refresh();
                            } finally {
                              setBusyKey(null);
                            }
                          }}
                        >
                          Delete milestone permanently to bin
                        </AppButton>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <AppButton type="button" variant="secondary" disabled={Boolean(busyKey)} onClick={() => setOpen(false)}>Close</AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Plans the stage dates again from the template, start date and working days in Settings. */
export function ReplanButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <AppButton
      variant="outline"
      disabled={pending}
      leftIcon={<CalendarClock className="h-4 w-4" />}
      onClick={async () => {
        const why = await promptAction({
          title: "Plan the stage dates again?",
          description: "Planned dates are worked out again from the template, the milestone start date and the working days in Settings. Status, actual dates and approvals stay.",
          label: "Reason",
          placeholder: "MHADA letter went out a week late",
          confirmLabel: "Re-plan dates",
        });
        if (!why) return;
        start(async () => {
          const res = await replanLiaisonCase(id, why);
          if (!res.success) return void toast.error(res.error);
          toast.success(`${res.data.stages} stage${res.data.stages === 1 ? "" : "s"} moved · target ${fmtDate(res.data.target_date)}`);
          router.refresh();
        });
      }}
    >
      Re-plan dates
    </AppButton>
  );
}

export function CaseStatusSelect({ id, status, canClose, openStages, openTasks, statuses }: { id: string; status: string; canClose: boolean; openStages: number; openTasks: number; statuses?: { name: string; category: string }[] }) {
  // Options come from Liaison masters; a finishing status ("Done" category) needs the close right.
  const master = statuses && statuses.length ? statuses : CASE_STATUSES.map((n) => ({ name: n, category: n === "Closed" ? "Done" : n === "Dropped" ? "Dropped" : "Open" }));
  const isClosing = (v: string) => v === "Closed" || v === "Dropped" || master.find((m) => m.name === v)?.category === "Done";
  const options = master.filter((m) => canClose || !isClosing(m.name) || m.name === status).map((m) => m.name);
  if (status && !options.includes(status)) options.unshift(status);
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <select
      aria-label="Milestone status"
      className={`${fieldClass.replace("w-full", "")} w-auto min-w-[128px] max-w-[180px] pr-7 text-sm font-medium`}
      value={status}
      disabled={pending}
      onChange={async (e) => {
        const v = e.target.value;
        let reason: string | undefined;
        if (isClosing(v)) {
          const open = [openStages ? `${openStages} stage${openStages > 1 ? "s are" : " is"} not done` : null, openTasks ? `${openTasks} task${openTasks > 1 ? "s are" : " is"} still open` : null].filter(Boolean).join(" and ");
          const r = await promptAction({
            title: `Mark this milestone ${v.toLowerCase()}?`,
            description: open ? `${open[0].toUpperCase()}${open.slice(1)}. They stay as they are.` : "Every stage is finished.",
            label: "Reason",
            confirmLabel: v === "Dropped" ? "Drop milestone" : `Mark ${v.toLowerCase()}`,
            tone: v === "Dropped" || open ? "danger" : "default",
          });
          if (!r) return;
          reason = r;
        }
        start(async () => {
          const res = await updateLiaisonCaseStatus(id, v, reason);
          if (!res.success) return void toast.error(res.error);
          toast.success(`Case marked ${v.toLowerCase()}`);
          router.refresh();
        });
      }}
    >
      {options.map((s) => (
        <option key={s}>{s}</option>
      ))}
    </select>
  );
}

type StageRow = CaseDetail["stages"][number];

function StageDialog({
  caseId,
  caseStart,
  caseEnd,
  parentMin,
  parentEnd,
  parentLabel,
  extPolicy,
  phase,
  stage,
  stages,
  lookups,
  canPlan,
  canRecord,
  onClose,
}: {
  caseId: string;
  caseStart?: string;
  caseEnd?: string;
  /** First day a stage may start, and the parent's end it comes from. */
  parentMin?: string;
  parentEnd?: string;
  parentLabel?: string;
  extPolicy?: { settings: LiaisonExtendedSettings; hasCustomWorkflow: boolean };
  /** Where the milestone stands with its first approval. */
  phase: MilestonePhase;
  stage: StageRow | null;
  stages: StageRow[];
  lookups: LiaisonLookups;
  canPlan: boolean;
  canRecord: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  // A milestone in strict order (each stage waits on the one before) keeps it: a new stage waits on the last one.
  const bySeq = [...stages].sort((a, b) => a.seq - b.seq);
  const strict = bySeq.length > 1 && bySeq.every((x, i) => i === 0 || (x.depends_on_stage_ids || []).includes(bySeq[i - 1].id));
  const last = bySeq[bySeq.length - 1];
  const defaultNewDeps = strict && last ? [last.id] : [];
  const defaultNewStart =
    stages.length === 0
      ? str(caseStart)
      : defaultNewDeps.length && last?.planned_end
        ? computeStartAfterDate([str(last.planned_end)])
        : "";
  const initStart = stage ? str(stage.planned_start) : defaultNewStart;
  const initEnd = str(stage?.planned_end);
  const initDur = stage?.duration_days
    ? String(stage.duration_days)
    : initStart && initEnd && initEnd >= initStart
      ? String(computeInclusiveDurationDays(initStart, initEnd) || "")
      : "";
  const initial = {
    name: str(stage?.name),
    responsible_party: str(stage?.responsible_party),
    authority_id: str(stage?.authority_id),
    planned_start: initStart,
    planned_end: initEnd,
    duration_days: initDur,
    actual_start: str(stage?.actual_start),
    actual_end: str(stage?.actual_end),
    is_milestone: Boolean(stage?.is_milestone),
    needs_approval: Boolean(stage?.needs_approval),
    remarks: str(stage?.remarks),
    owner_id: str(stage?.owner_id),
    depends_on_stage_ids: stage ? stage.depends_on_stage_ids || [] : defaultNewDeps,
  };
  // Stages this one can wait on: any other stage of the case.
  const others = stages.filter((x) => x.id !== stage?.id);
  const [f, setF] = useState(initial);
  const stageChanges: FieldChange[] = stage
    ? [
        { label: "Name", from: initial.name, to: f.name },
        { label: "Stage owner", from: lookups.people.find((p) => p.id === initial.owner_id)?.name, to: lookups.people.find((p) => p.id === f.owner_id)?.name },
        { label: "Responsibility", from: initial.responsible_party, to: f.responsible_party },
        { label: "Authority", from: lookups.authorities.find((a) => a.id === initial.authority_id)?.name, to: lookups.authorities.find((a) => a.id === f.authority_id)?.name },
        { label: "Plan start", from: fmtDate(initial.planned_start), to: fmtDate(f.planned_start) },
        { label: "Plan end", from: fmtDate(initial.planned_end), to: fmtDate(f.planned_end) },
        { label: "Actual start", from: fmtDate(initial.actual_start), to: fmtDate(f.actual_start) },
        { label: "Actual end", from: fmtDate(initial.actual_end), to: fmtDate(f.actual_end) },
        { label: "Needs approval", from: initial.needs_approval ? "Yes" : "No", to: f.needs_approval ? "Yes" : "No" },
      ]
    : [];
  const changes = describeChanges(stageChanges);
  const [reason, setReason] = useAutoReason(changes);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [extending, setExtending] = useState(false);
  const [extDate, setExtDate] = useState("");
  const [extReason, setExtReason] = useState("");
  const [extBusy, setExtBusy] = useState(false);
  const stageExtInfo = stage ? extractDateExtension(stage) : null;
  const isStageExtended = Boolean(stageExtInfo?.isExtended);
  const isClosedStage = stage?.status === "Done" || stage?.status === "Skipped";
  const planMoved = !isStageExtended && !!stage && ((!!initial.planned_start && f.planned_start !== initial.planned_start) || (!!initial.planned_end && f.planned_end !== initial.planned_end));
  const todayStr = todayIST();
  const curPlanEnd = str(stage?.planned_end);
  const minExtPlan = curPlanEnd && curPlanEnd >= todayStr ? addDaysCalendar(curPlanEnd, 1) : todayStr;
  const origPlanCompare = stageExtInfo?.originalEndDate || curPlanEnd || todayStr;
  const extPreviewDays = extDate ? Math.max(0, diffDaysCalendar(origPlanCompare, extDate)) : null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    let confirmBoundary = false;
    let boundaryRemark = reason.trim();
    if (canPlan && !isStageExtended) {
      const stageLabel = stage ? `Stage ${stage.seq}${f.name ? ` (${f.name})` : ""}` : f.name || "New stage";
      const datesChanged = f.planned_start !== initial.planned_start || f.planned_end !== initial.planned_end;
      if (datesChanged && parentMin && parentEnd && ((f.planned_start && f.planned_start < parentMin) || (f.planned_end && f.planned_end < parentMin))) {
        await confirmAction(
          buildParentFloorAlertOptions({
            stageLabel,
            stageDate: f.planned_start && f.planned_start < parentMin ? f.planned_start : f.planned_end,
            parentLabel: parentLabel || "Parent milestone",
            parentEnd,
            minStart: parentMin,
          })
        );
        setF((p) => ({
          ...p,
          planned_start: initial.planned_start,
          planned_end: initial.planned_end,
          duration_days: initial.duration_days,
        }));
        return;
      }
      const check = evaluateMilestoneBoundary(caseStart, caseEnd, [
        { planned_start: f.planned_start || null, planned_end: f.planned_end || null, status: stage?.status || "Not started" },
      ]);
      if (check.exceedsStart || check.exceedsEnd) {
        const gov = resolveLiaisonExtensionGovernance(
          check.maxExtensionDays,
          { ...(extPolicy?.settings || DEFAULT_EXTENDED_SETTINGS), ...(phase === "approved" ? {} : { require_extension_approval: false }) },
          Boolean(extPolicy?.hasCustomWorkflow)
        );
        const ok = await confirmAction(
          buildBoundaryConfirmOptions({
            exceedsStart: check.exceedsStart,
            exceedsEnd: check.exceedsEnd,
            stageLabel,
            stageStart: f.planned_start,
            stageEnd: f.planned_end,
            milestoneStart: caseStart,
            milestoneEnd: caseEnd,
            nextMilestoneStart: check.minStageStart,
            nextMilestoneEnd: check.maxStageEnd,
            requiresWorkflow: gov.requiresWorkflow,
            reasonSummary: gov.reasonSummary,
          })
        );
        if (!ok) {
          setF((p) => ({
            ...p,
            planned_start: initial.planned_start,
            planned_end: initial.planned_end,
            duration_days: initial.duration_days,
          }));
          return;
        }
        confirmBoundary = true;
        if (!boundaryRemark) {
          boundaryRemark = buildBoundaryRemarkText({
            exceedsStart: check.exceedsStart,
            exceedsEnd: check.exceedsEnd,
            stageLabel,
            milestoneStart: caseStart,
            milestoneEnd: caseEnd,
            nextMilestoneStart: check.minStageStart,
            nextMilestoneEnd: check.maxStageEnd,
          });
        }
      }
    }

    const payload: StageInput = {};
    if (canPlan) {
      Object.assign(payload, {
        name: f.name,
        responsible_party: f.responsible_party,
        authority_id: f.authority_id,
        planned_start: f.planned_start,
        planned_end: f.planned_end,
        duration_days: f.duration_days ? Number(f.duration_days) : null,
        is_milestone: f.is_milestone,
        needs_approval: f.needs_approval,
        owner_id: f.owner_id,
        depends_on_stage_ids: f.depends_on_stage_ids,
        confirm_boundary_extension: confirmBoundary,
        boundary_reason: boundaryRemark || null,
      });
    }
    if (canRecord && stage) Object.assign(payload, { actual_start: f.actual_start, actual_end: f.actual_end, remarks: f.remarks });
    start(async () => {
      const res = stage ? await editLiaisonStage(stage.id, payload, boundaryRemark || reason) : await addLiaisonStage(caseId, payload);
      if (!res.success) return setError(res.error);
      const moved = stage && "moved" in res.data ? Number(res.data.moved) : 0;
      const pendingApr = "pending_approval" in res.data && Boolean(res.data.pending_approval);
      toast.success(
        pendingApr
          ? "Boundary change submitted for approval. Milestone dates stay unchanged until approved."
          : `${stage ? "Stage saved" : "Stage added"}${moved ? `. ${moved} later stage${moved === 1 ? "" : "s"} moved to start after it` : ""}`
      );
      onClose();
      router.refresh();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{stage ? `Edit stage ${stage.seq}` : "Add stage"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3" noValidate>
          {error && <InlineAlert tone="danger">{error}</InlineAlert>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Stage" required className="sm:col-span-2">
              <input className={fieldClass} value={f.name} disabled={!canPlan} onChange={(e) => setF((p) => ({ ...p, name: e.target.value }))} placeholder="Joint inspection and measurement" />
            </Field>
            <Field label="Stage owner" hint="The person answerable for this stage">
              <select className={fieldClass} value={f.owner_id} disabled={!canPlan} onChange={(e) => setF((p) => ({ ...p, owner_id: e.target.value }))}>
                {opts(
                  lookups.people.map((p) => ({ id: p.id, label: p.name })),
                  "No owner yet"
                )}
              </select>
            </Field>
            <Field label="Responsibility">
              <input className={fieldClass} value={f.responsible_party} disabled={!canPlan} onChange={(e) => setF((p) => ({ ...p, responsible_party: e.target.value }))} placeholder="MTNL + Applicant" />
            </Field>
            <Field label="Authority">
              <select className={fieldClass} value={f.authority_id} disabled={!canPlan} onChange={(e) => setF((p) => ({ ...p, authority_id: e.target.value }))}>
                {opts(lookups.authorities.map((a) => ({ id: a.id, label: a.name })), "None")}
              </select>
            </Field>
            <div className="grid gap-3 sm:col-span-2 sm:grid-cols-3">
              <Field label={isStageExtended ? "Original start" : "Planned start"} hint={f.depends_on_stage_ids.length ? "Chained from predecessor" : undefined}>
                <input
                  type="date"
                  min={parentMin || undefined}
                  className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-60`}
                  value={isStageExtended ? (stageExtInfo?.originalStartDate || f.planned_start) : f.planned_start}
                  disabled={!canPlan || isStageExtended || f.depends_on_stage_ids.length > 0}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setF((p) => {
                      const dur = p.duration_days !== "" ? Math.floor(Number(p.duration_days)) : null;
                      const nextEnd = nextStart && dur !== null && dur >= 0 ? computeInclusiveEndDate(nextStart, dur) : p.planned_end;
                      const calcDur = nextStart && nextEnd && nextEnd >= nextStart ? computeInclusiveDurationDays(nextStart, nextEnd) : null;
                      return { ...p, planned_start: nextStart, planned_end: nextEnd, duration_days: calcDur !== null ? String(calcDur) : p.duration_days };
                    });
                  }}
                />
              </Field>
              <Field label="Duration (days)" hint="End = Start + Days (next-day count)">
                <input
                  type="number"
                  min={0}
                  step={1}
                  className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-60`}
                  value={f.duration_days}
                  disabled={!canPlan || isStageExtended}
                  placeholder="e.g. 15"
                  onChange={(e) => {
                    const raw = e.target.value;
                    const dur = raw !== "" ? Math.floor(Number(raw)) : -1;
                    setF((p) => {
                      const baseStart = p.planned_start || str(caseStart) || todayIST();
                      if (dur >= 0) {
                        return {
                          ...p,
                          planned_start: baseStart,
                          duration_days: String(dur),
                          planned_end: computeInclusiveEndDate(baseStart, dur),
                        };
                      }
                      return { ...p, duration_days: raw };
                    });
                  }}
                />
              </Field>
              <Field label={isStageExtended ? "Original end" : "Planned end"}>
                <input
                  type="date"
                  className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-60`}
                  value={isStageExtended ? (stageExtInfo?.originalEndDate || f.planned_end) : f.planned_end}
                  min={f.planned_start || parentMin || undefined}
                  disabled={!canPlan || isStageExtended}
                  onChange={(e) => {
                    const nextEnd = e.target.value;
                    setF((p) => {
                      const baseStart = p.planned_start || str(caseStart);
                      const calcDur = baseStart && nextEnd && nextEnd >= baseStart ? computeInclusiveDurationDays(baseStart, nextEnd) : null;
                      return { ...p, planned_start: baseStart || p.planned_start, planned_end: nextEnd, duration_days: calcDur !== null ? String(calcDur) : p.duration_days };
                    });
                  }}
                />
              </Field>
            </div>
            {stage && (
              <>
                <Field label="Actual start">
                  <input type="date" className={fieldClass} value={f.actual_start} max={todayIST()} disabled={!canRecord} onChange={(e) => setF((p) => ({ ...p, actual_start: e.target.value }))} />
                </Field>
                <Field label="Actual end" hint={stage.status === "Done" ? undefined : "Set when the stage is done"}>
                  <input type="date" className={fieldClass} value={f.actual_end} max={todayIST()} min={f.actual_start || undefined} disabled={!canRecord} onChange={(e) => setF((p) => ({ ...p, actual_end: e.target.value }))} />
                </Field>
                <Field label="Remarks" className="sm:col-span-2">
                  <textarea className={`${fieldClass} h-20 resize-none py-2`} value={f.remarks} disabled={!canRecord} onChange={(e) => setF((p) => ({ ...p, remarks: e.target.value }))} />
                </Field>
              </>
            )}
          </div>
          {others.length > 0 && (
            <fieldset className="space-y-1.5" disabled={!canPlan}>
              <legend className="text-[13px] font-medium text-foreground">Depends on</legend>
              <p className="text-[12.5px] text-muted">This stage can start only after the ticked stages are done. If one of them ends late, this stage moves later by the same days.</p>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {others.map((o) => {
                  const stageNodes = stages.map((st) => ({ key: st.id, depends_on_keys: st.depends_on_stage_ids || [] }));
                  const downstream = stage ? getDownstreamStageKeys(stageNodes, stage.id) : new Set<string>();
                  const wouldCycle =
                    Boolean(stage) &&
                    !f.depends_on_stage_ids.includes(o.id) &&
                    (downstream.has(o.id) || wouldCreateStageCycle(stageNodes, stage!.id, [...f.depends_on_stage_ids, o.id]));
                  return (
                    <label key={o.id} className={`flex items-center gap-2 text-[13.5px] ${wouldCycle ? "cursor-not-allowed opacity-50" : ""}`}>
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        disabled={wouldCycle}
                        checked={f.depends_on_stage_ids.includes(o.id)}
                        onChange={(e) => {
                          const nextDeps = e.target.checked ? [...f.depends_on_stage_ids, o.id] : f.depends_on_stage_ids.filter((x) => x !== o.id);
                          const predEnds = nextDeps
                            .map((id) => stages.find((st) => st.id === id))
                            .filter((st): st is StageRow => Boolean(st && st.status !== "Skipped"))
                            .map((st) => (st.status === "Done" ? st.actual_end || st.planned_end : st.planned_end))
                            .filter((d): d is string => Boolean(d));
                          setF((p) => {
                            if (!predEnds.length) return { ...p, depends_on_stage_ids: nextDeps };
                            const nextStart = computeStartAfterDate(predEnds);
                            const dur = p.duration_days ? Math.floor(Number(p.duration_days)) : computeInclusiveDurationDays(p.planned_start, p.planned_end);
                            const nextEnd = nextStart && dur && dur >= 1 ? computeInclusiveEndDate(nextStart, dur) : p.planned_end;
                            return { ...p, depends_on_stage_ids: nextDeps, planned_start: nextStart || p.planned_start, planned_end: nextEnd };
                          });
                        }}
                      />
                      <span className="min-w-0 truncate">
                        {o.seq}. {o.name}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}
          {canPlan && (
            <div className="flex flex-wrap gap-4 text-[13.5px]">
              <label className="flex items-center gap-2">
                <input type="checkbox" className="h-4 w-4" checked={f.is_milestone} onChange={(e) => setF((p) => ({ ...p, is_milestone: e.target.checked }))} /> Milestone
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" className="h-4 w-4" checked={f.needs_approval} onChange={(e) => setF((p) => ({ ...p, needs_approval: e.target.checked }))} /> Needs approval before done
              </label>
            </div>
          )}
          {isStageExtended && stageExtInfo && (
            <div className="rounded-lg border border-warning-border bg-warning-soft/35 p-3 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-warning-text">Extended schedule</span>
                <span className="rounded border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[11px] font-semibold text-warning-text tabular-nums">
                  Extended by +{stageExtInfo.extendedDays} {stageExtInfo.extendedDays === 1 ? "day" : "days"}
                </span>
              </div>
              <div className="text-muted">
                Extended start: <strong className="text-foreground">{stageExtInfo.extendedStartDate ? fmtDate(stageExtInfo.extendedStartDate) : "—"}</strong> ·
                Extended plan end: <strong className="text-warning-text">{stageExtInfo.extendedEndDate ? fmtDate(stageExtInfo.extendedEndDate) : "—"}</strong>
              </div>
            </div>
          )}
          {canPlan && stage && !isClosedStage && phase === "approved" && (
            <div className="space-y-2.5 border-t border-border pt-2.5">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none text-[13px] font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={extending}
                  onChange={(e) => {
                    const chk = e.target.checked;
                    setExtending(chk);
                    if (chk) setExtDate(minExtPlan);
                    else { setExtDate(""); setExtReason(""); }
                  }}
                  className="h-4 w-4 rounded border-border accent-primary shrink-0"
                />
                <span>Extend plan end</span>
              </label>
              {extending && (
                <div className="rounded-lg border border-warning-border bg-warning-soft/35 p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted">New extended start date</span>
                    <span className="font-medium text-foreground tabular-nums">{fmtDate(todayStr)} (Today)</span>
                  </div>
                  <Field label="Extended plan end" required>
                    <input type="date" className={fieldClass} min={minExtPlan} value={extDate} onChange={(e) => setExtDate(e.target.value)} />
                  </Field>
                  <Field label="Reason (optional)">
                    <input className={fieldClass} value={extReason} onChange={(e) => setExtReason(e.target.value)} placeholder="Why is the stage plan end extending?" />
                  </Field>
                  {extPreviewDays !== null && (
                    <p className="text-[11.5px] font-medium text-warning-text tabular-nums">
                      Will extend by +{extPreviewDays} {extPreviewDays === 1 ? "day" : "days"} vs original ({origPlanCompare ? fmtDate(origPlanCompare) : "today"})
                    </p>
                  )}
                  <div className="flex justify-end gap-2">
                    <AppButton type="button" size="sm" variant="ghost" disabled={extBusy} onClick={() => { setExtending(false); setExtDate(""); setExtReason(""); }}>Cancel</AppButton>
                    <AppButton
                      type="button"
                      size="sm"
                      variant="primary"
                      disabled={!extDate || extBusy}
                      onClick={async () => {
                        setExtBusy(true);
                        try {
                          const res = await extendLiaisonStagePlanEnd(stage.id, extDate, extReason);
                          if (!res.success) return setError(res.error);
                          toast.success(res.data.message || "Stage plan end extended");
                          onClose();
                          router.refresh();
                        } finally {
                          setExtBusy(false);
                        }
                      }}
                    >
                      {extBusy ? "Saving…" : "Extend date"}
                    </AppButton>
                  </div>
                </div>
              )}
            </div>
          )}
          {stage && (changes || planMoved) && <ReasonField value={reason} onChange={setReason} required={planMoved} />}
          <DialogFooter className="gap-2">
            <AppButton type="button" variant="secondary" onClick={onClose}>Cancel</AppButton>
            <AppButton type="submit" isLoading={pending}>{stage ? "Save" : "Add stage"}</AppButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function StageList({ detail, canAddTask, lookups }: { detail: CaseDetail; canAddTask?: boolean; lookups: LiaisonLookups }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<StageRow | "new" | null>(null);
  const today = todayIST();
  const caseId = detail.case.id;
  const projectId = detail.case.project_id;
  const currentId = detail.stages.find((s) => s.status !== "Done" && s.status !== "Skipped")?.id;
  const canPlan = detail.can_update_stage;
  const canRecord = detail.can_update_stage;
  const canAddStage = detail.can_add_stage;
  const canDeleteStage = detail.can_delete_stage;

  // "Add stage" in the milestone header links here with ?add=stage, which opens the same dialog.
  useEffect(() => {
    if (!canAddStage) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("add") !== "stage") return;
    setEditing("new");
    url.searchParams.delete("add");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, [canAddStage]);
  useEffect(() => {
    if (!canAddStage) return;
    const open = () => setEditing("new");
    window.addEventListener("liaison:add-stage", open);
    return () => window.removeEventListener("liaison:add-stage", open);
  }, [canAddStage]);

  const act = (id: string, patch: { status?: string; approve?: boolean }, msg: string) =>
    start(async () => {
      const res = await updateLiaisonStage(id, patch);
      if (!res.success) return void showActionError(res.error);
      toast.success(msg);
      router.refresh();
    });

  async function setStatus(s: StageRow, status: string) {
    if (status === "Done") {
      const earlier = detail.stages.filter((x) => x.seq < s.seq && x.status !== "Done" && x.status !== "Skipped");
      if (earlier.length) {
        const ok = await confirmAction({
          title: `Mark stage ${s.seq} done before earlier stages?`,
          description: `Stage${earlier.length > 1 ? "s" : ""} ${earlier.map((x) => x.seq).join(", ")} ${earlier.length > 1 ? "are" : "is"} not done yet.`,
          confirmLabel: "Mark done anyway",
        });
        if (!ok) return router.refresh();
      }
    }
    act(s.id, { status }, `Stage ${s.seq} set to ${status.toLowerCase()}`);
  }

  async function move(s: StageRow, dir: "up" | "down") {
    start(async () => {
      const res = await moveLiaisonStage(s.id, dir);
      if (!res.success) return void toast.error(res.error);
      toast.success(`Stage ${s.seq} moved ${dir}`);
      router.refresh();
    });
  }

  async function remove(s: StageRow) {
    const why = await promptAction({ title: `Remove stage ${s.seq}?`, description: `"${s.name}" leaves the plan. This is kept in the milestone history.`, label: "Reason", tone: "danger", confirmLabel: "Remove stage" });
    if (!why) return;
    start(async () => {
      const res = await deleteLiaisonStage(s.id, why);
      if (!res.success) return void toast.error(res.error);
      toast.success("Stage removed");
      router.refresh();
    });
  }

  // Timeline bars: every stage on one scale, from the earliest start to the latest end, with today marked.
  const spanStart = detail.stages.map((x) => x.planned_start).filter(Boolean).sort()[0] || null;
  const spanEnd = detail.stages.flatMap((x) => [x.planned_end, x.actual_end]).filter(Boolean).sort().slice(-1)[0] || null;
  const dayNo = (v: string) => Date.parse(`${v.slice(0, 10)}T00:00:00Z`) / 86400000;
  const spanDays = spanStart && spanEnd ? Math.max(1, dayNo(spanEnd) - dayNo(spanStart)) : 0;
  const pos = (v: string) => Math.min(100, Math.max(0, ((dayNo(v) - dayNo(spanStart as string)) / spanDays) * 100));
  const todayPos = spanDays && spanStart && today >= spanStart && today <= (spanEnd as string) ? pos(today) : null;

  return (
    <>
      {!detail.stages.length && <p className="mb-3 text-[13.5px] text-muted">No stages yet.{canPlan ? " Add the steps this approval goes through." : ""}</p>}
      <ol className="relative">
        {detail.stages.map((s, i) => {
          const closed = s.status === "Done" || s.status === "Skipped";
          const late = !closed && s.planned_end && s.planned_end < today;
          const isCurrent = s.id === currentId;
          const needsApproval = s.needs_approval || detail.approval_mandatory;
          const waitingApproval = needsApproval && !s.approved_at;
          const tasks = detail.tasks.filter((t) => t.stage_id === s.id);
          const last = i === detail.stages.length - 1;
          const deps = detail.stages.filter((x) => s.depends_on_stage_ids.includes(x.id));
          const waitingOn = closed ? [] : deps.filter((x) => x.status !== "Done" && x.status !== "Skipped");
          return (
            <li key={s.id} id={`liaison-stage-${s.id}`} className="relative flex scroll-mt-24 gap-3 pb-4">
              {!last && <span aria-hidden className={`absolute left-[13px] top-7 bottom-0 w-px ${closed ? "bg-[var(--status-closed)]" : "bg-border"}`} />}
              <span
                aria-hidden
                className={`relative z-[1] mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[12px] font-semibold tabular-nums ${isCurrent ? "ring-2 ring-primary/40" : ""} ${late && !closed ? "border-2" : ""}`}
                style={stageStepColors(late && !closed ? "late" : closed ? "done" : "todo", s.status).badge}
              >
                {s.seq}
              </span>
              <div className={`min-w-0 flex-1 rounded-xl border p-3 ${isCurrent ? "border-primary/40 bg-primary/[0.03]" : late ? "border-danger-border" : "border-border"}`}>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className={`text-[14px] font-semibold ${closed ? "text-muted" : "text-foreground"}`}>
                      <span className={closed ? "line-through" : undefined}>{s.name}</span>
                      {isCurrent && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[11.5px] font-medium text-primary">Now</span>}
                      {s.is_milestone && <span className="ml-2 text-[12px] font-normal text-accent-soft-text">Milestone</span>}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted">
                      {s.owner_name ? <span className="font-medium text-foreground">{s.owner_name}</span> : null}
                      {s.owner_name && " · "}
                      {[s.responsible_party, s.authority_name].filter(Boolean).join(" · ")}
                      {(s.responsible_party || s.authority_name) && " · "}
                      {s.actual_end ? (
                        `Done ${fmtDate(s.actual_end)}${s.planned_end ? ` (plan ${fmtDate(s.planned_end)})` : ""}`
                      ) : s.planned_start ? (
                        <>
                          <span>{fmtDate(s.planned_start)} –</span>
                          <DueDateCell value={s.planned_end} done={closed} extension={extractDateExtension(s)} />
                          {s.duration_days ? <span className="tabular-nums text-subtle">({s.duration_days}d)</span> : null}
                        </>
                      ) : (
                        "Not scheduled"
                      )}
                      {s.actual_start && !s.actual_end ? ` · Started ${fmtDate(s.actual_start)}` : ""}
                      {late ? <span className="text-danger-text"> · Behind plan</span> : null}
                    </div>
                    {s.pending_boundary_dates && !closed && (
                      <p className="mt-0.5 text-[12.5px] text-warning-text">
                        Boundary extension pending approval ({String((s.pending_boundary_dates as Record<string, unknown>).requested_start || "")} to {String((s.pending_boundary_dates as Record<string, unknown>).requested_end || "")}). Milestone bounds remain locked until approved.
                      </p>
                    )}
                    {deps.length > 0 && (
                      <p className={`mt-0.5 text-[12.5px] ${waitingOn.length ? "text-warning-text" : "text-muted"}`}>
                        {waitingOn.length
                          ? `Waiting on ${waitingOn.map((x) => `stage ${x.seq}. ${x.name}`).join(", ")}`
                          : `After stage ${deps.map((x) => x.seq).join(", ")}`}
                      </p>
                    )}
                    {s.approved_at ? (
                      <p className="mt-0.5 text-[12.5px] text-success-text">
                        Approved {fmtDate(s.approved_at)}{s.approved_by_name ? ` by ${s.approved_by_name}` : ""}
                      </p>
                    ) : needsApproval && !closed && s.task_id ? (
                      <p className="mt-0.5 text-[12.5px] text-muted">{s.approver_name ? `${s.approver_name} signs it off` : "Signed off"} when it is done</p>
                    ) : needsApproval && !closed && !s.plan_status ? (
                      <p className="mt-0.5 text-[12.5px] text-warning-text">Needs approval before it is done</p>
                    ) : null}
                    {s.plan_status === "Pending" && !closed && (
                      <p className="mt-0.5 text-[12.5px] text-warning-text">Waiting for {s.approver_name || "approval"} to approve.</p>
                    )}
                    {s.plan_status === "Rejected" && !closed && (
                      <p className="mt-0.5 text-[12.5px] text-danger-text">
                        Sent back by {s.approver_name || "the approver"}: {s.plan_note || "no reason given"}
                      </p>
                    )}
                    {s.remarks ? <p className="mt-1 text-[12.5px] text-subtle">{s.remarks}</p> : null}
                    {s.plan_status === "Pending" && !closed && detail.can_stage_approve && s.approver_id === detail.me && (
                      <div className="mt-2">
                        <StageDecisionButtons stageId={s.id} name={s.name} compact />
                      </div>
                    )}
                  </div>
                  {spanDays > 0 && s.planned_start && s.planned_end ? (
                    <div className="hidden w-48 shrink-0 self-center lg:block" aria-label={`Planned ${fmtDate(s.planned_start)} to ${fmtDate(s.planned_end)}`}>
                      <div className="relative h-2 rounded-full bg-sunken">
                        <div
                          className={`absolute inset-y-0 rounded-full ${closed ? "bg-[var(--status-closed)]" : late ? "bg-[var(--status-behind)]" : "bg-primary/45"}`}
                          style={{ left: `${pos(s.planned_start)}%`, width: `${Math.max(2, pos(s.planned_end) - pos(s.planned_start))}%` }}
                        />
                        {todayPos !== null && <div className="absolute -top-1 h-4 w-0.5 rounded bg-heading" style={{ left: `${todayPos}%` }} title="Today" />}
                      </div>
                    </div>
                  ) : null}
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {detail.can_stage_approve && waitingApproval && !closed && !s.task_id && !s.plan_status && (
                      <AppButton size="sm" variant="secondary" disabled={pending} leftIcon={<CheckCircle2 className="h-4 w-4" />} onClick={async () => { if (await confirmAction({ title: `Approve stage ${s.seq}?`, description: `"${s.name}" can then be marked done.`, confirmLabel: "Approve" })) act(s.id, { approve: true }, `Stage ${s.seq} approved`); }}>
                        Approve
                      </AppButton>
                    )}
                    {canRecord ? (
                      <select aria-label={`Status of stage ${s.seq}`} className={`${fieldClass} h-9 text-[13px] sm:h-8 sm:w-40`} value={s.status} disabled={pending} onChange={(e) => setStatus(s, e.target.value)}>
                        {(() => {
                          const names = detail.master_statuses?.length ? detail.master_statuses.map((m) => m.name) : [...STAGE_STATUSES];
                          return names.includes(s.status) ? names : [s.status, ...names];
                        })().map((x) => (
                          <option key={x} value={x} disabled={(x === "Done" && waitingApproval && s.status !== "Done") || (waitingOn.length > 0 && (x === "Done" || x === "In progress") && s.status !== x)}>
                            {waitingOn.length > 0 && (x === "Done" || x === "In progress") && s.status !== x
                              ? `${x} (waiting on stage ${waitingOn.map((w) => w.seq).join(", ")})`
                              : x === "Done" && waitingApproval && s.status !== "Done"
                                ? "Done (approve first)"
                                : x}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <StatusBadge status={s.status} />
                    )}
                    {(canPlan || canRecord || canDeleteStage) && (
                      <MoreMenu>
                        {(canPlan || canRecord) && (
                          <>
                            <MenuItem onClick={() => setEditing(s)}>
                              <Pencil className="h-4 w-4" aria-hidden /> Edit stage
                            </MenuItem>
                            {!closed && (
                              <>
                                <MenuItem disabled={pending || i === 0} onClick={() => move(s, "up")}>
                                  <ArrowUp className="h-4 w-4" aria-hidden /> Move up
                                </MenuItem>
                                <MenuItem disabled={pending || last} onClick={() => move(s, "down")}>
                                  <ArrowDown className="h-4 w-4" aria-hidden /> Move down
                                </MenuItem>
                              </>
                            )}
                          </>
                        )}
                        {canDeleteStage && !closed && (
                          <MenuItem danger disabled={pending} onClick={() => remove(s)}>
                            <Trash2 className="h-4 w-4" aria-hidden /> Remove stage
                          </MenuItem>
                        )}
                      </MoreMenu>
                    )}
                  </div>
                </div>

              </div>
            </li>
          );
        })}
      </ol>
      {canAddStage && (
        <AppButton variant="outline" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing("new")}>
          Add stage
        </AppButton>
      )}
      {editing && (
        <StageDialog
          caseId={caseId}
          caseStart={typeof detail.case.start_date === "string" ? detail.case.start_date : ""}
          caseEnd={typeof detail.case.end_date === "string" ? detail.case.end_date : typeof detail.case.target_date === "string" ? detail.case.target_date : ""}
          parentMin={detail.parent_case?.min_start || undefined}
          parentEnd={detail.parent_case?.end_date || undefined}
          parentLabel={detail.parent_case ? `${detail.parent_case.case_no} · ${detail.parent_case.title}` : undefined}
          extPolicy={detail.extension_policy}
          phase={milestonePhase(detail.case.approval_status)}
          stage={editing === "new" ? null : editing}
          stages={detail.stages}
          lookups={lookups}
          canPlan={editing === "new" ? canAddStage : canPlan}
          canRecord={canRecord}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

const ENTITY_LABEL: Record<string, string> = { case: "Milestone", stage: "Stage", letters: "Letter", documents: "Document", payments: "Payment", followups: "Visit", risks: "Risk" };

/** Who changed what on the case, its stages and registers, newest first. */
export function CaseHistory({ rows }: { rows: CaseHistoryRow[] }) {
  const [all, setAll] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!rows.length) return <p className="text-[13px] text-muted">No changes recorded yet.</p>;
  const shown = all ? rows : rows.slice(0, 15);
  return (
    <div>
      <ol className="space-y-2.5">
        {shown.map((r) => (
          <li key={r.id} className="flex flex-col gap-0.5 text-[13px] sm:flex-row sm:items-baseline sm:gap-3">
            <span className="shrink-0 tabular-nums text-[12px] text-muted sm:w-40">{mounted ? fmtDateTime(r.created_at) : ""}</span>
            <span className="min-w-0 text-foreground">
              <span className="font-medium">{r.actor_name || "Someone"}</span>
              {(() => {
                // "Case · case opened · Case" read twice: show the record type and label only when they add something.
                const entity = ENTITY_LABEL[r.entity_type] || r.entity_type;
                const action = r.action.toLowerCase();
                const showEntity = !action.startsWith(entity.toLowerCase());
                const showField = r.field_label && r.field_label.toLowerCase() !== entity.toLowerCase();
                return (
                  <>
                    {showEntity ? <span className="text-muted"> · {entity}</span> : null} · {action}
                    {showField ? <span className="text-subtle"> · {r.field_label}</span> : null}
                  </>
                );
              })()}
              {r.old_display || r.new_display ? (
                <span className="block text-[12.5px] text-subtle">
                  {r.old_display && r.old_display !== "—" ? `${r.old_display} → ` : ""}
                  {r.new_display || "—"}
                </span>
              ) : null}
              {r.reason ? <span className="block text-[12.5px] text-muted">Reason: {r.reason}</span> : null}
            </span>
          </li>
        ))}
      </ol>
      {rows.length > 15 && (
        <button type="button" className="mt-3 text-[13px] font-medium text-primary hover:underline" onClick={() => setAll((x) => !x)}>
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      )}
    </div>
  );
}

/** Header "Add stage": opens the same Add stage dialog as the Stages and their tasks panel. */
export function AddStageButton() {
  return (
    <button
      type="button"
      onClick={() => {
        document.getElementById("stages")?.scrollIntoView({ behavior: "smooth", block: "start" });
        window.dispatchEvent(new Event("liaison:add-stage"));
      }}
      className="inline-flex h-10 items-center gap-2 rounded-md border border-border bg-surface px-3 text-[14px] font-medium text-foreground hover:bg-surface-hover cursor-pointer sm:h-9"
    >
      <Plus className="h-4 w-4" /> Add stage
    </button>
  );
}
