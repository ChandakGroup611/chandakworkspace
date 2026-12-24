-- Batch P2-1: Comprehensive Database RLS Hardening, Zero-Policy Remediation & Backup Table Lock
-- Idempotent migration replacing permissive {public} true policies, fixing SECURITY DEFINER
-- escalation helpers, populating policies on all RLS-enabled zero-policy tables, and locking backup_* tables.

-- 0. Fix SECURITY DEFINER authorization helpers BEFORE wiring policies
-- Critical: remove `current_user = 'postgres'` inside SECURITY DEFINER (which always evaluated TRUE for
-- every PostgREST caller!) and eliminate legacy ROLE_ADMIN / app_metadata bypasses.
CREATE OR REPLACE FUNCTION public.fn_is_super_admin(p_user uuid DEFAULT auth.uid())
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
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
$function$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR (
      auth.uid() IS NOT NULL
      AND (
        EXISTS (
          SELECT 1 FROM public.user_master um
          JOIN public.roles r ON um.role_id = r.id
          WHERE um.id = auth.uid()
            AND um.is_active = true
            AND um.is_deleted = false
            AND upper(r.code) IN ('SUPER_ADMIN', 'ROLE_SUPER_ADMIN', 'SUPERADMIN')
        )
        OR EXISTS (
          SELECT 1 FROM public.user_roles ur
          JOIN public.roles r ON ur.role_id = r.id
          JOIN public.user_master um ON um.id = ur.user_id
          WHERE ur.user_id = auth.uid()
            AND um.is_active = true
            AND um.is_deleted = false
            AND upper(r.code) IN ('SUPER_ADMIN', 'ROLE_SUPER_ADMIN', 'SUPERADMIN')
        )
      )
    );
$function$;

CREATE OR REPLACE FUNCTION public.can_see_workspace(p_workspace_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
    IF public.fn_is_super_admin() THEN RETURN TRUE; END IF;
    IF EXISTS (SELECT 1 FROM public.workspaces WHERE id = p_workspace_id AND workspace_owner_id = auth.uid()) THEN RETURN TRUE; END IF;
    IF EXISTS (SELECT 1 FROM public.workspace_members wm WHERE wm.workspace_id = p_workspace_id AND wm.user_id = auth.uid() AND wm.is_deleted = false) THEN RETURN TRUE; END IF;
    IF EXISTS (SELECT 1 FROM public.tasks t WHERE t.workspace_id = p_workspace_id AND t.is_deleted = false AND (t.created_by = auth.uid() OR t.assigned_to = auth.uid() OR EXISTS (SELECT 1 FROM public.task_participants ta WHERE ta.task_id = t.id AND ta.user_id = auth.uid()))) THEN RETURN TRUE; END IF;
    RETURN FALSE;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_meet_is_admin(p_user_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
    IF p_user_id IS NULL THEN
        RETURN FALSE;
    END IF;
    IF public.fn_is_super_admin(p_user_id) THEN
        RETURN TRUE;
    END IF;
    IF public.fn_has_module_permission('CHANDAK_MEET', 'MEET_SETTINGS', p_user_id)
       OR public.fn_has_module_permission('CHANDAK_MEET', 'MEET_ADMIN', p_user_id) THEN
        RETURN TRUE;
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.user_permissions_snapshot
        WHERE user_id = p_user_id AND permission_code IN ('MEET_ADMIN', 'MEET_SETTINGS')
    ) THEN
        RETURN TRUE;
    END IF;
    RETURN FALSE;
END;
$function$;

-- 1. Lock all backup_* tables (RLS enabled + zero anon/authenticated/public privileges)
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relname LIKE 'backup\_%' ESCAPE '\'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.relname);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', r.relname);
    EXECUTE format('DROP POLICY IF EXISTS p2_backup_service_only ON public.%I', r.relname);
    EXECUTE format(
      'CREATE POLICY p2_backup_service_only ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
      r.relname
    );
  END LOOP;
END $$;

-- 2. Revoke any lingering anon grants across operational/session/audit/admin tables
DO $$
DECLARE
  t text;
  rev_tables text[] := ARRAY[
    'active_sessions', 'auth_session_logs', 'rbac_sync_audit_logs',
    'core_module_settings', 'core_notification_templates', 'app_http_errors',
    'notification_queue', 'notification_history', 'ticket_audit_logs',
    'user_master_audit_logs', 'user_permissions_snapshot', 'user_master',
    'companies', 'vendor_master', 'assets', 'teams', 'team_members',
    'business_values', 'report_field_master', 'report_master',
    'module_roles', 'module_role_overrides'
  ];
