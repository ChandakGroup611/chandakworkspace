-- Liaison Tracker: choose who is shown on the Org structure page.
-- One row for each person who is NOT shown. Everyone under them is not shown either; the app works that out.
-- Starts empty, so nothing changes on the page until the Super Admin makes a choice there.
-- Only adds: no person, manager, access, milestone or approval is changed. Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.liaison_org_hidden (
  user_id UUID PRIMARY KEY REFERENCES public.user_master(id) ON DELETE CASCADE,
  hidden_by UUID,
  hidden_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Only the app's own server reads and writes it, after checking for the Super Admin
ALTER TABLE public.liaison_org_hidden ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.liaison_org_hidden FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.liaison_org_hidden TO service_role;

COMMENT ON TABLE public.liaison_org_hidden IS 'People not shown on the Liaison Org structure page. Affects that page only.';

NOTIFY pgrst, 'reload schema';

-- Check: this should return one row that says true
SELECT to_regclass('public.liaison_org_hidden') IS NOT NULL AS ready;
