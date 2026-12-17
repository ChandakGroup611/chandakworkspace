import type { ModuleScope } from "@/lib/permissions/module-access";

export type AuditRuleSource = "IN4" | "SFDC" | "IN4+SFDC";
export type AuditRuleRiskRating = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
export type AuditRuleRunStatus = "CLEAR" | "EXCEPTIONS" | "FAILED" | "PENDING";

export interface AuditLiveRuleSummary {
  ruleKey: string;
  controlId: string | null;
  controlCode: string;
  title: string;
  description: string;
  source: AuditRuleSource;
  riskRating: AuditRuleRiskRating;
  lastRunId: string | null;
  lastRunAt: string | null;
  runStatus: AuditRuleRunStatus;
  populationCount: number;
  openExceptionsCount: number;
  highRiskExceptionsCount: number;
  exposureInr: number;
  lastError: string | null;
}

export interface AuditLiveSummaryResult {
  dataAsOf: string | null;
  engineReachable: boolean;
  in4Ready: boolean;
  sfdcReady: boolean;
  in4RefreshedAt: string | null;
  sfdcRefreshedAt: string | null;
  in4Error: string | null;
  sfdcError: string | null;
  totalOpenExceptions: number;
  totalExposureInr: number;
  highRiskRulesCount: number;
  highRiskExceptionsCount: number;
  rulesExecutedCount: number;
  rulesClearCount: number;
  rulesWithExceptionsCount: number;
  rulesFailedCount: number;
  totalRulesCount: number;
  scopeFiltered: boolean;
  rules: AuditLiveRuleSummary[];
}

export interface AuditExceptionDraftFinding {
  title: string;
  risk_rating: string;
  criteria: string;
  condition: string;
  cause: string;
  consequence: string;
  corrective_action: string;
}

export type AuditExceptionFeedback = "VALID" | "FALSE_POSITIVE" | "NEEDS_DATA";

export interface AuditRuleExceptionDetail {
  id: string;
  ruleKey: string;
  runId: string;
  testId: string;
  recordKey: string;
  partyName: string;
  project: string;
  projectId: string | null;
  departmentId: string | null;
  company: string;
  txnDate: string | null;
  amountInr: number;
  state: "OPEN" | "CLEARED";
  aiTriage: "LIKELY_BREACH" | "EXPLAINED" | "DATA_ISSUE" | null;
  aiReason: string | null;
  aiRiskScore: number | null;
  aiLikelyCause: string | null;
  aiFpLikelihood: "LOW" | "MEDIUM" | "HIGH" | null;
  aiDraftFinding: AuditExceptionDraftFinding | null;
  auditorFeedback: AuditExceptionFeedback | null;
  feedbackAt: string | null;
  feedbackNote: string | null;
  auditorDecision: "CONFIRMED" | "DISMISSED" | null;
  findingId: string | null;
  findingCode: string | null;
  createdAt: string;
  updatedAt: string;
  record: Record<string, unknown>;
}

export interface AuditWeeklyFpRuleStat {
  ruleKey: string;
  ruleTitle: string;
  validCount: number;
  falsePositiveCount: number;
  needsDataCount: number;
  totalReviewed: number;
  falsePositiveRatePct: number;
}

export interface AuditClusterRcaItem {
  id: string;
  clusterKey: string;
  ruleKey: string;
  ruleTitle: string;
  groupLabel: string;
  exceptionCount: number;
  totalExposureInr: number;
  recordKeys: string[];
  rootCause: string;
  recommendation: string;
  status: "DRAFT" | "PROMOTED" | "DISMISSED";
  findingId: string | null;
  aiProvider: string;
  updatedAt: string;
}

export interface AuditProjectMatcher {
  id: string;
  code: string;
  name: string;
}

export function normalizeProjectToken(value: string | null | undefined): string {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Formats INR values consistently using Chandak UI standard units (Cr / L / exact ₹).
 */
export function formatAuditExposureInr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.abs(amount) : 0;
  const sign = amount < 0 ? "-" : "";
  if (safe >= 1e7) {
    const val = (safe / 1e7).toFixed(2).replace(/\.?0+$/, "");
    return `${sign}₹${val} Cr`;
  }
  if (safe >= 1e5) {
    const val = (safe / 1e5).toFixed(2).replace(/\.?0+$/, "");
    return `${sign}₹${val} L`;
  }
  return `${sign}₹${Math.round(safe).toLocaleString("en-IN")}`;
}

