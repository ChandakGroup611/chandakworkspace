-- Universal RBAC Core Sync, Realtime Versioning, Dependency Triggers & Backfill
-- Approved Migration Batch 1A: Non-destructive backfill before removing fallbacks

BEGIN;

-- 1. Ensure all 9 registered modules exist cleanly in modules_master
INSERT INTO public.modules_master (code, name, description, icon, route_path, display_order, is_active)
VALUES
  ('TASK_WORKFLOW', 'Task & Workspace Management', 'Workspaces, task boards, sprints, tickets, SLA governance, and requirements', 'FolderKanban', '/', 1, true),
  ('VEHICLE_DESK', 'Vehicle Management Desk', 'Fleet roster, vehicle requisition, drivers, trips, and maintenance logistics', 'Car', '/vehicle', 2, true),
  ('DESIGN_TRACKING', 'Design & Drawing Tracking', 'Drawing register, revisions, GFC authorization, RFIs, transmittals, and Enterprise DMS', 'Compass', '/design/matrix', 3, true),
  ('CHANDAK_MEET', 'Chandak Meet', 'Enterprise meeting governance, agendas, live sessions, MOM, and action tracking', 'Calendar', '/meet', 4, true),
  ('DASHBOARDS', 'Executive Dashboards', 'Executive and departmental dashboards on live data (IT, Marketing, Admin, Engineering, SFDC)', 'LineChart', '/dashboards', 5, true),
  ('ORG_BUDGET', 'Organization Budget', 'Project, tower and department budgets, versions, cost incurred, and financial reports', 'Wallet', '/budget', 6, true),
  ('AMC', 'AMC & Subscriptions', 'Annual maintenance contracts, warranty tracking, and vendor service level agreements', 'ShieldAlert', '/amc', 7, true),
  ('AUDIT_LENS', 'Chandak Audit Lens', 'Internal audit universe, RBAP planning, engagements, fieldwork, evidence vault, findings, CAPA, MahaRERA & real estate audits', 'ShieldCheck', '/audit', 8, true),
  ('CHANDAK_MESSENGER', 'Chandak Messenger', 'Enterprise real-time direct messaging, group channels, and file sharing', 'MessageSquare', '/messenger', 9, true)
ON CONFLICT (code) DO UPDATE
SET
  name = EXCLUDED.name,
  description = COALESCE(EXCLUDED.description, public.modules_master.description),
  icon = COALESCE(EXCLUDED.icon, public.modules_master.icon),
  route_path = COALESCE(EXCLUDED.route_path, public.modules_master.route_path),
  is_active = true,
  updated_at = now();

-- 2. Ensure missing permissions & roles exist in module_roles without overwriting customized admin changes
-- Restore SLA_VIEW + add sub-module view codes cleanly for uncustomized TASK_WORKFLOW roles
UPDATE public.module_roles
SET permissions = ARRAY(
  SELECT DISTINCT p FROM unnest(
    permissions || ARRAY['SLA_VIEW', 'REPORTS_VIEW', 'ENROLLED_WORKSPACES_VIEW']
  ) AS p ORDER BY p
)
WHERE module_code = 'TASK_WORKFLOW'
  AND role_code IN ('STANDARD', 'VIEWER', 'MEMBER')
  AND NOT is_customized;

UPDATE public.module_roles
SET permissions = ARRAY(
  SELECT DISTINCT p FROM unnest(
    permissions || ARRAY[
      'SLA_VIEW', 'REPORTS_VIEW', 'ENROLLED_WORKSPACES_VIEW',
      'TASKS_TRANSFER_VIEW', 'REQUIREMENTS_APPROVALS_VIEW', 'REQUIREMENTS_REPORTS_VIEW'
    ]
  ) AS p ORDER BY p
)
WHERE module_code = 'TASK_WORKFLOW'
  AND role_code = 'MANAGER'
  AND NOT is_customized;

