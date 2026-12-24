-- Batch P2-2: High-Frequency Query & Missing Foreign Key Index Pack
-- Safely adds idempotent indexes across TASK_WORKFLOW, VEHICLE_DESK, ORG_BUDGET, CHANDAK_MEET,
-- DESIGN_TRACKING, AUDIT_LENS, IAM, and Messaging hot paths after verifying column existence.

DO $$
DECLARE
  idx record;
  defs text[][] := ARRAY[
    -- Core IAM & User Lookup
    ARRAY['idx_p2_user_master_role_id', 'user_master', 'role_id'],
    ARRAY['idx_p2_user_master_dept_id', 'user_master', 'department_id'],
    ARRAY['idx_p2_user_master_desig_id', 'user_master', 'designation_id'],
    ARRAY['idx_p2_user_master_manager_id', 'user_master', 'manager_id'],
    ARRAY['idx_p2_user_module_access_user_mod', 'user_module_access', 'user_id, module_code'],
    ARRAY['idx_p2_user_modules_user_id', 'user_modules', 'user_id'],
    ARRAY['idx_p2_ups_user_perm', 'user_permissions_snapshot', 'user_id, permission_code'],
    ARRAY['idx_p2_active_sessions_user', 'active_sessions', 'user_id'],
    ARRAY['idx_p2_auth_session_logs_user', 'auth_session_logs', 'user_id'],
    ARRAY['idx_p2_dashboard_user_access_user', 'dashboard_user_access', 'user_id'],
    ARRAY['idx_p2_role_permissions_role', 'role_permissions', 'role_id'],

    -- Workspaces, Tasks, Comments & Notifications
    ARRAY['idx_p2_workspaces_created_by', 'workspaces', 'created_by'],
    ARRAY['idx_p2_workspaces_owner', 'workspaces', 'workspace_owner_id'],
    ARRAY['idx_p2_workspaces_status', 'workspaces', 'status_id'],
    ARRAY['idx_p2_workspace_stats_ws', 'workspace_statistics', 'workspace_id'],
    ARRAY['idx_p2_tasks_workspace_deleted_created', 'tasks', 'workspace_id, is_deleted, created_at DESC'],
    ARRAY['idx_p2_tasks_assigned_deleted_created', 'tasks', 'assigned_to, is_deleted, created_at DESC'],
    ARRAY['idx_p2_tasks_created_by_deleted', 'tasks', 'created_by, is_deleted'],
    ARRAY['idx_p2_tasks_status_priority', 'tasks', 'status_id, priority_id'],
    ARRAY['idx_p2_tasks_sprint', 'tasks', 'sprint_id'],
    ARRAY['idx_p2_sub_tasks_task_deleted', 'sub_tasks', 'task_id, is_deleted'],
    ARRAY['idx_p2_sub_tasks_assigned_created', 'sub_tasks', 'assigned_to, created_by'],
    ARRAY['idx_p2_task_comments_task_deleted_created', 'task_comments', 'task_id, is_deleted, created_at DESC'],
    ARRAY['idx_p2_task_comments_author', 'task_comments', 'author_id'],
    ARRAY['idx_p2_task_notifications_user_read_created', 'task_notifications', 'user_id, is_read, created_at DESC'],
    ARRAY['idx_p2_task_attachments_task_created', 'task_attachments', 'task_id, created_at DESC'],
    ARRAY['idx_p2_task_checklists_task', 'task_checklists', 'task_id'],
    ARRAY['idx_p2_task_participants_task_user', 'task_participants', 'task_id, user_id'],
    ARRAY['idx_p2_activity_events_record', 'activity_events', 'module_type, record_id, performed_at DESC'],
    ARRAY['idx_p2_activity_events_actor', 'activity_events', 'performed_by'],
    ARRAY['idx_p2_email_delivery_logs_recorded', 'email_delivery_logs', 'recorded_at DESC'],

    -- Tickets & Requirements
    ARRAY['idx_p2_tickets_creator_assignee_deleted', 'tickets', 'creator_id, assignee_id, is_deleted'],
    ARRAY['idx_p2_tickets_dept_status', 'tickets', 'department_id, status_id, priority_id'],

    -- Messenger
    ARRAY['idx_p2_messenger_messages_conv_created', 'messenger_messages', 'conversation_id, created_at DESC'],
    ARRAY['idx_p2_messenger_messages_sender', 'messenger_messages', 'sender_id'],
    ARRAY['idx_p2_messenger_participants_conv_user', 'messenger_participants', 'conversation_id, user_id'],

    -- Vehicle Desk
    ARRAY['idx_p2_fleet_user_access_user', 'fleet_user_access', 'user_id'],
    ARRAY['idx_p2_vehicles_owner_vendor', 'vehicles', 'owner_id, insurance_vendor_id'],
    ARRAY['idx_p2_vehicle_documents_veh_uploaded', 'vehicle_documents', 'vehicle_id, uploaded_at DESC'],
    ARRAY['idx_p2_trip_plans_veh_driver_date', 'trip_plans', 'vehicle_id, driver_id, plan_date'],
    ARRAY['idx_p2_service_records_veh', 'service_records', 'vehicle_id'],
    ARRAY['idx_p2_puc_certificates_veh', 'puc_certificates', 'vehicle_id'],
    ARRAY['idx_p2_vse_veh', 'vehicle_service_entitlements', 'vehicle_id'],
    ARRAY['idx_p2_vehicle_driver_assignments', 'vehicle_driver_assignments', 'vehicle_id, driver_id'],

    -- Design Tracking & DMS
    ARRAY['idx_p2_design_user_access_user', 'design_user_access', 'user_id'],
    ARRAY['idx_p2_design_drawings_project', 'design_drawings', 'project_id'],
    ARRAY['idx_p2_dms_documents_ws_folder', 'dms_documents', 'workspace_id, folder_id'],
    ARRAY['idx_p2_dms_folders_ws_parent', 'dms_folders', 'workspace_id, parent_id'],
    ARRAY['idx_p2_dmac_tracker_project_drawing', 'drawing_coordination_tracker', 'project_id, drawing_id'],
    ARRAY['idx_p2_dmac_tracker_active_task', 'drawing_coordination_tracker', 'active_task_id'],

    -- Organization Budget
    ARRAY['idx_p2_budget_projects_code', 'budget_projects', 'code'],
    ARRAY['idx_p2_budget_versions_project', 'budget_versions', 'project_id, number'],
    ARRAY['idx_p2_budget_lines_version_head', 'budget_lines', 'version_id, cost_head_id'],

    -- Chandak Meet
    ARRAY['idx_p2_meet_meetings_org_proj_dept', 'meet_meetings', 'organizer_id, project_id, department_id'],
    ARRAY['idx_p2_meet_sessions_meeting', 'meet_sessions', 'meeting_id'],
    ARRAY['idx_p2_meet_points_meeting_owner', 'meet_points', 'meeting_id, owner_id'],
    ARRAY['idx_p2_meet_tasks_point_owner', 'meet_tasks', 'point_id, owner_id'],

    -- Audit Lens
    ARRAY['idx_p2_audit_findings_plan_item', 'audit_findings', 'audit_plan_id, checklist_item_id'],
    ARRAY['idx_p2_audit_capa_plan_finding', 'audit_corrective_actions', 'audit_plan_id, finding_id'],
    ARRAY['idx_p2_audit_evidence_plan_item', 'audit_evidence_vault', 'audit_plan_id, checklist_item_id']
  ];
  i integer;
  v_idx text;
  v_tbl text;
  v_cols text;
  v_first_col text;
BEGIN
  FOR i IN 1 .. array_length(defs, 1) LOOP
    v_idx := defs[i][1];
    v_tbl := defs[i][2];
    v_cols := defs[i][3];
    v_first_col := trim(split_part(split_part(v_cols, ',', 1), ' ', 1));

    IF to_regclass('public.' || quote_ident(v_tbl)) IS NOT NULL
       AND EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = v_first_col
       )
    THEN
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (%s)', v_idx, v_tbl, v_cols);
    END IF;
  END LOOP;
END $$;
