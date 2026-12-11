"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import Link from "next/link";
import { Plus, CheckCircle2, Check } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppButton } from "@/components/ui/AppButton";
import { InlineAlert } from "@/components/ui/feedback/States";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { createLiaisonCase, updateLiaisonCaseStatus, updateLiaisonStage, type CaseDetail, type LiaisonLookups } from "@/lib/actions/liaison";
import { CASE_STATUSES, PRIORITIES, STAGE_STATUSES } from "@/lib/liaison/constants";
import { todayIST } from "@/lib/utils/date-utils";
import { Field, StatusBadge, fieldClass, fmtDate } from "./bits";

export function NewCaseButton({ lookups, me }: { lookups: LiaisonLookups; me: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [f, setF] = useState({ title: "", project_id: lookups.projects[0]?.id || "", sub_project_id: "", liaison_type_id: "", template_id: "", company_name: "", route: "", owner_id: me, manager_id: "", start_date: todayIST(), priority: "Medium" });
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const templates = lookups.templates.filter((t) => !f.liaison_type_id || t.liaison_type_id === f.liaison_type_id);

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
  const opts = (list: { id: string; label: string }[], empty: string) => [<option key="" value="">{empty}</option>, ...list.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)];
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
                <select className={fieldClass} value={f.liaison_type_id} onChange={(e) => setF((p) => ({ ...p, liaison_type_id: e.target.value, template_id: "" }))}>
                  {opts(lookups.types.map((t) => ({ id: t.id, label: t.name })), "Choose a type")}
                </select>
              </Field>
              <Field label="Process template" hint="Copies its stages with planned dates">
                <select className={fieldClass} value={f.template_id} onChange={(e) => set("template_id", e.target.value)}>
                  {opts(templates.map((t) => ({ id: t.id, label: t.name })), "No template, add stages later")}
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

export function CaseStatusSelect({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <select
      aria-label="Case status"
      className={`${fieldClass} w-auto`}
      value={status}
      disabled={pending}
      onChange={async (e) => {
        const v = e.target.value;
        if ((v === "Closed" || v === "Dropped") && !(await confirmAction({ title: `Mark this case ${v.toLowerCase()}?`, confirmLabel: v === "Closed" ? "Close case" : "Drop case", tone: v === "Dropped" ? "danger" : "default" }))) return;
        start(async () => {
          const res = await updateLiaisonCaseStatus(id, v);
          if (!res.success) return void toast.error(res.error);
          toast.success(`Case marked ${v.toLowerCase()}`);
          router.refresh();
        });
      }}
    >
      {CASE_STATUSES.map((s) => <option key={s}>{s}</option>)}
    </select>
  );
}

export function StageList({ detail, canAddTask }: { detail: CaseDetail; canAddTask?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const today = todayIST();
  const caseId = detail.case.id;
  const projectId = detail.case.project_id;
  const currentId = detail.stages.find((s) => s.status !== "Done" && s.status !== "Skipped")?.id;

  const act = (id: string, patch: { status?: string; approve?: boolean }, msg: string) =>
    start(async () => {
      const res = await updateLiaisonStage(id, patch);
      if (!res.success) return void toast.error(res.error);
      toast.success(msg);
      router.refresh();
    });

  if (!detail.stages.length) return <p className="text-[13.5px] text-muted">No stages. Open a case with a process template to plan its stages.</p>;

  return (
    <ol className="relative">
      {detail.stages.map((s, i) => {
        const closed = s.status === "Done" || s.status === "Skipped";
        const late = !closed && s.planned_end && s.planned_end < today;
        const isCurrent = s.id === currentId;
        const waitingApproval = s.needs_approval && !s.approved_at;
        const tasks = detail.tasks.filter((t) => t.stage_id === s.id);
        const last = i === detail.stages.length - 1;
        return (
          <li key={s.id} className="relative flex gap-3 pb-4">
            {!last && <span aria-hidden className={`absolute left-[13px] top-7 bottom-0 w-px ${closed ? "bg-success" : "bg-border"}`} />}
            <span
              aria-hidden
              className={`relative z-[1] mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold tabular-nums ${
                closed ? "bg-success text-white" : isCurrent ? "bg-primary text-primary-foreground ring-4 ring-primary/15" : late ? "border-2 border-danger-border bg-surface text-danger-text" : "border border-border bg-surface text-muted"
              }`}
            >
              {closed ? <Check className="h-4 w-4" /> : s.seq}
            </span>
            <div className={`min-w-0 flex-1 rounded-xl border p-3 ${isCurrent ? "border-primary/40 bg-primary/[0.03]" : late ? "border-danger-border" : "border-border"}`}>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className={`text-[14px] font-semibold ${closed ? "text-subtle" : "text-foreground"}`}>
                    {s.name}
                    {isCurrent && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[11.5px] font-medium text-primary">Now</span>}
                    {s.is_milestone && <span className="ml-2 text-[12px] font-normal text-accent-soft-text">Milestone</span>}
                  </p>
                  <p className="mt-0.5 text-[12.5px] text-muted">
                    {[s.responsible_party, s.authority_name].filter(Boolean).join(" · ")}
                    {(s.responsible_party || s.authority_name) && " · "}
                    {s.actual_end ? `Done ${fmtDate(s.actual_end)}` : `Plan ${fmtDate(s.planned_start)} to ${fmtDate(s.planned_end)}`}
                    {late ? <span className="text-danger-text"> · Behind plan</span> : null}
                  </p>
                  {s.needs_approval && <p className="mt-0.5 text-[12.5px] text-warning-text">{s.approved_at ? `Approved ${fmtDate(s.approved_at)}` : "Needs internal approval"}</p>}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {detail.can_approve && waitingApproval && (
                    <AppButton size="sm" variant="secondary" disabled={pending} leftIcon={<CheckCircle2 className="h-4 w-4" />} onClick={async () => { if (await confirmAction({ title: `Approve stage ${s.seq}?`, confirmLabel: "Approve" })) act(s.id, { approve: true }, "Stage approved"); }}>
                      Approve
                    </AppButton>
                  )}
                  {detail.can_update_stage ? (
                    <select aria-label={`Status of stage ${s.seq}`} className={`${fieldClass} h-9 text-[13px] sm:h-8 sm:w-40`} value={s.status} disabled={pending} onChange={(e) => act(s.id, { status: e.target.value }, `Stage ${s.seq} set to ${e.target.value.toLowerCase()}`)}>
                      {STAGE_STATUSES.map((x) => <option key={x}>{x}</option>)}
                    </select>
                  ) : (
                    <StatusBadge status={s.status} />
                  )}
                </div>
              </div>

              {(tasks.length > 0 || (canAddTask && !closed)) && (
                <div className="mt-2.5 space-y-1.5 border-t border-border pt-2.5">
                  {tasks.map((t) => (
                    <Link key={t.id} href={`/liaison/tasks/${t.id}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-surface-hover">
                      <span className="min-w-0 truncate">
                        <span className="text-muted">T-{t.task_no}</span> <span className="text-foreground">{t.title}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="hidden text-[12px] text-muted sm:inline">{t.owner_name}</span>
                        <StatusBadge status={t.status} />
                      </span>
                    </Link>
                  ))}
                  {canAddTask && !closed && (
                    <Link href={`/liaison/tasks/new?project=${projectId}&case=${caseId}&stage=${s.id}`} className="inline-flex items-center gap-1 px-2 py-1 text-[12.5px] font-medium text-primary hover:underline">
                      <Plus className="h-3.5 w-3.5" /> Add task to this stage
                    </Link>
                  )}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
