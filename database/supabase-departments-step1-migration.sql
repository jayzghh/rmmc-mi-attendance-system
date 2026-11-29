-- ============================================================================
-- Departments step 1 (ALREADY APPLIED to the live project on 2026-10-20).
-- Kept in the repo so a fresh database can be rebuilt. Idempotent except the two
-- CREATE POLICY lines (run once on a fresh database).
-- Adds: departments table, nullable department_id on profiles/classes/students/
-- subjects, and labels all existing data "BS Information Technology".
-- Changes NO existing RLS rules. Deletes nothing.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
CREATE POLICY departments_select_authenticated ON public.departments
  FOR SELECT TO authenticated USING (true);
CREATE POLICY departments_admin_all ON public.departments FOR ALL TO authenticated
  USING (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin')
  WITH CHECK (((auth.jwt() -> 'app_metadata') ->> 'role') = 'admin');

ALTER TABLE public.profiles  ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES public.departments(id);
ALTER TABLE public.classes   ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES public.departments(id);
ALTER TABLE public.students  ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES public.departments(id);
ALTER TABLE public.subjects  ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES public.departments(id);

INSERT INTO public.departments (name) VALUES ('BS Information Technology') ON CONFLICT (name) DO NOTHING;
UPDATE public.classes  SET department_id = (SELECT id FROM public.departments WHERE name='BS Information Technology') WHERE department_id IS NULL;
UPDATE public.students SET department_id = (SELECT id FROM public.departments WHERE name='BS Information Technology') WHERE department_id IS NULL;
UPDATE public.subjects SET department_id = (SELECT id FROM public.departments WHERE name='BS Information Technology') WHERE department_id IS NULL;
UPDATE public.profiles SET department_id = (SELECT id FROM public.departments WHERE name='BS Information Technology') WHERE role = 'instructor' AND department_id IS NULL;
