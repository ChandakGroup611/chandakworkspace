-- ============================================================================
-- Migration: 20261217140000_liaison_submilestone_duration_approval.sql
-- Description: Sub-Milestone hierarchy (parent_case_id), Stage duration_days &
--              pending boundary extension snapshot, and case/stage links on
--              liaison_approval_requests for tiered boundary approval flows.
-- Additive & idempotent. Safe to run multiple times.
-- ============================================================================

-- 1. Sub-Milestone parent link on liaison_cases
ALTER TABLE public.liaison_cases
  ADD COLUMN IF NOT EXISTS parent_case_id UUID REFERENCES public.liaison_cases(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS liaison_cases_parent_idx
  ON public.liaison_cases (parent_case_id)
  WHERE is_deleted = false AND parent_case_id IS NOT NULL;

-- 2. Stage duration in days + pending boundary approval snapshot on liaison_case_stages
ALTER TABLE public.liaison_case_stages
  ADD COLUMN IF NOT EXISTS duration_days INT CHECK (duration_days IS NULL OR duration_days >= 1),
  ADD COLUMN IF NOT EXISTS pending_boundary_dates JSONB;

-- Backfill duration_days safely where both planned_start and planned_end exist
UPDATE public.liaison_case_stages
SET duration_days = GREATEST(1, (planned_end - planned_start) + 1)
WHERE duration_days IS NULL
  AND planned_start IS NOT NULL
  AND planned_end IS NOT NULL
  AND planned_end >= planned_start;

-- 3. Milestone / Stage reference columns on liaison_approval_requests
ALTER TABLE public.liaison_approval_requests
  ADD COLUMN IF NOT EXISTS case_id UUID REFERENCES public.liaison_cases(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS stage_id UUID REFERENCES public.liaison_case_stages(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS liaison_approval_requests_case_stage_idx
  ON public.liaison_approval_requests (case_id, stage_id)
  WHERE status = 'Pending';

NOTIFY pgrst, 'reload schema';
