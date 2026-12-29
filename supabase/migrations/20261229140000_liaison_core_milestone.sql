-- Add is_core flag to liaison_cases for Core Milestone classification
-- Approved by project owner on 2026-12-29.
-- Captured in predefined templates (PROJECT_PACK_V1) and displayed as a top KPI card on the Mail Dashboard.

ALTER TABLE public.liaison_cases
  ADD COLUMN IF NOT EXISTS is_core BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.liaison_cases.is_core IS 'Flags a milestone as a Core Milestone (similar to IMP) for templates and Mail Dashboard summary.';
