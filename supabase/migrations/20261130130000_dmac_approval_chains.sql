-- DMAC approval chains (BRD FR-25, FR-30, FR-33): multi-stage review with parallel reviewers
-- and delegation. Projects without an active chain keep the single-reviewer loop unchanged.
--
-- A chain belongs to a project, and optionally to one discipline (department). The discipline
-- chain wins over the project-wide chain. Each step has a stage number (step_order). Reviewers
-- in the same stage review in parallel and must all approve; stages run in order.
-- Code C or D from any reviewer returns the drawing at once. When every stage has approved,
-- the drawing is APPROVED (code B if any reviewer gave B).
-- Delegation: while a delegation is active, the delegate can decide in place of the reviewer.

ALTER TABLE public.dmac_approval_chains
    ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.dmac_departments(id),
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS created_by UUID,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

-- Several reviewers may share a stage (parallel review)
ALTER TABLE public.dmac_approval_chain_steps DROP CONSTRAINT IF EXISTS dmac_approval_chain_steps_chain_id_step_order_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_dmac_chain_step_reviewer
    ON public.dmac_approval_chain_steps (chain_id, step_order, reviewer_user_id);
ALTER TABLE public.dmac_approval_chain_steps DROP CONSTRAINT IF EXISTS chk_dmac_chain_step_reviewer;
ALTER TABLE public.dmac_approval_chain_steps
    ADD CONSTRAINT chk_dmac_chain_step_reviewer CHECK (reviewer_user_id IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS uq_dmac_active_chain_scope
    ON public.dmac_approval_chains (project_id, coalesce(department_id, '00000000-0000-0000-0000-000000000000'::uuid))
    WHERE is_active;

ALTER TABLE public.dmac_approval_delegations DROP CONSTRAINT IF EXISTS chk_dmac_delegation_dates;
ALTER TABLE public.dmac_approval_delegations
    ADD CONSTRAINT chk_dmac_delegation_dates CHECK (end_date >= start_date AND delegator_id <> delegate_id);

CREATE INDEX IF NOT EXISTS idx_dmac_review_steps_pending
    ON public.dmac_review_steps (revision_id, step_order) WHERE status = 'PENDING';

-- The chain that applies to a drawing, or NULL for the single-reviewer loop
CREATE OR REPLACE FUNCTION public.fn_dmac_chain_for_drawing(p_drawing UUID)
RETURNS UUID LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT c.id
    FROM dmac_approval_chains c
    JOIN dmac_drawings d ON d.id = p_drawing
    WHERE c.is_active AND c.project_id = d.project_id
      AND (c.department_id IS NULL OR c.department_id = d.department_id)
      AND EXISTS (SELECT 1 FROM dmac_approval_chain_steps s WHERE s.chain_id = c.id)
    ORDER BY (c.department_id IS NULL)
    LIMIT 1
$$;

-- Who p_user may act for today: themselves plus anyone who delegated to them
CREATE OR REPLACE FUNCTION public.fn_dmac_acting_for(p_user UUID)
RETURNS UUID[] LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT array_append(coalesce(array_agg(DISTINCT delegator_id), '{}'), p_user)
    FROM dmac_approval_delegations
    WHERE delegate_id = p_user AND is_active
      AND (now() AT TIME ZONE 'Asia/Kolkata')::DATE BETWEEN start_date AND end_date
$$;

-- Creates the pending chain steps for a revision (once). Returns how many are pending.
CREATE OR REPLACE FUNCTION public.fn_dmac_open_chain_steps(p_revision UUID)
RETURNS INT LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    v_chain UUID;
    v_n INT;
BEGIN
    SELECT public.fn_dmac_chain_for_drawing(rv.drawing_id) INTO v_chain
    FROM dmac_drawing_revisions rv WHERE rv.id = p_revision;
    IF v_chain IS NULL THEN RETURN 0; END IF;
    IF NOT EXISTS (SELECT 1 FROM dmac_review_steps WHERE revision_id = p_revision AND chain_step_id IS NOT NULL) THEN
        INSERT INTO dmac_review_steps (revision_id, chain_step_id, step_order, reviewer_id, role_type, is_parallel, status)
        SELECT p_revision, s.id, s.step_order, s.reviewer_user_id, s.role_type,
               (count(*) OVER (PARTITION BY s.step_order)) > 1, 'PENDING'
        FROM dmac_approval_chain_steps s WHERE s.chain_id = v_chain;
    END IF;
    SELECT count(*) INTO v_n FROM dmac_review_steps WHERE revision_id = p_revision AND status = 'PENDING';
    RETURN v_n;
END $$;

-- Is p_user (or someone they stand in for) a reviewer of the revision's current stage?
CREATE OR REPLACE FUNCTION public.fn_dmac_is_current_reviewer(p_revision UUID, p_user UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path = public AS $$
    WITH cur AS (
        SELECT min(step_order) AS stage FROM dmac_review_steps
        WHERE revision_id = p_revision AND status = 'PENDING'
    )
    SELECT EXISTS (
        SELECT 1 FROM dmac_review_steps s, cur
        WHERE s.revision_id = p_revision AND s.status = 'PENDING' AND s.step_order = cur.stage
          AND s.reviewer_id = ANY (public.fn_dmac_acting_for(p_user)))
$$;

CREATE OR REPLACE FUNCTION public.fn_dmac_record_review(p_actor uuid, p_actor_email text, p_revision_id uuid, p_code text, p_remarks text, p_comments jsonb DEFAULT '[]'::jsonb, p_allow_own_submission boolean DEFAULT false)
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
    IF p_code NOT IN ('A', 'B', 'C', 'D') THEN RAISE EXCEPTION 'DMAC: the review code must be A, B, C or D'; END IF;
    IF p_code <> 'A' AND btrim(coalesce(p_remarks, '')) = '' THEN
        RAISE EXCEPTION 'DMAC: remarks are required for code %', p_code;
    END IF;

    SELECT * INTO rv FROM dmac_drawing_revisions WHERE id = p_revision_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'DMAC: revision not found'; END IF;
    SELECT * INTO d FROM dmac_drawings WHERE id = rv.drawing_id AND deleted_at IS NULL FOR UPDATE;
    IF rv.is_superseded THEN RAISE EXCEPTION 'DMAC: R% has been superseded; review the current revision', rv.rev_no; END IF;
    IF d.current_status <> 'UNDER_REVIEW' THEN RAISE EXCEPTION 'DMAC: this drawing is not waiting for review'; END IF;
    IF rv.submitted_by = p_actor AND NOT p_allow_own_submission THEN
        RAISE EXCEPTION 'DMAC: you submitted this revision, so someone else has to review it';
    END IF;

    -- Approval chain: find the actor's pending step in the current stage
    v_chain_pending := public.fn_dmac_open_chain_steps(rv.id);
    IF v_chain_pending > 0 THEN
        SELECT min(step_order) INTO v_stage FROM dmac_review_steps WHERE revision_id = rv.id AND status = 'PENDING';
        v_acting := public.fn_dmac_acting_for(p_actor);
        SELECT * INTO v_step FROM dmac_review_steps
        WHERE revision_id = rv.id AND status = 'PENDING' AND step_order = v_stage
          AND reviewer_id = ANY (v_acting)
        ORDER BY (reviewer_id = p_actor) DESC
        LIMIT 1 FOR UPDATE;
        IF NOT FOUND THEN
            IF NOT p_allow_own_submission THEN
                RAISE EXCEPTION 'DMAC: this drawing is at review stage %, and you are not a reviewer for that stage', v_stage;
            END IF;
            -- Super Admin override: decides the first pending step of the stage
            SELECT * INTO v_step FROM dmac_review_steps
            WHERE revision_id = rv.id AND status = 'PENDING' AND step_order = v_stage
            ORDER BY id LIMIT 1 FOR UPDATE;
        END IF;
    END IF;

    SELECT coalesce(max(comment_number), 0) INTO v_next_no FROM dmac_drawing_comments WHERE revision_id = rv.id;
    FOR v_c IN SELECT * FROM jsonb_array_elements(coalesce(p_comments, '[]')) LOOP
        CONTINUE WHEN btrim(coalesce(v_c->>'text', '')) = '';
        v_next_no := v_next_no + 1;
        INSERT INTO dmac_drawing_comments (revision_id, comment_number, category, severity, comment_text,
            markup_geometry, status, created_by, author_email, author_role)
        VALUES (rv.id, v_next_no, upper(coalesce(nullif(v_c->>'category', ''), 'DESIGN')),
            upper(coalesce(nullif(v_c->>'severity', ''), 'MEDIUM')), btrim(v_c->>'text'),
            v_c->'markupGeometry', 'OPEN', p_actor, p_actor_email, 'ENGINEERING');
    END LOOP;

    SELECT count(*) INTO v_open FROM dmac_drawing_comments WHERE revision_id = rv.id AND status = 'OPEN';
    IF p_code = 'A' AND v_open > 0 THEN
        RAISE EXCEPTION 'DMAC: code A means no open comments. Use code B (approved with comments) or resolve the % open comment(s)', v_open;
    END IF;
    IF p_code IN ('C', 'D') AND v_open = 0 THEN
        RAISE EXCEPTION 'DMAC: add at least one comment so the designer knows what to change';
    END IF;

    IF v_chain_pending > 0 THEN
        v_step_stage := v_step.step_order;
        UPDATE dmac_review_steps
        SET status = 'DECIDED', decision_code = p_code, remarks = nullif(btrim(coalesce(p_remarks, '')), ''),
            decided_at = NOW(),
            delegated_from_user_id = CASE WHEN reviewer_id <> p_actor THEN reviewer_id END,
            reviewer_id = p_actor
        WHERE id = v_step.id;

        IF p_code IN ('C', 'D') THEN
            UPDATE dmac_review_steps SET status = 'SKIPPED' WHERE revision_id = rv.id AND status = 'PENDING';
            v_status := 'RETURNED'; v_holder := 'DESIGN';
        ELSE
            SELECT count(*) INTO v_left FROM dmac_review_steps WHERE revision_id = rv.id AND status = 'PENDING';
            IF v_left > 0 THEN
                -- Still waiting for other reviewers in this stage or a later stage
                PERFORM fn_dmac_audit(p_actor, p_actor_email, 'REVIEW', 'REVISION', rv.id,
                    jsonb_build_object('drawingId', d.id, 'drawingNumber', d.drawing_number, 'revision', 'R' || rv.rev_no,
                                       'code', p_code, 'remarks', p_remarks, 'stage', v_step_stage, 'pendingSteps', v_left));
                RETURN jsonb_build_object('status', 'UNDER_REVIEW', 'holder', 'ENGINEERING', 'openComments', v_open,
                    'pendingSteps', v_left,
                    'nextStage', (SELECT min(step_order) FROM dmac_review_steps WHERE revision_id = rv.id AND status = 'PENDING'));
            END IF;
            SELECT CASE WHEN bool_or(decision_code = 'B') THEN 'B' ELSE 'A' END INTO v_final_code
            FROM dmac_review_steps WHERE revision_id = rv.id AND chain_step_id IS NOT NULL AND status = 'DECIDED';
            v_status := 'APPROVED'; v_holder := 'NONE';
        END IF;
    ELSE
        INSERT INTO dmac_review_steps (revision_id, reviewer_id, role_type, status, decision_code, remarks, decided_at)
        VALUES (rv.id, p_actor, 'ENGINEERING_REVIEWER', 'DECIDED', p_code, nullif(btrim(coalesce(p_remarks, '')), ''), NOW());
        IF p_code IN ('A', 'B') THEN
            v_status := 'APPROVED'; v_holder := 'NONE';
        ELSE
            v_status := 'RETURNED'; v_holder := 'DESIGN';
        END IF;
    END IF;

    UPDATE dmac_drawings SET current_status = v_status, current_holder = v_holder,
        status_changed_at = NOW(), updated_at = NOW()
    WHERE id = d.id;

    PERFORM fn_dmac_project_revision(rv.id);
    PERFORM fn_dmac_audit(p_actor, p_actor_email, 'REVIEW', 'REVISION', rv.id,
        jsonb_build_object('drawingId', d.id, 'drawingNumber', d.drawing_number, 'revision', 'R' || rv.rev_no,
                           'code', p_code, 'finalCode', coalesce(v_final_code, p_code), 'remarks', p_remarks,
                           'openComments', v_open, 'stage', v_step_stage));
    RETURN jsonb_build_object('status', v_status, 'holder', v_holder, 'openComments', v_open, 'pendingSteps', 0);
END $function$;

REVOKE ALL ON FUNCTION public.fn_dmac_chain_for_drawing(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_dmac_acting_for(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_dmac_open_chain_steps(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_dmac_is_current_reviewer(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_dmac_record_review(uuid, text, uuid, text, text, jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dmac_chain_for_drawing(UUID), public.fn_dmac_acting_for(UUID),
    public.fn_dmac_open_chain_steps(UUID), public.fn_dmac_is_current_reviewer(UUID, UUID),
    public.fn_dmac_record_review(uuid, text, uuid, text, text, jsonb, boolean) TO service_role;
REVOKE ALL ON public.dmac_approval_chains, public.dmac_approval_chain_steps, public.dmac_approval_delegations
    FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.dmac_approval_chains, public.dmac_approval_chain_steps, public.dmac_approval_delegations TO service_role;
