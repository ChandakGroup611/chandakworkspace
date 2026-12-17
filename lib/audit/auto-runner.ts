import { supabaseAdmin } from "@/lib/supabase/service_role";
import { auditSha256, writeAuditTrail } from "@/lib/audit/trail";
import { callAuditEngineService, STARTER_RULES_FALLBACK, type AuditRuleRunResult } from "@/lib/audit/engine";
import {
  draftClusterRootCauseAI,
  sanitizeExceptionRecordForAi,
  triageExceptionsAndDraftFindingAI,
} from "@/lib/audit/ai";
import { dispatchHighRiskExceptionAlerts } from "@/lib/audit/alerts";

function computePeriodBounds(lookback: string): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  if (lookback === "PREVIOUS_MONTH") {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
    return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
  }
  if (lookback === "LAST_30_DAYS") {
    const start = new Date(now.getTime() - 30 * 86400_000);
    return { from: start.toISOString().slice(0, 10), to };
  }
  if (lookback === "LAST_90_DAYS") {
    const start = new Date(now.getTime() - 90 * 86400_000);
    return { from: start.toISOString().slice(0, 10), to };
  }
  const fyStartYear = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return { from: `${fyStartYear}-04-01`, to };
}

function computeNextRunAt(frequency: string, fromDate = new Date()): string {
  const d = new Date(fromDate.getTime());
  if (frequency === "HOURLY") d.setUTCHours(d.getUTCHours() + 1);
  else if (frequency === "WEEKLY") d.setUTCDate(d.getUTCDate() + 7);
  else if (frequency === "MONTHLY") d.setUTCMonth(d.getUTCMonth() + 1);
  else if (frequency === "QUARTERLY") d.setUTCMonth(d.getUTCMonth() + 3);
  else d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
}

function buildExceptionsCsv(ruleKey: string, runId: string, exceptions: AuditRuleRunResult["exceptions"]): string {
  const cols = ["record_key", "amount_inr", "party_name", "company", "project", "txn_date", "record_json"];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const header = `# Audit Lens Automated Run ${runId} (${ruleKey})`;
  const rows = exceptions.map((e) =>
    [
      esc(e.record_key),
      esc(e.amount_inr),
      esc(e.party_name),
      esc(e.company),
      esc(e.project),
      esc(e.txn_date || ""),
      esc(JSON.stringify(sanitizeExceptionRecordForAi(e.record))),
    ].join(",")
  );
  return [header, cols.join(","), ...rows].join("\n");
}

