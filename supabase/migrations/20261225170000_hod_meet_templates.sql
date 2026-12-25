-- HOD Meet phase 2: project templates (task lists, tasks with day offsets, sub-tasks, checklists, milestones).
CREATE TABLE IF NOT EXISTS public.hod_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  description TEXT,
  body JSONB NOT NULL DEFAULT '{}'::jsonb,
  task_count INT NOT NULL DEFAULT 0,
  created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_by_name TEXT,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hod_templates ENABLE ROW LEVEL SECURITY;
