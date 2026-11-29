-- Accurate "active" status: profiles.last_seen_at is refreshed by the app
-- every couple of minutes while a signed-in user has it open (own row only,
-- allowed by profiles_update_own). "Active now" comes from Realtime presence.
-- Idempotent. Applied to the live project on 2026-10-21.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;
UPDATE public.profiles SET last_seen_at = last_login_at WHERE last_seen_at IS NULL AND last_login_at IS NOT NULL;
