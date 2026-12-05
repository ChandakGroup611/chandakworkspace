-- Universal RBAC RLS Hardening, Privilege Escalation Removal & DMS QA Queue Hardening
-- Approved Migration Batch 1B: Closes open USING (true) policies and fixes DMS QA folders

BEGIN;

-- 1. Central Super Admin & Module Permission Evaluators (NEVER trust user_metadata or ROLE_ADMIN)
CREATE OR REPLACE FUNCTION public.fn_is_super_admin(p_user uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR current_user = 'postgres'
    OR (
      COALESCE(p_user, auth.uid()) IS NOT NULL
      AND (
        EXISTS (
          SELECT 1
          FROM public.user_master um
          JOIN public.roles r ON r.id = um.role_id
          WHERE um.id = COALESCE(p_user, auth.uid())
            AND um.is_active = true
            AND um.is_deleted = false
            AND upper(r.code) IN ('SUPER_ADMIN', 'ROLE_SUPER_ADMIN', 'SUPERADMIN')
        )
        OR EXISTS (
          SELECT 1
          FROM public.user_roles ur
          JOIN public.roles r ON r.id = ur.role_id
          JOIN public.user_master um ON um.id = ur.user_id
          WHERE ur.user_id = COALESCE(p_user, auth.uid())
            AND um.is_active = true
            AND um.is_deleted = false
            AND upper(r.code) IN ('SUPER_ADMIN', 'ROLE_SUPER_ADMIN', 'SUPERADMIN')
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.fn_has_module_access(p_module text, p_user uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.fn_is_super_admin(p_user)
    OR (
      COALESCE(p_user, auth.uid()) IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.user_master um
        JOIN public.user_module_access uma ON uma.user_id = um.id
        WHERE um.id = COALESCE(p_user, auth.uid())
          AND um.is_active = true
          AND um.is_deleted = false
          AND uma.module_code = p_module
          AND upper(coalesce(uma.scope ->> 'type', 'all')) <> 'NONE'
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.fn_has_module_permission(
  p_module text,
  p_permission text,
  p_user uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.fn_is_super_admin(p_user)
    OR (
      COALESCE(p_user, auth.uid()) IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.user_master um
        JOIN public.user_module_access uma ON uma.user_id = um.id
        JOIN public.module_roles mr
          ON mr.module_code = uma.module_code
         AND (
           upper(mr.role_code) = upper(uma.role_code)
           OR (upper(uma.role_code) IN ('MEMBER', 'PARTICIPANT', 'CONTRIBUTOR', 'REQUESTER') AND upper(mr.role_code) = 'STANDARD')
           OR (upper(uma.role_code) = 'DESIGN_COORDINATOR' AND upper(mr.role_code) = 'DESIGN_LEAD')
           OR (upper(uma.role_code) = 'FLEET_DISPATCHER' AND upper(mr.role_code) = 'FLEET_LEAD')
           OR (upper(uma.role_code) = 'FLEET_STAFF' AND upper(mr.role_code) = 'STANDARD')
         )
        WHERE um.id = COALESCE(p_user, auth.uid())
          AND um.is_active = true
          AND um.is_deleted = false
          AND uma.module_code = p_module
          AND upper(coalesce(uma.scope ->> 'type', 'all')) <> 'NONE'
          AND p_permission = ANY(mr.permissions)
      )
    );
$$;

-- 2. Harden budget_is_super_admin() & bridge budget_has() to user_module_access
CREATE OR REPLACE FUNCTION public.budget_is_super_admin(p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.fn_is_super_admin(COALESCE(p_user_id, auth.uid()));
$$;

CREATE OR REPLACE FUNCTION public.budget_has(
  p_permission text,
  p_project bigint DEFAULT NULL::bigint,
  p_department bigint DEFAULT NULL::bigint
)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.fn_is_super_admin(auth.uid())
     OR EXISTS (
       SELECT 1 FROM public.budget_members m
       JOIN public.budget_role_permissions rp ON rp.role_id = m.role_id AND rp.permission = p_permission
       WHERE m.user_id = auth.uid() AND m.active
         AND (m.project_ids IS NULL OR array_length(m.project_ids, 1) IS NULL OR (p_project IS NOT NULL AND p_project = ANY (m.project_ids)))
         AND (p_department IS NULL OR m.department_ids IS NULL OR array_length(m.department_ids, 1) IS NULL OR p_department = ANY (m.department_ids))
     )
     OR public.fn_has_module_permission(
       'ORG_BUDGET',
       CASE p_permission
         WHEN 'budget.view' THEN 'BUDGET_VIEW'
         WHEN 'budget.create' THEN 'BUDGET_PREPARE'
         WHEN 'budget.edit' THEN 'BUDGET_DEPT_EDIT'
         WHEN 'budget.delete' THEN 'BUDGET_PROJECT_MANAGE'
         WHEN 'budget.submit' THEN 'BUDGET_SUBMIT'
         WHEN 'budget.approve' THEN 'BUDGET_APPROVE'
         WHEN 'budget.incurred.edit' THEN 'INCURRED_MANAGE'
         WHEN 'budget.export' THEN 'BUDGET_REPORTS_EXPORT'
         WHEN 'budget.masters.manage' THEN 'COST_HEADS_MANAGE'
         WHEN 'budget.admin' THEN 'BUDGET_SETTINGS'
         ELSE upper(replace(p_permission, '.', '_'))
       END,
       auth.uid()
     );
$$;

-- 3. Replace ALL open USING (true) RLS policies on module tables safely
-- 3a. Vehicle Desk tables -> gate strictly by VEHICLE_DESK module access & admin/lead where appropriate
DO $$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'vehicles','vehicle_documents','vehicle_driver_assignments','vehicle_market_estimates',
    'vehicle_ownership_history','vehicle_parts','vehicle_purchases','vehicle_sales',
    'vehicle_service_entitlements','vehicle_specification_history','vehicle_status_history',
    'drivers','travelers','trip_logs','trip_plans','challans','customers','dealers',
    'fuel_logs','job_cards','service_records'
  ];
  pol RECORD;
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    IF to_regclass('public.' || v_table) IS NOT NULL THEN
      FOR pol IN
        SELECT policyname FROM pg_policies
        WHERE schemaname = 'public' AND tablename = v_table
          AND (qual::text = 'true' OR with_check::text = 'true' OR roles::text LIKE '%public%' OR roles::text LIKE '%anon%')
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, v_table);
      END LOOP;

      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'rbac_vehicle_select_' || v_table, v_table);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.fn_has_module_access(''VEHICLE_DESK''))', 'rbac_vehicle_select_' || v_table, v_table);

      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'rbac_vehicle_mutate_' || v_table, v_table);
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.fn_has_module_access(''VEHICLE_DESK'') AND NOT EXISTS (SELECT 1 FROM public.user_module_access uma WHERE uma.user_id = auth.uid() AND uma.module_code = ''VEHICLE_DESK'' AND upper(uma.role_code) = ''VIEWER'')) WITH CHECK (public.fn_has_module_access(''VEHICLE_DESK'') AND NOT EXISTS (SELECT 1 FROM public.user_module_access uma WHERE uma.user_id = auth.uid() AND uma.module_code = ''VEHICLE_DESK'' AND upper(uma.role_code) = ''VIEWER''))',
        'rbac_vehicle_mutate_' || v_table,
        v_table
      );
    END IF;
  END LOOP;