BEGIN
  FOREACH t IN ARRAY rev_tables LOOP
    IF to_regclass('public.' || quote_ident(t)) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
    END IF;
  END LOOP;
END $$;

-- 3. Drop legacy permissive {public} or write-open policies on hardened tables
DO $$
DECLARE
  pol record;
  target_tables text[] := ARRAY[
    'active_sessions', 'auth_session_logs', 'rbac_sync_audit_logs',
    'core_module_settings', 'core_notification_templates', 'app_http_errors',
    'email_queue', 'event_queue', 'notification_queue', 'notification_history',
    'roles', 'permissions', 'role_permissions', 'user_roles',
    'user_permissions_snapshot', 'master_audit_logs', 'user_master_audit_logs',
    'ticket_audit_logs', 'master_cities', 'departments', 'designations',
    'priority_master', 'status_master', 'software_modules', 'software_submodules',
    'software_systems', 'approval_types', 'issue_types', 'issue_subtypes',
    'ticket_categories', 'ticket_subcategories', 'task_types', 'assets',
    'business_values', 'scope_master_mapping', 'ticket_chat_messages', 'ticket_macros',
    'ticket_relations', 'ticket_scopes', 'task_dependencies', 'task_milestones',
    'requirement_approval_flow', 'requirement_approval_matrix',
    'requirement_impacted_departments', 'messenger_conversations',
    'messenger_messages', 'messenger_participants', 'messenger_reactions',
    'automation_logs', 'automation_rules', 'inspection_checklists',
    'loan_installments', 'maintenance_schedules', 'part_suppliers',
    'preferred_routes', 'preventive_intervals', 'purchase_orders',
    'registrations', 'road_tax_payments', 'technicians', 'workshop_bays'
  ];
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = ANY(target_tables)
      AND (qual = 'true' OR with_check = 'true')
      AND NOT (roles::text[] = ARRAY['service_role'])
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
END $$;

-- 4. Explicit least-privilege replacements for hardened tables

-- 4a. Sessions (self or Super Admin; service_role full)
DROP POLICY IF EXISTS p2_active_sessions_self_all ON public.active_sessions;
CREATE POLICY p2_active_sessions_self_all ON public.active_sessions
  FOR ALL TO authenticated
  USING (user_id = auth.uid() OR public.fn_is_super_admin())
  WITH CHECK (user_id = auth.uid() OR public.fn_is_super_admin());

DROP POLICY IF EXISTS p2_auth_session_logs_self_read ON public.auth_session_logs;
CREATE POLICY p2_auth_session_logs_self_read ON public.auth_session_logs
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.fn_is_super_admin());

-- 4b. Security audit logs, core settings & queues (service_role writes; scoped read)
DROP POLICY IF EXISTS p2_rbac_audit_read ON public.rbac_sync_audit_logs;
CREATE POLICY p2_rbac_audit_read ON public.rbac_sync_audit_logs
  FOR SELECT TO authenticated
  USING (public.fn_is_super_admin() OR public.has_permission_snapshot('IAM_VIEW'));

DROP POLICY IF EXISTS p2_core_module_settings_read ON public.core_module_settings;
CREATE POLICY p2_core_module_settings_read ON public.core_module_settings
  FOR SELECT TO authenticated
  USING (
    public.fn_is_super_admin()
    OR public.fn_has_module_permission('CHANDAK_MEET', 'MEET_SETTINGS')
    OR public.fn_has_module_permission('DESIGN_TRACKING', 'DMS_SETTINGS')
    OR public.fn_has_module_permission('DESIGN_TRACKING', 'DESIGN_SETTINGS')
  );

DROP POLICY IF EXISTS p2_core_notif_templates_read ON public.core_notification_templates;
CREATE POLICY p2_core_notif_templates_read ON public.core_notification_templates
  FOR SELECT TO authenticated
  USING (public.fn_is_super_admin() OR public.has_permission_snapshot('SETTINGS_COMMUNICATION_VIEW') OR public.fn_has_module_access('CHANDAK_MEET'));

DROP POLICY IF EXISTS p2_app_http_errors_admin_read ON public.app_http_errors;
CREATE POLICY p2_app_http_errors_admin_read ON public.app_http_errors
  FOR SELECT TO authenticated
  USING (public.fn_is_super_admin());

