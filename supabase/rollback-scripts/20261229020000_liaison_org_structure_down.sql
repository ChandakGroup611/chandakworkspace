-- Rolls back 20261229020000_liaison_org_structure.sql. Roll back the release first.
-- Managers are left as they are. Copy public.user_manager_history first if you want to keep the history.
DROP TRIGGER IF EXISTS trg_user_manager_guard ON public.user_master;
DROP TRIGGER IF EXISTS trg_user_manager_log ON public.user_master;
DROP FUNCTION IF EXISTS public.set_user_manager(UUID, UUID, UUID, TEXT, BOOLEAN, UUID);
DROP FUNCTION IF EXISTS public.fn_user_manager_guard();
DROP FUNCTION IF EXISTS public.fn_user_manager_log();
DROP TABLE IF EXISTS public.user_manager_history;
ALTER TABLE public.user_master DROP CONSTRAINT IF EXISTS user_master_short_description_len;
ALTER TABLE public.user_master DROP COLUMN IF EXISTS short_description;
UPDATE public.module_roles
SET permissions = array_remove(permissions, 'LIAISON_ORG_VIEW'), policy_version = COALESCE(policy_version, 1) + 1
WHERE module_code = 'LIAISON';
NOTIFY pgrst, 'reload schema';
