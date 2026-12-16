-- ============================================================================
-- Migration: 20261216120000_liaison_daily_tracker_masters_workflows.sql
-- Description: Liaison Tracker Daily Work Tracker, Global Status & Priority
--              Masters, Sub-tasks, Configurable Approval Workflows,
--              Approval-Gated Due Date Extensions, and RBAC permission grants.
-- Strictly scoped inside LIAISON (zero coupling to TASK_WORKFLOW tables).
-- Idempotent: safe to run multiple times.
-- ============================================================================

-- 1. Global Liaison Status Master
CREATE TABLE IF NOT EXISTS public.liaison_task_statuses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(btrim(name)) > 0),
  category TEXT NOT NULL DEFAULT 'Open' CHECK (category IN ('Open', 'In progress', 'Waiting', 'On hold', 'Done', 'Dropped')),
  color TEXT NOT NULL DEFAULT 'slate' CHECK (color IN ('slate', 'sky', 'amber', 'indigo', 'rose', 'emerald')),
  sort_order INT NOT NULL DEFAULT 1,
  is_default BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS liaison_task_statuses_code_uq
  ON public.liaison_task_statuses (upper(code)) WHERE is_deleted = false;
CREATE UNIQUE INDEX IF NOT EXISTS liaison_task_statuses_name_uq
  ON public.liaison_task_statuses (lower(name)) WHERE is_deleted = false;

INSERT INTO public.liaison_task_statuses (code, name, category, color, sort_order, is_default, is_active)
VALUES
  ('OPEN', 'Open', 'Open', 'slate', 1, true, true),
  ('IN_PROGRESS', 'In progress', 'In progress', 'sky', 2, false, true),
  ('WAITING_AUTH', 'Waiting on authority', 'Waiting', 'amber', 3, false, true),
  ('ON_HOLD', 'On hold', 'On hold', 'indigo', 4, false, true),
  ('DONE', 'Done', 'Done', 'emerald', 5, false, true)
ON CONFLICT DO NOTHING;

-- 2. Global Liaison Priority Master
CREATE TABLE IF NOT EXISTS public.liaison_task_priorities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(btrim(name)) > 0),
  color TEXT NOT NULL DEFAULT 'amber' CHECK (color IN ('slate', 'sky', 'amber', 'indigo', 'rose', 'emerald')),
  default_sla_days INT NOT NULL DEFAULT 5 CHECK (default_sla_days >= 1 AND default_sla_days <= 365),
  sort_order INT NOT NULL DEFAULT 1,
  is_default BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS liaison_task_priorities_code_uq
  ON public.liaison_task_priorities (upper(code)) WHERE is_deleted = false;
CREATE UNIQUE INDEX IF NOT EXISTS liaison_task_priorities_name_uq
  ON public.liaison_task_priorities (lower(name)) WHERE is_deleted = false;

INSERT INTO public.liaison_task_priorities (code, name, color, default_sla_days, sort_order, is_default, is_active)
VALUES
  ('HIGH', 'High', 'rose', 2, 1, false, true),
  ('MEDIUM', 'Medium', 'amber', 5, 2, true, true),
  ('LOW', 'Low', 'slate', 10, 3, false, true)
ON CONFLICT DO NOTHING;

-- 3. Extend liaison_tasks with Sub-task parent_task_id + Status/Priority Master FKs
--    and relax rigid inline status/priority CHECKs so custom Master entries work seamlessly.
DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.liaison_tasks'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%priority IN%'
        OR pg_get_constraintdef(oid) ILIKE '%status IN%'
        OR pg_get_constraintdef(oid) ILIKE '%priority = ANY%'
        OR pg_get_constraintdef(oid) ILIKE '%status = ANY%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.liaison_tasks DROP CONSTRAINT IF EXISTS %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.liaison_tasks
  DROP CONSTRAINT IF EXISTS liaison_tasks_priority_check,
  DROP CONSTRAINT IF EXISTS liaison_tasks_status_check;