END $$;

-- 3b. Fleet & Design RBAC metadata tables (remove global authenticated true SELECT)
DROP POLICY IF EXISTS "Allow authenticated to read fleet rbac policies" ON public.fleet_rbac_policies;
CREATE POLICY "rbac_fleet_policies_select"
  ON public.fleet_rbac_policies FOR SELECT TO authenticated
  USING (public.fn_has_module_access('VEHICLE_DESK'));

DROP POLICY IF EXISTS "Allow authenticated to view fleet user access" ON public.fleet_user_access;
CREATE POLICY "rbac_fleet_user_access_select"
  ON public.fleet_user_access FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.fn_has_module_permission('VEHICLE_DESK', 'FLEET_SETTINGS'));

DROP POLICY IF EXISTS "Allow authenticated to read design rbac policies" ON public.design_rbac_policies;
CREATE POLICY "rbac_design_policies_select"
  ON public.design_rbac_policies FOR SELECT TO authenticated
  USING (public.fn_has_module_access('DESIGN_TRACKING'));

DROP POLICY IF EXISTS "Allow authenticated to view design user access" ON public.design_user_access;
CREATE POLICY "rbac_design_user_access_select"
  ON public.design_user_access FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.fn_has_module_permission('DESIGN_TRACKING', 'DESIGN_SETTINGS'));

