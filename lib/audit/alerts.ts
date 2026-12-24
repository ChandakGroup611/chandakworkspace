import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getModuleScopedUsers } from "@/lib/permissions/module-users";
import type { ModuleScope } from "@/lib/permissions/module-access";
import { filterEligibleUserIdsForEmail } from "@/lib/email/recipient-policy";
import { processEmailQueueAsync } from "@/lib/actions/email-queue";
import {
  formatAuditExposureInr,
  isAuditExceptionInUserScope,
  type AuditProjectMatcher,
} from "@/lib/audit/live-summary";
import { loadAuditProjectMatchers, writeAuditTrail } from "@/lib/audit/trail";

export interface HighRiskAlertExceptionInput {
  record_key: string;
  amount_inr: number;
  party_name: string;
  project: string;
  company: string;
  txn_date: string | null;
  department_id?: string | null;
  project_id?: string | null;
  risk_rating?: string | null;
  ai_risk_score?: number | null;
}

export interface ScopedAuditOwnerCandidate {
  id: string;
  full_name: string;
  email: string | null;
  role_code: string | null;
  scope: ModuleScope | Record<string, unknown> | null;
}

export interface MatchedOwnerAlertBatch<T extends HighRiskAlertExceptionInput = HighRiskAlertExceptionInput> {
  owner: ScopedAuditOwnerCandidate;
  exceptions: T[];
  totalExposureInr: number;
}

const ALERT_OWNER_ROLES = new Set(["AUDIT_ADMIN", "AUDIT_LEAD"]);

export function isHighRiskAlertCandidate(exc: {
  risk_rating?: string | null;
  ai_risk_score?: number | null;
}): boolean {
  if (exc.ai_risk_score !== null && exc.ai_risk_score !== undefined) {
    const score = Number(exc.ai_risk_score);
    const rating = String(exc.risk_rating || "").toUpperCase();
    return score >= 70 || (rating === "CRITICAL" && score >= 40);
  }
  const rating = String(exc.risk_rating || "").toUpperCase();
  return rating === "CRITICAL" || rating === "HIGH";
}

/**
 * Matches only new high-risk exceptions to active Audit Owners (`AUDIT_ADMIN` / `AUDIT_LEAD`)
 * strictly respecting each owner's `user_module_access` project/department scope.
 */
export function matchNewHighRiskExceptionsToOwners<T extends HighRiskAlertExceptionInput>(
  newExceptions: T[],
  owners: ScopedAuditOwnerCandidate[],
  permittedProjects: AuditProjectMatcher[]
): MatchedOwnerAlertBatch<T>[] {
  const highRisk = newExceptions.filter((e) => isHighRiskAlertCandidate(e));
  if (highRisk.length === 0 || owners.length === 0) return [];

  const batches: MatchedOwnerAlertBatch<T>[] = [];
  const seenOwnerIds = new Set<string>();

  for (const owner of owners) {
    if (!owner.id || seenOwnerIds.has(owner.id)) continue;
    const role = String(owner.role_code || "").toUpperCase();
    if (!ALERT_OWNER_ROLES.has(role)) continue;

    const rawScope = owner.scope as ModuleScope | undefined;
    if (rawScope?.type === "none") continue;

    const matched = highRisk.filter((exc) =>
      isAuditExceptionInUserScope(exc, rawScope, permittedProjects, false)
    );
    if (matched.length === 0) continue;

    seenOwnerIds.add(owner.id);
    const totalExposureInr = matched.reduce((s, item) => s + Number(item.amount_inr || 0), 0);
    batches.push({ owner, exceptions: matched, totalExposureInr });
  }

  return batches;
}

function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildAlertEmailHtml(params: {
  recipientName: string;
  ruleKey: string;
  ruleTitle: string;
  controlCode: string;
  runId: string;
  items: HighRiskAlertExceptionInput[];
  totalExposureInr: number;
  targetUrl: string;
}): string {
  const rowsHtml = params.items
    .slice(0, 8)
    .map(
      (item) =>
        `<tr>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-family:monospace;font-size:12px;">${escapeHtml(item.record_key)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:13px;">${escapeHtml(item.party_name || "-")}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:13px;">${escapeHtml(item.project || item.company || "-")}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:13px;text-align:right;font-weight:600;">${escapeHtml(formatAuditExposureInr(item.amount_inr))}</td>
        </tr>`
    )
    .join("");

  const overflowCount = Math.max(0, params.items.length - 8);
  return `
    <div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:640px;margin:0 auto;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;color:#0f172a;background:#ffffff;">
      <div style="background:#991b1b;color:#ffffff;padding:16px 20px;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.06em;opacity:0.9;">Chandak Audit Lens · Continuous Assurance Alert</div>
        <h2 style="margin:6px 0 0;font-size:18px;font-weight:700;">${params.items.length} new high-risk exception(s) · ${escapeHtml(params.ruleTitle)}</h2>
      </div>
      <div style="padding:20px;">
        <p style="margin:0 0 12px;font-size:14px;">Hi ${escapeHtml(params.recipientName)},</p>
        <p style="margin:0 0 16px;font-size:14px;color:#334155;line-height:1.5;">
          Automated control <strong>${escapeHtml(params.controlCode)}</strong> (<span style="font-family:monospace;">${escapeHtml(params.ruleKey)}</span>) detected
          <strong>${params.items.length}</strong> new high-risk exception(s) within your audit scope totalling
          <strong>${escapeHtml(formatAuditExposureInr(params.totalExposureInr))}</strong>.
        </p>
        <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;margin-bottom:16px;">
          <thead>
            <tr style="background:#f8fafc;color:#475569;font-size:11px;text-transform:uppercase;text-align:left;">
              <th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">Record</th>
              <th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">Party / Vendor</th>
              <th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">Project</th>
              <th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;">Exposure</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        ${overflowCount > 0 ? `<p style="margin:0 0 16px;font-size:12px;color:#64748b;">+ ${overflowCount} additional scoped exception(s) recorded in Audit Lens.</p>` : ""}
        <a href="${escapeHtml(params.targetUrl)}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:6px;font-size:13px;font-weight:600;">Review exceptions in Audit Lens</a>
        <p style="margin:16px 0 0;font-size:11px;color:#64748b;">Run ID: ${escapeHtml(params.runId)} · Only sanitized transaction metadata is included.</p>
      </div>
    </div>
  `.trim();
}

