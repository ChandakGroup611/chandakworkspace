-- Chandak HOD Meet: working-day calendar per company, and the weekly check-in on tasks.
-- New objects and nullable columns only; nothing existing is changed or removed.

-- Weekly-off pattern with an "effective from" date, so a later change leaves earlier dates as they were.
-- Each entry: {"from":"YYYY-MM-DD","sunday":true,"saturdays":[2,3]} (which Saturdays of the month are off).
ALTER TABLE public.hod_settings ADD COLUMN IF NOT EXISTS weekly_off JSONB NOT NULL
  DEFAULT '[{"from":"2000-01-01","sunday":true,"saturdays":[2,3]}]'::jsonb;
ALTER TABLE public.hod_settings ADD COLUMN IF NOT EXISTS working_days_on BOOLEAN NOT NULL DEFAULT true;

-- Each project belongs to one company; its holiday list decides the working days.
ALTER TABLE public.hod_projects ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES public.company_master(id) ON DELETE SET NULL;

-- Holidays per company (a company keeps its own list; standard Indian festivals are offered as suggestions in the app).
CREATE TABLE IF NOT EXISTS public.hod_holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.company_master(id) ON DELETE CASCADE,
  holiday_date DATE NOT NULL,
  name TEXT NOT NULL,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_hod_holidays_company_date ON public.hod_holidays(company_id, holiday_date) WHERE NOT is_deleted;
ALTER TABLE public.hod_holidays ENABLE ROW LEVEL SECURITY;

-- Weekly check-in: on track, at risk or blocked, with one line, replacing the unused completion %.
ALTER TABLE public.hod_tasks ADD COLUMN IF NOT EXISTS health TEXT CHECK (health IN ('On track','At risk','Blocked'));
ALTER TABLE public.hod_tasks ADD COLUMN IF NOT EXISTS health_note TEXT;
ALTER TABLE public.hod_tasks ADD COLUMN IF NOT EXISTS health_at TIMESTAMPTZ;
ALTER TABLE public.hod_tasks ADD COLUMN IF NOT EXISTS health_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL;
