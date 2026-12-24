-- Liaison Tracker: a named owner for each stage, and stages that wait on other stages.
-- Safe to run more than once.

-- 1. Case stages: who is answerable for the stage, and which stages must finish first.
ALTER TABLE public.liaison_case_stages ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL;
ALTER TABLE public.liaison_case_stages ADD COLUMN IF NOT EXISTS depends_on_stage_ids UUID[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS idx_liaison_case_stages_owner ON public.liaison_case_stages(owner_id) WHERE owner_id IS NOT NULL;

-- 2. Template stages: a default owner, and which earlier stages (by position) must finish first.
ALTER TABLE public.liaison_template_stages ADD COLUMN IF NOT EXISTS default_owner_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL;
ALTER TABLE public.liaison_template_stages ADD COLUMN IF NOT EXISTS depends_on_seqs INT[] NOT NULL DEFAULT '{}';

NOTIFY pgrst, 'reload schema';
