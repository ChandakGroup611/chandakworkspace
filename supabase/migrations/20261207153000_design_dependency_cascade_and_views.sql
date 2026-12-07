-- ============================================================================
-- Migration: Design Dependency Cascade, Partial Unique Index, & View Filters
-- ============================================================================

-- 1. Allow drawing_number reuse when previous drawing is soft-deleted / purged
ALTER TABLE public.dmac_drawings
  DROP CONSTRAINT IF EXISTS dmac_drawings_project_id_drawing_number_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_dmac_drawings_unique_active
  ON public.dmac_drawings (project_id, drawing_number)
  WHERE deleted_at IS NULL;

-- 2. Track purge metadata on delete_batches so purged records stay visible only
--    in the Purged Records bin until restored.
ALTER TABLE public.delete_batches
  ADD COLUMN IF NOT EXISTS purged_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS purged_by UUID;

-- 3. Update fn_dmac_next_drawing_number to ignore soft-deleted dmac_drawings
CREATE OR REPLACE FUNCTION public.fn_dmac_next_drawing_number(
    p_project_id UUID, p_building_id UUID, p_department_id UUID
) RETURNS TEXT LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    v_seq INT;
    v_number TEXT;
    v_guard INT := 0;
BEGIN
    LOOP
        v_guard := v_guard + 1;
        IF v_guard > 200 THEN
            RAISE EXCEPTION 'DMAC: unable to allocate unique drawing number after 200 attempts';
        END IF;

        INSERT INTO dmac_number_sequences (project_id, department_id, current_seq)
        VALUES (p_project_id, p_department_id, 1)
        ON CONFLICT (project_id, department_id)
        DO UPDATE SET current_seq = dmac_number_sequences.current_seq + 1, updated_at = NOW()
        RETURNING current_seq INTO v_seq;

        SELECT upper(p.code) || '-' || upper(b.code) || '-' || upper(dep.code) || '-'
               || lpad(v_seq::TEXT, greatest(3, length(v_seq::TEXT)), '0')
        INTO v_number
        FROM dmac_projects p, dmac_buildings b, dmac_departments dep
        WHERE p.id = p_project_id AND b.id = p_building_id AND dep.id = p_department_id;

        IF v_number IS NULL THEN
            RAISE EXCEPTION 'DMAC: project, building or discipline not found for numbering';
        END IF;

        -- Skip numbers already taken by active drawings or the old register
        EXIT WHEN NOT EXISTS (
            SELECT 1 FROM dmac_drawings
            WHERE project_id = p_project_id AND drawing_number = v_number AND deleted_at IS NULL
        )
        AND NOT EXISTS (
            SELECT 1 FROM design_drawings WHERE code = v_number
        );
    END LOOP;
    RETURN v_number;
END $$;

