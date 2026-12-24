-- Isolate Design Tasks strictly inside Design & Tracking (drawing_coordination_tracker & drawing_task_generations).
-- Prevents Design tasks from ever linking to or inserting rows into Chandak Workspace (public.tasks).

BEGIN;

-- 1. Drop foreign keys coupling Design coordination tables to Chandak Workspace tasks (public.tasks)
ALTER TABLE public.drawing_coordination_tracker
  DROP CONSTRAINT IF EXISTS drawing_coordination_tracker_active_task_id_fkey;

ALTER TABLE public.drawing_task_generations
  DROP CONSTRAINT IF EXISTS drawing_task_generations_task_id_fkey,
  DROP CONSTRAINT IF EXISTS drawing_task_generations_previous_task_id_fkey;

-- 2. Dedicated Design Task sequence codes (DTK-YYYY-YY/MM/XXXX) directly on Design tables
ALTER TABLE public.drawing_coordination_tracker
  ADD COLUMN IF NOT EXISTS task_code TEXT;

ALTER TABLE public.drawing_task_generations
  ADD COLUMN IF NOT EXISTS task_code TEXT;

CREATE INDEX IF NOT EXISTS idx_dct_task_code
  ON public.drawing_coordination_tracker (task_code)
  WHERE is_deleted = false;

-- 3. Trigger functions to auto-assign Design Task code & internal active_task_id on insert
CREATE OR REPLACE FUNCTION public.set_design_task_code()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.task_code IS NULL OR btrim(NEW.task_code) = '' THEN
    NEW.task_code := public.generate_series_code('DTK');
  END IF;
  IF NEW.active_task_id IS NULL THEN
    NEW.active_task_id := NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_set_design_task_code ON public.drawing_coordination_tracker;
CREATE TRIGGER trigger_set_design_task_code
BEFORE INSERT ON public.drawing_coordination_tracker
FOR EACH ROW EXECUTE FUNCTION public.set_design_task_code();

CREATE OR REPLACE FUNCTION public.set_drawing_task_generation_code()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.task_id IS NULL THEN
    NEW.task_id := gen_random_uuid();
  END IF;
  IF NEW.task_code IS NULL OR btrim(NEW.task_code) = '' THEN
    NEW.task_code := public.generate_series_code('DTK');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_set_drawing_task_generation_code ON public.drawing_task_generations;
CREATE TRIGGER trigger_set_drawing_task_generation_code
BEFORE INSERT ON public.drawing_task_generations
FOR EACH ROW EXECUTE FUNCTION public.set_drawing_task_generation_code();

-- 4. Backfill existing Design Trackers & Generations with DTK codes and self-contained active_task_id
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT id FROM public.drawing_coordination_tracker
    WHERE task_code IS NULL OR btrim(task_code) = ''
    ORDER BY created_at ASC, id ASC
  LOOP
    UPDATE public.drawing_coordination_tracker
    SET task_code = public.generate_series_code('DTK')
    WHERE id = rec.id;
  END LOOP;

  UPDATE public.drawing_coordination_tracker
  SET
    active_task_id = id,
    task_sync_status = 'SYNCED',
    task_sync_error = NULL
  WHERE active_task_id IS NULL
     OR active_task_id IN (SELECT id FROM public.tasks WHERE custom_fields ? 'tracker_id');

  UPDATE public.drawing_task_generations g
  SET task_code = t.task_code
  FROM public.drawing_coordination_tracker t
  WHERE g.tracker_id = t.id
    AND g.generation_no = 1
    AND (g.task_code IS NULL OR btrim(g.task_code) = '');

  FOR rec IN
    SELECT id FROM public.drawing_task_generations
    WHERE task_code IS NULL OR btrim(task_code) = ''
    ORDER BY created_at ASC, id ASC
  LOOP
    UPDATE public.drawing_task_generations
    SET task_code = public.generate_series_code('DTK')
    WHERE id = rec.id;
  END LOOP;
END $$;

-- 5. Remove leaked Design-generated task rows from Chandak Workspace (public.tasks & synced children)
WITH leaked AS (
  SELECT id
  FROM public.tasks
  WHERE custom_fields ? 'tracker_id'
)
DELETE FROM public.task_attachments
WHERE task_id IN (SELECT id FROM leaked);

WITH leaked AS (
  SELECT id
  FROM public.tasks
  WHERE custom_fields ? 'tracker_id'
)
DELETE FROM public.task_participants
WHERE task_id IN (SELECT id FROM leaked);

WITH leaked AS (
  SELECT id
  FROM public.tasks
  WHERE custom_fields ? 'tracker_id'
)
DELETE FROM public.task_activity_logs
WHERE task_id IN (SELECT id FROM leaked);

WITH leaked AS (
  SELECT id
  FROM public.tasks
  WHERE custom_fields ? 'tracker_id'
)
DELETE FROM public.task_audit_logs
WHERE task_id IN (SELECT id FROM leaked);

DELETE FROM public.tasks
WHERE custom_fields ? 'tracker_id';

COMMIT;
