-- Batch P4: Archive backup_*_20261119 snapshots out of public schema (preserving rows)
-- and drop zero-row deprecated sub_workspace views/tables (reversible DDL).

CREATE SCHEMA IF NOT EXISTS archive;
REVOKE ALL ON SCHEMA archive FROM PUBLIC;
REVOKE ALL ON SCHEMA archive FROM anon;
REVOKE ALL ON SCHEMA archive FROM authenticated;
GRANT USAGE ON SCHEMA archive TO service_role;

DO $$
DECLARE
  tbl text;
  backup_tables text[] := ARRAY[
    'backup_delete_batches_20261119',
    'backup_email_queue_20261119',
    'backup_email_templates_20261119',
    'backup_requirements_trash_20261119',
    'backup_requirements_wp3_20261119',
    'backup_status_master_20261119',
    'backup_status_master_defaults_20261119',
    'backup_status_master_trash_20261119',
    'backup_tasks_20261119',
    'backup_tasks_trash_20261119',
    'backup_tickets_wp3_20261119',
    'backup_user_master_trash_20261119'
  ];
BEGIN
  FOREACH tbl IN ARRAY backup_tables LOOP
    IF EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = tbl AND c.relkind = 'r'
    ) THEN
      EXECUTE format('ALTER TABLE public.%I SET SCHEMA archive', tbl);
      EXECUTE format('ALTER TABLE archive.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format('REVOKE ALL ON TABLE archive.%I FROM PUBLIC, anon, authenticated', tbl);
      EXECUTE format('GRANT ALL ON TABLE archive.%I TO service_role', tbl);
    END IF;
  END LOOP;
END $$;

-- Drop obsolete zero-reference sub_workspace views and move zero-row deprecated tables to archive
-- (moving deprecated_sub_* to archive preserves tasks_sub_workspace_id_fkey safely without altering public.tasks).
DROP VIEW IF EXISTS public.vw_reports_sub_workspace_wise;
DROP VIEW IF EXISTS public.vw_reports_sub_workspace_productivity;

DO $$
DECLARE
  tbl text;
  dep_tables text[] := ARRAY['deprecated_sub_workspace_members', 'deprecated_sub_workspaces'];
BEGIN
  FOREACH tbl IN ARRAY dep_tables LOOP
    IF EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = tbl AND c.relkind = 'r'
    ) THEN
      EXECUTE format('ALTER TABLE public.%I SET SCHEMA archive', tbl);
      EXECUTE format('ALTER TABLE archive.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format('REVOKE ALL ON TABLE archive.%I FROM PUBLIC, anon, authenticated', tbl);
      EXECUTE format('GRANT ALL ON TABLE archive.%I TO service_role', tbl);
    END IF;
  END LOOP;
END $$;
