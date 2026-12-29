-- Leadership Action Meeting: Import tasks, Reassign tasks, Recycle bin, Settings and Access and roles get their own
-- View permission (owner, 29 Dec 2026). Each role keeps the pages it has today: a role gets the new View only where it
-- already holds the permission that showed that page in the sidebar. Nothing is removed.
update module_roles set permissions = array(select distinct unnest(permissions || array['HOD_MEET_IMPORT_VIEW']))
  where module_code = 'HOD_MEET' and 'HOD_MEET_TASK_CREATE' = any(permissions) and not 'HOD_MEET_IMPORT_VIEW' = any(permissions);
update module_roles set permissions = array(select distinct unnest(permissions || array['HOD_MEET_REASSIGN_VIEW']))
  where module_code = 'HOD_MEET' and 'HOD_MEET_TASK_EDIT' = any(permissions) and not 'HOD_MEET_REASSIGN_VIEW' = any(permissions);
update module_roles set permissions = array(select distinct unnest(permissions || array['HOD_MEET_BIN_VIEW']))
  where module_code = 'HOD_MEET' and 'HOD_MEET_TASK_DELETE' = any(permissions) and not 'HOD_MEET_BIN_VIEW' = any(permissions);
update module_roles set permissions = array(select distinct unnest(permissions || array['HOD_MEET_SETTINGS_VIEW', 'HOD_MEET_ACCESS_VIEW']))
  where module_code = 'HOD_MEET' and 'HOD_MEET_MANAGE' = any(permissions) and not 'HOD_MEET_SETTINGS_VIEW' = any(permissions);
