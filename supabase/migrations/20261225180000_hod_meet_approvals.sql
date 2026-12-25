-- HOD Meet phase 2: approval tracker per project (RERA, IOD, CC, OC, NOCs) with validity dates.
CREATE TABLE IF NOT EXISTS public.hod_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.hod_projects(id) ON DELETE CASCADE,
  approval_type TEXT NOT NULL CHECK (length(trim(approval_type)) BETWEEN 1 AND 80),
  authority TEXT,
  stage TEXT NOT NULL DEFAULT 'Not applied' CHECK (stage IN ('Not applied', 'Applied', 'Query raised', 'Approved', 'Rejected', 'Not needed')),
  reference_no TEXT,
  owner_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  task_id UUID REFERENCES public.hod_tasks(id) ON DELETE SET NULL,
  applied_on DATE,
  expected_on DATE,
  approved_on DATE,
  valid_till DATE,
  notes TEXT,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hod_approvals_project ON public.hod_approvals(project_id) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_hod_approvals_valid ON public.hod_approvals(valid_till) WHERE NOT is_deleted;
ALTER TABLE public.hod_approvals ENABLE ROW LEVEL SECURITY;
