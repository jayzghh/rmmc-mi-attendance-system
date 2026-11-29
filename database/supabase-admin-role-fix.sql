-- ============================================================
-- Admin role save failure: diagnostics + safe fix (ADDITIVE ONLY)
-- Run in the Supabase SQL editor. Safe to re-run.
-- Does NOT delete tables, profiles, attendance data, or triggers.
--
-- BACKGROUND: "Complete setup" with Admin fails while the same save
-- with Instructor succeeds when something database-side rejects
-- role = 'admin' but accepts role = 'instructor'. Typical causes:
--   1. An old CHECK constraint on profiles(role) allowing only
--      'instructor' (leftover from a previous workflow).
--   2. An RLS policy WITH CHECK that only permits role = 'instructor'.
--   3. A BEFORE UPDATE trigger that blocks/forces non-instructor roles.
-- PART A (read-only) shows all three. Run it first and read the output.
-- PART B drops ONLY a role CHECK constraint that excludes 'admin' and
-- ensures one permissive rule instead. It never touches data or triggers.
-- ============================================================

-- ================= PART A: DIAGNOSTICS (read-only) =================

-- A1. Role column definition (type, nullability, default).
select column_name, data_type, udt_name, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'profiles' and column_name = 'role';

-- A2. ALL check constraints on profiles (look for any rule on role that
-- mentions 'instructor' but not 'admin' -- that blocks Admin saves).
select con.conname as constraint_name, pg_get_constraintdef(con.oid) as definition
from pg_constraint con
join pg_class rel on rel.oid = con.conrelid
join pg_namespace nsp on nsp.oid = rel.relnamespace
where nsp.nspname = 'public' and rel.relname = 'profiles' and con.contype = 'c';

-- A3. Triggers on profiles (a BEFORE UPDATE trigger can rewrite role or
-- raise an error for admin -- review any trigger listed here).
select tg.tgname as trigger_name, pg_get_triggerdef(tg.oid) as definition
from pg_trigger tg
join pg_class rel on rel.oid = tg.tgrelid
join pg_namespace nsp on nsp.oid = rel.relnamespace
where nsp.nspname = 'public' and rel.relname = 'profiles' and not tg.tgisinternal;

-- A4. RLS status + policies on profiles (a policy WITH CHECK limited to
-- role = 'instructor' reproduces this exact failure for Admin only).
select rel.relname as table_name, rel.relrowsecurity as rls_enabled, rel.relforcerowsecurity as rls_forced
from pg_class rel
join pg_namespace nsp on nsp.oid = rel.relnamespace
where nsp.nspname = 'public' and rel.relname = 'profiles';

select pol.polname as policy_name, pol.polcmd as command, pol.polroles::regrole[] as roles,
  pg_get_expr(pol.polqual, pol.polrelid) as using_expression,
  pg_get_expr(pol.polwithcheck, pol.polrelid) as with_check_expression
from pg_policy pol
join pg_class rel on rel.oid = pol.polrelid
join pg_namespace nsp on nsp.oid = rel.relnamespace
where nsp.nspname = 'public' and rel.relname = 'profiles';

-- ================= PART B: SAFE FIX =================

-- B1. If role is a Postgres ENUM missing 'admin', add the value.
do $$
declare
  role_type text;
begin
  select format_type(a.atttypid, null) into role_type
  from pg_attribute a
  join pg_class rel on rel.oid = a.attrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'public' and rel.relname = 'profiles' and a.attname = 'role';

  if role_type is not null and exists (
    select 1 from pg_type t where t.typname = role_type and t.typtype = 'e'
    and not exists (
      select 1 from pg_enum e where e.enumtypid = t.oid and e.enumlabel = 'admin'
    )
  ) then
    execute format('ALTER TYPE %I ADD VALUE %L', role_type, 'admin');
  end if;
end
$$;

-- B2. Drop ONLY check constraints on role that exclude 'admin'
-- (keeps permissive rules and every unrelated constraint).
do $$
declare
  rec record;
begin
  for rec in
    select con.oid, con.conname, pg_get_constraintdef(con.oid) as definition
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public' and rel.relname = 'profiles' and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%role%'
      and pg_get_constraintdef(con.oid) ilike '%instructor%'
      and pg_get_constraintdef(con.oid) not ilike '%admin%'
  loop
    execute format('ALTER TABLE public.profiles DROP CONSTRAINT %I', rec.conname);
  end loop;
end
$$;

-- B3. Ensure one permissive role rule (NULL allowed pre-setup; only
-- admin/instructor after). Added ONLY when no role check remains.
do $$
begin
  if not exists (
    select 1 from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public' and rel.relname = 'profiles' and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%role%'
  ) then
    alter table public.profiles
      add constraint profiles_role_allowed_check
      check (role is null or role in ('admin', 'instructor'));
  end if;
end
$$;

-- ================= VERIFY =================
-- Re-run A2: every remaining role rule must mention 'admin' (or be the
-- permissive profiles_role_allowed_check above). Then retry Complete
-- setup with Admin. If it still fails, re-run A3/A4: the cause is a
-- trigger or an RLS WITH CHECK rule, and Part A output shows which one.
