-- ============================================================================
-- RMMC-MI Attendance — profile guard + instructor department (applied live
-- 2026-10-20). Idempotent only for the functions; the two triggers are created
-- once. Safe to re-run the CREATE OR REPLACE parts.
-- 1) Signed-in users cannot change their own account_status or department_id.
-- 2) Linking an instructor to a class copies the class's department to their
--    profile when they have none (admin assign or assignment-code redeem).
-- ============================================================================
CREATE OR REPLACE FUNCTION public.guard_profile_protected_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND NOT public.jwt_is_top_admin() THEN
    IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
      RAISE EXCEPTION 'You cannot change your own account status' USING errcode = '42501';
    END IF;
    IF NEW.department_id IS DISTINCT FROM OLD.department_id THEN
      RAISE EXCEPTION 'You cannot change your own department' USING errcode = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_guard_protected_columns ON public.profiles;
CREATE TRIGGER profiles_guard_protected_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_protected_columns();

CREATE OR REPLACE FUNCTION public.set_instructor_department_from_class()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.profiles p
     SET department_id = c.department_id
    FROM public.classes c
   WHERE c.id = NEW.class_id
     AND p.id = NEW.instructor_id
     AND p.department_id IS NULL
     AND c.department_id IS NOT NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS class_instructors_set_department ON public.class_instructors;
CREATE TRIGGER class_instructors_set_department
  AFTER INSERT ON public.class_instructors
  FOR EACH ROW EXECUTE FUNCTION public.set_instructor_department_from_class();

REVOKE EXECUTE ON FUNCTION public.set_instructor_department_from_class() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_profile_protected_columns() FROM PUBLIC, anon, authenticated;
