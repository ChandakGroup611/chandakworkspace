-- Support multiple parent milestones per liaison case (effective start floor = MAX(parent.end_date)).
ALTER TABLE public.liaison_cases
  ADD COLUMN IF NOT EXISTS parent_case_ids uuid[] DEFAULT '{}'::uuid[];

UPDATE public.liaison_cases
  SET parent_case_ids = ARRAY[parent_case_id]
  WHERE parent_case_id IS NOT NULL
    AND (parent_case_ids IS NULL OR array_length(parent_case_ids, 1) IS NULL);
