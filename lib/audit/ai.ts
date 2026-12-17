import { streamLLMResponse } from "@/lib/copilot/llm-provider";

const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g;
const AADHAAR_RE = /\b[2-9][0-9]{3}\s?[0-9]{4}\s?[0-9]{4}\b/g;
const PHONE_RE = /(?:\+91[\s-]?)?[6-9][0-9]{9}\b/g;
const FORBIDDEN_PII_KEYS = /pan|aadhaar|aadhar|phone|mobile|account_no|bank_account|ifsc|passwd|password/i;

export function maskPiiText(input: string): string {
  return input
    .replace(PAN_RE, "[PAN-REDACTED]")
    .replace(AADHAAR_RE, "[ID-REDACTED]")
    .replace(PHONE_RE, "[PHONE-REDACTED]");
}

export function sanitizeExceptionRecordForAi(record: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record || {})) {
    if (FORBIDDEN_PII_KEYS.test(k)) continue;
    out[k] = typeof v === "string" ? maskPiiText(v) : v;
  }
  return out;
}

async function runJsonPrompt<T>(systemInstruction: string, prompt: string): Promise<T | null> {
  if (!process.env.GEMINI_API_KEY && !process.env.OPENAI_API_KEY) {
    return null;
  }
  let fullText = "";
  const res = await streamLLMResponse({
    prompt,
    history: [],
    systemInstruction,
    moduleCode: "AUDIT_LENS",
    onToken: (tok) => {
      fullText += tok;
    },
  });
  if (res.provider === "fallback" || !fullText.trim()) return null;
  const cleaned = fullText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = cleaned.search(/[\[{]/);
  if (start < 0) return null;
  try {
    return JSON.parse(cleaned.slice(start)) as T;
  } catch {
    return null;
  }
}

export interface ExtractedSopClause {
  clauseNumber: string;
  title: string;
  content: string;
  mandatoryRequirement: boolean;
  delegationOfAuthority?: string;
  proposedParameters?: Record<string, unknown>;
}

/**
 * Extracts structured SOP clauses and rule parameters from uploaded SOP text.
 * Deterministic parser runs whenever LLM keys are absent or return invalid JSON.
 */
export async function extractSopClausesAndParamsAI(input: {
  title: string;
  text: string;
}): Promise<{ clauses: ExtractedSopClause[]; provider: "ai" | "deterministic" }> {
  const safeText = maskPiiText((input.text || "").trim()).slice(0, 14_000);
  const ai = await runJsonPrompt<{ clauses?: ExtractedSopClause[] }>(
    "You are an enterprise internal audit SOP parser. Return ONLY strict JSON: {\"clauses\":[{\"clauseNumber\",\"title\",\"content\",\"mandatoryRequirement\":true,\"delegationOfAuthority\",\"proposedParameters\":{}}]}. Extract numerical thresholds (tolerance_inr, tds_applicable, payment_days_limit, doa_limit_inr, rule_key_suggestion).",
    `SOP Title: ${input.title}\n\nSOP Text:\n${safeText}`
  );
  if (ai?.clauses && Array.isArray(ai.clauses) && ai.clauses.length > 0) {
    return {
      provider: "ai",
      clauses: ai.clauses.slice(0, 25).map((c, idx) => ({
        clauseNumber: String(c.clauseNumber || `Clause ${idx + 1}`),
        title: String(c.title || "SOP Control Clause").slice(0, 160),
        content: String(c.content || "").slice(0, 1200),
        mandatoryRequirement: Boolean(c.mandatoryRequirement ?? true),
        delegationOfAuthority: c.delegationOfAuthority ? String(c.delegationOfAuthority) : undefined,
        proposedParameters: c.proposedParameters && typeof c.proposedParameters === "object" ? c.proposedParameters : {},
      })),
    };
  }

  // Deterministic clause parser (line/heading based)
  const lines = safeText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("[OCR TRANSCRIPTION"));

  const clauses: ExtractedSopClause[] = [];
  for (const line of lines) {
    const m = line.match(/^(?:CLAUSE|SECTION|RULE)?\s*(\d+(?:\.\d+)*)[:.)\-]\s*(.+)$/i);
    if (!m) continue;
    const num = `Clause ${m[1]}`;
    const body = m[2].trim();
    const params: Record<string, unknown> = {};
    if (/tds/i.test(body)) params.tds_applicable = true;
    if (/bank|payment|voucher|clear/i.test(body)) params.rule_key_suggestion = "PAY_NO_BANK_CLEARANCE";
    if (/duplicate|invoice/i.test(body)) params.rule_key_suggestion = "DUP_VENDOR_INVOICE";
    if (/due date/i.test(body)) params.rule_key_suggestion = "DUE_BEFORE_INVOICE";
    if (/work order|boq|gross/i.test(body)) params.rule_key_suggestion = "BILLED_ABOVE_WO";
    if (/budget/i.test(body)) params.rule_key_suggestion = "OVER_BUDGET_HEAD";
    const pctMatch = body.match(/(\d+(?:\.\d+)?)\s*%/);
    if (pctMatch) params.threshold_percent = Number(pctMatch[1]);
    const inrMatch = body.match(/(?:₹|INR|Rs\.?)\s*([\d,]+(?:\.\d+)?)\s*(Lakhs?|Cr|Crores?)?/i);
    if (inrMatch) {
      let amt = Number(inrMatch[1].replace(/,/g, "")) || 0;
      const unit = (inrMatch[2] || "").toLowerCase();
      if (unit.startsWith("lakh")) amt *= 100_000;
      if (unit.startsWith("cr")) amt *= 10_000_000;
      if (amt > 0) params.doa_limit_inr = amt;
    }
    clauses.push({
      clauseNumber: num,
      title: body.split(/[.;]/)[0].slice(0, 120),
      content: body,
      mandatoryRequirement: /must|mandatory|strictly|shall|prohibited|never|required/i.test(body),
      delegationOfAuthority: /approval|authority|director|cso|cfo|head/i.test(body) ? body.slice(0, 160) : undefined,
      proposedParameters: params,
    });
  }

  if (clauses.length === 0) {
    clauses.push({
      clauseNumber: "Clause 1.1",
      title: input.title.slice(0, 120) || "SOP Governance Clause",
      content: safeText.slice(0, 600) || "Compliance with approved SOP thresholds and maker-checker review is mandatory.",
      mandatoryRequirement: true,
      proposedParameters: {},
    });
  }
  return { provider: "deterministic", clauses };
}

