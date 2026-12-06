-- Dedicated Design & Tracking Operational Masters (Departments + Statuses),
-- Module-Level User Department Assignment, and Department-Mapped DMS Document Types.
-- Safe & idempotent migration.

BEGIN;

-- ============================================================================
-- 1. DEDICATED DESIGN & TRACKING DEPARTMENT MASTER (public.design_departments)
--    Separate from Chandak Workspace (public.departments) and Engineering
--    Packages/Disciplines (public.dmac_departments).
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.design_departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  description text,
  sort_order integer NOT NULL DEFAULT 10,
  is_active boolean NOT NULL DEFAULT true,
  is_deleted boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_design_departments_code_active
  ON public.design_departments (upper(code))
  WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_design_departments_active_sort
  ON public.design_departments (is_deleted, is_active, sort_order, name);

ALTER TABLE public.design_departments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p2_zero_service_all ON public.design_departments;
CREATE POLICY p2_zero_service_all ON public.design_departments
  FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS p2_zero_design_read ON public.design_departments;
CREATE POLICY p2_zero_design_read ON public.design_departments
  FOR SELECT TO authenticated
  USING (public.fn_is_super_admin() OR public.fn_has_module_access('DESIGN_TRACKING'::text));

DROP POLICY IF EXISTS p2_zero_design_admin_write ON public.design_departments;
CREATE POLICY p2_zero_design_admin_write ON public.design_departments
  FOR ALL TO authenticated
  USING (
    public.fn_is_super_admin()
    OR public.fn_has_module_permission('DESIGN_TRACKING'::text, 'DESIGN_SETTINGS'::text)
    OR public.fn_has_module_permission('DESIGN_TRACKING'::text, 'DMS_SETTINGS'::text)
  )
  WITH CHECK (
    public.fn_is_super_admin()
    OR public.fn_has_module_permission('DESIGN_TRACKING'::text, 'DESIGN_SETTINGS'::text)
    OR public.fn_has_module_permission('DESIGN_TRACKING'::text, 'DMS_SETTINGS'::text)
  );

-- Seed dedicated Design operational departments
INSERT INTO public.design_departments (code, name, description, sort_order)
SELECT v.code, v.name, v.description, v.sort_order
FROM (VALUES
  ('ARCHITECTURE', 'Architecture', 'Architectural design & coordination team', 10),
  ('STRUCTURAL', 'Structural Engineering', 'Structural design & RCC engineering', 20),
  ('MEP', 'MEP Engineering', 'Mechanical, Electrical, Plumbing & Fire Fighting', 30),
  ('BIM', 'BIM & Coordination', 'BIM modeling and interdisciplinary clash review', 40),
  ('FACADE', 'Facade & Glazing', 'Facade engineering and envelope package team', 50),
  ('INTERIOR', 'Interior Design', 'Interior architecture and finishing specifications', 60),
  ('LANDSCAPE', 'Landscape Design', 'Hardscape, softscape and external development', 70),
  ('LIASIONING', 'Liaisoning & Approvals', 'Municipal approvals, CFO/MOEF/RERA statutory clearances', 80),
  ('CONTRACTS', 'Contracts & Tendering', 'BOQ, tender packages and contractor coordination', 90),
  ('PROJECT_MANAGEMENT', 'Project Management', 'PMC, execution coordination and GFC handover', 100),
  ('QS_BILLING', 'QS & Estimation', 'Quantity surveying, estimation and cost control', 110),
  ('COMPLIANCE', 'Compliance & Legal', 'Regulatory compliance and statutory records', 120),
  ('AUDIT', 'Internal Audit', 'Design & construction audit controls', 130),
  ('ERP', 'ERP Systems', 'Enterprise ERP coordination & governance', 140),
  ('IT', 'IT Administration', 'IT infrastructure & DMS administration', 150)
) AS v(code, name, description, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.design_departments d
  WHERE d.is_deleted = false AND upper(d.code) = upper(v.code)
);

-- ============================================================================
-- 2. DEDICATED DESIGN & TRACKING STATUS MASTER (public.design_statuses)
--    Covers Drawing lifecycle, Transmittal, and RFI statuses independently of
--    Chandak Workspace status_master.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.design_statuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL DEFAULT 'DRAWING',
  code text NOT NULL,
  name text NOT NULL,
  color text NOT NULL DEFAULT '#64748B',
  is_default boolean NOT NULL DEFAULT false,
  is_terminal boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 10,
  is_active boolean NOT NULL DEFAULT true,
  is_deleted boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_design_statuses_scope_code_active
  ON public.design_statuses (upper(scope), upper(code))
  WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_design_statuses_scope_sort
  ON public.design_statuses (is_deleted, is_active, scope, sort_order);

