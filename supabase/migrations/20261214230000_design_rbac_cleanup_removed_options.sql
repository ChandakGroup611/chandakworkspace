-- Remove retired Design RFI permissions from persisted DESIGN_TRACKING module_roles
-- and update role descriptions to match the cleaned Design & Drawing Tracking workflow.

UPDATE public.module_roles
SET permissions = ARRAY(
  SELECT p
  FROM unnest(permissions) AS p
  WHERE p NOT IN ('RFIS_VIEW', 'RFIS_RAISE', 'RFIS_RESPOND')
)
WHERE module_code = 'DESIGN_TRACKING'
  AND permissions && ARRAY['RFIS_VIEW', 'RFIS_RAISE', 'RFIS_RESPOND']::text[];

UPDATE public.module_roles
SET description = CASE role_code
  WHEN 'STANDARD' THEN 'Standard design team member who uploads drawings, tracks design tasks, and views registers.'
  WHEN 'DESIGN_LEAD' THEN 'Reviews drawings, coordinates department handoffs, and drafts transmittals.'
  WHEN 'DESIGN_ADMIN' THEN 'Full control over building matrix, expected deliverables, GFC authorization, DMS, and project configurations.'
  ELSE description
END
WHERE module_code = 'DESIGN_TRACKING'
  AND role_code IN ('STANDARD', 'DESIGN_LEAD', 'DESIGN_ADMIN');
