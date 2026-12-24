-- Liaison Tracker: recycle bin (restore and permanent delete of removed records).
-- Safe to run more than once.

-- 1. Who removed a record, and when, for every list that soft-deletes.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['liaison_letters','liaison_case_documents','liaison_payments','liaison_followups','liaison_case_risks',
    'liaison_files','liaison_projects','liaison_sub_projects','liaison_authorities','liaison_authority_contacts','liaison_types',
    'liaison_process_templates']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ', t);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES public.user_master(id)', t);
  END LOOP;
END $$;

-- 2. A task that is deleted for good:
--    its audit lines stay (no link back to the removed row), its comments go with it,
--    and tasks or visits that pointed at it keep going without the link.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conname, c.conrelid::regclass AS tbl, a.attname AS col
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND c.confrelid = 'public.liaison_tasks'::regclass
      AND c.conrelid IN ('public.liaison_task_audit_logs'::regclass, 'public.liaison_task_comments'::regclass,
                         'public.liaison_tasks'::regclass, 'public.liaison_followups'::regclass)
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
    IF r.tbl = 'public.liaison_task_comments'::regclass THEN
      EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.liaison_tasks(id) ON DELETE CASCADE', r.tbl, r.conname, r.col);
    ELSIF r.tbl <> 'public.liaison_task_audit_logs'::regclass THEN
      EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.liaison_tasks(id) ON DELETE SET NULL', r.tbl, r.conname, r.col);
    END IF;
  END LOOP;
END $$;
