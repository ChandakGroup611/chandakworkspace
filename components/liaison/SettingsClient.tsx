"use client";

import React, { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ArrowRight, Key, Pencil, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { saveLiaisonHolidayCalendar, saveLiaisonSettings } from "@/lib/actions/liaison";
import { archiveLiaisonWorkflow, saveLiaisonExtendedSettings, saveLiaisonWorkflow } from "@/lib/actions/liaison-daily";
import {
  DEFAULT_EXTENDED_SETTINGS,
  WEEKDAYS,
  type HolidayEntry,
  type LiaisonApprovalWorkflow,
  type LiaisonExtendedSettings,
  type LiaisonSettings,
  type WorkflowApproverType,
  type WorkflowTriggerType,
} from "@/lib/liaison/constants";
import { Card, Field, fieldClass, fmtDate, fmtDateTime } from "./bits";

function YesNo({ value, onChange, disabled, label }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex shrink-0 self-start overflow-hidden rounded-md border border-border sm:self-center">
      {[true, false].map((v) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={value === v}
          disabled={disabled}
          onClick={() => onChange(v)}
          className={`min-h-[44px] px-5 text-sm font-medium sm:min-h-[36px] ${
            value === v
              ? v
                ? "bg-success text-success-foreground font-semibold"
                : "bg-sunken text-foreground font-semibold ring-1 ring-inset ring-border"
              : "bg-surface text-muted hover:bg-surface-hover"
          } disabled:cursor-not-allowed`}
        >
          {v ? "Yes" : "No"}
        </button>
      ))}
    </div>
  );
}

export type HolidayImpact = { date: string; case_id: string; case_no: string; seq: number; name: string }[];

type SettingsSection = "approvals" | "workload" | "calendar" | "alerts" | "access";

const TRIGGER_LABELS: Record<WorkflowTriggerType, string> = {
  DUE_DATE_EXTENSION: "Due date extension",
  DAILY_SIGNOFF: "Daily work sign-off",
  TASK_COMPLETION: "Task completion",
};

const APPROVER_LABELS: Record<WorkflowApproverType, string> = {
  LIAISON_MANAGER: "Liaison manager",
  PROJECT_HEAD: "Project head",
  LIAISON_MANAGEMENT: "Management",
  SPECIFIC_USER: "Specific user",
};