export async function suggestControlRuleAI(input: {
  controlTitle: string;
  controlObjective: string;
  testProcedure: string;
  sopClausesText: string;
  availableRules: Array<{ rule_key: string; title: string; description: string }>;
}): Promise<{ rule_key: string; params: Record<string, unknown>; frequency: "DAILY" | "WEEKLY" | "MONTHLY" | "QUARTERLY"; rationale: string }> {
  const ai = await runJsonPrompt<{
    rule_key?: string;
    params?: Record<string, unknown>;
    frequency?: string;
    rationale?: string;
  }>(
    "You suggest a single deterministic audit rule_key from availableRules for an internal control. Return ONLY strict JSON: {\"rule_key\",\"params\":{},\"frequency\":\"DAILY|WEEKLY|MONTHLY|QUARTERLY\",\"rationale\"}.",
    JSON.stringify({
      controlTitle: input.controlTitle,
      controlObjective: input.controlObjective,
      testProcedure: input.testProcedure,
      sopClausesText: maskPiiText(input.sopClausesText).slice(0, 2000),
      availableRules: input.availableRules,
    })
  );
  if (ai?.rule_key && input.availableRules.some((r) => r.rule_key === ai.rule_key)) {
    const freq = (["DAILY", "WEEKLY", "MONTHLY", "QUARTERLY"].includes(String(ai.frequency || "").toUpperCase())
      ? String(ai.frequency).toUpperCase()
      : "DAILY") as "DAILY" | "WEEKLY" | "MONTHLY" | "QUARTERLY";
    return {
      rule_key: ai.rule_key,
      params: ai.params && typeof ai.params === "object" ? ai.params : { it_only: true },
      frequency: freq,
      rationale: String(ai.rationale || "AI matched control objective to rule catalog."),
    };
  }

  const hay = `${input.controlTitle} ${input.controlObjective} ${input.testProcedure} ${input.sopClausesText}`.toLowerCase();
  const matchRule = (k: string) => input.availableRules.find((r) => r.rule_key === k)?.rule_key;
  let picked = input.availableRules[0]?.rule_key || "PAY_NO_BANK_CLEARANCE";
  if (/duplicate|invoice/.test(hay) && matchRule("DUP_VENDOR_INVOICE")) picked = "DUP_VENDOR_INVOICE";
  else if (/due date/.test(hay) && matchRule("DUE_BEFORE_INVOICE")) picked = "DUE_BEFORE_INVOICE";
  else if (/work order|wo\b/.test(hay) && matchRule("BILLED_ABOVE_WO")) picked = "BILLED_ABOVE_WO";
  else if (/without budget|unbudgeted/.test(hay) && matchRule("BILLED_WITHOUT_BUDGET")) picked = "BILLED_WITHOUT_BUDGET";
  else if (/budget|overrun/.test(hay) && matchRule("OVER_BUDGET_HEAD")) picked = "OVER_BUDGET_HEAD";
  else if (matchRule("PAY_NO_BANK_CLEARANCE")) picked = "PAY_NO_BANK_CLEARANCE";

  return {
    rule_key: picked,
    params: { it_only: true, tolerance_inr: 1.0 },
    frequency: "DAILY",
    rationale: `Matched control keywords to deterministic rule ${picked}.`,
  };
}

export interface ExceptionDraftFinding {
  title: string;
  risk_rating: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  criteria: string;
  condition: string;
  cause: string;
  consequence: string;
  corrective_action: string;
}

