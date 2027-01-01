-- Add ESCALATION trigger_type to Liaison approval workflows and deactivate legacy TASK_COMPLETION rows.
-- Safe on production: deactivates legacy rows first, drops any existing trigger_type check constraint,
-- and adds the new constraint with NOT VALID so existing historical/deleted TASK_COMPLETION rows never
-- cause the migration to fail while blocking any new TASK_COMPLETION inserts/updates.

-- 1. Deactivate legacy TASK_COMPLETION workflows before changing the constraint (keep historical logs intact).
UPDATE public.liaison_approval_workflows
  SET is_active = false, updated_at = now()
  WHERE trigger_type = 'TASK_COMPLETION' AND is_active = true;

-- 2. Drop the existing trigger_type CHECK constraint (handles default or custom constraint names).
DO $$
DECLARE
  cname TEXT;
BEGIN
  FOR cname IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'liaison_approval_workflows'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%trigger_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.liaison_approval_workflows DROP CONSTRAINT %I', cname);
  END LOOP;
END $$;

-- 3. Add updated CHECK constraint allowing DUE_DATE_EXTENSION, DAILY_SIGNOFF, and ESCALATION.
ALTER TABLE public.liaison_approval_workflows
  ADD CONSTRAINT liaison_approval_workflows_trigger_type_check
  CHECK (trigger_type IN ('DUE_DATE_EXTENSION', 'DAILY_SIGNOFF', 'ESCALATION')) NOT VALID;

-- 4. Seed default global Escalation (L1 -> L2) approval workflow if none exists.
DO $$
DECLARE
  wf_id UUID;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.liaison_approval_workflows
    WHERE trigger_type = 'ESCALATION' AND is_deleted = false
  ) THEN
    INSERT INTO public.liaison_approval_workflows (name, trigger_type, project_id, is_active)
    VALUES ('Escalation · L1 → L2', 'ESCALATION', NULL, true)
    RETURNING id INTO wf_id;

    INSERT INTO public.liaison_approval_workflow_steps (workflow_id, seq, approver_type, specific_user_id, step_label)
    VALUES
      (wf_id, 1, 'LIAISON_MANAGER', NULL, 'L1 · Liaison manager'),
      (wf_id, 2, 'LIAISON_MANAGEMENT', NULL, 'L2 · Management');
  END IF;
END $$;