DROP POLICY IF EXISTS p2_app_http_errors_auth_insert ON public.app_http_errors;
CREATE POLICY p2_app_http_errors_auth_insert ON public.app_http_errors
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS p2_email_queue_admin_read ON public.email_queue;
CREATE POLICY p2_email_queue_admin_read ON public.email_queue
  FOR SELECT TO authenticated
  USING (public.fn_is_super_admin());

DROP POLICY IF EXISTS p2_event_queue_admin_read ON public.event_queue;
CREATE POLICY p2_event_queue_admin_read ON public.event_queue
  FOR SELECT TO authenticated
  USING (public.fn_is_super_admin());

DROP POLICY IF EXISTS p2_notif_queue_auth_insert ON public.notification_queue;
CREATE POLICY p2_notif_queue_auth_insert ON public.notification_queue
  FOR INSERT TO authenticated
  WITH CHECK (public.fn_is_super_admin() OR public.has_permission_snapshot('USERS_MANAGE') OR public.has_permission_snapshot('USERS_UPDATE'));

DROP POLICY IF EXISTS p2_notif_queue_admin_read ON public.notification_queue;
CREATE POLICY p2_notif_queue_admin_read ON public.notification_queue
  FOR SELECT TO authenticated
  USING (public.fn_is_super_admin());

DROP POLICY IF EXISTS p2_notif_history_self ON public.notification_history;
CREATE POLICY p2_notif_history_self ON public.notification_history
  FOR ALL TO authenticated
  USING (target_user_id = auth.uid()::text OR public.fn_is_super_admin())
  WITH CHECK (target_user_id = auth.uid()::text OR public.fn_is_super_admin());

-- 4c. Permission snapshot & IAM tables (authenticated read; admin-only write)
DROP POLICY IF EXISTS p2_ups_self_read ON public.user_permissions_snapshot;
CREATE POLICY p2_ups_self_read ON public.user_permissions_snapshot
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.fn_is_super_admin());

DO $$
DECLARE
  iam_tbl text;
BEGIN
  FOREACH iam_tbl IN ARRAY ARRAY['roles', 'permissions', 'role_permissions', 'user_roles'] LOOP
    IF to_regclass('public.' || quote_ident(iam_tbl)) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS p2_%I_auth_read ON public.%I', iam_tbl, iam_tbl);
      EXECUTE format('DROP POLICY IF EXISTS p2_%I_iam_write ON public.%I', iam_tbl, iam_tbl);
      EXECUTE format(
        'CREATE POLICY p2_%I_auth_read ON public.%I FOR SELECT TO authenticated USING (true)',
        iam_tbl, iam_tbl
      );
      EXECUTE format(
        'CREATE POLICY p2_%I_iam_write ON public.%I FOR ALL TO authenticated USING (public.fn_is_super_admin() OR public.has_permission_snapshot(''IAM_MANAGE'')) WITH CHECK (public.fn_is_super_admin() OR public.has_permission_snapshot(''IAM_MANAGE''))',
        iam_tbl, iam_tbl
      );
    END IF;
  END LOOP;
END $$;

-- 4d. Master reference tables (authenticated read for UI selectors; Master Admin / Super Admin writes)
DO $$
DECLARE
  m_tbl text;
  master_tables text[] := ARRAY[
    'master_cities', 'departments', 'designations', 'priority_master',
    'status_master', 'software_modules', 'software_submodules',
    'software_systems', 'approval_types', 'issue_types', 'issue_subtypes',
    'ticket_categories', 'ticket_subcategories', 'task_types', 'assets',
    'business_values', 'scope_master_mapping'
  ];
BEGIN
  FOREACH m_tbl IN ARRAY master_tables LOOP
    IF to_regclass('public.' || quote_ident(m_tbl)) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS p2_%I_auth_read ON public.%I', m_tbl, m_tbl);
      EXECUTE format('DROP POLICY IF EXISTS p2_%I_admin_write ON public.%I', m_tbl, m_tbl);
      EXECUTE format(
        'CREATE POLICY p2_%I_auth_read ON public.%I FOR SELECT TO authenticated USING (true)',
        m_tbl, m_tbl
      );
      EXECUTE format(
        'CREATE POLICY p2_%I_admin_write ON public.%I FOR ALL TO authenticated USING (public.fn_is_super_admin() OR public.has_permission_snapshot(''MASTERS_MANAGE'') OR public.has_permission_snapshot(''SYSTEM_MASTERS_MANAGE'')) WITH CHECK (public.fn_is_super_admin() OR public.has_permission_snapshot(''MASTERS_MANAGE'') OR public.has_permission_snapshot(''SYSTEM_MASTERS_MANAGE''))',
        m_tbl, m_tbl
      );
    END IF;
  END LOOP;
