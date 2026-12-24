-- ============================================================================
-- Issue 6 & Issue 2: DMS Closed-by-Default Folder Access + Folder QA Status/Assignee
-- ============================================================================

-- 1. Folder-level QC right on folder permission rows
ALTER TABLE public.dms_folder_permissions
  ADD COLUMN IF NOT EXISTS can_qc BOOLEAN NOT NULL DEFAULT false;

-- 2. Folder-level QA assignment & completion tracking (distinct from assignment)
ALTER TABLE public.dms_folders
  ADD COLUMN IF NOT EXISTS qa_assignee_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS qa_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
  ADD COLUMN IF NOT EXISTS qa_completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS qa_completed_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL;

DO $$
BEGIN
  ALTER TABLE public.dms_folders DROP CONSTRAINT IF EXISTS chk_dms_folders_qa_status;
  ALTER TABLE public.dms_folders
    ADD CONSTRAINT chk_dms_folders_qa_status
    CHECK (qa_status IN ('NOT_REQUIRED', 'PENDING', 'COMPLETED'));
END $$;

UPDATE public.dms_folders f
SET qa_status = CASE
  WHEN NOT coalesce(f.approval_required, false) THEN 'NOT_REQUIRED'
  WHEN EXISTS (
    SELECT 1 FROM public.dms_documents d
    WHERE d.folder_id = f.id AND d.deleted_at IS NULL AND d.approval_status = 'PENDING'
  ) THEN 'PENDING'
  WHEN EXISTS (
    SELECT 1 FROM public.dms_documents d
    WHERE d.folder_id = f.id AND d.deleted_at IS NULL AND d.approval_status = 'APPROVED'
  ) THEN 'COMPLETED'
  ELSE 'PENDING'
END;

-- 3. Layer 1/2 workspace rights: honor QC_APPROVERS DMS group membership for QC actions
CREATE OR REPLACE FUNCTION public.fn_dms_workspace_rights(p_user UUID, p_workspace UUID, p_base JSONB)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_groups UUID[];
    v_in_qc_group boolean := false;
    r RECORD;