export function SettingsClient({
  settings,
  extendedSettings = DEFAULT_EXTENDED_SETTINGS,
  workflows = [],
  canEdit,
  canManageAccess,
  impact = [],
  projects = [],
  people = [],
  emailReportsNode,
}: {
  settings: LiaisonSettings;
  extendedSettings?: LiaisonExtendedSettings;
  workflows?: LiaisonApprovalWorkflow[];
  canEdit: boolean;
  canManageAccess: boolean;
  impact?: HolidayImpact;
  projects?: { id: string; name: string }[];
  people?: { id: string; name: string; email?: string | null }[];
  emailReportsNode?: React.ReactNode;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [section, setSection] = useState<SettingsSection>("approvals");

  useEffect(() => {
    const syncFromHash = () => {
      const h = (typeof window !== "undefined" ? window.location.hash : "").replace(/^#/, "").toLowerCase();
      if (h === "email-reports" || h === "alerts") setSection("alerts");
      else if (h === "calendar" || h === "holidays") setSection("calendar");
      else if (h === "workload") setSection("workload");
      else if (h === "access" || h === "rbac") setSection("access");
      else if (h === "approvals") setSection("approvals");
    };
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);
  const [capacityInput, setCapacityInput] = useState(String(extendedSettings.user_capacity || 4));
  const [cutoffInput, setCutoffInput] = useState(extendedSettings.daily_cutoff || "18:30");
  const [selfMaxDaysInput, setSelfMaxDaysInput] = useState(String(extendedSettings.self_extend_max_days ?? 2));
  const [mgrMaxDaysInput, setMgrMaxDaysInput] = useState(String(extendedSettings.manager_extend_max_days ?? 10));

  const [wfEditing, setWfEditing] = useState<LiaisonApprovalWorkflow | "new" | null>(null);
  const [wfForm, setWfForm] = useState<{
    name: string;
    trigger_type: WorkflowTriggerType;
    project_id: string;
    steps: { approver_type: WorkflowApproverType; specific_user_id: string; step_label: string }[];
  }>({
    name: "",
    trigger_type: "DUE_DATE_EXTENSION",
    project_id: "",
    steps: [{ approver_type: "LIAISON_MANAGER", specific_user_id: "", step_label: "L1 · Liaison manager" }],
  });

  const save = (patch: Parameters<typeof saveLiaisonSettings>[0], msg: string) =>
    start(async () => {
      const res = await saveLiaisonSettings(patch);
      if (!res.success) return void toast.error(res.error);
      toast.success(msg);
      router.refresh();
    });

  const saveExt = (patch: Partial<LiaisonExtendedSettings>, msg: string) =>
    start(async () => {
      const res = await saveLiaisonExtendedSettings(patch);
      if (!res.success) return void toast.error(res.error);
      toast.success(msg);
      router.refresh();
    });

  function openWorkflowModal(wf: LiaisonApprovalWorkflow | "new") {
    if (wf === "new") {
      setWfForm({
        name: "",
        trigger_type: "DUE_DATE_EXTENSION",
        project_id: "",
        steps: [{ approver_type: "LIAISON_MANAGER", specific_user_id: "", step_label: "L1 · Liaison manager" }],
      });
    } else {
      setWfForm({
        name: wf.name,
        trigger_type: wf.trigger_type,
        project_id: wf.project_id || "",
        steps: wf.steps.length
          ? wf.steps.map((s) => ({
              approver_type: s.approver_type,
              specific_user_id: s.specific_user_id || "",
              step_label: s.step_label,
            }))
          : [{ approver_type: "LIAISON_MANAGER", specific_user_id: "", step_label: "L1 · Liaison manager" }],
      });
    }
    setWfEditing(wf);
  }

  function submitWorkflow(e: React.FormEvent) {
    e.preventDefault();
    if (!wfEditing) return;
    if (!wfForm.name.trim()) return void toast.error("Enter a workflow name.");
    start(async () => {
      const res = await saveLiaisonWorkflow(
        {
          name: wfForm.name.trim(),
          trigger_type: wfForm.trigger_type,
          project_id: wfForm.project_id || null,
          steps: wfForm.steps.map((s) => ({
            approver_type: s.approver_type,
            specific_user_id: s.approver_type === "SPECIFIC_USER" ? s.specific_user_id || null : null,
            step_label: s.step_label,
          })),
        },
        wfEditing === "new" ? undefined : wfEditing.id
      );
      if (!res.success) return void toast.error(res.error);
      toast.success(wfEditing === "new" ? "Workflow added" : "Workflow updated");
      setWfEditing(null);
      router.refresh();
    });
  }

  async function removeWorkflow(wf: LiaisonApprovalWorkflow) {
    const ok = await confirmAction({
      title: `Remove "${wf.name}"?`,
      description: "Pending requests already created keep their route; new requests use the remaining active workflow.",
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!ok) return;
    start(async () => {
      const res = await archiveLiaisonWorkflow(wf.id);
      if (!res.success) return void toast.error(res.error);
      toast.success("Workflow removed");
      router.refresh();
    });
  }

  async function setApproval(v: boolean) {
    if (v === settings.approval_mandatory) return;
    const ok = await confirmAction(
      v
        ? { title: "Make approval mandatory?", description: "Every milestone stage will need approval before it can be marked done. Open tasks without a reviewer will need one before they can be approved.", confirmLabel: "Make mandatory" }
        : { title: "Make approval optional?", description: "Only stages marked “needs approval” will need it. Approvals already given stay.", confirmLabel: "Make optional" },
    );
    if (ok) save({ approval_mandatory: v }, v ? "Approval is now mandatory" : "Approval is now optional");
  }

  const toggleDay = (d: number) => {
    const next = settings.weekly_off.includes(d) ? settings.weekly_off.filter((x) => x !== d) : [...settings.weekly_off, d];
    save({ weekly_off: next }, "Weekly off days saved");
  };

  const SECTIONS: { id: SettingsSection; label: string }[] = [
    { id: "approvals", label: "Approvals & workflows" },
    { id: "workload", label: "Workload & SLA" },
    { id: "calendar", label: "Working days & holidays" },
    { id: "alerts", label: "Alerts & email reports" },
    ...(canManageAccess ? [{ id: "access" as const, label: "Access & roles" }] : []),
  ];

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Settings sections" className="flex flex-wrap gap-1.5 border-b border-border pb-3">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={section === s.id}
            onClick={() => setSection(s.id)}
            className={`min-h-10 rounded-full border px-4 py-1.5 text-[13px] font-medium transition-colors sm:min-h-9 ${
              section === s.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-surface text-subtle hover:bg-surface-hover"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {section === "approvals" && (
        <div className="space-y-4">
          <Card title="Approval rules">
            <div className="divide-y divide-border">
              <div className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-foreground">Approval mandatory</p>
                  <p className="mt-0.5 text-[13px] text-muted">
                    {settings.approval_mandatory
                      ? "Every milestone stage needs approval before it is marked done."
                      : "Only stages marked “needs approval” go through approval."}
                  </p>
                </div>
                <YesNo label="Approval mandatory" value={settings.approval_mandatory} onChange={setApproval} disabled={!canEdit || pending} />
              </div>

              <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-foreground">Require approval on due date extension</p>
                  <p className="mt-0.5 text-[13px] text-muted">Due date extensions route through the configured extension workflow before dates update.</p>
                </div>
                <YesNo
                  label="Require approval on due date extension"
                  value={extendedSettings.require_extension_approval}
                  onChange={(v) => v !== extendedSettings.require_extension_approval && saveExt({ require_extension_approval: v }, "Extension approval policy saved")}
                  disabled={!canEdit || pending}
                />
              </div>

              <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-end sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-foreground">Day-based extension approval tiers</p>
                  <p className="mt-0.5 text-[13px] text-muted">
                    Up to {selfMaxDaysInput || 2} days: no approval. Up to {mgrMaxDaysInput || 10} days: L1 only. Above {mgrMaxDaysInput || 10} days: L1, then L2. L1 is the person&apos;s manager and L2 their level 2 manager, set in Users.
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-end gap-2.5">
                  <label className="flex flex-col gap-1 text-[12px] text-muted">
                    <span>Self max (days)</span>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      inputMode="numeric"
                      disabled={!canEdit || pending}
                      value={selfMaxDaysInput}
                      onChange={(e) => setSelfMaxDaysInput(e.target.value)}
                      className={`${fieldClass.replace("w-full", "w-20")} text-center tabular-nums`}
                      aria-label="Self approval max days"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[12px] text-muted">
                    <span>Manager max (days)</span>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      inputMode="numeric"
                      disabled={!canEdit || pending}
                      value={mgrMaxDaysInput}
                      onChange={(e) => setMgrMaxDaysInput(e.target.value)}
                      className={`${fieldClass.replace("w-full", "w-20")} text-center tabular-nums`}
                      aria-label="Manager approval max days"
                    />
                  </label>
                  {canEdit && (
                    <AppButton
                      size="sm"
                      variant="secondary"
                      disabled={pending}
                      onClick={() => {
                        const selfD = Math.max(0, Math.min(30, Number(selfMaxDaysInput || 2)));
                        const mgrD = Math.max(selfD, Math.min(90, Number(mgrMaxDaysInput || 10)));
                        setSelfMaxDaysInput(String(selfD));
                        setMgrMaxDaysInput(String(mgrD));
                        saveExt(
                          { self_extend_max_days: selfD, manager_extend_max_days: mgrD },
                          `Extension tiers saved (self ≤ ${selfD}d, L1 ≤ ${mgrD}d, L1 then L2 above ${mgrD}d)`
                        );
                      }}
                    >
                      Save
                    </AppButton>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-foreground">Follow active custom workflow for date changes</p>
                  <p className="mt-0.5 text-[13px] text-muted">When an active Due date extension workflow exists below, route date extensions through its steps. Its Management steps apply only above {mgrMaxDaysInput || 10} days.</p>
                </div>
                <YesNo
                  label="Follow custom workflow"
                  value={extendedSettings.follow_custom_workflow}
                  onChange={(v) => v !== extendedSettings.follow_custom_workflow && saveExt({ follow_custom_workflow: v }, "Custom workflow rule saved")}
                  disabled={!canEdit || pending}
                />
              </div>

              <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-foreground">Apply custom workflow even within self-limit ({selfMaxDaysInput || 2}d)</p>
                  <p className="mt-0.5 text-[13px] text-muted">Yes = every date change uses the defined Approval workflow even if ≤ {selfMaxDaysInput || 2} days.</p>
                </div>
                <YesNo
                  label="Apply custom workflow for all days"
                  value={extendedSettings.follow_custom_workflow_for_all_days}
                  onChange={(v) =>
                    v !== extendedSettings.follow_custom_workflow_for_all_days &&
                    saveExt({ follow_custom_workflow_for_all_days: v }, "Custom workflow scope saved")
                  }
                  disabled={!canEdit || pending || !extendedSettings.follow_custom_workflow}
                />
              </div>

              <div className="flex flex-col gap-3 pt-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-foreground">Require end-of-day work sign-off</p>
                  <p className="mt-0.5 text-[13px] text-muted">Yes = a submitted day goes to the person&apos;s L1 manager. No = it is final once submitted.</p>
                </div>
                <YesNo
                  label="Require end-of-day work sign-off"
                  value={extendedSettings.require_daily_signoff}
                  onChange={(v) => v !== extendedSettings.require_daily_signoff && saveExt({ require_daily_signoff: v }, "Daily sign-off rule saved")}
                  disabled={!canEdit || pending}
                />
              </div>
            </div>
          </Card>

          <Card
            title="Approval workflows"
            action={
              canEdit ? (
                <AppButton size="sm" onClick={() => openWorkflowModal("new")} leftIcon={<Plus className="h-4 w-4" />}>
                  Add workflow
                </AppButton>
              ) : undefined
            }
          >
            {workflows.length === 0 ? (
              <p className="text-[13px] text-muted">No custom workflows defined yet. Requests go to L1, and date extensions above the manager limit then go to L2.</p>
            ) : (
              <div className="divide-y divide-border">
                {workflows.map((wf) => (
                  <div key={wf.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[14px] font-semibold text-heading">{wf.name}</span>
                        <AppBadge variant="info">{TRIGGER_LABELS[wf.trigger_type]}</AppBadge>
                        <AppBadge variant="neutral">{wf.project_name || "All projects"}</AppBadge>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-subtle">
                        {wf.steps.map((st, idx) => (
                          <React.Fragment key={st.id || `${st.seq}-${idx}`}>
                            {idx > 0 && <ArrowRight className="h-3.5 w-3.5 text-muted" />}
                            <span className="rounded border border-border bg-sunken px-2 py-0.5 font-medium text-foreground">
                              {st.step_label}
                              {st.approver_type === "SPECIFIC_USER" && st.specific_user_name ? ` (${st.specific_user_name})` : ""}
                            </span>
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                    {canEdit && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <AppButton size="sm" variant="ghost" onClick={() => openWorkflowModal(wf)} leftIcon={<Pencil className="h-3.5 w-3.5" />}>
                          Edit
                        </AppButton>
                        <AppButton size="sm" variant="ghost" onClick={() => removeWorkflow(wf)} disabled={pending} leftIcon={<Trash2 className="h-3.5 w-3.5" />}>
                          Remove
                        </AppButton>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {section === "workload" && (
        <Card title="Workload & SLA rules">
          <div className="divide-y divide-border">
            <div className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-foreground">Active stage capacity per user</p>
                <p className="mt-0.5 text-[13px] text-muted">
                  Defines Available, Loaded, and Overloaded bands on User Performance (Overloaded when active tasks exceed capacity or overdue tasks ≥ 2).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={50}
                  inputMode="numeric"
                  disabled={!canEdit || pending}
                  value={capacityInput}
                  onChange={(e) => setCapacityInput(e.target.value)}
                  className={`${fieldClass} w-24 text-center tabular-nums`}
                  aria-label="User active stage capacity"
                />
                {canEdit && (
                  <AppButton
                    size="sm"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => {
                      const val = Math.max(1, Math.min(50, Number(capacityInput || 4)));
                      setCapacityInput(String(val));
                      saveExt({ user_capacity: val }, `Capacity threshold set to ${val} tasks`);
                    }}
                  >
                    Save
                  </AppButton>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-foreground">Exclude weekly offs & holidays from SLA</p>
                <p className="mt-0.5 text-[13px] text-muted">Calculate planned SLA windows using working days when assigning priorities.</p>
              </div>
              <YesNo
                label="Exclude weekly offs from SLA"
                value={extendedSettings.exclude_off_days_from_sla}
                onChange={(v) => v !== extendedSettings.exclude_off_days_from_sla && saveExt({ exclude_off_days_from_sla: v }, "SLA day calculation saved")}
                disabled={!canEdit || pending}
              />
            </div>

            <div className="flex flex-col gap-3 pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-foreground">Lock baseline start & due dates</p>
                <p className="mt-0.5 text-[13px] text-muted">Original planned dates remain read-only; date changes require the Extend due date request.</p>
              </div>
              <YesNo
                label="Lock baseline dates"
                value={extendedSettings.lock_baseline_dates}
                onChange={(v) => v !== extendedSettings.lock_baseline_dates && saveExt({ lock_baseline_dates: v }, "Baseline date lock saved")}
                disabled={!canEdit || pending}
              />
            </div>
          </div>
        </Card>
      )}

      {section === "calendar" && (
        <Card title="Working days & holidays">
          <p className="mb-3 text-[13px] text-muted">Used to plan stage dates when a milestone is created or re-planned. A stage never starts or ends on an off day or holiday.</p>
          <p className="mb-2 text-[13px] font-medium text-foreground">Weekly off</p>
          <div className="flex flex-wrap gap-2">
            {WEEKDAYS.map((d, i) => {
              const on = settings.weekly_off.includes(i);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  disabled={!canEdit || pending}
                  onClick={() => toggleDay(i)}
                  className={`min-h-[44px] rounded-full border px-4 text-[13px] sm:min-h-[36px] ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-subtle hover:bg-surface-hover"} disabled:cursor-not-allowed`}
                >
                  {d}
                </button>
              );
            })}
          </div>

          <HolidayCalendar settings={settings} canEdit={canEdit} projects={projects} />
          <div className="mt-4 rounded-lg border border-border bg-sunken/50 p-3 text-[13px]">
            <p className="text-subtle">
              Holidays and weekly off days are skipped when stages are planned or re-planned, and they are shaded on every timeline chart. Stages already planned keep their dates until the milestone is re-planned or the stage is extended.
            </p>
            {impact.length > 0 ? (
              <>
                <p className="mt-2.5 font-medium text-warning-text">Open stages that run over a holiday in their region ({impact.length})</p>
                <ul className="mt-1.5 space-y-1">
                  {impact.map((x) => (
                    <li key={`${x.date}-${x.case_id}-${x.seq}`} className="flex flex-wrap items-baseline gap-x-2">
                      <span className="tabular-nums text-muted">{fmtDate(x.date)}</span>
                      <Link href={`/liaison/cases/${x.case_id}`} className="text-primary hover:underline">
                        {x.case_no} · Stage {x.seq}: {x.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-2 text-muted">No open stage runs over an upcoming holiday.</p>
            )}
          </div>
        </Card>
      )}

      {section === "alerts" && (
        <div className="space-y-4">
          <Card title="Notifications & daily cutoff">
            <div className="divide-y divide-border">
              <div className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-foreground">Send alerts by email too</p>
                  <p className="mt-0.5 text-[13px] text-muted">In-app alerts always go out. With Yes, assignments, approvals and reminders also go by email.</p>
                </div>
                <YesNo label="Send alerts by email" value={settings.email_alerts} onChange={(v) => v !== settings.email_alerts && save({ email_alerts: v }, v ? "Email alerts on" : "Email alerts off")} disabled={!canEdit || pending} />
              </div>

              <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-foreground">Daily work sheet reminder</p>
                  <p className="mt-0.5 text-[13px] text-muted">Notify users who have not submitted their daily work sheet before cut-off.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="time"
                    value={cutoffInput}
                    disabled={!canEdit || pending}
                    onChange={(e) => setCutoffInput(e.target.value)}
                    className={`${fieldClass} w-32`}
                    aria-label="Daily cutoff time"
                  />
                  {canEdit && (
                    <AppButton size="sm" variant="secondary" disabled={pending} onClick={() => saveExt({ daily_cutoff: cutoffInput }, "Daily cutoff time saved")}>
                      Save time
                    </AppButton>
                  )}
                  <YesNo
                    label="Daily reminder"
                    value={extendedSettings.daily_reminder}
                    onChange={(v) => v !== extendedSettings.daily_reminder && saveExt({ daily_reminder: v }, "Daily reminder preference saved")}
                    disabled={!canEdit || pending}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-3 pt-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-foreground">SLA breach alerts</p>
                  <p className="mt-0.5 text-[13px] text-muted">Alert assignee and project head when an activity crosses its due date.</p>
                </div>
                <YesNo
                  label="SLA breach alerts"
                  value={extendedSettings.sla_breach_alerts}
                  onChange={(v) => v !== extendedSettings.sla_breach_alerts && saveExt({ sla_breach_alerts: v }, "SLA breach alert preference saved")}
                  disabled={!canEdit || pending}
                />
              </div>
            </div>
          </Card>

          {emailReportsNode && (
            <Card title="Email reports" id="email-reports">
              {emailReportsNode}
            </Card>
          )}
        </div>
      )}

      {section === "access" && canManageAccess && (
        <div className="grid gap-4 md:grid-cols-2">
          <Card title="Access & permissions">
            <p className="text-[13px] text-muted">Configure module roles, per-user project scopes, and granular permissions for Liaison Tracker, Daily Tracker, and Performance.</p>
            <div className="mt-3">
              <Link href="/liaison/settings/rbac">
                <AppButton variant="primary" size="sm" leftIcon={<Key className="h-4 w-4" />}>
                  Open access & roles
                </AppButton>
              </Link>
            </div>
          </Card>
          <Card title="Global Status & Priority masters">
            <p className="text-[13px] text-muted">Manage statuses, badge colors, and priority default SLA windows used across Liaison Tracker.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href="/liaison/masters?tab=statuses">
                <AppButton variant="secondary" size="sm" leftIcon={<ShieldCheck className="h-4 w-4" />}>
                  Manage statuses
                </AppButton>
              </Link>
              <Link href="/liaison/masters?tab=priorities">
                <AppButton variant="secondary" size="sm">
                  Manage priorities
                </AppButton>
              </Link>
            </div>
          </Card>
        </div>
      )}

      <p className="text-[12.5px] text-muted">
        {settings.updated_at ? `Last changed ${fmtDateTime(settings.updated_at)}${settings.updated_by_name ? ` by ${settings.updated_by_name}` : ""}.` : "Not changed yet."}
        {!canEdit && " Only a Liaison admin can change these."}
      </p>

      <Dialog open={wfEditing !== null} onOpenChange={(o) => !o && setWfEditing(null)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{wfEditing === "new" ? "Add approval workflow" : "Edit approval workflow"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitWorkflow} className="space-y-3" noValidate>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Workflow name" required className="sm:col-span-2">
                <input
                  className={fieldClass}
                  value={wfForm.name}
                  onChange={(e) => setWfForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Due date extension · 2-level escalation"
                />
              </Field>
              <Field label="Trigger" required>
                <select
                  className={fieldClass}
                  value={wfForm.trigger_type}
                  onChange={(e) => setWfForm((p) => ({ ...p, trigger_type: e.target.value as WorkflowTriggerType }))}
                >
                  {(Object.keys(TRIGGER_LABELS) as WorkflowTriggerType[]).map((t) => (
                    <option key={t} value={t}>{TRIGGER_LABELS[t]}</option>
                  ))}
                </select>
              </Field>
              <Field label="Project scope">
                <select
                  className={fieldClass}
                  value={wfForm.project_id}
                  onChange={(e) => setWfForm((p) => ({ ...p, project_id: e.target.value }))}
                >
                  <option value="">All Liaison projects</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="space-y-2 rounded-lg border border-border bg-sunken/40 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-heading">Approval steps ({wfForm.steps.length})</span>
                <AppButton
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setWfForm((p) => ({
                      ...p,
                      steps: [
                        ...p.steps,
                        { approver_type: "LIAISON_MANAGEMENT", specific_user_id: "", step_label: `L${p.steps.length + 1} · Management` },
                      ],
                    }))
                  }
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                >
                  Add step
                </AppButton>
              </div>
              {wfForm.steps.map((st, idx) => (
                <div key={idx} className="grid gap-2 rounded-md border border-border bg-surface p-2.5 sm:grid-cols-12 sm:items-end">
                  <div className="sm:col-span-4">
                    <Field label={`Step ${idx + 1} approver`}>
                      <select
                        className={fieldClass}
                        value={st.approver_type}
                        onChange={(e) => {
                          const t = e.target.value as WorkflowApproverType;
                          setWfForm((p) => ({
                            ...p,
                            steps: p.steps.map((x, i) =>
                              i === idx ? { ...x, approver_type: t, step_label: `L${idx + 1} · ${APPROVER_LABELS[t]}` } : x
                            ),
                          }));
                        }}
                      >
                        {(Object.keys(APPROVER_LABELS) as WorkflowApproverType[]).map((a) => (
                          <option key={a} value={a}>{APPROVER_LABELS[a]}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <div className="sm:col-span-4">
                    {st.approver_type === "SPECIFIC_USER" ? (
                      <Field label="Select user">
                        <select
                          className={fieldClass}
                          value={st.specific_user_id}
                          onChange={(e) =>
                            setWfForm((p) => ({
                              ...p,
                              steps: p.steps.map((x, i) => (i === idx ? { ...x, specific_user_id: e.target.value } : x)),
                            }))
                          }
                        >
                          <option value="">Choose Liaison user</option>
                          {people.map((u) => (
                            <option key={u.id} value={u.id}>{u.name}</option>
                          ))}
                        </select>
                      </Field>
                    ) : (
                      <Field label="Step label">
                        <input
                          className={fieldClass}
                          value={st.step_label}
                          onChange={(e) =>
                            setWfForm((p) => ({
                              ...p,
                              steps: p.steps.map((x, i) => (i === idx ? { ...x, step_label: e.target.value } : x)),
                            }))
                          }
                        />
                      </Field>
                    )}
                  </div>
                  <div className="flex justify-end sm:col-span-4">
                    {wfForm.steps.length > 1 && (
                      <AppButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setWfForm((p) => ({
                            ...p,
                            steps: p.steps.filter((_, i) => i !== idx),
                          }))
                        }
                        leftIcon={<X className="h-3.5 w-3.5" />}
                      >
                        Remove
                      </AppButton>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <DialogFooter className="gap-2">
              <AppButton type="button" variant="secondary" onClick={() => setWfEditing(null)}>Cancel</AppButton>
              <AppButton type="submit" isLoading={pending}>Save workflow</AppButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const ALL_REGIONS = "";

/**
 * Holidays with a name and where they apply (all regions or one region), the regions, and the
 * region of each project. A project's stages skip all-region holidays and its own region's.
 */
function HolidayCalendar({ settings, canEdit, projects }: { settings: LiaisonSettings; canEdit: boolean; projects: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [region, setRegion] = useState(ALL_REGIONS);
  const [newRegion, setNewRegion] = useState("");
  const [show, setShow] = useState<"upcoming" | "all">("upcoming");
  const today = new Date().toISOString().slice(0, 10);

  const save = (next: { holidays?: HolidayEntry[]; regions?: string[]; project_region?: Record<string, string> }, msg: string, after?: () => void) =>
    start(async () => {
      const res = await saveLiaisonHolidayCalendar({
        holidays: next.holidays ?? settings.holiday_list,
        regions: next.regions ?? settings.regions,
        project_region: next.project_region ?? settings.project_region,
      });
      if (!res.success) return void toast.error(res.error);
      toast.success(msg);
      after?.();
      router.refresh();
    });

  const list = settings.holiday_list.filter((h) => show === "all" || h.date >= today);
  const projectsIn = (r: string) => projects.filter((p) => settings.project_region[p.id] === r).length;

  return (
    <div className="mt-5 space-y-5">
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] font-medium text-foreground">Holidays ({settings.holiday_list.length})</p>
          <select aria-label="Which holidays" value={show} onChange={(e) => setShow(e.target.value as "upcoming" | "all")} className={`${fieldClass} sm:w-44`}>
            <option value="upcoming">Upcoming</option>
            <option value="all">All, past too</option>
          </select>
        </div>
        {list.length ? (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-[13px]">
              <thead className="bg-sunken text-left text-[12px] text-subtle">
                <tr>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Holiday</th>
                  <th className="px-3 py-2 font-medium">Applies to</th>
                  {canEdit && <th className="w-12 px-3 py-2"><span className="sr-only">Remove</span></th>}
                </tr>
              </thead>
              <tbody>
                {list.map((h) => (
                  <tr key={`${h.date}-${h.region || "all"}`} className="border-t border-border">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmtDate(h.date)}</td>
                    <td className="px-3 py-2">{h.name || <span className="text-muted">No name</span>}</td>
                    <td className="px-3 py-2">{h.region || "All regions"}</td>
                    {canEdit && (
                      <td className="px-1 py-1 text-right">
                        <button
                          type="button"
                          aria-label={`Remove ${fmtDate(h.date)}${h.name ? ` ${h.name}` : ""}`}
                          disabled={pending}
                          onClick={() => save({ holidays: settings.holiday_list.filter((x) => !(x.date === h.date && x.region === h.region)) }, "Holiday removed")}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-full text-muted hover:bg-surface-hover sm:h-8 sm:w-8"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-[13px] text-muted">{show === "upcoming" ? "No upcoming holidays." : "No holidays added."}</p>
        )}
        {canEdit && (
          <form
            className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_minmax(0,14rem)_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (!date) return;
              const r = region || null;
              if (settings.holiday_list.some((h) => h.date === date && h.region === r)) return void toast.info(`That date is already a holiday ${r ? `in ${r}` : "for all regions"}.`);
              save({ holidays: [...settings.holiday_list, { date, name: name.trim(), region: r }] }, "Holiday added", () => {
                setDate("");
                setName("");
              });
            }}
          >
            <Field label="Date">
              <input type="date" className={fieldClass} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Holiday name">
              <input className={fieldClass} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Gudi Padwa" />
            </Field>
            <Field label="Applies to">
              <select className={fieldClass} value={region} onChange={(e) => setRegion(e.target.value)}>
                <option value={ALL_REGIONS}>All regions</option>
                {settings.regions.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </Field>
            <AppButton type="submit" variant="secondary" disabled={!date || pending} leftIcon={<Plus className="h-4 w-4" />}>Add holiday</AppButton>
          </form>
        )}
      </div>

      <div>
        <p className="mb-1 text-[13px] font-medium text-foreground">Regions ({settings.regions.length})</p>
        <p className="mb-2 text-[12.5px] text-muted">Holidays differ from region to region. Add the regions you work in, then set each project&apos;s region below. A project follows all-region holidays plus its own region&apos;s.</p>
        {settings.regions.length ? (
          <ul className="flex flex-wrap gap-2">
            {settings.regions.map((r) => (
              <li key={r} className="inline-flex items-center gap-1 rounded-full border border-border bg-sunken py-1 pl-3 pr-1 text-[13px]">
                {r} <span className="text-muted">· {projectsIn(r)} project{projectsIn(r) === 1 ? "" : "s"}</span>
                {canEdit && (
                  <button
                    type="button"
                    aria-label={`Remove region ${r}`}
                    disabled={pending}
                    onClick={async () => {
                      const used = settings.holiday_list.filter((h) => h.region === r).length;
                      const ok = await confirmAction({
                        title: `Remove region ${r}?`,
                        description: `${used ? `Its ${used} holiday${used === 1 ? "" : "s"} will be removed. ` : ""}${projectsIn(r) ? `${projectsIn(r)} project${projectsIn(r) === 1 ? "" : "s"} will follow all-region holidays only.` : ""}`.trim() || "No holiday or project uses it.",
                        confirmLabel: "Remove region",
                        tone: "danger",
                      });
                      if (!ok) return;
                      save(
                        {
                          regions: settings.regions.filter((x) => x !== r),
                          holidays: settings.holiday_list.filter((h) => h.region !== r),
                          project_region: Object.fromEntries(Object.entries(settings.project_region).filter(([, x]) => x !== r)),
                        },
                        "Region removed"
                      );
                    }}
                    className="flex h-10 w-10 items-center justify-center rounded-full text-muted hover:bg-surface-hover sm:h-8 sm:w-8"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted">No regions yet. Every holiday applies to all projects.</p>
        )}
        {canEdit && (
          <form
            className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              const r = newRegion.trim();
              if (!r) return;
              if (settings.regions.some((x) => x.toLowerCase() === r.toLowerCase())) return void toast.info("That region is already there.");
              save({ regions: [...settings.regions, r] }, "Region added", () => setNewRegion(""));
            }}
          >
            <Field label="Add a region">
              <input className={fieldClass} value={newRegion} maxLength={60} onChange={(e) => setNewRegion(e.target.value)} placeholder="Maharashtra" />
            </Field>
            <AppButton type="submit" variant="secondary" disabled={!newRegion.trim() || pending} leftIcon={<Plus className="h-4 w-4" />}>Add region</AppButton>
          </form>
        )}
      </div>

      {settings.regions.length > 0 && projects.length > 0 && (
        <div>
          <p className="mb-2 text-[13px] font-medium text-foreground">Region of each project</p>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {projects.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                <span className="min-w-0 truncate text-[13.5px]">{p.name}</span>
                <select
                  aria-label={`Region of ${p.name}`}
                  className={`${fieldClass} w-44 shrink-0`}
                  disabled={!canEdit || pending}
                  value={settings.project_region[p.id] || ""}
                  onChange={(e) => {
                    const next = { ...settings.project_region };
                    if (e.target.value) next[p.id] = e.target.value;
                    else delete next[p.id];
                    save({ project_region: next }, `${p.name}: ${e.target.value || "all-region holidays only"}`);
                  }}
                >
                  <option value="">No region</option>
                  {settings.regions.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
