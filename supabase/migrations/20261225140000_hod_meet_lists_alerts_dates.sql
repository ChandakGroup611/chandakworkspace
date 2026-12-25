-- HOD Meet: editable status and priority lists, alert settings per event, and keeping task dates inside project dates.
ALTER TABLE public.hod_settings
  ADD COLUMN IF NOT EXISTS task_statuses JSONB NOT NULL
    DEFAULT '["Open","In progress","In review","On hold","Closed","Cancelled"]'::jsonb,
  ADD COLUMN IF NOT EXISTS task_priorities JSONB NOT NULL
    DEFAULT '["None","Low","Medium","High"]'::jsonb,
  -- per alert type: "both" (app and email when email alerts are on), "app" (app only) or "off"
  ADD COLUMN IF NOT EXISTS alert_prefs JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS strict_project_dates BOOLEAN NOT NULL DEFAULT false;
