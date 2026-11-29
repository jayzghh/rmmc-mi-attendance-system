-- ============================================================================
-- RMMC-MI Attendance Monitoring System — Academic hardening migration
-- Target: Supabase Postgres (public schema). Safe, additive, idempotent.
--
-- VERIFIED LIVE SCHEMA (read from the database itself, 2026-10-16):
--   students(id, student_number, full_name, year_level, set_name, created_at)
--   subjects(id, subject_code, subject_name, created_at)
--   classes(id, subject_id, cn, academic_year, semester, year_level, set_name,
--           room, day, start_time, end_time, created_by, created_at, updated_at)
--   class_students(id, class_id, student_id, created_at)
--   class_instructors(id, class_id, instructor_id, assigned_at)
--   assignment_codes(id, class_id, code, status, created_at)
--   attendance_sessions(id, class_id, instructor_id, attendance_date,
--           report_status DEFAULT 'saved' ('saved' | 'reported' | 'cancelled'),
--           created_at, updated_at)
--   attendance_reports(id, session_id, instructor_id, reported_at)
--   attendance_records(id, session_id, student_id, status, created_at, updated_at)
--   audit_logs(id, user_id, action, description, related_class_id, created_at)
--
-- Design consequences (all verified, none assumed):
--  * Instructor assignment lives in class_instructors, NOT on classes.
--    There is no classes.instructor_id column and this migration does NOT
--    add one. The app reads links; admin override rewrites links.
--  * Assignment codes live in assignment_codes (code, status per class).
--    Instructors redeem codes through the redeem_assignment_code() function
--    below — never by reading the codes table.
--  * "Submitted/reported" = a row in attendance_reports. The app never
--    writes attendance_sessions.report_status (value domain unverified).
--  * Set identity is classes.set_name (NOT NULL, base schema).
--
-- WHY THIS MIGRATION IS NECESSARY:
--  1. Anonymous read/write probes succeed against these tables, which means
--     Row Level Security is effectively permissive/disabled on academic
--     data. This migration enables RLS and installs least-privilege policies.
--  2. Duplicate prevention needs database backing: unique indexes guarantee
--     one session per class per day, one record per (session, student), one
--     link per (class, instructor), one report per session, and unique codes
--     and student numbers — retries can never inflate totals.
--
-- HOW TO APPLY: paste this whole file into the Supabase Dashboard
-- SQL editor and run it. Every statement is idempotent (IF NOT EXISTS /
-- DROP ... IF EXISTS / CREATE OR REPLACE), so re-running is safe. It writes
-- NO seed/fake data and deletes NOTHING. DO NOT add destructive statements.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Conventions.
--    Admin proof is the server-set JWT claim app_metadata.role = 'admin'
--    (the same signal the web app's isTrustedAdmin() and the Express
--    requireAdmin middleware trust). Client-writable profiles.role is
--    NEVER used for authorization.
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- 1. Uniqueness / dedup indexes (guarded; harmless if already present).
--    Tables are currently empty, so no conflicts are possible.
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'attendance_sessions_class_date_unique') THEN
    CREATE UNIQUE INDEX attendance_sessions_class_date_unique
      ON public.attendance_sessions (class_id, attendance_date);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'attendance_records_session_student_unique') THEN
    CREATE UNIQUE INDEX attendance_records_session_student_unique
      ON public.attendance_records (session_id, student_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'class_students_class_student_unique') THEN
    CREATE UNIQUE INDEX class_students_class_student_unique
      ON public.class_students (class_id, student_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'students_student_number_unique') THEN
    CREATE UNIQUE INDEX students_student_number_unique ON public.students (student_number);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'class_instructors_class_instructor_unique') THEN
    CREATE UNIQUE INDEX class_instructors_class_instructor_unique
      ON public.class_instructors (class_id, instructor_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'assignment_codes_code_unique') THEN
    CREATE UNIQUE INDEX assignment_codes_code_unique ON public.assignment_codes (code);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'attendance_reports_session_unique') THEN
    CREATE UNIQUE INDEX attendance_reports_session_unique ON public.attendance_reports (session_id);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Enable RLS on every academic table (no-op if already enabled).
-- ----------------------------------------------------------------------------
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_instructors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignment_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Authenticated role needs table access; policies below narrow it per row.
-- (Anonymous keeps NO grants on academic tables.)
REVOKE ALL ON TABLE
  public.students, public.subjects, public.classes, public.class_students,
  public.class_instructors, public.assignment_codes, public.attendance_sessions,
  public.attendance_reports, public.attendance_records, public.audit_logs
FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.students, public.subjects, public.classes, public.class_students,
  public.class_instructors, public.assignment_codes, public.attendance_sessions,
  public.attendance_reports, public.attendance_records, public.audit_logs
TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Policies. Convention:
--    - Admins (JWT app_metadata.role = 'admin'): full access, all tables.
--    - Instructors: only rows in their scope — classes they created or are
--      linked to via class_instructors, rosters/sessions/records/reports of
--      those classes, plus sessions they recorded themselves.
--    - subjects: readable reference data for any signed-in user; writable
--      by admins only.
--    - assignment_codes: admins only at table level; instructors redeem
--      through redeem_assignment_code() below (codes stay unlistable).
--    - audit_logs: anyone signed in may append their own row; only admins
--      may read/update/delete.
-- ----------------------------------------------------------------------------

-- ---- students ----
DROP POLICY IF EXISTS "students_admin_all" ON public.students;
CREATE POLICY "students_admin_all" ON public.students FOR ALL TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS "students_instructor_roster_read" ON public.students;
CREATE POLICY "students_instructor_roster_read" ON public.students FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.class_students cs
      JOIN public.classes c ON c.id = cs.class_id
      WHERE cs.student_id = students.id
        AND (
          c.created_by = auth.uid()
          OR EXISTS (SELECT 1 FROM public.class_instructors li WHERE li.class_id = c.id AND li.instructor_id = auth.uid())
        )
    )
  );

-- NOTE: student INSERT/UPDATE/DELETE is intentionally admin-only
-- (covered by students_admin_all above). No instructor UI creates student
-- rows; rosters are built by admins via import.

-- ---- subjects (reference data) ----
DROP POLICY IF EXISTS "subjects_admin_all" ON public.subjects;
CREATE POLICY "subjects_admin_all" ON public.subjects FOR ALL TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS "subjects_authenticated_read" ON public.subjects;
CREATE POLICY "subjects_authenticated_read" ON public.subjects FOR SELECT TO authenticated
  USING (true);

-- ---- classes ----
DROP POLICY IF EXISTS "classes_admin_all" ON public.classes;
CREATE POLICY "classes_admin_all" ON public.classes FOR ALL TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS "classes_instructor_read" ON public.classes;
CREATE POLICY "classes_instructor_read" ON public.classes FOR SELECT TO authenticated
  USING (
    created_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.class_instructors li WHERE li.class_id = classes.id AND li.instructor_id = auth.uid())
  );

-- ---- class_instructors (assignment links) ----
DROP POLICY IF EXISTS "links_admin_all" ON public.class_instructors;
CREATE POLICY "links_admin_all" ON public.class_instructors FOR ALL TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS "links_instructor_read_own" ON public.class_instructors;
CREATE POLICY "links_instructor_read_own" ON public.class_instructors FOR SELECT TO authenticated
  USING (instructor_id = auth.uid());

-- Instructors may NOT insert class_instructor links directly. That would let an
-- authenticated user self-assign to an arbitrary class. Links are created only
-- by admins (links_admin_all) or through the SECURITY DEFINER
-- redeem_assignment_code() function, which runs as the function owner and
-- therefore bypasses RLS, so legitimate code redemption still works.
DROP POLICY IF EXISTS "links_instructor_insert_own" ON public.class_instructors;

-- ---- assignment_codes (admin-managed; redeemed via function below) ----
DROP POLICY IF EXISTS "codes_admin_all" ON public.assignment_codes;
CREATE POLICY "codes_admin_all" ON public.assignment_codes FOR ALL TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

-- ---- class_students (roster links) ----
DROP POLICY IF EXISTS "roster_admin_all" ON public.class_students;
CREATE POLICY "roster_admin_all" ON public.class_students FOR ALL TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS "roster_instructor_read" ON public.class_students;
CREATE POLICY "roster_instructor_read" ON public.class_students FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.classes c
      WHERE c.id = class_students.class_id
        AND (
          c.created_by = auth.uid()
          OR EXISTS (SELECT 1 FROM public.class_instructors li WHERE li.class_id = c.id AND li.instructor_id = auth.uid())
        )
    )
  );

-- ---- attendance_sessions ----
DROP POLICY IF EXISTS "sessions_admin_all" ON public.attendance_sessions;
CREATE POLICY "sessions_admin_all" ON public.attendance_sessions FOR ALL TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS "sessions_instructor_read" ON public.attendance_sessions;
CREATE POLICY "sessions_instructor_read" ON public.attendance_sessions FOR SELECT TO authenticated
  USING (
    instructor_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.classes c
      WHERE c.id = attendance_sessions.class_id
        AND (
          c.created_by = auth.uid()
          OR EXISTS (SELECT 1 FROM public.class_instructors li WHERE li.class_id = c.id AND li.instructor_id = auth.uid())
        )
    )
  );

