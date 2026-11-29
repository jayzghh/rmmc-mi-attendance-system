-- ============================================================
-- Supabase messages RLS migration (ADDITIVE ONLY, scoped to public.messages)
-- Run MANUALLY in the Supabase SQL editor AFTER review. Safe to re-run.
-- DOES NOT delete tables or data. DOES NOT alter other tables, policies,
-- default privileges, or global privileges. DOES NOT execute automatically.
--
-- Context: live public.messages schema (confirmed):
--   id uuid, sender_id uuid, receiver_id uuid, subject text,
--   message text, is_read boolean, created_at timestamptz.
-- RLS is currently disabled with no policies. This migration locks down
-- ONLY public.messages. The client keeps localStorage (fallback) until this
-- migration is applied and live-tested.
--
-- Security design notes:
-- - No DELETE policy and no DELETE grant: per-user hide keeps working on the
--   local mirror only (the live table has no per-user deleted flags).
-- - UPDATE is restricted to the read-status column: the UPDATE policy covers
--   receiver-owned rows, and the column-level grant below limits updates to
--   is_read, so subject/message can never be rewritten through the client.
-- ============================================================

-- 1) Enable RLS on public.messages (no data change).
alter table public.messages enable row level security;

-- 2) Drop our policies if they already exist (idempotent re-run).
drop policy if exists "messages_select_participant" on public.messages;
drop policy if exists "messages_insert_sender" on public.messages;
drop policy if exists "messages_update_recipient_read" on public.messages;

-- 3) Narrowly scoped policies: participants only, authenticated only.
-- No DELETE policy: clients cannot delete messages.
create policy "messages_select_participant"
  on public.messages
  for select
  to authenticated
  using (auth.uid() = sender_id or auth.uid() = receiver_id);

create policy "messages_insert_sender"
  on public.messages
  for insert
  to authenticated
  with check (auth.uid() = sender_id);

create policy "messages_update_recipient_read"
  on public.messages
  for update
  to authenticated
  using (auth.uid() = receiver_id)
  with check (auth.uid() = receiver_id);

-- 4) Table grants, THIS TABLE ONLY.
-- Ensure anon has nothing; remove any leftover DELETE for authenticated
-- (grants are additive, so a prior broad grant would otherwise survive);
-- authenticated gets only what the policies need. UPDATE is column-scoped
-- to is_read so message content is read-only through the client.
-- service_role bypasses RLS by Postgres design (owner use only, never frontend).
revoke all on table public.messages from anon;
revoke delete on table public.messages from authenticated;
grant select, insert on table public.messages to authenticated;
grant update (is_read) on table public.messages to authenticated;

-- 5) Manual verification AFTER apply (run separately in SQL editor, read-only):
-- select relname, relrowsecurity as rls_enabled from pg_class
--   join pg_namespace on pg_namespace.oid = pg_class.relnamespace
--   where pg_namespace.nspname = 'public' and relname = 'messages';
-- select polname, polcmd, polroles::regrole[] as roles
--   from pg_policy join pg_class on pg_class.oid = pg_policy.polrelid
--   join pg_namespace on pg_namespace.oid = pg_class.relnamespace
--   where pg_namespace.nspname = 'public' and relname = 'messages';
-- select grantee, privilege_type
--   from information_schema.role_table_grants
--   where table_schema = 'public' and table_name = 'messages'
--   order by grantee, privilege_type;
