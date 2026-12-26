-- Liaison Milestone Versioning, Bulk Approval & Flexible Approver Adjustment
-- Minimal, idempotent migration (approved by owner via liaison-milestone-versioning-preview.html).

ALTER TABLE public.liaison_cases
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'APPROVED',
  ADD COLUMN IF NOT EXISTS current_version_no INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS approval_note TEXT,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'liaison_cases_approval_status_check'
  ) THEN
    ALTER TABLE public.liaison_cases
      ADD CONSTRAINT liaison_cases_approval_status_check
      CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS liaison_cases_approval_status_idx
  ON public.liaison_cases (approval_status)
  WHERE is_deleted = false;

CREATE TABLE IF NOT EXISTS public.liaison_milestone_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES public.liaison_cases(id) ON DELETE CASCADE,
  version_no INT NOT NULL,
  start_date DATE,
  end_date DATE,
  target_date DATE,
  stages_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  reason TEXT,
  requested_days INT,
  approved_days INT,
  approved_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (case_id, version_no)
);

CREATE INDEX IF NOT EXISTS liaison_milestone_versions_case_idx
  ON public.liaison_milestone_versions (case_id, version_no DESC);

ALTER TABLE public.liaison_milestone_versions ENABLE ROW LEVEL SECURITY;

-- Seed v1 Baseline snapshot for existing approved milestones (idempotent).
INSERT INTO public.liaison_milestone_versions (
  case_id, version_no, start_date, end_date, target_date, stages_snapshot, reason, approved_by, approved_at
)
SELECT
  c.id,
  1,
  c.start_date,
  COALESCE(c.original_end_date, c.target_date),
  COALESCE(c.original_end_date, c.target_date),
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'stage_id', s.id,
          'seq', s.seq,
          'name', s.name,
          'planned_start', s.planned_start,
          'planned_end', COALESCE(s.original_end_date, s.planned_end),
          'status', s.status
        ) ORDER BY s.seq
      )
      FROM public.liaison_case_stages s
      WHERE s.case_id = c.id
    ),
    '[]'::jsonb
  ),
  'Initial baseline (existing milestone)',
  c.created_by,
  COALESCE(c.created_at, now())
FROM public.liaison_cases c
WHERE c.is_deleted = false
ON CONFLICT (case_id, version_no) DO NOTHING;
