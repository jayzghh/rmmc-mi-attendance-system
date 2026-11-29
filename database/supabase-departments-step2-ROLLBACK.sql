-- Undo departments step 2: put every admin policy back to "any admin sees all".
ALTER POLICY classes_admin_all  ON public.classes
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin') WITH CHECK (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');
ALTER POLICY students_admin_all ON public.students
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin') WITH CHECK (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');
ALTER POLICY subjects_admin_all ON public.subjects
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin') WITH CHECK (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');
ALTER POLICY subjects_authenticated_read ON public.subjects USING (true);
ALTER POLICY roster_admin_all   ON public.class_students
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin') WITH CHECK (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');
ALTER POLICY links_admin_all    ON public.class_instructors
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin') WITH CHECK (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');
ALTER POLICY codes_admin_all    ON public.assignment_codes
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin') WITH CHECK (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');
ALTER POLICY sessions_admin_all ON public.attendance_sessions
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin') WITH CHECK (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');
ALTER POLICY records_admin_all  ON public.attendance_records
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin') WITH CHECK (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');
ALTER POLICY reports_admin_all  ON public.attendance_reports
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin') WITH CHECK (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');
ALTER POLICY audit_admin_all    ON public.audit_logs
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin') WITH CHECK (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');
ALTER POLICY profiles_admin_all ON public.profiles
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin') WITH CHECK (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');
ALTER POLICY departments_admin_all ON public.departments
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin') WITH CHECK (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');
DROP TRIGGER IF EXISTS classes_set_department  ON public.classes;
DROP TRIGGER IF EXISTS students_set_department ON public.students;
DROP TRIGGER IF EXISTS subjects_set_department ON public.subjects;
