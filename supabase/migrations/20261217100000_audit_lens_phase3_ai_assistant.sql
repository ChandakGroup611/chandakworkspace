-- ============================================================================
-- Migration: 20261217100000_audit_lens_phase3_ai_assistant.sql
-- Description: Phase 3 — AI Audit Assistant:
--   1. Add AI risk scoring, likely cause, FP likelihood, AI draft finding, and
--      auditor feedback columns to public.audit_exceptions.
--   2. Create public.audit_exception_clusters for 5+ related exception clusters.
-- ============================================================================

-- 1. Extend audit_exceptions with Phase 3 AI triage + auditor feedback fields
ALTER TABLE public.audit_exceptions
  ADD COLUMN IF NOT EXISTS ai_risk_score integer
    CHECK (ai_risk_score IS NULL OR (ai_risk_score >= 0 AND ai_risk_score <= 100)),
  ADD COLUMN IF NOT EXISTS ai_likely_cause text,
  ADD COLUMN IF NOT EXISTS ai_fp_likelihood text
    CHECK (ai_fp_likelihood IS NULL OR ai_fp_likelihood IN ('LOW', 'MEDIUM', 'HIGH')),
  ADD COLUMN IF NOT EXISTS ai_draft_finding jsonb,
  ADD COLUMN IF NOT EXISTS auditor_feedback text
    CHECK (auditor_feedback IS NULL OR auditor_feedback IN ('VALID', 'FALSE_POSITIVE', 'NEEDS_DATA')),
  ADD COLUMN IF NOT EXISTS feedback_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS feedback_at timestamptz,
  ADD COLUMN IF NOT EXISTS feedback_note text;

CREATE INDEX IF NOT EXISTS idx_audit_exceptions_feedback
  ON public.audit_exceptions(auditor_feedback, feedback_at DESC)
  WHERE auditor_feedback IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_audit_exceptions_risk_score
  ON public.audit_exceptions(state, ai_risk_score DESC);

-- 2. Cluster root-cause & recommendation drafts for >= 5 related exceptions
CREATE TABLE IF NOT EXISTS public.audit_exception_clusters (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  cluster_key text NOT NULL UNIQUE,
  rule_key text NOT NULL,
  test_id text REFERENCES public.audit_control_tests(id) ON DELETE SET NULL,
  department_id text,
  project_id text,
  group_label text NOT NULL,
  exception_count integer NOT NULL DEFAULT 0,
  total_exposure_inr numeric(15,2) NOT NULL DEFAULT 0,
  record_keys jsonb NOT NULL DEFAULT '[]'::jsonb,
  root_cause text NOT NULL DEFAULT '',
  recommendation text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PROMOTED', 'DISMISSED')),
  finding_id text REFERENCES public.audit_findings(id) ON DELETE SET NULL,
  ai_provider text NOT NULL DEFAULT 'deterministic',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_exception_clusters_rule
  ON public.audit_exception_clusters(rule_key, status, updated_at DESC);

ALTER TABLE public.audit_exception_clusters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_exception_clusters_select_scoped" ON public.audit_exception_clusters;
CREATE POLICY "audit_exception_clusters_select_scoped"
  ON public.audit_exception_clusters
  FOR SELECT
  TO authenticated
  USING (public.fn_audit_row_in_scope(department_id, project_id));
