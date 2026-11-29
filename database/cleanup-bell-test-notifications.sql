-- ============================================================
-- Cleanup: temporary [BELL-TEST ...] notification rows (MANUAL, owner-run).
-- Run in the Supabase SQL editor AFTER review. Deletes NOTHING automatically;
-- Step 2 below is commented out until you confirm the Step 1 preview.
-- Targets ONLY rows whose title starts with '[BELL-TEST '. Real notifications
-- (which never carry that prefix) cannot match. Other tables untouched.
-- ============================================================

-- Step 1) PREVIEW (read-only): confirm ONLY the temporary test rows match.
-- Expect: only [BELL-TEST ...] titles from the Admin/Instructor bell checks.
select id, user_id, title, is_read, created_at
from public.notifications
where title like '[BELL-TEST %'
order by created_at;

-- Step 2) DELETE (uncomment ONLY after the preview above shows exactly the
-- temporary test rows and nothing else):
-- delete from public.notifications
-- where title like '[BELL-TEST %';
