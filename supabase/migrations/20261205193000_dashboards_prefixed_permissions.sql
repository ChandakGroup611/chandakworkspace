-- Batch P1-1: Eliminate bare "ADMIN" / "VIEW" / "DETAILS" / "EXPORT" / "SCHEDULE" / "CHAT"
-- permission code collisions from DASHBOARDS by migrating them to DASH_* prefixed codes.

DO $$
DECLARE
  v_map jsonb := '{
    "VIEW": "DASH_VIEW",
    "DETAILS": "DASH_DETAILS",
    "EXPORT": "DASH_EXPORT",
    "SCHEDULE": "DASH_SCHEDULE",
    "CHAT": "DASH_CHAT",
    "ADMIN": "DASH_ADMIN"
  }'::jsonb;
  r record;
  v_new text[];
BEGIN
  -- 1. Migrate module_roles.permissions (text[]) for DASHBOARDS
  FOR r IN
    SELECT role_code, permissions
    FROM public.module_roles
    WHERE module_code = 'DASHBOARDS'
  LOOP
    SELECT COALESCE(
      array_agg(DISTINCT COALESCE(v_map ->> elem, elem)),
      '{}'::text[]
    )
    INTO v_new
    FROM unnest(COALESCE(r.permissions, '{}'::text[])) AS elem;

    UPDATE public.module_roles
    SET permissions = v_new
    WHERE module_code = 'DASHBOARDS' AND role_code = r.role_code;
  END LOOP;

  -- 2. Migrate module_role_overrides.permission_code for DASHBOARDS
  UPDATE public.module_role_overrides
  SET permission_code = COALESCE(v_map ->> permission_code, permission_code)
  WHERE module_code = 'DASHBOARDS'
    AND permission_code IN ('VIEW', 'DETAILS', 'EXPORT', 'SCHEDULE', 'CHAT', 'ADMIN');

  -- 3. Remove any standalone unprefixed DASHBOARDS permissions rows if prefixed rows exist
  UPDATE public.permissions
  SET code = COALESCE(v_map ->> code, code)
  WHERE UPPER(COALESCE(module, '')) = 'DASHBOARDS'
    AND code IN ('VIEW', 'DETAILS', 'EXPORT', 'SCHEDULE', 'CHAT', 'ADMIN')
    AND NOT EXISTS (
      SELECT 1 FROM public.permissions p2
      WHERE p2.code = COALESCE(v_map ->> public.permissions.code, public.permissions.code)
    );
END $$;