END $$;

-- 4e. Audit log tables (authenticated scoped read; restricted inserts)
DROP POLICY IF EXISTS p2_master_audit_read ON public.master_audit_logs;
CREATE POLICY p2_master_audit_read ON public.master_audit_logs
  FOR SELECT TO authenticated
  USING (public.fn_is_super_admin() OR public.has_permission_snapshot('MASTERS_VIEW') OR public.has_permission_snapshot('SYSTEM_MASTERS_VIEW'));

DROP POLICY IF EXISTS p2_user_audit_read ON public.user_master_audit_logs;
CREATE POLICY p2_user_audit_read ON public.user_master_audit_logs
  FOR SELECT TO authenticated
  USING (public.fn_is_super_admin() OR public.has_permission_snapshot('USERS_VIEW') OR user_id = auth.uid());

DROP POLICY IF EXISTS p2_user_audit_insert ON public.user_master_audit_logs;
CREATE POLICY p2_user_audit_insert ON public.user_master_audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.fn_is_super_admin() OR public.has_permission_snapshot('USERS_MANAGE') OR public.has_permission_snapshot('USERS_CREATE') OR public.has_permission_snapshot('USERS_UPDATE'));

DROP POLICY IF EXISTS p2_ticket_audit_insert ON public.ticket_audit_logs;
CREATE POLICY p2_ticket_audit_insert ON public.ticket_audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.fn_is_super_admin() OR public.fn_has_module_access('TASK_WORKFLOW'));

-- 4f. Task Workflow, Ticket, Requirement & Automation child tables
DO $$
DECLARE
  tw_tbl text;
  tw_tables text[] := ARRAY[
    'ticket_chat_messages', 'ticket_macros', 'ticket_relations', 'ticket_scopes',
    'task_dependencies', 'task_milestones', 'requirement_approval_flow',
    'requirement_approval_matrix', 'requirement_impacted_departments',
    'automation_logs', 'automation_rules'
  ];
BEGIN
  FOREACH tw_tbl IN ARRAY tw_tables LOOP
    IF to_regclass('public.' || quote_ident(tw_tbl)) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS p2_%I_task_module_all ON public.%I', tw_tbl, tw_tbl);
      EXECUTE format(
        'CREATE POLICY p2_%I_task_module_all ON public.%I FOR ALL TO authenticated USING (public.fn_is_super_admin() OR public.fn_has_module_access(''TASK_WORKFLOW'')) WITH CHECK (public.fn_is_super_admin() OR public.fn_has_module_access(''TASK_WORKFLOW''))',
        tw_tbl, tw_tbl
      );
    END IF;
  END LOOP;
END $$;

-- 4g. Messenger tables (CHANDAK_MESSENGER module access or Super Admin)
DO $$
DECLARE
  msg_tbl text;
BEGIN
  FOREACH msg_tbl IN ARRAY ARRAY['messenger_conversations', 'messenger_messages', 'messenger_participants', 'messenger_reactions'] LOOP
    IF to_regclass('public.' || quote_ident(msg_tbl)) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS p2_%I_messenger_read ON public.%I', msg_tbl, msg_tbl);
      EXECUTE format(
        'CREATE POLICY p2_%I_messenger_read ON public.%I FOR SELECT TO authenticated USING (public.fn_is_super_admin() OR public.fn_has_module_access(''CHANDAK_MESSENGER'') OR public.fn_has_module_access(''TASK_WORKFLOW''))',
        msg_tbl, msg_tbl
      );
    END IF;
  END LOOP;
END $$;

