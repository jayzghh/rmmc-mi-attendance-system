-- ============================================================================
-- Top admin = oversight. Read every department, but change data only in a
-- "home" department (the one they run themselves, set in their JWT claim
-- app_metadata.home_department_id). Department heads are unchanged: they read
-- and write only their own department.
--
-- How: RESTRICTIVE policies on INSERT/UPDATE/DELETE. They are ANDed with the
-- existing permissive *_admin_all policies, so nothing is dropped. Instructors
-- (not admins) are not affected. SECURITY DEFINER functions (redeem code,
-- approve request) are not affected.
-- Idempotent. Applied to the live project on 2026-10-21.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.jwt_home_department()
RETURNS uuid LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT nullif((auth.jwt() -> 'app_metadata') ->> 'home_department_id', '')::uuid
$$;

-- The one department this admin may change: their own (department head) or
-- their home department (top admin). NULL = may not change academic data.
CREATE OR REPLACE FUNCTION public.admin_write_department()
RETURNS uuid LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT coalesce(public.jwt_admin_department(), public.jwt_home_department())
$$;

CREATE OR REPLACE FUNCTION public.admin_can_write_department(d uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT public.jwt_is_admin() AND d IS NOT NULL AND d = public.admin_write_department()
$$;

CREATE OR REPLACE FUNCTION public.admin_can_write_class(c uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.classes k WHERE k.id = c AND public.admin_can_write_department(k.department_id))
$$;

CREATE OR REPLACE FUNCTION public.admin_can_write_session(s uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.attendance_sessions x WHERE x.id = s AND public.admin_can_write_class(x.class_id))
$$;

DO $do$
DECLARE
  t record;
  op text;
BEGIN
  FOR t IN
    SELECT * FROM (VALUES
      ('classes',            'public.admin_can_write_department(department_id)'),
      ('students',           'public.admin_can_write_department(department_id)'),
      ('subjects',           'public.admin_can_write_department(department_id)'),
      ('class_students',     'public.admin_can_write_class(class_id)'),
      ('class_instructors',  'public.admin_can_write_class(class_id)'),
      ('assignment_codes',   'public.admin_can_write_class(class_id)'),
      ('attendance_sessions','public.admin_can_write_class(class_id)'),
      ('attendance_records', 'public.admin_can_write_session(session_id)'),
      ('attendance_reports', 'public.admin_can_write_session(session_id)')
    ) AS v(tbl, expr)
  LOOP
    FOREACH op IN ARRAY ARRAY['insert', 'update', 'delete'] LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = t.tbl AND policyname = t.tbl || '_admin_write_scope_' || op
      ) THEN
        IF op = 'insert' THEN
          EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (NOT public.jwt_is_admin() OR %s)',
            t.tbl || '_admin_write_scope_' || op, t.tbl, t.expr);
        ELSIF op = 'update' THEN
          EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (NOT public.jwt_is_admin() OR %s) WITH CHECK (NOT public.jwt_is_admin() OR %s)',
            t.tbl || '_admin_write_scope_' || op, t.tbl, t.expr, t.expr);
        ELSE
          EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (NOT public.jwt_is_admin() OR %s)',
            t.tbl || '_admin_write_scope_' || op, t.tbl, t.expr);
        END IF;
      END IF;
    END LOOP;
  END LOOP;
END
$do$;

-- Give a top admin a home department (they must sign in again afterwards):
-- UPDATE auth.users SET raw_app_meta_data = raw_app_meta_data || jsonb_build_object('home_department_id', '<department uuid>')
--  WHERE id = '<top admin uuid>';
