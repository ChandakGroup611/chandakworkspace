BEGIN;

ALTER TABLE public.dmac_approval_delegations
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.dmac_projects(id) ON DELETE RESTRICT;

UPDATE public.dmac_approval_delegations
SET is_active = false
WHERE is_active IS TRUE AND project_id IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_dmac_delegation_active_project'
      AND conrelid = 'public.dmac_approval_delegations'::regclass
  ) THEN
    ALTER TABLE public.dmac_approval_delegations
      ADD CONSTRAINT chk_dmac_delegation_active_project
      CHECK (is_active IS NOT TRUE OR project_id IS NOT NULL);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_dmac_delegations_project_active_dates
  ON public.dmac_approval_delegations (project_id, delegator_id, start_date, end_date)
  WHERE is_active IS TRUE;

CREATE OR REPLACE FUNCTION public.fn_dmac_acting_for(p_user uuid, p_project_id uuid)
RETURNS uuid[]
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT array_append(coalesce(array_agg(DISTINCT delegator_id), '{}'), p_user)
  FROM public.dmac_approval_delegations
  WHERE delegate_id = p_user
    AND project_id = p_project_id
    AND is_active IS TRUE
    AND (now() AT TIME ZONE 'Asia/Kolkata')::date BETWEEN start_date AND end_date
$$;

