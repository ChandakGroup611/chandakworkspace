-- Remove REJECTED from liaison_cases.approval_status; sending back returns milestones to DRAFT.
UPDATE public.liaison_cases
  SET approval_status = 'DRAFT'
  WHERE approval_status = 'REJECTED';

ALTER TABLE public.liaison_cases
  DROP CONSTRAINT IF EXISTS liaison_cases_approval_status_check;

ALTER TABLE public.liaison_cases
  ADD CONSTRAINT liaison_cases_approval_status_check
  CHECK (approval_status = ANY (ARRAY['DRAFT'::text, 'PENDING'::text, 'APPROVED'::text]));