/**
 * Dispatches in-app (`task_notifications`) and corporate `@chandakgroup.com` email alerts
 * (`email_queue`) to scoped AUDIT_ADMIN / AUDIT_LEAD owners for newly discovered high-risk exceptions.
 */
export async function dispatchHighRiskExceptionAlerts(input: {
  ruleKey: string;
  ruleTitle: string;
  controlId: string;
  controlCode: string;
  runId: string;
  newExceptions: HighRiskAlertExceptionInput[];
}): Promise<{ notifiedCount: number; emailedCount: number }> {
  if (!input.newExceptions || input.newExceptions.length === 0) {
    return { notifiedCount: 0, emailedCount: 0 };
  }

  const [owners, permittedProjects] = await Promise.all([
    getModuleScopedUsers("AUDIT_LENS", { includeSuperAdmins: false }),
    loadAuditProjectMatchers(),
  ]);

  const batches = matchNewHighRiskExceptionsToOwners(
    input.newExceptions,
    owners,
    permittedProjects
  );
  if (batches.length === 0) {
    return { notifiedCount: 0, emailedCount: 0 };
  }

  const deepLinkPath = `/audit?tab=LIVE_DATA&rule=${encodeURIComponent(input.ruleKey)}`;
  const appBase = (process.env.NEXT_PUBLIC_APP_URL || "https://chandakgroup.tech").replace(/\/+$/, "");
  const fullTargetUrl = `${appBase}${deepLinkPath}`;

  // 1. Batched in-app notifications per scoped owner (60s coalescing guard)
  const sixtySecondsAgo = new Date(Date.now() - 60_000).toISOString();
  const matchedUserIds = batches.map((b) => b.owner.id);
  const { data: recentNotifs } = await supabaseAdmin
    .from("task_notifications")
    .select("user_id, title")
    .in("user_id", matchedUserIds)
    .gte("created_at", sixtySecondsAgo);

  const recentSet = new Set(
    (recentNotifs || []).map((r: any) => `${r.user_id}::${String(r.title || "")}`)
  );

  const notifInserts: Array<{
    user_id: string;
    title: string;
    message: string;
    link: string;
    is_read: boolean;
  }> = [];

  for (const batch of batches) {
    const title = `High-risk audit alert: ${input.ruleTitle}`;
    if (recentSet.has(`${batch.owner.id}::${title}`)) continue;
    notifInserts.push({
      user_id: batch.owner.id,
      title,
      message: `${batch.exceptions.length} new exception(s) totalling ${formatAuditExposureInr(batch.totalExposureInr)} (${input.controlCode}).`,
      link: deepLinkPath,
      is_read: false,
    });
  }

  if (notifInserts.length > 0) {
    await supabaseAdmin.from("task_notifications").insert(notifInserts);
  }

  // 2. Corporate Microsoft 365 email queue (@chandakgroup.com only, active & M365-verified)
  const eligibleUsers = await filterEligibleUserIdsForEmail(matchedUserIds);
  const eligibleMap = new Map(eligibleUsers.map((u) => [u.id, u]));

  const emailInserts: Array<{
    recipient_email: string;
    recipient_user_id: string;
    module: string;
    event: string;
    subject: string;
    body_template: string;
    is_sent: boolean;
  }> = [];

  for (const batch of batches) {
    const eligible = eligibleMap.get(batch.owner.id);
    if (!eligible) continue;

    const subject = `[Audit Lens] ${batch.exceptions.length} high-risk exception(s): ${input.ruleTitle} (${formatAuditExposureInr(batch.totalExposureInr)})`;
    const htmlBody = buildAlertEmailHtml({
      recipientName: eligible.full_name || batch.owner.full_name || "Audit Lead",
      ruleKey: input.ruleKey,
      ruleTitle: input.ruleTitle,
      controlCode: input.controlCode,
      runId: input.runId,
      items: batch.exceptions,
      totalExposureInr: batch.totalExposureInr,
      targetUrl: fullTargetUrl,
    });

    emailInserts.push({
      recipient_email: eligible.email,
      recipient_user_id: eligible.id,
      module: "AUDIT_LENS",
      event: "HIGH_RISK_EXCEPTION",
      subject,
      body_template: `${htmlBody}\n<!-- run_id:${input.runId} -->`,
      is_sent: false,
    });
  }

  if (emailInserts.length > 0) {
    await supabaseAdmin.from("email_queue").insert(emailInserts);
    processEmailQueueAsync(1, 8_000).catch((err) => {
      console.warn("[audit-alerts] processEmailQueueAsync warning:", err);
    });
  }

  await writeAuditTrail({
    actorId: "00000000-0000-0000-0000-000000000000",
    actorName: "Audit Lens Alerts",
    actorRole: "SYSTEM",
    action: "NOTIFY",
    entityType: "CONTROL",
    entityId: input.controlId,
    entityTitle: `High-risk alerts (${input.ruleKey}): ${notifInserts.length} in-app, ${emailInserts.length} corporate emails`,
    newValue: input.runId,
  });

  return {
    notifiedCount: notifInserts.length,
    emailedCount: emailInserts.length,
  };
}
