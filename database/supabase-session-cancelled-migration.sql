-- ============================================================================
-- RMMC-MI Attendance Monitoring System — allow 'cancelled' session status
-- Target: Supabase Postgres (public schema). Idempotent.
--
-- HOW TO APPLY: run manually in the Supabase SQL editor. The app never runs
-- this file.
-- ============================================================================

ALTER TABLE public.attendance_sessions DROP CONSTRAINT IF EXISTS attendance_sessions_report_status_check;
ALTER TABLE public.attendance_sessions ADD CONSTRAINT attendance_sessions_report_status_check
  CHECK (report_status = ANY (ARRAY['saved'::text, 'reported'::text, 'cancelled'::text]));