-- 3c. AMC tables -> require AMC module entitlement
DO $$
DECLARE
  a_table text;
  a_tables text[] := ARRAY[
    'software_amc','amc_attachments','amc_implementation_stages',
    'amc_license_views','amc_vendor_evaluations','software_amc_audit_logs'
  ];
  pol RECORD;
BEGIN
  FOREACH a_table IN ARRAY a_tables LOOP
    IF to_regclass('public.' || a_table) IS NOT NULL THEN
      FOR pol IN
        SELECT policyname FROM pg_policies
        WHERE schemaname = 'public' AND tablename = a_table
          AND (qual::text = 'true' OR with_check::text = 'true' OR roles::text LIKE '%public%')
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, a_table);
      END LOOP;

      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'rbac_amc_select_' || a_table, a_table);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.fn_has_module_permission(''AMC'', ''AMC_VIEW''))', 'rbac_amc_select_' || a_table, a_table);

      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'rbac_amc_mutate_' || a_table, a_table);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.fn_has_module_permission(''AMC'', ''AMC_MANAGE'') OR public.fn_has_module_permission(''AMC'', ''AMC_UPDATE'')) WITH CHECK (public.fn_has_module_permission(''AMC'', ''AMC_MANAGE'') OR public.fn_has_module_permission(''AMC'', ''AMC_CREATE'') OR public.fn_has_module_permission(''AMC'', ''AMC_UPDATE''))', 'rbac_amc_mutate_' || a_table, a_table);
    END IF;
  END LOOP;
END $$;

-- 3d. SLA tables -> remove OR true bypass
DROP POLICY IF EXISTS "policy_sla_trackers_mutate" ON public.ticket_sla_trackers;
DROP POLICY IF EXISTS "policy_sla_trackers_select" ON public.ticket_sla_trackers;
CREATE POLICY "rbac_sla_trackers_select"
  ON public.ticket_sla_trackers FOR SELECT TO authenticated
  USING (public.fn_has_module_permission('TASK_WORKFLOW', 'SLA_VIEW') OR public.fn_has_module_permission('TASK_WORKFLOW', 'TICKETS_VIEW'));
CREATE POLICY "rbac_sla_trackers_mutate"
  ON public.ticket_sla_trackers FOR ALL TO authenticated
  USING (public.fn_has_module_permission('TASK_WORKFLOW', 'SLA_CONFIG') OR public.fn_has_module_permission('TASK_WORKFLOW', 'TICKETS_RESOLVE'))
  WITH CHECK (public.fn_has_module_permission('TASK_WORKFLOW', 'SLA_CONFIG') OR public.fn_has_module_permission('TASK_WORKFLOW', 'TICKETS_RESOLVE'));

DROP POLICY IF EXISTS "policy_sla_holidays_select" ON public.sla_holidays;
CREATE POLICY "rbac_sla_holidays_select"
  ON public.sla_holidays FOR SELECT TO authenticated
  USING (public.fn_has_module_permission('TASK_WORKFLOW', 'SLA_VIEW'));

-- 3e. Audit Lens tables -> replace open authenticated SELECT true with AUDIT_LENS permission check
DO $$
DECLARE
  au_table text;
  au_tables text[] := ARRAY[
    'audit_anomalies','audit_checklist_items','audit_contractor_bills','audit_controls',
    'audit_corrective_actions','audit_evidence_vault','audit_findings','audit_form3_simulations',
    'audit_framework_records','audit_kra_entries','audit_material_reconciliations','audit_plans',
    'audit_projects','audit_rbac_policies','audit_real_estate_subledgers','audit_reports',
    'audit_rera_records','audit_scope_items','audit_sop_clauses','audit_sop_documents',
    'audit_trail_logs'
  ];
