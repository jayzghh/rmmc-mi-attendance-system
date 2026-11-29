-- ============================================================================
-- RLS for profiles + survey tables (ALREADY APPLIED to the live project on
-- 2026-10-20). Kept for fresh setups. Admin proof = JWT app_metadata.role only.
-- profiles: any signed-in user can read (messaging needs names); users insert and
-- update only their own row; admin can do all. Survey: questions readable by
-- signed-in users, responses private to the owner, admin can read responses.
-- Also revokes API execute on the sign-up trigger function.
-- ROLLBACK: ALTER TABLE public.profiles DISABLE ROW LEVEL SECURITY; (same for survey tables)
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS profiles_admin_all ON public.profiles;
DROP POLICY IF EXISTS profiles_select_authenticated ON public.profiles;
DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_admin_all ON public.profiles FOR ALL TO authenticated
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin')
  WITH CHECK (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');
CREATE POLICY profiles_select_authenticated ON public.profiles FOR SELECT TO authenticated USING (true);
CREATE POLICY profiles_insert_own ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
CREATE POLICY profiles_update_own ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

ALTER TABLE public.survey_questions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS survey_q_select ON public.survey_questions;
DROP POLICY IF EXISTS survey_q_admin_all ON public.survey_questions;
CREATE POLICY survey_q_select ON public.survey_questions FOR SELECT TO authenticated USING (true);
CREATE POLICY survey_q_admin_all ON public.survey_questions FOR ALL TO authenticated
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin')
  WITH CHECK (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');

ALTER TABLE public.user_survey_responses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS survey_r_own ON public.user_survey_responses;
DROP POLICY IF EXISTS survey_r_admin_select ON public.user_survey_responses;
CREATE POLICY survey_r_own ON public.user_survey_responses FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY survey_r_admin_select ON public.user_survey_responses FOR SELECT TO authenticated
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
