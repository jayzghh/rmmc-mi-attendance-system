-- ============================================================
-- Supabase cross-user notification RPCs (ADDITIVE ONLY, idempotent)
-- Run MANUALLY in the Supabase SQL editor AFTER review. Safe to re-run.
-- DOES NOT alter tables, policies or data. Only creates/replaces two functions.
--
-- Why: public.notifications RLS only lets a user insert rows for THEMSELVES
-- (database/supabase-notifications-rls-migration.sql), so an admin could never
-- notify an instructor (and an instructor could never notify the admins).
-- These SECURITY DEFINER functions are the only sanctioned cross-user path.
--
-- Authorization uses the JWT / auth.users app_metadata role ONLY.
-- profiles.role is NEVER used for authorization.
--
--   notify_user(p_user_id, p_title, p_message, p_type) -> uuid
--     ALLOWED when: caller is admin, OR target = caller, OR target is an admin.
--   notify_admins(p_title, p_message, p_type) -> integer
--     Inserts one row per admin (except the caller). Returns the row count.
-- ============================================================

create or replace function public.notify_user(
  p_user_id uuid,
  p_title text,
  p_message text default null,
  p_type text default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
  v_caller_admin boolean;
  v_target_found boolean;
  v_target_admin boolean;
  v_id uuid;
begin
  if v_caller is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_user_id is null then
    raise exception 'Target user is required' using errcode = '22023';
  end if;
  if v_title = '' or char_length(v_title) > 200 then
    raise exception 'Title must be 1-200 characters' using errcode = '22023';
  end if;
  if p_message is not null and char_length(p_message) > 2000 then
    raise exception 'Message must be at most 2000 characters' using errcode = '22023';
  end if;
  if p_type is not null and char_length(p_type) > 40 then
    raise exception 'Type must be at most 40 characters' using errcode = '22023';
  end if;

  v_caller_admin := coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false);

  select true, coalesce(u.raw_app_meta_data ->> 'role' = 'admin', false)
    into v_target_found, v_target_admin
    from auth.users u
   where u.id = p_user_id;

  if not coalesce(v_target_found, false) then
    raise exception 'Target user not found' using errcode = 'P0002';
  end if;

  if not (v_caller_admin or p_user_id = v_caller or v_target_admin) then
    raise exception 'Not allowed to notify this user' using errcode = '42501';
  end if;

  insert into public.notifications (user_id, title, message, type, is_read)
  values (p_user_id, v_title, p_message, p_type, false)
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.notify_admins(
  p_title text,
  p_message text default null,
  p_type text default null
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
  v_count integer;
begin
  if v_caller is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if v_title = '' or char_length(v_title) > 200 then
    raise exception 'Title must be 1-200 characters' using errcode = '22023';
  end if;
  if p_message is not null and char_length(p_message) > 2000 then
    raise exception 'Message must be at most 2000 characters' using errcode = '22023';
  end if;
  if p_type is not null and char_length(p_type) > 40 then
    raise exception 'Type must be at most 40 characters' using errcode = '22023';
  end if;

  insert into public.notifications (user_id, title, message, type, is_read)
  select u.id, v_title, p_message, p_type, false
    from auth.users u
    join public.profiles p on p.id = u.id
   where (u.raw_app_meta_data ->> 'role') = 'admin'
     and u.id <> v_caller;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.notify_user(uuid, text, text, text) from public, anon;
revoke all on function public.notify_admins(text, text, text) from public, anon;
grant execute on function public.notify_user(uuid, text, text, text) to authenticated;
grant execute on function public.notify_admins(text, text, text) to authenticated;

-- Verification (run manually, read-only):
--   select p.proname, p.prosecdef, p.proconfig
--     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--    where n.nspname = 'public' and p.proname in ('notify_user', 'notify_admins');
--   select has_function_privilege('anon', 'public.notify_user(uuid,text,text,text)', 'EXECUTE') as anon_exec,
--          has_function_privilege('authenticated', 'public.notify_user(uuid,text,text,text)', 'EXECUTE') as auth_exec;