BEGIN
  FOREACH au_table IN ARRAY au_tables LOOP
    IF to_regclass('public.' || au_table) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Authenticated read ' || au_table, au_table);
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'rbac_audit_select_' || au_table, au_table);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.fn_has_module_permission(''AUDIT_LENS'', ''AUDIT_VIEW''))', 'rbac_audit_select_' || au_table, au_table);
    END IF;
  END LOOP;
END $$;

-- 3f. Chandak Meet tables -> replace blanket authenticated ALL true policies with CHANDAK_MEET module entitlement
DO $$
DECLARE
  m_rec RECORD;
  m_tables text[] := ARRAY[
    'meet_activity_log','meet_agenda_items','meet_ai_minutes','meet_alert_rules',
    'meet_attachments','meet_comments','meet_decisions','meet_invitations',
    'meet_meeting_members','meet_meeting_types','meet_meetings','meet_mom_acknowledgements',
    'meet_mom_versions','meet_note_blocks','meet_note_shares','meet_note_versions',
    'meet_notes','meet_point_categories','meet_points','meet_pre_updates',
    'meet_room_bookings','meet_room_devices','meet_rooms','meet_session_attendees',
    'meet_session_points','meet_sessions','meet_settings','meet_sla_instances',
    'meet_sla_policies','meet_task_checklist','meet_task_supporters','meet_tasks',
    'meet_tat_extensions','meet_templates'
  ];
  m_table text;
  has_del boolean;
BEGIN
  FOREACH m_table IN ARRAY m_tables LOOP
    IF to_regclass('public.' || m_table) IS NOT NULL THEN
      FOR m_rec IN
        SELECT policyname FROM pg_policies
        WHERE schemaname = 'public' AND tablename = m_table
          AND (qual::text IN ('true', '(NOT is_deleted)') OR with_check::text = 'true')
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', m_rec.policyname, m_table);
      END LOOP;

      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = m_table AND column_name = 'is_deleted'
      ) INTO has_del;

      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'rbac_meet_access_' || m_table, m_table);
      IF has_del THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (NOT is_deleted AND public.fn_has_module_access(''CHANDAK_MEET'')) WITH CHECK (public.fn_has_module_access(''CHANDAK_MEET''))',
          'rbac_meet_access_' || m_table,
          m_table
        );
      ELSE
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.fn_has_module_access(''CHANDAK_MEET'')) WITH CHECK (public.fn_has_module_access(''CHANDAK_MEET''))',
          'rbac_meet_access_' || m_table,
          m_table
        );
      END IF;
    END IF;
  END LOOP;
END $$;

