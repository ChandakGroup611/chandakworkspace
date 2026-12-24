-- ============================================================================
-- Issue 2 & Issue 3: DMS QA Status Sync, Optional Document Number & Page Count
-- ============================================================================

-- 1. Store exact PDF/document page count on each uploaded version
ALTER TABLE public.dms_document_versions
  ADD COLUMN IF NOT EXISTS page_count INT;

-- 2. Make Document Number optional if configured in custom fields
UPDATE public.dms_field_definitions
SET is_required = false
WHERE lower(coalesce(field_key, '')) IN ('doc_no', 'document_no', 'document_number', 'doc_number')
   OR lower(coalesce(field_label, '')) IN ('document number', 'doc number', 'doc no', 'document no');

-- 3. Backfill missing dms_qc_approvals rows for any PENDING document
INSERT INTO public.dms_qc_approvals (document_id, version_no, status)
SELECT d.id, d.current_version_no, 'UNAPPROVED'
FROM public.dms_documents d
WHERE d.approval_status = 'PENDING'
  AND d.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.dms_qc_approvals q
    WHERE q.document_id = d.id AND q.version_no = d.current_version_no
  );

-- 4. Update custom field writer: accept UUID or field_key and never require document number
CREATE OR REPLACE FUNCTION public.fn_dms_write_field_values(p_document UUID, p_folder UUID, p_values JSONB)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    fd RECORD;
    v jsonb;
    v_txt TEXT;
    v_linked boolean;
    v_is_doc_no boolean;
