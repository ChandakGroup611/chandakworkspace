-- Backfill status_category on legacy active status_master rows and fix duplicate CLOSED row flag mismatch
-- Effective: 21 Dec 2026

-- 1. not_started
UPDATE public.status_master
SET status_category = 'not_started'
WHERE is_deleted = false
  AND status_category IS NULL
  AND UPPER(TRIM(status_name)) IN (
    'NEW',
    'OPEN',
    'ASSIGNED',
    'PLANNING',
    'REQUIREMENT REGISTRATION'
  );

-- 2. active (open lifecycle states; Rejected stays active unless moved to terminal in master settings)
UPDATE public.status_master
SET status_category = 'active'
WHERE is_deleted = false
  AND status_category IS NULL
  AND UPPER(TRIM(status_name)) IN (
    'ANALYSIS',
    'APPROVED',
    'CLARIFICATION REQUESTED',
    'CONVERTED TO REQUIREMENT',
    'DEPLOYED',
    'DEVELOPMENT',
    'HOLD',
    'IN PROGRESS',
    'PENDING',
    'REJECTED',
    'UAT'
  );

-- 3. closed (includes fixing duplicate CLOSED id 796e1732-c95d-4a9d-a760-4f83e0f2696f where is_closed was false)
UPDATE public.status_master
SET
  status_category = 'closed',
  is_closed = true,
  is_terminal = true
WHERE is_deleted = false
  AND (
    (status_category IS NULL AND UPPER(TRIM(status_name)) IN ('CLOSED', 'COMPLETED'))
    OR id = '796e1732-c95d-4a9d-a760-4f83e0f2696f'
  );