export interface TriagedExceptionResult {
  record_key: string;
  ai_triage: "LIKELY_BREACH" | "EXPLAINED" | "DATA_ISSUE";
  ai_reason: string;
  ai_citations: string[];
  risk_score: number;
  likely_cause: string;
  false_positive_likelihood: "LOW" | "MEDIUM" | "HIGH";
  draft_finding: ExceptionDraftFinding;
}

export function clampRiskScore(score: unknown, fallback: number): number {
  const n = Number(score);
  if (!Number.isFinite(n)) return Math.max(0, Math.min(100, Math.round(fallback)));
  return Math.max(0, Math.min(100, Math.round(n)));
}

function deterministicRiskScore(ruleKey: string, amountInr: number): number {
  const absAmt = Math.abs(Number(amountInr || 0));
  let base = 52;
  if (ruleKey.startsWith("RERA_") || ruleKey === "SOD_CREATE_AND_APPROVE" || ruleKey === "DUPLICATE_PAYMENT") {
    base = 76;
  } else if (ruleKey.startsWith("CTC_") || ruleKey === "DOA_APPROVAL_LIMIT" || ruleKey === "SF_CANCEL_NO_REFUND") {
    base = 68;
  } else if (ruleKey === "DUE_BEFORE_INVOICE" || ruleKey === "DORMANT_PRIVILEGED") {
    base = 44;
  }
  const amtBoost = absAmt >= 2_500_000 ? 20 : absAmt >= 500_000 ? 14 : absAmt >= 100_000 ? 8 : absAmt > 0 ? 3 : 0;
  return Math.min(100, base + amtBoost);
}

