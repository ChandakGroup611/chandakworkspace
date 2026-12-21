"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import { Plus, Trash2, UserCheck, Workflow } from "lucide-react";
import { todayIST } from "@/lib/utils/date-utils";
import {
  endDelegationAction,
  fetchApprovalChainSetupAction,
  fetchApprovalChainReviewersAction,
  saveApprovalChainAction,
  saveDelegationAction,
  setApprovalChainActiveAction,
  type ApprovalChainRow,
  type ChainSetupData,
} from "@/lib/actions/dmac-approval-chains";
import { designDate } from "../utils/designDate";

// Approval chains: who reviews a project's drawings, stage by stage. Reviewers in the same stage
// review in parallel and must all approve. Delegation lets someone review in place of a colleague
// while they are away.
const inputCls = "w-full text-sm rounded-lg bg-surface border border-border px-3 py-2 text-foreground min-h-[40px]";
const btn = "inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-60";

type DraftStep = { stage: number; roleType: string; reviewerId: string; reviewerName?: string };
const today = () => todayIST();

export function ApprovalChainsView() {
  const [data, setData] = useState<ChainSetupData | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<{ id: string | null; projectId: string; departmentId: string; name: string; steps: DraftStep[] } | null>(null);
  const [chainReviewers, setChainReviewers] = useState<{ id: string; name: string }[]>([]);
  const [reviewersLoading, setReviewersLoading] = useState(false);
  const [delegationProjectId, setDelegationProjectId] = useState("");
  const [delegationReviewers, setDelegationReviewers] = useState<{ id: string; name: string }[]>([]);
  const [delegationReviewersLoading, setDelegationReviewersLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [delegationSaving, setDelegationSaving] = useState(false);
  const [deleg, setDeleg] = useState({ delegatorId: "", delegateId: "", startDate: today(), endDate: today(), reason: "" });
  const reviewerRequestRef = useRef(0);
  const delegationRequestRef = useRef(0);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchApprovalChainSetupAction();
    setLoading(false);
    if (!res.success) return toast.error(res.error);
    setData(res.data);
  }, []);
  useEffect(() => { load(); }, [load]);

  const loadReviewers = useCallback(async (projectId: string) => {
    const requestId = ++reviewerRequestRef.current;
    if (!projectId) {
      setChainReviewers([]);
      setReviewersLoading(false);
      return;
    }
    setChainReviewers([]);
    setReviewersLoading(true);
    const res = await fetchApprovalChainReviewersAction({ projectId });
    if (requestId !== reviewerRequestRef.current) return;
    setReviewersLoading(false);
    if (!res.success) {
      setChainReviewers([]);
      return toast.error(res.error);
    }
    setChainReviewers(res.data.reviewers);
  }, []);

  const loadDelegationReviewers = useCallback(async (projectId: string) => {
    const requestId = ++delegationRequestRef.current;
    if (!projectId) {
      setDelegationReviewers([]);
      setDelegationReviewersLoading(false);
      return;
    }
    setDelegationReviewers([]);
    setDelegationReviewersLoading(true);
    const res = await fetchApprovalChainReviewersAction({ projectId });
    if (requestId !== delegationRequestRef.current) return;
    setDelegationReviewersLoading(false);
    if (!res.success) {
      setDelegationReviewers([]);
      return toast.error(res.error);
    }
    setDelegationReviewers(res.data.reviewers);
  }, []);

  const startNew = () => {
    const projectId = data?.adminProjectIds[0] || "";
    setEditing({ id: null, projectId, departmentId: "", name: "", steps: [{ stage: 1, roleType: "", reviewerId: "" }] });
    void loadReviewers(projectId);
  };
  const startEdit = (c: ApprovalChainRow) => {
    setEditing({
      id: c.id,
      projectId: c.projectId,
      departmentId: c.departmentId || "",
      name: c.name,
      steps: c.steps.map((s) => ({ stage: s.stage, roleType: s.roleType, reviewerId: s.reviewerId, reviewerName: s.reviewerName })),
    });
    void loadReviewers(c.projectId);
  };

  const saveChain = async () => {
    if (!editing) return;
    setSaving(true);
    const res = await saveApprovalChainAction({
      id: editing.id,
      projectId: editing.projectId,
      departmentId: editing.departmentId || null,
      name: editing.name,
      steps: editing.steps,
    });
    setSaving(false);
    if (!res.success) return toast.error(res.error);
    toast.success("Approval chain saved. It applies to drawings submitted from now on.");
    setEditing(null);
    load();
  };

  const saveDeleg = async () => {
    if (!delegationProjectId) return toast.error("Choose a project for this delegation.");
    setDelegationSaving(true);
    try {
      const res = await saveDelegationAction({
        projectId: delegationProjectId,
        delegatorId: deleg.delegatorId || null,
        delegateId: deleg.delegateId,
        startDate: deleg.startDate,
        endDate: deleg.endDate,
        reason: deleg.reason,
      });
      if (!res.success) return toast.error(res.error);
      toast.success("Delegation saved.");
      setDeleg({ delegatorId: "", delegateId: "", startDate: today(), endDate: today(), reason: "" });
      load();
    } finally {
      setDelegationSaving(false);
    }
  };

  if (loading && !data) return <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading approval chains…" /></div>;
  if (!data) return null;

  return (
    <div className="space-y-6 text-sm">
      <section className="rounded-lg border border-border bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-foreground flex items-center gap-2"><Workflow className="h-4 w-4" /> Approval chains</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Stages run in order. Reviewers in the same stage review in parallel and must all approve. Code C or D from anyone returns
              the drawing. Projects without a chain keep the single review.
            </p>
          </div>
          {data.adminProjectIds.length > 0 && !editing && (
            <button type="button" onClick={startNew} className={`${btn} bg-primary text-primary-foreground`}>
              <Plus className="h-4 w-4" /> New chain
            </button>
          )}
        </div>

        {editing && (
          <div className="rounded-lg border border-border-active p-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">Project</span>
                <select className={inputCls} value={editing.projectId} onChange={(e) => {
                  const projectId = e.target.value;
                  setEditing({ ...editing, projectId });
                  void loadReviewers(projectId);
                }}>
                  {data.projects.filter((p) => data.adminProjectIds.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">Discipline (optional)</span>
                <select className={inputCls} value={editing.departmentId} onChange={(e) => setEditing({ ...editing, departmentId: e.target.value })}>
                  <option value="">All disciplines</option>
                  {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">Name</span>
                <input className={inputCls} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="e.g. Tower A structural review" />
              </label>
            </div>
            <div className="space-y-2">
              {editing.steps.map((s, i) => (
                <div key={i} className="grid gap-2 grid-cols-[70px_1fr_auto] sm:grid-cols-[90px_1fr_1fr_auto] items-end">
                  <label className="space-y-1">
                    <span className="text-xs text-muted-foreground">Stage</span>
                    <input type="number" min={1} max={10} className={inputCls} value={s.stage}
                      onChange={(e) => { const steps = [...editing.steps]; steps[i] = { ...s, stage: Number(e.target.value) }; setEditing({ ...editing, steps }); }} />
                  </label>
                  <label className="space-y-1 hidden sm:block">
                    <span className="text-xs text-muted-foreground">Role</span>
                    <input className={inputCls} value={s.roleType} placeholder="e.g. Structural"
                      onChange={(e) => { const steps = [...editing.steps]; steps[i] = { ...s, roleType: e.target.value }; setEditing({ ...editing, steps }); }} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-muted-foreground">Reviewer</span>
                    <select className={inputCls} value={s.reviewerId}
                      onChange={(e) => { const steps = [...editing.steps]; steps[i] = { ...s, reviewerId: e.target.value, reviewerName: undefined }; setEditing({ ...editing, steps }); }}>
                      <option value="" disabled={reviewersLoading || chainReviewers.length === 0}>
                        {reviewersLoading ? "Loading reviewers…" : chainReviewers.length === 0 ? "No eligible reviewers for this project" : "Choose…"}
                      </option>
                      {s.reviewerId && !chainReviewers.some((u) => u.id === s.reviewerId) && (
                        <option value={s.reviewerId} disabled>
                          {s.reviewerName || "Current reviewer"} (not eligible for this project)
                        </option>
                      )}
                      {chainReviewers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  </label>
                  <button type="button" aria-label="Remove reviewer" className={`${btn} border border-border`}
                    onClick={() => setEditing({ ...editing, steps: editing.steps.filter((_, j) => j !== i) })}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <button type="button" className={`${btn} border border-border`}
                onClick={() => setEditing({ ...editing, steps: [...editing.steps, { stage: Math.max(1, ...editing.steps.map((x) => x.stage)), roleType: "", reviewerId: "" }] })}>
                <Plus className="h-4 w-4" /> Add reviewer
              </button>
            </div>
            <div className="flex flex-wrap gap-2 justify-end">
              <button type="button" className={`${btn} border border-border`} onClick={() => setEditing(null)}>Cancel</button>
              <button type="button" className={`${btn} bg-primary text-primary-foreground`} disabled={saving} onClick={saveChain}>
                {saving ? "Saving…" : "Save chain"}
              </button>
            </div>
          </div>
        )}

        {data.chains.length === 0 ? (
          <p className="text-xs text-muted-foreground">No approval chains yet. Every drawing goes to a single reviewer.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {data.chains.map((c) => {
              const stages = [...new Set(c.steps.map((s) => s.stage))].sort((a, b) => a - b);
              return (
                <div key={c.id} className={`rounded-lg border border-border p-3 space-y-2 ${c.isActive ? "" : "bg-sunken/50 opacity-70"}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground">{c.name}</div>
                      <div className="text-xs text-muted-foreground">{c.projectName}{c.departmentName ? ` · ${c.departmentName}` : " · all disciplines"}{c.isActive ? "" : " · inactive"}</div>
                    </div>
                    {data.adminProjectIds.includes(c.projectId) && (
                      <div className="flex gap-1 shrink-0">
                        {c.isActive && <button type="button" className="text-xs text-primary font-semibold px-2 h-8" onClick={() => startEdit(c)}>Edit</button>}
                        <button type="button" className="text-xs text-primary font-semibold px-2 h-8"
                          onClick={async () => { const r = await setApprovalChainActiveAction(c.id, !c.isActive); if (!r.success) toast.error(r.error); else load(); }}>
                          {c.isActive ? "Turn off" : "Turn on"}
                        </button>
                      </div>
                    )}
                  </div>
                  <ol className="space-y-1">
                    {stages.map((st) => (
                      <li key={st} className="text-xs">
                        <span className="font-semibold">Stage {st}: </span>
                        {c.steps.filter((s) => s.stage === st).map((s) => `${s.reviewerName}${s.roleType ? ` (${s.roleType.toLowerCase()})` : ""}`).join(" + ")}
                      </li>
                    ))}
                  </ol>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-lg border border-border bg-surface p-4 space-y-3">
        <div>
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2"><UserCheck className="h-4 w-4" /> Review delegation</h2>
          <p className="text-xs text-muted-foreground mt-0.5">The chosen person can review for you on this project. Older global delegations were deactivated; create new ones per project if needed.</p>
        </div>
        <label className="block max-w-md space-y-1">
          <span className="text-xs text-muted-foreground">Project</span>
          <select className={inputCls} value={delegationProjectId} onChange={(e) => {
            const projectId = e.target.value;
            setDelegationProjectId(projectId);
            setDeleg({ ...deleg, delegatorId: "", delegateId: "" });
            void loadDelegationReviewers(projectId);
          }}>
            <option value="">Choose a project…</option>
            {data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
          {data.adminProjectIds.includes(delegationProjectId) && (
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Reviewer who is away</span>
              <select className={inputCls} value={deleg.delegatorId} onChange={(e) => setDeleg({ ...deleg, delegatorId: e.target.value })}>
                <option value="">Me</option>
                {delegationReviewers.filter((u) => u.id !== data.currentUserId).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </label>
          )}
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">Reviews in their place</span>
            <select className={inputCls} value={deleg.delegateId} onChange={(e) => setDeleg({ ...deleg, delegateId: e.target.value })}>
              <option value="">{!delegationProjectId ? "Choose a project first…" : delegationReviewersLoading ? "Loading people…" : delegationReviewers.length === 0 ? "No eligible people for this project" : "Choose…"}</option>
              {delegationReviewers.filter((u) => u.id !== (deleg.delegatorId || data.currentUserId)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">From</span>
            <input type="date" className={inputCls} value={deleg.startDate} onChange={(e) => setDeleg({ ...deleg, startDate: e.target.value })} />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">To</span>
            <input type="date" className={inputCls} value={deleg.endDate} onChange={(e) => setDeleg({ ...deleg, endDate: e.target.value })} />
          </label>
          <button type="button" className={`${btn} bg-primary text-primary-foreground`} disabled={!delegationProjectId || !deleg.delegateId || delegationReviewersLoading || delegationSaving} onClick={saveDeleg}>
            {delegationSaving ? "Saving…" : "Save delegation"}
          </button>
        </div>
        <input className={inputCls} placeholder="Reason (optional), e.g. on leave" value={deleg.reason} onChange={(e) => setDeleg({ ...deleg, reason: e.target.value })} />
        {data.delegations.length === 0 ? (
          <p className="text-xs text-muted-foreground">No project delegations have been set up.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {data.delegations.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                <span>
                  <span className="font-semibold">{d.projectName}</span> · <span className="font-semibold">{d.delegateName}</span> reviews for <span className="font-semibold">{d.delegatorName}</span>,{" "}
                  {designDate(d.startDate)} to {designDate(d.endDate)}{d.reason ? ` · ${d.reason}` : ""}{!d.isActive ? " · ended" : ""}
                </span>
                {d.isActive && (data.adminProjectIds.includes(d.projectId) || d.delegatorId === data.currentUserId) && (
                  <button type="button" className="text-primary font-semibold h-8 px-2"
                    onClick={async () => { const r = await endDelegationAction(d.id); if (!r.success) toast.error(r.error); else load(); }}>
                    End
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
