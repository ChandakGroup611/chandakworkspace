-- Chandak HOD Meet, phase 2: task followers, project feed, archived projects.
-- New objects only; nothing existing is changed or removed.

-- Followers: people who get alerts on a task without owning or helping on it (Zoho "followers").
CREATE TABLE IF NOT EXISTS public.hod_task_followers (
  task_id UUID NOT NULL REFERENCES public.hod_tasks(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.user_master(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_hod_task_followers_user ON public.hod_task_followers(user_id);
ALTER TABLE public.hod_task_followers ENABLE ROW LEVEL SECURITY;

-- Project feed: status updates posted on a project (Zoho "Feed" tab).
CREATE TABLE IF NOT EXISTS public.hod_project_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.hod_projects(id) ON DELETE CASCADE,
  author_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  author_name TEXT,
  body TEXT NOT NULL,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hod_project_updates_project ON public.hod_project_updates(project_id, created_at DESC);
ALTER TABLE public.hod_project_updates ENABLE ROW LEVEL SECURITY;

-- Archive: hides a finished project from the default lists (Zoho "archive" sets it Completed).
ALTER TABLE public.hod_projects ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.hod_projects ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

-- Milestones: a short description, as in Zoho.
ALTER TABLE public.hod_milestones ADD COLUMN IF NOT EXISTS description TEXT;
