-- Undoes 20261229050000_user_role_change_rule.sql. After this the database no longer guards roles.
DROP TRIGGER IF EXISTS trg_a_user_record_guard ON public.user_master;
DROP TRIGGER IF EXISTS trg_a_user_roles_guard ON public.user_roles;
DROP FUNCTION IF EXISTS public.fn_user_record_guard();
DROP FUNCTION IF EXISTS public.fn_user_roles_guard();
