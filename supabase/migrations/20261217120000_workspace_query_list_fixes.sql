-- ============================================================================
-- Migration: 20261217120000_workspace_query_list_fixes.sql
-- Purpose:
--   1. AMC (Pt 10): add missing auto_renewal & billing_frequency columns to software_amc
--   2. Statuses (Pt 3): mark Action Not Required / Action Cannot Be Done as closed & terminal
--   3. Task Due-Date Extension Governance (Pt 8): configurable tiered policy + approval requests
--   4. Task Escalations to TL / Dept Head (Pt 9)
-- Idempotent and safe for repeated execution.
-- ============================================================================

-- 1. AMC: missing columns causing "Could not find 'auto_renewal' column in schema cache"
ALTER TABLE public.software_amc
  ADD COLUMN IF NOT EXISTS auto_renewal BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS billing_frequency TEXT DEFAULT 'Yearly';

-- 2. Task statuses: terminal "Done" statuses must suppress Overdue calculations
UPDATE public.status_master
SET is_closed = true,
    is_terminal = true
WHERE scope_type = 'TASK'
  AND is_deleted = false
  AND (
    upper(status_code) IN (
      'ACTION CANNOT BE DONE',
      'ACTION NOT REQUIRED',
      'NOT APPLICABLE',
      'CANCELLED',
      'CLOSED',
      'DONE',
      'COMPLETED'
    )
    OR lower(trim(status_name)) IN (
      'action cannot be done',
      'action not required',
      'not applicable',
      'cancelled',
      'closed',
      'done',
      'completed'
    )
  );

-- 3. Task Due-Date Extension Tier Policy Settings (Pt 8)
CREATE TABLE IF NOT EXISTS public.task_extension_policy (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_key TEXT NOT NULL UNIQUE DEFAULT 'DEFAULT',
  self_extend_max_days INTEGER NOT NULL DEFAULT 2 CHECK (self_extend_max_days >= 0 AND self_extend_max_days <= 30),
  tl_approval_max_days INTEGER NOT NULL DEFAULT 5 CHECK (tl_approval_max_days >= 1 AND tl_approval_max_days <= 90),
  manager_approval_min_days INTEGER NOT NULL DEFAULT 10 CHECK (manager_approval_min_days >= 1 AND manager_approval_min_days <= 365),
  mid_tier_approver TEXT NOT NULL DEFAULT 'MANAGER' CHECK (mid_tier_approver IN ('TL', 'MANAGER')),
  super_admin_can_direct_extend BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.task_extension_policy (
  policy_key,
  self_extend_max_days,
  tl_approval_max_days,
  manager_approval_min_days,
  mid_tier_approver,
  super_admin_can_direct_extend
)
VALUES ('DEFAULT', 2, 5, 10, 'MANAGER', true)
ON CONFLICT (policy_key) DO NOTHING;

-- 4. Task Due-Date Extension Requests (routed by configured tier to TL / Manager)
CREATE TABLE IF NOT EXISTS public.task_due_extension_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL REFERENCES public.user_master(id) ON DELETE CASCADE,
  current_end_date DATE,
  requested_end_date DATE NOT NULL,
  extension_days INTEGER NOT NULL CHECK (extension_days >= 1),
  reason TEXT,
  approval_tier TEXT NOT NULL CHECK (approval_tier IN ('SELF', 'TL', 'MANAGER')),
  approver_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected', 'Cancelled')),
  decision_note TEXT,
  decided_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_task_due_ext_req_task_status
  ON public.task_due_extension_requests (task_id, status);
CREATE INDEX IF NOT EXISTS idx_task_due_ext_req_approver_status
  ON public.task_due_extension_requests (approver_id, status)
  WHERE status = 'Pending';

-- 5. Task Escalations to TL / Department Head (Pt 9)
CREATE TABLE IF NOT EXISTS public.task_escalations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  escalated_by UUID NOT NULL REFERENCES public.user_master(id) ON DELETE CASCADE,
  escalation_level TEXT NOT NULL CHECK (escalation_level IN ('TL', 'HEAD')),
  escalated_to UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Acknowledged', 'Resolved')),
  resolution_note TEXT,
  resolved_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_task_escalations_task_status
  ON public.task_escalations (task_id, status);
CREATE INDEX IF NOT EXISTS idx_task_escalations_target_status
  ON public.task_escalations (escalated_to, status)
  WHERE status <> 'Resolved';

-- 6. RLS enabled; authenticated read, writes go through verified server actions (service_role)
ALTER TABLE public.task_extension_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_due_extension_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_escalations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS policy_task_extension_policy_select ON public.task_extension_policy;
CREATE POLICY policy_task_extension_policy_select ON public.task_extension_policy
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS policy_task_due_ext_req_select ON public.task_due_extension_requests;
CREATE POLICY policy_task_due_ext_req_select ON public.task_due_extension_requests
  FOR SELECT TO authenticated USING (
    requested_by = auth.uid()
    OR approver_id = auth.uid()
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS policy_task_escalations_select ON public.task_escalations;
CREATE POLICY policy_task_escalations_select ON public.task_escalations
  FOR SELECT TO authenticated USING (
    escalated_by = auth.uid()
    OR escalated_to = auth.uid()
    OR public.is_super_admin()
  );

-- Refresh PostgREST schema cache so new columns & tables are immediately queryable
NOTIFY pgrst, 'reload schema';
