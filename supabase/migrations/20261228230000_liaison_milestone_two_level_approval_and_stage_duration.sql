-- Liaison milestones (28 Dec 2026, owner's yes for C in the project thread):
-- 1. Two-level milestone approval: approval_status stays PENDING while approval_level says which
--    level it waits for (1 = requester's manager, 2 = requester's level-2 manager). Version 1 is
--    created only after the last level approves.
ALTER TABLE public.liaison_cases
  ADD COLUMN IF NOT EXISTS approval_level SMALLINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS approval_requested_by UUID,
  ADD COLUMN IF NOT EXISTS approval_l1_by UUID,
  ADD COLUMN IF NOT EXISTS approval_l1_at TIMESTAMPTZ;

NOTIFY pgrst, 'reload schema';
