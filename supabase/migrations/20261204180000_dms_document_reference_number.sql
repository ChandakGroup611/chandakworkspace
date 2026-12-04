-- Additive Document Reference Number support for DMS folder documents (approved)

ALTER TABLE public.dms_documents
  ADD COLUMN IF NOT EXISTS reference_number TEXT;

CREATE INDEX IF NOT EXISTS idx_dms_documents_ref_no
  ON public.dms_documents (workspace_id, reference_number)
  WHERE reference_number IS NOT NULL AND deleted_at IS NULL;

-- 1. Update fn_dms_create_document to accept optional p_reference_number
DROP FUNCTION IF EXISTS public.fn_dms_create_document(UUID, JSONB, UUID, UUID, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, JSONB, UUID[], INT);
CREATE OR REPLACE FUNCTION public.fn_dms_create_document(
    p_actor UUID, p_base JSONB, p_folder UUID, p_doc_type UUID, p_title TEXT,
    p_storage_key TEXT, p_file_name TEXT, p_size BIGINT, p_checksum TEXT, p_mime TEXT,
    p_ocr_text TEXT, p_field_values JSONB, p_master_record_ids UUID[], p_page_count INT DEFAULT NULL,
    p_reference_number TEXT DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    f RECORD;
    fr jsonb;
    v_doc UUID;
    v_status TEXT;
    t RECORD;
    v_ref TEXT := nullif(left(trim(coalesce(p_reference_number, '')), 100), '');
BEGIN
    SELECT id, workspace_id, approval_required INTO f FROM public.dms_folders WHERE id = p_folder AND deleted_at IS NULL;
    PERFORM public.fn_dms_raise_unless(FOUND, 'That folder no longer exists.');
    fr := public.fn_dms_folder_rights(p_actor, p_folder, p_base);
    PERFORM public.fn_dms_raise_unless(public.fn_dms_flag(fr, 'upload'), 'You cannot add documents to this folder.');

    PERFORM public.fn_dms_raise_unless(
        EXISTS (SELECT 1 FROM public.dms_doc_types WHERE id = p_doc_type AND coalesce(is_active, true) AND deleted_at IS NULL),
        'Choose a document type.');
    PERFORM public.fn_dms_raise_unless(
        NOT EXISTS (SELECT 1 FROM public.dms_folder_doc_types WHERE folder_id = p_folder)
        OR EXISTS (SELECT 1 FROM public.dms_folder_doc_types WHERE folder_id = p_folder AND doc_type_id = p_doc_type),
        'This document type is not allowed in this folder.');
    IF NOT public.fn_dms_flag(fr, 'admin') THEN
        SELECT count(*) AS n, bool_or(can_add) AS a INTO t FROM public.dms_doc_type_permissions
        WHERE doc_type_id = p_doc_type AND group_id = ANY (public.fn_dms_user_groups(p_actor, f.workspace_id));
        PERFORM public.fn_dms_raise_unless(t.n = 0 OR coalesce(t.a, false), 'You cannot add documents of this type.');
    END IF;

    PERFORM public.fn_dms_raise_unless(p_storage_key IS NOT NULL AND p_storage_key LIKE 'storage:%', 'The file was not stored.');
    PERFORM public.fn_dms_raise_unless(p_checksum ~ '^[0-9a-f]{64}$', 'The file checksum is missing.');

    v_status := CASE WHEN coalesce(f.approval_required, true) THEN 'PENDING' ELSE 'APPROVED' END;

    INSERT INTO public.dms_documents (workspace_id, folder_id, doc_type_id, title, reference_number, original_file_name, current_version_no, approval_status, created_by)
    VALUES (f.workspace_id, p_folder, p_doc_type, coalesce(nullif(trim(p_title), ''), p_file_name), v_ref, p_file_name, 1, v_status, p_actor)
    RETURNING id INTO v_doc;

    INSERT INTO public.dms_document_versions (document_id, version_no, storage_key, file_name, file_size_bytes, checksum_sha256, mime_type, ocr_extracted_text, uploaded_by, page_count)
    VALUES (v_doc, 1, p_storage_key, p_file_name, p_size, p_checksum, coalesce(p_mime, 'application/octet-stream'), nullif(p_ocr_text, ''), p_actor, p_page_count);

    PERFORM public.fn_dms_write_field_values(v_doc, p_folder, coalesce(p_field_values, '{}'::jsonb));

    IF p_master_record_ids IS NOT NULL AND array_length(p_master_record_ids, 1) > 0 THEN
        INSERT INTO public.dms_document_master_tags (document_id, master_table_id, master_record_id)
        SELECT v_doc, r.master_table_id, r.id FROM public.dms_master_records r
        WHERE r.id = ANY (p_master_record_ids) AND r.deleted_at IS NULL
        ON CONFLICT DO NOTHING;
    END IF;

    IF v_status = 'PENDING' THEN
        INSERT INTO public.dms_qc_approvals (document_id, version_no, status) VALUES (v_doc, 1, 'UNAPPROVED')
        ON CONFLICT (document_id, version_no) DO NOTHING;
        UPDATE public.dms_folders
        SET qa_status = 'PENDING', qa_completed_at = NULL, qa_completed_by = NULL, updated_at = now()
        WHERE id = p_folder;
    END IF;

    PERFORM public.fn_dms_audit(p_actor, 'DOCUMENT_ADDED', 'DOCUMENT', v_doc,
        jsonb_build_object('folder_id', p_folder, 'file_name', p_file_name, 'reference_number', v_ref, 'qc', v_status = 'PENDING', 'page_count', p_page_count));
    RETURN v_doc;
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_create_document(UUID, JSONB, UUID, UUID, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, JSONB, UUID[], INT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_create_document(UUID, JSONB, UUID, UUID, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, JSONB, UUID[], INT, TEXT) TO service_role;

-- 2. Update fn_dms_update_document to allow editing or clearing reference_number
DROP FUNCTION IF EXISTS public.fn_dms_update_document(UUID, JSONB, UUID, TEXT, JSONB);
CREATE OR REPLACE FUNCTION public.fn_dms_update_document(
    p_actor UUID, p_base JSONB, p_document UUID, p_title TEXT, p_field_values JSONB,
    p_reference_number TEXT DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'auth'
AS $$
DECLARE
    d RECORD;
    r jsonb;
    v_ref TEXT;
BEGIN
    SELECT * INTO d FROM public.dms_documents WHERE id = p_document AND deleted_at IS NULL FOR UPDATE;
    PERFORM public.fn_dms_raise_unless(FOUND, 'That document no longer exists.');
    r := public.fn_dms_document_rights(p_actor, p_document, p_base);
    PERFORM public.fn_dms_raise_unless(public.fn_dms_flag(r, 'edit'), 'You cannot edit this document.');
    PERFORM public.fn_dms_raise_unless(NOT EXISTS (
        SELECT 1 FROM public.dms_document_locks WHERE document_id = p_document AND expires_at > now() AND locked_by IS DISTINCT FROM p_actor
    ), 'Someone else has this document checked out.');

    v_ref := CASE
        WHEN p_reference_number IS NULL THEN d.reference_number
        ELSE nullif(left(trim(p_reference_number), 100), '')
    END;

    UPDATE public.dms_documents
    SET title = coalesce(nullif(trim(p_title), ''), title),
        reference_number = v_ref,
        updated_at = now()
    WHERE id = p_document;

    IF p_field_values IS NOT NULL THEN
        PERFORM public.fn_dms_write_field_values(p_document, d.folder_id, p_field_values);
    END IF;
    PERFORM public.fn_dms_audit(p_actor, 'DOCUMENT_EDITED', 'DOCUMENT', p_document,
        jsonb_build_object('title', p_title, 'reference_number', v_ref));
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_update_document(UUID, JSONB, UUID, TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_update_document(UUID, JSONB, UUID, TEXT, JSONB, TEXT) TO service_role;

-- 3. Update fn_dms_search to match reference_number
CREATE OR REPLACE FUNCTION public.fn_dms_search(p_user uuid, p_base jsonb, p_workspace uuid, p_filters jsonb, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS TABLE(document_id uuid, rank real, match_source text, total_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'auth'
AS $function$
DECLARE
    v_text TEXT := nullif(trim(coalesce(p_filters ->> 'q', p_filters ->> 'text', '')), '');
    v_tq tsquery := CASE WHEN v_text IS NOT NULL THEN websearch_to_tsquery('simple', v_text) END;
    v_like TEXT := CASE WHEN v_text IS NOT NULL THEN '%' || replace(replace(v_text, '%', '\%'), '_', '\_') || '%' END;
    v_folder UUID := nullif(p_filters ->> 'folder_id', '')::uuid;
    v_sub BOOLEAN := coalesce((p_filters ->> 'include_subfolders')::boolean, (p_filters ->> 'subfolders')::boolean, true);
    v_type UUID := nullif(p_filters ->> 'doc_type_id', '')::uuid;
    v_status TEXT := nullif(coalesce(p_filters ->> 'approval_status', p_filters ->> 'status'), '');
    v_from DATE := nullif(coalesce(p_filters ->> 'updated_from', p_filters ->> 'from'), '')::date;
    v_to DATE := nullif(coalesce(p_filters ->> 'updated_to', p_filters ->> 'to'), '')::date;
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
               OR d.reference_number ILIKE v_like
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
                   WHEN c.dv @@ v_tq OR EXISTS (SELECT 1 FROM public.dms_documents x WHERE x.id = c.id AND (x.title ILIKE v_like OR x.reference_number ILIKE v_like OR x.original_file_name ILIKE v_like)) THEN 'title'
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

REVOKE ALL ON FUNCTION public.fn_dms_search(UUID, JSONB, UUID, JSONB, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_search(UUID, JSONB, UUID, JSONB, INT, INT) TO service_role;