ALTER TABLE public.liaison_tasks
  ADD COLUMN IF NOT EXISTS parent_task_id UUID REFERENCES public.liaison_tasks(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS status_id UUID REFERENCES public.liaison_task_statuses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS priority_id UUID REFERENCES public.liaison_task_priorities(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS liaison_tasks_parent_idx
  ON public.liaison_tasks (parent_task_id) WHERE is_deleted = false AND parent_task_id IS NOT NULL;

UPDATE public.liaison_tasks t
SET status_id = s.id
FROM public.liaison_task_statuses s
WHERE t.status_id IS NULL AND lower(t.status) = lower(s.name) AND s.is_deleted = false;

UPDATE public.liaison_tasks t
SET priority_id = p.id
FROM public.liaison_task_priorities p
WHERE t.priority_id IS NULL AND lower(t.priority) = lower(p.name) AND p.is_deleted = false;

-- 4. Approval Workflows & Multi-Step Approval Requests
CREATE TABLE IF NOT EXISTS public.liaison_approval_workflows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(btrim(name)) > 0),
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('DUE_DATE_EXTENSION', 'TASK_COMPLETION', 'DAILY_SIGNOFF')),
  project_id UUID REFERENCES public.liaison_projects(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS liaison_approval_workflows_trig_idx
  ON public.liaison_approval_workflows (trigger_type, project_id) WHERE is_deleted = false AND is_active = true;

CREATE TABLE IF NOT EXISTS public.liaison_approval_workflow_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id UUID NOT NULL REFERENCES public.liaison_approval_workflows(id) ON DELETE CASCADE,
  seq INT NOT NULL CHECK (seq >= 1),
  approver_type TEXT NOT NULL CHECK (approver_type IN ('LIAISON_MANAGER', 'PROJECT_HEAD', 'LIAISON_MANAGEMENT', 'SPECIFIC_USER')),
  specific_user_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  step_label TEXT NOT NULL,
  UNIQUE (workflow_id, seq)
);

-- Seed 3 baseline workflows if none exist yet
DO $$
DECLARE
  wf_ext UUID;
  wf_task UUID;
  wf_daily UUID;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.liaison_approval_workflows WHERE is_deleted = false) THEN
    INSERT INTO public.liaison_approval_workflows (name, trigger_type, project_id)
    VALUES ('Due date extension governance', 'DUE_DATE_EXTENSION', NULL)
    RETURNING id INTO wf_ext;
    INSERT INTO public.liaison_approval_workflow_steps (workflow_id, seq, approver_type, step_label)
    VALUES
      (wf_ext, 1, 'LIAISON_MANAGER', 'L1 · Liaison manager'),
      (wf_ext, 2, 'PROJECT_HEAD', 'L2 · Project head');

    INSERT INTO public.liaison_approval_workflows (name, trigger_type, project_id)
    VALUES ('Task completion sign-off', 'TASK_COMPLETION', NULL)
    RETURNING id INTO wf_task;
    INSERT INTO public.liaison_approval_workflow_steps (workflow_id, seq, approver_type, step_label)
    VALUES
      (wf_task, 1, 'LIAISON_MANAGER', 'L1 · Liaison manager'),
      (wf_task, 2, 'PROJECT_HEAD', 'L2 · Project head');

    INSERT INTO public.liaison_approval_workflows (name, trigger_type, project_id)
    VALUES ('Daily work sheet approval', 'DAILY_SIGNOFF', NULL)
    RETURNING id INTO wf_daily;
    INSERT INTO public.liaison_approval_workflow_steps (workflow_id, seq, approver_type, step_label)
    VALUES
      (wf_daily, 1, 'LIAISON_MANAGER', 'L1 · Liaison manager');
  END IF;
END $$;

CREATE SEQUENCE IF NOT EXISTS public.liaison_approval_req_no_seq;
CREATE TABLE IF NOT EXISTS public.liaison_approval_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_no TEXT NOT NULL UNIQUE DEFAULT ('APR-' || lpad(nextval('public.liaison_approval_req_no_seq')::text, 4, '0')),
  request_type TEXT NOT NULL CHECK (request_type IN ('DUE_DATE_EXTENSION', 'TASK_COMPLETION', 'DAILY_SIGNOFF')),
  workflow_id UUID REFERENCES public.liaison_approval_workflows(id) ON DELETE SET NULL,
  project_id UUID REFERENCES public.liaison_projects(id) ON DELETE SET NULL,
  task_id UUID REFERENCES public.liaison_tasks(id) ON DELETE SET NULL,
  daily_log_date DATE,
  requester_id UUID NOT NULL REFERENCES public.user_master(id),
  title TEXT NOT NULL,
  reason TEXT,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  current_step_seq INT NOT NULL DEFAULT 1,
  total_steps INT NOT NULL DEFAULT 1,
  current_approver_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected', 'Cancelled')),
  decision_note TEXT,
  decided_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS liaison_approval_requests_status_idx
  ON public.liaison_approval_requests (status, request_type, project_id);

