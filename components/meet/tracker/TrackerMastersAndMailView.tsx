"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Layers,
  Mail,
  Plus,
  Save,
  Send,
  ShieldAlert,
  Tag,
  Users,
} from "lucide-react";
import { toast } from "react-toastify";
import type {
  TrackerCategoryRow,
  TrackerImpactRow,
  TrackerItemKindRow,
  TrackerSiteRow,
  TrackerStatusRow,
  TrackerTargetModeRow,
  TrackerTeamRow,
  TrackerUserOption,
} from "@/lib/actions/meet/tracker";
import type { TrackerMailConfig } from "@/lib/meet/tracker-jobs-internal";
import {
  saveTrackerCategoryAction,
  saveTrackerImpactAction,
  saveTrackerItemKindAction,
  saveTrackerMailConfigAction,
  saveTrackerSiteAction,
  saveTrackerStatusAction,
  saveTrackerTargetModeAction,
  saveTrackerTeamAction,
  sendTrackerWeeklyDigestNowAction,
} from "@/lib/actions/meet/tracker";
import { AppBadge } from "@/components/ui/AppBadge";
import { AppButton } from "@/components/ui/AppButton";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/feedback/States";
import { cn } from "@/lib/utils";

const fieldCls =
  "h-11 md:h-9 w-full rounded-md border border-border bg-surface px-3 text-[16px] md:text-[13.5px] text-foreground focus:border-primary focus:outline-none";

interface TrackerMastersViewProps {
  canAdmin: boolean;
  sites: TrackerSiteRow[];
  teams: TrackerTeamRow[];
  categories: TrackerCategoryRow[];
  impacts: TrackerImpactRow[];
  statuses?: TrackerStatusRow[];
  targetModes?: TrackerTargetModeRow[];
  itemKinds?: TrackerItemKindRow[];
  users: TrackerUserOption[];
  onRefresh: () => Promise<void>;
}

function impactDotClass(code: string): string {
  if (code === "HIGH") return "bg-danger-text";
  if (code === "MEDIUM") return "bg-warning-text";
  if (code === "LOW") return "bg-info-text";
  return "bg-accent";
}

function statusDotClass(code: string, isTerminal?: boolean): string {
  if (isTerminal || code === "CLOSED" || code === "COMPLETED") return "bg-success-text";
  if (code === "IN_PROGRESS") return "bg-accent";
  if (code === "ON_HOLD" || code === "AWAITING_INPUTS") return "bg-warning-text";
  if (code === "DROPPED") return "bg-danger-text";
  return "bg-info-text";
}

