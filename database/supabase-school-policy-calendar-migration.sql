-- School Policy and School Calendar (super admin features, phase 1).
--
-- school_policy: ONE row holding the school's attendance rules, so every
--   department, report and dashboard uses the same numbers. Everyone signed
--   in can read it; only the top admin (super admin) can change it.
-- school_calendar: holidays and class suspensions, for the whole campus
--   (department_id is null) or for one department. Everyone signed in can
--   read it; only the top admin can add or remove days. Saved attendance is
--   never changed by these entries; they only mark scheduled classes as
--   "No class" when nothing was recorded.

-- ---------- school_policy ----------
create table if not exists public.school_policy (
  id smallint primary key default 1 check (id = 1),
  max_absences integer not null default 4 check (max_absences between 1 and 20),
  max_consecutive integer not null default 3 check (max_consecutive between 1 and 20),
  target_rate integer not null default 75 check (target_rate between 1 and 100),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.school_policy (id) values (1) on conflict (id) do nothing;

alter table public.school_policy enable row level security;

drop policy if exists school_policy_read on public.school_policy;
create policy school_policy_read on public.school_policy
  for select to authenticated
  using (true);

drop policy if exists school_policy_top_admin_update on public.school_policy;
create policy school_policy_top_admin_update on public.school_policy
  for update to authenticated
  using (public.jwt_is_top_admin())
  with check (public.jwt_is_top_admin());

revoke all on public.school_policy from anon;
grant select, update on public.school_policy to authenticated;

-- ---------- school_calendar ----------
create table if not exists public.school_calendar (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  kind text not null check (kind in ('holiday', 'suspension')),
  title text not null check (char_length(btrim(title)) between 2 and 80),
  department_id uuid references public.departments (id) on delete cascade,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

-- one entry per day per scope (campus-wide = department_id null)
create unique index if not exists school_calendar_day_scope_idx
  on public.school_calendar (day, department_id) nulls not distinct;

alter table public.school_calendar enable row level security;

drop policy if exists school_calendar_read on public.school_calendar;
create policy school_calendar_read on public.school_calendar
  for select to authenticated
  using (true);

drop policy if exists school_calendar_top_admin_insert on public.school_calendar;
create policy school_calendar_top_admin_insert on public.school_calendar
  for insert to authenticated
  with check (public.jwt_is_top_admin());

drop policy if exists school_calendar_top_admin_update on public.school_calendar;
create policy school_calendar_top_admin_update on public.school_calendar
  for update to authenticated
  using (public.jwt_is_top_admin())
  with check (public.jwt_is_top_admin());

drop policy if exists school_calendar_top_admin_delete on public.school_calendar;
create policy school_calendar_top_admin_delete on public.school_calendar
  for delete to authenticated
  using (public.jwt_is_top_admin());

revoke all on public.school_calendar from anon;
grant select, insert, update, delete on public.school_calendar to authenticated;
