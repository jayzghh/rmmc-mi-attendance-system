-- ============================================================================
-- RMMC-MI Attendance — Department-head requests (part 2: functions).
-- request_department_head : any signed-in non-admin asks for a department.
-- approve_admin_request   : TOP ADMIN ONLY. Creates/reuses the department and
--                           writes the trusted admin claim
--                           (app_metadata.role + department_id).
-- reject_admin_request    : TOP ADMIN ONLY.
-- The approved user must sign out and back in (or refresh the session) for
-- the new claim to appear in their token.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.request_department_head(p_department_name text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_name text := left(regexp_replace(btrim(coalesce(p_department_name, '')), '\s+', ' ', 'g'), 80);
  v_id   uuid;
  v_who  text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING errcode = '42501';
  END IF;
  IF coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin' THEN
    RAISE EXCEPTION 'You already have admin access' USING errcode = '22023';
  END IF;
  IF char_length(v_name) < 2 THEN
    RAISE EXCEPTION 'Enter your department name' USING errcode = '22023';
  END IF;

  SELECT id INTO v_id FROM public.admin_requests WHERE user_id = v_uid AND status = 'pending';
  IF v_id IS NOT NULL THEN
    UPDATE public.admin_requests SET department_name = v_name WHERE id = v_id;
    RETURN v_id;
  END IF;

  INSERT INTO public.admin_requests (user_id, department_name)
  VALUES (v_uid, v_name)
  RETURNING id INTO v_id;

  SELECT coalesce(nullif(btrim(full_name), ''), email, 'A new user') INTO v_who
    FROM public.profiles WHERE id = v_uid;

  -- Tell the TOP admins only (admins without a department).
  INSERT INTO public.notifications (user_id, title, message, type, is_read)
  SELECT u.id,
         'New department head request',
         coalesce(v_who, 'A new user') || ' asked to manage "' || v_name || '". Open Departments to approve or decline.',
         'admin_request',
         false
    FROM auth.users u
   WHERE (u.raw_app_meta_data ->> 'role') = 'admin'
     AND coalesce(u.raw_app_meta_data ->> 'department_id', '') = ''
     AND u.id <> v_uid;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_admin_request(p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  r        public.admin_requests%ROWTYPE;
  v_dept   uuid;
BEGIN
  IF v_caller IS NULL OR NOT public.jwt_is_top_admin() THEN
    RAISE EXCEPTION 'Only the top admin can approve requests' USING errcode = '42501';
  END IF;

  SELECT * INTO r FROM public.admin_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Request not found' USING errcode = 'P0002';
  END IF;
  IF r.status <> 'pending' THEN
    RAISE EXCEPTION 'This request was already %', r.status USING errcode = '22023';
  END IF;

  SELECT id INTO v_dept FROM public.departments WHERE lower(name) = lower(r.department_name) LIMIT 1;
  IF v_dept IS NULL THEN
    INSERT INTO public.departments (name) VALUES (r.department_name) RETURNING id INTO v_dept;
  END IF;

  -- Trusted claim: only server-side code can write raw_app_meta_data.
  UPDATE auth.users
     SET raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                             || jsonb_build_object('role', 'admin', 'department_id', v_dept::text)
   WHERE id = r.user_id;

  UPDATE public.profiles
     SET role = 'admin', department_id = v_dept
   WHERE id = r.user_id;

  UPDATE public.admin_requests
     SET status = 'approved', department_id = v_dept, decided_by = v_caller, decided_at = now()
   WHERE id = r.id;

  INSERT INTO public.notifications (user_id, title, message, type, is_read)
  VALUES (r.user_id, 'Department access approved',
          'You can now manage "' || r.department_name || '". Sign out and sign in again to open your workspace.',
          'admin_request', false);

  RETURN jsonb_build_object('department_id', v_dept, 'user_id', r.user_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_admin_request(p_request_id uuid, p_note text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  r        public.admin_requests%ROWTYPE;
  v_note   text := nullif(left(btrim(coalesce(p_note, '')), 300), '');
BEGIN
  IF v_caller IS NULL OR NOT public.jwt_is_top_admin() THEN
    RAISE EXCEPTION 'Only the top admin can decline requests' USING errcode = '42501';
  END IF;

  SELECT * INTO r FROM public.admin_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Request not found' USING errcode = 'P0002';
  END IF;
  IF r.status <> 'pending' THEN
    RAISE EXCEPTION 'This request was already %', r.status USING errcode = '22023';
  END IF;

  UPDATE public.admin_requests
     SET status = 'rejected', decision_note = v_note, decided_by = v_caller, decided_at = now()
   WHERE id = r.id;

  INSERT INTO public.notifications (user_id, title, message, type, is_read)
  VALUES (r.user_id, 'Department request declined',
          coalesce(v_note, 'Your request for "' || r.department_name || '" was declined.'),
          'admin_request', false);
END;
$$;

-- Lock down who may call them (Supabase grants EXECUTE to PUBLIC by default).
REVOKE EXECUTE ON FUNCTION public.request_department_head(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.approve_admin_request(uuid)   FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.reject_admin_request(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.request_department_head(text) TO authenticated;
GRANT  EXECUTE ON FUNCTION public.approve_admin_request(uuid)   TO authenticated;
GRANT  EXECUTE ON FUNCTION public.reject_admin_request(uuid, text) TO authenticated;