-- 4. DMS Closed Folder Security, Inherited QA Assignee, & QA Folder Approval Listing
CREATE OR REPLACE FUNCTION public.fn_dms_workspace_rights(p_user uuid, p_workspace uuid, p_base jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
    v_groups UUID[];
    v_in_qc_group boolean := false;
    r RECORD;
BEGIN
    IF public.fn_dms_flag(p_base, 'admin') THEN RETURN public.fn_dms_all_rights(); END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.dms_workspaces w
      WHERE w.id = p_workspace AND coalesce(w.is_active, true) AND w.deleted_at IS NULL
    ) THEN
      RETURN public.fn_dms_no_rights();
    END IF;

    -- Caller must explicitly have DMS_VIEW at minimum when not admin
    IF NOT public.fn_dms_flag(p_base, 'view') THEN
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
            'view',     public.fn_dms_flag(p_base, 'view'),
            'upload',   public.fn_dms_flag(p_base, 'create'),
            'edit',     public.fn_dms_flag(p_base, 'modify'),
            'download', public.fn_dms_flag(p_base, 'view'),
            'print',    public.fn_dms_flag(p_base, 'view'),
            'email',    public.fn_dms_flag(p_base, 'export'),
            'delete',   public.fn_dms_flag(p_base, 'delete'),
            'purge',    public.fn_dms_flag(p_base, 'purge'),
            'export',   public.fn_dms_flag(p_base, 'export'),
            'qc',       public.fn_dms_flag(p_base, 'qc') OR v_in_qc_group);
    END IF;

    RETURN public.fn_dms_no_rights() || jsonb_build_object(
        'view',     coalesce(r.v, false) AND public.fn_dms_flag(p_base, 'view'),
        'upload',   coalesce(r.v AND r.c, false) AND public.fn_dms_flag(p_base, 'create'),
        'edit',     coalesce(r.v AND r.m, false) AND public.fn_dms_flag(p_base, 'modify'),
        'download', coalesce(r.v, false) AND public.fn_dms_flag(p_base, 'view'),
        'print',    coalesce(r.v, false) AND public.fn_dms_flag(p_base, 'view'),
        'email',    coalesce(r.v AND r.e, false) AND public.fn_dms_flag(p_base, 'export'),
        'delete',   coalesce(r.v AND r.d, false) AND public.fn_dms_flag(p_base, 'delete'),
        'purge',    coalesce(r.v AND r.p, false) AND public.fn_dms_flag(p_base, 'purge'),
        'export',   coalesce(r.v AND r.e, false) AND public.fn_dms_flag(p_base, 'export'),
        'qc',       public.fn_dms_flag(p_base, 'qc') OR v_in_qc_group);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_dms_folder_rights(p_user uuid, p_folder uuid, p_base jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
    f RECORD;
    ws jsonb;
    v_chain UUID[];
    v_groups UUID[];
    v_depts UUID[];
    v_roles TEXT[];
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
    IF public.fn_dms_flag(ws, 'admin') THEN
        RETURN ws || jsonb_build_object('create_folder', true, 'restricted', true, 'qa_assigned', true);
    END IF;
    IF NOT public.fn_dms_flag(ws, 'view') THEN RETURN public.fn_dms_no_rights(); END IF;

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

    -- Inherit QA assignee along permission chain so child folders follow assigned QA reviewer
    v_is_qa_assignee := (f.qa_assignee_id IS NOT DISTINCT FROM p_user)
      OR EXISTS (
        SELECT 1 FROM public.dms_folders af
        WHERE af.id = ANY (v_chain)
          AND af.qa_assignee_id IS NOT DISTINCT FROM p_user
          AND af.deleted_at IS NULL
      );

    v_groups := public.fn_dms_user_groups(p_user, f.workspace_id);
    v_depts := public.fn_dms_user_departments(p_user);
    SELECT array_remove(ARRAY[
      (SELECT upper(uma.role_code) FROM public.user_module_access uma WHERE uma.user_id = p_user AND uma.module_code = 'DESIGN_TRACKING' LIMIT 1),
      (SELECT upper(dua.design_role) FROM public.design_user_access dua WHERE dua.user_id = p_user LIMIT 1)
    ], NULL) INTO v_roles;

    IF 'DESIGN_LEAD' = ANY(v_roles) THEN
      v_roles := array_cat(v_roles, ARRAY['DESIGN_ARCHITECT', 'DESIGN_COORDINATOR']);
    ELSIF 'DESIGN_ARCHITECT' = ANY(v_roles) OR 'DESIGN_COORDINATOR' = ANY(v_roles) THEN
      v_roles := array_append(v_roles, 'DESIGN_LEAD');
    END IF;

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
           OR (user_id IS NULL AND group_id IS NULL AND department_id IS NULL AND user_email IS NULL AND role_code IS NOT NULL AND upper(role_code) = ANY (v_roles)));

    -- Closed by default: non-admin users must hold an explicit folder/inherited grant or QA assignment
    IF NOT (g_v OR g_m OR g_qc OR v_is_qa_assignee) THEN
        RETURN public.fn_dms_no_rights();
    END IF;

    RETURN ws || jsonb_build_object(
        'view', true,
        'upload',        public.fn_dms_flag(ws, 'upload')   AND (g_u OR g_m),
        'edit',          public.fn_dms_flag(ws, 'edit')     AND (g_u OR g_m),
        'download',      public.fn_dms_flag(ws, 'download') AND (g_d OR g_m OR g_qc OR v_is_qa_assignee),
        'print',         public.fn_dms_flag(ws, 'print')    AND (g_d OR g_m OR g_qc OR v_is_qa_assignee),
        'email',         public.fn_dms_flag(ws, 'email')    AND (g_d OR g_m OR g_qc OR v_is_qa_assignee),
        'delete',        public.fn_dms_flag(ws, 'delete')   AND (g_x OR g_m),
        'manage',        g_m,
        'qc',            public.fn_dms_flag(ws, 'qc') OR g_qc OR v_is_qa_assignee,
        'qa_assigned',   v_is_qa_assignee,
        'create_folder', g_m OR (public.fn_dms_flag(p_base, 'masters') AND (g_v OR g_m)),
        'restricted',    true);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_dms_document_rights(p_user uuid, p_document uuid, p_base jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'auth'
AS $$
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
    v_is_pending_qc boolean;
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
    v_is_pending_qc := (d.approval_status = 'PENDING') AND public.fn_dms_flag(fr, 'qc');

    IF coalesce(d.is_private, false) AND NOT v_own AND NOT v_is_pending_qc THEN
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

    IF t.n > 0 AND NOT v_is_pending_qc THEN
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
    IF v_has_doc_perms AND NOT v_own AND NOT v_is_pending_qc THEN
        SELECT coalesce(
          (SELECT upper(role_code) FROM public.user_module_access WHERE user_id = p_user AND module_code = 'DESIGN_TRACKING' LIMIT 1),
          (SELECT upper(design_role) FROM public.design_user_access WHERE user_id = p_user LIMIT 1)
        ) INTO v_role;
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
        IF d.approved_version_no IS NULL THEN
            RETURN public.fn_dms_no_rights();
        END IF;
        RETURN fr || jsonb_build_object('deleted', false, 'own', false, 'manage', false,
            'upload', false, 'edit', false, 'delete', false,
            'approved_version_only', d.approved_version_no);
    END IF;

    RETURN fr || jsonb_build_object('deleted', false, 'own', v_own, 'manage', public.fn_dms_flag(fr, 'manage') OR v_own);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_dms_set_folder_permissions(p_actor uuid, p_base jsonb, p_folder uuid, p_inherit boolean, p_grants jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
    g jsonb;
    v_view boolean;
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

        v_view := coalesce((g ->> 'can_view')::boolean, true);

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
            v_view,
            CASE WHEN v_view THEN coalesce((g ->> 'can_upload')::boolean, false) ELSE false END,
            CASE WHEN v_view THEN coalesce((g ->> 'can_download')::boolean, true) ELSE false END,
            CASE WHEN v_view THEN coalesce((g ->> 'can_delete')::boolean, false) ELSE false END,
            CASE WHEN v_view THEN coalesce((g ->> 'can_manage')::boolean, false) ELSE false END,
            CASE WHEN v_view THEN coalesce((g ->> 'can_qc')::boolean, false) ELSE false END
        );
    END LOOP;
    PERFORM public.fn_dms_audit(p_actor, 'FOLDER_PERMISSIONS_UPDATED', 'FOLDER', p_folder,
        jsonb_build_object('inherit', p_inherit, 'grants', jsonb_array_length(coalesce(p_grants, '[]'::jsonb))));
END;
$$;

-- RPC helper surfacing QA-pending folders along with inherited QA assignee & rights
CREATE OR REPLACE FUNCTION public.fn_dms_qa_pending_folders(
  p_user uuid,
  p_base jsonb,
  p_workspace uuid DEFAULT NULL
)
RETURNS TABLE(
  id uuid,
  workspace_id uuid,
  parent_id uuid,
  name character varying,
  path text,
  approval_required boolean,
  qa_assignee_id uuid,
  qa_status text,
  created_by uuid,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
  SELECT
    f.id,
    f.workspace_id,
    f.parent_id,
    f.name,
    f.path::text,
    coalesce(f.approval_required, false),
    f.qa_assignee_id,
    f.qa_status,
    f.created_by,
    f.created_at,
    f.updated_at
  FROM public.dms_folders f
  WHERE f.deleted_at IS NULL
    AND (p_workspace IS NULL OR f.workspace_id = p_workspace)
    AND coalesce(f.approval_required, false) = true
    AND upper(coalesce(f.qa_status, 'NOT_REQUIRED')) = 'PENDING'
    AND (
      public.fn_dms_flag(p_base, 'admin')
      OR public.fn_dms_flag(public.fn_dms_folder_rights(p_user, f.id, p_base), 'qc')
    )
  ORDER BY f.updated_at DESC NULLS LAST, f.created_at DESC;
$$;

COMMIT;