ALTER TABLE public.design_statuses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p2_zero_service_all ON public.design_statuses;
CREATE POLICY p2_zero_service_all ON public.design_statuses
  FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS p2_zero_design_read ON public.design_statuses;
CREATE POLICY p2_zero_design_read ON public.design_statuses
  FOR SELECT TO authenticated
  USING (public.fn_is_super_admin() OR public.fn_has_module_access('DESIGN_TRACKING'::text));

DROP POLICY IF EXISTS p2_zero_design_admin_write ON public.design_statuses;
CREATE POLICY p2_zero_design_admin_write ON public.design_statuses
  FOR ALL TO authenticated
  USING (
    public.fn_is_super_admin()
    OR public.fn_has_module_permission('DESIGN_TRACKING'::text, 'DESIGN_SETTINGS'::text)
    OR public.fn_has_module_permission('DESIGN_TRACKING'::text, 'DMS_SETTINGS'::text)
  )
  WITH CHECK (
    public.fn_is_super_admin()
    OR public.fn_has_module_permission('DESIGN_TRACKING'::text, 'DESIGN_SETTINGS'::text)
    OR public.fn_has_module_permission('DESIGN_TRACKING'::text, 'DMS_SETTINGS'::text)
  );

INSERT INTO public.design_statuses (scope, code, name, color, is_default, is_terminal, sort_order)
SELECT v.scope, v.code, v.name, v.color, v.is_default, v.is_terminal, v.sort_order
FROM (VALUES
  ('DRAWING', 'NOT_SUBMITTED', 'Not Submitted', '#64748B', true, false, 10),
  ('DRAWING', 'UNDER_REVIEW', 'Under Review', '#F59E0B', false, false, 20),
  ('DRAWING', 'RETURNED', 'Revision Requested', '#EF4444', false, false, 30),
  ('DRAWING', 'APPROVED', 'Approved', '#10B981', false, false, 40),
  ('DRAWING', 'GFC', 'Approved (GFC)', '#059669', false, true, 50),
  ('DRAWING', 'SITE_HANDED_OVER', 'Site Handed Over', '#0EA5E9', false, true, 60),
  ('DRAWING', 'SUPERSEDED', 'Superseded', '#94A3B8', false, true, 70),
  ('TRANSMITTAL', 'ISSUED', 'Issued', '#3B82F6', true, false, 10),
  ('TRANSMITTAL', 'ACKNOWLEDGED', 'Acknowledged', '#10B981', false, true, 20),
  ('TRANSMITTAL', 'CANCELLED', 'Cancelled', '#64748B', false, true, 30),
  ('RFI', 'OPEN', 'Open', '#F59E0B', true, false, 10),
  ('RFI', 'IN_REVIEW', 'In Review', '#6366F1', false, false, 20),
  ('RFI', 'ANSWERED', 'Answered', '#0EA5E9', false, false, 30),
  ('RFI', 'CLOSED', 'Closed', '#10B981', false, true, 40)
) AS v(scope, code, name, color, is_default, is_terminal, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.design_statuses s
  WHERE s.is_deleted = false AND upper(s.scope) = upper(v.scope) AND upper(s.code) = upper(v.code)
);

