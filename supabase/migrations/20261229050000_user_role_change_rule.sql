-- Who can change a person's access role.
-- The app's server checks the rule (Super Admin, or the person's L1 or L2) and saves the change.
-- This script makes the database hold the same line for signed-in people:
-- 1. On their own user record they can change only the profile fields listed below.
-- 2. Only the Super Admin can change role assignments directly.
-- 3. A new account starts with the standard role.
-- No existing person, role or manager is changed. Safe to run more than once.
-- It works with or without 20261229020000_liaison_org_structure.sql, in either order.

CREATE OR REPLACE FUNCTION public.fn_user_record_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- What My profile saves. Managers have their own guard in 20261229020000_liaison_org_structure.sql.
  v_open TEXT[] := ARRAY['profile_photo', 'department_id', 'designation_id', 'manager_id', 'short_description', 'updated_at'];
BEGIN
  -- auth.uid() is empty for the app's own server and for the SQL editor
  IF auth.uid() IS NULL OR COALESCE(public.is_super_admin(), false) THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.id = auth.uid() AND (to_jsonb(NEW) - v_open) = (to_jsonb(OLD) - v_open) THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'You can change only your own profile details here.' USING ERRCODE = '42501';
END $$;

-- Named to run before the other triggers, so it sees exactly what was sent
DROP TRIGGER IF EXISTS trg_a_user_record_guard ON public.user_master;
CREATE TRIGGER trg_a_user_record_guard
  BEFORE INSERT OR UPDATE ON public.user_master
  FOR EACH ROW EXECUTE FUNCTION public.fn_user_record_guard();

CREATE OR REPLACE FUNCTION public.fn_user_roles_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT COALESCE(public.is_super_admin(), false) THEN
    RAISE EXCEPTION 'Only the Super Admin can change roles here.' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  -- The sign-up service may add the standard role only
  IF session_user = 'supabase_auth_admin'
     AND NOT EXISTS (SELECT 1 FROM public.roles WHERE id = NEW.role_id AND code = 'ROLE_AGENT') THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_a_user_roles_guard ON public.user_roles;
CREATE TRIGGER trg_a_user_roles_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.fn_user_roles_guard();

REVOKE ALL ON FUNCTION public.fn_user_record_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_user_roles_guard() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- Please read this list: everyone who holds an admin role today. Anyone you don't expect should be changed in Users.
SELECT u.full_name, u.email, u.is_active, string_agg(DISTINCT r.code, ', ') AS admin_roles
FROM public.user_master u
JOIN public.roles r
  ON r.id = u.role_id OR r.id IN (SELECT ur.role_id FROM public.user_roles ur WHERE ur.user_id = u.id)
WHERE NOT u.is_deleted
  AND upper(r.code) IN ('SUPER_ADMIN', 'ROLE_SUPER_ADMIN', 'SUPERADMIN', 'SUPER_ADMINISTRATOR', 'ROLE_ADMIN', 'ADMIN', 'USER_ADMIN')
GROUP BY u.id, u.full_name, u.email, u.is_active
ORDER BY u.full_name;
