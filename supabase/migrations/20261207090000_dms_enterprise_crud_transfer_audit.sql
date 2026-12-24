-- =============================================================================
-- Enterprise DMS Upgrade: Folder Color, Materialized Path Cascade Rename,
-- Subtree Transfer, Dependency-Safe Share Revocation/Cleanup & Audit Indexes
-- =============================================================================

-- 1. Add folder color & materialized human display_path
ALTER TABLE public.dms_folders
    ADD COLUMN IF NOT EXISTS color_token TEXT,
    ADD COLUMN IF NOT EXISTS display_path TEXT;

CREATE INDEX IF NOT EXISTS idx_dms_audit_logs_entity_time
    ON public.dms_audit_logs (entity_id, created_at DESC);

-- Helper to rebuild human-readable display_path across a folder subtree
CREATE OR REPLACE FUNCTION public.fn_dms_rebuild_display_paths(p_root UUID DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    WITH RECURSIVE tree AS (
        SELECT
            f.id,
            f.parent_id,
            CASE
                WHEN f.parent_id IS NULL THEN f.name::text
                ELSE coalesce(
                    (SELECT p.display_path || ' / ' || f.name::text FROM public.dms_folders p WHERE p.id = f.parent_id),
                    f.name::text
                )
            END AS calc_path
        FROM public.dms_folders f
        WHERE (p_root IS NULL AND f.parent_id IS NULL)
           OR (p_root IS NOT NULL AND f.id = p_root)
        UNION ALL
        SELECT
            c.id,
            c.parent_id,
            t.calc_path || ' / ' || c.name::text AS calc_path
        FROM public.dms_folders c
        JOIN tree t ON c.parent_id = t.id
    )
    UPDATE public.dms_folders df
    SET display_path = tree.calc_path
    FROM tree
    WHERE df.id = tree.id
      AND df.display_path IS DISTINCT FROM tree.calc_path;
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_rebuild_display_paths(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_rebuild_display_paths(UUID) TO service_role;

-- Backfill display_path across existing folder hierarchy
SELECT public.fn_dms_rebuild_display_paths(NULL);

-- 2. Upgrade fn_dms_create_folder to support optional color_token + populate display_path
DROP FUNCTION IF EXISTS public.fn_dms_create_folder(UUID, JSONB, UUID, TEXT, BOOLEAN, BOOLEAN, UUID);
DROP FUNCTION IF EXISTS public.fn_dms_create_folder(UUID, JSONB, UUID, TEXT, BOOLEAN, BOOLEAN, UUID, TEXT);

CREATE OR REPLACE FUNCTION public.fn_dms_create_folder(
    p_actor UUID,
    p_base JSONB,
    p_parent UUID,
    p_name TEXT,
    p_approval_required BOOLEAN,
    p_inherit_permissions BOOLEAN DEFAULT true,
    p_qa_assignee UUID DEFAULT NULL,
    p_color_token TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    p RECORD;
    v_label TEXT;
    v_path ltree;
    v_display_path TEXT;
    v_id UUID;
    v_req boolean := coalesce(p_approval_required, true);
    v_color TEXT := nullif(lower(trim(coalesce(p_color_token, ''))), '');
BEGIN
    PERFORM public.fn_dms_raise_unless(length(trim(coalesce(p_name, ''))) BETWEEN 1 AND 255, 'Give the folder a name.');
    SELECT id, workspace_id, path, display_path, name INTO p FROM public.dms_folders WHERE id = p_parent AND deleted_at IS NULL;
    PERFORM public.fn_dms_raise_unless(FOUND, 'Choose the parent folder.');
    PERFORM public.fn_dms_raise_unless(
        public.fn_dms_flag(public.fn_dms_folder_rights(p_actor, p_parent, p_base), 'admin')
        OR public.fn_dms_flag(public.fn_dms_folder_rights(p_actor, p_parent, p_base), 'create_folder'),
        'You cannot create folders here.');
    PERFORM public.fn_dms_raise_unless(NOT EXISTS (
        SELECT 1 FROM public.dms_folders WHERE parent_id = p_parent AND deleted_at IS NULL AND lower(name) = lower(trim(p_name))
    ), 'A folder with that name already exists here.');

    v_label := left(coalesce(nullif(trim(both '_' from regexp_replace(lower(trim(p_name)), '[^a-z0-9_]+', '_', 'g')), ''), 'folder'), 40)
               || '_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    v_path := p.path || text2ltree(v_label);
    v_display_path := coalesce(nullif(p.display_path, ''), p.name::text) || ' / ' || trim(p_name);

    INSERT INTO public.dms_folders (
        workspace_id, parent_id, name, path, display_path, color_token,
        approval_required, inherit_permissions, qa_assignee_id, qa_status, created_by
    )
    VALUES (
        p.workspace_id, p_parent, trim(p_name), v_path, v_display_path, v_color,
        v_req, coalesce(p_inherit_permissions, true),
        p_qa_assignee, CASE WHEN v_req THEN 'PENDING' ELSE 'NOT_REQUIRED' END, p_actor
    )
    RETURNING id INTO v_id;

    IF NOT public.fn_dms_flag(p_base, 'admin') THEN
        INSERT INTO public.dms_folder_permissions (
            folder_id, user_id, can_view, can_upload, can_download, can_delete, can_manage
        ) VALUES (
            v_id, p_actor, true, true, true, true, true
        )
        ON CONFLICT DO NOTHING;
    END IF;

    PERFORM public.fn_dms_audit(p_actor, 'FOLDER_CREATED', 'FOLDER', v_id, jsonb_build_object(
        'name', trim(p_name),
        'parent', p_parent,
        'display_path', v_display_path,
        'color_token', v_color,
        'inherit_permissions', coalesce(p_inherit_permissions, true),
        'qa_assignee_id', p_qa_assignee
    ));
    RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_create_folder(UUID, JSONB, UUID, TEXT, BOOLEAN, BOOLEAN, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_create_folder(UUID, JSONB, UUID, TEXT, BOOLEAN, BOOLEAN, UUID, TEXT) TO service_role;

-- 3. Upgrade fn_dms_update_folder to support color_token AND atomic descendant path + display_path propagation on rename
DROP FUNCTION IF EXISTS public.fn_dms_update_folder(UUID, JSONB, UUID, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.fn_dms_update_folder(UUID, JSONB, UUID, TEXT, BOOLEAN, TEXT);

CREATE OR REPLACE FUNCTION public.fn_dms_update_folder(
    p_actor UUID,
    p_base JSONB,
    p_folder UUID,
    p_name TEXT,
    p_approval_required BOOLEAN,
    p_color_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    f RECORD;
    v_clean_name TEXT := nullif(trim(coalesce(p_name, '')), '');
    v_old_path ltree;
    v_new_path ltree;
    v_new_label TEXT;
    v_renamed boolean := false;
    v_children_updated INT := 0;
    v_next_color TEXT;
BEGIN
    SELECT * INTO f FROM public.dms_folders WHERE id = p_folder AND deleted_at IS NULL FOR UPDATE;
    PERFORM public.fn_dms_raise_unless(FOUND, 'That folder no longer exists.');
    PERFORM public.fn_dms_raise_unless(
        public.fn_dms_flag(p_base, 'admin') OR public.fn_dms_flag(public.fn_dms_folder_rights(p_actor, p_folder, p_base), 'manage'),
        'You cannot change this folder.');

    IF v_clean_name IS NOT NULL AND v_clean_name <> f.name THEN
        PERFORM public.fn_dms_raise_unless(length(v_clean_name) <= 255, 'Folder name is too long.');
        IF lower(v_clean_name) <> lower(f.name) THEN
            PERFORM public.fn_dms_raise_unless(NOT EXISTS (
                SELECT 1 FROM public.dms_folders
                WHERE parent_id IS NOT DISTINCT FROM f.parent_id
                  AND id <> p_folder
                  AND deleted_at IS NULL
                  AND lower(name) = lower(v_clean_name)
            ), 'A folder with that name already exists here.');
        END IF;
        v_renamed := true;
    END IF;

    v_next_color := CASE
        WHEN p_color_token = '__CLEAR__' THEN NULL
        WHEN nullif(trim(coalesce(p_color_token, '')), '') IS NOT NULL THEN lower(trim(p_color_token))
        ELSE f.color_token
    END;

    v_old_path := f.path;
    v_new_path := f.path;

    IF v_renamed THEN
        v_new_label := left(coalesce(nullif(trim(both '_' from regexp_replace(lower(v_clean_name), '[^a-z0-9_]+', '_', 'g')), ''), 'folder'), 40)
                       || '_' || substr(replace(f.id::text, '-', ''), 1, 6);
        IF nlevel(v_old_path) > 1 THEN
            v_new_path := subpath(v_old_path, 0, nlevel(v_old_path) - 1) || text2ltree(v_new_label);
        ELSE
            v_new_path := text2ltree(v_new_label);
        END IF;

        -- Propagate updated ltree path across folder AND all descendants
        WITH updated_nodes AS (
            UPDATE public.dms_folders
            SET
                name = CASE WHEN id = p_folder THEN v_clean_name ELSE name END,
                approval_required = CASE WHEN id = p_folder THEN coalesce(p_approval_required, approval_required) ELSE approval_required END,
                color_token = CASE WHEN id = p_folder THEN v_next_color ELSE color_token END,
                path = CASE
                    WHEN id = p_folder THEN v_new_path
                    WHEN nlevel(path) > nlevel(v_old_path) THEN v_new_path || subpath(path, nlevel(v_old_path))
                    ELSE path
                END,
                updated_at = now()
            WHERE path <@ v_old_path
            RETURNING id
        )
        SELECT count(*) INTO v_children_updated FROM updated_nodes WHERE id <> p_folder;

        PERFORM public.fn_dms_rebuild_display_paths(p_folder);
    ELSE
        UPDATE public.dms_folders
        SET approval_required = coalesce(p_approval_required, approval_required),
            color_token = v_next_color,
            updated_at = now()
        WHERE id = p_folder;
    END IF;

    PERFORM public.fn_dms_audit(
        p_actor,
        CASE WHEN v_renamed THEN 'FOLDER_RENAMED' ELSE 'FOLDER_UPDATED' END,
        'FOLDER',
        p_folder,
        jsonb_build_object(
            'old_name', f.name,
            'new_name', coalesce(v_clean_name, f.name),
            'propagated_children', v_children_updated,
            'color_token', v_next_color,
            'approval_required', coalesce(p_approval_required, f.approval_required)
        )
    );

    RETURN jsonb_build_object(
        'renamed', v_renamed,
        'old_name', f.name,
        'new_name', coalesce(v_clean_name, f.name),
        'propagated_children', v_children_updated
    );
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_update_folder(UUID, JSONB, UUID, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_update_folder(UUID, JSONB, UUID, TEXT, BOOLEAN, TEXT) TO service_role;

-- 4. New RPC: Atomic Subtree Folder Transfer (re-parents folder + rewrites all child paths & display_paths)
CREATE OR REPLACE FUNCTION public.fn_dms_transfer_folder(
    p_actor UUID,
    p_base JSONB,
    p_folder UUID,
    p_target_parent UUID,
    p_permission_mode TEXT DEFAULT 'INHERIT_TARGET'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    f RECORD;
    t RECORD;
    v_old_path ltree;
    v_leaf TEXT;
    v_new_path ltree;
    v_children_moved INT := 0;
    v_docs_inside INT := 0;
    v_mode TEXT := CASE WHEN upper(coalesce(p_permission_mode, '')) = 'KEEP_EXISTING' THEN 'KEEP_EXISTING' ELSE 'INHERIT_TARGET' END;
BEGIN
    SELECT * INTO f FROM public.dms_folders WHERE id = p_folder AND deleted_at IS NULL FOR UPDATE;
    PERFORM public.fn_dms_raise_unless(FOUND, 'Source folder no longer exists.');
    PERFORM public.fn_dms_raise_unless(f.parent_id IS NOT NULL, 'The root archive folder cannot be transferred.');

    SELECT * INTO t FROM public.dms_folders WHERE id = p_target_parent AND deleted_at IS NULL FOR UPDATE;
    PERFORM public.fn_dms_raise_unless(FOUND, 'Destination parent folder was not found.');
    PERFORM public.fn_dms_raise_unless(f.workspace_id = t.workspace_id, 'Folders can only be transferred within the same DMS workspace.');
    PERFORM public.fn_dms_raise_unless(f.parent_id IS DISTINCT FROM t.id, 'Folder is already inside the selected destination.');
    PERFORM public.fn_dms_raise_unless(NOT (t.path <@ f.path), 'Cannot transfer a folder into itself or one of its own subfolders.');

    -- Enforce both source manage/admin AND destination create_folder/admin rights
    PERFORM public.fn_dms_raise_unless(
        public.fn_dms_flag(p_base, 'admin')
        OR public.fn_dms_flag(public.fn_dms_folder_rights(p_actor, p_folder, p_base), 'manage'),
        'You do not have permission to move this source folder.');
    PERFORM public.fn_dms_raise_unless(
        public.fn_dms_flag(p_base, 'admin')
        OR public.fn_dms_flag(public.fn_dms_folder_rights(p_actor, p_target_parent, p_base), 'create_folder'),
        'You do not have permission to create or receive folders in the destination.');

    PERFORM public.fn_dms_raise_unless(NOT EXISTS (
        SELECT 1 FROM public.dms_folders
        WHERE parent_id = t.id AND deleted_at IS NULL AND id <> f.id AND lower(name) = lower(f.name)
    ), 'A folder with this name already exists in the destination.');

    v_old_path := f.path;
    v_leaf := subpath(v_old_path, nlevel(v_old_path) - 1, 1)::text;
    v_new_path := t.path || text2ltree(v_leaf);

    IF EXISTS (SELECT 1 FROM public.dms_folders WHERE path = v_new_path AND id <> f.id) THEN
        v_leaf := left(v_leaf, 35) || '_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
        v_new_path := t.path || text2ltree(v_leaf);
    END IF;

    WITH moved_nodes AS (
        UPDATE public.dms_folders
        SET
            parent_id = CASE WHEN id = p_folder THEN t.id ELSE parent_id END,
            inherit_permissions = CASE
                WHEN id = p_folder AND v_mode = 'INHERIT_TARGET' THEN true
                ELSE inherit_permissions
            END,
            path = CASE
                WHEN id = p_folder THEN v_new_path
                WHEN nlevel(path) > nlevel(v_old_path) THEN v_new_path || subpath(path, nlevel(v_old_path))
                ELSE path
            END,
            updated_at = now()
        WHERE path <@ v_old_path
        RETURNING id
    )
    SELECT count(*) INTO v_children_moved FROM moved_nodes WHERE id <> p_folder;

    IF v_mode = 'INHERIT_TARGET' THEN
        DELETE FROM public.dms_folder_permissions WHERE folder_id = p_folder;
    END IF;

    PERFORM public.fn_dms_rebuild_display_paths(p_folder);

    SELECT count(*) INTO v_docs_inside
    FROM public.dms_documents d
    JOIN public.dms_folders df ON df.id = d.folder_id
    WHERE df.path <@ v_new_path AND d.deleted_at IS NULL;

    PERFORM public.fn_dms_audit(p_actor, 'FOLDER_TRANSFERRED', 'FOLDER', p_folder, jsonb_build_object(
        'folder_name', f.name,
        'from_parent_id', f.parent_id,
        'to_parent_id', t.id,
        'from_display_path', f.display_path,
        'to_display_path', coalesce(t.display_path, t.name::text) || ' / ' || f.name,
        'propagated_subfolders', v_children_moved,
        'documents_moved', v_docs_inside,
        'permission_mode', v_mode
    ));

    RETURN jsonb_build_object(
        'folder_id', p_folder,
        'folder_name', f.name,
        'propagated_subfolders', v_children_moved,
        'documents_moved', v_docs_inside,
        'permission_mode', v_mode
    );
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_transfer_folder(UUID, JSONB, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_transfer_folder(UUID, JSONB, UUID, UUID, TEXT) TO service_role;

-- 5. Auto-revoke orphaned external share links when documents are soft-deleted or purged
CREATE OR REPLACE FUNCTION public.fn_dms_auto_revoke_orphan_shares(p_actor UUID, p_document UUID, p_reason TEXT)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_revoked INT := 0;
    s_rec RECORD;
BEGIN
    FOR s_rec IN
        SELECT s.id
        FROM public.dms_shares s
        JOIN public.dms_share_items si ON si.share_id = s.id
        WHERE si.document_id = p_document
          AND NOT s.is_revoked
          AND NOT EXISTS (
              SELECT 1
              FROM public.dms_share_items si2
              JOIN public.dms_documents d2 ON d2.id = si2.document_id
              WHERE si2.share_id = s.id
                AND d2.deleted_at IS NULL
                AND d2.purged_at IS NULL
          )
        FOR UPDATE OF s
    LOOP
        UPDATE public.dms_shares
        SET is_revoked = true,
            revoked_at = now(),
            revoked_by = p_actor,
            revoked_reason = coalesce(nullif(trim(p_reason), ''), 'Source document deleted')
        WHERE id = s_rec.id;

        UPDATE public.dms_share_devices
        SET expires_at = now()
        WHERE share_id = s_rec.id AND expires_at > now();

        PERFORM public.fn_dms_audit(p_actor, 'SHARE_AUTO_REVOKED', 'SHARE', s_rec.id, jsonb_build_object(
            'reason', coalesce(p_reason, 'Source document deleted'),
            'document_id', p_document
        ));
        v_revoked := v_revoked + 1;
    END LOOP;

    RETURN v_revoked;
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_auto_revoke_orphan_shares(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_auto_revoke_orphan_shares(UUID, UUID, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.fn_dms_delete_document(p_actor UUID, p_base JSONB, p_document UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    d RECORD;
BEGIN
    SELECT * INTO d FROM public.dms_documents WHERE id = p_document AND deleted_at IS NULL FOR UPDATE;
    PERFORM public.fn_dms_raise_unless(FOUND, 'That document is already deleted.');
    PERFORM public.fn_dms_raise_unless(public.fn_dms_flag(public.fn_dms_document_rights(p_actor, p_document, p_base), 'delete'),
        'You cannot delete this document.');
    PERFORM public.fn_dms_raise_unless(NOT EXISTS (
        SELECT 1 FROM public.dms_document_locks WHERE document_id = p_document AND expires_at > now() AND locked_by IS DISTINCT FROM p_actor
    ), 'Someone else has this document checked out.');

    UPDATE public.dms_documents SET deleted_at = now(), deleted_by = p_actor WHERE id = p_document;
    DELETE FROM public.dms_document_locks WHERE document_id = p_document;
    INSERT INTO public.dms_recycle_bin (workspace_id, entity_type, entity_id, deleted_by)
    VALUES (d.workspace_id, 'DOCUMENT', p_document, p_actor);

    PERFORM public.fn_dms_auto_revoke_orphan_shares(p_actor, p_document, 'Source document moved to recycle bin');
    PERFORM public.fn_dms_audit(p_actor, 'DOCUMENT_DELETED', 'DOCUMENT', p_document, jsonb_build_object('title', d.title, 'folder_id', d.folder_id));
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_delete_document(UUID, JSONB, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_delete_document(UUID, JSONB, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.fn_dms_purge_document(p_actor UUID, p_base JSONB, p_document UUID, p_reason TEXT)
RETURNS TEXT[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    d RECORD;
    v_keys TEXT[];
BEGIN
    SELECT * INTO d FROM public.dms_documents WHERE id = p_document AND deleted_at IS NOT NULL AND purged_at IS NULL FOR UPDATE;
    PERFORM public.fn_dms_raise_unless(FOUND, 'Only documents in the recycle bin can be purged.');
    PERFORM public.fn_dms_raise_unless(public.fn_dms_flag(public.fn_dms_document_rights(p_actor, p_document, p_base), 'purge'),
        'You do not have the right to purge documents.');
    PERFORM public.fn_dms_raise_unless(length(trim(coalesce(p_reason, ''))) >= 5, 'Give a reason for purging (at least 5 characters).');

    SELECT array_agg(storage_key) INTO v_keys FROM public.dms_document_versions WHERE document_id = p_document;
    UPDATE public.dms_documents SET purged_at = now() WHERE id = p_document;
    UPDATE public.dms_document_versions SET storage_key = 'purged:', ocr_extracted_text = NULL WHERE document_id = p_document;
    DELETE FROM public.dms_document_folder_tags WHERE document_id = p_document;
    UPDATE public.dms_recycle_bin SET is_purged = true, purge_reason = trim(p_reason), purged_by = p_actor, purged_at = now()
    WHERE entity_type = 'DOCUMENT' AND entity_id = p_document AND restored_at IS NULL;

    PERFORM public.fn_dms_auto_revoke_orphan_shares(p_actor, p_document, 'Source document permanently purged');
    PERFORM public.fn_dms_audit(p_actor, 'DOCUMENT_PURGED', 'DOCUMENT', p_document,
        jsonb_build_object('title', d.title, 'folder_id', d.folder_id, 'reason', trim(p_reason), 'files', coalesce(array_length(v_keys, 1), 0)));
    RETURN coalesce(v_keys, '{}');
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_purge_document(UUID, JSONB, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_purge_document(UUID, JSONB, UUID, TEXT) TO service_role;

-- 6. New RPC: Permanently delete inactive / revoked / expired / orphaned Share Link history
CREATE OR REPLACE FUNCTION public.fn_dms_delete_share_history(
    p_actor UUID,
    p_base JSONB,
    p_share_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_id UUID;
    v_deleted UUID[] := '{}';
    v_skipped INT := 0;
    s RECORD;
    v_is_admin boolean := public.fn_dms_flag(p_base, 'admin');
    v_has_live_docs boolean := false;
BEGIN
    FOREACH v_id IN ARRAY coalesce(p_share_ids, '{}') LOOP
        SELECT * INTO s FROM public.dms_shares WHERE id = v_id FOR UPDATE;
        IF NOT FOUND THEN
            v_skipped := v_skipped + 1;
            CONTINUE;
        END IF;

        IF NOT (v_is_admin OR s.created_by IS NOT DISTINCT FROM p_actor) THEN
            v_skipped := v_skipped + 1;
            CONTINUE;
        END IF;

        SELECT EXISTS (
            SELECT 1
            FROM public.dms_share_items si
            JOIN public.dms_documents d ON d.id = si.document_id
            WHERE si.share_id = v_id AND d.deleted_at IS NULL AND d.purged_at IS NULL
        ) INTO v_has_live_docs;

        -- Prevent deleting history of a currently active, non-expired link with live docs; must revoke first
        IF NOT s.is_revoked AND s.expires_at > now() AND v_has_live_docs THEN
            v_skipped := v_skipped + 1;
            CONTINUE;
        END IF;

        DELETE FROM public.dms_share_otps WHERE share_id = v_id;
        DELETE FROM public.dms_share_access_attempts WHERE share_id = v_id;
        DELETE FROM public.dms_share_devices WHERE share_id = v_id;
        DELETE FROM public.dms_share_items WHERE share_id = v_id;
        DELETE FROM public.core_module_settings WHERE module_key = 'dms_share_meta' AND key = v_id::text;
        DELETE FROM public.dms_shares WHERE id = v_id;

        PERFORM public.fn_dms_audit(p_actor, 'SHARE_HISTORY_DELETED', 'SHARE', v_id, jsonb_build_object(
            'recipient', s.recipient_email,
            'title', s.title
        ));
        v_deleted := array_append(v_deleted, v_id);
    END LOOP;

    RETURN jsonb_build_object(
        'deleted_count', coalesce(array_length(v_deleted, 1), 0),
        'skipped_count', v_skipped,
        'deleted_ids', to_jsonb(v_deleted)
    );
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_delete_share_history(UUID, JSONB, UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_delete_share_history(UUID, JSONB, UUID[]) TO service_role;
