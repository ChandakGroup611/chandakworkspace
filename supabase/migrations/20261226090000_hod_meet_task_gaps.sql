-- Leadership Action Meeting (HOD_MEET): task features Zoho had that were still missing.
-- Tags, completion %, follow-up tick box on tasks; editable updates with an optional file;
-- personal reminders on a task. Additive only; nothing existing is changed or removed.

ALTER TABLE public.hod_tasks ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.hod_tasks ADD COLUMN IF NOT EXISTS completion_pct INT CHECK (completion_pct BETWEEN 0 AND 100);
ALTER TABLE public.hod_tasks ADD COLUMN IF NOT EXISTS follow_up BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_hod_tasks_tags ON public.hod_tasks USING GIN (tags);

ALTER TABLE public.hod_task_comments ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
ALTER TABLE public.hod_task_comments ADD COLUMN IF NOT EXISTS file_id UUID REFERENCES public.hod_files(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.hod_task_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.hod_tasks(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.user_master(id) ON DELETE CASCADE,
  remind_on DATE NOT NULL,
  note TEXT CHECK (note IS NULL OR length(note) <= 300),
  sent_at TIMESTAMPTZ,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hod_task_reminders_due ON public.hod_task_reminders(remind_on) WHERE NOT is_deleted AND sent_at IS NULL;
ALTER TABLE public.hod_task_reminders ENABLE ROW LEVEL SECURITY;

-- Zoho's "Associated team" on a task.
ALTER TABLE public.hod_tasks ADD COLUMN IF NOT EXISTS team_id UUID REFERENCES public.hod_teams(id) ON DELETE SET NULL;
