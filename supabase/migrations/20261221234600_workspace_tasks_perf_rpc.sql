-- Phase 2 Performance Migration: Single-RPC task counts & supporting partial indexes
-- Safely replaces 20+ chunked HTTP calls in fetchAllTasks with 1 indexed SQL aggregation call.

-- 1. Supporting indexes (idempotent)
CREATE INDEX IF NOT EXISTS idx_tasks_active_created_at
  ON public.tasks (created_at DESC)
  WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_task_comments_task_active
  ON public.task_comments (task_id)
  WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_task_attachments_task_id
  ON public.task_attachments (task_id);

CREATE INDEX IF NOT EXISTS idx_task_checklists_task_id
  ON public.task_checklists (task_id);

-- 2. Single-round-trip count aggregator for any list/page of tasks
CREATE OR REPLACE FUNCTION public.get_workspace_tasks_counts(p_task_ids UUID[])
RETURNS TABLE (
  task_id UUID,
  checklists_total BIGINT,
  checklists_completed BIGINT,
  attachments_count BIGINT,
  comments_count BIGINT,
  active_escalations_count BIGINT,
  pending_ext_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH ids AS (
    SELECT DISTINCT unnest(p_task_ids) AS id
  ),
  cl AS (
    SELECT c.task_id,
           COUNT(*)::BIGINT AS total,
           COUNT(*) FILTER (WHERE c.is_completed IS TRUE)::BIGINT AS completed
    FROM public.task_checklists c
    JOIN ids ON ids.id = c.task_id
    GROUP BY c.task_id
  ),
  att AS (
    SELECT a.task_id, COUNT(*)::BIGINT AS cnt
    FROM public.task_attachments a
    JOIN ids ON ids.id = a.task_id
    GROUP BY a.task_id
  ),
  cmt AS (
    SELECT cm.task_id, COUNT(*)::BIGINT AS cnt
    FROM public.task_comments cm
    JOIN ids ON ids.id = cm.task_id
    WHERE cm.is_deleted = false
    GROUP BY cm.task_id
  ),
  esc AS (
    SELECT e.task_id, COUNT(*)::BIGINT AS cnt
    FROM public.task_escalations e
    JOIN ids ON ids.id = e.task_id
    WHERE e.status <> 'Resolved'
    GROUP BY e.task_id
  ),
  ext AS (
    SELECT ex.task_id, COUNT(*)::BIGINT AS cnt
    FROM public.task_due_extension_requests ex
    JOIN ids ON ids.id = ex.task_id
    WHERE ex.status = 'Pending'
    GROUP BY ex.task_id
  )
  SELECT
    ids.id AS task_id,
    COALESCE(cl.total, 0)::BIGINT AS checklists_total,
    COALESCE(cl.completed, 0)::BIGINT AS checklists_completed,
    COALESCE(att.cnt, 0)::BIGINT AS attachments_count,
    COALESCE(cmt.cnt, 0)::BIGINT AS comments_count,
    COALESCE(esc.cnt, 0)::BIGINT AS active_escalations_count,
    COALESCE(ext.cnt, 0)::BIGINT AS pending_ext_count
  FROM ids
  LEFT JOIN cl ON cl.task_id = ids.id
  LEFT JOIN att ON att.task_id = ids.id
  LEFT JOIN cmt ON cmt.task_id = ids.id
  LEFT JOIN esc ON esc.task_id = ids.id
  LEFT JOIN ext ON ext.task_id = ids.id;
$$;

REVOKE ALL ON FUNCTION public.get_workspace_tasks_counts(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_workspace_tasks_counts(UUID[]) TO service_role;

-- 3. Postgres-side summary KPI function for exact counts at scale (millions of rows ready)
CREATE OR REPLACE FUNCTION public.get_workspace_tasks_kpi_summary(
  p_today_ist DATE DEFAULT (timezone('Asia/Kolkata', now()))::DATE
)
RETURNS TABLE (
  total_count BIGINT,
  open_count BIGINT,
  in_progress_count BIGINT,
  completed_count BIGINT,
  overdue_count BIGINT,
  due_today_count BIGINT,
  extended_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COUNT(*)::BIGINT AS total_count,
    COUNT(*) FILTER (
      WHERE COALESCE(sm.is_closed, false) = false
        AND COALESCE(sm.is_terminal, false) = false
        AND COALESCE(sm.status_category, '') = 'not_started'
    )::BIGINT AS open_count,
    COUNT(*) FILTER (
      WHERE COALESCE(sm.is_closed, false) = false
        AND COALESCE(sm.is_terminal, false) = false
        AND COALESCE(sm.status_category, '') <> 'not_started'
    )::BIGINT AS in_progress_count,
    COUNT(*) FILTER (
      WHERE COALESCE(sm.is_closed, false) = true
         OR COALESCE(sm.is_terminal, false) = true
         OR COALESCE(sm.status_category, '') IN ('closed', 'done')
    )::BIGINT AS completed_count,
    COUNT(*) FILTER (
      WHERE COALESCE(sm.is_closed, false) = false
        AND COALESCE(sm.is_terminal, false) = false
        AND COALESCE(sm.status_category, '') NOT IN ('closed', 'done')
        AND t.end_date IS NOT NULL
        AND t.end_date::DATE < p_today_ist
    )::BIGINT AS overdue_count,
    COUNT(*) FILTER (
      WHERE COALESCE(sm.is_closed, false) = false
        AND COALESCE(sm.is_terminal, false) = false
        AND COALESCE(sm.status_category, '') NOT IN ('closed', 'done')
        AND t.end_date IS NOT NULL
        AND t.end_date::DATE = p_today_ist
    )::BIGINT AS due_today_count,
    COUNT(*) FILTER (
      WHERE COALESCE(t.extension_count, 0) > 0
         OR t.extended_end_date IS NOT NULL
    )::BIGINT AS extended_count
  FROM public.tasks t
  LEFT JOIN public.status_master sm ON sm.id = t.status_id
  WHERE t.is_deleted = false;
$$;

REVOKE ALL ON FUNCTION public.get_workspace_tasks_kpi_summary(DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_workspace_tasks_kpi_summary(DATE) TO service_role;