CREATE TABLE IF NOT EXISTS public.liaison_approval_step_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES public.liaison_approval_requests(id) ON DELETE CASCADE,
  step_seq INT NOT NULL,
  step_label TEXT NOT NULL,
  approver_type TEXT NOT NULL,
  approver_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  decision TEXT NOT NULL DEFAULT 'Pending' CHECK (decision IN ('Pending', 'Approved', 'Rejected', 'Waiting')),
  note TEXT,
  decided_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  UNIQUE (request_id, step_seq)
);

-- 5. Daily Work Tracker Logs (connected to liaison_tasks and optionally liaison_cases / stages)
CREATE SEQUENCE IF NOT EXISTS public.liaison_daily_log_no_seq;
CREATE TABLE IF NOT EXISTS public.liaison_daily_work_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  log_no BIGINT NOT NULL UNIQUE DEFAULT nextval('public.liaison_daily_log_no_seq'),
  log_date DATE NOT NULL,
  user_id UUID NOT NULL REFERENCES public.user_master(id),
  project_id UUID NOT NULL REFERENCES public.liaison_projects(id),
  sub_project_id UUID REFERENCES public.liaison_sub_projects(id) ON DELETE SET NULL,
  task_id UUID REFERENCES public.liaison_tasks(id) ON DELETE SET NULL,
  case_id UUID REFERENCES public.liaison_cases(id) ON DELETE SET NULL,
  stage_id UUID REFERENCES public.liaison_case_stages(id) ON DELETE SET NULL,
  activity_title TEXT NOT NULL CHECK (length(btrim(activity_title)) > 0),
  activity_type TEXT NOT NULL DEFAULT 'Other',
  status TEXT NOT NULL DEFAULT 'Open',
  status_id UUID REFERENCES public.liaison_task_statuses(id) ON DELETE SET NULL,
  priority TEXT NOT NULL DEFAULT 'Medium',
  priority_id UUID REFERENCES public.liaison_task_priorities(id) ON DELETE SET NULL,
  start_date DATE NOT NULL,
  due_date DATE NOT NULL,
  original_start_date DATE,
  original_end_date DATE,
  extended_start_date DATE,
  extended_end_date DATE,
  extended_days INT NOT NULL DEFAULT 0,
  extension_count INT NOT NULL DEFAULT 0,
  approval_status TEXT NOT NULL DEFAULT 'Draft' CHECK (approval_status IN ('Draft', 'Pending', 'Approved', 'Rejected')),
  approval_request_id UUID REFERENCES public.liaison_approval_requests(id) ON DELETE SET NULL,
  notes TEXT,
  completed_at TIMESTAMPTZ,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT liaison_daily_work_logs_dates_ck CHECK (due_date >= start_date)
);
CREATE INDEX IF NOT EXISTS liaison_daily_work_logs_date_idx
  ON public.liaison_daily_work_logs (log_date, project_id, user_id) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS liaison_daily_work_logs_task_idx
  ON public.liaison_daily_work_logs (task_id) WHERE is_deleted = false AND task_id IS NOT NULL;

-- 6. RLS enabled with no client policies (all queries run via service role in verified server actions)
ALTER TABLE public.liaison_task_statuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.liaison_task_priorities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.liaison_approval_workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.liaison_approval_workflow_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.liaison_approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.liaison_approval_step_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.liaison_daily_work_logs ENABLE ROW LEVEL SECURITY;

-- 7. Backfill new LIAISON RBAC permissions cleanly into existing roles
DO $$
DECLARE
  pairs text[][] := ARRAY[
    ARRAY['LIAISON_VIEW', 'LIAISON_DAILY_TRACKER_VIEW'],
    ARRAY['LIAISON_TASK_CREATE', 'LIAISON_DAILY_TRACKER_CREATE'],
    ARRAY['LIAISON_TASK_APPROVE', 'LIAISON_DAILY_TRACKER_APPROVE'],
    ARRAY['LIAISON_APPROVE', 'LIAISON_DAILY_TRACKER_APPROVE'],
    ARRAY['LIAISON_APPROVE', 'LIAISON_EXTENSION_APPROVE'],
    ARRAY['LIAISON_TASK_APPROVE', 'LIAISON_EXTENSION_APPROVE'],
    ARRAY['LIAISON_EXPORT', 'LIAISON_PERFORMANCE_VIEW'],
    ARRAY['LIAISON_APPROVE', 'LIAISON_PERFORMANCE_VIEW']
  ];
  i int;
BEGIN
  FOR i IN 1 .. array_length(pairs, 1) LOOP
    UPDATE public.module_roles
    SET permissions = array_append(permissions, pairs[i][2])
    WHERE module_code = 'LIAISON'
      AND pairs[i][1] = ANY(permissions)
      AND NOT (pairs[i][2] = ANY(permissions));
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