UPDATE public.module_roles
SET permissions = ARRAY(
  SELECT DISTINCT p FROM unnest(
    permissions || ARRAY[
      'SLA_VIEW', 'SLA_CONFIG', 'REPORTS_VIEW', 'ENROLLED_WORKSPACES_VIEW',
      'TASKS_TRANSFER_VIEW', 'REQUIREMENTS_APPROVALS_VIEW', 'REQUIREMENTS_REPORTS_VIEW'
    ]
  ) AS p ORDER BY p
)
WHERE module_code = 'TASK_WORKFLOW'
  AND role_code = 'WORKSPACE_ADMIN'
  AND NOT is_customized;

-- Upgrade AMC module_roles with granular CREATE/UPDATE/DELETE alongside AMC_VIEW/AMC_MANAGE
UPDATE public.module_roles
SET permissions = ARRAY['AMC_VIEW', 'AMC_CREATE', 'AMC_UPDATE', 'AMC_DELETE', 'AMC_MANAGE']
WHERE module_code = 'AMC' AND role_code = 'AMC_ADMIN' AND NOT is_customized;

-- Add FLEET_WORKSHOP + extra view permissions in VEHICLE_DESK module_roles
INSERT INTO public.module_roles (module_code, role_code, name, description, permissions, is_system, is_customized)
VALUES (
  'VEHICLE_DESK',
  'FLEET_WORKSHOP',
  'Fleet Workshop',
  'Workshop maintenance & spare parts manager scoped to assigned fleet repairs.',
  ARRAY['VEHICLES_VIEW', 'MAINTENANCE_VIEW', 'MAINTENANCE_MANAGE', 'PARTS_VENDORS_MANAGE'],
  false,
  false
)
ON CONFLICT (module_code, role_code) DO NOTHING;

UPDATE public.module_roles
SET permissions = ARRAY(
  SELECT DISTINCT p FROM unnest(permissions || ARRAY['ALERTS_VIEW', 'REPORTS_VIEW']) AS p ORDER BY p
)
WHERE module_code = 'VEHICLE_DESK'
  AND role_code IN ('STANDARD', 'FLEET_LEAD')
  AND NOT is_customized;

UPDATE public.module_roles
SET permissions = ARRAY(
  SELECT DISTINCT p FROM unnest(permissions || ARRAY['VEHICLES_DELETE', 'ALERTS_VIEW', 'REPORTS_VIEW']) AS p ORDER BY p
)
WHERE module_code = 'VEHICLE_DESK'
  AND role_code = 'FLEET_ADMIN'
  AND NOT is_customized;

-- Ensure CHANDAK_MESSENGER has mandatory STANDARD system role in module_roles
INSERT INTO public.module_roles (module_code, role_code, name, description, permissions, is_system, is_customized)
VALUES (
  'CHANDAK_MESSENGER',
  'STANDARD',
  'Messenger User',
  'Standard workspace user who can view channels, send DMs, and create group chats.',
  ARRAY['MESSENGER_ACCESS', 'MESSENGER_SEND', 'MESSENGER_GROUP_CREATE'],
  true,
  false
)
ON CONFLICT (module_code, role_code) DO NOTHING;

-- 3. Backfill legacy user_modules, budget_members, design_user_access, fleet_user_access into canonical user_module_access
-- 3a. From budget_members -> ORG_BUDGET
INSERT INTO public.user_module_access (user_id, module_code, role_code, scope, is_default)
SELECT
  bm.user_id,
  'ORG_BUDGET',
  CASE
    WHEN lower(br.name) LIKE '%admin%' THEN 'BUDGET_ADMIN'
    WHEN lower(br.name) LIKE '%manage%' OR lower(br.name) LIKE '%approv%' THEN 'APPROVER'
    WHEN lower(br.name) LIKE '%prepar%' THEN 'PREPARER'
    WHEN lower(br.name) LIKE '%dept%' OR lower(br.name) LIKE '%edit%' THEN 'DEPT_EDITOR'
    WHEN lower(br.name) LIKE '%view%' THEN 'VIEWER'
    ELSE 'STANDARD'
  END,
  CASE
    WHEN bm.project_ids IS NOT NULL AND array_length(bm.project_ids, 1) > 0
      THEN jsonb_build_object('type', 'projects', 'project_ids', to_jsonb(bm.project_ids))
    ELSE jsonb_build_object('type', 'all')
  END,
  false