export async function triageExceptionsAndDraftFindingAI(input: {
  ruleKey: string;
  ruleTitle: string;
  sopClauseNumber: string;
  sopClauseText: string;
  populationCount: number;
  exceptionCount: number;
  totalExposureInr: number;
  exceptions: Array<{ record_key: string; amount_inr: number; party_name: string; company: string; record: Record<string, unknown> }>;
}): Promise<{
  triage: TriagedExceptionResult[];
  draft: { cause: string; consequence: string; corrective_action: string };
}> {
  const sample = input.exceptions.slice(0, 25).map((e) => ({
    record_key: e.record_key,
    amount_inr: e.amount_inr,
    party_name: maskPiiText(e.party_name || ""),
    company: e.company,
    record: sanitizeExceptionRecordForAi(e.record),
  }));

  const ai = await runJsonPrompt<{
    triage?: Array<{
      record_key?: string;
      ai_triage?: string;
      ai_reason?: string;
      ai_citations?: unknown[];
      risk_score?: number;
      likely_cause?: string;
      false_positive_likelihood?: string;
      draft_finding?: Partial<ExceptionDraftFinding>;
    }>;
    draft?: { cause?: string; consequence?: string; corrective_action?: string };
  }>(
    "You are an internal audit triage assistant. Never alter numbers or approve findings. Return ONLY strict JSON: {\"triage\":[{\"record_key\",\"ai_triage\":\"LIKELY_BREACH|EXPLAINED|DATA_ISSUE\",\"ai_reason\",\"ai_citations\":[],\"risk_score\":0-100,\"likely_cause\",\"false_positive_likelihood\":\"LOW|MEDIUM|HIGH\",\"draft_finding\":{\"title\",\"risk_rating\":\"CRITICAL|HIGH|MEDIUM|LOW\",\"criteria\",\"condition\",\"cause\",\"consequence\",\"corrective_action\"}}],\"draft\":{\"cause\",\"consequence\",\"corrective_action\"}}.",
    JSON.stringify({
      ruleKey: input.ruleKey,
      ruleTitle: input.ruleTitle,
      sopClauseNumber: input.sopClauseNumber,
      sopClauseText: maskPiiText(input.sopClauseText).slice(0, 1200),
      populationCount: input.populationCount,
      exceptionCount: input.exceptionCount,
      totalExposureInr: input.totalExposureInr,
      exceptions: sample,
    })
  );

  const excByKey = new Map(input.exceptions.map((e) => [e.record_key, e]));
  const aiMap = new Map<string, TriagedExceptionResult>();
  for (const t of ai?.triage || []) {
    if (!t?.record_key) continue;
    const rawExc = excByKey.get(t.record_key);
    const detScore = deterministicRiskScore(input.ruleKey, rawExc?.amount_inr || 0);
    const cls = ["LIKELY_BREACH", "EXPLAINED", "DATA_ISSUE"].includes(String(t.ai_triage))
      ? (t.ai_triage as TriagedExceptionResult["ai_triage"])
      : "LIKELY_BREACH";
    const fpRaw = String(t.false_positive_likelihood || "").toUpperCase();
    const fp: TriagedExceptionResult["false_positive_likelihood"] =
      fpRaw === "LOW" || fpRaw === "MEDIUM" || fpRaw === "HIGH"
        ? fpRaw
        : cls === "EXPLAINED"
          ? "HIGH"
          : cls === "DATA_ISSUE"
            ? "MEDIUM"
            : "LOW";
    const score = clampRiskScore(t.risk_score, detScore);
    const ratingRaw = String(t.draft_finding?.risk_rating || "").toUpperCase();
    const riskRating: ExceptionDraftFinding["risk_rating"] =
      ratingRaw === "CRITICAL" || ratingRaw === "HIGH" || ratingRaw === "MEDIUM" || ratingRaw === "LOW"
        ? ratingRaw
        : score >= 85
          ? "CRITICAL"
          : score >= 60
            ? "HIGH"
            : score >= 35
              ? "MEDIUM"
              : "LOW";
    const likelyCause = maskPiiText(
      String(t.likely_cause || t.ai_reason || `Control check ${input.ruleKey} triggered on ${t.record_key}.`)
    ).slice(0, 400);

    aiMap.set(t.record_key, {
      record_key: t.record_key,
      ai_triage: cls,
      ai_reason: maskPiiText(String(t.ai_reason || likelyCause)).slice(0, 300),
      ai_citations: Array.isArray(t.ai_citations) ? t.ai_citations.map(String).slice(0, 5) : [input.sopClauseNumber || input.ruleKey],
      risk_score: score,
      likely_cause: likelyCause,
      false_positive_likelihood: fp,
      draft_finding: {
        title: maskPiiText(
          String(
            t.draft_finding?.title ||
              `${input.ruleTitle}: ${t.record_key}${rawExc?.party_name ? ` (${maskPiiText(rawExc.party_name)})` : ""}`
          )
        ).slice(0, 180),
        risk_rating: riskRating,
        criteria: String(t.draft_finding?.criteria || `${input.sopClauseNumber || input.ruleKey} — ${input.ruleTitle}`).slice(0, 400),
        condition: maskPiiText(
          String(
            t.draft_finding?.condition ||
              `Rule ${input.ruleKey} flagged ${t.record_key} with exposure ₹${Number(rawExc?.amount_inr || 0).toLocaleString("en-IN")}.`
          )
        ).slice(0, 600),
        cause: likelyCause,
        consequence: maskPiiText(
          String(
            t.draft_finding?.consequence ||
              `Potential financial or compliance exposure of ₹${Number(rawExc?.amount_inr || 0).toLocaleString("en-IN")}.`
          )
        ).slice(0, 400),
        corrective_action: String(
          t.draft_finding?.corrective_action ||
            "Verify transaction documentation in source system, recover or regularize exception, and attach evidence."
        ).slice(0, 500),
      },
    });
  }

  const fallbackTriage = (e: { record_key: string; amount_inr: number; party_name: string; company: string }): TriagedExceptionResult => {
    const isDataIssue = input.ruleKey === "DUE_BEFORE_INVOICE" || e.amount_inr <= 0;
    const score = deterministicRiskScore(input.ruleKey, e.amount_inr);
    const fp: TriagedExceptionResult["false_positive_likelihood"] = isDataIssue ? "MEDIUM" : "LOW";
    const riskRating: ExceptionDraftFinding["risk_rating"] =
      score >= 85 ? "CRITICAL" : score >= 60 ? "HIGH" : score >= 35 ? "MEDIUM" : "LOW";
    const likelyCause = isDataIssue
      ? `Date/metadata sequence anomaly flagged by ${input.ruleKey} on ${e.record_key}.`
      : `Transaction (${e.record_key}) exceeded automated threshold or lacked mandatory preventative check under ${input.ruleKey}.`;
    const reason = isDataIssue
      ? `Date/metadata anomaly flagged by ${input.ruleKey} (${e.record_key}).`
      : `Financial exception of ₹${e.amount_inr.toLocaleString("en-IN")} flagged by ${input.ruleKey} (${e.record_key}).`;

    return {
      record_key: e.record_key,
      ai_triage: isDataIssue ? "DATA_ISSUE" : "LIKELY_BREACH",
      ai_reason: reason,
      ai_citations: [input.sopClauseNumber || input.ruleKey, e.record_key].filter(Boolean),
      risk_score: score,
      likely_cause: likelyCause,
      false_positive_likelihood: fp,
      draft_finding: {
        title: `${input.ruleTitle}: ${e.record_key}${e.party_name ? ` (${maskPiiText(e.party_name)})` : ""}`.slice(0, 180),
        risk_rating: riskRating,
        criteria: `${input.sopClauseNumber || input.ruleKey} — ${input.ruleTitle}`,
        condition: `Automated check ${input.ruleKey} flagged ${e.record_key} (${maskPiiText(e.company || "Company")}) for ₹${Number(e.amount_inr || 0).toLocaleString("en-IN")}.`,
        cause: likelyCause,
        consequence:
          e.amount_inr > 0
            ? `Direct exception exposure of ₹${Number(e.amount_inr || 0).toLocaleString("en-IN")}.`
            : `Control compliance deviation requiring verification under ${input.ruleKey}.`,
        corrective_action:
          "Validate underlying voucher/booking record in IN4 or Salesforce, regularize or recover variance, and upload supporting evidence.",
      },
    };
  };

  const triage = input.exceptions.map((e) => aiMap.get(e.record_key) || fallbackTriage(e));
  const draft = {
    cause:
      ai?.draft?.cause ||
      `Automated rule ${input.ruleKey} detected ${input.exceptionCount} exception(s) across ${input.populationCount} tested record(s) where IN4 ERP lacked a preventative control gate.`,
    consequence:
      ai?.draft?.consequence ||
      `Direct exception exposure of ₹${input.totalExposureInr.toLocaleString("en-IN")} and non-compliance with ${input.sopClauseNumber || "company SOP"}.`,
    corrective_action:
      ai?.draft?.corrective_action ||
      `Review all flagged records (${input.exceptions.slice(0, 5).map((e) => e.record_key).join(", ")}), remediate exceptions in IN4, and verify clearance on the next automated re-test.`,
  };

  return { triage, draft };
}