export function normalizeAuditSource(raw: string | null | undefined): AuditRuleSource {
  const s = String(raw || "IN4").toUpperCase().trim();
  if (s === "SFDC" || s === "SALESFORCE") return "SFDC";
  if (s === "IN4+SFDC" || s.includes("SFDC")) return "IN4+SFDC";
  return "IN4";
}

export function normalizeRiskRating(raw: string | null | undefined): AuditRuleRiskRating {
  const r = String(raw || "HIGH").toUpperCase().trim();
  if (r === "CRITICAL" || r === "HIGH" || r === "MEDIUM" || r === "LOW") return r;
  return "HIGH";
}

/**
 * Matches an audit_exceptions row strictly against the user's module access scope.
 * Org-wide seeded tests have project_id = null and rely on exc.project name matching
 * the user's permitted project list when project scope is restricted.
 */
export function isAuditExceptionInUserScope(
  exc: {
    department_id?: string | null;
    project_id?: string | null;
    project?: string | null;
  },
  scope: ModuleScope | undefined,
  permittedProjects: AuditProjectMatcher[],
  isAdmin: boolean
): boolean {
  if (isAdmin || !scope || scope.type === "all") return true;

  const deptIds = (scope.department_ids || []).map(String);
  const projIds = (scope.project_ids || []).map(String);

  if (scope.type === "departments" || scope.type === "departments_projects") {
    if (deptIds.length > 0 && exc.department_id) {
      if (!deptIds.includes(String(exc.department_id))) return false;
    }
  }

  if (scope.type === "projects" || scope.type === "departments_projects") {
    if (projIds.length > 0) {
      if (exc.project_id) {
        return projIds.includes(String(exc.project_id));
      }
      const rawToken = normalizeProjectToken(exc.project);
      if (!rawToken) return false;
      return permittedProjects.some((p) => {
        if (!projIds.includes(String(p.id))) return false;
        const nameToken = normalizeProjectToken(p.name);
        const codeToken = normalizeProjectToken(p.code);
        return (
          (nameToken.length >= 3 && (rawToken === nameToken || rawToken.includes(nameToken) || nameToken.includes(rawToken))) ||
          (codeToken.length >= 2 && rawToken === codeToken)
        );
      });
    }
  }

  return true;
}

export function isHighRiskRuleSummary(rule: Pick<AuditLiveRuleSummary, "riskRating" | "openExceptionsCount" | "highRiskExceptionsCount">): boolean {
  if (rule.openExceptionsCount === 0) return false;
  return rule.riskRating === "CRITICAL" || rule.riskRating === "HIGH" || rule.highRiskExceptionsCount > 0;
}

export function computeWeeklyFalsePositiveStats(
  rows: Array<{ ruleKey: string; ruleTitle: string; feedback: AuditExceptionFeedback }>
): AuditWeeklyFpRuleStat[] {
  const byRule = new Map<string, AuditWeeklyFpRuleStat>();
  for (const r of rows) {
    const cur = byRule.get(r.ruleKey) || {
      ruleKey: r.ruleKey,
      ruleTitle: r.ruleTitle || r.ruleKey,
      validCount: 0,
      falsePositiveCount: 0,
      needsDataCount: 0,
      totalReviewed: 0,
      falsePositiveRatePct: 0,
    };
    if (r.feedback === "VALID") cur.validCount += 1;
    else if (r.feedback === "FALSE_POSITIVE") cur.falsePositiveCount += 1;
    else if (r.feedback === "NEEDS_DATA") cur.needsDataCount += 1;
    cur.totalReviewed += 1;
    cur.falsePositiveRatePct =
      cur.totalReviewed > 0
        ? Math.round((cur.falsePositiveCount / cur.totalReviewed) * 1000) / 10
        : 0;
    byRule.set(r.ruleKey, cur);
  }
  return Array.from(byRule.values()).sort(
    (a, b) => b.falsePositiveRatePct - a.falsePositiveRatePct || b.totalReviewed - a.totalReviewed
  );
}