BEGIN
    IF public.fn_dms_flag(p_base, 'admin') THEN RETURN public.fn_dms_all_rights(); END IF;
    IF NOT EXISTS (SELECT 1 FROM public.dms_workspaces w WHERE w.id = p_workspace AND coalesce(w.is_active, true) AND w.deleted_at IS NULL) THEN
        RETURN public.fn_dms_no_rights();
    END IF;

    IF EXISTS (SELECT 1 FROM public.dms_workspace_members WHERE workspace_id = p_workspace)
       AND NOT EXISTS (
           SELECT 1 FROM public.dms_workspace_members
           WHERE workspace_id = p_workspace AND user_id = p_user AND coalesce(is_active, true)
             AND (access_start_at IS NULL OR access_start_at <= now())
             AND (access_end_at IS NULL OR access_end_at > now())
       ) THEN
        RETURN public.fn_dms_no_rights();
    END IF;

    v_groups := public.fn_dms_user_groups(p_user, p_workspace);
    SELECT EXISTS (
      SELECT 1 FROM public.dms_groups g
      WHERE g.id = ANY (v_groups)
        AND g.deleted_at IS NULL
        AND coalesce(g.is_active, true)
        AND upper(coalesce(g.code, '')) = 'QC_APPROVERS'
    ) INTO v_in_qc_group;

    SELECT count(*) AS n, bool_or(can_view) AS v, bool_or(can_create) AS c, bool_or(can_modify) AS m,
           bool_or(can_delete) AS d, bool_or(can_purge) AS p, bool_or(can_export) AS e
    INTO r
    FROM public.dms_group_rights
    WHERE group_id = ANY (v_groups) AND upper(module_code) = 'DMS';

    IF r.n = 0 THEN
        RETURN public.fn_dms_no_rights() || jsonb_build_object(
            'view', public.fn_dms_flag(p_base, 'view'),
            'upload', public.fn_dms_flag(p_base, 'create'),
            'edit', public.fn_dms_flag(p_base, 'modify'),
            'download', public.fn_dms_flag(p_base, 'view'),
            'print', public.fn_dms_flag(p_base, 'view'),
            'email', public.fn_dms_flag(p_base, 'export'),
            'delete', public.fn_dms_flag(p_base, 'delete'),
            'purge', public.fn_dms_flag(p_base, 'purge'),
            'export', public.fn_dms_flag(p_base, 'export'),
            'qc', public.fn_dms_flag(p_base, 'qc') OR v_in_qc_group);
    END IF;

    RETURN public.fn_dms_no_rights() || jsonb_build_object(
        'view', coalesce(r.v, false),
        'upload', coalesce(r.v and r.c, false),
        'edit', coalesce(r.v and r.m, false),
        'download', coalesce(r.v, false),
        'print', coalesce(r.v, false),
        'email', coalesce(r.v and r.e, false),
        'delete', coalesce(r.v and r.d, false),
        'purge', coalesce(r.v and r.p, false),
        'export', coalesce(r.v and r.e, false),
        'qc', public.fn_dms_flag(p_base, 'qc') OR v_in_qc_group);
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_workspace_rights(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_workspace_rights(UUID, UUID, JSONB) TO service_role;

-- 4. Layer 3 folder rights: CLOSED-BY-DEFAULT for non-admins + folder-level QA support
CREATE OR REPLACE FUNCTION public.fn_dms_folder_rights(p_user UUID, p_folder UUID, p_base JSONB)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    f RECORD;
    ws jsonb;
    v_chain UUID[];
    v_groups UUID[];
    v_depts UUID[];
    v_role TEXT;
    v_email TEXT;
    g_v boolean := false;
    g_u boolean := false;
    g_d boolean := false;
    g_x boolean := false;
    g_m boolean := false;
    g_qc boolean := false;
    v_is_qa_assignee boolean := false;
BEGIN
    SELECT id, workspace_id, path, deleted_at, qa_assignee_id INTO f FROM public.dms_folders WHERE id = p_folder;
    IF NOT FOUND OR f.deleted_at IS NOT NULL THEN RETURN public.fn_dms_no_rights(); END IF;

    ws := public.fn_dms_workspace_rights(p_user, f.workspace_id, p_base);
    IF public.fn_dms_flag(ws, 'admin') THEN RETURN ws || jsonb_build_object('create_folder', true, 'restricted', true); END IF;
    IF NOT public.fn_dms_flag(ws, 'view') THEN RETURN public.fn_dms_no_rights(); END IF;

    v_is_qa_assignee := (f.qa_assignee_id IS NOT DISTINCT FROM p_user);

    WITH anc AS (
        SELECT a.id, a.inherit_permissions, nlevel(a.path) AS lvl
        FROM public.dms_folders a
        WHERE a.workspace_id = f.workspace_id AND a.path @> f.path AND a.deleted_at IS NULL
    ), cut AS (
        SELECT max(lvl) AS lvl FROM anc WHERE inherit_permissions = false
    )
    SELECT array_agg(anc.id)
    INTO v_chain
    FROM anc, cut
    WHERE cut.lvl IS NULL OR anc.lvl >= cut.lvl;

    v_groups := public.fn_dms_user_groups(p_user, f.workspace_id);
    v_depts := public.fn_dms_user_departments(p_user);
    SELECT upper(design_role) INTO v_role FROM public.design_user_access WHERE user_id = p_user;
    SELECT lower(email) INTO v_email FROM auth.users WHERE id = p_user;

    SELECT coalesce(bool_or(can_view), false),
           coalesce(bool_or(can_upload), false),
           coalesce(bool_or(can_download), false),
           coalesce(bool_or(can_delete), false),
           coalesce(bool_or(can_manage), false),
           coalesce(bool_or(can_qc), false)
    INTO g_v, g_u, g_d, g_x, g_m, g_qc
    FROM public.dms_folder_permissions
    WHERE folder_id = ANY (v_chain)
      AND (user_id = p_user
           OR group_id = ANY (v_groups)
           OR department_id = ANY (v_depts)
           OR (user_id IS NULL AND group_id IS NULL AND department_id IS NULL AND user_email IS NOT NULL AND lower(user_email) = v_email)
           OR (user_id IS NULL AND group_id IS NULL AND department_id IS NULL AND user_email IS NULL AND role_code IS NOT NULL AND upper(role_code) = v_role));

    -- Closed by default: non-admin users must hold an explicit folder/inherited grant or QA assignment
    IF NOT (g_v OR g_m OR g_qc OR v_is_qa_assignee) THEN
        RETURN public.fn_dms_no_rights();
    END IF;

    RETURN ws || jsonb_build_object(
        'view', true,
        'upload',   public.fn_dms_flag(ws, 'upload')   AND (g_u OR g_m),
        'edit',     public.fn_dms_flag(ws, 'edit')     AND (g_u OR g_m),
        'download', public.fn_dms_flag(ws, 'download') AND (g_d OR g_m OR g_qc OR v_is_qa_assignee),
        'print',    public.fn_dms_flag(ws, 'print')    AND (g_d OR g_m OR g_qc OR v_is_qa_assignee),
        'email',    public.fn_dms_flag(ws, 'email')    AND (g_d OR g_m OR g_qc OR v_is_qa_assignee),
        'delete',   public.fn_dms_flag(ws, 'delete')   AND (g_x OR g_m),
        'manage',   g_m,
        'qc',       public.fn_dms_flag(ws, 'qc') OR g_qc OR v_is_qa_assignee,
        'create_folder', g_m OR (public.fn_dms_flag(p_base, 'masters') AND (g_v OR g_m)),
        'restricted', true);
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_folder_rights(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_folder_rights(UUID, UUID, JSONB) TO service_role;

-- 5. Folder permissions setter: persist can_qc flag
CREATE OR REPLACE FUNCTION public.fn_dms_set_folder_permissions(p_actor UUID, p_base JSONB, p_folder UUID, p_inherit BOOLEAN, p_grants JSONB)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    g jsonb;
BEGIN
    PERFORM public.fn_dms_raise_unless(EXISTS (SELECT 1 FROM public.dms_folders WHERE id = p_folder AND deleted_at IS NULL), 'That folder no longer exists.');
    PERFORM public.fn_dms_raise_unless(
        public.fn_dms_flag(p_base, 'admin') OR public.fn_dms_flag(public.fn_dms_folder_rights(p_actor, p_folder, p_base), 'manage'),
        'You cannot manage access to this folder.');
    PERFORM public.fn_dms_raise_unless(coalesce(p_inherit, true) OR jsonb_array_length(coalesce(p_grants, '[]'::jsonb)) > 0,
        'A folder that does not inherit access needs at least one user, group, department, or role.');

    UPDATE public.dms_folders SET inherit_permissions = coalesce(p_inherit, true), updated_at = now() WHERE id = p_folder;
    DELETE FROM public.dms_folder_permissions WHERE folder_id = p_folder;
    FOR g IN SELECT * FROM jsonb_array_elements(coalesce(p_grants, '[]'::jsonb)) LOOP
        PERFORM public.fn_dms_raise_unless(
            nullif(g ->> 'user_id', '') IS NOT NULL
            OR nullif(g ->> 'group_id', '') IS NOT NULL
            OR nullif(g ->> 'department_id', '') IS NOT NULL
            OR nullif(g ->> 'user_email', '') IS NOT NULL
            OR nullif(g ->> 'role_code', '') IS NOT NULL,
            'Each access row needs a user, group, department, or role.');
        INSERT INTO public.dms_folder_permissions (
            folder_id, user_id, group_id, department_id, user_email, user_name, role_code,
            can_view, can_upload, can_download, can_delete, can_manage, can_qc
        )
        VALUES (
            p_folder,
            nullif(g ->> 'user_id', '')::uuid,
            nullif(g ->> 'group_id', '')::uuid,
            nullif(g ->> 'department_id', '')::uuid,
            nullif(g ->> 'user_email', ''),
            nullif(g ->> 'user_name', ''),
            nullif(g ->> 'role_code', ''),
            coalesce((g ->> 'can_view')::boolean, true),
            coalesce((g ->> 'can_upload')::boolean, false),
            coalesce((g ->> 'can_download')::boolean, true),
            coalesce((g ->> 'can_delete')::boolean, false),
            coalesce((g ->> 'can_manage')::boolean, false),
            coalesce((g ->> 'can_qc')::boolean, false)
        );
    END LOOP;
    PERFORM public.fn_dms_audit(p_actor, 'FOLDER_PERMISSIONS_UPDATED', 'FOLDER', p_folder,
        jsonb_build_object('inherit', p_inherit, 'grants', jsonb_array_length(coalesce(p_grants, '[]'::jsonb))));
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_set_folder_permissions(UUID, JSONB, UUID, BOOLEAN, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_set_folder_permissions(UUID, JSONB, UUID, BOOLEAN, JSONB) TO service_role;

-- 6. Auto-grant folder creator management rights + optional QA assignee
DROP FUNCTION IF EXISTS public.fn_dms_create_folder(UUID, JSONB, UUID, TEXT, BOOLEAN, BOOLEAN);
CREATE OR REPLACE FUNCTION public.fn_dms_create_folder(
    p_actor UUID,
    p_base JSONB,
    p_parent UUID,
    p_name TEXT,
    p_approval_required BOOLEAN,
    p_inherit_permissions BOOLEAN DEFAULT true,
    p_qa_assignee UUID DEFAULT NULL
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
    v_id UUID;
    v_req boolean := coalesce(p_approval_required, true);
BEGIN
    PERFORM public.fn_dms_raise_unless(length(trim(coalesce(p_name, ''))) BETWEEN 1 AND 255, 'Give the folder a name.');
    SELECT id, workspace_id, path INTO p FROM public.dms_folders WHERE id = p_parent AND deleted_at IS NULL;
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
    INSERT INTO public.dms_folders (
      workspace_id, parent_id, name, path, approval_required, inherit_permissions,
      qa_assignee_id, qa_status, created_by
    )
    VALUES (
      p.workspace_id, p_parent, trim(p_name), v_path, v_req, coalesce(p_inherit_permissions, true),
      p_qa_assignee, CASE WHEN v_req THEN 'PENDING' ELSE 'NOT_REQUIRED' END, p_actor
    )
    RETURNING id INTO v_id;

    -- Ensure creator keeps explicit access to subfolders they create when non-admin
    IF NOT public.fn_dms_flag(p_base, 'admin') THEN
        INSERT INTO public.dms_folder_permissions (
            folder_id, user_id, can_view, can_upload, can_download, can_delete, can_manage
        ) VALUES (
            v_id, p_actor, true, true, true, true, true
        )
        ON CONFLICT DO NOTHING;
    END IF;

    PERFORM public.fn_dms_audit(p_actor, 'FOLDER_CREATED', 'FOLDER', v_id, jsonb_build_object(
        'name', trim(p_name), 'parent', p_parent, 'inherit_permissions', coalesce(p_inherit_permissions, true),
        'qa_assignee_id', p_qa_assignee
    ));
    RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.fn_dms_create_folder(UUID, JSONB, UUID, TEXT, BOOLEAN, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dms_create_folder(UUID, JSONB, UUID, TEXT, BOOLEAN, BOOLEAN, UUID) TO service_role;
