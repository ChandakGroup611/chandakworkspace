-- Leadership Action Meeting: its own "already ran today" record for the daily jobs,
-- so the module no longer writes into Chandak Meet's meet_activity_log. Additive only.
CREATE TABLE IF NOT EXISTS public.hod_job_runs (
  job TEXT NOT NULL,
  run_on DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (job, run_on)
);
ALTER TABLE public.hod_job_runs ENABLE ROW LEVEL SECURITY;

-- Asking for a reason when a task goes On hold or Cancelled was a suggestion, not Zoho's behaviour:
-- an option for admins, off by default (Zoho changes the status straight away).
ALTER TABLE public.hod_settings ADD COLUMN IF NOT EXISTS status_reason_on BOOLEAN NOT NULL DEFAULT false;
