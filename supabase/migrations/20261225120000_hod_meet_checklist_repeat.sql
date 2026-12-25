-- HOD Meet: checklists inside tasks and repeating tasks.

CREATE TABLE IF NOT EXISTS public.hod_task_checklist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.hod_tasks(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 300),
  is_done BOOLEAN NOT NULL DEFAULT false,
  done_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  done_at TIMESTAMPTZ,
  sort_order INT NOT NULL DEFAULT 0,
  created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hod_checklist_task ON public.hod_task_checklist(task_id, sort_order);
ALTER TABLE public.hod_task_checklist ENABLE ROW LEVEL SECURITY;

-- Repeat: when a repeating task is closed, the next one is added with the dates moved on.
ALTER TABLE public.hod_tasks
  ADD COLUMN IF NOT EXISTS repeat_every TEXT CHECK (repeat_every IN ('Weekly', 'Fortnightly', 'Monthly', 'Quarterly', 'Yearly')),
  ADD COLUMN IF NOT EXISTS repeat_until DATE,
  ADD COLUMN IF NOT EXISTS repeated_from UUID REFERENCES public.hod_tasks(id) ON DELETE SET NULL;
