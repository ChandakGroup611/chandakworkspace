-- Daily tracker: first-half and second-half work log for each day's entry.
-- Additive and safe to re-run.
ALTER TABLE public.liaison_daily_work_logs
  ADD COLUMN IF NOT EXISTS first_half_log TEXT,
  ADD COLUMN IF NOT EXISTS second_half_log TEXT;

COMMENT ON COLUMN public.liaison_daily_work_logs.first_half_log IS 'Work done in the first half of the day (morning).';
COMMENT ON COLUMN public.liaison_daily_work_logs.second_half_log IS 'Work done in the second half of the day (afternoon).';