BEGIN
    v_linked := EXISTS (SELECT 1 FROM public.dms_folder_field_groups WHERE folder_id = p_folder);
    FOR fd IN
        SELECT d.* FROM public.dms_field_definitions d
        WHERE d.deleted_at IS NULL
          AND (NOT v_linked OR d.field_group_id IN (SELECT field_group_id FROM public.dms_folder_field_groups WHERE folder_id = p_folder))
    LOOP
        v := coalesce(p_values -> fd.id::text, p_values -> fd.field_key);
        v_txt := nullif(trim(coalesce(v #>> '{}', '')), '');
        v_is_doc_no := lower(coalesce(fd.field_key, '')) IN ('doc_no', 'document_no', 'document_number', 'doc_number')
                       OR lower(coalesce(fd.field_label, '')) IN ('document number', 'doc number', 'doc no', 'document no');
        IF v_txt IS NULL THEN
            IF fd.is_required AND NOT v_is_doc_no AND v_linked THEN
                RAISE EXCEPTION '"%" is required.', fd.field_label USING ERRCODE = 'P0001';
            END IF;
            DELETE FROM public.dms_field_values WHERE document_id = p_document AND field_definition_id = fd.id;
            CONTINUE;
        END IF;
        IF upper(fd.data_type) = 'NUMBER' AND v_txt !~ '^-?[0-9]+(\.[0-9]+)?$' THEN
            RAISE EXCEPTION '"%" must be a number.', fd.field_label USING ERRCODE = 'P0001';
        ELSIF upper(fd.data_type) = 'DATE' AND v_txt !~ '^\d{4}-\d{2}-\d{2}$' THEN
            RAISE EXCEPTION '"%" must be a date.', fd.field_label USING ERRCODE = 'P0001';
        ELSIF upper(fd.data_type) = 'DROPDOWN' AND jsonb_array_length(coalesce(fd.dropdown_options, '[]'::jsonb)) > 0
              AND NOT (fd.dropdown_options ? v_txt) THEN
            RAISE EXCEPTION '"%" must be one of the listed options.', fd.field_label USING ERRCODE = 'P0001';
        END IF;
        INSERT INTO public.dms_field_values (document_id, field_definition_id, text_value, number_value, date_value, json_value)
        VALUES (p_document, fd.id,
                CASE WHEN upper(fd.data_type) IN ('TEXT', 'DROPDOWN') THEN v_txt END,
                CASE WHEN upper(fd.data_type) = 'NUMBER' THEN v_txt::numeric END,
                CASE WHEN upper(fd.data_type) = 'DATE' THEN v_txt::date END,
                CASE WHEN upper(fd.data_type) = 'BOOLEAN' THEN to_jsonb(v_txt IN ('true', '1', 'yes', 'Yes')) END)
        ON CONFLICT (document_id, field_definition_id) DO UPDATE
            SET text_value = EXCLUDED.text_value, number_value = EXCLUDED.number_value,
                date_value = EXCLUDED.date_value, json_value = EXCLUDED.json_value;
    END LOOP;
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_write_field_values(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_write_field_values(UUID, UUID, JSONB) TO service_role;

-- 5. Update document creation to record page_count and set folder qa_status = 'PENDING' when QC required
DROP FUNCTION IF EXISTS public.fn_dms_create_document(UUID, JSONB, UUID, UUID, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, JSONB, UUID[]);
CREATE OR REPLACE FUNCTION public.fn_dms_create_document(
    p_actor UUID, p_base JSONB, p_folder UUID, p_doc_type UUID, p_title TEXT,
    p_storage_key TEXT, p_file_name TEXT, p_size BIGINT, p_checksum TEXT, p_mime TEXT,
    p_ocr_text TEXT, p_field_values JSONB, p_master_record_ids UUID[], p_page_count INT DEFAULT NULL)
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

    INSERT INTO public.dms_documents (workspace_id, folder_id, doc_type_id, title, original_file_name, current_version_no, approval_status, created_by)
    VALUES (f.workspace_id, p_folder, p_doc_type, coalesce(nullif(trim(p_title), ''), p_file_name), p_file_name, 1, v_status, p_actor)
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
        jsonb_build_object('folder_id', p_folder, 'file_name', p_file_name, 'qc', v_status = 'PENDING', 'page_count', p_page_count));
    RETURN v_doc;
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_create_document(UUID, JSONB, UUID, UUID, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, JSONB, UUID[], INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_create_document(UUID, JSONB, UUID, UUID, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, JSONB, UUID[], INT) TO service_role;

-- 6. Update version addition to record page_count and reset folder qa_status when QC required
DROP FUNCTION IF EXISTS public.fn_dms_add_version(UUID, JSONB, UUID, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.fn_dms_add_version(
    p_actor UUID, p_base JSONB, p_document UUID, p_storage_key TEXT, p_file_name TEXT, p_size BIGINT,
    p_checksum TEXT, p_mime TEXT, p_change_note TEXT, p_ocr_text TEXT, p_page_count INT DEFAULT NULL)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    d RECORD;
    r jsonb;
    v_no INT;
    v_qc boolean;
BEGIN
    SELECT * INTO d FROM public.dms_documents WHERE id = p_document AND deleted_at IS NULL FOR UPDATE;
    PERFORM public.fn_dms_raise_unless(FOUND, 'That document no longer exists.');
    r := public.fn_dms_document_rights(p_actor, p_document, p_base);
    PERFORM public.fn_dms_raise_unless(public.fn_dms_flag(r, 'edit') OR public.fn_dms_flag(r, 'upload'),
        'You cannot add a version to this document.');
    PERFORM public.fn_dms_raise_unless(NOT EXISTS (
        SELECT 1 FROM public.dms_document_locks WHERE document_id = p_document AND expires_at > now() AND locked_by IS DISTINCT FROM p_actor
    ), 'Someone else has this document checked out.');
    PERFORM public.fn_dms_raise_unless(p_storage_key IS NOT NULL AND p_storage_key LIKE 'storage:%', 'The file was not stored.');
    PERFORM public.fn_dms_raise_unless(p_checksum ~ '^[0-9a-f]{64}$', 'The file checksum is missing.');
    PERFORM public.fn_dms_raise_unless(nullif(trim(coalesce(p_change_note, '')), '') IS NOT NULL, 'Say what changed in this version.');

    SELECT coalesce(max(version_no), 0) + 1 INTO v_no FROM public.dms_document_versions WHERE document_id = p_document;
    INSERT INTO public.dms_document_versions (document_id, version_no, storage_key, file_name, file_size_bytes, checksum_sha256, mime_type, ocr_extracted_text, uploaded_by, change_note, page_count)
    VALUES (p_document, v_no, p_storage_key, p_file_name, p_size, p_checksum, coalesce(p_mime, 'application/octet-stream'), nullif(p_ocr_text, ''), p_actor, trim(p_change_note), p_page_count);

    v_qc := coalesce((SELECT approval_required FROM public.dms_folders WHERE id = d.folder_id), true);
    UPDATE public.dms_documents
    SET current_version_no = v_no, original_file_name = p_file_name, updated_at = now(),
        approval_status = CASE WHEN v_qc THEN 'PENDING' ELSE 'APPROVED' END
    WHERE id = p_document;
    IF v_qc THEN
        INSERT INTO public.dms_qc_approvals (document_id, version_no, status) VALUES (p_document, v_no, 'UNAPPROVED')
        ON CONFLICT (document_id, version_no) DO NOTHING;
        UPDATE public.dms_folders
        SET qa_status = 'PENDING', qa_completed_at = NULL, qa_completed_by = NULL, updated_at = now()
        WHERE id = d.folder_id;
    END IF;

    DELETE FROM public.dms_document_locks WHERE document_id = p_document;
    PERFORM public.fn_dms_audit(p_actor, 'DOCUMENT_VERSION_ADDED', 'DOCUMENT', p_document,
        jsonb_build_object('version_no', v_no, 'file_name', p_file_name, 'note', p_change_note, 'page_count', p_page_count));
    RETURN v_no;
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_add_version(UUID, JSONB, UUID, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_add_version(UUID, JSONB, UUID, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, INT) TO service_role;

-- 7. Update QC decision RPC: handle missing QC row gracefully & advance folder qa_status ONLY on completion
CREATE OR REPLACE FUNCTION public.fn_dms_qc_decide(p_actor UUID, p_base JSONB, p_document UUID, p_version INT, p_status TEXT, p_comment TEXT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    d RECORD;
    q RECORD;
    v_uploader UUID;
BEGIN
    PERFORM public.fn_dms_raise_unless(p_status IN ('APPROVED', 'REJECTED'), 'Choose approve or reject.');
    SELECT * INTO d FROM public.dms_documents WHERE id = p_document AND deleted_at IS NULL FOR UPDATE;
    PERFORM public.fn_dms_raise_unless(FOUND, 'That document no longer exists.');
    PERFORM public.fn_dms_raise_unless(public.fn_dms_flag(public.fn_dms_document_rights(p_actor, p_document, p_base), 'qc'),
        'You are not a QC approver for this document.');
    PERFORM public.fn_dms_raise_unless(p_version = d.current_version_no, 'A newer version has been uploaded. Refresh and review that one.');

    SELECT * INTO q FROM public.dms_qc_approvals WHERE document_id = p_document AND version_no = p_version FOR UPDATE;
    IF NOT FOUND AND d.approval_status = 'PENDING' THEN
        INSERT INTO public.dms_qc_approvals (document_id, version_no, status)
        VALUES (p_document, p_version, 'UNAPPROVED')
        RETURNING * INTO q;
    END IF;
    PERFORM public.fn_dms_raise_unless(q.id IS NOT NULL AND q.status = 'UNAPPROVED', 'This version is not waiting for QC.');

    SELECT uploaded_by INTO v_uploader FROM public.dms_document_versions WHERE document_id = p_document AND version_no = p_version;
    PERFORM public.fn_dms_raise_unless(v_uploader IS DISTINCT FROM p_actor OR public.fn_dms_flag(p_base, 'admin'),
        'You cannot approve your own upload.');
    PERFORM public.fn_dms_raise_unless(p_status = 'APPROVED' OR length(trim(coalesce(p_comment, ''))) >= 5,
        'Give a reason when rejecting (at least 5 characters).');

    UPDATE public.dms_qc_approvals SET status = p_status, decided_by = p_actor, decided_at = now(), decision_comment = nullif(trim(p_comment), '')
    WHERE id = q.id;
    INSERT INTO public.dms_qc_events (qc_approval_id, action, actor_id, remarks)
    VALUES (q.id, p_status, p_actor, coalesce(nullif(trim(p_comment), ''), CASE WHEN p_status = 'APPROVED' THEN 'Approved' ELSE 'Rejected' END));
    UPDATE public.dms_documents SET approval_status = p_status, updated_at = now() WHERE id = p_document;

    IF p_status = 'APPROVED' THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.dms_documents x
            WHERE x.folder_id = d.folder_id AND x.deleted_at IS NULL AND x.approval_status = 'PENDING'
        ) THEN
            UPDATE public.dms_folders
            SET qa_status = 'COMPLETED', qa_completed_at = now(), qa_completed_by = p_actor, updated_at = now()
            WHERE id = d.folder_id AND coalesce(approval_required, false);
        END IF;
    ELSE
        UPDATE public.dms_folders
        SET qa_status = 'PENDING', qa_completed_at = NULL, qa_completed_by = NULL, updated_at = now()
        WHERE id = d.folder_id AND coalesce(approval_required, false);
    END IF;

    PERFORM public.fn_dms_audit(p_actor, 'DOCUMENT_QC_' || p_status, 'DOCUMENT', p_document,
        jsonb_build_object('version_no', p_version, 'comment', p_comment));
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_qc_decide(UUID, JSONB, UUID, INT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_qc_decide(UUID, JSONB, UUID, INT, TEXT, TEXT) TO service_role;
