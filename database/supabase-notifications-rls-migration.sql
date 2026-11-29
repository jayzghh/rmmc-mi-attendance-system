-- ============================================================
-- Supabase notifications RLS migration (ADDITIVE ONLY, scoped to public.notifications)
-- Run MANUALLY in the Supabase SQL editor AFTER review. Safe to re-run.
-- DOES NOT delete tables or data. DOES NOT alter other tables or global/default privileges.
-- DOES NOT execute automatically; this file only prepares the change.
--
-- Context (Stage 2A):
--   Live public.notifications schema (confirmed):
--     id uuid NOT NULL DEFAULT gen_random_uuid(),
--     user_id uuid NOT NULL REFERENCES public.profiles(id),
--     title text NOT NULL,
--     message text NULL,
--     type text NULL,
--     is_read boolean NOT NULL DEFAULT false,
--     created_at timestamptz NOT NULL DEFAULT now()
--   RLS was previously confirmed DISABLED on all public tables with broad
--   grants to anon/authenticated/service_role. This migration locks down
--   ONLY public.notifications. The client keeps localStorage until this
--   migration is applied and live-tested.
-- ============================================================

-- 1) Enable RLS on public.notifications (no data change).
alter table public.notifications enable row level security;

-- 2) Drop our policies if they already exist (idempotent re-run).
drop policy if exists "notifications_select_own" on public.notifications;
drop policy if exists "notifications_insert_own" on public.notifications;
drop policy if exists "notifications_update_own" on public.notifications;

-- 3) Narrowly scoped policies: owner rows only (user_id = auth.uid()), authenticated only.
-- No DELETE policy: clients cannot delete notifications.
create policy "notifications_select_own"
  on public.notifications
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "notifications_insert_own"
  on public.notifications
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "notifications_update_own"
  on public.notifications
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4) Table grants, THIS TABLE ONLY.
-- Ensure anon has no access; authenticated gets only what the policies need.
-- service_role bypasses RLS by Postgres design (owner use only, never frontend).
revoke all on table public.notifications from anon;
grant select, insert, update on table public.notifications to authenticated;

-- 5) Manual verification AFTER apply (run separately in SQL editor, read-only):
-- select relname, relrowsecurity as rls_enabled from pg_class
--   join pg_namespace on pg_namespace.oid = pg_class.relnamespace
--   where pg_namespace.nspname = 'public' and relname = 'notifications';
-- select polname, polcmd, polroles::regrole[] as roles
--   from pg_policy join pg_class on pg_class.oid = pg_policy.polrelid
--   join pg_namespace on pg_namespace.oid = pg_class.relnamespace
--   where pg_namespace.nspname = 'public' and relname = 'notifications';
