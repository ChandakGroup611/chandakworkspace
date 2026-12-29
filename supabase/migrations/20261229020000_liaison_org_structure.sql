-- Liaison Tracker: Org structure page.
-- 1. A short description for each person (up to 70 characters).
-- 2. A history of every manager change: who, when, old manager, new manager, and where it was made.
-- 3. A person can never report to themselves or to anyone in their own team, wherever the change is made.
-- 4. Signed-in people other than the Super Admin cannot change a manager through the database either.
-- 5. "View Org structure" is given to every Liaison role that opens the module.
-- Only adds: no existing person, manager or role is changed or removed. Safe to run more than once.
-- Run this just BEFORE the release that uses it.

-- 1. Short description
ALTER TABLE public.user_master ADD COLUMN IF NOT EXISTS short_description TEXT;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_master_short_description_len' AND conrelid = 'public.user_master'::regclass) THEN
    ALTER TABLE public.user_master
      ADD CONSTRAINT user_master_short_description_len CHECK (short_description IS NULL OR char_length(short_description) <= 70);
  END IF;
END $$;

-- 2. Manager history. Ids are kept without foreign keys so a row is never lost with a person.
CREATE TABLE IF NOT EXISTS public.user_manager_history (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL,
  old_manager_id UUID,
  new_manager_id UUID,
  changed_by UUID,
  source TEXT NOT NULL DEFAULT 'other',
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_manager_history_user_idx ON public.user_manager_history (user_id, id DESC);

ALTER TABLE public.user_manager_history ENABLE ROW LEVEL SECURITY;
-- The app can read it and nothing else. Rows are written only by the trigger below.
REVOKE ALL ON public.user_manager_history FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.user_manager_history TO service_role;

COMMENT ON TABLE public.user_manager_history IS 'Every change of user_master.manager_id. Written by a trigger; never edited or deleted.';

-- 3 and 4. The check before a manager is saved
CREATE OR REPLACE FUNCTION public.fn_user_manager_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.manager_id IS NOT DISTINCT FROM OLD.manager_id THEN RETURN NEW; END IF;
  ELSIF NEW.manager_id IS NULL
     -- "Insert or update" of a person who is already there with the same manager
     OR EXISTS (SELECT 1 FROM public.user_master WHERE id = NEW.id AND manager_id = NEW.manager_id) THEN
    RETURN NEW;
  END IF;

  -- auth.uid() is empty for the app's own server and for the SQL editor
  IF auth.uid() IS NOT NULL AND NOT COALESCE(public.is_super_admin(), false) THEN
    RAISE EXCEPTION 'Only the Super Admin can change a manager.' USING ERRCODE = 'MGR02';
  END IF;

  IF NEW.manager_id IS NULL THEN RETURN NEW; END IF;

  -- One change at a time, so two changes made together cannot form a loop
  PERFORM pg_advisory_xact_lock(hashtext('user_master.manager_id'));

  IF NEW.manager_id = NEW.id OR EXISTS (
    WITH RECURSIVE above(id, path) AS (
      SELECT NEW.manager_id, ARRAY[NEW.manager_id]
      UNION ALL
      SELECT u.manager_id, a.path || u.manager_id
      FROM above a
      JOIN public.user_master u ON u.id = a.id
      WHERE u.manager_id IS NOT NULL AND NOT u.manager_id = ANY (a.path)
    )
    SELECT 1 FROM above WHERE id = NEW.id
  ) THEN
    RAISE EXCEPTION 'A person cannot report to themselves or to anyone in their own team.' USING ERRCODE = 'MGR01';
  END IF;

  RETURN NEW;
END $$;

-- The history row after it is saved
CREATE OR REPLACE FUNCTION public.fn_user_manager_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old UUID := CASE WHEN TG_OP = 'UPDATE' THEN OLD.manager_id ELSE NULL END;
BEGIN
  IF NEW.manager_id IS DISTINCT FROM v_old THEN
    INSERT INTO public.user_manager_history (user_id, old_manager_id, new_manager_id, changed_by, source)
    VALUES (
      NEW.id, v_old, NEW.manager_id,
      COALESCE(NULLIF(current_setting('app.manager_actor', true), '')::uuid, auth.uid()),
      COALESCE(NULLIF(current_setting('app.manager_source', true), ''), 'other')
    );
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_user_manager_guard ON public.user_master;
CREATE TRIGGER trg_user_manager_guard
  BEFORE INSERT OR UPDATE OF manager_id ON public.user_master
  FOR EACH ROW EXECUTE FUNCTION public.fn_user_manager_guard();

DROP TRIGGER IF EXISTS trg_user_manager_log ON public.user_master;
CREATE TRIGGER trg_user_manager_log
  AFTER INSERT OR UPDATE OF manager_id ON public.user_master
  FOR EACH ROW EXECUTE FUNCTION public.fn_user_manager_log();

-- The one way the app changes a manager: notes who did it and where, and refuses to overwrite a
-- change made since the screen was opened. Returns true when something changed.
CREATE OR REPLACE FUNCTION public.set_user_manager(
  p_user UUID,
  p_manager UUID,
  p_actor UUID,
  p_source TEXT,
  p_check_expected BOOLEAN DEFAULT false,
  p_expected UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_current UUID;
BEGIN
  SELECT manager_id INTO v_current FROM public.user_master WHERE id = p_user AND is_deleted = false FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This person was not found.' USING ERRCODE = 'MGR04';
  END IF;
  IF p_check_expected AND v_current IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'This person''s manager was changed by someone else.' USING ERRCODE = 'MGR03';
  END IF;
  IF v_current IS NOT DISTINCT FROM p_manager THEN RETURN false; END IF;

  PERFORM set_config('app.manager_actor', COALESCE(p_actor::text, ''), true);
  PERFORM set_config('app.manager_source', COALESCE(p_source, ''), true);
  UPDATE public.user_master SET manager_id = p_manager, updated_at = now() WHERE id = p_user;
  PERFORM set_config('app.manager_actor', '', true);
  PERFORM set_config('app.manager_source', '', true);
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.set_user_manager(UUID, UUID, UUID, TEXT, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_user_manager(UUID, UUID, UUID, TEXT, BOOLEAN, UUID) TO service_role;
REVOKE ALL ON FUNCTION public.fn_user_manager_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_user_manager_log() FROM PUBLIC, anon, authenticated;

-- 5. Page permission for every Liaison role that opens the module today
DO $$
BEGIN
  UPDATE public.module_roles
  SET permissions = array_append(permissions, 'LIAISON_ORG_VIEW')
  WHERE module_code = 'LIAISON'
    AND 'LIAISON_VIEW' = ANY (permissions)
    AND NOT ('LIAISON_ORG_VIEW' = ANY (permissions));

  -- Makes signed-in users pick up the change
  UPDATE public.module_roles
  SET policy_version = COALESCE(policy_version, 1) + 1
  WHERE module_code = 'LIAISON';
END $$;

NOTIFY pgrst, 'reload schema';

-- Check 1: every Liaison role, and whether it opens the page
SELECT role_code, 'LIAISON_ORG_VIEW' = ANY (permissions) AS opens_org_structure
FROM public.module_roles
WHERE module_code = 'LIAISON'
ORDER BY role_code;

-- Check 2: people already in a reporting loop today. This should return no rows.
-- If it returns people, choose a new manager for one person in each loop.
WITH RECURSIVE walk(start_id, id, path) AS (
  SELECT id, manager_id, ARRAY[id] FROM public.user_master WHERE manager_id IS NOT NULL
  UNION ALL
  SELECT w.start_id, u.manager_id, w.path || u.id
  FROM walk w JOIN public.user_master u ON u.id = w.id
  WHERE u.manager_id IS NOT NULL AND NOT u.id = ANY (w.path)
)
SELECT DISTINCT u.full_name AS person_in_a_loop
FROM walk w JOIN public.user_master u ON u.id = w.start_id
WHERE w.id = w.start_id;
