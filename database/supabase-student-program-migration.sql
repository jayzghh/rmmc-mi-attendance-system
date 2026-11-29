-- ============================================================================
-- RMMC-MI Attendance — Student program column (additive, idempotent).
-- The Students page must show Program alongside Year Level and Set, but no
-- program column exists in the base schema. This migration adds an optional
-- students.program column so imports and admin edits can persist it.
-- Year Level continues to come from students.year_level with class
-- year_level as the display override; Set always comes from
-- classes.set_name via the class_students roster. Nothing is backfilled,
-- nothing is deleted, and pre-migration clients keep working (the app
-- falls back to the base columns when program is absent).
-- HOW TO APPLY: paste into the Supabase Dashboard SQL editor and run.
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'students' AND column_name = 'program'
  ) THEN
    ALTER TABLE public.students ADD COLUMN program text;
  END IF;
END $$;