REVOKE ALL ON FUNCTION public.fn_dmac_next_drawing_number(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dmac_next_drawing_number(uuid, uuid, uuid) TO service_role;

-- 4. Update fn_dmac_register_drawing to allow reusing numbers of deleted/purged drawings
CREATE OR REPLACE FUNCTION public.fn_dmac_register_drawing(
    p_actor UUID, p_actor_email TEXT,
    p_project_id UUID, p_building_id UUID, p_department_id UUID,
    p_title TEXT, p_drawing_number TEXT DEFAULT NULL,
    p_floor_ids UUID[] DEFAULT '{}', p_primary_floor_id UUID DEFAULT NULL,
    p_planned_submission DATE DEFAULT NULL, p_planned_approval DATE DEFAULT NULL,
    p_design_owner UUID DEFAULT NULL, p_reviewer UUID DEFAULT NULL,
    p_consultant_name TEXT DEFAULT NULL, p_sub_package TEXT DEFAULT NULL,
    p_reference_number TEXT DEFAULT NULL, p_drawing_date DATE DEFAULT NULL,
    p_drawing_type TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    v_id UUID;
    v_number TEXT := upper(btrim(coalesce(p_drawing_number, '')));
    v_floor UUID;
    v_primary UUID := coalesce(p_primary_floor_id, p_floor_ids[1]);
    v_ref_no TEXT := nullif(btrim(coalesce(p_reference_number, '')), '');
    v_dtype TEXT := nullif(btrim(coalesce(p_drawing_type, '')), '');
BEGIN
    IF btrim(coalesce(p_title, '')) = '' THEN RAISE EXCEPTION 'DMAC: a drawing title is required'; END IF;
    IF NOT EXISTS (SELECT 1 FROM dmac_buildings WHERE id = p_building_id AND project_id = p_project_id AND deleted_at IS NULL) THEN
        RAISE EXCEPTION 'DMAC: that building is not part of this project';
    END IF;
    IF EXISTS (SELECT 1 FROM unnest(coalesce(p_floor_ids, '{}')) f
               WHERE NOT EXISTS (SELECT 1 FROM dmac_floors x WHERE x.id = f AND x.building_id = p_building_id AND x.deleted_at IS NULL)) THEN
        RAISE EXCEPTION 'DMAC: one of the floors is not in this building';
    END IF;
    IF p_planned_submission IS NOT NULL AND p_planned_approval IS NOT NULL AND p_planned_approval < p_planned_submission THEN
        RAISE EXCEPTION 'DMAC: the planned approval date is before the planned submission date';
    END IF;

    IF v_number = '' THEN
        v_number := fn_dmac_next_drawing_number(p_project_id, p_building_id, p_department_id);
    ELSIF EXISTS (
        SELECT 1 FROM dmac_drawings
        WHERE project_id = p_project_id AND drawing_number = v_number AND deleted_at IS NULL
    ) OR EXISTS (
        SELECT 1 FROM design_drawings WHERE code = v_number
    ) THEN
        RAISE EXCEPTION 'DMAC: drawing number % is already in the register', v_number;
    END IF;

    INSERT INTO dmac_drawings (project_id, building_id, department_id, drawing_number, title,
        planned_submission_date, planned_approval_date, design_owner_id, engineering_reviewer_id,
        consultant_name, sub_package, reference_number, drawing_date, drawing_type,
        current_status, current_holder, created_by)
    VALUES (p_project_id, p_building_id, p_department_id, v_number, btrim(p_title),
        p_planned_submission, p_planned_approval, p_design_owner, p_reviewer,
        nullif(btrim(coalesce(p_consultant_name, '')), ''), nullif(btrim(coalesce(p_sub_package, '')), ''),
        v_ref_no, p_drawing_date, v_dtype,
        'NOT_SUBMITTED', 'DESIGN', p_actor)
    RETURNING id INTO v_id;

    FOREACH v_floor IN ARRAY coalesce(p_floor_ids, '{}') LOOP
        INSERT INTO dmac_drawing_floors (drawing_id, floor_id, is_primary)
        VALUES (v_id, v_floor, v_floor = v_primary) ON CONFLICT DO NOTHING;
    END LOOP;

    PERFORM fn_dmac_audit(p_actor, p_actor_email, 'CREATE', 'DRAWING', v_id,
        jsonb_build_object('drawingNumber', v_number, 'title', p_title, 'referenceNumber', v_ref_no, 'drawingType', v_dtype));
    RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.fn_dmac_register_drawing(uuid, text, uuid, uuid, uuid, text, text, uuid[], uuid, date, date, uuid, uuid, text, text, text, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dmac_register_drawing(uuid, text, uuid, uuid, uuid, text, text, uuid[], uuid, date, date, uuid, uuid, text, text, text, date, text) TO service_role;

-- 5. Fix trg_dmac_project_drawing to also clean up design_drawings on hard DELETE
CREATE OR REPLACE FUNCTION public.trg_dmac_project_drawing()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF TG_TABLE_NAME = 'dmac_drawings' THEN
            DELETE FROM design_drawings WHERE id = coalesce(OLD.legacy_drawing_id, OLD.id::TEXT);
        END IF;
        RETURN OLD;
    END IF;
    IF TG_TABLE_NAME = 'dmac_drawings' THEN
        PERFORM fn_dmac_project_drawing(NEW.id);
    ELSE
        PERFORM fn_dmac_project_drawing(NEW.drawing_id);
    END IF;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_dmac_project_drawing ON public.dmac_drawings;
CREATE TRIGGER trg_dmac_project_drawing
    AFTER INSERT OR UPDATE OR DELETE ON public.dmac_drawings
    FOR EACH ROW EXECUTE FUNCTION public.trg_dmac_project_drawing();

-- 6. Fix v_dmac_site_current_gfc to exclude soft-deleted drawings & projects
CREATE OR REPLACE VIEW public.v_dmac_site_current_gfc
WITH (security_invoker = true) AS
SELECT DISTINCT ON (r.drawing_id)
       r.drawing_id, r.id AS revision_id, r.rev_no, r.gfc_released_at, r.qr_code_token
FROM public.dmac_drawing_revisions r
JOIN public.dmac_drawings d ON d.id = r.drawing_id
JOIN public.dmac_projects p ON p.id = d.project_id
WHERE r.is_gfc = true
  AND d.deleted_at IS NULL
  AND p.deleted_at IS NULL
ORDER BY r.drawing_id, r.rev_no DESC;

REVOKE ALL ON public.v_dmac_site_current_gfc FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_dmac_site_current_gfc TO service_role;

-- 7. Fix v_dmac_drawings_live_status to exclude deleted projects, buildings, floors
CREATE OR REPLACE VIEW public.v_dmac_drawings_live_status AS
SELECT 
    d.id AS drawing_id,
    d.project_id,
    d.building_id,
    d.department_id,
    dept.code AS department_code,
    dept.name AS department_name,
    d.design_owner_id,
    d.engineering_reviewer_id,
    d.drawing_number,
    d.title,
    d.planned_submission_date,
    d.planned_approval_date,
    d.current_status,
    d.current_holder,
    d.latest_rev_no,
    CASE 
        WHEN d.latest_rev_no IS NOT NULL THEN 'R' || d.latest_rev_no 
        ELSE '–' 
    END AS display_rev,
    d.status_changed_at,
    fn_dmac_working_days_between(d.status_changed_at, NOW(), d.project_id) AS days_in_current_state,
    CASE 
        WHEN d.current_status = 'UNDER_REVIEW' AND 
             fn_dmac_working_days_between(d.status_changed_at, NOW(), d.project_id) > coalesce(p.review_target_working_days, 5) THEN true
        WHEN d.current_status = 'RETURNED' AND 
             fn_dmac_working_days_between(d.status_changed_at, NOW(), d.project_id) > coalesce(p.revision_target_working_days, 7) THEN true
        ELSE false
    END AS is_overdue,
    ARRAY(
        SELECT df.floor_id 
        FROM dmac_drawing_floors df
        JOIN dmac_floors f ON f.id = df.floor_id
        WHERE df.drawing_id = d.id AND f.deleted_at IS NULL
    ) AS floor_ids
FROM dmac_drawings d
JOIN dmac_projects p ON p.id = d.project_id
JOIN dmac_buildings b ON b.id = d.building_id
JOIN dmac_departments dept ON dept.id = d.department_id
WHERE d.deleted_at IS NULL
  AND p.deleted_at IS NULL
  AND b.deleted_at IS NULL;
