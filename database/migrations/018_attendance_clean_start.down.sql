-- The deleted pre-kiosk rows cannot be restored.
ALTER TABLE attendance DROP CONSTRAINT attendance_session_key;
CREATE UNIQUE INDEX attendance_session_key
  ON attendance (user_id, timetable_id, session_date) WHERE session_date IS NOT NULL;
ALTER TABLE attendance ALTER COLUMN session_date DROP NOT NULL;
