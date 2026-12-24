-- ============================================================================
-- Migration: 20261224120000_hod_meet_module.sql
-- Description: Chandak HOD Meet (HOD_MEET) module: the company's project tracker for the
--              HOD review, rebuilt from Zoho Projects (portal "chandakgroup").
--              Hierarchy: project group -> project -> (milestone) -> task list -> task -> sub-task.
-- Access model (same as LIAISON / AUDIT_LENS / AMC): every read and write goes through server
-- actions that use the service role after module-wise checks (canHodMeet + project scope from
-- user_module_access). RLS is enabled with no policies, so the anon and authenticated roles
-- cannot reach these tables directly. The activity log is insert-only, enforced by trigger.
-- Nothing in any other module's tables is changed.
-- ============================================================================

-- 1. Register the module
INSERT INTO public.modules_master (code, name, description, icon, route_path, display_order, is_active)
VALUES ('HOD_MEET', 'Chandak HOD Meet',
        'Project tracker for the HOD review: project groups, projects, task lists, tasks, due date changes and updates',
        'ClipboardList', '/hod-meet', 10, true)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name, description = EXCLUDED.description, icon = EXCLUDED.icon,
  route_path = EXCLUDED.route_path, display_order = EXCLUDED.display_order, is_active = true;

-- 2. Roles (mirror lib/modules/manifests/hod-meet.manifest.ts)
INSERT INTO public.module_roles (module_code, role_code, name, description, permissions, is_system)
VALUES
('HOD_MEET', 'STANDARD', 'Viewer', 'Sees projects and tasks in their projects. Can still update tasks they own.',
  ARRAY['HOD_MEET_VIEW'], true),
('HOD_MEET', 'HOD_MEMBER', 'HOD', 'Head of department: adds tasks, updates tasks, posts updates and changes due dates with a reason.',
  ARRAY['HOD_MEET_VIEW','HOD_MEET_TASK_CREATE','HOD_MEET_TASK_EDIT'], false),
('HOD_MEET', 'HOD_MANAGER', 'Project manager', 'Runs projects: everything an HOD does, plus task lists, milestones, deleting tasks and export.',
  ARRAY['HOD_MEET_VIEW','HOD_MEET_TASK_CREATE','HOD_MEET_TASK_EDIT','HOD_MEET_TASK_DELETE','HOD_MEET_PROJECT_EDIT','HOD_MEET_EXPORT'], false),
('HOD_MEET', 'HOD_ADMIN', 'HOD Meet admin', 'Module owner: everything, including projects, groups and access settings.',
  ARRAY['HOD_MEET_VIEW','HOD_MEET_TASK_CREATE','HOD_MEET_TASK_EDIT','HOD_MEET_TASK_DELETE','HOD_MEET_PROJECT_CREATE','HOD_MEET_PROJECT_EDIT','HOD_MEET_PROJECT_DELETE','HOD_MEET_EXPORT','HOD_MEET_MANAGE'], false)
ON CONFLICT (module_code, role_code) DO UPDATE SET
  name = EXCLUDED.name, description = EXCLUDED.description, permissions = EXCLUDED.permissions, is_system = EXCLUDED.is_system;

-- 3. Super admins get the admin role so the module appears for them; everyone else is
--    granted access through Users / IAM (or the Zoho import script, by their Zoho role).
INSERT INTO public.user_module_access (user_id, module_code, role_code, scope, is_default)
SELECT um.id, 'HOD_MEET', 'HOD_ADMIN', '{"type": "all"}'::jsonb, false
FROM public.user_master um
JOIN public.roles r ON r.id = um.role_id
WHERE um.is_deleted = false AND um.is_active = true AND upper(r.code) IN ('SUPER_ADMIN', 'ROLE_SUPER_ADMIN')
ON CONFLICT (user_id, module_code, dashboard_key) DO NOTHING;

