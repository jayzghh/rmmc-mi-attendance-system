-- ============================================================================
-- RMMC-MI Attendance — Department-head requests (part 1: table + RLS).
-- Additive. A user asks to become the admin of a department; only the top
-- admin can approve. Approval happens in part 2 (SECURITY DEFINER functions).
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.admin_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  department_name text NOT NULL CHECK (char_length(department_name) BETWEEN 2 AND 80),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  department_id   uuid REFERENCES public.departments(id) ON DELETE SET NULL,
  decision_note   text,
  decided_by      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS admin_requests_one_pending_per_user
  ON public.admin_requests (user_id) WHERE status = 'pending';

ALTER TABLE public.admin_requests ENABLE ROW LEVEL SECURITY;

-- Users read only their own requests; the top admin reads all.
-- There is NO insert/update/delete policy: every change goes through the
-- SECURITY DEFINER functions in part 2.
CREATE POLICY admin_requests_select_own ON public.admin_requests
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.jwt_is_top_admin());