export interface AutomativeSopClauseInput {
  id: string;
  clauseNumber: string;
  title: string;
  content: string;
  delegationOfAuthority?: string;
  metadata?: Record<string, unknown>;
}

export interface AutomativeSopRuleMapping {
  rule_key: string;
  clauseId?: string;
  clauseNumber: string;
  clauseTitle: string;
  controlTitle: string;
  controlObjective: string;
  params: Record<string, unknown>;
  rationale: string;
}

const KEYWORD_RULE_PRIORITIES: Array<{
  pattern: RegExp;
  ruleKey: string;
  rationale: string;
}> = [
  { pattern: /budget|allocation|contingency|cost|marketing expense|tariff|discount/i, ruleKey: "OVER_BUDGET_HEAD", rationale: "Validates departmental and head-wise expenses do not breach approved SOP budget caps." },
  { pattern: /unbudgeted|without budget|budgeted cost/i, ruleKey: "BILLED_WITHOUT_BUDGET", rationale: "Flags expense bills booked without an approved project budget head." },
  { pattern: /vendor|rfq|agency|shortlist|brokerage|channel partner|invoice/i, ruleKey: "STALE_APPROVED_UNPAID", rationale: "Audits approved vendor/agency bills pending settlement beyond SOP working-day SLA." },
  { pattern: /vendor|disbursement|payment|brokerage|settlement/i, ruleKey: "DUPLICATE_PAYMENT", rationale: "Detects duplicate cleared disbursements across vendors, agencies, and channel partners." },
  { pattern: /billing|vendor|invoice|working days|rfq/i, ruleKey: "PAID_BEFORE_BILL", rationale: "Flags bank disbursements released prior to verified vendor invoice date." },
  { pattern: /reversal|dishonor|cheque|refund|cancel/i, ruleKey: "PAYMENT_STATUS_REVERSAL", rationale: "Detects uncleared, reversed, or dishonored customer/vendor bank transactions." },
  { pattern: /duplicate|invoice/i, ruleKey: "DUP_VENDOR_INVOICE", rationale: "Detects duplicate vendor/agency invoice submissions across active projects." },
  { pattern: /booking|agreement|registration|index-ii/i, ruleKey: "SF_BOOKED_NOT_REGISTERED", rationale: "Checks >=10% collections without registered Agreement for Sale." },
  { pattern: /channel partner|broker|enquiry/i, ruleKey: "SF_CP_TAG_MISMATCH", rationale: "Audits Channel Partner attribution integrity from enquiry to booking." },
  { pattern: /cancel|forfeit|refund/i, ruleKey: "SF_CANCEL_NO_REFUND", rationale: "Audits cancelled unit settlement and refund/forfeiture compliance." },
  { pattern: /rera|escrow|70%/i, ruleKey: "RERA_PAYEE_NOT_ALLOWED", rationale: "Validates 70% RERA designated account payee compliance." },
  { pattern: /work order|boq|ra bill|contractor|jmr/i, ruleKey: "CTC_PAID_ABOVE_CERTIFIED", rationale: "Ensures contractor payouts do not exceed certified net RA bill value." },
  { pattern: /privileged|dormant|erp access|inactive/i, ruleKey: "DORMANT_PRIVILEGED", rationale: "Audits privileged ERP accounts for dormant or stale active access." },
  { pattern: /doa|delegation|approval limit|slab/i, ruleKey: "DOA_APPROVAL_LIMIT", rationale: "Enforces SOP Delegation of Authority (DoA) approval hierarchy slabs." },
  { pattern: /maker|checker|segregation/i, ruleKey: "SOD_CREATE_AND_APPROVE", rationale: "Detects segregation-of-duties conflicts where creator and approver are identical." },
];

/**
 * Zero-parameter AI analyzer: derives deterministic audit rule mappings and
 * execution parameters directly from uploaded SOP metadata & clauses.
 */
