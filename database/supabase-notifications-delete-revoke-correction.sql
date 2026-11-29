-- ============================================================
-- Supabase notifications DELETE revoke correction (SCOPED TO public.notifications ONLY)
-- Run MANUALLY in the Supabase SQL editor AFTER review. Safe to re-run.
-- DOES NOT delete tables or data. DOES NOT change policies, other tables,
-- default privileges, or global privileges. DOES NOT execute automatically.
-- DOES NOT enable remote notifications; the client stays on localStorage.
--
-- Why this file exists:
--   database/supabase-notifications-rls-migration.sql granted
--   SELECT, INSERT, UPDATE to `authenticated`, but GRANT is additive: it does
--   NOT remove the pre-existing DELETE grant from the earlier broad-grant state.
--   Verified live result: authenticated still has effective DELETE = true.
--   This file removes exactly that leftover privilege. Nothing else changes.
-- ============================================================

-- 1) CORRECTION (the only write in this file, this table only).
revoke delete on table public.notifications from authenticated;

-- 2) READ-ONLY CHECKS (run after the revoke above; they change nothing).
-- 2a) Effective privileges per role on this table only.
select has_table_privilege('anon', 'public.notifications', 'SELECT') as anon_select,
       has_table_privilege('anon', 'public.notifications', 'INSERT') as anon_insert,
       has_table_privilege('anon', 'public.notifications', 'UPDATE') as anon_update,
       has_table_privilege('anon', 'public.notifications', 'DELETE') as anon_delete,
       has_table_privilege('authenticated', 'public.notifications', 'SELECT') as auth_select,
       has_table_privilege('authenticated', 'public.notifications', 'INSERT') as auth_insert,
       has_table_privilege('authenticated', 'public.notifications', 'UPDATE') as auth_update,
       has_table_privilege('authenticated', 'public.notifications', 'DELETE') as auth_delete;

-- 2b) Direct grants on this table only (reveals PUBLIC or other grantees
-- that could restore DELETE outside the authenticated role).
select grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public' and table_name = 'notifications'
order by grantee, privilege_type;

-- 2c) Role inheritance: roles that `authenticated` inherits privileges from.
-- Empty result means no inheritance path can restore DELETE.
select pg_get_userbyid(roleid) as granted_role,
       pg_get_userbyid(member) as member_role
from pg_auth_members
where pg_get_userbyid(member) = 'authenticated';
