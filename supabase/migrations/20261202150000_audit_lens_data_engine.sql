-- ============================================================================
-- Migration: 20261202150000_audit_lens_data_engine.sql
-- Description: Add AUDIT_DATA_ACCESS & AUDIT_HR_DATA_ACCESS permissions for
--              live IN4/Salesforce pulls, and create audit_evidence_snapshots.
-- ============================================================================

-- 1. Append data-access permissions to AUDIT_LENS module roles (idempotent)
UPDATE public.module_roles
SET permissions = (
  SELECT ARRAY(SELECT DISTINCT p FROM unnest(permissions || ARRAY['AUDIT_DATA_ACCESS', 'AUDIT_HR_DATA_ACCESS']) AS p)
)
WHERE module_code = 'AUDIT_LENS'
  AND role_code IN ('AUDIT_ADMIN', 'AUDIT_LEAD');

UPDATE public.module_roles
SET permissions = (
  SELECT ARRAY(SELECT DISTINCT p FROM unnest(permissions || ARRAY['AUDIT_DATA_ACCESS']) AS p)
)
WHERE module_code = 'AUDIT_LENS'
  AND role_code = 'STANDARD';

-- 2. Immutable Evidence Snapshots pulled from IN4 / Salesforce Data Engine
CREATE TABLE IF NOT EXISTS public.audit_evidence_snapshots (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  finding_id text REFERENCES public.audit_findings(id) ON DELETE SET NULL,
  engagement_id text REFERENCES public.audit_plans(id) ON DELETE SET NULL,
  department_id text,
  project_id text,
  source text NOT NULL CHECK (source IN ('IN4', 'SFDC')),
  query_key text NOT NULL,
  query_title text NOT NULL DEFAULT '',
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  result_data jsonb NOT NULL DEFAULT '[]'::jsonb,
  sha256_hash text NOT NULL,
  row_count integer NOT NULL DEFAULT 0,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  fetched_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  fetched_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_snapshots_finding ON public.audit_evidence_snapshots(finding_id);
CREATE INDEX IF NOT EXISTS idx_audit_snapshots_engagement ON public.audit_evidence_snapshots(engagement_id);
CREATE INDEX IF NOT EXISTS idx_audit_snapshots_source ON public.audit_evidence_snapshots(source, query_key);
CREATE INDEX IF NOT EXISTS idx_audit_snapshots_fetched_at ON public.audit_evidence_snapshots(fetched_at DESC);

ALTER TABLE public.audit_evidence_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Audit members read audit_evidence_snapshots" ON public.audit_evidence_snapshots;
CREATE POLICY "Audit members read audit_evidence_snapshots"
  ON public.audit_evidence_snapshots
  FOR SELECT
  TO authenticated
  USING (
    fetched_by = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.user_module_access uma
      WHERE uma.user_id = auth.uid()
        AND uma.module_code = 'AUDIT_LENS'
    )
  );
