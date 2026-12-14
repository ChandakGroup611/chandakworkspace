-- Liaison Tracker: a saved route (process template) can name who usually approves a stage, so
-- picking the route on Create milestone fills in the approval and the approver. Safe to run more than once.
ALTER TABLE public.liaison_template_stages ADD COLUMN IF NOT EXISTS default_approver_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL;

NOTIFY pgrst, 'reload schema';
