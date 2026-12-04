-- ============================================================================
-- Migration: 20261202170000_audit_lens_auto_audit.sql
-- Description: Automatic audit engine tables (audit_control_tests,
--              audit_test_runs, audit_exceptions, audit_rera_accounts) and
--              SOP clause parameter metadata. Server/cron-only writes on
--              runs & exceptions; department/project-scoped RLS on SELECT.
-- ============================================================================

-- 1. Structured SOP-driven rule parameters on audit_sop_clauses
ALTER TABLE public.audit_sop_clauses
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 2. Scheduled & auditor-approved automated control tests
CREATE TABLE IF NOT EXISTS public.audit_control_tests (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  control_id text NOT NULL REFERENCES public.audit_controls(id) ON DELETE CASCADE,
  department_id text,
  project_id text,
  rule_key text NOT NULL,
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  source text NOT NULL CHECK (source IN ('IN4', 'SFDC', 'IN4+SFDC')),
  frequency text NOT NULL DEFAULT 'DAILY' CHECK (frequency IN ('DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY')),
  lookback text NOT NULL DEFAULT 'FY_TO_DATE',
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'APPROVED', 'PAUSED')),
  version integer NOT NULL DEFAULT 1,
  sop_clause_id text REFERENCES public.audit_sop_clauses(id) ON DELETE SET NULL,
  sop_version text,
  tolerance_count integer NOT NULL DEFAULT 0,
  materiality_inr numeric(15,2) NOT NULL DEFAULT 0,
  ai_suggested boolean NOT NULL DEFAULT false,
  approved_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  approved_by_name text,
  approved_at timestamptz,
  next_run_at timestamptz,
  last_run_at timestamptz,
  created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Immutable execution history per automated run