export async function analyzeSopForAutomativeAuditAI(input: {
  sopCode: string;
  sopTitle: string;
  sopSummary: string;
  clauses: AutomativeSopClauseInput[];
  availableRules: Array<{ rule_key: string; source: string; title: string; description: string }>;
}): Promise<{ provider: "ai" | "deterministic"; mappings: AutomativeSopRuleMapping[] }> {
  const readyMap = new Map(input.availableRules.map((r) => [r.rule_key, r]));
  const clausesSummary = input.clauses.slice(0, 15).map((c) => ({
    id: c.id,
    clauseNumber: c.clauseNumber,
    title: c.title,
    content: maskPiiText(c.content).slice(0, 400),
    doa: c.delegationOfAuthority || "",
  }));

  const isItScopedSop = /\b(it|software|cyber|infosec|erp access)\b/i.test(`${input.sopTitle} ${input.sopSummary}`);

  const ai = await runJsonPrompt<{
    mappings?: Array<{
      rule_key?: string;
      clauseNumber?: string;
      controlTitle?: string;
      controlObjective?: string;
      params?: Record<string, unknown>;
      rationale?: string;
    }>;
  }>(
    "You are an autonomous enterprise audit analyzer. Without asking the user for parameters, analyze the SOP clauses and pick 3 to 5 applicable deterministic rule_keys strictly from availableRules. Return ONLY strict JSON: {\"mappings\":[{\"rule_key\",\"clauseNumber\",\"controlTitle\",\"controlObjective\",\"params\":{},\"rationale\"}]}. Set params.it_only to false unless the SOP is specifically IT/Software.",
    JSON.stringify({
      sopCode: input.sopCode,
      sopTitle: input.sopTitle,
      sopSummary: maskPiiText(input.sopSummary).slice(0, 1200),
      clauses: clausesSummary,
      availableRules: input.availableRules.map((r) => ({ rule_key: r.rule_key, source: r.source, title: r.title })),
    })
  );

  const normalized: AutomativeSopRuleMapping[] = [];
  const seenKeys = new Set<string>();

  for (const m of ai?.mappings || []) {
    const key = String(m?.rule_key || "").trim();
    const rule = readyMap.get(key);
    if (!rule || seenKeys.has(key)) continue;
    seenKeys.add(key);
    const clause =
      input.clauses.find((c) => c.clauseNumber.toLowerCase() === String(m?.clauseNumber || "").toLowerCase()) ||
      input.clauses[0];
    const aiParams = m?.params && typeof m.params === "object" ? { ...m.params } : {};
    if (aiParams.it_only === undefined) aiParams.it_only = isItScopedSop;
    normalized.push({
      rule_key: key,
      clauseId: clause?.id,
      clauseNumber: clause?.clauseNumber || String(m?.clauseNumber || "Clause 1.0"),
      clauseTitle: clause?.title || rule.title,
      controlTitle: String(m?.controlTitle || `Auto: ${rule.title}`).slice(0, 140),
      controlObjective: String(m?.controlObjective || rule.description).slice(0, 400),
      params: aiParams,
      rationale: String(m?.rationale || `AI mapped ${clause?.clauseNumber || input.sopCode} to ${key}.`).slice(0, 300),
    });
    if (normalized.length >= 4) break;
  }

  if (normalized.length >= 2) {
    return { provider: "ai", mappings: normalized };
  }

  // Deterministic zero-parameter clause-to-rule semantic matcher
  const fallback: AutomativeSopRuleMapping[] = [...normalized];
  for (const clause of input.clauses) {
    const hay = `${clause.title} ${clause.content} ${clause.delegationOfAuthority || ""}`;
    for (const candidate of KEYWORD_RULE_PRIORITIES) {
      if (fallback.length >= 4) break;
      if (!candidate.pattern.test(hay)) continue;
      const rule = readyMap.get(candidate.ruleKey);
      if (!rule || seenKeys.has(rule.rule_key)) continue;
      seenKeys.add(rule.rule_key);
      const existingParams = (clause.metadata?.parameters && typeof clause.metadata.parameters === "object")
        ? { ...(clause.metadata.parameters as Record<string, unknown>) }
        : {};
      fallback.push({
        rule_key: rule.rule_key,
        clauseId: clause.id,
        clauseNumber: clause.clauseNumber,
        clauseTitle: clause.title,
        controlTitle: `Auto: ${rule.title} (${clause.clauseNumber})`,
        controlObjective: `${rule.description} Derived automatically from ${input.sopCode} ${clause.clauseNumber}.`,
        params: { it_only: isItScopedSop, ...existingParams },
        rationale: `${candidate.rationale} (Matched "${clause.title}").`,
      });
    }
    if (fallback.length >= 4) break;
  }

  // Ensure minimum 3 fast ready rules run against live ERP/CRM data
  for (const fallbackKey of ["OVER_BUDGET_HEAD", "STALE_APPROVED_UNPAID", "DUPLICATE_PAYMENT", "DUP_VENDOR_INVOICE"]) {
    if (fallback.length >= 3) break;
    const rule = readyMap.get(fallbackKey);
    if (!rule || seenKeys.has(rule.rule_key)) continue;
    seenKeys.add(rule.rule_key);
    const clause = input.clauses[0];
    fallback.push({
      rule_key: rule.rule_key,
      clauseId: clause?.id,
      clauseNumber: clause?.clauseNumber || "Clause 1.0",
      clauseTitle: clause?.title || input.sopTitle,
      controlTitle: `Auto: ${rule.title}`,
      controlObjective: `${rule.description} Baseline automative verification for ${input.sopCode}.`,
      params: { it_only: isItScopedSop },
      rationale: `Automative AI baseline control selected for ${input.sopTitle}.`,
    });
  }

  return { provider: normalized.length > 0 ? "ai" : "deterministic", mappings: fallback };
}