FROM public.budget_members bm
JOIN public.budget_roles br ON br.id = bm.role_id
JOIN public.user_master um ON um.id = bm.user_id AND NOT um.is_deleted
WHERE bm.active = true
  AND NOT EXISTS (
    SELECT 1 FROM public.user_module_access uma
    WHERE uma.user_id = bm.user_id AND uma.module_code = 'ORG_BUDGET'
  );

-- 3b. From design_user_access -> DESIGN_TRACKING
INSERT INTO public.user_module_access (user_id, module_code, role_code, scope, is_default)
SELECT
  dua.user_id,
  'DESIGN_TRACKING',
  CASE
    WHEN upper(dua.design_role) IN ('DESIGN_ADMIN', 'DESIGN_LEAD', 'STANDARD', 'VIEWER') THEN upper(dua.design_role)
    WHEN upper(dua.design_role) IN ('DESIGN_COORDINATOR', 'DESIGN_ARCHITECT', 'CONSULTANT', 'TPQA_AUDITOR') THEN 'DESIGN_LEAD'
    WHEN upper(dua.design_role) IN ('SITE_ENGINEER', 'CONTRIBUTOR', 'DMS_FOLDER') THEN 'STANDARD'
    ELSE 'VIEWER'
  END,
  CASE
    WHEN upper(coalesce(dua.project_access_type, 'ALL')) = 'NONE'
      THEN jsonb_build_object('type', 'none')
    WHEN dua.assigned_project_ids IS NOT NULL AND array_length(dua.assigned_project_ids, 1) > 0
      THEN jsonb_build_object('type', 'projects', 'project_ids', to_jsonb(dua.assigned_project_ids))
    ELSE jsonb_build_object('type', 'all')
  END,
  false
FROM public.design_user_access dua
JOIN public.user_master um ON um.id = dua.user_id AND NOT um.is_deleted
WHERE NOT EXISTS (
  SELECT 1 FROM public.user_module_access uma
  WHERE uma.user_id = dua.user_id AND uma.module_code = 'DESIGN_TRACKING'
);

-- 3c. From fleet_user_access -> VEHICLE_DESK
INSERT INTO public.user_module_access (user_id, module_code, role_code, scope, is_default)
SELECT
  fua.user_id,
  'VEHICLE_DESK',
  CASE
    WHEN upper(fua.fleet_role) IN ('FLEET_ADMIN', 'FLEET_LEAD', 'FLEET_WORKSHOP', 'STANDARD', 'VIEWER') THEN upper(fua.fleet_role)
    WHEN upper(fua.fleet_role) IN ('FLEET_DISPATCHER') THEN 'FLEET_LEAD'
    WHEN upper(fua.fleet_role) IN ('FLEET_STAFF', 'TRAVELER', 'DRIVER', 'REQUESTER') THEN 'STANDARD'
    WHEN upper(fua.fleet_role) = 'FLEET_VIEWER' THEN 'VIEWER'
    ELSE 'STANDARD'
  END,
  CASE
    WHEN upper(coalesce(fua.scope_type, 'ALL_VEHICLES')) = 'NONE'
      THEN jsonb_build_object('type', 'none')
    WHEN fua.assigned_vehicle_ids IS NOT NULL AND array_length(fua.assigned_vehicle_ids, 1) > 0
      THEN jsonb_build_object('type', 'vehicles', 'vehicle_ids', to_jsonb(fua.assigned_vehicle_ids))
    ELSE jsonb_build_object('type', 'all')
  END,
  false