CREATE TABLE IF NOT EXISTS public.audit_test_runs (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  test_id text NOT NULL REFERENCES public.audit_control_tests(id) ON DELETE CASCADE,
  department_id text,
  project_id text,
  rule_key text NOT NULL,
  rule_version text NOT NULL,
  params_hash text NOT NULL,
  query_hash text,
  sop_version text,
  period_from date NOT NULL,
  period_to date NOT NULL,
  population_count integer NOT NULL DEFAULT 0,
  exception_count integer NOT NULL DEFAULT 0,
  exception_amount_inr numeric(15,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING', 'DONE', 'FAILED')),
  error text,
  engine_build text,
  evidence_id text REFERENCES public.audit_evidence_vault(id) ON DELETE SET NULL,
  checklist_item_id text REFERENCES public.audit_checklist_items(id) ON DELETE SET NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  triggered_by text NOT NULL DEFAULT 'CRON'
);

-- 4. Failing records per automated test (deduplicated across runs per test_id + record_key)
-- Note: record jsonb holds ONLY the rule's returned fields (never PAN, phone, or bank account numbers).
CREATE TABLE IF NOT EXISTS public.audit_exceptions (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  run_id text NOT NULL REFERENCES public.audit_test_runs(id) ON DELETE CASCADE,
  test_id text NOT NULL REFERENCES public.audit_control_tests(id) ON DELETE CASCADE,
  department_id text,
  project_id text,
  record_key text NOT NULL,
  record jsonb NOT NULL DEFAULT '{}'::jsonb,
  amount_inr numeric(15,2) NOT NULL DEFAULT 0,
  party_name text DEFAULT '',
  project text DEFAULT '',
  company text DEFAULT '',
  txn_date date,
  first_seen_run_id text REFERENCES public.audit_test_runs(id) ON DELETE SET NULL,
  last_seen_run_id text REFERENCES public.audit_test_runs(id) ON DELETE SET NULL,
  state text NOT NULL DEFAULT 'OPEN' CHECK (state IN ('OPEN', 'CLEARED')),
  ai_triage text CHECK (ai_triage IS NULL OR ai_triage IN ('LIKELY_BREACH', 'EXPLAINED', 'DATA_ISSUE')),
  ai_reason text,
  ai_citations jsonb NOT NULL DEFAULT '[]'::jsonb,
  auditor_decision text CHECK (auditor_decision IS NULL OR auditor_decision IN ('CONFIRMED', 'DISMISSED')),
  decided_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  decided_at timestamptz,
  finding_id text REFERENCES public.audit_findings(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_audit_exceptions_test_record UNIQUE (test_id, record_key)
);

-- 5. Finance-confirmed MahaRERA designated bank accounts (seeded/confirmed by Finance)
CREATE TABLE IF NOT EXISTS public.audit_rera_accounts (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  bank_account_id integer NOT NULL UNIQUE,
  bank_account_name text NOT NULL,
  project_id text,
  project_name text DEFAULT '',
  account_role text NOT NULL DEFAULT 'TRANSACTION' CHECK (account_role IN ('TRANSACTION', 'SEPARATE')),
  allowed_vendor_types integer[] NOT NULL DEFAULT ARRAY[1,2,3,4,10,11,13],
  confirmed_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  confirmed_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_control_tests_due ON public.audit_control_tests(status, next_run_at);
CREATE INDEX IF NOT EXISTS idx_audit_control_tests_ctrl ON public.audit_control_tests(control_id);
CREATE INDEX IF NOT EXISTS idx_audit_test_runs_test ON public.audit_test_runs(test_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_exceptions_test_state ON public.audit_exceptions(test_id, state);
CREATE INDEX IF NOT EXISTS idx_audit_exceptions_finding ON public.audit_exceptions(finding_id);

-- Scoped RLS helper for AUDIT_LENS (department/project scope matching user_module_access)
CREATE OR REPLACE FUNCTION public.fn_audit_row_in_scope(p_department_id text, p_project_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_master um
    JOIN public.roles r ON r.id = um.role_id
    WHERE um.id = auth.uid()
      AND um.is_deleted = false
      AND um.is_active = true
      AND upper(r.code) IN ('SUPER_ADMIN', 'ROLE_SUPER_ADMIN')
  )
  OR EXISTS (
    SELECT 1
    FROM public.user_module_access uma
    WHERE uma.user_id = auth.uid()
      AND uma.module_code = 'AUDIT_LENS'
      AND (
        uma.role_code = 'AUDIT_ADMIN'
        OR COALESCE(uma.scope->>'type', 'all') = 'all'
        OR (
          (uma.scope->>'type') = 'departments'
          AND (
            jsonb_array_length(COALESCE(uma.scope->'department_ids', '[]'::jsonb)) = 0
            OR (p_department_id IS NOT NULL AND COALESCE(uma.scope->'department_ids', '[]'::jsonb) ? p_department_id)
          )
        )
        OR (
          (uma.scope->>'type') = 'projects'
          AND (
            jsonb_array_length(COALESCE(uma.scope->'project_ids', '[]'::jsonb)) = 0
            OR (p_project_id IS NOT NULL AND COALESCE(uma.scope->'project_ids', '[]'::jsonb) ? p_project_id)
          )
        )
        OR (
          (uma.scope->>'type') = 'departments_projects'
          AND (
            jsonb_array_length(COALESCE(uma.scope->'department_ids', '[]'::jsonb)) = 0
            OR (p_department_id IS NOT NULL AND COALESCE(uma.scope->'department_ids', '[]'::jsonb) ? p_department_id)
          )
          AND (
            jsonb_array_length(COALESCE(uma.scope->'project_ids', '[]'::jsonb)) = 0
            OR (p_project_id IS NOT NULL AND COALESCE(uma.scope->'project_ids', '[]'::jsonb) ? p_project_id)
          )
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.fn_audit_row_in_scope(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_audit_row_in_scope(text, text) TO authenticated;

-- Enable RLS across all 4 tables; SELECT only for scoped AUDIT_LENS members.
-- No INSERT/UPDATE/DELETE policies for authenticated: server actions & cron write via service_role.
ALTER TABLE public.audit_control_tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_test_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_rera_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Scoped read audit_control_tests" ON public.audit_control_tests;
CREATE POLICY "Scoped read audit_control_tests"
  ON public.audit_control_tests FOR SELECT TO authenticated
  USING (public.fn_audit_row_in_scope(department_id, project_id));

DROP POLICY IF EXISTS "Scoped read audit_test_runs" ON public.audit_test_runs;
CREATE POLICY "Scoped read audit_test_runs"
  ON public.audit_test_runs FOR SELECT TO authenticated
  USING (public.fn_audit_row_in_scope(department_id, project_id));

DROP POLICY IF EXISTS "Scoped read audit_exceptions" ON public.audit_exceptions;
CREATE POLICY "Scoped read audit_exceptions"
  ON public.audit_exceptions FOR SELECT TO authenticated
  USING (public.fn_audit_row_in_scope(department_id, project_id));

DROP POLICY IF EXISTS "Scoped read audit_rera_accounts" ON public.audit_rera_accounts;
CREATE POLICY "Scoped read audit_rera_accounts"
  ON public.audit_rera_accounts FOR SELECT TO authenticated
  USING (public.fn_audit_row_in_scope(NULL, project_id));
