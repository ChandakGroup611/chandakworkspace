-- Drive Liaison Tracker milestone & stage statuses directly from liaison_task_statuses master.
-- Approved by owner on 2026-12-28.

-- 1. Drop rigid inline CHECK constraints on liaison_cases.status and liaison_case_stages.status
--    so any active status defined in liaison_task_statuses can be used.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname, t.relname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname IN ('liaison_cases', 'liaison_case_stages')
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%status%'
      AND pg_get_constraintdef(c.oid) NOT ILIKE '%approval_status%'
      AND pg_get_constraintdef(c.oid) NOT ILIKE '%plan_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', r.relname, r.conname);
  END LOOP;
END $$;

-- 2. Move is_default off archived 'Open' row and onto active 'Not Started' row.
UPDATE public.liaison_task_statuses
SET is_default = false
WHERE is_deleted = true AND is_default = true;

UPDATE public.liaison_task_statuses
SET is_default = true
WHERE id = 'f4e87bb1-df64-4e51-8ca4-7f2bd5d052ab'
  AND is_deleted = false;

-- 3. Align column defaults with active Master default status.
ALTER TABLE public.liaison_cases
  ALTER COLUMN status SET DEFAULT 'Not Started';

ALTER TABLE public.liaison_case_stages
  ALTER COLUMN status SET DEFAULT 'Not Started';

-- 4. Migrate existing records off archived 'Open' and unify 'Not started' casing.
UPDATE public.liaison_cases
SET status = 'Not Started'
WHERE status = 'Open';

UPDATE public.liaison_case_stages
SET status = 'Not Started'
WHERE status = 'Not started';