FROM public.fleet_user_access fua
JOIN public.user_master um ON um.id = fua.user_id AND NOT um.is_deleted
WHERE NOT EXISTS (
  SELECT 1 FROM public.user_module_access uma
  WHERE uma.user_id = fua.user_id AND uma.module_code = 'VEHICLE_DESK'
);

-- 3d. From remaining user_modules rows without user_module_access
INSERT INTO public.user_module_access (user_id, module_code, role_code, scope, is_default)
SELECT
  umod.user_id,
  mm.code,
  'STANDARD',
  jsonb_build_object('type', 'all'),
  umod.is_default
FROM public.user_modules umod
JOIN public.modules_master mm ON mm.id = umod.module_id
JOIN public.user_master u ON u.id = umod.user_id AND NOT u.is_deleted
WHERE mm.code <> 'AMC'
  AND NOT EXISTS (
    SELECT 1 FROM public.user_module_access uma
    WHERE uma.user_id = umod.user_id AND uma.module_code = mm.code
  );

-- 4. Clean contradictory dependency states in design_rbac_policies & fleet_rbac_policies and enforce via triggers
UPDATE public.design_rbac_policies
SET
  can_read = false,
  can_create = false,
  can_update = false,
  can_delete = false,
  can_approve = false,
  can_export = false,
  updated_at = now()
WHERE upper(coalesce(ticket_access_scope, 'ALL')) = 'NONE'
   OR can_read = false;

UPDATE public.fleet_rbac_policies
SET
  can_read = false,
  can_create = false,
  can_update = false,
  can_delete = false,
  can_approve = false,
  can_export = false,
  updated_at = now()
WHERE upper(coalesce(movement_access_scope, 'ALL')) = 'NONE'
   OR can_read = false;

CREATE OR REPLACE FUNCTION public.fn_enforce_design_policy_dependencies()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF upper(coalesce(NEW.ticket_access_scope, 'ALL')) = 'NONE' OR NOT coalesce(NEW.can_read, false) THEN
    NEW.can_read := false;
    NEW.can_create := false;
    NEW.can_update := false;
    NEW.can_delete := false;
    NEW.can_approve := false;
    NEW.can_export := false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_design_policy_dependencies ON public.design_rbac_policies;
CREATE TRIGGER trg_enforce_design_policy_dependencies
  BEFORE INSERT OR UPDATE ON public.design_rbac_policies
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_design_policy_dependencies();

CREATE OR REPLACE FUNCTION public.fn_enforce_fleet_policy_dependencies()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF upper(coalesce(NEW.movement_access_scope, 'ALL')) = 'NONE' OR NOT coalesce(NEW.can_read, false) THEN
    NEW.can_read := false;
    NEW.can_create := false;
    NEW.can_update := false;
    NEW.can_delete := false;
    NEW.can_approve := false;
    NEW.can_export := false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_fleet_policy_dependencies ON public.fleet_rbac_policies;
CREATE TRIGGER trg_enforce_fleet_policy_dependencies
  BEFORE INSERT OR UPDATE ON public.fleet_rbac_policies
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_fleet_policy_dependencies();

-- 5. Retire automatic default TASK_WORKFLOW / VEHICLE_DESK / DESIGN_TRACKING assignment trigger for new users
DROP TRIGGER IF EXISTS trg_assign_default_user_modules ON public.user_master;
DROP FUNCTION IF EXISTS public.handle_new_user_module_assignment();

