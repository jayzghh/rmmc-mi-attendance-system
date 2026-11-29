-- =============================================================================
-- Oct 25 update: manual sign-up fix, message/notification delete, automatic
-- numeric assignment codes, log housekeeping, and security hardening.
-- Safe to run more than once.
-- =============================================================================

-- 1) MANUAL SIGN-UP --------------------------------------------------------
-- Copy the names + username typed on the sign-up form into the profile, so
-- "sign in with username" works right after the email is confirmed.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_first text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'first_name', '')), '');
  v_last  text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'last_name', '')), '');
  v_full  text := btrim(coalesce(new.raw_user_meta_data ->> 'full_name', concat_ws(' ', v_first, v_last), ''));
  v_user  text := lower(btrim(coalesce(new.raw_user_meta_data ->> 'username', '')));
  v_google boolean := exists (select 1 from auth.identities i where i.user_id = new.id and i.provider = 'google');
begin
  -- Username only when valid and still free; otherwise chosen later in setup.
  if v_user !~ '^[a-z0-9._]{3,30}$'
     or exists (select 1 from public.profiles p where lower(p.username) = v_user) then
    v_user := null;
  end if;

  insert into public.profiles (
    id, email, full_name, first_name, last_name, username, role, requested_role,
    onboarding_completed, email_verified, avatar_url, auth_provider, account_status
  ) values (
    new.id,
    coalesce(new.email, ''),
    case when v_google then '' else coalesce(v_full, '') end,
    case when v_google then null else v_first end,
    case when v_google then null else v_last end,
    case when v_google then null else v_user end,
    null, null, false,
    (new.email_confirmed_at is not null),
    new.raw_user_meta_data ->> 'avatar_url',
    case when v_google then 'google' else 'email' end,
    'active'
  )
  on conflict (id) do nothing;
  return new;
exception when unique_violation then
  -- Username raced with someone else: keep the account, drop the username.
  insert into public.profiles (id, email, full_name, first_name, last_name, onboarding_completed, email_verified, auth_provider, account_status)
  values (new.id, coalesce(new.email, ''), coalesce(v_full, ''), v_first, v_last, false, (new.email_confirmed_at is not null), 'email', 'active')
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Keep profiles.email_verified in step when the user clicks the link.
create or replace function public.sync_email_verified()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.email_confirmed_at is not null and old.email_confirmed_at is null then
    update public.profiles set email_verified = true where id = new.id;
  end if;
  return new;
end;
$$;
create or replace trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users
for each row execute function public.sync_email_verified();

-- Back-fill earlier manual sign-ups that are missing their names.
update public.profiles p
   set first_name = coalesce(nullif(p.first_name, ''), nullif(btrim(u.raw_user_meta_data ->> 'first_name'), '')),
       last_name  = coalesce(nullif(p.last_name, ''),  nullif(btrim(u.raw_user_meta_data ->> 'last_name'), '')),
       full_name  = coalesce(nullif(p.full_name, ''),  btrim(coalesce(u.raw_user_meta_data ->> 'full_name', ''))),
       email_verified = (u.email_confirmed_at is not null)
  from auth.users u
 where u.id = p.id
   and coalesce(u.raw_app_meta_data ->> 'provider', '') = 'email'
   and p.onboarding_completed is not true;

-- 2) MESSAGES: delete for yourself ----------------------------------------
-- Deleting hides the message only for you; once both sides delete it, the
-- row is removed for good.
alter table public.messages add column if not exists deleted_by_sender boolean not null default false;
alter table public.messages add column if not exists deleted_by_receiver boolean not null default false;

alter policy messages_select_participant on public.messages to authenticated
  using ((auth.uid() = sender_id and not deleted_by_sender) or (auth.uid() = receiver_id and not deleted_by_receiver));

create or replace function public.delete_messages(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_me uuid := auth.uid();
  v_n integer := 0;
  v_m integer := 0;
begin
  if v_me is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if p_ids is null or array_length(p_ids, 1) is null then return 0; end if;
  if array_length(p_ids, 1) > 500 then raise exception 'Too many messages at once' using errcode = '22023'; end if;

  update public.messages set deleted_by_sender = true where id = any(p_ids) and sender_id = v_me;
  get diagnostics v_n = row_count;
  update public.messages set deleted_by_receiver = true where id = any(p_ids) and receiver_id = v_me;
  get diagnostics v_m = row_count;
  v_n := v_n + v_m;
  delete from public.messages where id = any(p_ids) and deleted_by_sender and deleted_by_receiver;
  return v_n;
end;
$$;

-- Recipients may only flip "read" (and their own delete flag) — never edit
-- the text or who sent it.
create or replace function public.guard_message_update()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if new.sender_id is distinct from old.sender_id or new.receiver_id is distinct from old.receiver_id
       or new.subject is distinct from old.subject or new.message is distinct from old.message
       or new.created_at is distinct from old.created_at
       or new.deleted_by_sender is distinct from old.deleted_by_sender then
      raise exception 'Messages cannot be edited' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create or replace trigger messages_guard_update before update on public.messages
for each row execute function public.guard_message_update();

create index if not exists idx_messages_sender on public.messages (sender_id, created_at desc);
create index if not exists idx_messages_receiver_time on public.messages (receiver_id, created_at desc);

-- 3) NOTIFICATIONS + AUDIT LOGS: delete + keep them small -----------------
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notifications' and policyname = 'notifications_delete_own') then
    create policy notifications_delete_own on public.notifications for delete to authenticated using (auth.uid() = user_id);
  end if;
end $$;

create index if not exists idx_notifications_user_time on public.notifications (user_id, created_at desc);
create index if not exists idx_audit_logs_time on public.audit_logs (created_at desc);
create index if not exists idx_audit_logs_user on public.audit_logs (user_id);

