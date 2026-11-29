-- Profiles: stop strangers from reading everyone's email and details.
--
-- Before: any signed-in account (and anyone can sign up) could read every
-- profile, including email, username and last login.
-- After: a signed-in user can read a profile only when
--   * it is their own profile, or
--   * they are an admin (top admin or department head; JWT app_metadata), or
--   * they are an instructor with at least one assigned class
--     (an admin assigned them or they redeemed an assignment code), or
--   * the two of them have exchanged a message (so names in the inbox still show).
-- A brand-new account with no class sees only itself.
-- Username uniqueness is still enforced by profiles_username_unique_idx.

create or replace function public.can_see_profile(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() = target
    or public.jwt_is_admin()
    or exists (select 1 from public.class_instructors ci where ci.instructor_id = auth.uid())
    or exists (
      select 1 from public.messages m
      where (m.sender_id = target and m.receiver_id = auth.uid())
         or (m.receiver_id = target and m.sender_id = auth.uid())
    );
$$;

revoke all on function public.can_see_profile(uuid) from public, anon;
grant execute on function public.can_see_profile(uuid) to authenticated;

drop policy if exists profiles_select_authenticated on public.profiles;
drop policy if exists profiles_select_scoped on public.profiles;
create policy profiles_select_scoped on public.profiles
  for select to authenticated
  using (public.can_see_profile(id));
