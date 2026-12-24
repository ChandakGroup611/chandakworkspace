-- Workspace & Sub-Workspace Custom Status Categories & Reusable Templates (approved)
ALTER TABLE public.status_master
  ADD COLUMN IF NOT EXISTS status_category TEXT
    CHECK (status_category IS NULL OR status_category IN ('not_started', 'active', 'done', 'closed'));

-- Backfill status_category on existing TASK status rows without altering closure behavior
UPDATE public.status_master
SET status_category = CASE
  WHEN is_closed = true AND is_terminal = true
       AND UPPER(COALESCE(status_code, status_name, '')) IN ('CLOSED', 'COMPLETE', 'COMPLETED') THEN 'closed'
  WHEN is_closed = true OR is_terminal = true THEN 'done'
  WHEN is_default = true OR UPPER(COALESCE(status_code, status_name, '')) IN ('NEW', 'TO DO', 'TODO', 'OPEN') THEN 'not_started'
  ELSE 'active'
END
WHERE scope_type = 'TASK' AND status_category IS NULL;

-- Reusable Workspace Status Templates table
CREATE TABLE IF NOT EXISTS public.task_status_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  statuses JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_system BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_task_status_templates_name_active
  ON public.task_status_templates (LOWER(name))
  WHERE is_deleted = false;

ALTER TABLE public.task_status_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS policy_task_status_templates_read ON public.task_status_templates;
CREATE POLICY policy_task_status_templates_read
  ON public.task_status_templates FOR SELECT TO authenticated USING (true);

INSERT INTO public.task_status_templates (name, description, is_system, statuses)
VALUES
  (
    'Standard Workspace',
    'Standard Not started, Active, Done, and Closed lifecycle',
    true,
    '[
      {"name":"TO DO","color":"#ef4444","category":"not_started"},
      {"name":"WORK IN PROGRESS","color":"#f97316","category":"active"},
      {"name":"NEED TO CHECK","color":"#eab308","category":"active"},
      {"name":"HOLD","color":"#64748b","category":"active"},
      {"name":"ACTION CANNOT BE DONE","color":"#9333ea","category":"done"},
      {"name":"ACTION NOT REQUIRED","color":"#2563eb","category":"done"},
      {"name":"CLOSED","color":"#16a34a","category":"closed"}
    ]'::jsonb
  ),
  (
    'Audit & ATR Review',
    'Review workflow with Need to Discuss, Action Cannot Be Done, Action Not Required, and Complete',
    true,
    '[
      {"name":"TO DO","color":"#ef4444","category":"not_started"},
      {"name":"IN PROGRESS","color":"#6366f1","category":"active"},
      {"name":"NEED TO CHECK","color":"#eab308","category":"active"},
      {"name":"NEED TO DISCUSS","color":"#f97316","category":"active"},
      {"name":"HOLD","color":"#92400e","category":"active"},
      {"name":"ACTION CANNOT BE DONE","color":"#9333ea","category":"done"},
      {"name":"ACTION NOT REQUIRED","color":"#2563eb","category":"done"},
      {"name":"COMPLETE","color":"#16a34a","category":"closed"}
    ]'::jsonb
  )
ON CONFLICT DO NOTHING;
