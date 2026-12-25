-- HOD Meet phase 2: task dependencies (a task waits for another task in the same project to finish).
CREATE TABLE IF NOT EXISTS public.hod_task_dependencies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.hod_tasks(id) ON DELETE CASCADE,
  depends_on_id UUID NOT NULL REFERENCES public.hod_tasks(id) ON DELETE CASCADE,
  created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (task_id <> depends_on_id),
  UNIQUE (task_id, depends_on_id)
);
CREATE INDEX IF NOT EXISTS idx_hod_deps_task ON public.hod_task_dependencies(task_id);
CREATE INDEX IF NOT EXISTS idx_hod_deps_on ON public.hod_task_dependencies(depends_on_id);
ALTER TABLE public.hod_task_dependencies ENABLE ROW LEVEL SECURITY;