DROP POLICY IF EXISTS "sessions_instructor_write_own" ON public.attendance_sessions;
CREATE POLICY "sessions_instructor_write_own" ON public.attendance_sessions FOR ALL TO authenticated
  USING (
    instructor_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.classes c
      WHERE c.id = attendance_sessions.class_id
        AND (
          c.created_by = auth.uid()
          OR EXISTS (SELECT 1 FROM public.class_instructors li WHERE li.class_id = c.id AND li.instructor_id = auth.uid())
        )
    )
  )
  WITH CHECK (
    instructor_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.classes c
      WHERE c.id = attendance_sessions.class_id
        AND (
          c.created_by = auth.uid()
          OR EXISTS (SELECT 1 FROM public.class_instructors li WHERE li.class_id = c.id AND li.instructor_id = auth.uid())
        )
    )
  );

-- ---- attendance_reports (submission ledger) ----
DROP POLICY IF EXISTS "reports_admin_all" ON public.attendance_reports;
CREATE POLICY "reports_admin_all" ON public.attendance_reports FOR ALL TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS "reports_instructor_read_own" ON public.attendance_reports;
CREATE POLICY "reports_instructor_read_own" ON public.attendance_reports FOR SELECT TO authenticated
  USING (instructor_id = auth.uid());

DROP POLICY IF EXISTS "reports_instructor_insert_own" ON public.attendance_reports;
CREATE POLICY "reports_instructor_insert_own" ON public.attendance_reports FOR INSERT TO authenticated
  WITH CHECK (instructor_id = auth.uid());

-- ---- attendance_records ----
DROP POLICY IF EXISTS "records_admin_all" ON public.attendance_records;
CREATE POLICY "records_admin_all" ON public.attendance_records FOR ALL TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS "records_instructor_scope" ON public.attendance_records;
CREATE POLICY "records_instructor_scope" ON public.attendance_records FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.attendance_sessions s
      WHERE s.id = attendance_records.session_id
        AND (
          s.instructor_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.classes c
            LEFT JOIN public.class_instructors li ON li.class_id = c.id AND li.instructor_id = auth.uid()
            WHERE c.id = s.class_id AND (c.created_by = auth.uid() OR li.instructor_id = auth.uid())
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.attendance_sessions s
      WHERE s.id = attendance_records.session_id
        AND (
          s.instructor_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.classes c
            LEFT JOIN public.class_instructors li ON li.class_id = c.id AND li.instructor_id = auth.uid()
            WHERE c.id = s.class_id AND (c.created_by = auth.uid() OR li.instructor_id = auth.uid())
          )
        )
    )
  );

-- ---- audit_logs ----
DROP POLICY IF EXISTS "audit_admin_all" ON public.audit_logs;
CREATE POLICY "audit_admin_all" ON public.audit_logs FOR ALL TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS "audit_instructor_append_own" ON public.audit_logs;
CREATE POLICY "audit_instructor_append_own" ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR user_id IS NULL);

-- ----------------------------------------------------------------------------
-- 4. Assignment-code redemption (secure claim without listable codes).
--    SECURITY DEFINER: runs with the function owner's rights, validates the
--    caller's auth.uid() itself, enforces the single-instructor rule, and
--    marks the code redeemed. Instructors need no table access to codes.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.redeem_assignment_code(p_code text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code_id uuid;
  v_class_id uuid;
  v_holder uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT id, class_id INTO v_code_id, v_class_id
  FROM public.assignment_codes
  WHERE code = upper(nullif(trim(p_code), ''))
  LIMIT 1;
  IF v_class_id IS NULL THEN
    RAISE EXCEPTION 'Invalid assignment code' USING ERRCODE = 'P0001';
  END IF;
  SELECT instructor_id INTO v_holder
  FROM public.class_instructors
  WHERE class_id = v_class_id
  LIMIT 1;
  IF v_holder IS NOT NULL THEN
    IF v_holder = auth.uid() THEN
      RETURN v_class_id;
    END IF;
    RAISE EXCEPTION 'Class already assigned to another instructor' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.class_instructors (class_id, instructor_id, assigned_at)
  VALUES (v_class_id, auth.uid(), now());
  UPDATE public.assignment_codes SET status = 'redeemed' WHERE id = v_code_id;
  RETURN v_class_id;
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_assignment_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_assignment_code(text) TO authenticated;

-- ============================================================================
-- 5. OPTIONAL, APPLY SEPARATELY AND WITH CARE: profiles hardening.
--    The app currently depends on broadly-readable profiles (username login
--    fallback, recipient lookup). Do NOT enable this block until:
--      (a) login is verified working via POST /api/auth/resolve-login
--          (service-role server path), and
--      (b) recipient search is verified against the directory grant below.
--    Otherwise username sign-in and the messaging directory can break.
--   Kept as COMMENTED guidance, not active SQL:
--
--    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
--    REVOKE ALL ON TABLE public.profiles FROM anon;
--    GRANT SELECT (id, full_name, username) ON TABLE public.profiles TO authenticated;
--    GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;
--    CREATE POLICY "profiles_self_all" ON public.profiles FOR ALL TO authenticated
--      USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
--    CREATE POLICY "profiles_directory_read" ON public.profiles FOR SELECT TO authenticated
--      USING (true);
-- ============================================================================
