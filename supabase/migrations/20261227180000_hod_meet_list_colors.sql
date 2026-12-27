-- Leadership Action Meeting: a colour an admin picks for each status and priority (owner, 27 Dec 2026).
-- Shape: {"status": {"In progress": "#2a4c9c"}, "priority": {"High": "#d8461b"}}. Empty means the built-in colours.
alter table public.hod_settings add column if not exists list_colors jsonb not null default '{}'::jsonb;
