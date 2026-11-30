-- Security: close tables that anyone on the internet could read (and, by their policies, change)
-- with the public anon key. Checked on the live database on 30 Nov 2026: without signing in, the
-- anon key read roles, permissions, role assignments, user audit logs, messenger messages,
-- vehicles and vehicle documents, among others.
--
-- 1. The anon role (not signed in) loses all access to these tables. The app reads and writes
--    them only for signed-in users or from the server (service role), so nothing that works
--    today needs anon access.
-- 2. Signed-in users can no longer change roles, permissions or role assignments directly.
--    Those changes go through the server (service role), which checks the person is an admin.
--    Before this, any employee could give themselves any permission from the browser.
-- Policies are left as they are; tightening what signed-in users may read is a separate step.

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['approval_types', 'automation_logs', 'automation_rules', 'challans', 'customers', 'dealers', 'departments', 'designations', 'drivers', 'event_queue', 'fuel_logs', 'inspection_checklists', 'issue_subtypes', 'issue_types', 'job_cards', 'loan_installments', 'maintenance_schedules', 'master_audit_logs', 'master_cities', 'messenger_conversations', 'messenger_messages', 'messenger_participants', 'messenger_reactions', 'notification_history', 'part_suppliers', 'permissions', 'preferred_routes', 'preventive_intervals', 'priority_master', 'purchase_orders', 'registrations', 'road_tax_payments', 'role_permissions', 'roles', 'scope_master_mapping', 'service_records', 'software_amc', 'software_modules', 'software_submodules', 'software_systems', 'status_master', 'task_dependencies', 'task_milestones', 'task_types', 'technicians', 'ticket_activity_stream', 'ticket_categories', 'ticket_chat_messages', 'ticket_chats', 'ticket_meetings', 'ticket_relations', 'ticket_scopes', 'ticket_sla_trackers', 'ticket_subcategories', 'ticket_watchers', 'travelers', 'trip_logs', 'trip_plans', 'user_master_audit_logs', 'user_roles', 'vehicle_documents', 'vehicle_driver_assignments', 'vehicle_market_estimates', 'vehicle_ownership_history', 'vehicle_parts', 'vehicle_purchases', 'vehicle_sales', 'vehicle_service_entitlements', 'vehicle_status_history', 'vehicles', 'websocket_queue', 'workshop_bays'] LOOP
        IF to_regclass('public.' || quote_ident(t)) IS NOT NULL THEN
            EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
        END IF;
    END LOOP;

    FOREACH t IN ARRAY ARRAY['roles', 'permissions', 'role_permissions', 'user_roles'] LOOP
        IF to_regclass('public.' || quote_ident(t)) IS NOT NULL THEN
            EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.%I FROM anon, authenticated', t);
        END IF;
    END LOOP;
END $$;
