-- ============================================================
-- Supabase auth hardening migration (ADDITIVE ONLY)
-- Run in the Supabase SQL editor AFTER:
--   database/supabase-profiles-onboarding-migration.sql
--   database/supabase-profiles-username-migration.sql
-- Safe to re-run. DOES NOT delete tables, profiles, or attendance data.
-- Legacy `requested_role` (if present) stays untouched and is ignored
-- by the application.
-- ============================================================

-- 1) New profile columns for real account data.
alter table public.profiles
  add column if not exists email_verified boolean not null default false,
  add column if not exists avatar_url text,
  add column if not exists auth_provider text not null default 'email',
  add column if not exists account_status text not null default 'active',
  add column if not exists last_login_at timestamptz;

-- 2) Role must be nullable with no default: a new account stays role=NULL
-- until the user explicitly chooses Admin or Instructor. This removes the
-- old automatic-instructor behavior at the database level.
do $$
begin
  begin
    alter table public.profiles alter column role drop not null;
  exception when others then null;
  end;
  begin
    alter table public.profiles alter column role drop default;
  exception when others then null;
  end;
end
$$;

-- Backfill the new columns from existing data (non-destructive).
update public.profiles
set auth_provider = 'email'
where auth_provider is null or auth_provider = '';

update public.profiles
set account_status = 'active'
where account_status is null or account_status = '';

-- 3) Survey tables (answers always belong to a real authenticated user).
create table if not exists public.survey_questions (
  id uuid not null default gen_random_uuid() primary key,
  question text not null,
  question_type text not null default 'scale',
  is_required boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.user_survey_responses (
  id uuid not null default gen_random_uuid() primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  question_id uuid not null references public.survey_questions (id) on delete cascade,
  answer text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, question_id)
);

create index if not exists user_survey_responses_user_idx
  on public.user_survey_responses (user_id);

-- Seed default questions only when the table is empty (reference data,
-- never fake user responses).
insert into public.survey_questions (question, question_type, is_required, display_order)
select q.question, q.question_type, q.is_required, q.display_order
from (values
  ('How would you rate the accuracy of the attendance records in your classes?', 'scale', true, 1),
  ('How effective is the current attendance monitoring process?', 'scale', true, 2),
  ('How easy is it to record and verify attendance?', 'scale', true, 3),
  ('How reliable do you find the attendance reports?', 'scale', true, 4),
  ('How would you rate the overall usefulness of this attendance system?', 'scale', true, 5),
  ('What improvement would help you most? (optional)', 'text', false, 6)
) as q(question, question_type, is_required, display_order)
where not exists (select 1 from public.survey_questions);

-- 4) Auto-create trigger: role stays NULL until chosen; a profile is
-- complete ONLY when metadata already carries every required field
-- including a valid role. Never invents an instructor/admin role.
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
  meta_role := lower(trim(coalesce(new.raw_user_meta_data ->> 'role', '')));
  if meta_role not in ('admin', 'instructor') then
    meta_role := null;
  end if;
  meta_full := nullif(trim(coalesce(
    new.raw_user_meta_data ->> 'full_name',
    trim(coalesce(meta_first, '') || ' ' || coalesce(meta_last, ''))
  )), '');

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
    meta_role,
    (
      meta_first is not null
      and meta_last is not null
      and meta_full is not null
      and meta_username is not null
      and meta_role is not null
      and coalesce(new.email, '') <> ''
    )
  )
  on conflict (id) do nothing;
  return new;
exception
  when unique_violation then
    insert into public.profiles (id, email, full_name, first_name, last_name, username, role, onboarding_completed)
    values (new.id, coalesce(new.email, ''), coalesce(meta_full, ''), meta_first, meta_last, null, meta_role, false)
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
-- * Auth > Email: ON, "Confirm email" ON (link verification required).
-- * Auth > Providers > Google: ON; redirect allow-list includes
--   <app>/auth/callback.
-- * Auth > Bot and Captcha Protection: ON with Cloudflare Turnstile;
--   paste the Turnstile SITE key into VITE_TURNSTILE_SITE_KEY and keep
--   the SECRET key only in the Supabase dashboard (never in frontend).
-- * RLS (least privilege): enable RLS on public.profiles,
--   public.survey_questions, public.user_survey_responses with policies
--   such as: users SELECT/UPDATE their own profile row (auth.uid() = id);
--   authenticated users SELECT survey_questions; users INSERT/UPDATE/SELECT
--   their own survey responses (auth.uid() = user_id). Username/email
--   existence checks need a narrow SELECT policy on those columns.
-- ============================================================