/**
 * Drafts systemic root cause & preventative recommendation when >= 5 related exceptions
 * cluster under the same rule + project or party.
 */
export async function draftClusterRootCauseAI(input: {
  ruleKey: string;
  ruleTitle: string;
  groupLabel: string;
  exceptionCount: number;
  totalExposureInr: number;
  sampleExceptions: Array<{
    record_key: string;
    amount_inr: number;
    party_name: string;
    company: string;
    txn_date?: string | null;
  }>;
}): Promise<{
  provider: "ai" | "deterministic";
  root_cause: string;
  recommendation: string;
}> {
  const safeSamples = input.sampleExceptions.slice(0, 12).map((s) => ({
    record_key: s.record_key,
    amount_inr: s.amount_inr,
    party_name: maskPiiText(s.party_name || ""),
    company: maskPiiText(s.company || ""),
    txn_date: s.txn_date || null,
  }));

  const ai = await runJsonPrompt<{ root_cause?: string; recommendation?: string }>(
    "You are an internal audit root-cause specialist analyzing a cluster of >= 5 related exceptions. Return ONLY strict JSON: {\"root_cause\":\"...\",\"recommendation\":\"...\"}. Never invent metrics.",
    JSON.stringify({
      ruleKey: input.ruleKey,
      ruleTitle: input.ruleTitle,
      clusterGroup: maskPiiText(input.groupLabel),
      exceptionCount: input.exceptionCount,
      totalExposureInr: input.totalExposureInr,
      sampleExceptions: safeSamples,
    })
  );

  if (ai?.root_cause && ai?.recommendation) {
    return {
      provider: "ai",
      root_cause: maskPiiText(String(ai.root_cause)).slice(0, 600),
      recommendation: maskPiiText(String(ai.recommendation)).slice(0, 600),
    };
  }

  return {
    provider: "deterministic",
    root_cause: `Recurring pattern of ${input.exceptionCount} ${input.ruleKey} exceptions grouped under ${maskPiiText(input.groupLabel)} (total ₹${input.totalExposureInr.toLocaleString("en-IN")}) indicates a systemic preventative control gap rather than an isolated entry error.`,
    recommendation: `Enforce pre-approval validation for ${input.ruleTitle} across ${maskPiiText(input.groupLabel)}, remediate all ${input.exceptionCount} open exceptions, and verify clearance on subsequent hourly runs.`,
  };
}

export interface AskAuditLensCitation {
  label: string;
  recordKey: string;
  ruleKey?: string;
  source: string;
}

/**
 * Grounded read-only Q&A over live rules, open exceptions, and engine catalog rows.
 * Never invents figures; cites exact record keys and query keys observed in context.
 */
