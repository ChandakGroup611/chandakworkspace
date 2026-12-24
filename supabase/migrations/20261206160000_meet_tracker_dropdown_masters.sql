-- Chandak Meet Task Tracker — Master-Driven Dropdown Tables & Status Alignment
-- Covers: meet_tracker_target_modes, meet_tracker_item_kinds, COMPLETED status alignment

BEGIN;

-- ============================================================================
-- 1. TARGET MODES MASTER
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.meet_tracker_target_modes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  requires_date boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 10,
  is_active boolean NOT NULL DEFAULT true,
  is_deleted boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_meet_tracker_target_modes_code
  ON public.meet_tracker_target_modes (upper(code)) WHERE is_deleted = false;

-- ============================================================================
-- 2. ITEM KINDS / RECORD TYPES MASTER
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.meet_tracker_item_kinds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  sort_order integer NOT NULL DEFAULT 10,
  is_active boolean NOT NULL DEFAULT true,
  is_deleted boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_meet_tracker_item_kinds_code
  ON public.meet_tracker_item_kinds (upper(code)) WHERE is_deleted = false;

-- ============================================================================
-- 3. RLS POLICIES (matching meet_tracker_* governance)
-- ============================================================================
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['meet_tracker_target_modes', 'meet_tracker_item_kinds']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS p2_zero_service_all ON public.%I', t);
    EXECUTE format('CREATE POLICY p2_zero_service_all ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t);

    EXECUTE format('DROP POLICY IF EXISTS p2_zero_meet_read ON public.%I', t);
    EXECUTE format('CREATE POLICY p2_zero_meet_read ON public.%I FOR SELECT TO authenticated USING (public.fn_is_super_admin() OR public.fn_has_module_access(''CHANDAK_MEET''::text))', t);

    EXECUTE format('DROP POLICY IF EXISTS p2_zero_meet_admin_write ON public.%I', t);
    EXECUTE format('CREATE POLICY p2_zero_meet_admin_write ON public.%I FOR ALL TO authenticated USING (public.fn_is_super_admin() OR public.fn_meet_is_admin(auth.uid()) OR public.fn_has_module_permission(''CHANDAK_MEET''::text, ''MEET_SETTINGS''::text)) WITH CHECK (public.fn_is_super_admin() OR public.fn_meet_is_admin(auth.uid()) OR public.fn_has_module_permission(''CHANDAK_MEET''::text, ''MEET_SETTINGS''::text))', t);
  END LOOP;
END $$;

-- ============================================================================
-- 4. SEED MASTER DATA
-- ============================================================================
INSERT INTO public.meet_tracker_target_modes (code, name, requires_date, sort_order)
SELECT v.code, v.name, v.requires_date, v.sort_order
FROM (VALUES
  ('DATE', 'Scheduled Target Date', true, 10),
  ('ACTION', 'Action', false, 20),
  ('INFO_ACTION', 'Info & Action', false, 30),
  ('TBD', 'TBD', false, 40)
) AS v(code, name, requires_date, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.meet_tracker_target_modes tm WHERE tm.is_deleted = false AND upper(tm.code) = upper(v.code)
);

INSERT INTO public.meet_tracker_item_kinds (code, name, sort_order)
SELECT v.code, v.name, v.sort_order
FROM (VALUES
  ('RED_FLAG', 'Critical Red Flag', 10),
  ('READINESS_MILESTONE', 'Project Readiness Milestone', 20)
) AS v(code, name, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.meet_tracker_item_kinds ik WHERE ik.is_deleted = false AND upper(ik.code) = upper(v.code)
);

INSERT INTO public.meet_tracker_statuses (code, name, color_hex, is_default, is_terminal, sort_order)
SELECT v.code, v.name, v.color_hex, v.is_default, v.is_terminal, v.sort_order
FROM (VALUES
  ('COMPLETED', 'Completed', '#10B981', false, true, 45)
) AS v(code, name, color_hex, is_default, is_terminal, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.meet_tracker_statuses s WHERE s.is_deleted = false AND upper(s.code) = upper(v.code)
);

COMMIT;
