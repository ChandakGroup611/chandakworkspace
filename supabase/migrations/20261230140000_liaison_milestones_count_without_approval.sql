-- Liaison milestones (owner, 30 Dec 2026): approval is only for changes and date extensions.
-- A milestone counts as soon as it is created, so new ones start approved with their version 1,
-- and the milestones that were never sent, or were still waiting, are treated the same way.
-- Safe to run more than once. No milestone date changes.
ALTER TABLE public.liaison_cases
  ALTER COLUMN approval_status SET DEFAULT 'APPROVED'::text;

INSERT INTO public.liaison_milestone_versions (case_id, version_no, start_date, end_date, target_date, stages_snapshot, reason)
SELECT c.id, 1, c.start_date, COALESCE(c.end_date, c.target_date), COALESCE(c.target_date, c.end_date),
       COALESCE((
         SELECT jsonb_agg(jsonb_build_object(
                  'stage_id', s.id, 'seq', s.seq, 'name', s.name,
                  'planned_start', s.planned_start, 'planned_end', s.planned_end, 'status', s.status) ORDER BY s.seq)
         FROM public.liaison_case_stages s WHERE s.case_id = c.id), '[]'::jsonb),
       'Milestone baseline (v1)'
FROM public.liaison_cases c
WHERE c.approval_status <> 'APPROVED'
ON CONFLICT (case_id, version_no) DO NOTHING;

-- Dates moved while a milestone was still a draft were planning, not an extension, so the plan
-- of today becomes the original plan. Milestones with a recorded extension keep their originals.
UPDATE public.liaison_cases
SET approval_status = 'APPROVED',
    approval_level = 1,
    original_start_date = CASE WHEN COALESCE(extension_count, 0) = 0 AND COALESCE(extended_days, 0) = 0
                               THEN COALESCE(start_date, original_start_date) ELSE original_start_date END,
    original_end_date = CASE WHEN COALESCE(extension_count, 0) = 0 AND COALESCE(extended_days, 0) = 0
                             THEN COALESCE(end_date, target_date, original_end_date) ELSE original_end_date END
WHERE approval_status <> 'APPROVED';

-- Role descriptions without the old word "tasks", only where they were not reworded by hand.
UPDATE public.module_roles SET description = 'Views milestones, stages, activities and documents in their projects.'
WHERE module_code = 'LIAISON' AND description = 'Views cases, stages, tasks and documents in their projects.';
UPDATE public.module_roles SET description = 'Runs files and visits offices: logs activities, updates stages, uploads letters, logs follow-ups and payments.'
WHERE module_code = 'LIAISON' AND description = 'Runs files and visits offices: adds tasks, edits own tasks, updates stages, uploads letters, logs follow-ups and payments.';
UPDATE public.module_roles SET description = 'Leads liaison for projects: creates milestones, assigns work, approves marked stages, exports reports.'
WHERE module_code = 'LIAISON' AND description = 'Leads liaison for projects: opens cases, assigns work, approves marked stages, deletes tasks, exports reports.';

NOTIFY pgrst, 'reload schema';
