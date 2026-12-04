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

export interface TriagedExceptionResult {
  record_key: string;
  ai_triage: "LIKELY_BREACH" | "EXPLAINED" | "DATA_ISSUE";
  ai_reason: string;
  ai_citations: string[];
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
    triage?: TriagedExceptionResult[];
    draft?: { cause?: string; consequence?: string; corrective_action?: string };
  }>(
    "You are an internal audit triage assistant. Never alter numbers or approve findings. Return ONLY strict JSON: {\"triage\":[{\"record_key\",\"ai_triage\":\"LIKELY_BREACH|EXPLAINED|DATA_ISSUE\",\"ai_reason\",\"ai_citations\":[]}],\"draft\":{\"cause\",\"consequence\",\"corrective_action\"}}.",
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

  const aiMap = new Map<string, TriagedExceptionResult>();
  for (const t of ai?.triage || []) {
    if (!t?.record_key) continue;
    const cls = ["LIKELY_BREACH", "EXPLAINED", "DATA_ISSUE"].includes(t.ai_triage)
      ? t.ai_triage
      : "LIKELY_BREACH";
    aiMap.set(t.record_key, {
      record_key: t.record_key,
      ai_triage: cls,
      ai_reason: String(t.ai_reason || "").slice(0, 300),
      ai_citations: Array.isArray(t.ai_citations) ? t.ai_citations.map(String).slice(0, 5) : [input.sopClauseNumber || input.ruleKey],
    });
  }

  const fallbackTriage = (e: { record_key: string; amount_inr: number }): TriagedExceptionResult => {
    const isDataIssue = input.ruleKey === "DUE_BEFORE_INVOICE" || e.amount_inr <= 0;
    return {
      record_key: e.record_key,
      ai_triage: isDataIssue ? "DATA_ISSUE" : "LIKELY_BREACH",
      ai_reason: isDataIssue
        ? `Date/metadata anomaly flagged by ${input.ruleKey} (${e.record_key}).`
        : `Financial exception of ₹${e.amount_inr.toLocaleString("en-IN")} flagged by ${input.ruleKey} (${e.record_key}).`,
      ai_citations: [input.sopClauseNumber || input.ruleKey, e.record_key].filter(Boolean),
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
