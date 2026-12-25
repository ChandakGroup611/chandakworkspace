-- HOD Meet: remaining items from the spec (dependency types and lag, baseline, milestone close rule,
-- progress method, project stage, task weight, custom fields, teams, email digests, scheduled exports, dashboards).

-- 1. Dependency type and lag
ALTER TABLE public.hod_task_dependencies
  ADD COLUMN IF NOT EXISTS dep_type TEXT NOT NULL DEFAULT 'FS' CHECK (dep_type IN ('FS','SS','FF','SF')),
  ADD COLUMN IF NOT EXISTS lag_days INT NOT NULL DEFAULT 0 CHECK (lag_days BETWEEN -365 AND 365);

-- 2. Baseline, 3. milestone close rule, 4. progress method, 10. stage
ALTER TABLE public.hod_projects
  ADD COLUMN IF NOT EXISTS progress_method TEXT NOT NULL DEFAULT 'count' CHECK (progress_method IN ('count','average','weight')),
  ADD COLUMN IF NOT EXISTS milestone_close_rule TEXT NOT NULL DEFAULT 'warn' CHECK (milestone_close_rule IN ('allow','warn','block')),
  ADD COLUMN IF NOT EXISTS stage TEXT,
  ADD COLUMN IF NOT EXISTS baseline_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS baseline_by_name TEXT;

ALTER TABLE public.hod_tasks
  ADD COLUMN IF NOT EXISTS baseline_start DATE,
  ADD COLUMN IF NOT EXISTS baseline_due DATE,
  ADD COLUMN IF NOT EXISTS weight INT NOT NULL DEFAULT 1 CHECK (weight BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS custom JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 10. Custom fields (definitions live in hod_settings) and project stages list
ALTER TABLE public.hod_settings
  ADD COLUMN IF NOT EXISTS custom_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS project_stages JSONB NOT NULL DEFAULT '["Planning","Approvals","Construction","Handover","Closed"]'::jsonb;

-- 10. Teams
CREATE TABLE IF NOT EXISTS public.hod_teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  lead_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  member_ids UUID[] NOT NULL DEFAULT '{}',
  project_ids UUID[] NOT NULL DEFAULT '{}',
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hod_teams ENABLE ROW LEVEL SECURITY;

-- 11. Personal email digests and scheduled exports
CREATE TABLE IF NOT EXISTS public.hod_user_prefs (
  user_id UUID PRIMARY KEY REFERENCES public.user_master(id) ON DELETE CASCADE,
  digest TEXT NOT NULL DEFAULT 'off' CHECK (digest IN ('off','daily','weekly')),
  digest_day INT NOT NULL DEFAULT 1 CHECK (digest_day BETWEEN 0 AND 6),
  digest_items TEXT[] NOT NULL DEFAULT '{overdue,due_soon,no_date}',
  last_digest_on DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hod_user_prefs ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.hod_scheduled_exports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.user_master(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  query TEXT NOT NULL DEFAULT '',
  frequency TEXT NOT NULL DEFAULT 'weekly' CHECK (frequency IN ('daily','weekly','monthly')),
  last_sent_on DATE,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hod_sched_exports_user ON public.hod_scheduled_exports(user_id) WHERE NOT is_deleted;
ALTER TABLE public.hod_scheduled_exports ENABLE ROW LEVEL SECURITY;

-- 12. Custom dashboards
CREATE TABLE IF NOT EXISTS public.hod_dashboards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.user_master(id) ON DELETE CASCADE,
  owner_name TEXT,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  widgets JSONB NOT NULL DEFAULT '[]'::jsonb,
  shared BOOLEAN NOT NULL DEFAULT false,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.hod_dashboards ENABLE ROW LEVEL SECURITY;
