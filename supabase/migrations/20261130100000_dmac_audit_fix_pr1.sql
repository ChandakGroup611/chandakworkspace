-- DMAC audit fixes, part 1 (30 Nov 2026)
--  1. core_module_settings: only admins may read it from the browser. It holds the Meet SMTP
--     password, the external-share secret fallback and per-share flags; the server reads it with
--     the service role, so the app itself is unaffected.
--  2. Drawing numbers: past 999 per project and discipline, lpad(seq, 3) cut "1000" to "100" and the
--     "skip taken numbers" loop never ended. The width now grows with the number, and the loop gives
--     up with a clear message instead of spinning while it holds a lock.
--  3. The newer fn_dmac_register_drawing overload (with reference number, date and type) never had
--     its EXECUTE revoked from anon/authenticated like the older one.

-- 1. core_module_settings read access
DROP POLICY IF EXISTS core_module_settings_select ON public.core_module_settings;
CREATE POLICY core_module_settings_select ON public.core_module_settings
    FOR SELECT TO authenticated
    USING (public.fn_meet_is_admin(auth.uid()));
REVOKE ALL ON public.core_module_settings FROM anon;

-- 2. Drawing number generator
CREATE OR REPLACE FUNCTION public.fn_dmac_next_drawing_number(p_project_id UUID, p_building_id UUID, p_department_id UUID)
RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE
    v_seq INT;
    v_number TEXT;
    v_tries INT := 0;
BEGIN
    LOOP
        v_tries := v_tries + 1;
        IF v_tries > 1000 THEN
            RAISE EXCEPTION 'DMAC: could not find a free drawing number after 1000 tries. Enter the drawing number by hand and tell IT.';
        END IF;

        INSERT INTO dmac_number_sequences (project_id, department_id, current_seq)
        VALUES (p_project_id, p_department_id, 1)
        ON CONFLICT (project_id, department_id)
        DO UPDATE SET current_seq = dmac_number_sequences.current_seq + 1, updated_at = NOW()
        RETURNING current_seq INTO v_seq;

        SELECT upper(p.code) || '-' || upper(b.code) || '-' || upper(dep.code) || '-'
               || lpad(v_seq::TEXT, greatest(3, length(v_seq::TEXT)), '0')
        INTO v_number
        FROM dmac_projects p, dmac_buildings b, dmac_departments dep
        WHERE p.id = p_project_id AND b.id = p_building_id AND dep.id = p_department_id;

        IF v_number IS NULL THEN
            RAISE EXCEPTION 'DMAC: project, building or discipline not found for numbering';
        END IF;

        -- Skip numbers already taken by hand or by the old register
        EXIT WHEN NOT EXISTS (SELECT 1 FROM dmac_drawings WHERE project_id = p_project_id AND drawing_number = v_number)
              AND NOT EXISTS (SELECT 1 FROM design_drawings WHERE code = v_number);
    END LOOP;
    RETURN v_number;
END $$;

REVOKE ALL ON FUNCTION public.fn_dmac_next_drawing_number(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_dmac_next_drawing_number(uuid, uuid, uuid) TO service_role;

-- 3. Register-drawing overload grants
DO $$
BEGIN
    IF to_regprocedure('public.fn_dmac_register_drawing(uuid, text, uuid, uuid, uuid, text, text, uuid[], uuid, date, date, uuid, uuid, text, text, text, date, text)') IS NOT NULL THEN
        REVOKE ALL ON FUNCTION public.fn_dmac_register_drawing(uuid, text, uuid, uuid, uuid, text, text, uuid[], uuid, date, date, uuid, uuid, text, text, text, date, text) FROM PUBLIC, anon, authenticated;
        GRANT EXECUTE ON FUNCTION public.fn_dmac_register_drawing(uuid, text, uuid, uuid, uuid, text, text, uuid[], uuid, date, date, uuid, uuid, text, text, text, date, text) TO service_role;
    END IF;
END $$;
