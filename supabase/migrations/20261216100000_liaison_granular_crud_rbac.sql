-- Liaison Tracker: granular transaction-level CRUD permissions + milestone soft-delete columns.
-- Safe to run more than once (idempotent).

-- 1. Soft-delete audit columns on liaison_cases (Milestones) so deleted milestones land in Recycle Bin with auditability.
ALTER TABLE public.liaison_cases ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.liaison_cases ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES public.user_master(id);
ALTER TABLE public.liaison_cases ADD COLUMN IF NOT EXISTS delete_reason TEXT;

-- 2. Backfill new granular permission codes into existing LIAISON module_roles
--    based on each role's current grants (preserves customized roles cleanly).
DO $$
DECLARE
  pairs text[][] := ARRAY[
    -- Delete permissions derived from broad LIAISON_DELETE
    ARRAY['LIAISON_DELETE', 'LIAISON_CASE_DELETE'],
    ARRAY['LIAISON_DELETE', 'LIAISON_STAGE_DELETE'],
    ARRAY['LIAISON_DELETE', 'LIAISON_LETTER_DELETE'],
    ARRAY['LIAISON_DELETE', 'LIAISON_DOC_DELETE'],
    ARRAY['LIAISON_DELETE', 'LIAISON_PAYMENT_DELETE'],
    ARRAY['LIAISON_DELETE', 'LIAISON_FOLLOWUP_DELETE'],
    ARRAY['LIAISON_DELETE', 'LIAISON_RISK_DELETE'],
    -- Stage / risk grants derived from LIAISON_CASE_EDIT
    ARRAY['LIAISON_CASE_EDIT', 'LIAISON_STAGE_CREATE'],
    ARRAY['LIAISON_CASE_EDIT', 'LIAISON_RISK_CREATE'],
    ARRAY['LIAISON_CASE_EDIT', 'LIAISON_RISK_EDIT'],
    -- Task approval derived from LIAISON_APPROVE
    ARRAY['LIAISON_APPROVE', 'LIAISON_TASK_APPROVE'],
    -- Letters & docs CRUD derived from LIAISON_DOC_UPLOAD
    ARRAY['LIAISON_DOC_UPLOAD', 'LIAISON_LETTER_CREATE'],
    ARRAY['LIAISON_DOC_UPLOAD', 'LIAISON_LETTER_EDIT'],
    ARRAY['LIAISON_DOC_UPLOAD', 'LIAISON_DOC_EDIT'],
    -- Payments edit derived from LIAISON_PAYMENT_RECORD
    ARRAY['LIAISON_PAYMENT_RECORD', 'LIAISON_PAYMENT_EDIT'],
    -- Followups edit derived from LIAISON_FOLLOWUP
    ARRAY['LIAISON_FOLLOWUP', 'LIAISON_FOLLOWUP_EDIT'],
    -- Templates & masters create/edit derived from LIAISON_MASTERS
    ARRAY['LIAISON_MASTERS', 'LIAISON_TEMPLATE_CREATE'],
    ARRAY['LIAISON_MASTERS', 'LIAISON_TEMPLATE_EDIT'],
    ARRAY['LIAISON_MASTERS', 'LIAISON_MASTERS_CREATE']
  ];
  i int;
BEGIN
  FOR i IN 1 .. array_length(pairs, 1) LOOP
    UPDATE public.module_roles
    SET permissions = array_append(permissions, pairs[i][2])
    WHERE module_code = 'LIAISON'
      AND pairs[i][1] = ANY(permissions)
      AND NOT (pairs[i][2] = ANY(permissions));
  END LOOP;

  -- Templates & masters delete require both LIAISON_DELETE and LIAISON_MASTERS
  UPDATE public.module_roles
  SET permissions = array_append(permissions, 'LIAISON_TEMPLATE_DELETE')
  WHERE module_code = 'LIAISON'
    AND 'LIAISON_DELETE' = ANY(permissions)
    AND 'LIAISON_MASTERS' = ANY(permissions)
    AND NOT ('LIAISON_TEMPLATE_DELETE' = ANY(permissions));

  UPDATE public.module_roles
  SET permissions = array_append(permissions, 'LIAISON_MASTERS_DELETE')
  WHERE module_code = 'LIAISON'
    AND 'LIAISON_DELETE' = ANY(permissions)
    AND 'LIAISON_MASTERS' = ANY(permissions)
    AND NOT ('LIAISON_MASTERS_DELETE' = ANY(permissions));

  -- Permanent purge requires both LIAISON_DELETE and LIAISON_MANAGE
  UPDATE public.module_roles
  SET permissions = array_append(permissions, 'LIAISON_PURGE')
  WHERE module_code = 'LIAISON'
    AND 'LIAISON_DELETE' = ANY(permissions)
    AND 'LIAISON_MANAGE' = ANY(permissions)
    AND NOT ('LIAISON_PURGE' = ANY(permissions));
END $$;

NOTIFY pgrst, 'reload schema';
