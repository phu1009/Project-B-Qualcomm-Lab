-- Start attendance afresh: rows from the old 1:1 face flow have no session date
-- (and include duplicates). Every check-in from now on is one row per user and
-- class session, enforced for the whole table.
DELETE FROM attendance WHERE session_date IS NULL;

ALTER TABLE attendance ALTER COLUMN session_date SET NOT NULL;
DROP INDEX attendance_session_key;
ALTER TABLE attendance ADD CONSTRAINT attendance_session_key
  UNIQUE (user_id, timetable_id, session_date);
