-- ============================================================
-- Supabase profiles username migration (ADDITIVE ONLY)
-- Run this in the Supabase SQL editor AFTER
-- database/supabase-profiles-onboarding-migration.sql. Safe to re-run.
-- DOES NOT delete tables, profiles, or attendance data.
-- NOTE: the legacy `requested_role` column (if present) is left in
-- place for compatibility but the application NO LONGER reads it.
-- There is no admin-approval workflow anymore.
-- ============================================================

-- 1) Username column (nullable at first so existing rows survive).
alter table public.profiles
  add column if not exists username text;

-- 2) Backfill usernames from the email prefix where safe.
-- Only fills rows where the sanitized prefix is valid AND not taken
-- (case-insensitive), so no conflicting username is ever invented.
-- Sanitized prefix: lowercased email local-part keeping [a-z0-9_.].
update public.profiles p
set username = sub.sanitized
from (
  select
    id,
    lower(regexp_replace(split_part(email, '@', 1), '[^a-zA-Z0-9_.]', '', 'g')) as sanitized
  from public.profiles
  where username is null
    and email is not null
    and position('@' in email) > 1
) sub
where p.id = sub.id
  and char_length(sub.sanitized) between 3 and 30
  and not exists (
    select 1 from public.profiles other
    where other.id <> p.id
      and other.username is not null
      and lower(other.username) = sub.sanitized
  );

-- 3) Backfill split names from full_name where missing (non-destructive).
update public.profiles
set first_name = coalesce(
    nullif(first_name, ''),
    nullif(split_part(coalesce(full_name, ''), ' ', 1), '')
  ),
  last_name = coalesce(
    nullif(last_name, ''),
    nullif(trim(substring(coalesce(full_name, '') from position(' ' in coalesce(full_name, '') || ' ') + 1)), '')
  )
where (first_name is null or first_name = '' or last_name is null or last_name = '')
  and coalesce(trim(coalesce(full_name, '')), '') <> '';

-- Keep full_name in sync where it is empty but parts exist.
update public.profiles
set full_name = trim(coalesce(first_name, '') || ' ' || coalesce(last_name, ''))
where (full_name is null or trim(coalesce(full_name, '')) = '')
  and coalesce(trim(coalesce(first_name, '')), '') <> ''
  and coalesce(trim(coalesce(last_name, '')), '') <> '';

-- 4) Mark onboarding complete ONLY for rows that genuinely have every
-- required field. Rows missing a username stay incomplete so the owner
-- picks one through the safe onboarding path (role is preserved).
update public.profiles
set onboarding_completed = (
  coalesce(trim(coalesce(first_name, '')), '') <> ''
  and coalesce(trim(coalesce(last_name, '')), '') <> ''
  and coalesce(trim(coalesce(full_name, '')), '') <> ''
  and coalesce(trim(coalesce(username, '')), '') <> ''
  and coalesce(trim(coalesce(email, '')), '') <> ''
  and role in ('admin', 'instructor')
);

-- 5) Enforce uniqueness: exact + case-insensitive (so JessieP == jessiep).
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_username_unique'
  ) then
    alter table public.profiles
      add constraint profiles_username_unique unique (username);
  end if;
end
$$;

do $$
begin
  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.oid
    where c.relname = 'profiles_username_lower_unique'
  ) then
    create unique index profiles_username_lower_unique
      on public.profiles (lower(username));
  end if;
end
$$;

-- 6) Auto-create trigger: use signup metadata, grant the SELECTED role
-- directly (admin stays admin, instructor stays instructor). No pending
-- state, no requested_role logic. New users are complete only when the
-- metadata already contains every required field; otherwise incomplete
-- so they finish via onboarding.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  meta_first text;
  meta_last text;
  meta_username text;
  meta_role text;
  meta_full text;
begin
  meta_first := nullif(trim(coalesce(new.raw_user_meta_data ->> 'first_name', '')), '');
  meta_last := nullif(trim(coalesce(new.raw_user_meta_data ->> 'last_name', '')), '');
  meta_username := nullif(trim(coalesce(new.raw_user_meta_data ->> 'username', '')), '');
  meta_role := lower(trim(coalesce(new.raw_user_meta_data ->> 'role', 'instructor')));
  if meta_role not in ('admin', 'instructor') then
    meta_role := 'instructor';
  end if;
  meta_full := nullif(trim(coalesce(
    new.raw_user_meta_data ->> 'full_name',
    trim(coalesce(meta_first, '') || ' ' || coalesce(meta_last, ''))
  )), '');

  -- Reject invalid usernames instead of storing them.
  if meta_username is not null
    and (char_length(meta_username) < 3 or char_length(meta_username) > 30 or meta_username !~ '^[a-zA-Z0-9_.]+$') then
    meta_username := null;
  end if;

  insert into public.profiles (id, email, full_name, first_name, last_name, username, role, onboarding_completed)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(meta_full, ''),
    meta_first,
    meta_last,
    meta_username,
    meta_role::text,
    (
      meta_first is not null
      and meta_last is not null
      and meta_full is not null
      and meta_username is not null
      and coalesce(new.email, '') <> ''
    )
  )
  on conflict (id) do nothing;
  return new;
exception
  -- Never block auth user creation (e.g. username race): fall back to
  -- an incomplete profile that onboarding will finish.
  when unique_violation then
    insert into public.profiles (id, email, full_name, first_name, last_name, username, role, onboarding_completed)
    values (new.id, coalesce(new.email, ''), coalesce(meta_full, ''), meta_first, meta_last, null, meta_role::text, false)
    on conflict (id) do nothing;
    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- Required Supabase dashboard settings (not SQL):
-- * Auth > Email: enable "Confirm email" so signup requires verification.
-- * Auth > Email OTP: enabled (for the real 6-digit login code), expiry
--   ~10 min. The app sends codes via signInWithOtp and verifies with
--   verifyOtp; nothing is generated or stored in the frontend.
-- * Auth > URL Configuration: Site URL + Redirect URLs must include
--   <your-app>/auth/callback for Google + email-link returns.
-- * profiles RLS: users can SELECT/UPDATE their own row (auth.uid()=id);
--   username-taken checks need a SELECT policy on username (see docs).
-- ============================================================