export function TrackerMastersView({
  canAdmin,
  sites,
  teams,
  categories,
  impacts,
  statuses = [],
  targetModes = [],
  itemKinds = [],
  users,
  onRefresh,
}: TrackerMastersViewProps) {
  // Site modal state
  const [siteModal, setSiteModal] = useState<{ open: boolean; row: TrackerSiteRow | null }>({ open: false, row: null });
  const [siteName, setSiteName] = useState("");
  const [siteCode, setSiteCode] = useState("");
  const [siteType, setSiteType] = useState<"PROJECT" | "CROSS_SITE">("PROJECT");
  const [siteWingsText, setSiteWingsText] = useState("");
  const [siteHeadId, setSiteHeadId] = useState("");
  const [siteCoordinatorId, setSiteCoordinatorId] = useState("");
  const [siteActive, setSiteActive] = useState(true);

  // Team modal state
  const [teamModal, setTeamModal] = useState<{ open: boolean; row: TrackerTeamRow | null }>({ open: false, row: null });
  const [teamName, setTeamName] = useState("");
  const [teamCode, setTeamCode] = useState("");
  const [teamLeadId, setTeamLeadId] = useState("");
  const [teamEscId, setTeamEscId] = useState("");
  const [teamActive, setTeamActive] = useState(true);

  // Category modal state
  const [catModal, setCatModal] = useState<{ open: boolean; row: TrackerCategoryRow | null }>({ open: false, row: null });
  const [catName, setCatName] = useState("");
  const [catCode, setCatCode] = useState("");
  const [catImpact, setCatImpact] = useState("MEDIUM");
  const [catTat, setCatTat] = useState(7);
  const [catActive, setCatActive] = useState(true);

  // Impact SLA inline + add modal state
  const [savingImpactId, setSavingImpactId] = useState<string | null>(null);
  const [impactEdits, setImpactEdits] = useState<Record<string, { remind: number; escalate: number; digest: string }>>(() =>
    Object.fromEntries(
      impacts.map((imp) => [
        imp.id,
        { remind: imp.remindBeforeDays, escalate: imp.escalateAfterDays, digest: imp.digestFrequency },
      ])
    )
  );
  const [impModal, setImpModal] = useState<{ open: boolean; row: TrackerImpactRow | null }>({ open: false, row: null });
  const [impName, setImpName] = useState("");
  const [impCode, setImpCode] = useState("");
  const [impRemind, setImpRemind] = useState(2);
  const [impEscalate, setImpEscalate] = useState(1);
  const [impActive, setImpActive] = useState(true);

  // Status modal state
  const [stModal, setStModal] = useState<{ open: boolean; row: TrackerStatusRow | null }>({ open: false, row: null });
  const [stName, setStName] = useState("");
  const [stCode, setStCode] = useState("");
  const [stSort, setStSort] = useState(20);
  const [stDefault, setStDefault] = useState(false);
  const [stTerminal, setStTerminal] = useState(false);
  const [stActive, setStActive] = useState(true);

  // Target Mode modal state
  const [tmModal, setTmModal] = useState<{ open: boolean; row: TrackerTargetModeRow | null }>({ open: false, row: null });
  const [tmName, setTmName] = useState("");
  const [tmCode, setTmCode] = useState("");
  const [tmRequiresDate, setTmRequiresDate] = useState(false);
  const [tmSort, setTmSort] = useState(20);
  const [tmActive, setTmActive] = useState(true);

  // Item Kind modal state
  const [ikModal, setIkModal] = useState<{ open: boolean; row: TrackerItemKindRow | null }>({ open: false, row: null });
  const [ikName, setIkName] = useState("");
  const [ikCode, setIkCode] = useState("");
  const [ikSort, setIkSort] = useState(20);
  const [ikActive, setIkActive] = useState(true);

  const openSiteModal = (row: TrackerSiteRow | null) => {
    setSiteName(row?.name || "");
    setSiteCode(row?.code || "");
    setSiteType(row?.siteType || "PROJECT");
    setSiteWingsText((row?.wings || []).join(", "));
    setSiteHeadId(row?.siteHeadId || "");
    setSiteCoordinatorId(row?.coordinatorId || "");
    setSiteActive(row ? row.isActive !== false : true);
    setSiteModal({ open: true, row });
  };

  const openTeamModal = (row: TrackerTeamRow | null) => {
    setTeamName(row?.name || "");
    setTeamCode(row?.code || "");
    setTeamLeadId(row?.leadUserId || "");
    setTeamEscId(row?.escalationUserId || "");
    setTeamActive(row ? row.isActive !== false : true);
    setTeamModal({ open: true, row });
  };

  const openCatModal = (row: TrackerCategoryRow | null) => {
    setCatName(row?.name || "");
    setCatCode(row?.code || "");
    setCatImpact(row?.defaultImpactCode || "MEDIUM");
    setCatTat(row?.defaultTatDays ?? 7);
    setCatActive(row ? row.isActive !== false : true);
    setCatModal({ open: true, row });
  };

  const openImpactModal = (row: TrackerImpactRow | null) => {
    setImpName(row?.name || "");
    setImpCode(row?.code || "");
    setImpRemind(row?.remindBeforeDays ?? 2);
    setImpEscalate(row?.escalateAfterDays ?? 1);
    setImpActive(row ? row.isActive !== false : true);
    setImpModal({ open: true, row });
  };

  const openStatusModal = (row: TrackerStatusRow | null) => {
    setStName(row?.name || "");
    setStCode(row?.code || "");
    setStSort(row?.sortOrder ?? 20);
    setStDefault(Boolean(row?.isDefault));
    setStTerminal(Boolean(row?.isTerminal));
    setStActive(row ? row.isActive !== false : true);
    setStModal({ open: true, row });
  };

  const openTargetModeModal = (row: TrackerTargetModeRow | null) => {
    setTmName(row?.name || "");
    setTmCode(row?.code || "");
    setTmRequiresDate(Boolean(row?.requiresDate));
    setTmSort(row?.sortOrder ?? 20);
    setTmActive(row ? row.isActive !== false : true);
    setTmModal({ open: true, row });
  };

  const openItemKindModal = (row: TrackerItemKindRow | null) => {
    setIkName(row?.name || "");
    setIkCode(row?.code || "");
    setIkSort(row?.sortOrder ?? 20);
    setIkActive(row ? row.isActive !== false : true);
    setIkModal({ open: true, row });
  };

  const handleSaveSite = async (e: React.FormEvent) => {
    e.preventDefault();
    const wings = siteWingsText
      .split(",")
      .map((w) => w.trim())
      .filter(Boolean);
    const res = await saveTrackerSiteAction({
      id: siteModal.row?.id,
      code: siteCode,
      name: siteName,
      siteType,
      wings,
      siteHeadId: siteHeadId || null,
      coordinatorId: siteCoordinatorId || null,
      sortOrder: siteModal.row?.sortOrder,
      isActive: siteActive,
    });
    if (!res.success) return toast.error(res.error || "Could not save site.");
    toast.success("Site master saved");
    setSiteModal({ open: false, row: null });
    await onRefresh();
  };

  const handleSaveTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await saveTrackerTeamAction({
      id: teamModal.row?.id,
      code: teamCode,
      name: teamName,
      leadUserId: teamLeadId || null,
      escalationUserId: teamEscId || null,
      sortOrder: teamModal.row?.sortOrder,
      isActive: teamActive,
    });
    if (!res.success) return toast.error(res.error || "Could not save action team.");
    toast.success("Action Team saved");
    setTeamModal({ open: false, row: null });
    await onRefresh();
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await saveTrackerCategoryAction({
      id: catModal.row?.id,
      code: catCode,
      name: catName,
      defaultImpactCode: catImpact,
      defaultTatDays: Number(catTat) || 7,
      isActive: catActive,
    });
    if (!res.success) return toast.error(res.error || "Could not save category.");
    toast.success("Category saved");
    setCatModal({ open: false, row: null });
    await onRefresh();
  };

  const handleSaveImpact = async (imp: TrackerImpactRow) => {
    const draft = impactEdits[imp.id] || {
      remind: imp.remindBeforeDays,
      escalate: imp.escalateAfterDays,
      digest: imp.digestFrequency,
    };
    setSavingImpactId(imp.id);
    try {
      const res = await saveTrackerImpactAction({
        id: imp.id,
        code: imp.code,
        name: imp.name,
        colorHex: imp.colorHex,
        remindBeforeDays: Number(draft.remind) || 0,
        escalateAfterDays: Number(draft.escalate) || 0,
        digestFrequency: draft.digest,
        sortOrder: imp.sortOrder,
        isActive: imp.isActive,
      });
      if (!res.success) return toast.error(res.error || "Could not save SLA rule.");
      toast.success(`${imp.name} SLA thresholds saved`);
      await onRefresh();
    } finally {
      setSavingImpactId(null);
    }
  };

  const handleSaveImpactModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await saveTrackerImpactAction({
      id: impModal.row?.id,
      code: impCode,
      name: impName,
      colorHex: impModal.row?.colorHex || "",
      remindBeforeDays: Number(impRemind) || 0,
      escalateAfterDays: Number(impEscalate) || 0,
      digestFrequency: impModal.row?.digestFrequency || "WEEKLY",
      sortOrder: impModal.row?.sortOrder,
      isActive: impActive,
    });
    if (!res.success) return toast.error(res.error || "Could not save impact master.");
    toast.success("Impact level saved");
    setImpModal({ open: false, row: null });
    await onRefresh();
  };

  const handleSaveStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await saveTrackerStatusAction({
      id: stModal.row?.id,
      code: stCode,
      name: stName,
      colorHex: stModal.row?.colorHex,
      isDefault: stDefault,
      isTerminal: stTerminal,
      sortOrder: Number(stSort) || 20,
      isActive: stActive,
    });
    if (!res.success) return toast.error(res.error || "Could not save status.");
    toast.success("Status master saved");
    setStModal({ open: false, row: null });
    await onRefresh();
  };

  const handleSaveTargetMode = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await saveTrackerTargetModeAction({
      id: tmModal.row?.id,
      code: tmCode,
      name: tmName,
      requiresDate: tmRequiresDate,
      sortOrder: Number(tmSort) || 20,
      isActive: tmActive,
    });
    if (!res.success) return toast.error(res.error || "Could not save target mode.");
    toast.success("Target mode saved");
    setTmModal({ open: false, row: null });
    await onRefresh();
  };

  const handleSaveItemKind = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await saveTrackerItemKindAction({
      id: ikModal.row?.id,
      code: ikCode,
      name: ikName,
      sortOrder: Number(ikSort) || 20,
      isActive: ikActive,
    });
    if (!res.success) return toast.error(res.error || "Could not save item type.");
    toast.success("Item type saved");
    setIkModal({ open: false, row: null });
    await onRefresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-sunken/40 px-4 py-3 text-[13px]">
        <div>
          <span className="font-semibold text-heading">Module-Scoped Meet User Master: </span>
          <span className="text-muted">
            {users.length} active user(s) with Chandak Meet access appear in Task Tracker owner &amp; assignee dropdowns.
          </span>
        </div>
        <Link
          href="/masters/module-users?module=CHANDAK_MEET"
          className="inline-flex min-h-10 md:min-h-8 items-center gap-1.5 rounded-md border border-border-active bg-surface px-3 text-[12.5px] font-medium text-accent-soft-text hover:bg-surface-hover"
        >
          Manage Module User Master
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>

      {!canAdmin && (
        <InlineAlert tone="info" title="View-Only Master Directory">
          Sites, Action Teams, Categories, Impacts, Statuses, Target Modes, and Record Types are managed by Meet Administrators.
        </InlineAlert>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Sites & Cross-Site Tracks (+ Wings Master) */}
        <section className="rounded-xl border border-border bg-surface p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-[14.5px] font-semibold text-heading">
              <Building2 className="h-4 w-4 text-accent-soft-text" aria-hidden />
              Sites, Tracks &amp; Wings ({sites.length})
            </h3>
            {canAdmin && (
              <AppButton type="button" size="sm" variant="secondary" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => openSiteModal(null)}>
                Add Site
              </AppButton>
            )}
          </div>
          <div className="divide-y divide-border">
            {sites.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12.5px]">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
                    <span className={cn(!s.isActive && "line-through text-muted")}>{s.name}</span>
                    {!s.isActive && <AppBadge variant="neutral">Inactive</AppBadge>}
                  </div>
                  <div className="text-[11.5px] text-muted">
                    Head: {s.siteHeadName || "Unassigned"} · Coordinator: {s.coordinatorName || "Unassigned"}
                  </div>
                  {s.wings.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {s.wings.map((w) => (
                        <span key={w} className="rounded border border-border bg-sunken px-1.5 py-0.5 text-[10.5px] text-subtle">
                          {w}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                {canAdmin && (
                  <AppButton type="button" size="sm" variant="outline" onClick={() => openSiteModal(s)}>
                    Configure
                  </AppButton>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Action Teams */}
        <section className="rounded-xl border border-border bg-surface p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-[14.5px] font-semibold text-heading">
              <Users className="h-4 w-4 text-accent-soft-text" aria-hidden />
              Action Teams &amp; Escalation ({teams.length})
            </h3>
            {canAdmin && (
              <AppButton type="button" size="sm" variant="secondary" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => openTeamModal(null)}>
                Add Team
              </AppButton>
            )}
          </div>
          <div className="divide-y divide-border">
            {teams.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12.5px]">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
                    <span className={cn(!t.isActive && "line-through text-muted")}>{t.name}</span>
                    {!t.isActive && <AppBadge variant="neutral">Inactive</AppBadge>}
                  </div>
                  <div className="text-[11.5px] text-muted">
                    Lead: {t.leadUserName || "Unassigned"} · Escalation: {t.escalationUserName || "Unassigned"}
                  </div>
                </div>
                {canAdmin && (
                  <AppButton type="button" size="sm" variant="outline" onClick={() => openTeamModal(t)}>
                    Assign
                  </AppButton>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Workflow Statuses Master */}
        <section className="rounded-xl border border-border bg-surface p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-[14.5px] font-semibold text-heading">
              <CheckCircle2 className="h-4 w-4 text-accent-soft-text" aria-hidden />
              Workflow Statuses Master ({statuses.length})
            </h3>
            {canAdmin && (
              <AppButton type="button" size="sm" variant="secondary" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => openStatusModal(null)}>
                Add Status
              </AppButton>
            )}
          </div>
          <div className="divide-y divide-border">
            {statuses.map((st) => (
              <div key={st.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12.5px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cn("h-2.5 w-2.5 rounded-full", statusDotClass(st.code, st.isTerminal))} aria-hidden />
                  <span className={cn("font-medium text-foreground", !st.isActive && "line-through text-muted")}>{st.name}</span>
                  <span className="font-mono text-[11px] text-muted">{st.code}</span>
                  {st.isDefault && <AppBadge variant="info">Default</AppBadge>}
                  {st.isTerminal && <AppBadge variant="success">Terminal</AppBadge>}
                  {!st.isActive && <AppBadge variant="neutral">Inactive</AppBadge>}
                </div>
                {canAdmin && (
                  <AppButton type="button" size="sm" variant="outline" onClick={() => openStatusModal(st)}>
                    Edit
                  </AppButton>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Target Modes Master */}
        <section className="rounded-xl border border-border bg-surface p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-[14.5px] font-semibold text-heading">
              <CalendarClock className="h-4 w-4 text-accent-soft-text" aria-hidden />
              Target Modes Master ({targetModes.length})
            </h3>
            {canAdmin && (
              <AppButton type="button" size="sm" variant="secondary" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => openTargetModeModal(null)}>
                Add Mode
              </AppButton>
            )}
          </div>
          <div className="divide-y divide-border">
            {targetModes.map((tm) => (
              <div key={tm.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12.5px]">
                <div>
                  <div className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                    <span className={cn(!tm.isActive && "line-through text-muted")}>{tm.name}</span>
                    <span className="font-mono text-[11px] text-muted">{tm.code}</span>
                    {tm.requiresDate && <AppBadge variant="accent">Requires Date</AppBadge>}
                    {!tm.isActive && <AppBadge variant="neutral">Inactive</AppBadge>}
                  </div>
                </div>
                {canAdmin && (
                  <AppButton type="button" size="sm" variant="outline" onClick={() => openTargetModeModal(tm)}>
                    Edit
                  </AppButton>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Categories */}
        <section className="rounded-xl border border-border bg-surface p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-[14.5px] font-semibold text-heading">
              <Tag className="h-4 w-4 text-accent-soft-text" aria-hidden />
              Issue Categories ({categories.length})
            </h3>
            {canAdmin && (
              <AppButton type="button" size="sm" variant="secondary" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => openCatModal(null)}>
                Add Category
              </AppButton>
            )}
          </div>
          <div className="divide-y divide-border">
            {categories.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12.5px]">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
                    <span className={cn(!c.isActive && "line-through text-muted")}>{c.name}</span>
                    {!c.isActive && <AppBadge variant="neutral">Inactive</AppBadge>}
                  </div>
                  <div className="text-[11.5px] text-muted">
                    Default Impact: {c.defaultImpactCode} · Target TAT: {c.defaultTatDays}d
                  </div>
                </div>
                {canAdmin && (
                  <AppButton type="button" size="sm" variant="outline" onClick={() => openCatModal(c)}>
                    Edit
                  </AppButton>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Impact SLA Rules */}
        <section className="rounded-xl border border-border bg-surface p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-[14.5px] font-semibold text-heading">
              <ShieldAlert className="h-4 w-4 text-accent-soft-text" aria-hidden />
              Impact SLA &amp; Escalation Windows ({impacts.length})
            </h3>
            {canAdmin && (
              <AppButton type="button" size="sm" variant="secondary" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => openImpactModal(null)}>
                Add Impact
              </AppButton>
            )}
          </div>
          <div className="space-y-3">
            {impacts.map((imp) => {
              const draft = impactEdits[imp.id] || {
                remind: imp.remindBeforeDays,
                escalate: imp.escalateAfterDays,
                digest: imp.digestFrequency,
              };
              return (
                <div key={imp.id} className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-sunken/40 p-2.5 text-[12px]">
                  <div className="min-w-[110px] flex-1">
                    <div className="flex items-center gap-1.5 font-semibold text-heading">
                      <span className={cn("h-2.5 w-2.5 rounded-full", impactDotClass(imp.code))} aria-hidden />
                      <span className={cn(!imp.isActive && "line-through text-muted")}>{imp.name}</span>
                    </div>
                  </div>
                  <div className="w-24">
                    <label className="mb-0.5 block text-[10.5px] text-muted">Remind (d)</label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      disabled={!canAdmin}
                      value={draft.remind}
                      onChange={(e) =>
                        setImpactEdits((prev) => ({
                          ...prev,
                          [imp.id]: { ...draft, remind: Number(e.target.value) },
                        }))
                      }
                      className={fieldCls}
                    />
                  </div>
                  <div className="w-24">
                    <label className="mb-0.5 block text-[10.5px] text-muted">Escalate (+d)</label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      disabled={!canAdmin}
                      value={draft.escalate}
                      onChange={(e) =>
                        setImpactEdits((prev) => ({
                          ...prev,
                          [imp.id]: { ...draft, escalate: Number(e.target.value) },
                        }))
                      }
                      className={fieldCls}
                    />
                  </div>
                  {canAdmin && (
                    <div className="flex gap-1.5">
                      <AppButton
                        type="button"
                        size="sm"
                        variant="outline"
                        isLoading={savingImpactId === imp.id}
                        onClick={() => handleSaveImpact(imp)}
                      >
                        Save
                      </AppButton>
                      <AppButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => openImpactModal(imp)}
                      >
                        Edit
                      </AppButton>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Record Item Types Master */}
        <section className="rounded-xl border border-border bg-surface p-4 lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-[14.5px] font-semibold text-heading">
              <Layers className="h-4 w-4 text-accent-soft-text" aria-hidden />
              Record Item Types Master ({itemKinds.length})
            </h3>
            {canAdmin && (
              <AppButton type="button" size="sm" variant="secondary" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => openItemKindModal(null)}>
                Add Item Type
              </AppButton>
            )}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {itemKinds.map((ik) => (
              <div key={ik.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-sunken/30 px-3 py-2 text-[12.5px]">
                <div className="flex items-center gap-2">
                  <span className={cn("font-medium text-foreground", !ik.isActive && "line-through text-muted")}>{ik.name}</span>
                  <span className="font-mono text-[11px] text-muted">{ik.code}</span>
                  {!ik.isActive && <AppBadge variant="neutral">Inactive</AppBadge>}
                </div>
                {canAdmin && (
                  <AppButton type="button" size="sm" variant="outline" onClick={() => openItemKindModal(ik)}>
                    Edit
                  </AppButton>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Site Editor Dialog */}
      <Dialog open={siteModal.open} onOpenChange={(o) => setSiteModal((p) => ({ ...p, open: o }))}>
        <DialogContent aria-describedby={undefined} className="max-w-md">
          <DialogHeader>
            <DialogTitle>{siteModal.row ? "Configure Site" : "Add Tracker Site"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveSite} className="space-y-3">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Site Name *</label>
              <input type="text" value={siteName} onChange={(e) => setSiteName(e.target.value)} className={fieldCls} />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Code</label>
              <input type="text" value={siteCode} onChange={(e) => setSiteCode(e.target.value)} className={fieldCls} placeholder="Auto if empty" />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Track Type</label>
              <select value={siteType} onChange={(e) => setSiteType(e.target.value as "PROJECT" | "CROSS_SITE")} className={fieldCls}>
                <option value="PROJECT">Project Site</option>
                <option value="CROSS_SITE">Cross-Site Functional Track (Safety / Quality)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Wings / Areas Master (comma-separated)</label>
              <input type="text" value={siteWingsText} onChange={(e) => setSiteWingsText(e.target.value)} placeholder="e.g. Wing A, Wing B, Tower C, Club House" className={fieldCls} />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Site Head</label>
              <select value={siteHeadId} onChange={(e) => setSiteHeadId(e.target.value)} className={fieldCls}>
                <option value="">— Unassigned —</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.fullName}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Site Coordinator</label>
              <select value={siteCoordinatorId} onChange={(e) => setSiteCoordinatorId(e.target.value)} className={fieldCls}>
                <option value="">— Unassigned —</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.fullName}</option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={siteActive} onChange={(e) => setSiteActive(e.target.checked)} className="h-4 w-4" />
              Active in dropdowns
            </label>
            <DialogFooter className="gap-2">
              <AppButton type="button" variant="outline" onClick={() => setSiteModal({ open: false, row: null })}>Cancel</AppButton>
              <AppButton type="submit">Save Site</AppButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Team Editor Dialog */}
      <Dialog open={teamModal.open} onOpenChange={(o) => setTeamModal((p) => ({ ...p, open: o }))}>
        <DialogContent aria-describedby={undefined} className="max-w-md">
          <DialogHeader>
            <DialogTitle>{teamModal.row ? "Configure Action Team" : "Add Action Team"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveTeam} className="space-y-3">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Team Name *</label>
              <input type="text" value={teamName} onChange={(e) => setTeamName(e.target.value)} className={fieldCls} />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Code</label>
              <input type="text" value={teamCode} onChange={(e) => setTeamCode(e.target.value)} className={fieldCls} />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Team Lead</label>
              <select value={teamLeadId} onChange={(e) => setTeamLeadId(e.target.value)} className={fieldCls}>
                <option value="">— Unassigned —</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.fullName}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Escalation Head</label>
              <select value={teamEscId} onChange={(e) => setTeamEscId(e.target.value)} className={fieldCls}>
                <option value="">— Unassigned —</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.fullName}</option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={teamActive} onChange={(e) => setTeamActive(e.target.checked)} className="h-4 w-4" />
              Active in dropdowns
            </label>
            <DialogFooter className="gap-2">
              <AppButton type="button" variant="outline" onClick={() => setTeamModal({ open: false, row: null })}>Cancel</AppButton>
              <AppButton type="submit">Save Team</AppButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Category Editor Dialog */}
      <Dialog open={catModal.open} onOpenChange={(o) => setCatModal((p) => ({ ...p, open: o }))}>
        <DialogContent aria-describedby={undefined} className="max-w-md">
          <DialogHeader>
            <DialogTitle>{catModal.row ? "Edit Category" : "Add Issue Category"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveCategory} className="space-y-3">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Category Name *</label>
              <input type="text" value={catName} onChange={(e) => setCatName(e.target.value)} className={fieldCls} />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Code</label>
              <input type="text" value={catCode} onChange={(e) => setCatCode(e.target.value)} className={fieldCls} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-muted">Default Impact</label>
                <select value={catImpact} onChange={(e) => setCatImpact(e.target.value)} className={fieldCls}>
                  {impacts.map((i) => (
                    <option key={i.id} value={i.code}>{i.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-muted">Default TAT (days)</label>
                <input type="number" min={1} max={180} value={catTat} onChange={(e) => setCatTat(Number(e.target.value))} className={fieldCls} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={catActive} onChange={(e) => setCatActive(e.target.checked)} className="h-4 w-4" />
              Active in dropdowns
            </label>
            <DialogFooter className="gap-2">
              <AppButton type="button" variant="outline" onClick={() => setCatModal({ open: false, row: null })}>Cancel</AppButton>
              <AppButton type="submit">Save Category</AppButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Impact Editor Dialog */}
      <Dialog open={impModal.open} onOpenChange={(o) => setImpModal((p) => ({ ...p, open: o }))}>
        <DialogContent aria-describedby={undefined} className="max-w-md">
          <DialogHeader>
            <DialogTitle>{impModal.row ? "Edit Impact Level" : "Add Impact Level"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveImpactModal} className="space-y-3">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Impact Label *</label>
              <input type="text" value={impName} onChange={(e) => setImpName(e.target.value)} className={fieldCls} />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Code</label>
              <input type="text" value={impCode} onChange={(e) => setImpCode(e.target.value)} className={fieldCls} placeholder="Auto if empty" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-muted">Remind (d before)</label>
                <input type="number" min={0} max={30} value={impRemind} onChange={(e) => setImpRemind(Number(e.target.value))} className={fieldCls} />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-muted">Escalate (+d late)</label>
                <input type="number" min={0} max={30} value={impEscalate} onChange={(e) => setImpEscalate(Number(e.target.value))} className={fieldCls} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={impActive} onChange={(e) => setImpActive(e.target.checked)} className="h-4 w-4" />
              Active in dropdowns
            </label>
            <DialogFooter className="gap-2">
              <AppButton type="button" variant="outline" onClick={() => setImpModal({ open: false, row: null })}>Cancel</AppButton>
              <AppButton type="submit">Save Impact</AppButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Status Editor Dialog */}
      <Dialog open={stModal.open} onOpenChange={(o) => setStModal((p) => ({ ...p, open: o }))}>
        <DialogContent aria-describedby={undefined} className="max-w-md">
          <DialogHeader>
            <DialogTitle>{stModal.row ? "Edit Workflow Status" : "Add Workflow Status"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveStatus} className="space-y-3">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Status Label *</label>
              <input type="text" value={stName} onChange={(e) => setStName(e.target.value)} className={fieldCls} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-muted">Code</label>
                <input type="text" value={stCode} onChange={(e) => setStCode(e.target.value)} className={fieldCls} />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-muted">Sort Order</label>
                <input type="number" min={1} max={500} value={stSort} onChange={(e) => setStSort(Number(e.target.value))} className={fieldCls} />
              </div>
            </div>
            <div className="space-y-2 rounded-lg border border-border bg-sunken/30 p-3 text-[13px]">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={stDefault} onChange={(e) => setStDefault(e.target.checked)} className="h-4 w-4" />
                Default initial status for new items
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={stTerminal} onChange={(e) => setStTerminal(e.target.checked)} className="h-4 w-4" />
                Terminal / Closure status (marks completion)
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={stActive} onChange={(e) => setStActive(e.target.checked)} className="h-4 w-4" />
                Active in dropdowns &amp; Board columns
              </label>
            </div>
            <DialogFooter className="gap-2">
              <AppButton type="button" variant="outline" onClick={() => setStModal({ open: false, row: null })}>Cancel</AppButton>
              <AppButton type="submit">Save Status</AppButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Target Mode Editor Dialog */}
      <Dialog open={tmModal.open} onOpenChange={(o) => setTmModal((p) => ({ ...p, open: o }))}>
        <DialogContent aria-describedby={undefined} className="max-w-md">
          <DialogHeader>
            <DialogTitle>{tmModal.row ? "Edit Target Mode" : "Add Target Mode"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveTargetMode} className="space-y-3">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Mode Name *</label>
              <input type="text" value={tmName} onChange={(e) => setTmName(e.target.value)} className={fieldCls} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-muted">Code</label>
                <input type="text" value={tmCode} onChange={(e) => setTmCode(e.target.value)} className={fieldCls} />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-muted">Sort Order</label>
                <input type="number" min={1} max={500} value={tmSort} onChange={(e) => setTmSort(Number(e.target.value))} className={fieldCls} />
              </div>
            </div>
            <div className="space-y-2 rounded-lg border border-border bg-sunken/30 p-3 text-[13px]">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={tmRequiresDate} onChange={(e) => setTmRequiresDate(e.target.checked)} className="h-4 w-4" />
                Enables Calendar Date input
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={tmActive} onChange={(e) => setTmActive(e.target.checked)} className="h-4 w-4" />
                Active in dropdowns
              </label>
            </div>
            <DialogFooter className="gap-2">
              <AppButton type="button" variant="outline" onClick={() => setTmModal({ open: false, row: null })}>Cancel</AppButton>
              <AppButton type="submit">Save Mode</AppButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Item Kind Editor Dialog */}
      <Dialog open={ikModal.open} onOpenChange={(o) => setIkModal((p) => ({ ...p, open: o }))}>
        <DialogContent aria-describedby={undefined} className="max-w-md">
          <DialogHeader>
            <DialogTitle>{ikModal.row ? "Edit Item Type" : "Add Item Type"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveItemKind} className="space-y-3">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Item Type Label *</label>
              <input type="text" value={ikName} onChange={(e) => setIkName(e.target.value)} className={fieldCls} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-muted">Code</label>
                <input type="text" value={ikCode} onChange={(e) => setIkCode(e.target.value)} className={fieldCls} />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-muted">Sort Order</label>
                <input type="number" min={1} max={500} value={ikSort} onChange={(e) => setIkSort(Number(e.target.value))} className={fieldCls} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={ikActive} onChange={(e) => setIkActive(e.target.checked)} className="h-4 w-4" />
              Active in dropdowns
            </label>
            <DialogFooter className="gap-2">
              <AppButton type="button" variant="outline" onClick={() => setIkModal({ open: false, row: null })}>Cancel</AppButton>
              <AppButton type="submit">Save Type</AppButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface TrackerMailSettingsViewProps {
  canAdmin: boolean;
  config: TrackerMailConfig;
  users: TrackerUserOption[];
  onRefresh: () => Promise<void>;
}

const WEEKDAYS: TrackerMailConfig["weekly_digest_weekday"][] = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
];

export function TrackerMailSettingsView({ canAdmin, config, users, onRefresh }: TrackerMailSettingsViewProps) {
  const [draft, setDraft] = useState<TrackerMailConfig>(config);
  const [saving, setSaving] = useState(false);
  const [sendingNow, setSendingNow] = useState(false);

  const toggleUser = (id: string) => {
    setDraft((prev) => {
      const exists = prev.recipient_user_ids.includes(id);
      return {
        ...prev,
        recipient_user_ids: exists
          ? prev.recipient_user_ids.filter((u) => u !== id)
          : [...prev.recipient_user_ids, id],
      };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await saveTrackerMailConfigAction(draft);
      if (!res.success) return toast.error(res.error || "Could not save mail settings.");
      toast.success("Weekly Digest & trigger rules saved");
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleSendDigestNow = async () => {
    setSendingNow(true);
    try {
      const res = await sendTrackerWeeklyDigestNowAction();
      if (!res.success) return toast.error(res.error || "Could not dispatch Weekly Digest.");
      toast.success(`Weekly Red Flag Digest queued (${res.openCount ?? 0} open items, ${res.recipientsCount ?? 0} recipients)`);
    } finally {
      setSendingNow(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="space-y-4 rounded-xl border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-[15px] font-semibold text-heading">
              <Mail className="h-4 w-4 text-accent-soft-text" aria-hidden />
              Weekly Red Flag Digest &amp; Automated Triggers
            </h3>
            <Link
              href="/meet/automations/emails"
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-accent-soft-text hover:underline"
            >
              Edit Email Templates
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Digest Day (IST)</label>
              <select
                disabled={!canAdmin}
                value={draft.weekly_digest_weekday}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    weekly_digest_weekday: e.target.value as TrackerMailConfig["weekly_digest_weekday"],
                  }))
                }
                className={fieldCls}
              >
                {WEEKDAYS.map((w) => (
                  <option key={w} value={w}>{w}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted">Digest Time (IST 24h)</label>
              <input
                type="time"
                disabled={!canAdmin}
                value={draft.weekly_digest_time_ist}
                onChange={(e) => setDraft((p) => ({ ...p, weekly_digest_time_ist: e.target.value }))}
                className={fieldCls}
              />
            </div>
          </div>

          <div className="space-y-2.5 rounded-lg border border-border bg-sunken/50 p-3 text-[13px]">
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span>Enable Weekly Red Flag Review Digest</span>
              <input
                type="checkbox"
                disabled={!canAdmin}
                checked={draft.weekly_digest_enabled}
                onChange={(e) => setDraft((p) => ({ ...p, weekly_digest_enabled: e.target.checked }))}
                className="h-4 w-4"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span>Enable Target Revision Alert Emails</span>
              <input
                type="checkbox"
                disabled={!canAdmin}
                checked={draft.target_revision_alert_enabled}
                onChange={(e) => setDraft((p) => ({ ...p, target_revision_alert_enabled: e.target.checked }))}
                className="h-4 w-4"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span>Enable Due-Soon SLA Reminders</span>
              <input
                type="checkbox"
                disabled={!canAdmin}
                checked={draft.due_soon_enabled}
                onChange={(e) => setDraft((p) => ({ ...p, due_soon_enabled: e.target.checked }))}
                className="h-4 w-4"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span>Enable Overdue Escalation Alerts</span>
              <input
                type="checkbox"
                disabled={!canAdmin}
                checked={draft.overdue_escalation_enabled}
                onChange={(e) => setDraft((p) => ({ ...p, overdue_escalation_enabled: e.target.checked }))}
                className="h-4 w-4"
              />
            </label>
          </div>

          {canAdmin && (
            <div className="flex flex-wrap gap-2">
              <AppButton type="button" isLoading={saving} leftIcon={<Save className="h-4 w-4" />} onClick={handleSave}>
                Save Schedule &amp; Rules
              </AppButton>
              <AppButton
                type="button"
                variant="outline"
                isLoading={sendingNow}
                leftIcon={<Send className="h-4 w-4" />}
                onClick={handleSendDigestNow}
              >
                Send Weekly Digest Now
              </AppButton>
            </div>
          )}
        </section>

        <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <div>
            <h3 className="text-[15px] font-semibold text-heading">Management Digest Recipients</h3>
            <p className="text-[12px] text-muted">
              Selected Chandak Meet users receive the consolidated Monday review digest automatically alongside Site Heads and Team Leads.
            </p>
          </div>
          <div className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {users.map((u) => {
              const checked = draft.recipient_user_ids.includes(u.id);
              return (
                <label
                  key={u.id}
                  className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-[12.5px] hover:bg-surface-hover"
                >
                  <div>
                    <div className="font-medium text-foreground">{u.fullName}</div>
                    <div className="text-[11px] text-muted">{u.email}</div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!canAdmin}
                    checked={checked}
                    onChange={() => toggleUser(u.id)}
                    className="h-4 w-4"
                  />
                </label>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
