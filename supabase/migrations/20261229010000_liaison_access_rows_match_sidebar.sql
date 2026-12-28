-- Liaison Tracker: Access and Roles rows now match the sidebar, one row per page.
-- Adds each page's own permission to the saved roles, so everyone keeps the pages they open today.
-- Only adds permissions, never removes one. Safe to run more than once.
-- Run this BEFORE the release that uses it: the current app ignores these new codes.

DO $$
DECLARE
  -- {role already has, role is given}
  pairs text[][] := ARRAY[
    -- Pages that "View liaison work" opened until now
    ARRAY['LIAISON_VIEW', 'LIAISON_DASHBOARD_VIEW'],
    ARRAY['LIAISON_VIEW', 'LIAISON_MILESTONE_VIEW'],
    ARRAY['LIAISON_VIEW', 'LIAISON_APPROVALS_VIEW'],
    ARRAY['LIAISON_VIEW', 'LIAISON_TIMELINE_VIEW'],
    ARRAY['LIAISON_VIEW', 'LIAISON_PACK_VIEW'],
    ARRAY['LIAISON_VIEW', 'LIAISON_REPORT_VIEW'],
    ARRAY['LIAISON_VIEW', 'LIAISON_MASTERS_VIEW'],
    ARRAY['LIAISON_VIEW', 'LIAISON_TEMPLATE_VIEW'],
    ARRAY['LIAISON_VIEW', 'LIAISON_LEARNING_VIEW'],
    -- Pre Defined Templates used the Saved routes permissions
    ARRAY['LIAISON_TEMPLATE_CREATE', 'LIAISON_PACK_CREATE'],
    ARRAY['LIAISON_TEMPLATE_DELETE', 'LIAISON_PACK_DELETE'],
    -- Settings: admins, and people who manage email report schedules there
    ARRAY['LIAISON_MANAGE', 'LIAISON_SETTINGS_VIEW'],
    ARRAY['LIAISON_MANAGE', 'LIAISON_SETTINGS_EDIT'],
    ARRAY['LIAISON_REPORT_SCHEDULE', 'LIAISON_SETTINGS_VIEW'],
    -- Recycle bin: people who can delete milestones could already open it
    ARRAY['LIAISON_CASE_DELETE', 'LIAISON_DELETE']
  ];
  i int;
BEGIN
  FOR i IN 1 .. array_length(pairs, 1) LOOP
    UPDATE public.module_roles
    SET permissions = array_append(permissions, pairs[i][2])
    WHERE module_code = 'LIAISON'
      AND pairs[i][1] = ANY(permissions)
      AND NOT (pairs[i][2] = ANY(permissions));
  END LOOP;

  -- Makes signed-in users pick up the change
  UPDATE public.module_roles
  SET policy_version = COALESCE(policy_version, 1) + 1
  WHERE module_code = 'LIAISON';
END $$;

-- Check: every role and the pages it now opens
SELECT role_code, is_customized,
       array_to_string(ARRAY(SELECT p FROM unnest(permissions) p WHERE p LIKE '%\_VIEW' ORDER BY p), ', ') AS pages
FROM public.module_roles
WHERE module_code = 'LIAISON'
ORDER BY role_code;
