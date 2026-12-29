-- Liaison Tracker, step 4: activity entry
-- Approved by project owner on 2026-12-29.
--   1. Activity categories master, with the seven values used until now. Leave is protected, because
--      the "On leave" tick boxes save it.
--   2. Authority person and internal departments on each activity.
--   3. Everyone who can open Liaison may log an activity.
-- Safe to run more than once. Nothing is deleted.

BEGIN;

-- 1. Activity categories master
CREATE TABLE IF NOT EXISTS public.liaison_activity_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The name is saved inside "[1st Half · Name]" on the activity, so these signs would break it.
  name TEXT NOT NULL CHECK (length(btrim(name)) > 0 AND name !~ '[][|]'),
  sort_order INT NOT NULL DEFAULT 1,
  is_protected BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS liaison_activity_categories_name_uq
  ON public.liaison_activity_categories (lower(name)) WHERE is_deleted = false;

-- Only into an empty table, so a second run never brings back a renamed or archived category.
INSERT INTO public.liaison_activity_categories (name, sort_order, is_protected)
SELECT v.name, v.sort_order, v.is_protected
FROM (VALUES
  ('Authority visit', 1, false),
  ('Phone follow-up', 2, false),
  ('Email / letter', 3, false),
  ('Internal meeting', 4, false),
  ('Document submission', 5, false),
  ('Leave', 6, true),
  ('Other', 7, false)
) AS v(name, sort_order, is_protected)
WHERE NOT EXISTS (SELECT 1 FROM public.liaison_activity_categories);

-- All queries run through the service role in checked server actions, like the other Liaison masters.
ALTER TABLE public.liaison_activity_categories ENABLE ROW LEVEL SECURITY;

-- 2. Authority person and internal departments
ALTER TABLE public.liaison_daily_work_logs
  ADD COLUMN IF NOT EXISTS authority_contact_id UUID REFERENCES public.liaison_authority_contacts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS internal_department_ids UUID[] NOT NULL DEFAULT '{}';
COMMENT ON COLUMN public.liaison_daily_work_logs.authority_contact_id IS 'Officer met or contacted, from the Authority contacts master.';
COMMENT ON COLUMN public.liaison_daily_work_logs.internal_department_ids IS 'Internal departments involved, from public.departments.';

-- 3. Every role that can open Liaison may log an activity
UPDATE public.module_roles
SET permissions = array_append(permissions, 'LIAISON_DAILY_TRACKER_CREATE')
WHERE module_code = 'LIAISON'
  AND 'LIAISON_VIEW' = ANY(permissions)
  AND NOT ('LIAISON_DAILY_TRACKER_CREATE' = ANY(permissions));

COMMIT;

NOTIFY pgrst, 'reload schema';
