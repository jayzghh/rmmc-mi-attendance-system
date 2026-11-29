-- ============================================================================
-- Departments step 2: department-aware admin access (NOT YET APPLIED).
-- Roles after this migration (all from the server-set JWT app_metadata):
--   top admin        app_metadata.role='admin' and NO department_id  -> sees ALL departments
--   department admin app_metadata.role='admin' and department_id=<uuid> -> sees ONLY that department
--   instructor       unchanged: sees only classes assigned to them
-- Your current admin has no department_id, so it stays the top admin and
-- nothing changes for you. Uses ALTER POLICY (no policy is dropped).
-- ROLLBACK: supabase-departments-step2-ROLLBACK.sql
-- ============================================================================

-- ---- helpers (read only the JWT / classes; no data is changed) -------------
CREATE OR REPLACE FUNCTION public.jwt_is_admin() RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT coalesce(((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin', false)
$$;

CREATE OR REPLACE FUNCTION public.jwt_admin_department() RETURNS uuid
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT nullif((auth.jwt() -> 'app_metadata') ->> 'department_id', '')::uuid
$$;

CREATE OR REPLACE FUNCTION public.jwt_is_top_admin() RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT public.jwt_is_admin() AND public.jwt_admin_department() IS NULL
$$;

CREATE OR REPLACE FUNCTION public.admin_can_access_department(d uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT public.jwt_is_admin()
     AND (public.jwt_admin_department() IS NULL OR d = public.jwt_admin_department())
$$;

CREATE OR REPLACE FUNCTION public.admin_can_access_class(c uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.classes k
    WHERE k.id = c AND public.admin_can_access_department(k.department_id)
  )
$$;

CREATE OR REPLACE FUNCTION public.admin_can_access_session(s uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.attendance_sessions x
    WHERE x.id = s AND public.admin_can_access_class(x.class_id)
  )
$$;

REVOKE ALL ON FUNCTION public.jwt_is_admin(), public.jwt_admin_department(),
  public.jwt_is_top_admin(), public.admin_can_access_department(uuid),
  public.admin_can_access_class(uuid), public.admin_can_access_session(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jwt_is_admin(), public.jwt_admin_department(),
  public.jwt_is_top_admin(), public.admin_can_access_department(uuid),
  public.admin_can_access_class(uuid), public.admin_can_access_session(uuid)
  TO authenticated;

-- ---- tables that carry department_id ---------------------------------------
ALTER POLICY classes_admin_all  ON public.classes
  USING (public.admin_can_access_department(department_id))
  WITH CHECK (public.admin_can_access_department(department_id));
ALTER POLICY students_admin_all ON public.students
  USING (public.admin_can_access_department(department_id))
  WITH CHECK (public.admin_can_access_department(department_id));
ALTER POLICY subjects_admin_all ON public.subjects
  USING (public.admin_can_access_department(department_id))
  WITH CHECK (public.admin_can_access_department(department_id));

-- subjects were readable by everyone; now: your department's admin, or an
-- instructor who is assigned to a class of that subject.
ALTER POLICY subjects_authenticated_read ON public.subjects
  USING (
    public.admin_can_access_department(department_id)
    OR EXISTS (
      SELECT 1 FROM public.classes c
      WHERE c.subject_id = subjects.id
        AND (c.created_by = auth.uid()
             OR EXISTS (SELECT 1 FROM public.class_instructors li
                        WHERE li.class_id = c.id AND li.instructor_id = auth.uid()))
    )
  );

-- ---- tables scoped through their class -------------------------------------
ALTER POLICY roster_admin_all  ON public.class_students
  USING (public.admin_can_access_class(class_id)) WITH CHECK (public.admin_can_access_class(class_id));
ALTER POLICY links_admin_all   ON public.class_instructors
  USING (public.admin_can_access_class(class_id)) WITH CHECK (public.admin_can_access_class(class_id));
ALTER POLICY codes_admin_all   ON public.assignment_codes
  USING (public.admin_can_access_class(class_id)) WITH CHECK (public.admin_can_access_class(class_id));
ALTER POLICY sessions_admin_all ON public.attendance_sessions
  USING (public.admin_can_access_class(class_id)) WITH CHECK (public.admin_can_access_class(class_id));
ALTER POLICY records_admin_all ON public.attendance_records
  USING (public.admin_can_access_session(session_id)) WITH CHECK (public.admin_can_access_session(session_id));
ALTER POLICY reports_admin_all ON public.attendance_reports
  USING (public.admin_can_access_session(session_id)) WITH CHECK (public.admin_can_access_session(session_id));

-- ---- audit log, profiles, departments --------------------------------------
ALTER POLICY audit_admin_all ON public.audit_logs
  USING (
    public.jwt_is_top_admin()
    OR (public.jwt_is_admin() AND (
          user_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.profiles p
                     WHERE p.id = audit_logs.user_id AND p.department_id = public.jwt_admin_department())))
  )
  WITH CHECK (
    public.jwt_is_top_admin()
    OR (public.jwt_is_admin() AND (user_id = auth.uid() OR user_id IS NULL))
  );

-- only the top admin edits other people's profiles and manages departments
ALTER POLICY profiles_admin_all ON public.profiles
  USING (public.jwt_is_top_admin()) WITH CHECK (public.jwt_is_top_admin());
ALTER POLICY departments_admin_all ON public.departments
  USING (public.jwt_is_top_admin()) WITH CHECK (public.jwt_is_top_admin());

-- ---- new rows made by a department admin get that department automatically --
CREATE OR REPLACE FUNCTION public.set_department_from_claim() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.department_id IS NULL AND public.jwt_admin_department() IS NOT NULL THEN
    NEW.department_id := public.jwt_admin_department();
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER classes_set_department  BEFORE INSERT ON public.classes
  FOR EACH ROW EXECUTE FUNCTION public.set_department_from_claim();
CREATE OR REPLACE TRIGGER students_set_department BEFORE INSERT ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.set_department_from_claim();
CREATE OR REPLACE TRIGGER subjects_set_department BEFORE INSERT ON public.subjects
  FOR EACH ROW EXECUTE FUNCTION public.set_department_from_claim();
