-- Leadership Action Meeting: favourite and default task views (owner, 28 Dec 2026, Zoho-style views).
-- Additive only. Keys: 'p:<ready-made view id>' or 'v:<hod_saved_views.id>'.
ALTER TABLE public.hod_user_prefs
  ADD COLUMN IF NOT EXISTS fav_views TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS default_view TEXT;
ALTER TABLE public.hod_settings
  ADD COLUMN IF NOT EXISTS default_task_view TEXT;
NOTIFY pgrst, 'reload schema';