CREATE OR REPLACE FUNCTION public.fn_dmac_is_current_reviewer(p_revision uuid, p_user uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH cur AS (
    SELECT min(step_order) AS stage
    FROM public.dmac_review_steps
    WHERE revision_id = p_revision AND status = 'PENDING'
  ),
  project_scope AS (
    SELECT d.project_id
    FROM public.dmac_drawing_revisions rv
    JOIN public.dmac_drawings d ON d.id = rv.drawing_id
    WHERE rv.id = p_revision
  )
  SELECT EXISTS (
    SELECT 1
    FROM public.dmac_review_steps s
    CROSS JOIN cur
    CROSS JOIN project_scope p
    WHERE s.revision_id = p_revision
      AND s.status = 'PENDING'
      AND s.step_order = cur.stage
      AND s.reviewer_id = ANY (public.fn_dmac_acting_for(p_user, p.project_id))
  )
$$;

CREATE OR REPLACE FUNCTION public.fn_dmac_record_review(
  p_actor uuid,
  p_actor_email text,
  p_revision_id uuid,
  p_code text,
  p_remarks text,
  p_comments jsonb DEFAULT '[]'::jsonb,
  p_allow_own_submission boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $function$
DECLARE
  rv RECORD;
  d RECORD;
  v_status TEXT;
  v_holder TEXT;
  v_next_no INT;
  v_c JSONB;
  v_open INT;
  v_chain_pending INT;
  v_stage INT;
  v_step RECORD;
  v_acting UUID[];
  v_final_code TEXT;
  v_left INT;
  v_step_stage INT;
BEGIN
  IF p_code NOT IN ('A', 'B', 'C', 'D') THEN
    RAISE EXCEPTION 'DMAC: the review code must be A, B, C or D';
  END IF;
  IF p_code <> 'A' AND btrim(coalesce(p_remarks, '')) = '' THEN
    RAISE EXCEPTION 'DMAC: remarks are required for code %', p_code;
  END IF;

  SELECT * INTO rv FROM public.dmac_drawing_revisions WHERE id = p_revision_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'DMAC: revision not found'; END IF;
  SELECT * INTO d FROM public.dmac_drawings WHERE id = rv.drawing_id AND deleted_at IS NULL FOR UPDATE;
  IF rv.is_superseded THEN RAISE EXCEPTION 'DMAC: R% has been superseded; review the current revision', rv.rev_no; END IF;
  IF d.current_status <> 'UNDER_REVIEW' THEN RAISE EXCEPTION 'DMAC: this drawing is not waiting for review'; END IF;
  IF rv.submitted_by = p_actor AND NOT p_allow_own_submission THEN
    RAISE EXCEPTION 'DMAC: you submitted this revision, so someone else has to review it';
  END IF;

  v_chain_pending := public.fn_dmac_open_chain_steps(rv.id);
  IF v_chain_pending > 0 THEN
    SELECT min(step_order) INTO v_stage
    FROM public.dmac_review_steps
    WHERE revision_id = rv.id AND status = 'PENDING';
    v_acting := public.fn_dmac_acting_for(p_actor, d.project_id);
    SELECT * INTO v_step
    FROM public.dmac_review_steps
    WHERE revision_id = rv.id
      AND status = 'PENDING'
      AND step_order = v_stage
      AND reviewer_id = ANY (v_acting)
    ORDER BY (reviewer_id = p_actor) DESC
    LIMIT 1
    FOR UPDATE;
    IF NOT FOUND THEN
      IF NOT p_allow_own_submission THEN
        RAISE EXCEPTION 'DMAC: this drawing is at review stage %, and you are not a reviewer for that stage', v_stage;
      END IF;
      SELECT * INTO v_step
      FROM public.dmac_review_steps
      WHERE revision_id = rv.id AND status = 'PENDING' AND step_order = v_stage
      ORDER BY id
      LIMIT 1
      FOR UPDATE;
    END IF;
  END IF;

  SELECT coalesce(max(comment_number), 0)
  INTO v_next_no
  FROM public.dmac_drawing_comments
  WHERE revision_id = rv.id;
  FOR v_c IN SELECT * FROM jsonb_array_elements(coalesce(p_comments, '[]')) LOOP
    CONTINUE WHEN btrim(coalesce(v_c->>'text', '')) = '';
    v_next_no := v_next_no + 1;
    INSERT INTO public.dmac_drawing_comments (
      revision_id, comment_number, category, severity, comment_text,
      markup_geometry, status, created_by, author_email, author_role
    )
    VALUES (
      rv.id, v_next_no, upper(coalesce(nullif(v_c->>'category', ''), 'DESIGN')),
      upper(coalesce(nullif(v_c->>'severity', ''), 'MEDIUM')), btrim(v_c->>'text'),
      v_c->'markupGeometry', 'OPEN', p_actor, p_actor_email, 'ENGINEERING'
    );
  END LOOP;

  SELECT count(*) INTO v_open
  FROM public.dmac_drawing_comments
  WHERE revision_id = rv.id AND status = 'OPEN';
  IF p_code = 'A' AND v_open > 0 THEN
    RAISE EXCEPTION 'DMAC: code A means no open comments. Use code B (approved with comments) or resolve the % open comment(s)', v_open;
  END IF;
  IF p_code IN ('C', 'D') AND v_open = 0 THEN
    RAISE EXCEPTION 'DMAC: add at least one comment so the designer knows what to change';
  END IF;

  IF v_chain_pending > 0 THEN
    v_step_stage := v_step.step_order;
    UPDATE public.dmac_review_steps
    SET status = 'DECIDED',
        decision_code = p_code,
        remarks = nullif(btrim(coalesce(p_remarks, '')), ''),
        decided_at = NOW(),
        delegated_from_user_id = CASE WHEN reviewer_id <> p_actor THEN reviewer_id END,
        reviewer_id = p_actor
    WHERE id = v_step.id;

    IF p_code IN ('C', 'D') THEN
      UPDATE public.dmac_review_steps
      SET status = 'SKIPPED'
      WHERE revision_id = rv.id AND status = 'PENDING';
      v_status := 'RETURNED';
      v_holder := 'DESIGN';
    ELSE
      SELECT count(*) INTO v_left
      FROM public.dmac_review_steps
      WHERE revision_id = rv.id AND status = 'PENDING';
      IF v_left > 0 THEN
        PERFORM public.fn_dmac_audit(
          p_actor, p_actor_email, 'REVIEW', 'REVISION', rv.id,
          jsonb_build_object(
            'drawingId', d.id, 'drawingNumber', d.drawing_number,
            'revision', 'R' || rv.rev_no, 'code', p_code, 'remarks', p_remarks,
            'stage', v_step_stage, 'pendingSteps', v_left
          )
        );
        RETURN jsonb_build_object(
          'status', 'UNDER_REVIEW', 'holder', 'ENGINEERING', 'openComments', v_open,
          'pendingSteps', v_left,
          'nextStage', (
            SELECT min(step_order)
            FROM public.dmac_review_steps
            WHERE revision_id = rv.id AND status = 'PENDING'
          )
        );
      END IF;
      SELECT CASE WHEN bool_or(decision_code = 'B') THEN 'B' ELSE 'A' END
      INTO v_final_code
      FROM public.dmac_review_steps
      WHERE revision_id = rv.id AND chain_step_id IS NOT NULL AND status = 'DECIDED';
      v_status := 'APPROVED';
      v_holder := 'NONE';
    END IF;
  ELSE
    INSERT INTO public.dmac_review_steps (
      revision_id, reviewer_id, role_type, status, decision_code, remarks, decided_at
    )
    VALUES (
      rv.id, p_actor, 'ENGINEERING_REVIEWER', 'DECIDED', p_code,
      nullif(btrim(coalesce(p_remarks, '')), ''), NOW()
    );
    IF p_code IN ('A', 'B') THEN
      v_status := 'APPROVED';
      v_holder := 'NONE';
    ELSE
      v_status := 'RETURNED';
      v_holder := 'DESIGN';
    END IF;
  END IF;

  UPDATE public.dmac_drawings
  SET current_status = v_status, current_holder = v_holder, status_changed_at = NOW(), updated_at = NOW()
  WHERE id = d.id;

  PERFORM public.fn_dmac_project_revision(rv.id);
  PERFORM public.fn_dmac_audit(
    p_actor, p_actor_email, 'REVIEW', 'REVISION', rv.id,
    jsonb_build_object(
      'drawingId', d.id, 'drawingNumber', d.drawing_number, 'revision', 'R' || rv.rev_no,
      'code', p_code, 'finalCode', coalesce(v_final_code, p_code), 'remarks', p_remarks,
      'openComments', v_open, 'stage', v_step_stage
    )
  );
  RETURN jsonb_build_object('status', v_status, 'holder', v_holder, 'openComments', v_open, 'pendingSteps', 0);
END $function$;

DROP FUNCTION IF EXISTS public.fn_dmac_acting_for(uuid);

REVOKE ALL ON FUNCTION public.fn_dmac_acting_for(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_dmac_is_current_reviewer(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_dmac_record_review(uuid, text, uuid, text, text, jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dmac_acting_for(uuid, uuid),
  public.fn_dmac_is_current_reviewer(uuid, uuid),
  public.fn_dmac_record_review(uuid, text, uuid, text, text, jsonb, boolean)
  TO service_role;

COMMIT;