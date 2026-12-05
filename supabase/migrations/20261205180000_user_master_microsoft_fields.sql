-- Migration: Add extended Microsoft Entra / Graph directory attributes to user_master
-- Preserves all Microsoft directory attributes as-is during invitation, SSO sign-in, and sync.

ALTER TABLE public.user_master
  ADD COLUMN IF NOT EXISTS employee_id TEXT,
  ADD COLUMN IF NOT EXISTS employee_type TEXT,
  ADD COLUMN IF NOT EXISTS street_address TEXT,
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS state TEXT,
  ADD COLUMN IF NOT EXISTS postal_code TEXT,
  ADD COLUMN IF NOT EXISTS country TEXT,
  ADD COLUMN IF NOT EXISTS preferred_language TEXT,
  ADD COLUMN IF NOT EXISTS usage_location TEXT,
  ADD COLUMN IF NOT EXISTS mail_nickname TEXT,
  ADD COLUMN IF NOT EXISTS ms_manager_name TEXT,
  ADD COLUMN IF NOT EXISTS ms_manager_email TEXT,
  ADD COLUMN IF NOT EXISTS ms_account_enabled BOOLEAN;