-- ============================================================================
-- 3. DESIGN USER DEPARTMENT ASSIGNMENT & BACKFILL
-- ============================================================================
ALTER TABLE public.design_user_access
  ADD COLUMN IF NOT EXISTS design_department_id uuid REFERENCES public.design_departments(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_design_user_access_dept
  ON public.design_user_access (design_department_id);

-- Backfill any active DESIGN_TRACKING module users who are missing design_user_access
INSERT INTO public.design_user_access (
  user_id, design_role, project_access_type, assigned_project_ids,
  can_matrix_edit, can_drawings_upload, can_drawings_approve_gfc,
  can_transmittals_create, can_rfis_manage, can_masters_manage, updated_by
)
SELECT
  uma.user_id,
  CASE upper(COALESCE(uma.role_code, 'VIEWER'))
    WHEN 'DESIGN_ADMIN' THEN 'DESIGN_ADMIN'
    WHEN 'ADMIN' THEN 'DESIGN_ADMIN'
    WHEN 'DESIGN_LEAD' THEN 'DESIGN_LEAD'
    WHEN 'CONTRIBUTOR' THEN 'DESIGN_COORDINATOR'
    WHEN 'STANDARD' THEN 'DESIGN_COORDINATOR'
    ELSE 'VIEWER'
  END,
  CASE WHEN (uma.scope->>'type') = 'projects' THEN 'SPECIFIC' ELSE 'ALL' END,
  CASE WHEN jsonb_typeof(uma.scope->'project_ids') = 'array'
    THEN ARRAY(SELECT jsonb_array_elements_text(uma.scope->'project_ids'))
    ELSE '{}'::text[]
  END,
  upper(COALESCE(uma.role_code, 'VIEWER')) IN ('DESIGN_ADMIN','ADMIN','DESIGN_LEAD','CONTRIBUTOR','STANDARD'),
  upper(COALESCE(uma.role_code, 'VIEWER')) IN ('DESIGN_ADMIN','ADMIN','DESIGN_LEAD','CONTRIBUTOR','STANDARD'),
  upper(COALESCE(uma.role_code, 'VIEWER')) IN ('DESIGN_ADMIN','ADMIN','DESIGN_LEAD'),
  upper(COALESCE(uma.role_code, 'VIEWER')) IN ('DESIGN_ADMIN','ADMIN','DESIGN_LEAD','CONTRIBUTOR','STANDARD'),
  upper(COALESCE(uma.role_code, 'VIEWER')) IN ('DESIGN_ADMIN','ADMIN','DESIGN_LEAD','CONTRIBUTOR','STANDARD'),
  upper(COALESCE(uma.role_code, 'VIEWER')) IN ('DESIGN_ADMIN','ADMIN'),
  'Migration Backfill'
FROM public.user_module_access uma
WHERE uma.module_code = 'DESIGN_TRACKING'
  AND NOT EXISTS (SELECT 1 FROM public.design_user_access dua WHERE dua.user_id = uma.user_id);

-- Match existing users' Chandak Workspace department (if set) into design_departments
UPDATE public.design_user_access dua
SET design_department_id = dd.id
FROM public.user_master um
JOIN public.departments cd ON cd.id = um.department_id
JOIN public.design_departments dd ON dd.is_deleted = false AND (
  upper(dd.code) = upper(cd.code)
  OR upper(dd.name) = upper(cd.name)
  OR (upper(cd.code) = 'INTERNAL AUDIT' AND upper(dd.code) = 'AUDIT')
  OR (upper(cd.code) = 'LIASIONING' AND upper(dd.code) = 'LIASIONING')
)
WHERE dua.user_id = um.id
  AND dua.design_department_id IS NULL;

-- ============================================================================
-- 4. REPOINT DESIGN & DMS DEPARTMENT FOREIGN KEYS TO public.design_departments
-- ============================================================================
ALTER TABLE public.dmac_transmittals
  DROP CONSTRAINT IF EXISTS dmac_transmittals_recipient_department_id_fkey;
ALTER TABLE public.dmac_transmittals
  ADD CONSTRAINT dmac_transmittals_recipient_department_id_fkey
  FOREIGN KEY (recipient_department_id) REFERENCES public.design_departments(id) ON DELETE SET NULL;

ALTER TABLE public.dms_groups
  DROP CONSTRAINT IF EXISTS dms_groups_department_id_fkey;
ALTER TABLE public.dms_groups
  ADD CONSTRAINT dms_groups_department_id_fkey
  FOREIGN KEY (department_id) REFERENCES public.design_departments(id) ON DELETE SET NULL;

ALTER TABLE public.dms_folder_permissions
  DROP CONSTRAINT IF EXISTS dms_folder_permissions_department_id_fkey;
ALTER TABLE public.dms_folder_permissions
  ADD CONSTRAINT dms_folder_permissions_department_id_fkey
  FOREIGN KEY (department_id) REFERENCES public.design_departments(id) ON DELETE SET NULL;

ALTER TABLE public.dms_document_permissions
  DROP CONSTRAINT IF EXISTS dms_document_permissions_department_id_fkey;
ALTER TABLE public.dms_document_permissions
  ADD CONSTRAINT dms_document_permissions_department_id_fkey
  FOREIGN KEY (department_id) REFERENCES public.design_departments(id) ON DELETE SET NULL;

ALTER TABLE public.drawing_coordination_tracker
  DROP CONSTRAINT IF EXISTS drawing_coordination_tracker_receiving_department_id_fkey;
ALTER TABLE public.drawing_coordination_tracker
  ADD CONSTRAINT drawing_coordination_tracker_receiving_department_id_fkey
  FOREIGN KEY (receiving_department_id) REFERENCES public.design_departments(id) ON DELETE SET NULL;

ALTER TABLE public.drawing_coordination_tracker
  DROP CONSTRAINT IF EXISTS drawing_coordination_tracker_current_responsible_departmen_fkey;
ALTER TABLE public.drawing_coordination_tracker
  ADD CONSTRAINT drawing_coordination_tracker_current_responsible_departmen_fkey
  FOREIGN KEY (current_responsible_department_id) REFERENCES public.design_departments(id) ON DELETE SET NULL;

-- ============================================================================
-- 5. DEPARTMENT MAPPING FOR DMS DOCUMENT TYPES (Document type set *)
-- ============================================================================
ALTER TABLE public.dms_doc_types
  ADD COLUMN IF NOT EXISTS is_common boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.dms_doc_type_departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_type_id uuid NOT NULL REFERENCES public.dms_doc_types(id) ON DELETE CASCADE,
  department_id uuid NOT NULL REFERENCES public.design_departments(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (doc_type_id, department_id)
);

CREATE INDEX IF NOT EXISTS idx_dms_doc_type_departments_dept
  ON public.dms_doc_type_departments (department_id, doc_type_id);

ALTER TABLE public.dms_doc_type_departments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p2_zero_service_all ON public.dms_doc_type_departments;
CREATE POLICY p2_zero_service_all ON public.dms_doc_type_departments
  FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS p2_zero_design_read ON public.dms_doc_type_departments;
CREATE POLICY p2_zero_design_read ON public.dms_doc_type_departments
  FOR SELECT TO authenticated
  USING (public.fn_is_super_admin() OR public.fn_has_module_access('DESIGN_TRACKING'::text));

DROP POLICY IF EXISTS p2_zero_design_admin_write ON public.dms_doc_type_departments;
CREATE POLICY p2_zero_design_admin_write ON public.dms_doc_type_departments
  FOR ALL TO authenticated
  USING (
    public.fn_is_super_admin()
    OR public.fn_has_module_permission('DESIGN_TRACKING'::text, 'DESIGN_SETTINGS'::text)
    OR public.fn_has_module_permission('DESIGN_TRACKING'::text, 'DMS_SETTINGS'::text)
  )
  WITH CHECK (
    public.fn_is_super_admin()
    OR public.fn_has_module_permission('DESIGN_TRACKING'::text, 'DESIGN_SETTINGS'::text)
    OR public.fn_has_module_permission('DESIGN_TRACKING'::text, 'DMS_SETTINGS'::text)
  );

-- Seed sensible defaults for existing 6 document types
UPDATE public.dms_doc_types
SET is_common = true
WHERE code = 'MISC__DOCUMENTS' AND is_common = false;

INSERT INTO public.dms_doc_type_departments (doc_type_id, department_id)
SELECT dt.id, dd.id
FROM public.dms_doc_types dt
JOIN public.design_departments dd ON dd.is_deleted = false AND (
  (dt.code = 'ARCH_DWG' AND dd.code IN ('ARCHITECTURE', 'INTERIOR', 'FACADE', 'LANDSCAPE', 'BIM'))
  OR (dt.code = 'STR_CALC' AND dd.code IN ('STRUCTURAL', 'BIM'))
  OR (dt.code = 'MEP_SPEC' AND dd.code IN ('MEP', 'BIM'))
  OR (dt.code = 'STAT_NOC' AND dd.code IN ('LIASIONING', 'COMPLIANCE'))
  OR (dt.code = 'GFC_TRANS' AND dd.code IN ('ARCHITECTURE', 'STRUCTURAL', 'MEP', 'PROJECT_MANAGEMENT', 'CONTRACTS'))
)
ON CONFLICT (doc_type_id, department_id) DO NOTHING;

-- ============================================================================
-- 6. UPDATE fn_dms_user_departments TO RESOLVE FROM design_departments
-- ============================================================================
CREATE OR REPLACE FUNCTION public.fn_dms_user_departments(p_user uuid)
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'auth'
AS $function$
    SELECT coalesce(array_agg(DISTINCT dept_id), '{}')
    FROM (
        SELECT dua.design_department_id AS dept_id
        FROM public.design_user_access dua
        JOIN public.design_departments dd ON dd.id = dua.design_department_id
        JOIN public.user_master um ON um.id = dua.user_id
        WHERE dua.user_id = p_user
          AND dua.design_department_id IS NOT NULL
          AND coalesce(um.is_active, true) = true
          AND coalesce(um.is_deleted, false) = false
          AND dd.is_deleted = false
          AND dd.is_active = true
        UNION
        SELECT dd.id AS dept_id
        FROM public.user_master um
        JOIN public.departments cd ON cd.id = um.department_id
        JOIN public.design_departments dd ON dd.is_deleted = false AND dd.is_active = true
         AND (
           upper(dd.code) = upper(cd.code)
           OR upper(dd.name) = upper(cd.name)
           OR (upper(cd.code) = 'INTERNAL AUDIT' AND upper(dd.code) = 'AUDIT')
         )
        WHERE um.id = p_user
          AND coalesce(um.is_active, true) = true
          AND coalesce(um.is_deleted, false) = false
          AND coalesce(cd.is_deleted, false) = false
    ) s
$function$;

COMMIT;
