-- Phase 4: Extend Due Date / Target Date / Plan End tracking across Liaison Tracker
ALTER TABLE public.liaison_tasks
  ADD COLUMN IF NOT EXISTS original_start_date DATE,
  ADD COLUMN IF NOT EXISTS original_end_date DATE,
  ADD COLUMN IF NOT EXISTS extended_start_date DATE,
  ADD COLUMN IF NOT EXISTS extended_end_date DATE,
  ADD COLUMN IF NOT EXISTS extended_days INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS extension_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_extended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_extended_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL;

ALTER TABLE public.liaison_cases
  ADD COLUMN IF NOT EXISTS original_start_date DATE,
  ADD COLUMN IF NOT EXISTS original_end_date DATE,
  ADD COLUMN IF NOT EXISTS extended_start_date DATE,
  ADD COLUMN IF NOT EXISTS extended_end_date DATE,
  ADD COLUMN IF NOT EXISTS extended_days INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS extension_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_extended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_extended_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL;

ALTER TABLE public.liaison_case_stages
  ADD COLUMN IF NOT EXISTS original_start_date DATE,
  ADD COLUMN IF NOT EXISTS original_end_date DATE,
  ADD COLUMN IF NOT EXISTS extended_start_date DATE,
  ADD COLUMN IF NOT EXISTS extended_end_date DATE,
  ADD COLUMN IF NOT EXISTS extended_days INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS extension_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_extended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_extended_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL;

ALTER TABLE public.liaison_projects
  ADD COLUMN IF NOT EXISTS original_start_date DATE,
  ADD COLUMN IF NOT EXISTS original_end_date DATE,
  ADD COLUMN IF NOT EXISTS extended_start_date DATE,
  ADD COLUMN IF NOT EXISTS extended_end_date DATE,
  ADD COLUMN IF NOT EXISTS extended_days INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS extension_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_extended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_extended_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_liaison_tasks_date_extended
  ON public.liaison_tasks (extended_end_date)
  WHERE extension_count > 0;

CREATE INDEX IF NOT EXISTS idx_liaison_cases_date_extended
  ON public.liaison_cases (extended_end_date)
  WHERE extension_count > 0;

CREATE INDEX IF NOT EXISTS idx_liaison_case_stages_date_extended
  ON public.liaison_case_stages (extended_end_date)
  WHERE extension_count > 0;

CREATE INDEX IF NOT EXISTS idx_liaison_projects_date_extended
  ON public.liaison_projects (extended_end_date)
  WHERE extension_count > 0;
