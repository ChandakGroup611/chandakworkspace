-- Liaison stage length (28 Dec 2026). Migration 20261217140000 meant to add it but it never reached
-- the live database. The app counts days as end minus start (1 Nov to 30 Jan = 90), so the backfill
-- does the same and 0 (same-day stage) is allowed.
ALTER TABLE public.liaison_case_stages
  ADD COLUMN IF NOT EXISTS duration_days INT CHECK (duration_days IS NULL OR duration_days >= 0),
  ADD COLUMN IF NOT EXISTS pending_boundary_dates JSONB;

UPDATE public.liaison_case_stages
SET duration_days = planned_end - planned_start
WHERE duration_days IS NULL
  AND planned_start IS NOT NULL
  AND planned_end IS NOT NULL
  AND planned_end >= planned_start;

NOTIFY pgrst, 'reload schema';
