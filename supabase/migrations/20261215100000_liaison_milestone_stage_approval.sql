-- Liaison Tracker, milestones phase A: a stage can need a named person's approval before its
-- task is made, and each stage keeps a link to the task made from it.
-- A milestone is a liaison case; its stages are the case stages. Safe to run more than once.

-- 1. Case stages: approver, approval of the plan, the task type to make, and the task made.
ALTER TABLE public.liaison_case_stages ADD COLUMN IF NOT EXISTS approver_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL;
ALTER TABLE public.liaison_case_stages ADD COLUMN IF NOT EXISTS plan_status TEXT;
ALTER TABLE public.liaison_case_stages ADD COLUMN IF NOT EXISTS plan_decided_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL;
ALTER TABLE public.liaison_case_stages ADD COLUMN IF NOT EXISTS plan_decided_at TIMESTAMPTZ;
ALTER TABLE public.liaison_case_stages ADD COLUMN IF NOT EXISTS plan_note TEXT;
ALTER TABLE public.liaison_case_stages ADD COLUMN IF NOT EXISTS task_type TEXT;
ALTER TABLE public.liaison_case_stages ADD COLUMN IF NOT EXISTS task_id UUID REFERENCES public.liaison_tasks(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'liaison_case_stages_plan_status_ck') THEN
    ALTER TABLE public.liaison_case_stages
      ADD CONSTRAINT liaison_case_stages_plan_status_ck CHECK (plan_status IS NULL OR plan_status IN ('Pending', 'Approved', 'Rejected'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_liaison_case_stages_approver_pending ON public.liaison_case_stages(approver_id) WHERE plan_status = 'Pending';
CREATE INDEX IF NOT EXISTS idx_liaison_case_stages_task ON public.liaison_case_stages(task_id) WHERE task_id IS NOT NULL;

-- 2. Milestones: a short description of what the milestone delivers.
ALTER TABLE public.liaison_cases ADD COLUMN IF NOT EXISTS description TEXT;

-- 3. New permission "Approve stages": roles that approve today get it, including roles an admin
--    has customised (the manifest sync leaves those alone).
UPDATE public.module_roles
SET permissions = array_append(permissions, 'LIAISON_STAGE_APPROVE')
WHERE module_code = 'LIAISON'
  AND 'LIAISON_APPROVE' = ANY(permissions)
  AND NOT ('LIAISON_STAGE_APPROVE' = ANY(permissions));

NOTIFY pgrst, 'reload schema';
