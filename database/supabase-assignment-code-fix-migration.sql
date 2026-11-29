-- Fix: class assignment codes could never be redeemed.
-- redeem_assignment_code() set status = 'redeemed', but the table's CHECK
-- constraint only allows 'active' | 'used' | 'inactive', so every redeem
-- failed and rolled back. Also: only ACTIVE codes may be redeemed, and a
-- class keeps at most one active code (a new code retires the old one).
-- Idempotent. Applied to the live project on 2026-10-21.

CREATE OR REPLACE FUNCTION public.redeem_assignment_code(p_code text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_code_id uuid;
  v_class_id uuid;
  v_status text;
  v_holder uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT id, class_id, status INTO v_code_id, v_class_id, v_status
  FROM public.assignment_codes
  WHERE code = upper(nullif(trim(p_code), ''))
  LIMIT 1;
  IF v_class_id IS NULL THEN
    RAISE EXCEPTION 'Invalid assignment code' USING ERRCODE = 'P0001';
  END IF;
  SELECT instructor_id INTO v_holder
  FROM public.class_instructors
  WHERE class_id = v_class_id
  LIMIT 1;
  IF v_holder = auth.uid() THEN
    RETURN v_class_id;
  END IF;
  IF v_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'This assignment code was already used or turned off. Ask the admin for a new code.' USING ERRCODE = 'P0001';
  END IF;
  IF v_holder IS NOT NULL THEN
    RAISE EXCEPTION 'Class already assigned to another instructor' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.class_instructors (class_id, instructor_id, assigned_at)
  VALUES (v_class_id, auth.uid(), now());
  UPDATE public.assignment_codes SET status = 'used' WHERE id = v_code_id;
  RETURN v_class_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.redeem_assignment_code(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.redeem_assignment_code(text) TO authenticated;

-- One active code per class: retire older active codes when a new one is made.
CREATE OR REPLACE FUNCTION public.retire_old_assignment_codes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status = 'active' THEN
    UPDATE public.assignment_codes
       SET status = 'inactive'
     WHERE class_id = NEW.class_id AND status = 'active' AND id <> NEW.id;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE TRIGGER assignment_codes_one_active
AFTER INSERT ON public.assignment_codes
FOR EACH ROW EXECUTE FUNCTION public.retire_old_assignment_codes();

-- Codes are stored upper-case so lookups always match.
UPDATE public.assignment_codes SET code = upper(trim(code)) WHERE code <> upper(trim(code));
