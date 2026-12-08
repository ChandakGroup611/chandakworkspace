-- ============================================================================
-- Migration: DMS Index Grouping Master (Department-Scoped + Field Placement)
-- Additive-only: preserves all existing DMS tables, columns, and workflows.
-- ============================================================================

-- 1. Extend dms_field_groups with department-common flag, description, active state, and audit timestamps
ALTER TABLE public.dms_field_groups
  ADD COLUMN IF NOT EXISTS is_common BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS created_by UUID,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- 2. Multi-department mapping for DMS Index Groups (mirrors dms_doc_type_departments)
CREATE TABLE IF NOT EXISTS public.dms_field_group_departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  field_group_id UUID NOT NULL REFERENCES public.dms_field_groups(id) ON DELETE CASCADE,
  department_id UUID NOT NULL REFERENCES public.design_departments(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (field_group_id, department_id)
);

CREATE INDEX IF NOT EXISTS idx_dms_fg_depts_group ON public.dms_field_group_departments(field_group_id);
CREATE INDEX IF NOT EXISTS idx_dms_fg_depts_dept ON public.dms_field_group_departments(department_id);

ALTER TABLE public.dms_field_group_departments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "dms_field_group_departments_service_all" ON public.dms_field_group_departments;
CREATE POLICY "dms_field_group_departments_service_all"
  ON public.dms_field_group_departments
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 3. Extend dms_field_definitions with sort order, placeholder, active flag, and placement toggles
ALTER TABLE public.dms_field_definitions
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS placeholder TEXT,
  ADD COLUMN IF NOT EXISTS show_on_upload BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_in_list BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS show_in_detail BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_in_search BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_dms_field_defs_group_sort
  ON public.dms_field_definitions(field_group_id, sort_order)
  WHERE deleted_at IS NULL;