export async function askAuditLensAI(input: {
  question: string;
  dataAsOf: string | null;
  rulesSummary: Array<{
    ruleKey: string;
    title: string;
    source: string;
    openExceptionsCount: number;
    exposureInr: number;
    lastRunAt: string | null;
  }>;
  exceptions: Array<{
    recordKey: string;
    ruleKey: string;
    partyName: string;
    project: string;
    company: string;
    amountInr: number;
    txnDate: string | null;
    aiRiskScore: number | null;
    aiLikelyCause: string | null;
    auditorFeedback: string | null;
  }>;
  catalogData: Array<{
    queryKey: string;
    source: string;
    returnedRows: number;
    totalRows: number;
    rows: Record<string, unknown>[];
  }>;
}): Promise<{
  answer: string;
  citations: AskAuditLensCitation[];
  provider: "ai" | "deterministic";
}> {
  const safeQuestion = maskPiiText(input.question).slice(0, 600);
  const compactRules = input.rulesSummary.slice(0, 30);
  const compactExceptions = input.exceptions.slice(0, 40).map((e) => ({
    ...e,
    partyName: maskPiiText(e.partyName),
    project: maskPiiText(e.project),
    aiLikelyCause: e.aiLikelyCause ? maskPiiText(e.aiLikelyCause) : null,
  }));
  const compactCatalog = input.catalogData.map((c) => ({
    queryKey: c.queryKey,
    source: c.source,
    totalRows: c.totalRows,
    returnedRows: c.returnedRows,
    rows: c.rows.slice(0, 20).map((r) => sanitizeExceptionRecordForAi(r)),
  }));

  const ai = await runJsonPrompt<{
    answer?: string;
    citations?: Array<{ label?: string; recordKey?: string; ruleKey?: string; source?: string }>;
  }>(
    "You are Ask Audit Lens, a strict read-only audit analyst. Answer using ONLY facts present in rulesSummary, exceptions, and catalogData. NEVER invent numbers, vendors, projects, or dates. If no matching data exists or runs have 0 rows, state that explicitly. Return ONLY strict JSON: {\"answer\":\"...\",\"citations\":[{\"label\",\"recordKey\",\"ruleKey\",\"source\"}]}.",
    JSON.stringify({
      question: safeQuestion,
      dataAsOf: input.dataAsOf,
      rulesSummary: compactRules,
      exceptions: compactExceptions,
      catalogData: compactCatalog,
    })
  );

  if (ai?.answer) {
    const validRecordKeys = new Set(compactExceptions.map((e) => e.recordKey));
    const validQueryKeys = new Set(compactCatalog.map((c) => c.queryKey));
    const validRuleKeys = new Set(compactRules.map((r) => r.ruleKey));

    const citations: AskAuditLensCitation[] = [];
    for (const c of ai.citations || []) {
      const rk = String(c?.recordKey || "").trim();
      const rKey = c?.ruleKey ? String(c.ruleKey).trim() : undefined;
      if (!rk) continue;
      if (!validRecordKeys.has(rk) && !validQueryKeys.has(rk) && !validRuleKeys.has(rk)) continue;
      citations.push({
        label: maskPiiText(String(c?.label || rk)).slice(0, 120),
        recordKey: rk,
        ruleKey: rKey,
        source: String(c?.source || "Supabase"),
      });
      if (citations.length >= 12) break;
    }

    return {
      answer: maskPiiText(String(ai.answer)).slice(0, 2500),
      citations,
      provider: "ai",
    };
  }

  // Deterministic grounded fallback (zero hallucinated figures)
  const qWords = safeQuestion
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);

  const scoredExceptions = compactExceptions
    .map((e) => {
      const hay = `${e.ruleKey} ${e.recordKey} ${e.partyName} ${e.project} ${e.company} ${e.aiLikelyCause || ""}`.toLowerCase();
      const hits = qWords.filter((w) => hay.includes(w)).length;
      return { e, hits };
    })
    .filter((x) => x.hits > 0 || qWords.length === 0)
    .sort((a, b) => b.hits - a.hits || b.e.amountInr - a.e.amountInr)
    .slice(0, 6)
    .map((x) => x.e);

  const flaggedRules = compactRules.filter((r) => r.openExceptionsCount > 0);
  const totalEx = flaggedRules.reduce((s, r) => s + r.openExceptionsCount, 0);
  const totalExp = flaggedRules.reduce((s, r) => s + r.exposureInr, 0);

  if (compactExceptions.length === 0 && compactCatalog.every((c) => c.rows.length === 0)) {
    return {
      answer: `No open exceptions or live engine rows match your query in your permitted projects yet (Rules tracked: ${compactRules.length}, Open exceptions: ${totalEx}). Data as of ${input.dataAsOf || "awaiting first hourly run"}.`,
      citations: [],
      provider: "deterministic",
    };
  }

  const lines: string[] = [
    `Grounded summary across ${compactRules.length} scoped rules: ${totalEx} open exception(s) with total exposure ₹${totalExp.toLocaleString("en-IN")}.`,
  ];
  const citations: AskAuditLensCitation[] = [];

  if (scoredExceptions.length > 0) {
    lines.push("Top matching exception records:");
    for (const exc of scoredExceptions) {
      lines.push(
        `- ${exc.recordKey} (${exc.ruleKey}): ${exc.partyName || "Party N/A"} · ${exc.project || exc.company || "Project N/A"} · ₹${exc.amountInr.toLocaleString("en-IN")}${exc.aiRiskScore !== null ? ` · Risk ${exc.aiRiskScore}/100` : ""}`
      );
      citations.push({
        label: `${exc.ruleKey} · ${exc.recordKey}`,
        recordKey: exc.recordKey,
        ruleKey: exc.ruleKey,
        source: "Exceptions",
      });
    }
  } else {
    for (const cat of compactCatalog.filter((c) => c.rows.length > 0).slice(0, 3)) {
      lines.push(`- Engine dataset ${cat.queryKey} (${cat.source}): ${cat.totalRows} total rows available.`);
      citations.push({
        label: `${cat.source} · ${cat.queryKey}`,
        recordKey: cat.queryKey,
        source: cat.source,
      });
    }
  }

  return {
    answer: lines.join("\n"),
    citations,
    provider: "deterministic",
  };
}
