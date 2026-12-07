-- Accounts made on the Accounts page by an early draft of it (before migration 019
-- added users.created_by) still have created_by NULL. They were missing from the
-- teacher pickers, the account list and enrolment, and reset:demo deleted them.
-- A student or teacher row outside the old made-up directory (user1-user5,
-- teacher1-teacher3) can only have come from that page: mark it as made by the
-- first admin.
UPDATE users u
   SET created_by = (SELECT a.id FROM users a JOIN roles r ON r.id = a.role_id
                      WHERE r.name = 'admin' ORDER BY a.created_at, a.id LIMIT 1)
 WHERE u.created_by IS NULL
   AND u.role_id IN (SELECT id FROM roles WHERE name IN ('student', 'teacher'))
   AND u.id NOT IN ('user1', 'user2', 'user3', 'user4', 'user5', 'teacher1', 'teacher2', 'teacher3');

-- Their class places were added by the admin too (as in migration 021).
UPDATE timetable_user tu SET added_by_admin = TRUE
  FROM users u WHERE u.id = tu.user_id AND u.created_by IS NOT NULL AND NOT tu.added_by_admin;

-- Real course names (code and title) can be longer than 50 characters. The
-- v_reservations view reads courses.name, so it is dropped and created again
-- from its own current definition around the change.
DO $$
DECLARE view_sql TEXT;
BEGIN
  IF to_regclass('public.v_reservations') IS NOT NULL THEN
    view_sql := pg_get_viewdef('public.v_reservations'::regclass, true);
    DROP VIEW public.v_reservations;
  END IF;
  ALTER TABLE courses ALTER COLUMN name TYPE VARCHAR(120);
  IF view_sql IS NOT NULL THEN
    EXECUTE 'CREATE VIEW public.v_reservations AS ' || view_sql;
  END IF;
END $$;
