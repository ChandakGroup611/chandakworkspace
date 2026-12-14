-- Phase 2: Extend Due Date / End Date tracking on Requirements
ALTER TABLE public.requirements
  ADD COLUMN IF NOT EXISTS original_start_date DATE,
  ADD COLUMN IF NOT EXISTS original_end_date DATE,
  ADD COLUMN IF NOT EXISTS extended_start_date DATE,
  ADD COLUMN IF NOT EXISTS extended_end_date DATE,
  ADD COLUMN IF NOT EXISTS extended_days INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS extension_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_extended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_extended_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_requirements_date_extended
  ON public.requirements (extended_end_date)
  WHERE extension_count > 0;
