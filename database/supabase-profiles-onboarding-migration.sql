-- ============================================================
-- Supabase profiles onboarding migration (ADDITIVE ONLY)
-- Run this in the Supabase SQL editor. Safe to re-run.
-- DOES NOT delete tables, profiles, or attendance data.
-- ============================================================

-- 1) New onboarding columns (additive, nullable-safe)
alter table public.profiles
  add column if not exists first_name text,
  add column if not exists last_name text,
  add column if not exists requested_role text,
  add column if not exists onboarding_completed boolean not null default false;

-- Optional guard: requested_role may only be 'admin' when set.
-- Wrapped so re-runs do not fail if the constraint already exists.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_requested_role_check'
  ) then
    alter table public.profiles
      add constraint profiles_requested_role_check
      check (requested_role is null or requested_role = 'admin');
  end if;
end
$$;

-- 2) Backfill existing accounts so current users keep working.
-- Existing rows with a real full_name are treated as completed accounts
-- and are NOT forced through onboarding again.
-- New/incomplete rows keep onboarding_completed = false.
update public.profiles
set
  first_name = coalesce(
    nullif(first_name, ''),
    nullif(split_part(coalesce(full_name, ''), ' ', 1), '')
  ),
  last_name = coalesce(
    nullif(last_name, ''),
    nullif(trim(substring(coalesce(full_name, '') from position(' ' in coalesce(full_name, '') || ' ') + 1)), '')
  ),
  onboarding_completed = true
where coalesce(trim(coalesce(full_name, '')), '') <> ''
  and (onboarding_completed = false);

-- 3) Fix the auto-create profile trigger so NEW users start INCOMPLETE.
-- Inspects/replaces the existing handler instead of adding a duplicate.
-- New auth users get: role='instructor', requested_role=null,
-- onboarding_completed=false, empty names. They MUST finish onboarding
-- first and can NEVER become admin automatically here.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, first_name, last_name, role, requested_role, onboarding_completed)
  values (
    new.id,
    coalesce(new.email, ''),
    '',
    null,
    null,
    'instructor',
    null,
    false
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Remove the old trigger (if any) before recreating, to avoid duplicates.
drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- Admin approval workflow (no code/secret in frontend):
-- A user who picks "Admin" is stored as:
--   role = 'instructor', requested_role = 'admin',
--   onboarding_completed = true
-- An existing administrator approves with:
--   update public.profiles set role = 'admin', requested_role = null
--   where id = '<user-id>';
-- To revoke/deny:
--   update public.profiles set requested_role = null where id = '<user-id>';
-- ============================================================
