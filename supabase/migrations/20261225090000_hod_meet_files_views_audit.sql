-- HOD Meet: file attachments, saved views, editable reason types and a module audit log.

-- 1. Files on projects and tasks (private storage bucket "hod-meet-files")
CREATE TABLE IF NOT EXISTS public.hod_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.hod_projects(id) ON DELETE CASCADE,
  task_id UUID REFERENCES public.hod_tasks(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  mime_type TEXT,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  storage_path TEXT NOT NULL,
  uploaded_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hod_files_project ON public.hod_files(project_id, created_at DESC) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_hod_files_task ON public.hod_files(task_id) WHERE NOT is_deleted;

-- 2. Saved views: a named set of task filters, private or shared with the module
CREATE TABLE IF NOT EXISTS public.hod_saved_views (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  query TEXT NOT NULL DEFAULT '',
  owner_id UUID NOT NULL REFERENCES public.user_master(id) ON DELETE CASCADE,
  is_shared BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hod_saved_views_owner ON public.hod_saved_views(owner_id);

-- 3. Editable list of due-date reason types (master)
ALTER TABLE public.hod_settings
  ADD COLUMN IF NOT EXISTS due_reason_types JSONB NOT NULL
  DEFAULT '["Design change","Authority delay","Vendor delay","Site condition","Funds","Other"]'::jsonb;

-- 4. Module audit log for changes that are not on a task (projects, settings, masters, files, imports)
CREATE TABLE IF NOT EXISTS public.hod_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.hod_projects(id) ON DELETE SET NULL,
  area TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT,
  actor_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  actor_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hod_audit_created ON public.hod_audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hod_audit_project ON public.hod_audit_log(project_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.hod_audit_log_insert_only()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'hod_audit_log is insert-only';
END;
$$;
DROP TRIGGER IF EXISTS trg_hod_audit_log_insert_only ON public.hod_audit_log;
CREATE TRIGGER trg_hod_audit_log_insert_only
  BEFORE UPDATE OR DELETE ON public.hod_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.hod_audit_log_insert_only();

ALTER TABLE public.hod_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hod_saved_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hod_audit_log ENABLE ROW LEVEL SECURITY;
