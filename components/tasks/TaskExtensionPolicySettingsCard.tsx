"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { ShieldCheck, Save, Loader2 } from "lucide-react";
import { AppCard } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import {
  getTaskExtensionPolicyAction,
  saveTaskExtensionPolicyAction,
} from "@/lib/actions/task-governance";
import type { TaskExtensionPolicy } from "@/lib/tasks/extension-policy";

export function TaskExtensionPolicySettingsCard() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [policy, setPolicy] = useState<TaskExtensionPolicy>({
    policy_key: "DEFAULT",
    self_extend_max_days: 2,
    tl_approval_max_days: 5,
    manager_approval_min_days: 10,
    mid_tier_approver: "MANAGER",
    super_admin_can_direct_extend: true,
  });

  useEffect(() => {
    let cancelled = false;
    getTaskExtensionPolicyAction()
      .then((res) => {
        if (!cancelled && res.ok && res.policy) {
          setPolicy(res.policy);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await saveTaskExtensionPolicyAction({
        self_extend_max_days: policy.self_extend_max_days,
        tl_approval_max_days: policy.tl_approval_max_days,
        manager_approval_min_days: policy.manager_approval_min_days,
        mid_tier_approver: policy.mid_tier_approver,
        super_admin_can_direct_extend: policy.super_admin_can_direct_extend,
      });
      if (!res.ok) {
        toast.error(res.error || "Failed to save due-date extension policy");
        return;
      }
      if (res.policy) {
        setPolicy(res.policy);
      }
      toast.success("Task due-date extension thresholds saved");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppCard className="p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
        <div>
          <h2 className="text-[15px] font-semibold text-foreground flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-accent-soft-text" />
            <span>Task due-date extension approval policy</span>
          </h2>
          <p className="text-xs text-muted mt-0.5">
            Set day thresholds controlling when task assignees self-extend vs route for Reporting Manager (TL) or Department Head approval.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="py-6 flex items-center gap-2 text-xs text-muted">
          <ChandakLoader size="sm" subtitle="Loading policy…" />
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-foreground">
                Self-extend limit (days)
              </label>
              <input
                type="number"
                min={0}
                max={30}
                value={policy.self_extend_max_days}
                onChange={(e) =>
                  setPolicy((p) => ({ ...p, self_extend_max_days: Number(e.target.value || 0) }))
                }
                className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm tabular-nums"
              />
              <p className="text-[11px] text-muted">
                Extensions ≤ {policy.self_extend_max_days} days apply immediately.
              </p>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-foreground">
                TL (Reportee manager) limit (days)
              </label>
              <input
                type="number"
                min={policy.self_extend_max_days}
                max={90}
                value={policy.tl_approval_max_days}
                onChange={(e) =>
                  setPolicy((p) => ({ ...p, tl_approval_max_days: Number(e.target.value || 0) }))
                }
                className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm tabular-nums"
              />
              <p className="text-[11px] text-muted">
                {policy.self_extend_max_days + 1}–{policy.tl_approval_max_days} days routes to TL (`manager_id`).
              </p>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-foreground">
                Manager / Head threshold (days)
              </label>
              <input
                type="number"
                min={policy.tl_approval_max_days}
                max={365}
                value={policy.manager_approval_min_days}
                onChange={(e) =>
                  setPolicy((p) => ({ ...p, manager_approval_min_days: Number(e.target.value || 0) }))
                }
                className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm tabular-nums"
              />
              <p className="text-[11px] text-muted">
                &gt; {policy.manager_approval_min_days} days always requires Manager / HOD approval.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-sunken/60 p-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-foreground">
                Approver for {policy.tl_approval_max_days + 1}–{policy.manager_approval_min_days} days
              </label>
              <select
                value={policy.mid_tier_approver}
                onChange={(e) =>
                  setPolicy((p) => ({
                    ...p,
                    mid_tier_approver: e.target.value === "TL" ? "TL" : "MANAGER",
                  }))
                }
                className="h-9 rounded-md border border-border bg-surface px-2.5 text-xs font-medium"
              >
                <option value="MANAGER">Manager / Dept Head approval</option>
                <option value="TL">TL approval (Manager only above {policy.manager_approval_min_days}d)</option>
              </select>
            </div>

            <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={policy.super_admin_can_direct_extend}
                onChange={(e) =>
                  setPolicy((p) => ({ ...p, super_admin_can_direct_extend: e.target.checked }))
                }
                className="h-4 w-4 rounded border-border accent-primary"
              />
              <span>Super Admin can bypass approval and extend directly</span>
            </label>
          </div>

          <div className="flex justify-end">
            <AppButton
              type="submit"
              variant="primary"
              size="sm"
              disabled={saving}
              leftIcon={saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            >
              {saving ? "Saving…" : "Save extension policy"}
            </AppButton>
          </div>
        </form>
      )}
    </AppCard>
  );
}
