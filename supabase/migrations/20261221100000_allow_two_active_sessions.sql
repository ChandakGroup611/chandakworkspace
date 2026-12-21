-- Allow up to 2 concurrent active login sessions per user.
-- Expands active_sessions PK from (user_id) to (user_id, session_token)
-- and enables REPLICA IDENTITY FULL so Realtime DELETE payloads carry session_token.

ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.active_sessions
  DROP CONSTRAINT IF EXISTS active_sessions_pkey;

ALTER TABLE public.active_sessions
  ADD CONSTRAINT active_sessions_pkey PRIMARY KEY (user_id, session_token);

CREATE INDEX IF NOT EXISTS idx_active_sessions_user_last_active
  ON public.active_sessions (user_id, last_active_at DESC);

ALTER TABLE public.active_sessions REPLICA IDENTITY FULL;