-- 4h. Vehicle Fleet auxiliary tables (VEHICLE_DESK scoped)
DO $$
DECLARE
  v_tbl text;
  veh_tables text[] := ARRAY[
    'inspection_checklists', 'loan_installments', 'maintenance_schedules',
    'part_suppliers', 'preferred_routes', 'preventive_intervals',
    'purchase_orders', 'registrations', 'road_tax_payments',
    'technicians', 'workshop_bays'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY veh_tables LOOP
    IF to_regclass('public.' || quote_ident(v_tbl)) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS p2_%I_vehicle_read ON public.%I', v_tbl, v_tbl);
      EXECUTE format('DROP POLICY IF EXISTS p2_%I_vehicle_write ON public.%I', v_tbl, v_tbl);
      EXECUTE format(
        'CREATE POLICY p2_%I_vehicle_read ON public.%I FOR SELECT TO authenticated USING (public.fn_is_super_admin() OR public.fn_has_module_access(''VEHICLE_DESK''))',
        v_tbl, v_tbl
      );
      EXECUTE format(
        'CREATE POLICY p2_%I_vehicle_write ON public.%I FOR ALL TO authenticated USING (public.fn_is_super_admin() OR public.fn_has_module_permission(''VEHICLE_DESK'', ''FLEET_SETTINGS'') OR public.fn_has_module_permission(''VEHICLE_DESK'', ''MAINTENANCE_MANAGE'')) WITH CHECK (public.fn_is_super_admin() OR public.fn_has_module_permission(''VEHICLE_DESK'', ''FLEET_SETTINGS'') OR public.fn_has_module_permission(''VEHICLE_DESK'', ''MAINTENANCE_MANAGE''))',
        v_tbl, v_tbl
      );
    END IF;
  END LOOP;
END $$;

-- 5. Populate explicit scoped policies on ALL remaining RLS-enabled zero-policy tables
DO $$
DECLARE
  z record;
BEGIN
  FOR z IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = c.relname
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relrowsecurity = true
    GROUP BY c.relname
    HAVING count(p.policyname) = 0
  LOOP
    -- Always allow service_role explicit bypass policy cleanly
    EXECUTE format(
      'CREATE POLICY p2_zero_service_all ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
      z.relname
    );

    IF z.relname LIKE 'design\_%' ESCAPE '\'
       OR z.relname LIKE 'dmac\_%' ESCAPE '\'
       OR z.relname LIKE 'drawing\_%' ESCAPE '\'
       OR z.relname LIKE 'dms\_%' ESCAPE '\'
    THEN
      EXECUTE format(
        'CREATE POLICY p2_zero_design_read ON public.%I FOR SELECT TO authenticated USING (public.fn_is_super_admin() OR public.fn_has_module_access(''DESIGN_TRACKING''))',
        z.relname
      );
      EXECUTE format(
        'CREATE POLICY p2_zero_design_admin_write ON public.%I FOR ALL TO authenticated USING (public.fn_is_super_admin() OR public.fn_has_module_permission(''DESIGN_TRACKING'', ''DESIGN_SETTINGS'') OR public.fn_has_module_permission(''DESIGN_TRACKING'', ''DMS_SETTINGS'')) WITH CHECK (public.fn_is_super_admin() OR public.fn_has_module_permission(''DESIGN_TRACKING'', ''DESIGN_SETTINGS'') OR public.fn_has_module_permission(''DESIGN_TRACKING'', ''DMS_SETTINGS''))',
        z.relname
      );
    ELSIF z.relname LIKE 'vehicle\_%' ESCAPE '\' THEN
      EXECUTE format(
        'CREATE POLICY p2_zero_vehicle_read ON public.%I FOR SELECT TO authenticated USING (public.fn_is_super_admin() OR public.fn_has_module_access(''VEHICLE_DESK''))',
        z.relname
      );
    ELSIF z.relname IN ('notification_preferences', 'user_notification_summary') THEN
      EXECUTE format(
        'CREATE POLICY p2_zero_self_user_all ON public.%I FOR ALL TO authenticated USING (user_id = auth.uid() OR public.fn_is_super_admin()) WITH CHECK (user_id = auth.uid() OR public.fn_is_super_admin())',
        z.relname
      );
    ELSIF z.relname IN ('workspace_statistics', 'delete_batches') THEN
      EXECUTE format(
        'CREATE POLICY p2_zero_task_read ON public.%I FOR SELECT TO authenticated USING (public.fn_is_super_admin() OR public.fn_has_module_access(''TASK_WORKFLOW''))',
        z.relname
      );
    ELSIF z.relname = 'system_governance_switches' THEN
      EXECUTE format(
        'CREATE POLICY p2_zero_super_read ON public.%I FOR SELECT TO authenticated USING (public.fn_is_super_admin())',
        z.relname
      );
    END IF;
  END LOOP;
END $$;
