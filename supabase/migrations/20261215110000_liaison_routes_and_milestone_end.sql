-- Liaison Tracker. Safe to run more than once.
-- 1. A saved route (process template) can name who usually approves a stage, so picking the
--    route on Create milestone fills in the approval and the approver.
ALTER TABLE public.liaison_template_stages ADD COLUMN IF NOT EXISTS default_approver_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL;

-- 2. A milestone's end date as the person set it. The target date never moves earlier than it;
--    it moves later only when stages run past it.
ALTER TABLE public.liaison_cases ADD COLUMN IF NOT EXISTS end_date DATE;

NOTIFY pgrst, 'reload schema';
