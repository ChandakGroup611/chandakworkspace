"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Building2, ExternalLink, Mail, Plus, Save, Send, ShieldAlert, Tag, Users } from "lucide-react";
import { toast } from "react-toastify";
import type {
  TrackerCategoryRow,
  TrackerImpactRow,
  TrackerSiteRow,
  TrackerTeamRow,
  TrackerUserOption,
} from "@/lib/actions/meet/tracker";
import type { TrackerMailConfig } from "@/lib/meet/tracker-jobs-internal";
import {
  saveTrackerCategoryAction,
  saveTrackerImpactAction,
  saveTrackerMailConfigAction,
  saveTrackerSiteAction,
  saveTrackerTeamAction,
  sendTrackerWeeklyDigestNowAction,
} from "@/lib/actions/meet/tracker";
import { AppButton } from "@/components/ui/AppButton";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/feedback/States";

const fieldCls =
  "h-11 md:h-9 w-full rounded-md border border-border bg-surface px-3 text-[16px] md:text-[13.5px] text-foreground focus:border-primary focus:outline-none";

interface TrackerMastersViewProps {
  canAdmin: boolean;
  sites: TrackerSiteRow[];
  teams: TrackerTeamRow[];
  categories: TrackerCategoryRow[];
  impacts: TrackerImpactRow[];
  users: TrackerUserOption[];
  onRefresh: () => Promise<void>;
}

export function TrackerMastersView({
  canAdmin,
  sites,
  teams,
  categories,
  impacts,
  users,
  onRefresh,
}: TrackerMastersViewProps) {
  const [siteModal, setSiteModal] = useState<{ open: boolean; row: TrackerSiteRow | null }>({ open: false, row: null });
  const [siteName, setSiteName] = useState("");
  const [siteCode, setSiteCode] = useState("");
  const [siteType, setSiteType] = useState<"PROJECT" | "CROSS_SITE">("PROJECT");
  const [siteHeadId, setSiteHeadId] = useState("");
  const [siteCoordinatorId, setSiteCoordinatorId] = useState("");

  const [teamModal, setTeamModal] = useState<{ open: boolean; row: TrackerTeamRow | null }>({ open: false, row: null });
  const [teamName, setTeamName] = useState("");
  const [teamCode, setTeamCode] = useState("");
  const [teamLeadId, setTeamLeadId] = useState("");
  const [teamEscId, setTeamEscId] = useState("");

  const [catModal, setCatModal] = useState<{ open: boolean; row: TrackerCategoryRow | null }>({ open: false, row: null });
  const [catName, setCatName] = useState("");
  const [catCode, setCatCode] = useState("");
  const [catImpact, setCatImpact] = useState("MEDIUM");
  const [catTat, setCatTat] = useState(7);

  const [savingImpactId, setSavingImpactId] = useState<string | null>(null);
  const [impactEdits, setImpactEdits] = useState<Record<string, { remind: number; escalate: number; digest: string }>>(() =>
    Object.fromEntries(
      impacts.map((imp) => [
        imp.id,
        { remind: imp.remindBeforeDays, escalate: imp.escalateAfterDays, digest: imp.digestFrequency },
      ])
    )
  );

  const openSiteModal = (row: TrackerSiteRow | null) => {
    setSiteName(row?.name || "");
    setSiteCode(row?.code || "");
    setSiteType(row?.siteType || "PROJECT");
    setSiteHeadId(row?.siteHeadId || "");
    setSiteCoordinatorId(row?.coordinatorId || "");
    setSiteModal({ open: true, row });
  };

  const openTeamModal = (row: TrackerTeamRow | null) => {
    setTeamName(row?.name || "");
    setTeamCode(row?.code || "");
    setTeamLeadId(row?.leadUserId || "");
    setTeamEscId(row?.escalationUserId || "");
    setTeamModal({ open: true, row });
  };

  const openCatModal = (row: TrackerCategoryRow | null) => {
    setCatName(row?.name || "");
    setCatCode(row?.code || "");
    setCatImpact(row?.defaultImpactCode || "MEDIUM");
    setCatTat(row?.defaultTatDays ?? 7);
    setCatModal({ open: true, row });
  };

  const handleSaveSite = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await saveTrackerSiteAction({
      id: siteModal.row?.id,
      code: siteCode,
      name: siteName,
      siteType,
      siteHeadId: siteHeadId || null,
      coordinatorId: siteCoordinatorId || null,
      sortOrder: siteModal.row?.sortOrder,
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
        name: imp.name,
        colorHex: imp.colorHex,
        remindBeforeDays: Number(draft.remind) || 0,
        escalateAfterDays: Number(draft.escalate) || 0,
        digestFrequency: draft.digest,
      });
      if (!res.success) return toast.error(res.error || "Could not save SLA rule.");
      toast.success(`${imp.name} SLA thresholds saved`);
      await onRefresh();
    } finally {
      setSavingImpactId(null);
    }
  };

  return (
    <div className="space-y-4">
      {!canAdmin && (
        <InlineAlert tone="info" title="View-Only Master Directory">
          Site Heads, Action Team Leads, Categories, and SLA thresholds are managed by Meet Administrators. Users shown here are automatically scoped from active Chandak Meet users ({users.length} members).
        </InlineAlert>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Sites & Cross-Site Tracks */}
        <section className="rounded-xl border border-border bg-surface p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-[14.5px] font-semibold text-heading">
              <Building2 className="h-4 w-4 text-accent-soft-text" aria-hidden />
              Sites &amp; Cross-Site Tracks ({sites.length})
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
                <div>
                  <div className="font-medium text-foreground">{s.name}</div>
                  <div className="text-[11.5px] text-muted">
                    Head: {s.siteHeadName || "Unassigned"} · Coordinator: {s.coordinatorName || "Unassigned"}
                  </div>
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
                  <div className="font-medium text-foreground">{t.name}</div>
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
                  <div className="font-medium text-foreground">{c.name}</div>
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
          <div className="mb-3">
            <h3 className="flex items-center gap-2 text-[14.5px] font-semibold text-heading">
              <ShieldAlert className="h-4 w-4 text-accent-soft-text" aria-hidden />
              Impact SLA &amp; Escalation Windows
            </h3>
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
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: imp.colorHex }} aria-hidden />
                      {imp.name}
                    </div>
                  </div>
                  <div className="w-24">
                    <label className="mb-0.5 block text-[10.5px] text-muted">Remind (d before)</label>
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
                    <label className="mb-0.5 block text-[10.5px] text-muted">Escalate (+d late)</label>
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
                    <AppButton
                      type="button"
                      size="sm"
                      variant="outline"
                      isLoading={savingImpactId === imp.id}
                      onClick={() => handleSaveImpact(imp)}
                    >
                      Save
                    </AppButton>
                  )}
                </div>
              );
            })}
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
            <DialogFooter className="gap-2">
              <AppButton type="button" variant="outline" onClick={() => setCatModal({ open: false, row: null })}>Cancel</AppButton>
              <AppButton type="submit">Save Category</AppButton>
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
