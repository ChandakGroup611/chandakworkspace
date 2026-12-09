-- Scope-aware & parent-aware partial unique indexes for System Masters.
-- Allows the same master code across different operational scopes (scope_id),
-- different parent entities (system_id, module_id, issue_type_id, category_id, department_id),
-- and after soft deletion (is_deleted = false), while blocking duplicates within the same scope & parent.

-- 1. Child tables (unique per scope_id + parent FK + code when active)
ALTER TABLE public.software_modules DROP CONSTRAINT IF EXISTS software_modules_scope_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_software_modules_scope_parent_code
  ON public.software_modules (
    COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(system_id, '00000000-0000-0000-0000-000000000000'::uuid),
    UPPER(TRIM(code))
  )
  WHERE is_deleted = false;

ALTER TABLE public.software_submodules DROP CONSTRAINT IF EXISTS software_submodules_scope_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_software_submodules_scope_parent_code
  ON public.software_submodules (
    COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(module_id, '00000000-0000-0000-0000-000000000000'::uuid),
    UPPER(TRIM(code))
  )
  WHERE is_deleted = false;

ALTER TABLE public.issue_subtypes DROP CONSTRAINT IF EXISTS issue_subtypes_scope_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_issue_subtypes_scope_parent_code
  ON public.issue_subtypes (
    COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(issue_type_id, '00000000-0000-0000-0000-000000000000'::uuid),
    UPPER(TRIM(code))
  )
  WHERE is_deleted = false;

ALTER TABLE public.ticket_subcategories DROP CONSTRAINT IF EXISTS ticket_subcategories_scope_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_ticket_subcategories_scope_parent_code
  ON public.ticket_subcategories (
    COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(category_id, '00000000-0000-0000-0000-000000000000'::uuid),
    UPPER(TRIM(code))
  )
  WHERE is_deleted = false;

ALTER TABLE public.designations DROP CONSTRAINT IF EXISTS designations_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_designations_scope_dept_code
  ON public.designations (
    COALESCE(scope_id, 0),
    COALESCE(department_id, '00000000-0000-0000-0000-000000000000'::uuid),
    UPPER(TRIM(code))
  )
  WHERE is_deleted = false;

-- 2. Scoped top-level System Masters (unique per scope_id + code when active)
ALTER TABLE public.departments DROP CONSTRAINT IF EXISTS departments_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_departments_scope_code
  ON public.departments (
    COALESCE(scope_id, 0),
    UPPER(TRIM(code))
  )
  WHERE is_deleted = false;

ALTER TABLE public.issue_types DROP CONSTRAINT IF EXISTS issue_types_scope_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_issue_types_scope_code
  ON public.issue_types (
    COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid),
    UPPER(TRIM(code))
  )
  WHERE is_deleted = false;

ALTER TABLE public.ticket_categories DROP CONSTRAINT IF EXISTS ticket_categories_scope_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_ticket_categories_scope_code
  ON public.ticket_categories (
    COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid),
    UPPER(TRIM(code))
  )
  WHERE is_deleted = false;

ALTER TABLE public.software_systems DROP CONSTRAINT IF EXISTS software_systems_scope_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_software_systems_scope_code
  ON public.software_systems (
    COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid),
    UPPER(TRIM(code))
  )
  WHERE is_deleted = false;

ALTER TABLE public.status_master DROP CONSTRAINT IF EXISTS status_master_code_scope_key;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_status_master_scope_code
  ON public.status_master (
    COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid),
    UPPER(TRIM(status_code))
  )
  WHERE is_deleted = false;

ALTER TABLE public.priority_master DROP CONSTRAINT IF EXISTS priority_master_code_scope_key;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_priority_master_scope_code
  ON public.priority_master (
    COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid),
    UPPER(TRIM(priority_code))
  )
  WHERE is_deleted = false;

ALTER TABLE public.assets DROP CONSTRAINT IF EXISTS assets_scope_code_key;
ALTER TABLE public.assets DROP CONSTRAINT IF EXISTS assets_asset_tag_key;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_assets_scope_code
  ON public.assets (
    COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid),
    UPPER(TRIM(code))
  )
  WHERE is_deleted = false;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_assets_scope_tag
  ON public.assets (
    COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid),
    UPPER(TRIM(asset_tag))
  )
  WHERE is_deleted = false;

-- 3. Unscoped global masters (partial active-only indexes so deleted records can be recreated)
ALTER TABLE public.company_master DROP CONSTRAINT IF EXISTS company_master_company_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_company_master_code
  ON public.company_master (UPPER(TRIM(company_code)))
  WHERE is_deleted = false;

ALTER TABLE public.fleet_insurance_vendors DROP CONSTRAINT IF EXISTS fleet_insurance_vendors_code_key;
ALTER TABLE public.fleet_insurance_vendors DROP CONSTRAINT IF EXISTS fleet_insurance_vendors_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_fleet_insurance_vendors_code
  ON public.fleet_insurance_vendors (UPPER(TRIM(code)))
  WHERE is_deleted = false AND code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_fleet_insurance_vendors_name
  ON public.fleet_insurance_vendors (LOWER(TRIM(name)))
  WHERE is_deleted = false;
