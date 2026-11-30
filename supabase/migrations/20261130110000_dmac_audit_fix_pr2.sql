-- DMAC audit fixes, part 2 (30 Nov 2026)
-- 1. Code A can't approve a revision that still has open comments (use B)
-- 2. v_dmac_site_current_gfc: the sheet valid on site stays the last released GFC until a newer one is released
-- 3. DMS: a new version waiting for QC no longer hides the approved earlier version
-- 4. DMS search: 'simple' text search config, matching the stored vectors (also Hindi and Marathi words)
-- 5. DMS functions find ltree when it is installed in the extensions schema
-- 6. DMS audit partitions are created ahead by the daily job (they stopped at Dec 2028)
-- 7. Notification delivery methods spelled one way (EMAIL, IN_APP)

-- 1 -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_dmac_record_review(p_actor uuid, p_actor_email text, p_revision_id uuid, p_code text, p_remarks text, p_comments jsonb DEFAULT '[]'::jsonb, p_allow_own_submission boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
DECLARE
    rv RECORD;
    d RECORD;
    v_status TEXT;
    v_holder TEXT;
    v_next_no INT;
    v_c JSONB;
    v_open INT;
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

    INSERT INTO dmac_review_steps (revision_id, reviewer_id, role_type, status, decision_code, remarks, decided_at)
    VALUES (rv.id, p_actor, 'ENGINEERING_REVIEWER', 'DECIDED', p_code, nullif(btrim(coalesce(p_remarks, '')), ''), NOW());

    IF p_code IN ('A', 'B') THEN
        v_status := 'APPROVED'; v_holder := 'NONE';
    ELSE
        v_status := 'RETURNED'; v_holder := 'DESIGN';
    END IF;

    UPDATE dmac_drawings SET current_status = v_status, current_holder = v_holder,
        status_changed_at = NOW(), updated_at = NOW()
    WHERE id = d.id;

    PERFORM fn_dmac_project_revision(rv.id);
    PERFORM fn_dmac_audit(p_actor, p_actor_email, 'REVIEW', 'REVISION', rv.id,
        jsonb_build_object('drawingId', d.id, 'drawingNumber', d.drawing_number, 'revision', 'R' || rv.rev_no,
                           'code', p_code, 'remarks', p_remarks, 'openComments', v_open));
    RETURN jsonb_build_object('status', v_status, 'holder', v_holder, 'openComments', v_open);
END $function$;

-- 2 -------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_dmac_site_current_gfc
WITH (security_invoker = true) AS
SELECT DISTINCT ON (r.drawing_id)
       r.drawing_id, r.id AS revision_id, r.rev_no, r.gfc_released_at, r.qr_code_token
FROM public.dmac_drawing_revisions r
WHERE r.is_gfc = true
ORDER BY r.drawing_id, r.rev_no DESC;
REVOKE ALL ON public.v_dmac_site_current_gfc FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_dmac_site_current_gfc TO service_role;

-- 3 -------------------------------------------------------------------------
ALTER TABLE public.dms_documents ADD COLUMN IF NOT EXISTS approved_version_no INT;

UPDATE public.dms_documents d
SET approved_version_no = CASE
        WHEN d.approval_status = 'APPROVED' THEN d.current_version_no
        ELSE (SELECT max(q.version_no) FROM public.dms_qc_approvals q
              WHERE q.document_id = d.id AND q.status = 'APPROVED')
    END
WHERE d.approved_version_no IS NULL;

CREATE OR REPLACE FUNCTION public.trg_dms_track_approved_version()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF NEW.approval_status = 'APPROVED' THEN
        NEW.approved_version_no := NEW.current_version_no;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_dms_track_approved_version ON public.dms_documents;
CREATE TRIGGER trg_dms_track_approved_version
BEFORE INSERT OR UPDATE OF approval_status, current_version_no ON public.dms_documents
FOR EACH ROW EXECUTE FUNCTION public.trg_dms_track_approved_version();

CREATE OR REPLACE FUNCTION public.fn_dms_document_rights(p_user uuid, p_document uuid, p_base jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'auth'
AS $function$
DECLARE
    d RECORD;
    fr jsonb;
    t RECORD;
    dp RECORD;
    v_own boolean;
    v_role text;
    v_groups UUID[];
    v_depts UUID[];
    v_has_doc_perms boolean;
BEGIN
    SELECT id, folder_id, workspace_id, doc_type_id, created_by, approval_status, approved_version_no, deleted_at, purged_at, is_private
    INTO d FROM public.dms_documents WHERE id = p_document;
    IF NOT FOUND OR d.purged_at IS NOT NULL THEN RETURN public.fn_dms_no_rights(); END IF;

    fr := public.fn_dms_folder_rights(p_user, d.folder_id, p_base);
    IF d.deleted_at IS NOT NULL THEN
        RETURN public.fn_dms_no_rights() || jsonb_build_object(
            'deleted', true,
            'restore', public.fn_dms_flag(fr, 'delete') OR public.fn_dms_flag(fr, 'admin'),
            'purge', public.fn_dms_flag(fr, 'purge'));
    END IF;
    IF public.fn_dms_flag(fr, 'admin') THEN RETURN fr || jsonb_build_object('deleted', false, 'manage', true); END IF;
    IF NOT public.fn_dms_flag(fr, 'view') THEN RETURN public.fn_dms_no_rights(); END IF;

    v_own := d.created_by IS NOT DISTINCT FROM p_user;

    -- Private document restriction: only owner, explicit document-permission grantee, or admin may access
    IF coalesce(d.is_private, false) AND NOT v_own THEN
        SELECT EXISTS (SELECT 1 FROM public.dms_document_permissions WHERE document_id = p_document) INTO v_has_doc_perms;
        IF NOT v_has_doc_perms THEN
            RETURN public.fn_dms_no_rights();
        END IF;
    END IF;

    SELECT count(*) AS n, bool_or(can_view) AS v, bool_or(can_add) AS a, bool_or(can_edit_fields) AS e,
           bool_or(can_download) AS dl, bool_or(can_print) AS pr, bool_or(can_email) AS em,
           bool_or(can_delete) AS x, bool_and(coalesce(is_private_view, false)) AS priv
    INTO t
    FROM public.dms_doc_type_permissions
    WHERE doc_type_id = d.doc_type_id AND group_id = ANY (public.fn_dms_user_groups(p_user, d.workspace_id));

    IF t.n > 0 THEN
        IF NOT coalesce(t.v, false) THEN RETURN public.fn_dms_no_rights(); END IF;
        IF coalesce(t.priv, false) AND NOT v_own THEN RETURN public.fn_dms_no_rights(); END IF;
        fr := fr || jsonb_build_object(
            'upload',   public.fn_dms_flag(fr, 'upload')   AND coalesce(t.a, false),
            'edit',     public.fn_dms_flag(fr, 'edit')     AND coalesce(t.e, false),
            'download', public.fn_dms_flag(fr, 'download') AND coalesce(t.dl, false),
            'print',    public.fn_dms_flag(fr, 'print')    AND coalesce(t.pr, false),
            'email',    public.fn_dms_flag(fr, 'email')    AND coalesce(t.em, false),
            'delete',   public.fn_dms_flag(fr, 'delete')   AND coalesce(t.x, false));
    END IF;

    SELECT EXISTS (SELECT 1 FROM public.dms_document_permissions WHERE document_id = p_document) INTO v_has_doc_perms;
    IF v_has_doc_perms AND NOT v_own THEN
        SELECT upper(design_role) INTO v_role FROM public.design_user_access WHERE user_id = p_user;
        v_groups := public.fn_dms_user_groups(p_user, d.workspace_id);
        v_depts := public.fn_dms_user_departments(p_user);

        SELECT coalesce(bool_or(can_view), false) AS dv,
               coalesce(bool_or(can_edit), false) AS de,
               coalesce(bool_or(can_download), false) AS dl,
               coalesce(bool_or(can_manage), false) AS dm,
               coalesce(bool_or(can_delete), false) AS dx
        INTO dp
        FROM public.dms_document_permissions
        WHERE document_id = p_document
          AND (user_id = p_user
               OR group_id = ANY (v_groups)
               OR department_id = ANY (v_depts)
               OR (user_id IS NULL AND group_id IS NULL AND department_id IS NULL AND role_code IS NOT NULL AND upper(role_code) = v_role));

        IF NOT coalesce(dp.dv, false) AND NOT coalesce(dp.dm, false) THEN
            RETURN public.fn_dms_no_rights();
        END IF;

        fr := fr || jsonb_build_object(
            'edit',     public.fn_dms_flag(fr, 'edit')     AND (coalesce(dp.de, false) OR coalesce(dp.dm, false)),
            'download', public.fn_dms_flag(fr, 'download') AND (coalesce(dp.dl, false) OR coalesce(dp.dm, false)),
            'print',    public.fn_dms_flag(fr, 'print')    AND (coalesce(dp.dl, false) OR coalesce(dp.dm, false)),
            'email',    public.fn_dms_flag(fr, 'email')    AND (coalesce(dp.dl, false) OR coalesce(dp.dm, false)),
            'delete',   public.fn_dms_flag(fr, 'delete')   AND (coalesce(dp.dx, false) OR coalesce(dp.dm, false)),
            'manage',   public.fn_dms_flag(fr, 'manage')   OR coalesce(dp.dm, false));
    END IF;

    IF d.approval_status <> 'APPROVED' AND NOT v_own AND NOT public.fn_dms_flag(fr, 'qc') THEN
        -- A newer version is waiting for QC. Keep the last approved version open (read only),
        -- so live drawings stay available on site. Only a document never approved is hidden.
        IF d.approved_version_no IS NULL THEN
            RETURN public.fn_dms_no_rights();
        END IF;
        RETURN fr || jsonb_build_object('deleted', false, 'own', false, 'manage', false,
            'upload', false, 'edit', false, 'delete', false,
            'approved_version_only', d.approved_version_no);
    END IF;

    RETURN fr || jsonb_build_object('deleted', false, 'own', v_own, 'manage', public.fn_dms_flag(fr, 'manage') OR v_own);
END $function$;

-- 4 -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_dms_search(p_user uuid, p_base jsonb, p_workspace uuid, p_filters jsonb, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS TABLE(document_id uuid, rank real, match_source text, total_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'auth'
AS $function$
DECLARE
    v_text TEXT := nullif(trim(coalesce(p_filters ->> 'q', '')), '');
    v_tq tsquery := CASE WHEN v_text IS NOT NULL THEN websearch_to_tsquery('simple', v_text) END;
    v_like TEXT := CASE WHEN v_text IS NOT NULL THEN '%' || replace(replace(v_text, '%', '\%'), '_', '\_') || '%' END;
    v_folder UUID := nullif(p_filters ->> 'folder_id', '')::uuid;
    v_sub BOOLEAN := coalesce((p_filters ->> 'include_subfolders')::boolean, true);
    v_type UUID := nullif(p_filters ->> 'doc_type_id', '')::uuid;
    v_status TEXT := nullif(p_filters ->> 'approval_status', '');
    v_from DATE := nullif(p_filters ->> 'updated_from', '')::date;
    v_to DATE := nullif(p_filters ->> 'updated_to', '')::date;
    v_master UUID := nullif(p_filters ->> 'master_record_id', '')::uuid;
    v_checked_out BOOLEAN := coalesce((p_filters ->> 'checked_out')::boolean, false);
    v_fields JSONB := coalesce(p_filters -> 'fields', '[]'::jsonb);
    v_path ltree;
    v_blocked UUID[];
    v_hidden UUID[];
    v_is_admin BOOLEAN := public.fn_dms_flag(p_base, 'admin');
    f JSONB;
BEGIN
    IF v_folder IS NOT NULL THEN
        SELECT path INTO v_path FROM public.dms_folders WHERE id = v_folder AND workspace_id = p_workspace AND deleted_at IS NULL;
        PERFORM public.fn_dms_raise_unless(v_path IS NOT NULL, 'That folder no longer exists.');
    END IF;

    v_blocked := public.fn_dms_unsearchable_fields(p_user, p_workspace, p_base);
    v_hidden := public.fn_dms_hidden_fields(p_user, p_workspace, p_base);
    PERFORM public.fn_dms_raise_unless(jsonb_typeof(v_fields) = 'array' AND jsonb_array_length(v_fields) <= 10, 'Use up to 10 field filters.');
    FOR f IN SELECT * FROM jsonb_array_elements(v_fields) LOOP
        PERFORM public.fn_dms_raise_unless(nullif(f ->> 'field_id', '') IS NOT NULL AND nullif(trim(coalesce(f ->> 'value', '')), '') IS NOT NULL,
            'Each field filter needs a field and a value.');
        PERFORM public.fn_dms_raise_unless(NOT ((f ->> 'field_id')::uuid = ANY (v_blocked || v_hidden)),
            'You cannot search on one of the chosen fields.');
    END LOOP;

    RETURN QUERY
    WITH cand AS (
        SELECT d.id, d.updated_at, d.search_vector AS dv,
               (SELECT v.search_vector FROM public.dms_document_versions v
                 WHERE v.document_id = d.id AND v.version_no = d.current_version_no) AS vv
        FROM public.dms_documents d
        WHERE d.workspace_id = p_workspace
          AND d.deleted_at IS NULL
          AND (NOT coalesce(d.is_private, false)
               OR d.created_by IS NOT DISTINCT FROM p_user
               OR v_is_admin
               OR EXISTS (SELECT 1 FROM public.dms_document_permissions dp WHERE dp.document_id = d.id))
          AND (v_folder IS NULL OR d.folder_id = v_folder
               OR (v_sub AND d.folder_id IN (SELECT c.id FROM public.dms_folders c WHERE c.path <@ v_path AND c.deleted_at IS NULL)))
          AND (v_type IS NULL OR d.doc_type_id = v_type)
          AND (v_status IS NULL OR d.approval_status = v_status)
          AND (v_from IS NULL OR d.updated_at >= v_from)
          AND (v_to IS NULL OR d.updated_at < v_to + 1)
          AND (v_master IS NULL OR EXISTS (SELECT 1 FROM public.dms_document_master_tags t WHERE t.document_id = d.id AND t.master_record_id = v_master))
          AND (NOT v_checked_out OR EXISTS (SELECT 1 FROM public.dms_document_locks l WHERE l.document_id = d.id AND l.expires_at > now()))
          AND (v_text IS NULL
               OR d.search_vector @@ v_tq
               OR d.title ILIKE v_like
               OR d.original_file_name ILIKE v_like
               OR EXISTS (SELECT 1 FROM public.dms_document_versions v2
                           WHERE v2.document_id = d.id AND v2.version_no = d.current_version_no AND v2.search_vector @@ v_tq)
               OR EXISTS (SELECT 1 FROM public.dms_field_values fv
                           WHERE fv.document_id = d.id AND NOT (fv.field_definition_id = ANY (v_blocked || v_hidden))
                             AND coalesce(fv.text_value, fv.number_value::text, fv.date_value::text) ILIKE v_like))
          AND NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements(v_fields) ff
              WHERE NOT public.fn_dms_field_match(d.id, (ff ->> 'field_id')::uuid, ff ->> 'op', ff ->> 'value', ff ->> 'value2'))
    ), scored AS (
        SELECT c.id, c.updated_at,
               CASE
                   WHEN v_text IS NULL THEN NULL
                   WHEN c.dv @@ v_tq OR EXISTS (SELECT 1 FROM public.dms_documents x WHERE x.id = c.id AND (x.title ILIKE v_like OR x.original_file_name ILIKE v_like)) THEN 'title'
                   WHEN c.vv @@ v_tq THEN 'content'
                   WHEN EXISTS (SELECT 1 FROM public.dms_field_values fv
                                WHERE fv.document_id = c.id AND NOT (fv.field_definition_id = ANY (v_blocked || v_hidden))
                                  AND coalesce(fv.text_value, fv.number_value::text, fv.date_value::text) ILIKE v_like) THEN 'field'
               END AS hit,
               CASE WHEN v_text IS NULL THEN 0::real
                    ELSE greatest(coalesce(ts_rank(c.dv, v_tq), 0) * 2, coalesce(ts_rank(c.vv, v_tq), 0)) END AS score
        FROM cand c
    ), allowed AS (
        SELECT s.id, s.updated_at, s.hit, s.score
        FROM scored s
        WHERE (v_text IS NULL OR s.hit IS NOT NULL)
          AND public.fn_dms_flag(public.fn_dms_document_rights(p_user, s.id, p_base), 'view')
    )
    SELECT a.id, (a.score + CASE a.hit WHEN 'title' THEN 1 WHEN 'field' THEN 0.5 ELSE 0 END)::real,
           a.hit, count(*) OVER ()
    FROM allowed a
    ORDER BY 2 DESC, a.updated_at DESC
    LIMIT least(greatest(coalesce(p_limit, 50), 1), 200) OFFSET greatest(coalesce(p_offset, 0), 0);
END $function$;

-- 5 -------------------------------------------------------------------------
DO $$
DECLARE f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS sig
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND (p.proname LIKE 'fn_dms%' OR p.proname LIKE 'fn_dmac%')
          AND array_to_string(p.proconfig, ',') LIKE 'search_path=public, auth%'
    LOOP
        EXECUTE format('ALTER FUNCTION %s SET search_path = public, extensions, auth', f.sig);
    END LOOP;
END $$;

-- 6 -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_dms_ensure_audit_partitions(p_months_ahead INT DEFAULT 3)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    m DATE := date_trunc('month', now())::DATE;
    v_made INT := 0;
    v_name TEXT;
BEGIN
    FOR i IN 0..greatest(0, least(p_months_ahead, 24)) LOOP
        v_name := 'dms_audit_logs_y' || to_char(m, 'YYYY') || 'm' || to_char(m, 'MM');
        IF to_regclass('public.' || v_name) IS NULL THEN
            BEGIN
                PERFORM public.fn_create_monthly_audit_partition(m);
                v_made := v_made + 1;
            EXCEPTION WHEN others THEN
                -- Rows for this month already sit in the default partition; leave them there
                RAISE NOTICE 'audit partition % not created: %', v_name, SQLERRM;
            END;
        END IF;
        m := (m + INTERVAL '1 month')::DATE;
    END LOOP;
    RETURN v_made;
END $$;
REVOKE ALL ON FUNCTION public.fn_dms_ensure_audit_partitions(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_ensure_audit_partitions(INT) TO service_role;

-- 7 -------------------------------------------------------------------------
UPDATE public.notification_rules
SET delivery_method = (SELECT jsonb_agg(upper(x)) FROM jsonb_array_elements_text(delivery_method) AS x)
WHERE jsonb_typeof(delivery_method) = 'array'
  AND delivery_method::text <> upper(delivery_method::text);
