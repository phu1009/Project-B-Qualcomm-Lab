-- Students the lab admin put in a class by hand (admin web: Accounts or Classes).
-- The startup sync of directory classes keeps these rows: it only resets the
-- enrolment it manages itself (added_by_admin = false).
ALTER TABLE timetable_user ADD COLUMN IF NOT EXISTS added_by_admin BOOLEAN NOT NULL DEFAULT FALSE;

-- A database that had an earlier draft numbered 019 skipped 019_admin_accounts:
-- make sure its column exists (no-op everywhere else).
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_by VARCHAR(255);

-- Admin-made accounts enrolled at creation (migration 019) were added by the admin too.
UPDATE timetable_user tu SET added_by_admin = TRUE
  FROM users u WHERE u.id = tu.user_id AND u.created_by IS NOT NULL;
