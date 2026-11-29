-- Oct 28: department CRUD helpers and audit-log archiving (top admin only).
-- Idempotent. Run in the Supabase SQL editor if not applied by the app team.

-- Delete a department. Without p_with_data it refuses when the department
-- still has classes, subjects or students and says how many. With
-- p_with_data it removes the department's classes (and their attendance),
-- subjects and students first. Department heads of that department lose
-- their admin access. The top admin's own (home) department cannot be deleted.
create or replace function public.delete_department(p_id uuid, p_with_data boolean default false)
returns json
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_classes int; v_subjects int; v_students int; v_heads int;
begin
  if not public.jwt_is_top_admin() then
    raise exception 'Only the top admin can delete a department.' using errcode = '42501';
  end if;
  if p_id is null or not exists (select 1 from departments where id = p_id) then
    raise exception 'Department not found.';
  end if;
  if p_id = public.jwt_home_department() then
    raise exception 'You cannot delete your own department.';
  end if;
  select count(*) into v_classes from classes where department_id = p_id;
  select count(*) into v_subjects from subjects where department_id = p_id;
  select count(*) into v_students from students where department_id = p_id;
  if not p_with_data and (v_classes + v_subjects + v_students) > 0 then
    raise exception 'This department still has % classes, % subjects and % students.', v_classes, v_subjects, v_students
      using errcode = 'P0001', hint = 'has_data';
  end if;

  delete from attendance_reports where session_id in (select s.id from attendance_sessions s join classes c on c.id = s.class_id where c.department_id = p_id);
  delete from attendance_records where session_id in (select s.id from attendance_sessions s join classes c on c.id = s.class_id where c.department_id = p_id);
  delete from attendance_sessions where class_id in (select id from classes where department_id = p_id);
  delete from class_students where class_id in (select id from classes where department_id = p_id)
     or student_id in (select id from students where department_id = p_id);
  delete from class_instructors where class_id in (select id from classes where department_id = p_id);
  delete from assignment_codes where class_id in (select id from classes where department_id = p_id);
  delete from classes where department_id = p_id;
  delete from subjects where department_id = p_id;
  delete from students where department_id = p_id;

  -- Heads of this department lose admin access.
  update auth.users
     set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) - 'role' - 'department_id'
   where raw_app_meta_data ->> 'department_id' = p_id::text;
  get diagnostics v_heads = row_count;
  update profiles set role = 'instructor' where department_id = p_id and role = 'admin';
  update profiles set department_id = null where department_id = p_id;

  delete from departments where id = p_id;
  return json_build_object('classes', v_classes, 'subjects', v_subjects, 'students', v_students, 'heads', v_heads);
end $$;

-- Take department-head access away from one person (they become an instructor).
create or replace function public.remove_department_head(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.jwt_is_top_admin() then
    raise exception 'Only the top admin can do this.' using errcode = '42501';
  end if;
  if p_user = auth.uid() then
    raise exception 'You cannot remove your own access.';
  end if;
  update auth.users
     set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) - 'role' - 'department_id'
   where id = p_user and raw_app_meta_data ? 'department_id';
  update profiles set role = 'instructor' where id = p_user and role = 'admin';
end $$;

-- Archive: remove audit entries older than N days (at least 30). Download the
-- CSV first; the app asks for that before calling this.
create or replace function public.purge_audit_logs(p_days int)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare v int;
begin
  if not public.jwt_is_top_admin() then
    raise exception 'Only the top admin can archive the audit log.' using errcode = '42501';
  end if;
  if p_days is null or p_days < 30 then
    raise exception 'Keep at least the last 30 days.';
  end if;
  delete from audit_logs where created_at < now() - make_interval(days => p_days);
  get diagnostics v = row_count;
  return v;
end $$;

revoke all on function public.delete_department(uuid, boolean) from public, anon;
revoke all on function public.remove_department_head(uuid) from public, anon;
revoke all on function public.purge_audit_logs(int) from public, anon;
grant execute on function public.delete_department(uuid, boolean) to authenticated;
grant execute on function public.remove_department_head(uuid) to authenticated;
grant execute on function public.purge_audit_logs(int) to authenticated;
