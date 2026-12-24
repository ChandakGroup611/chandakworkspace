-- ============================================================================
-- Migration: Recurring Tasks & Sub-tasks (task_recurrence_rules)
-- Supports Daily, Weekly, Monthly, Yearly recurrence with inclusive end_date,
-- duplicate-occurrence protection, and Stop Recurrence support.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.task_recurrence_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  parent_task_id UUID NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  source_task_id UUID NULL REFERENCES public.tasks(id) ON DELETE SET NULL,
  sprint_id UUID NULL,
  template_id UUID NULL,
  subject TEXT NOT NULL,
  description TEXT,
  priority_id UUID REFERENCES public.priority_master(id),
  department_id UUID REFERENCES public.departments(id),
  status_id UUID REFERENCES public.status_master(id),
  assigned_to UUID REFERENCES auth.users(id),
  created_by UUID NOT NULL REFERENCES auth.users(id),
  estimated_hours NUMERIC(6,2),
  due_offset_days INTEGER NOT NULL DEFAULT 0 CHECK (due_offset_days >= 0),
  participants JSONB NOT NULL DEFAULT '[]'::jsonb,
  checklist_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  frequency TEXT NOT NULL CHECK (frequency IN ('DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  anchor_day INTEGER NOT NULL CHECK (anchor_day BETWEEN 1 AND 31),
  anchor_month INTEGER NOT NULL CHECK (anchor_month BETWEEN 1 AND 12),
  next_run_date DATE NULL,
  last_generated_date DATE NULL,
  occurrences_created INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  stopped_at TIMESTAMPTZ NULL,
  stopped_by UUID NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT task_recurrence_dates_valid CHECK (end_date >= start_date)
);

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS recurrence_rule_id UUID REFERENCES public.task_recurrence_rules(id) ON DELETE SET NULL;

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS recurrence_occurrence_date DATE NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_recurrence_unique_occurrence
  ON public.tasks (recurrence_rule_id, recurrence_occurrence_date)
  WHERE recurrence_rule_id IS NOT NULL AND is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_task_recurrence_due
  ON public.task_recurrence_rules (next_run_date)
  WHERE is_active = true AND is_deleted = false AND next_run_date IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_task_recurrence_workspace
  ON public.task_recurrence_rules (workspace_id)
  WHERE is_deleted = false;

ALTER TABLE public.task_recurrence_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "task_recurrence_rules_select_authenticated" ON public.task_recurrence_rules;
CREATE POLICY "task_recurrence_rules_select_authenticated"
  ON public.task_recurrence_rules
  FOR SELECT
  TO authenticated
  USING (
    created_by = auth.uid()
    OR assigned_to = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.workspace_members wm
      WHERE wm.workspace_id = task_recurrence_rules.workspace_id
        AND wm.user_id = auth.uid()
        AND wm.is_deleted = false
    )
  );
