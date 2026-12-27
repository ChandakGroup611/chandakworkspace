-- Leadership Action Meeting: email alerts an admin builds (owner, 27 Dec 2026).
-- Each rule: what it watches (event), which tasks (filters), who gets it (recipients), what it shows (fields),
-- its own subject and message, and when it goes out (schedule). Sent by the module's own job loop.
-- Email still goes out only while email alerts are on in Settings; otherwise people get the in-app notice.
create table if not exists public.hod_email_rules (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_active boolean not null default false,
  area text not null default 'tasks',
  event text not null,
  event_days integer,
  filters jsonb not null default '{}'::jsonb,
  recipients jsonb not null default '{}'::jsonb,
  fields text[] not null default '{}',
  subject text not null,
  body text not null default '',
  schedule jsonb not null default '{"mode":"instant"}'::jsonb,
  channel text not null default 'both',
  last_run_at timestamptz,
  last_sent_count integer not null default 0,
  is_deleted boolean not null default false,
  created_by uuid,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hod_email_rules_active on public.hod_email_rules (is_active) where not is_deleted;
create index if not exists hod_task_activity_created on public.hod_task_activity (created_at);
alter table public.hod_email_rules enable row level security;
