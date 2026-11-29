-- ============================================================================
-- RMMC-MI Attendance — the super admin assigns a department head directly.
-- (added 2026-11-16, applied to the live project the same day)
--
-- Before this, a department head could only come from a request: the person
-- signs up as admin, names a department, and the super admin approves.
-- assign_department_head does the same thing as approve_admin_request, but
-- starts from the super admin: pick an existing account, make it the head.
--
--   * SUPER ADMIN ONLY (jwt_is_top_admin: admin claim with no department).
--   * Writes the trusted claim app_metadata.role = 'admin' + department_id,
--     and profiles.role/department_id, exactly like approve_admin_request.
--   * Refuses: yourself, another super admin, someone who already heads
--     this department. Someone heading another department is moved here.
--   * Closes that person's pending request (marked approved here).
--   * Notifies the person. They must sign out and in for the new claim.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.assign_department_head(p_department uuid, p_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_caller    uuid := auth.uid();
  v_dept_name text;
  v_meta      jsonb;
  v_prev      uuid;
BEGIN
  IF v_caller IS NULL OR NOT public.jwt_is_top_admin() THEN
    RAISE EXCEPTION 'Only the super admin can assign a department head.' USING errcode = '42501';
  END IF;
  IF p_user IS NULL OR p_department IS NULL THEN
    RAISE EXCEPTION 'Choose a person and a department.' USING errcode = '22023';
  END IF;
  IF p_user = v_caller THEN
    RAISE EXCEPTION 'You already see every department.' USING errcode = '22023';
  END IF;

  SELECT name INTO v_dept_name FROM public.departments WHERE id = p_department;
  IF v_dept_name IS NULL THEN
    RAISE EXCEPTION 'Department not found.' USING errcode = 'P0002';
  END IF;

  SELECT coalesce(raw_app_meta_data, '{}'::jsonb) INTO v_meta FROM auth.users WHERE id = p_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'That account no longer exists.' USING errcode = 'P0002';
  END IF;
  IF v_meta ->> 'role' = 'admin' AND coalesce(v_meta ->> 'department_id', '') = '' THEN
    RAISE EXCEPTION 'This person is a super admin and already sees every department.' USING errcode = '22023';
  END IF;
  IF v_meta ->> 'role' = 'admin' AND v_meta ->> 'department_id' = p_department::text THEN
    RAISE EXCEPTION 'This person already heads %.', v_dept_name USING errcode = '22023';
  END IF;
  v_prev := CASE WHEN v_meta ->> 'role' = 'admin' THEN nullif(v_meta ->> 'department_id', '')::uuid END;

  -- Trusted claim: only server-side code can write raw_app_meta_data.
  UPDATE auth.users
     SET raw_app_meta_data = v_meta || jsonb_build_object('role', 'admin', 'department_id', p_department::text)
   WHERE id = p_user;

  UPDATE public.profiles
     SET role = 'admin', department_id = p_department
   WHERE id = p_user;

  UPDATE public.admin_requests
     SET status = 'approved', department_id = p_department, decided_by = v_caller, decided_at = now(),
         decision_note = coalesce(decision_note, 'Assigned by the super admin')
   WHERE user_id = p_user AND status = 'pending';

  INSERT INTO public.notifications (user_id, title, message, type, is_read)
  VALUES (p_user, 'You are now a department head',
          'You can now manage "' || v_dept_name || '". Sign out and sign in again to open your workspace.',
          'admin_request', false);

  RETURN jsonb_build_object('department_id', p_department, 'user_id', p_user, 'moved_from', v_prev);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.assign_department_head(uuid, uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.assign_department_head(uuid, uuid) TO authenticated;