-- 4. Project groups (Zoho "project groups": Upcoming, Ongoing, Completed, Damani Enclave ...)
CREATE TABLE IF NOT EXISTS public.hod_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  zoho_id TEXT UNIQUE,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Projects (a site, a block, or a liaison file). code keeps Zoho's CG-nn.
CREATE TABLE IF NOT EXISTS public.hod_projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  group_id UUID REFERENCES public.hod_groups(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','On hold','Completed','Cancelled')),
  owner_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  start_date DATE,
  end_date DATE,
  task_prefix TEXT,
  next_task_no INT NOT NULL DEFAULT 1,
  zoho_id TEXT UNIQUE,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hod_projects_group ON public.hod_projects(group_id) WHERE is_deleted = false;

-- 6. Milestones (optional level, used by the liaison projects in Zoho)
CREATE TABLE IF NOT EXISTS public.hod_milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.hod_projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Completed')),
  owner_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  start_date DATE,
  end_date DATE,
  sort_order INT NOT NULL DEFAULT 0,
  zoho_id TEXT UNIQUE,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hod_milestones_project ON public.hod_milestones(project_id);

-- 7. Task lists (work packages inside a project)
CREATE TABLE IF NOT EXISTS public.hod_tasklists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.hod_projects(id) ON DELETE CASCADE,
  milestone_id UUID REFERENCES public.hod_milestones(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  zoho_id TEXT UNIQUE,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hod_tasklists_project ON public.hod_tasklists(project_id);

-- 8. Tasks. One accountable owner (owner_id) plus helpers (hod_task_helpers).
--    due_date is the current due date; original_due_date is never changed after create,
--    so every slip stays visible (history in hod_task_due_changes).
--    legacy_owner_names keeps Zoho owners who have no account here.
CREATE TABLE IF NOT EXISTS public.hod_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES public.hod_projects(id) ON DELETE CASCADE,
  tasklist_id UUID REFERENCES public.hod_tasklists(id) ON DELETE SET NULL,
  milestone_id UUID REFERENCES public.hod_milestones(id) ON DELETE SET NULL,
  parent_task_id UUID REFERENCES public.hod_tasks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','In progress','In review','On hold','Closed','Cancelled')),
  priority TEXT NOT NULL DEFAULT 'None' CHECK (priority IN ('None','Low','Medium','High')),
  owner_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  legacy_owner_names TEXT[] NOT NULL DEFAULT '{}',
  start_date DATE,
  due_date DATE,
  original_due_date DATE,
  due_change_count INT NOT NULL DEFAULT 0,
  last_due_change_reason TEXT,
  completed_on DATE,
  sort_order INT NOT NULL DEFAULT 0,
  zoho_id TEXT UNIQUE,
  zoho_code TEXT,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hod_tasks_project ON public.hod_tasks(project_id) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_hod_tasks_owner ON public.hod_tasks(owner_id) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_hod_tasks_due ON public.hod_tasks(due_date) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_hod_tasks_parent ON public.hod_tasks(parent_task_id);

CREATE TABLE IF NOT EXISTS public.hod_task_helpers (
  task_id UUID NOT NULL REFERENCES public.hod_tasks(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.user_master(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_hod_task_helpers_user ON public.hod_task_helpers(user_id);

-- 9. Due date changes: every change after create, with the mandatory reason
CREATE TABLE IF NOT EXISTS public.hod_task_due_changes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.hod_tasks(id) ON DELETE CASCADE,
  old_date DATE,
  new_date DATE,
  reason TEXT NOT NULL,
  changed_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  changed_by_name TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hod_due_changes_task ON public.hod_task_due_changes(task_id);

-- 10. Updates (comments) on a task
CREATE TABLE IF NOT EXISTS public.hod_task_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.hod_tasks(id) ON DELETE CASCADE,
  author_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  author_name TEXT,
  body TEXT NOT NULL,
  zoho_id TEXT UNIQUE,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hod_comments_task ON public.hod_task_comments(task_id);

-- 11. Activity: one row per change, insert-only
CREATE TABLE IF NOT EXISTS public.hod_task_activity (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.hod_tasks(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  field TEXT,
  old_value TEXT,
  new_value TEXT,
  actor_id UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  actor_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hod_activity_task ON public.hod_task_activity(task_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.hod_task_activity_insert_only()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'hod_task_activity is insert-only';
END;
$$;
DROP TRIGGER IF EXISTS trg_hod_task_activity_insert_only ON public.hod_task_activity;
CREATE TRIGGER trg_hod_task_activity_insert_only
  BEFORE UPDATE OR DELETE ON public.hod_task_activity
  FOR EACH ROW EXECUTE FUNCTION public.hod_task_activity_insert_only();

-- 12. Settings (reminders and escalation), one row
CREATE TABLE IF NOT EXISTS public.hod_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  reminders_on BOOLEAN NOT NULL DEFAULT true,
  email_alerts BOOLEAN NOT NULL DEFAULT false,
  remind_days_before INT NOT NULL DEFAULT 3,
  escalate_after_days INT NOT NULL DEFAULT 7,
  updated_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.hod_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 13. RLS: enabled, no policies (service-role server actions only)
ALTER TABLE public.hod_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hod_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hod_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hod_tasklists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hod_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hod_task_helpers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hod_task_due_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hod_task_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hod_task_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hod_settings ENABLE ROW LEVEL SECURITY;
