-- Monthly Drawing Track: atomic schedule batches and idempotent duplicate prevention
-- Production-approved targeted rollout; do not batch-apply unrelated migration history.

CREATE TABLE IF NOT EXISTS public.dmac_drawing_schedule_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_key TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES public.dmac_projects(id) ON DELETE RESTRICT,
  building_id UUID NOT NULL REFERENCES public.dmac_buildings(id) ON DELETE RESTRICT,
  department_id UUID NOT NULL REFERENCES public.dmac_departments(id) ON DELETE RESTRICT,
  created_by UUID,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.dmac_drawing_schedule_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID NOT NULL REFERENCES public.dmac_drawing_schedule_batches(id) ON DELETE CASCADE,
  floor_id UUID NOT NULL REFERENCES public.dmac_floors(id) ON DELETE RESTRICT,
  drawing_id UUID NOT NULL UNIQUE REFERENCES public.dmac_drawings(id) ON DELETE RESTRICT,
  scheduled_submission_date DATE NOT NULL,
  planned_approval_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (batch_id, floor_id)
);

CREATE INDEX IF NOT EXISTS idx_dmac_schedule_items_drawing
  ON public.dmac_drawing_schedule_items (drawing_id);

ALTER TABLE public.dmac_drawing_schedule_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dmac_drawing_schedule_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dmac_drawing_schedule_batches FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.dmac_drawing_schedule_items FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.dmac_drawing_schedule_batches TO service_role;
GRANT ALL ON public.dmac_drawing_schedule_items TO service_role;

CREATE OR REPLACE FUNCTION public.fn_dmac_schedule_recurring_drawings(
  p_actor UUID,
  p_actor_email TEXT,
  p_batch_key TEXT,
  p_project_id UUID,
  p_building_id UUID,
  p_department_id UUID,
  p_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_batch UUID;
  v_floor JSONB;
  v_floor_id UUID;
  v_submission DATE;
  v_approval DATE;
  v_title TEXT;
  v_drawing_id UUID;
  v_items JSONB := '[]'::jsonb;
  v_existing_count INT;
BEGIN
  IF btrim(coalesce(p_batch_key, '')) = '' THEN
    RAISE EXCEPTION 'Schedule batch key is required';
  END IF;
  IF jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Schedule payload must be an object';
  END IF;

  SELECT id INTO v_batch
  FROM dmac_drawing_schedule_batches
  WHERE batch_key = p_batch_key;

  IF v_batch IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'floorCode', f.code,
      'scheduledDate', si.scheduled_submission_date,
      'drawingId', si.drawing_id,
      'drawingNumber', d.drawing_number
    ) ORDER BY si.scheduled_submission_date, f.code), '[]'::jsonb)
    INTO v_items
    FROM dmac_drawing_schedule_items si
    JOIN dmac_drawings d ON d.id = si.drawing_id
    JOIN dmac_floors f ON f.id = si.floor_id
    WHERE si.batch_id = v_batch;

    RETURN jsonb_build_object(
      'createdCount', jsonb_array_length(v_items),
      'items', v_items,
      'idempotent', true
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM dmac_buildings
    WHERE id = p_building_id AND project_id = p_project_id AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Building is not part of this project';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM dmac_departments
    WHERE id = p_department_id
  ) THEN
    RAISE EXCEPTION 'Invalid discipline';
  END IF;

  INSERT INTO dmac_drawing_schedule_batches (
    batch_key, project_id, building_id, department_id, created_by, payload
  ) VALUES (
    p_batch_key, p_project_id, p_building_id, p_department_id, p_actor, p_payload
  )
  RETURNING id INTO v_batch;

  FOR v_floor IN
    SELECT * FROM jsonb_array_elements(coalesce(p_payload->'floors', '[]'::jsonb))
  LOOP
    v_floor_id := nullif(v_floor->>'id', '')::UUID;
    v_submission := nullif(v_floor->>'scheduledSubmission', '')::DATE;
    v_approval := nullif(v_floor->>'plannedApproval', '')::DATE;
    v_title := btrim(coalesce(p_payload->>'title', '')) ||
      CASE WHEN btrim(coalesce(v_floor->>'code', '')) = '' THEN '' ELSE ' (' || btrim(v_floor->>'code') || ')' END;

    IF v_floor_id IS NULL OR v_submission IS NULL THEN
      RAISE EXCEPTION 'Schedule floor id and submission date are required';
    END IF;
    IF v_approval IS NOT NULL AND v_approval < v_submission THEN
      RAISE EXCEPTION 'The planned approval date is before the planned submission date';
    END IF;

    v_drawing_id := fn_dmac_register_drawing(
      p_actor,
      p_actor_email,
      p_project_id,
      p_building_id,
      p_department_id,
      v_title,
      NULL,
      ARRAY[v_floor_id],
      v_floor_id,
      v_submission,
      v_approval,
      p_actor,
      NULL,
      nullif(btrim(coalesce(p_payload->>'consultantName', '')), ''),
      nullif(btrim(coalesce(p_payload->>'subPackage', '')), ''),
      nullif(btrim(coalesce(p_payload->>'referenceNumber', '')), ''),
      v_submission,
      nullif(btrim(coalesce(p_payload->>'drawingType', '')), '')
    );

    INSERT INTO dmac_drawing_schedule_items (
      batch_id, floor_id, drawing_id, scheduled_submission_date, planned_approval_date
    ) VALUES (
      v_batch, v_floor_id, v_drawing_id, v_submission, v_approval
    );

    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'floorCode', coalesce(v_floor->>'code', ''),
      'drawingId', v_drawing_id,
      'drawingNumber', (SELECT drawing_number FROM dmac_drawings WHERE id = v_drawing_id),
      'scheduledDate', v_submission
    ));
  END LOOP;

  SELECT count(*) INTO v_existing_count
  FROM dmac_drawing_schedule_items
  WHERE batch_id = v_batch;

  RETURN jsonb_build_object(
    'createdCount', v_existing_count,
    'items', v_items,
    'idempotent', false
  );
END $$;

REVOKE ALL ON FUNCTION public.fn_dmac_schedule_recurring_drawings(UUID, TEXT, TEXT, UUID, UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dmac_schedule_recurring_drawings(UUID, TEXT, TEXT, UUID, UUID, UUID, JSONB) TO service_role;