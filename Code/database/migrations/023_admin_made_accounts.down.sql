-- The created_by backfill is kept: those accounts were made by the admin.
-- Fails if a course name is now longer than 50 characters.
DO $$
DECLARE view_sql TEXT;
BEGIN
  IF to_regclass('public.v_reservations') IS NOT NULL THEN
    view_sql := pg_get_viewdef('public.v_reservations'::regclass, true);
    DROP VIEW public.v_reservations;
  END IF;
  ALTER TABLE courses ALTER COLUMN name TYPE VARCHAR(50);
  IF view_sql IS NOT NULL THEN
    EXECUTE 'CREATE VIEW public.v_reservations AS ' || view_sql;
  END IF;
END $$;