-- 6. Lightweight non-sensitive permission version table for live Realtime active-session synchronization
CREATE TABLE IF NOT EXISTS public.user_permission_versions (
  user_id uuid PRIMARY KEY REFERENCES public.user_master(id) ON DELETE CASCADE,
  version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

ALTER TABLE public.user_permission_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own permission version" ON public.user_permission_versions;
CREATE POLICY "Users can read own permission version"
  ON public.user_permission_versions
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

INSERT INTO public.user_permission_versions (user_id, version, updated_at)
SELECT id, 1, now()
FROM public.user_master
WHERE NOT is_deleted
ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.fn_bump_user_permission_version(
  p_user_id uuid,
  p_actor uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF p_user_id IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO public.user_permission_versions (user_id, version, updated_at, updated_by)
  SELECT p_user_id, 1, now(), p_actor
  FROM public.user_master um
  WHERE um.id = p_user_id
  ON CONFLICT (user_id) DO UPDATE
  SET
    version = public.user_permission_versions.version + 1,
    updated_at = now(),
    updated_by = COALESCE(p_actor, public.user_permission_versions.updated_by);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_bump_module_permission_versions(
  p_module_code text,
  p_role_code text DEFAULT NULL,
  p_actor uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid;
BEGIN
  FOR v_uid IN
    SELECT DISTINCT uma.user_id
    FROM public.user_module_access uma
    WHERE uma.module_code = p_module_code
      AND (p_role_code IS NULL OR upper(uma.role_code) = upper(p_role_code))
  LOOP
    PERFORM public.fn_bump_user_permission_version(v_uid, p_actor);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_trg_bump_permission_version()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid;
  v_mod text;
  v_role text;
  v_role_id bigint;
BEGIN
  IF TG_TABLE_NAME IN ('user_module_access', 'user_modules', 'design_user_access', 'fleet_user_access', 'budget_members', 'user_roles') THEN
    v_uid := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
    PERFORM public.fn_bump_user_permission_version(v_uid, NULL);
    IF TG_OP = 'UPDATE' AND OLD.user_id IS DISTINCT FROM NEW.user_id THEN
      PERFORM public.fn_bump_user_permission_version(OLD.user_id, NULL);
    END IF;
  ELSIF TG_TABLE_NAME = 'user_master' THEN
    IF TG_OP = 'INSERT' OR OLD.role_id IS DISTINCT FROM NEW.role_id OR OLD.is_active IS DISTINCT FROM NEW.is_active OR OLD.is_deleted IS DISTINCT FROM NEW.is_deleted THEN
      PERFORM public.fn_bump_user_permission_version(NEW.id, NULL);
    END IF;
  ELSIF TG_TABLE_NAME IN ('module_roles', 'module_role_overrides') THEN
    v_mod := CASE WHEN TG_OP = 'DELETE' THEN OLD.module_code ELSE NEW.module_code END;
    v_role := CASE WHEN TG_OP = 'DELETE' THEN OLD.role_code ELSE NEW.role_code END;
    PERFORM public.fn_bump_module_permission_versions(v_mod, v_role, NULL);
  ELSIF TG_TABLE_NAME = 'budget_role_permissions' THEN
    v_role_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.role_id ELSE NEW.role_id END;
    FOR v_uid IN SELECT DISTINCT user_id FROM public.budget_members WHERE role_id = v_role_id AND active LOOP
      PERFORM public.fn_bump_user_permission_version(v_uid, NULL);
    END LOOP;
  ELSIF TG_TABLE_NAME = 'role_permissions' THEN
    v_role_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.role_id ELSE NEW.role_id END;
    FOR v_uid IN
      SELECT DISTINCT id FROM public.user_master WHERE role_id = v_role_id AND NOT is_deleted
      UNION
      SELECT DISTINCT user_id FROM public.user_roles WHERE role_id = v_role_id
    LOOP
      PERFORM public.fn_bump_user_permission_version(v_uid, NULL);
    END LOOP;
  ELSIF TG_TABLE_NAME IN ('dms_folder_permissions', 'dms_workspace_members') THEN
    v_uid := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
    IF v_uid IS NOT NULL THEN
      PERFORM public.fn_bump_user_permission_version(v_uid, NULL);
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_bump_pv_uma ON public.user_module_access;
CREATE TRIGGER trg_bump_pv_uma AFTER INSERT OR UPDATE OR DELETE ON public.user_module_access FOR EACH ROW EXECUTE FUNCTION public.fn_trg_bump_permission_version();

DROP TRIGGER IF EXISTS trg_bump_pv_umod ON public.user_modules;
CREATE TRIGGER trg_bump_pv_umod AFTER INSERT OR UPDATE OR DELETE ON public.user_modules FOR EACH ROW EXECUTE FUNCTION public.fn_trg_bump_permission_version();

DROP TRIGGER IF EXISTS trg_bump_pv_mroles ON public.module_roles;
CREATE TRIGGER trg_bump_pv_mroles AFTER INSERT OR UPDATE OR DELETE ON public.module_roles FOR EACH ROW EXECUTE FUNCTION public.fn_trg_bump_permission_version();

DROP TRIGGER IF EXISTS trg_bump_pv_mover ON public.module_role_overrides;
CREATE TRIGGER trg_bump_pv_mover AFTER INSERT OR UPDATE OR DELETE ON public.module_role_overrides FOR EACH ROW EXECUTE FUNCTION public.fn_trg_bump_permission_version();

DROP TRIGGER IF EXISTS trg_bump_pv_umaster ON public.user_master;
CREATE TRIGGER trg_bump_pv_umaster AFTER INSERT OR UPDATE ON public.user_master FOR EACH ROW EXECUTE FUNCTION public.fn_trg_bump_permission_version();

DROP TRIGGER IF EXISTS trg_bump_pv_uroles ON public.user_roles;
CREATE TRIGGER trg_bump_pv_uroles AFTER INSERT OR UPDATE OR DELETE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.fn_trg_bump_permission_version();

DROP TRIGGER IF EXISTS trg_bump_pv_bmembers ON public.budget_members;
CREATE TRIGGER trg_bump_pv_bmembers AFTER INSERT OR UPDATE OR DELETE ON public.budget_members FOR EACH ROW EXECUTE FUNCTION public.fn_trg_bump_permission_version();

DROP TRIGGER IF EXISTS trg_bump_pv_bperms ON public.budget_role_permissions;
CREATE TRIGGER trg_bump_pv_bperms AFTER INSERT OR UPDATE OR DELETE ON public.budget_role_permissions FOR EACH ROW EXECUTE FUNCTION public.fn_trg_bump_permission_version();

DROP TRIGGER IF EXISTS trg_bump_pv_rperms ON public.role_permissions;
CREATE TRIGGER trg_bump_pv_rperms AFTER INSERT OR UPDATE OR DELETE ON public.role_permissions FOR EACH ROW EXECUTE FUNCTION public.fn_trg_bump_permission_version();

DROP TRIGGER IF EXISTS trg_bump_pv_dua ON public.design_user_access;
CREATE TRIGGER trg_bump_pv_dua AFTER INSERT OR UPDATE OR DELETE ON public.design_user_access FOR EACH ROW EXECUTE FUNCTION public.fn_trg_bump_permission_version();

DROP TRIGGER IF EXISTS trg_bump_pv_fua ON public.fleet_user_access;
CREATE TRIGGER trg_bump_pv_fua AFTER INSERT OR UPDATE OR DELETE ON public.fleet_user_access FOR EACH ROW EXECUTE FUNCTION public.fn_trg_bump_permission_version();

DROP TRIGGER IF EXISTS trg_bump_pv_dms_fp ON public.dms_folder_permissions;
CREATE TRIGGER trg_bump_pv_dms_fp AFTER INSERT OR UPDATE OR DELETE ON public.dms_folder_permissions FOR EACH ROW EXECUTE FUNCTION public.fn_trg_bump_permission_version();

-- 7. Publish permission version & RBAC tables to supabase_realtime safely
DO $$
DECLARE
  tbl text;
  tbls text[] := ARRAY[
    'user_permission_versions',
    'user_module_access',
    'user_modules',
    'module_roles',
    'module_role_overrides',
    'user_master',
    'user_roles',
    'design_user_access',
    'fleet_user_access',
    'budget_members',
    'budget_role_permissions'
  ];
BEGIN
  FOREACH tbl IN ARRAY tbls LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN undefined_object THEN NULL;
    END;
  END LOOP;
END $$;

COMMIT;
