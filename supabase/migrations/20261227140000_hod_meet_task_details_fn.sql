-- Leadership Action Meeting: everything a task list shows beside the task itself, for many tasks in
-- one call (the list made about 7 separate trips before). Read-only; callable by the server only.
CREATE OR REPLACE FUNCTION public.hod_task_details(p_ids uuid[], p_done text[] DEFAULT ARRAY['Closed','Cancelled'])
RETURNS TABLE (
  id uuid,
  owner_name text,
  helper_names text[],
  comment_count integer,
  sub_total integer,
  sub_done integer,
  check_total integer,
  check_done integer,
  health text,
  health_note text,
  health_at timestamptz,
  repeat_every text,
  tasklist_name text,
  team_name text,
  company_id uuid
)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT
    t.id,
    COALESCE(o.full_name, o.email),
    COALESCE((SELECT array_agg(COALESCE(u.full_name, u.email, '—') ORDER BY COALESCE(u.full_name, u.email))
              FROM hod_task_helpers h LEFT JOIN user_master u ON u.id = h.user_id WHERE h.task_id = t.id), ARRAY[]::text[]),
    (SELECT count(*)::int FROM hod_task_comments c WHERE c.task_id = t.id AND c.is_deleted = false),
    (SELECT count(*)::int FROM hod_tasks s WHERE s.parent_task_id = t.id AND s.is_deleted = false),
    (SELECT count(*)::int FROM hod_tasks s WHERE s.parent_task_id = t.id AND s.is_deleted = false AND s.status = ANY (p_done)),
    (SELECT count(*)::int FROM hod_task_checklist k WHERE k.task_id = t.id),
    (SELECT count(*)::int FROM hod_task_checklist k WHERE k.task_id = t.id AND k.is_done),
    t.health::text,
    t.health_note::text,
    t.health_at,
    t.repeat_every::text,
    l.name::text,
    tm.name::text,
    p.company_id
  FROM hod_tasks t
  LEFT JOIN user_master o ON o.id = t.owner_id
  LEFT JOIN hod_tasklists l ON l.id = t.tasklist_id
  LEFT JOIN hod_teams tm ON tm.id = t.team_id
  LEFT JOIN hod_projects p ON p.id = t.project_id
  WHERE t.id = ANY (p_ids);
$$;

REVOKE ALL ON FUNCTION public.hod_task_details(uuid[], text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hod_task_details(uuid[], text[]) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hod_task_details(uuid[], text[]) TO service_role;

-- the lookups above, by task
CREATE INDEX IF NOT EXISTS hod_task_helpers_task_idx ON public.hod_task_helpers (task_id);
CREATE INDEX IF NOT EXISTS hod_task_comments_task_idx ON public.hod_task_comments (task_id);
CREATE INDEX IF NOT EXISTS hod_task_checklist_task_idx ON public.hod_task_checklist (task_id);
CREATE INDEX IF NOT EXISTS hod_tasks_parent_idx ON public.hod_tasks (parent_task_id);
CREATE INDEX IF NOT EXISTS hod_tasks_project_idx ON public.hod_tasks (project_id);
CREATE INDEX IF NOT EXISTS hod_task_activity_task_idx ON public.hod_task_activity (task_id, created_at DESC);
