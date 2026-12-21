-- Separate invited/module-granted Workspace Users from Entra SCIM Directory-Only contacts
-- Effective: 21 Dec 2026

ALTER TABLE public.user_master
  ADD COLUMN IF NOT EXISTS is_workspace_user boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS invited_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS invited_by uuid NULL REFERENCES public.user_master(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_user_master_is_workspace_user
  ON public.user_master (is_workspace_user)
  WHERE is_deleted = false;

-- Backfill existing invited/module-granted Workspace Users (active user_module_access or user_modules)
UPDATE public.user_master u
SET
  is_workspace_user = true,
  invited_at = COALESCE(u.invited_at, u.created_at, now())
WHERE u.is_deleted = false
  AND (
    EXISTS (
      SELECT 1
      FROM public.user_module_access uma
      WHERE uma.user_id = u.id
        AND LOWER(COALESCE(uma.scope->>'type', 'all')) <> 'none'
    )
    OR EXISTS (
      SELECT 1
      FROM public.user_modules um
      WHERE um.user_id = u.id
    )
    OR EXISTS (
      SELECT 1
      FROM public.roles r
      WHERE r.id = u.role_id
        AND UPPER(r.code) IN ('SUPER_ADMIN', 'ROLE_SUPER_ADMIN')
    )
  );
