-- Liaison Tracker (owner's comments in the status report, 30 Dec 2026)
--   1. A milestone can be changed freely until it is sent for approval. Its versions start with the approval.
--   2. Authority person on an activity is typed, separately for the 1st half, the 2nd half and the full day.
--   3. "What they do" in the Org Structure has no length limit.
-- Safe to run more than once. No date changes, and no milestone or activity is deleted.

BEGIN;

-- 1. New milestones start as "not sent for approval".
ALTER TABLE public.liaison_cases ALTER COLUMN approval_status SET DEFAULT 'DRAFT'::text;

-- Open milestones that nobody approved: the script of this afternoon counted them as approved with an
-- automatic version 1. They go back to "not sent", so they can be changed freely, and that automatic
-- version is removed. Milestones a person approved, extended ones, and ones with a later version or an
-- approval request stay exactly as they are.
WITH back AS (
  UPDATE public.liaison_cases c
  SET approval_status = 'DRAFT', approval_level = 1
  WHERE c.approval_status = 'APPROVED'
    AND c.is_deleted = false
    AND c.approved_at IS NULL
    AND lower(c.status) NOT IN ('closed', 'dropped', 'done', 'completed')
    AND COALESCE(c.current_version_no, 1) = 1
    AND COALESCE(c.extension_count, 0) = 0
    AND COALESCE(c.extended_days, 0) = 0
    AND EXISTS (
      SELECT 1 FROM public.liaison_milestone_versions v
      WHERE v.case_id = c.id AND v.version_no = 1
        AND v.reason IN ('Milestone baseline (v1)', 'Milestone created (v1 Baseline)'))
    AND NOT EXISTS (SELECT 1 FROM public.liaison_milestone_versions v WHERE v.case_id = c.id AND v.version_no > 1)
    AND NOT EXISTS (SELECT 1 FROM public.liaison_case_stages s WHERE s.case_id = c.id AND COALESCE(s.extension_count, 0) > 0)
    AND NOT EXISTS (
      SELECT 1 FROM public.liaison_approval_requests r
      WHERE r.request_type = 'DUE_DATE_EXTENSION' AND r.status IN ('Pending', 'Approved')
        AND (r.case_id = c.id OR (r.status = 'Pending' AND r.project_id = c.project_id)))
  RETURNING c.id
)
DELETE FROM public.liaison_milestone_versions v
USING back
WHERE v.case_id = back.id AND v.version_no = 1;

-- 2. {"h1": "Mr Kadam, Mr Patil", "h2": "", "fd": ""}
ALTER TABLE public.liaison_daily_work_logs
  ADD COLUMN IF NOT EXISTS authority_people JSONB NOT NULL DEFAULT '{}'::jsonb;
COMMENT ON COLUMN public.liaison_daily_work_logs.authority_people IS 'Authority people met or contacted, typed names separated by commas, for h1, h2 and fd.';

-- 3. No limit on "What they do"
ALTER TABLE public.user_master DROP CONSTRAINT IF EXISTS user_master_short_description_len;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Shows how many open milestones can now be changed freely, and how many are approved.
SELECT count(*) FILTER (WHERE approval_status = 'DRAFT') AS not_sent_for_approval,
       count(*) FILTER (WHERE approval_status = 'PENDING') AS waiting_for_approval,
       count(*) FILTER (WHERE approval_status = 'APPROVED') AS approved
FROM public.liaison_cases
WHERE is_deleted = false AND lower(status) NOT IN ('closed', 'dropped', 'done', 'completed');
