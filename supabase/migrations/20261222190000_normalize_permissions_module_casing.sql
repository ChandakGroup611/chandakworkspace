-- Backward-compatible normalization of duplicate permissions.module casing labels.
-- Preserves 100% of permission codes, IDs, role_permissions, and user_permissions_snapshot rows.

UPDATE public.permissions
SET module = 'Masters'
WHERE module = 'MASTERS';

UPDATE public.permissions
SET module = 'Requirements'
WHERE module = 'REQUIREMENTS';

UPDATE public.permissions
SET module = 'Governance & Analysis'
WHERE module = 'governance';