-- Each person keeps at most their 100 newest notifications; read ones older
-- than 30 days are cleared automatically.
create or replace function public.trim_notifications()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  delete from public.notifications n
   where n.user_id = new.user_id
     and (
       (n.is_read and n.created_at < now() - interval '30 days')
       or n.id in (
         select id from public.notifications
          where user_id = new.user_id
          order by created_at desc
          offset 100
       )
     );
  return null;
end;
$$;
create or replace trigger notifications_trim after insert on public.notifications
for each row execute function public.trim_notifications();

-- Audit logs are kept for one year (cleanup runs on ~1 in 50 inserts).
create or replace function public.trim_audit_logs()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if random() < 0.02 then
    delete from public.audit_logs where created_at < now() - interval '365 days';
  end if;
  return null;
end;
$$;
create or replace trigger audit_logs_trim after insert on public.audit_logs
for each row execute function public.trim_audit_logs();

-- 4) ASSIGNMENT CODES: automatic, unique, numbers only --------------------
-- Every class gets its own 8-digit code the moment it is created. Admins
-- never have to generate one. Any code inserted by older screens is replaced
-- with a numeric one automatically.
create or replace function public.new_assignment_code()
returns text
language plpgsql
volatile
set search_path to 'public', 'extensions'
as $$
declare
  v text;
begin
  loop
    -- 10000000..99999999 from a cryptographically random source
    v := (10000000 + (('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % 90000000))::text;
    exit when not exists (select 1 from public.assignment_codes where code = v);
  end loop;
  return v;
end;
$$;

create or replace function public.assignment_code_numeric()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.code is null or new.code !~ '^[0-9]{8}$' or exists (select 1 from public.assignment_codes where code = new.code and id <> new.id) then
    new.code := public.new_assignment_code();
  end if;
  return new;
end;
$$;
create or replace trigger assignment_codes_numeric before insert or update of code on public.assignment_codes
for each row execute function public.assignment_code_numeric();

create or replace function public.class_auto_assignment_code()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not exists (select 1 from public.assignment_codes where class_id = new.id and status = 'active') then
    insert into public.assignment_codes (class_id, code, status) values (new.id, null, 'active');
  end if;
  return null;
end;
$$;
create or replace trigger classes_auto_assignment_code after insert on public.classes
for each row execute function public.class_auto_assignment_code();

-- Existing classes: give each one an active numeric code.
update public.assignment_codes set status = 'inactive' where status = 'active' and code !~ '^[0-9]{8}$';
insert into public.assignment_codes (class_id, code, status)
select k.id, null, 'active' from public.classes k
 where not exists (select 1 from public.assignment_codes a where a.class_id = k.id and a.status = 'active');

-- The class's code stays the same; it works whenever the class has no
-- instructor yet. Digits only (spaces/dashes are ignored).
create or replace function public.redeem_assignment_code(p_code text)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_code text := regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g');
  v_class_id uuid;
  v_holder uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if v_code !~ '^[0-9]{8}$' then
    raise exception 'Invalid assignment code' using errcode = 'P0001';
  end if;
  select class_id into v_class_id from public.assignment_codes where code = v_code and status <> 'inactive' limit 1;
  if v_class_id is null then
    raise exception 'Invalid assignment code' using errcode = 'P0001';
  end if;
  select instructor_id into v_holder from public.class_instructors where class_id = v_class_id limit 1;
  if v_holder = auth.uid() then
    return v_class_id;
  end if;
  if v_holder is not null then
    raise exception 'Class already assigned to another instructor' using errcode = 'P0001';
  end if;
  insert into public.class_instructors (class_id, instructor_id, assigned_at) values (v_class_id, auth.uid(), now());
  return v_class_id;
end;
$$;

-- 5) SECURITY HARDENING -----------------------------------------------------
-- Nobody signed out may call any database function directly.
revoke execute on all functions in schema public from public, anon;
alter default privileges in schema public revoke execute on functions from public, anon;
-- Signed-in users keep only what the app and the security rules need.
grant execute on function
  public.redeem_assignment_code(text),
  public.notify_user(uuid, text, text, text),
  public.notify_admins(text, text, text),
  public.request_department_head(text),
  public.approve_admin_request(uuid),
  public.reject_admin_request(uuid, text),
  public.delete_messages(uuid[]),
  public.jwt_is_admin(),
  public.jwt_admin_department(),
  public.jwt_is_top_admin(),
  public.jwt_home_department(),
  public.admin_write_department(),
  public.admin_can_access_department(uuid),
  public.admin_can_access_class(uuid),
  public.admin_can_access_session(uuid),
  public.admin_can_write_department(uuid),
  public.admin_can_write_class(uuid),
  public.admin_can_write_session(uuid)
to authenticated;
-- Trigger-only helpers are never callable through the API.
revoke execute on function
  public.handle_new_user(), public.sync_email_verified(), public.retire_old_assignment_codes(),
  public.trim_notifications(), public.trim_audit_logs(), public.class_auto_assignment_code(),
  public.assignment_code_numeric(), public.new_assignment_code(), public.guard_message_update(),
  public.guard_profile_protected_columns(), public.set_department_from_claim(),
  public.set_instructor_department_from_class(), public.update_profile_updated_at(),
  public.update_survey_response_updated_at()
from authenticated;

alter function public.update_profile_updated_at() set search_path = public, pg_temp;
alter function public.update_survey_response_updated_at() set search_path = public, pg_temp;

-- Profile photos: the files stay viewable by link, but only signed-in users
-- can list the bucket.
alter policy profile_media_read on storage.objects to authenticated
  using (bucket_id = 'profile-media');
