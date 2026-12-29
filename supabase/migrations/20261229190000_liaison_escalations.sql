-- Liaison Tracker, step 5: escalations
-- Approved by project owner on 2026-12-29.
--   A person asks their L1 or L2 manager for help on a milestone or a stage. The manager replies and
--   resolves it on the Approvals page. A milestone escalation can name the government officer it is about.
-- Safe to run more than once. Nothing is changed in existing tables.

BEGIN;

CREATE TABLE IF NOT EXISTS public.liaison_escalations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.liaison_projects(id) ON DELETE CASCADE,
  case_id UUID NOT NULL REFERENCES public.liaison_cases(id) ON DELETE CASCADE,
  -- Empty when the whole milestone is escalated.
  stage_id UUID REFERENCES public.liaison_case_stages(id) ON DELETE CASCADE,
  level TEXT NOT NULL CHECK (level IN ('L1', 'L2')),
  help_text TEXT NOT NULL CHECK (length(btrim(help_text)) > 0),
  authority_contact_id UUID REFERENCES public.liaison_authority_contacts(id) ON DELETE SET NULL,
  raised_by UUID NOT NULL REFERENCES public.user_master(id),
  assigned_to UUID NOT NULL REFERENCES public.user_master(id),
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Resolved', 'Withdrawn')),
  -- Oldest first: [{ "by": user id, "at": time, "text": reply }]
  replies JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(replies) = 'array'),
  closed_by UUID REFERENCES public.user_master(id),
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One open escalation per line and level, so a double click never asks the manager twice.
CREATE UNIQUE INDEX IF NOT EXISTS liaison_escalations_open_uq
  ON public.liaison_escalations (COALESCE(stage_id, case_id), level) WHERE status = 'Open';
CREATE INDEX IF NOT EXISTS liaison_escalations_case_idx ON public.liaison_escalations (case_id);
CREATE INDEX IF NOT EXISTS liaison_escalations_assigned_idx ON public.liaison_escalations (assigned_to, status);
CREATE INDEX IF NOT EXISTS liaison_escalations_raised_idx ON public.liaison_escalations (raised_by, status);

-- All queries run through the service role in checked server actions, like the other Liaison tables.
ALTER TABLE public.liaison_escalations ENABLE ROW LEVEL SECURITY;

COMMIT;

NOTIFY pgrst, 'reload schema';
