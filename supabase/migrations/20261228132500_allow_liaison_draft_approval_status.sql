-- Allow DRAFT approval_status on liaison_cases and set DRAFT as default so
-- new milestones never silently auto-submit or fail CHECK constraints (burning sequence numbers).
ALTER TABLE public.liaison_cases
  DROP CONSTRAINT IF EXISTS liaison_cases_approval_status_check;

ALTER TABLE public.liaison_cases
  ADD CONSTRAINT liaison_cases_approval_status_check
  CHECK (approval_status = ANY (ARRAY['DRAFT'::text, 'PENDING'::text, 'APPROVED'::text, 'REJECTED'::text]));

ALTER TABLE public.liaison_cases
  ALTER COLUMN approval_status SET DEFAULT 'DRAFT'::text;