export async function executeApprovedControlTest(
  testId: string,
  triggeredBy: string,
  actor: { id: string; email: string; name: string } = {
    id: "00000000-0000-0000-0000-000000000000",
    email: "automation@chandakgroup.local",
    name: "Audit Lens automation",
  }
): Promise<{
  ok: boolean;
  runId?: string;
  populationCount?: number;
  exceptionCount?: number;
  exceptionAmountInr?: number;
  clearedCount?: number;
  error?: string;
}> {
  const { data: test, error: testErr } = await supabaseAdmin
    .from("audit_control_tests")
    .select("*")
    .eq("id", testId)
    .maybeSingle();

  if (testErr || !test) return { ok: false, error: testErr?.message || "Control test not found." };
  if (test.status !== "APPROVED") {
    return { ok: false, error: `Test status is ${test.status}; auditor approval is required before running.` };
  }

  const [{ data: control }, { data: clause }] = await Promise.all([
    supabaseAdmin.from("audit_controls").select("*").eq("id", test.control_id).maybeSingle(),
    test.sop_clause_id
      ? supabaseAdmin.from("audit_sop_clauses").select("*, audit_sop_documents(version, title)").eq("id", test.sop_clause_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const sopClauseParams = (clause?.metadata?.parameters && typeof clause.metadata.parameters === "object")
    ? clause.metadata.parameters
    : {};
  const effectiveParams: Record<string, unknown> = { ...sopClauseParams, ...(test.params || {}) };

  // Inject finance-confirmed RERA designated bank accounts for P1-P3 rules
  if (String(test.rule_key || "").startsWith("RERA_")) {
    const { data: reraAccRows } = await supabaseAdmin
      .from("audit_rera_accounts")
      .select("bank_account_id, project_id, project_name, account_role, allowed_vendor_types")
      .eq("is_active", true)
      .not("confirmed_at", "is", null);
    if (Array.isArray(reraAccRows) && reraAccRows.length > 0) {
      effectiveParams.rera_accounts = reraAccRows;
    }
  }

  const period = computePeriodBounds(test.lookback || "FY_TO_DATE");
  const paramsHash = auditSha256(JSON.stringify({ rule_key: test.rule_key, params: effectiveParams, period }));
  const sopVersion = clause?.audit_sop_documents?.version || test.sop_version || null;

  // Create RUNNING record
  const { data: runRow, error: runInsertErr } = await supabaseAdmin
    .from("audit_test_runs")
    .insert({
      test_id: test.id,
      department_id: test.department_id || control?.department_id || null,
      project_id: test.project_id || null,
      rule_key: test.rule_key,
      rule_version: "1.0",
      params_hash: paramsHash,
      sop_version: sopVersion,
      period_from: period.from,
      period_to: period.to,
      status: "RUNNING",
      triggered_by: triggeredBy,
    })
    .select()
    .single();

  if (runInsertErr || !runRow) {
    return { ok: false, error: runInsertErr?.message || "Could not initialize audit_test_runs record." };
  }

  const engineRes = await callAuditEngineService<AuditRuleRunResult>(
    `/api/run/${encodeURIComponent(test.rule_key)}`,
    actor,
    {
      method: "POST",
      body: { params: effectiveParams, period },
      timeoutMs: 90_000,
    }
  );

  if (!engineRes.ok) {
    await supabaseAdmin
      .from("audit_test_runs")
      .update({
        status: "FAILED",
        error: engineRes.error,
        finished_at: new Date().toISOString(),
      })
      .eq("id", runRow.id);
    return { ok: false, runId: runRow.id, error: engineRes.error };
  }

  const result = engineRes.data;
  const exceptions = Array.isArray(result.exceptions) ? result.exceptions : [];
  const failingKeys = new Set(exceptions.map((e) => e.record_key));
  const nowIso = new Date().toISOString();

  // Fetch existing exceptions for this test to deduplicate & detect CLEARED items
  const { data: existingExcs } = await supabaseAdmin
    .from("audit_exceptions")
    .select("id, record_key, state, first_seen_run_id, finding_id, ai_triage, ai_risk_score")
    .eq("test_id", test.id);

  const existingByKey = new Map<string, any>();
  for (const row of existingExcs || []) {
    existingByKey.set(row.record_key, row);
  }

  // Upsert current failing exceptions (sanitized record fields only)
  const newExceptionsForAi: Array<{
    record_key: string;
    amount_inr: number;
    party_name: string;
    company: string;
    record: Record<string, unknown>;
  }> = [];
  const newlyDiscoveredExceptions: Array<{
    record_key: string;
    amount_inr: number;
    party_name: string;
    project: string;
    company: string;
    txn_date: string | null;
    department_id: string | null;
    project_id: string | null;
    risk_rating: string;
    ai_risk_score: number | null;
  }> = [];

  for (const exc of exceptions) {
    const cleanRecord = sanitizeExceptionRecordForAi(exc.record || {});
    const prev = existingByKey.get(exc.record_key);
    if (!prev) {
      newlyDiscoveredExceptions.push({
        record_key: exc.record_key,
        amount_inr: Number(exc.amount_inr || 0),
        party_name: String(exc.party_name || ""),
        project: String(exc.project || ""),
        company: String(exc.company || ""),
        txn_date: exc.txn_date || null,
        department_id: test.department_id || control?.department_id || null,
        project_id: test.project_id || null,
        risk_rating: String(control?.inherent_risk || "HIGH"),
        ai_risk_score: null,
      });
    }
    if (!prev || !prev.ai_triage || prev.ai_risk_score === null) {
      newExceptionsForAi.push({
        record_key: exc.record_key,
        amount_inr: Number(exc.amount_inr || 0),
        party_name: String(exc.party_name || ""),
        company: String(exc.company || ""),
        record: cleanRecord,
      });
    }
    await supabaseAdmin.from("audit_exceptions").upsert(
      {
        run_id: runRow.id,
        test_id: test.id,
        department_id: test.department_id || control?.department_id || null,
        project_id: test.project_id || null,
        record_key: exc.record_key,
        record: cleanRecord,
        amount_inr: Number(exc.amount_inr || 0),
        party_name: String(exc.party_name || ""),
        project: String(exc.project || ""),
        company: String(exc.company || ""),
        txn_date: exc.txn_date || null,
        first_seen_run_id: prev?.first_seen_run_id || runRow.id,
        last_seen_run_id: runRow.id,
        state: "OPEN",
        updated_at: nowIso,
      },
      { onConflict: "test_id,record_key" }
    );
  }

  // Mark previously OPEN exceptions that no longer fail as CLEARED
  const clearedRows = (existingExcs || []).filter((e: any) => e.state === "OPEN" && !failingKeys.has(e.record_key));
  if (clearedRows.length > 0) {
    await supabaseAdmin
      .from("audit_exceptions")
      .update({ state: "CLEARED", last_seen_run_id: runRow.id, updated_at: nowIso })
      .in("id", clearedRows.map((r: any) => r.id));

    // Check if any finding linked to cleared exceptions now has 0 OPEN exceptions -> mark CAPA ready to validate
    const affectedFindingIds = Array.from(new Set(clearedRows.map((r: any) => r.finding_id).filter(Boolean))) as string[];
    for (const fId of affectedFindingIds) {
      const { count } = await supabaseAdmin
        .from("audit_exceptions")
        .select("id", { count: "exact", head: true })
        .eq("finding_id", fId)
        .eq("state", "OPEN");
      if ((count ?? 0) === 0) {
        await supabaseAdmin
          .from("audit_corrective_actions")
          .update({
            validation_test_performed: `Automated re-test run ${runRow.id}`,
            validation_conclusion: "Exceptions cleared",
            updated_at: nowIso,
          })
          .eq("finding_id", fId)
          .neq("status", "CLOSED");
      }
    }
  }

  // Save CSV evidence snapshot in audit_evidence_vault
  const csvBody = buildExceptionsCsv(test.rule_key, runRow.id, exceptions);
  const csvHash = auditSha256(csvBody);
  const { data: activePlan } = await supabaseAdmin
    .from("audit_plans")
    .select("id")
    .eq("department_id", test.department_id || control?.department_id || "")
    .neq("current_stage", "CLOSED")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: evRow } = await supabaseAdmin
    .from("audit_evidence_vault")
    .insert({
      request_code: `EV-AUTO-${runRow.id.slice(0, 8).toUpperCase()}`,
      audit_plan_id: activePlan?.id || null,
      control_id: test.control_id,
      department_id: test.department_id || control?.department_id || null,
      project_id: test.project_id || null,
      title: `Automated Test Output: ${test.rule_key} (${period.from} to ${period.to})`,
      description: `Population: ${result.population_count}, Exceptions: ${result.exception_count}, Exposure: ₹${result.exception_amount_inr.toLocaleString("en-IN")}`,
      requested_by: "Audit Lens automation",
      assigned_owner: "Audit Lens automation",
      status: "SUBMITTED",
      urgency: result.exception_count > 0 ? "HIGH" : "NORMAL",
      file_name: `${test.rule_key}_${runRow.id.slice(0, 8)}.csv`,
      file_size_bytes: Buffer.byteLength(csvBody, "utf8"),
      mime_type: "text/csv",
      sha256_hash: csvHash,
      uploaded_by_name: "Audit Lens automation",
      submitted_at: nowIso,
    })
    .select("id")
    .single();

  // Checklist item if an active audit plan exists
  let checklistItemId: string | null = null;
  if (activePlan?.id) {
    const execResult = result.exception_count === 0 ? "COMPLIANT" : "MAJOR_NC";
    const { data: chkRow } = await supabaseAdmin
      .from("audit_checklist_items")
      .insert({
        audit_plan_id: activePlan.id,
        control_id: test.control_id,
        department_id: test.department_id || control?.department_id || null,
        project_id: test.project_id || null,
        unique_ref_number: `AUTO-${test.rule_key.slice(0, 10)}-${runRow.id.slice(0, 6).toUpperCase()}`,
        sop_reference: clause?.clause_number || test.rule_key,
        transaction_date: period.to,
        party_name: "100% Full Population",
        amount_inr: result.exception_amount_inr,
        audit_objective: control?.objective || test.rule_key,
        audit_question: control?.title || test.rule_key,
        risk_level: control?.inherent_risk || "HIGH",
        testing_procedure: `Deterministic automated rule ${test.rule_key} v${result.rule_version}`,
        expected_result: "0 exceptions across tested population",
        actual_result: `${result.exception_count} of ${result.population_count} failed, ₹${result.exception_amount_inr.toLocaleString("en-IN")}`,
        sample_size: result.population_count,
        sampling_method: "FULL_POPULATION",
        execution_result: execResult,
        auditor_observation: `Run ${runRow.id} (${result.query_hash})`,
        tested_sample_ids: exceptions.slice(0, 200).map((e) => e.record_key),
        evidence_file_ref: evRow?.id || null,
        tested_by_name: "Audit Lens automation",
        tested_at: nowIso,
      })
      .select("id")
      .single();
    checklistItemId = chkRow?.id || null;
  }

  // Update control effectiveness
  const tolCount = Number(test.tolerance_count || 0);
  const effectiveness =
    result.exception_count === 0
      ? "EFFECTIVE"
      : result.exception_count <= tolCount
      ? "PARTIALLY_EFFECTIVE"
      : "INEFFECTIVE";

  await supabaseAdmin
    .from("audit_controls")
    .update({
      last_tested_date: nowIso.slice(0, 10),
      historical_effectiveness: effectiveness,
      updated_at: nowIso,
    })
    .eq("id", test.control_id);

  // Phase 3: Triage every new/unscored exception (0-100 risk score, likely cause, FP likelihood, draft finding)
  const materiality = Number(test.materiality_inr || 0);
  const ruleMeta = STARTER_RULES_FALLBACK.find((r) => r.rule_key === test.rule_key);
  let latestAiDraft: { cause: string; consequence: string; corrective_action: string } | null = null;

  if (exceptions.length > 0 && newExceptionsForAi.length > 0) {
    for (let offset = 0; offset < newExceptionsForAi.length; offset += 25) {
      const batch = newExceptionsForAi.slice(offset, offset + 25);
      const aiOut = await triageExceptionsAndDraftFindingAI({
        ruleKey: test.rule_key,
        ruleTitle: control?.title || ruleMeta?.title || test.rule_key,
        sopClauseNumber: clause?.clause_number || "",
        sopClauseText: clause?.content || control?.objective || "",
        populationCount: result.population_count,
        exceptionCount: result.exception_count,
        totalExposureInr: result.exception_amount_inr,
        exceptions: batch,
      });
      latestAiDraft = aiOut.draft;

      for (const t of aiOut.triage) {
        const matchedNew = newlyDiscoveredExceptions.find((item) => item.record_key === t.record_key);
        if (matchedNew) {
          matchedNew.ai_risk_score = typeof t.risk_score === "number" ? t.risk_score : null;
        }
        await supabaseAdmin
          .from("audit_exceptions")
          .update({
            ai_triage: t.ai_triage,
            ai_reason: t.ai_reason,
            ai_citations: t.ai_citations,
            ai_risk_score: t.risk_score,
            ai_likely_cause: t.likely_cause,
            ai_fp_likelihood: t.false_positive_likelihood,
            ai_draft_finding: t.draft_finding,
            updated_at: nowIso,
          })
          .eq("test_id", test.id)
          .eq("record_key", t.record_key);
      }
    }
  }

  // Cluster detection: auto-draft root cause & recommendation for groups of >= 5 related OPEN exceptions
  if (exceptions.length >= 5) {
    const projectGroups = new Map<string, typeof exceptions>();
    const partyGroups = new Map<string, typeof exceptions>();
    for (const exc of exceptions) {
      const proj = String(exc.project || "").trim();
      if (proj) {
        const list = projectGroups.get(proj) || [];
        list.push(exc);
        projectGroups.set(proj, list);
      }
      const party = String(exc.party_name || "").trim();
      if (party) {
        const list = partyGroups.get(party) || [];
        list.push(exc);
        partyGroups.set(party, list);
      }
    }

    const candidates: Array<{ kind: "PROJECT" | "PARTY"; label: string; items: typeof exceptions }> = [];
    for (const [label, items] of projectGroups) {
      if (items.length >= 5) candidates.push({ kind: "PROJECT", label, items });
    }
    for (const [label, items] of partyGroups) {
      if (items.length >= 5) candidates.push({ kind: "PARTY", label, items });
    }

    for (const cluster of candidates.slice(0, 10)) {
      const totalClusterExp = cluster.items.reduce((s, e) => s + Number(e.amount_inr || 0), 0);
      const rca = await draftClusterRootCauseAI({
        ruleKey: test.rule_key,
        ruleTitle: control?.title || ruleMeta?.title || test.rule_key,
        groupLabel: `${cluster.kind === "PROJECT" ? "Project" : "Party"}: ${cluster.label}`,
        exceptionCount: cluster.items.length,
        totalExposureInr: totalClusterExp,
        sampleExceptions: cluster.items.slice(0, 12).map((e) => ({
          record_key: e.record_key,
          amount_inr: Number(e.amount_inr || 0),
          party_name: String(e.party_name || ""),
          company: String(e.company || ""),
          txn_date: e.txn_date || null,
        })),
      });

      const normLabel = cluster.label.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 60);
      const clusterKey = `${test.rule_key}::${cluster.kind}::${normLabel}`;

      await supabaseAdmin.from("audit_exception_clusters").upsert(
        {
          cluster_key: clusterKey,
          rule_key: test.rule_key,
          test_id: test.id,
          department_id: test.department_id || control?.department_id || null,
          project_id: test.project_id || null,
          group_label: `${cluster.kind === "PROJECT" ? "Project" : "Party"}: ${cluster.label}`,
          exception_count: cluster.items.length,
          total_exposure_inr: totalClusterExp,
          record_keys: cluster.items.slice(0, 50).map((e) => e.record_key),
          root_cause: rca.root_cause,
          recommendation: rca.recommendation,
          ai_provider: rca.provider,
          updated_at: nowIso,
        },
        { onConflict: "cluster_key" }
      );
    }
  }

  // Draft finding when exceptions > 0 and >= materiality
  if (exceptions.length > 0 && result.exception_amount_inr >= materiality) {
    if (!latestAiDraft) {
      const aiOut = await triageExceptionsAndDraftFindingAI({
        ruleKey: test.rule_key,
        ruleTitle: control?.title || ruleMeta?.title || test.rule_key,
        sopClauseNumber: clause?.clause_number || "",
        sopClauseText: clause?.content || control?.objective || "",
        populationCount: result.population_count,
        exceptionCount: result.exception_count,
        totalExposureInr: result.exception_amount_inr,
        exceptions: exceptions.slice(0, 25).map((e) => ({
          record_key: e.record_key,
          amount_inr: e.amount_inr,
          party_name: e.party_name,
          company: e.company,
          record: sanitizeExceptionRecordForAi(e.record || {}),
        })),
      });
      latestAiDraft = aiOut.draft;
    }

    // One finding per control/test per open cycle; AI NEVER transitions beyond DRAFT
    const { data: existingFinding } = await supabaseAdmin
      .from("audit_findings")
      .select("id, finding_status")
      .eq("linked_control_id", test.control_id)
      .in("finding_status", ["DRAFT", "QUALITY_REVIEW", "MGMT_COMMUNICATED", "AGREED", "DISPUTED"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    let findingId = existingFinding?.id || null;
    const conditionText = `${result.exception_count} of ${result.population_count} tested record(s) failed deterministic rule ${test.rule_key} (${period.from} to ${period.to}), with total exception amount ₹${result.exception_amount_inr.toLocaleString("en-IN")}.`;

    if (existingFinding && existingFinding.finding_status === "DRAFT") {
      await supabaseAdmin
        .from("audit_findings")
        .update({
          condition: conditionText,
          sample_exceptions_count: result.exception_count,
          financial_exposure_inr: result.exception_amount_inr,
          affected_population_text: `${result.population_count} records (${test.source})`,
          metadata: { run_id: runRow.id, test_id: test.id, rule_key: test.rule_key, sop_version: sopVersion },
          updated_at: nowIso,
        })
        .eq("id", existingFinding.id);
    } else if (!existingFinding) {
      const { data: newFinding } = await supabaseAdmin
        .from("audit_findings")
        .insert({
          finding_code: `FND-AUTO-${Date.now().toString().slice(-5)}`,
          audit_plan_id: activePlan?.id || null,
          department_id: test.department_id || control?.department_id || null,
          project_id: test.project_id || null,
          title: `[Automated] ${ruleMeta?.title || test.rule_key} (${control?.code || test.control_id})`,
          risk_rating: control?.inherent_risk || "HIGH",
          criteria: clause?.content || control?.objective || ruleMeta?.description || "",
          condition: conditionText,
          cause: latestAiDraft.cause,
          consequence: latestAiDraft.consequence,
          corrective_action: latestAiDraft.corrective_action,
          affected_population_text: `${result.population_count} records (${test.source})`,
          sample_exceptions_count: result.exception_count,
          financial_exposure_inr: result.exception_amount_inr,
          linked_control_id: test.control_id,
          linked_sop_clause_id: test.sop_clause_id || null,
          finding_status: "DRAFT",
          is_ai_generated_proposal: true,
          metadata: { run_id: runRow.id, test_id: test.id, rule_key: test.rule_key, sop_version: sopVersion },
        })
        .select("id")
        .single();
      findingId = newFinding?.id || null;
    }

    if (findingId) {
      await supabaseAdmin
        .from("audit_exceptions")
        .update({ finding_id: findingId, updated_at: nowIso })
        .eq("test_id", test.id)
        .eq("state", "OPEN")
        .is("finding_id", null);
    }
  }

  // Phase 4: Scoped email & in-app alerts to Audit Owners for newly detected high-risk exceptions
  if (newlyDiscoveredExceptions.length > 0) {
    try {
      await dispatchHighRiskExceptionAlerts({
        ruleKey: test.rule_key,
        ruleTitle: control?.title || ruleMeta?.title || test.rule_key,
        controlId: test.control_id,
        controlCode: control?.code || test.control_id,
        runId: runRow.id,
        newExceptions: newlyDiscoveredExceptions,
      });
    } catch (alertErr) {
      console.warn("[auto-runner] High-risk exception alert dispatch warning:", alertErr);
    }
  }

  // Finalize run & advance schedule
  await Promise.all([
    supabaseAdmin
      .from("audit_test_runs")
      .update({
        rule_version: result.rule_version,
        query_hash: result.query_hash,
        population_count: result.population_count,
        exception_count: result.exception_count,
        exception_amount_inr: result.exception_amount_inr,
        status: "DONE",
        engine_build: result.engine_build || null,
        evidence_id: evRow?.id || null,
        checklist_item_id: checklistItemId,
        finished_at: nowIso,
      })
      .eq("id", runRow.id),
    supabaseAdmin
      .from("audit_control_tests")
      .update({
        last_run_at: nowIso,
        next_run_at: computeNextRunAt(test.frequency),
        updated_at: nowIso,
      })
      .eq("id", test.id),
  ]);

  await writeAuditTrail({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: triggeredBy,
    action: "UPDATE",
    entityType: "CONTROL",
    entityId: test.control_id,
    entityTitle: `Automated test ${test.rule_key}: ${result.exception_count}/${result.population_count} failed`,
    newValue: runRow.id,
  });

  return {
    ok: true,
    runId: runRow.id,
    populationCount: result.population_count,
    exceptionCount: result.exception_count,
    exceptionAmountInr: result.exception_amount_inr,
    clearedCount: clearedRows.length,
  };
}
