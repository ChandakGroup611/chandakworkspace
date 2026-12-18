-- Add Reporting Level & Multi-Level Reporting Managers to User Master (approved)
ALTER TABLE public.user_master
  ADD COLUMN IF NOT EXISTS reporting_level TEXT NOT NULL DEFAULT 'L1'
    CHECK (reporting_level IN ('L1', 'L2', 'L3', 'L4')),
  ADD COLUMN IF NOT EXISTS level2_manager_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS level3_manager_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_user_master_level2_manager
  ON public.user_master (level2_manager_id)
  WHERE level2_manager_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_master_level3_manager
  ON public.user_master (level3_manager_id)
  WHERE level3_manager_id IS NOT NULL;

COMMENT ON COLUMN public.user_master.reporting_level IS 'User reporting hierarchy level (L1 Executive/Staff, L2 Team Lead, L3 Manager/HOD, L4 Management/Director)';
COMMENT ON COLUMN public.user_master.level2_manager_id IS 'Optional Level 2 Reporting Manager (Manager / HOD) for multi-level approvals';
COMMENT ON COLUMN public.user_master.level3_manager_id IS 'Optional Level 3 Reporting Manager (Management / Director) for executive approvals';
